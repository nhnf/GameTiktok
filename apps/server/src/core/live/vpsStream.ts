import type { StreamingStatus } from "./streamlabs.js";
import type { RtmpOutput } from "./rtmpOutput.js";
import type { TikTokStreamApi } from "./tiktokStreamApi.js";

/** LIVE from the VPS: Streamlabs' TikTok API gives a fresh RTMP key, ffmpeg pushes the overlay to it. */
export class VpsStream {
  private state: StreamingStatus = "offline";
  private liveId: string | null = null;

  constructor(
    private readonly api: TikTokStreamApi,
    private readonly output: RtmpOutput,
  ) {}

  async status(): Promise<StreamingStatus> {
    return this.state;
  }

  async startStreaming(): Promise<void> {
    if (this.state === "live" || this.state === "starting") return;
    this.state = "starting";
    try {
      const stream = await this.api.start();
      this.liveId = stream.id;
      this.output.start(stream.rtmp, stream.key);
      this.state = "live";
    } catch (err) {
      this.state = "offline";
      throw err;
    }
  }

  async stopStreaming(): Promise<void> {
    this.output.stop();
    const id = this.liveId;
    this.liveId = null;
    this.state = "offline";
    if (id) await this.api.end(id);
  }
}
