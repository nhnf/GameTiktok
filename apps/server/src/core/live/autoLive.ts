import { DEFAULT_AUTO_LIVE, type AutoLivePhase, type AutoLiveSettings, type AutoLiveState } from "@tebak-kata/shared";

const MAX_START_ATTEMPTS = 3;
const RETRY_MINUTES = 1;

interface Deps {
  output: AutoLiveState["output"];
  settings(): AutoLiveSettings | undefined;
  streamingStatus(): Promise<AutoLiveState["streaming"]>;
  isLive(): boolean;
  stopStreaming(): Promise<void>;
  startStreaming(): Promise<void>;
  /** Starts a new game session (last used settings) and connects to the TikTok LIVE. */
  startSession(): Promise<void>;
  /** Pushes the new state to the host dashboard. */
  changed(): void;
}

/**
 * After the host ends a session: wait endDelay → end the Streamlabs stream → wait restartDelay →
 * go live again (up to 3 tries, 1 minute apart) → start a new session.
 */
export class AutoLive {
  private phase: AutoLivePhase = "idle";
  private nextAt: Date | null = null;
  private attempt = 0;
  private message = "";
  private timer: NodeJS.Timeout | null = null;
  private streaming: AutoLiveState["streaming"] = "unknown";

  constructor(private readonly deps: Deps) {}

  private get config(): AutoLiveSettings {
    return { ...DEFAULT_AUTO_LIVE, ...this.deps.settings() };
  }

  state(): AutoLiveState {
    return {
      ...this.config,
      phase: this.phase,
      nextAt: this.nextAt?.toISOString() ?? null,
      attempt: this.attempt,
      message: this.message,
      output: this.deps.output,
      streaming: this.streaming,
    };
  }

  /** Re-reads the stream state (dashboard refresh after every step). */
  async refreshStreaming(): Promise<void> {
    this.streaming = await this.deps.streamingStatus().catch(() => "unknown" as const);
    this.deps.changed();
  }

  /** Host's manual Go Live / end stream buttons (VPS mode). */
  async goLiveNow(): Promise<void> {
    this.cancel();
    try {
      await this.deps.startStreaming();
    } finally {
      await this.refreshStreaming();
    }
  }

  async endStreamNow(): Promise<void> {
    this.cancel();
    try {
      await this.deps.stopStreaming();
    } finally {
      await this.refreshStreaming();
    }
  }

  /** The session ended: the host clicked "Akhiri LIVE" or its time ran out. */
  sessionEnded(): void {
    if (!this.config.enabled) return;
    this.schedule("waitEnd", this.config.endDelayMinutes, "Stream akan diakhiri otomatis.", () => void this.endStream());
  }

  /** Host cancelled, started a session by hand, or switched the feature off. */
  cancel(): void {
    if (this.phase === "idle") return;
    this.set("idle", null, "");
  }

  private async endStream(): Promise<void> {
    this.set("ending", null, "Mengakhiri stream di Streamlabs...");
    try {
      await this.deps.stopStreaming();
    } catch (err) {
      this.set("failed", null, `Gagal mengakhiri stream: ${(err as Error).message}`);
      return;
    }
    if (this.phase !== "ending") return; // cancelled meanwhile
    this.attempt = 0;
    this.schedule("waitStart", this.config.restartDelayMinutes, "Stream selesai. Live lagi otomatis nanti.", () => void this.goLive());
  }

  private async goLive(): Promise<void> {
    this.attempt++;
    this.set("starting", null, `Go Live di Streamlabs (percobaan ${this.attempt}/${MAX_START_ATTEMPTS})...`);
    try {
      await this.deps.startStreaming();
      if (this.phase !== "starting") return;
      if (!this.deps.isLive()) await this.deps.startSession();
      this.set("idle", null, "Live dimulai ulang otomatis.");
    } catch (err) {
      if (this.phase !== "starting") return;
      const reason = (err as Error).message;
      if (this.attempt >= MAX_START_ATTEMPTS) {
        this.set("failed", null, `Gagal live otomatis setelah ${MAX_START_ATTEMPTS}x: ${reason} Klik Go Live di Streamlabs lalu mulai sesi manual.`);
        return;
      }
      this.schedule("starting", RETRY_MINUTES, `Percobaan ${this.attempt} gagal: ${reason} Coba lagi...`, () => void this.goLive());
    }
  }

  private schedule(phase: AutoLivePhase, minutes: number, message: string, run: () => void): void {
    const at = new Date(Date.now() + minutes * 60_000);
    this.set(phase, at, message);
    this.timer = setTimeout(run, at.getTime() - Date.now());
  }

  private set(phase: AutoLivePhase, nextAt: Date | null, message: string): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.phase = phase;
    this.nextAt = nextAt;
    this.message = message;
    if (phase === "idle") this.attempt = 0;
    console.log(`[autoLive] ${phase}${nextAt ? ` (next step ${nextAt.toLocaleTimeString("id-ID")})` : ""}${message ? `: ${message}` : ""}`);
    this.deps.changed();
    if (phase === "idle" || phase === "waitStart" || phase === "failed") void this.refreshStreaming();
  }
}
