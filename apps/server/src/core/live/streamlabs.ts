import { connect } from "node:net";

/** Streamlabs Desktop's local control pipe (JSON-RPC 2.0, one message per line). */
export const STREAMLABS_PIPE = "\\\\.\\pipe\\slobs";

class SlowReply extends Error {
  constructor() {
    super("Streamlabs tidak menjawab.");
  }
}

export type StreamingStatus = "offline" | "starting" | "live" | "ending" | "reconnecting";

interface Options {
  pipe?: string;
  /** How often to re-read the status while waiting for live/offline. */
  pollMs?: number;
  /** How long to wait for Streamlabs to reach live/offline. */
  waitMs?: number;
  /** How long to wait for toggleStreaming's own answer before just watching the status. */
  toggleReplyMs?: number;
}

/** Starts and stops the stream in Streamlabs Desktop running on this PC. */
export class StreamlabsClient {
  private readonly pipe: string;
  private readonly pollMs: number;
  private readonly waitMs: number;
  private readonly toggleReplyMs: number;
  private nextId = 1;

  constructor(options: Options = {}) {
    this.pipe = options.pipe ?? STREAMLABS_PIPE;
    this.pollMs = options.pollMs ?? 3000;
    this.waitMs = options.waitMs ?? 90_000;
    this.toggleReplyMs = options.toggleReplyMs ?? 30_000;
  }

  /** Combined state of both outputs (TikTok may stream on the vertical one in dual output mode). */
  async status(): Promise<StreamingStatus> {
    const model = (await this.call("getModel", "StreamingService")) as {
      streamingStatus?: StreamingStatus;
      status?: Record<"horizontal" | "vertical", { streaming?: StreamingStatus } | undefined>;
    };
    const outputs = model?.status ? [model.status.horizontal?.streaming, model.status.vertical?.streaming] : [model?.streamingStatus];
    return (["live", "reconnecting", "starting", "ending"] as const).find((s) => outputs.includes(s)) ?? "offline";
  }

  /** Goes live; throws when Streamlabs is not live in time (e.g. it is waiting on its Go Live window). */
  async startStreaming(): Promise<void> {
    // Toggle only from offline: while "starting" a toggle means STOP.
    if ((await this.status()) === "offline") await this.toggle();
    await this.waitFor("live", "Streamlabs belum live — cek pesan error di Streamlabs (mis. akses LIVE TikTok).");
  }

  async stopStreaming(): Promise<void> {
    const status = await this.status();
    if (status === "live" || status === "reconnecting") await this.toggle();
    await this.waitFor("offline", "Streamlabs tidak mengakhiri stream.");
  }

  /**
   * Going live first sets up the TikTok LIVE, which can take well over 10 s before Streamlabs answers.
   * A slow answer is not a failure: the caller then watches the status instead.
   */
  private async toggle(): Promise<void> {
    try {
      await this.call("toggleStreaming", "StreamingService", this.toggleReplyMs);
    } catch (err) {
      if (!(err instanceof SlowReply)) throw err;
    }
  }

  private async waitFor(target: StreamingStatus, error: string): Promise<void> {
    const deadline = Date.now() + this.waitMs;
    for (;;) {
      if ((await this.status()) === target) return;
      if (Date.now() >= deadline) throw new Error(error);
      await new Promise((r) => setTimeout(r, this.pollMs));
    }
  }

  /** One request per connection: open the pipe, send, read lines until our id answers. */
  private call(method: string, resource: string, timeoutMs = 10_000): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const socket = connect(this.pipe);
      let buffer = "";
      const fail = (err: Error) => {
        socket.destroy();
        reject(err);
      };
      socket.setTimeout(timeoutMs, () => fail(new SlowReply()));
      socket.on("error", (err: NodeJS.ErrnoException) =>
        fail(err.code === "ENOENT" ? new Error("Streamlabs Desktop tidak berjalan di PC ini.") : err),
      );
      socket.on("connect", () => socket.write(JSON.stringify({ jsonrpc: "2.0", id, method, params: { resource, args: [] } }) + "\n"));
      socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        let newline: number;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (!line) continue;
          let msg: { id?: number; result?: unknown; error?: { message?: string } };
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          if (msg.id !== id) continue;
          socket.end();
          if (msg.error) reject(new Error(`Streamlabs: ${msg.error.message ?? "error"}`));
          else resolve(msg.result);
          return;
        }
      });
    });
  }
}
