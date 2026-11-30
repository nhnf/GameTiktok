import { describe, expect, it, vi } from "vitest";
import { ffmpegArgs, type RtmpOutputOptions } from "../../src/core/live/rtmpOutput.js";
import { TikTokStreamApi } from "../../src/core/live/tiktokStreamApi.js";
import { VpsStream } from "../../src/core/live/vpsStream.js";
import type { RtmpOutput } from "../../src/core/live/rtmpOutput.js";

const base: RtmpOutputOptions = { display: ":99", size: "720x1280", fps: 30, bitrate: "2500k", audioSource: "overlay.monitor", music: "", musicVolume: 0.25 };
const filterOf = (args: string[]) => args[args.indexOf("-filter_complex") + 1];

describe("ffmpegArgs", () => {
  it("grabs the overlay display and pushes FLV to rtmp/key", () => {
    const args = ffmpegArgs(base, "rtmp://x/live/KEY");
    expect(args.join(" ")).toContain("-f x11grab -draw_mouse 0 -video_size 720x1280 -framerate 30 -i :99.0");
    expect(args.slice(-3)).toEqual(["-f", "flv", "rtmp://x/live/KEY"]);
    expect(filterOf(args)).toBe("[1:a]anull[a]");
  });
  it("mixes the overlay sounds with quieter looping music", () => {
    const args = ffmpegArgs({ ...base, music: "/m.mp3" }, "rtmp://x/k");
    expect(args.join(" ")).toContain("-stream_loop -1 -i /m.mp3");
    expect(filterOf(args)).toBe("[2:a]volume=0.25[m];[1:a][m]amix=inputs=2:duration=first:dropout_transition=0[a]");
  });
  it("sends silence when there is no audio at all", () => {
    const args = ffmpegArgs({ ...base, audioSource: "" }, "rtmp://x/k");
    expect(args.join(" ")).toContain("anullsrc");
  });
});

describe("TikTokStreamApi", () => {
  const opts = { token: "tok", title: "Game", category: "", audienceType: "0" };

  it("starts a LIVE with the token and returns rtmp + key + id", async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({ id: 42, rtmp: "rtmp://push/live", key: "abc" })));
    const api = new TikTokStreamApi(opts, fetchMock as unknown as typeof fetch);
    expect(await api.start()).toEqual({ id: "42", rtmp: "rtmp://push/live", key: "abc" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://streamlabs.com/api/v5/slobs/tiktok/stream/start");
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer tok");
    const form = init?.body as FormData;
    expect(form.get("title")).toBe("Game");
    expect(form.get("device_platform")).toBe("win32");
  });

  it("explains a rejected token and a missing key", async () => {
    const denied = new TikTokStreamApi(opts, (async () => new Response("", { status: 401 })) as unknown as typeof fetch);
    await expect(denied.start()).rejects.toThrow(/Token Streamlabs ditolak/);
    const noKey = new TikTokStreamApi(opts, (async () => new Response(JSON.stringify({ message: "no live access" }))) as unknown as typeof fetch);
    await expect(noKey.start()).rejects.toThrow(/no live access/);
  });
});

describe("VpsStream", () => {
  it("go live = get key then start ffmpeg; end = stop ffmpeg then end the LIVE", async () => {
    const api = { start: vi.fn(async () => ({ id: "7", rtmp: "rtmp://r", key: "k" })), end: vi.fn(async () => {}) };
    const output = { start: vi.fn(), stop: vi.fn() };
    const stream = new VpsStream(api as unknown as TikTokStreamApi, output as unknown as RtmpOutput);

    await stream.startStreaming();
    expect(output.start).toHaveBeenCalledWith("rtmp://r", "k");
    expect(await stream.status()).toBe("live");
    await stream.startStreaming(); // already live: no second LIVE
    expect(api.start).toHaveBeenCalledTimes(1);

    await stream.stopStreaming();
    expect(output.stop).toHaveBeenCalled();
    expect(api.end).toHaveBeenCalledWith("7");
    expect(await stream.status()).toBe("offline");
  });

  it("stays offline when TikTok gives no key", async () => {
    const api = { start: vi.fn(async () => Promise.reject(new Error("no access"))), end: vi.fn() };
    const output = { start: vi.fn(), stop: vi.fn() };
    const stream = new VpsStream(api as unknown as TikTokStreamApi, output as unknown as RtmpOutput);
    await expect(stream.startStreaming()).rejects.toThrow("no access");
    expect(output.start).not.toHaveBeenCalled();
    expect(await stream.status()).toBe("offline");
  });
});
