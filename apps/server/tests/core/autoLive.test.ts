import { createServer, type Server } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AutoLive } from "../../src/core/live/autoLive.js";
import { StreamlabsClient, type StreamingStatus } from "../../src/core/live/streamlabs.js";

/** Minimal Streamlabs Desktop: answers getModel / toggleStreaming over a named pipe. */
function fakeStreamlabs(pipe: string, opts: { goLiveWorks: boolean; slowToggleMs?: number }) {
  const state = { status: "offline" as StreamingStatus, toggles: 0 };
  const server: Server = createServer((socket) => {
    let buf = "";
    socket.on("data", (chunk) => {
      buf += chunk.toString();
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const msg = JSON.parse(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        let result: unknown = null;
        // Real Streamlabs keeps the state per output; the top-level field may lag.
        if (msg.method === "getModel") result = { streamingStatus: "offline", status: { horizontal: { streaming: state.status }, vertical: { streaming: "offline" } } };
        const reply = () => socket.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }) + "\n");
        if (msg.method === "toggleStreaming") {
          state.toggles++;
          if (state.status === "live") state.status = "offline";
          else if (opts.goLiveWorks) state.status = opts.slowToggleMs ? "starting" : "live";
          // Real Streamlabs answers only after the TikTok LIVE is set up.
          if (opts.slowToggleMs) {
            setTimeout(() => {
              state.status = "live";
              reply();
            }, opts.slowToggleMs);
            continue;
          }
        }
        reply();
      }
    });
  });
  return { state, server, listen: () => new Promise<void>((r) => server.listen(pipe, r)) };
}

describe("StreamlabsClient", () => {
  let server: Server | undefined;
  afterEach(() => server?.close());

  it("goes live and ends the stream through the pipe", async () => {
    const pipe = `\\\\.\\pipe\\slobs-test-${process.pid}-a`;
    const fake = fakeStreamlabs(pipe, { goLiveWorks: true });
    server = fake.server;
    await fake.listen();
    const client = new StreamlabsClient({ pipe, pollMs: 10, waitMs: 500 });

    await client.startStreaming();
    expect(fake.state.status).toBe("live");
    await client.startStreaming(); // already live: no second toggle (it would end the stream)
    expect(fake.state.toggles).toBe(1);
    await client.stopStreaming();
    expect(fake.state.status).toBe("offline");
  });

  it("a slow Go Live is waited for, never toggled a second time (that would stop it)", async () => {
    const pipe = `\\\\.\\pipe\\slobs-test-${process.pid}-c`;
    const fake = fakeStreamlabs(pipe, { goLiveWorks: true, slowToggleMs: 300 });
    server = fake.server;
    await fake.listen();
    // The answer comes after 300 ms but the client only waits 100 ms for it: it must keep watching the status.
    await new StreamlabsClient({ pipe, pollMs: 10, waitMs: 2000, toggleReplyMs: 100 }).startStreaming();
    expect(fake.state.status).toBe("live");
    expect(fake.state.toggles).toBe(1);
  });

  it("fails clearly when Streamlabs does not go live (e.g. stuck on its Go Live window)", async () => {
    const pipe = `\\\\.\\pipe\\slobs-test-${process.pid}-b`;
    const fake = fakeStreamlabs(pipe, { goLiveWorks: false });
    server = fake.server;
    await fake.listen();
    await expect(new StreamlabsClient({ pipe, pollMs: 10, waitMs: 100 }).startStreaming()).rejects.toThrow(/belum live/);
  });

  it("says when Streamlabs is not running", async () => {
    await expect(new StreamlabsClient({ pipe: `\\\\.\\pipe\\slobs-none-${process.pid}` }).status()).rejects.toThrow(/tidak berjalan/);
  });
});

describe("AutoLive", () => {
  afterEach(() => vi.useRealTimers());

  const setup = (startStreaming: () => Promise<void>) => {
    let live = false;
    const deps = {
      output: "vps" as const,
      streamingStatus: async () => "offline" as const,
      settings: () => ({ enabled: true, endDelayMinutes: 2, restartDelayMinutes: 6 }),
      isLive: () => live,
      stopStreaming: vi.fn(async () => {}),
      startStreaming: vi.fn(startStreaming),
      startSession: vi.fn(async () => {
        live = true;
      }),
      changed: vi.fn(),
    };
    return { deps, autoLive: new AutoLive(deps) };
  };

  it("ends the stream after 2 minutes, goes live 6 minutes later and starts a new session", async () => {
    vi.useFakeTimers();
    const { deps, autoLive } = setup(async () => {});
    autoLive.sessionEnded();
    expect(autoLive.state().phase).toBe("waitEnd");

    await vi.advanceTimersByTimeAsync(2 * 60_000 - 1000);
    expect(deps.stopStreaming).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(deps.stopStreaming).toHaveBeenCalledTimes(1);
    expect(autoLive.state().phase).toBe("waitStart");

    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(deps.startStreaming).toHaveBeenCalledTimes(1);
    expect(deps.startSession).toHaveBeenCalledTimes(1);
    expect(autoLive.state().phase).toBe("idle");
  });

  it("tries Go Live 3 times, 1 minute apart, then reports failure", async () => {
    vi.useFakeTimers();
    const { deps, autoLive } = setup(async () => {
      throw new Error("tidak live");
    });
    autoLive.sessionEnded();
    await vi.advanceTimersByTimeAsync(8 * 60_000);
    expect(deps.startStreaming).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(deps.startStreaming).toHaveBeenCalledTimes(3);
    expect(autoLive.state().phase).toBe("failed");
    expect(deps.startSession).not.toHaveBeenCalled();
  });

  it("cancel stops a pending restart", async () => {
    vi.useFakeTimers();
    const { deps, autoLive } = setup(async () => {});
    autoLive.sessionEnded();
    autoLive.cancel();
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(deps.stopStreaming).not.toHaveBeenCalled();
    expect(autoLive.state().phase).toBe("idle");
  });
});
