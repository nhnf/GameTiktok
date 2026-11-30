import { spawn, type ChildProcess } from "node:child_process";

export interface RtmpOutputOptions {
  /** X display the overlay browser renders on (Xvfb), e.g. ":99". */
  display: string;
  /** Size of that display, also the size sent to TikTok, e.g. "720x1280". */
  size: string;
  fps: number;
  /** Video bitrate, e.g. "2500k". */
  bitrate: string;
  /** PulseAudio source carrying the overlay's sounds, e.g. "overlay.monitor"; "" = no overlay audio. */
  audioSource: string;
  /** Looping background music file; "" = none. */
  music: string;
  /** Music level next to the overlay sounds (0–1). */
  musicVolume: number;
}

/** ffmpeg arguments: grab the overlay screen + its sound (+ looping music) and push to RTMP. */
export function ffmpegArgs(o: RtmpOutputOptions, target: string): string[] {
  const args = ["-hide_banner", "-loglevel", "warning", "-f", "x11grab", "-draw_mouse", "0", "-video_size", o.size, "-framerate", String(o.fps), "-i", `${o.display}.0`];
  let next = 1; // input index after the screen
  const overlay = o.audioSource ? next++ : null;
  if (overlay !== null) args.push("-f", "pulse", "-i", o.audioSource);
  const music = o.music ? next++ : null;
  if (music !== null) args.push("-stream_loop", "-1", "-i", o.music);

  let filters: string;
  if (overlay !== null && music !== null) {
    filters = `[${music}:a]volume=${o.musicVolume}[m];[${overlay}:a][m]amix=inputs=2:duration=first:dropout_transition=0[a]`;
  } else if (music !== null) {
    filters = `[${music}:a]volume=${o.musicVolume}[a]`;
  } else if (overlay !== null) {
    filters = `[${overlay}:a]anull[a]`;
  } else {
    // TikTok expects an audio track; send silence.
    args.push("-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100");
    filters = "[1:a]anull[a]";
  }
  args.push(
    "-filter_complex", filters,
    "-map", "0:v", "-map", "[a]",
    "-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-pix_fmt", "yuv420p",
    "-b:v", o.bitrate, "-maxrate", o.bitrate, "-bufsize", `${parseInt(o.bitrate, 10) * 2}k`, "-g", String(o.fps * 2),
    "-c:a", "aac", "-b:a", "128k", "-ar", "44100",
    "-f", "flv", target,
  );
  return args;
}

const RESTART_MS = 5000;

/** Keeps one ffmpeg pushing to the TikTok RTMP; restarts it if it dies while we are live. */
export class RtmpOutput {
  private proc: ChildProcess | null = null;
  private target: string | null = null;
  private restartTimer: NodeJS.Timeout | null = null;

  constructor(private readonly options: RtmpOutputOptions) {}

  get running(): boolean {
    return this.target !== null;
  }

  start(rtmpUrl: string, key: string): void {
    this.stop();
    this.target = `${rtmpUrl.replace(/\/$/, "")}/${key}`;
    this.spawn();
  }

  stop(): void {
    this.target = null;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    this.proc?.kill("SIGINT");
    this.proc = null;
  }

  private spawn(): void {
    if (!this.target) return;
    const proc = spawn("ffmpeg", ffmpegArgs(this.options, this.target), { stdio: ["ignore", "ignore", "pipe"] });
    this.proc = proc;
    proc.stderr?.on("data", (d: Buffer) => console.warn("[ffmpeg]", d.toString().trim()));
    proc.on("error", (err) => console.error("[ffmpeg] failed to start:", err.message));
    proc.on("exit", (code) => {
      if (this.proc !== proc || !this.target) return;
      console.warn(`[ffmpeg] exited (${code}); restarting in ${RESTART_MS / 1000}s`);
      this.restartTimer = setTimeout(() => this.spawn(), RESTART_MS);
    });
  }
}
