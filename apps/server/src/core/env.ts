import "dotenv/config";
import { isGameType, parseEnabledGames, type GameType } from "@tebak-kata/shared";

export const env = {
  /** Games this edition sells; unset = bundle (all games). */
  games: parseEnabledGames(process.env.GAMES),
  port: Number(process.env.PORT ?? 4000),
  hostToken: process.env.HOST_TOKEN ?? "dev-host-token",
  webOrigin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
  mockTikTokEnabled: (process.env.MOCK_TIKTOK_ENABLED ?? "true").toLowerCase() === "true",
  /** "mock" (default) drives the demo generator; "tiktok" connects to a real LIVE room. */
  liveSource: (process.env.LIVE_SOURCE === "tiktok" ? "tiktok" : "mock") as "mock" | "tiktok",
  /** Default TikTok @username to join when liveSource is "tiktok"; overridable per-session via the Start Session form. */
  tiktokUsername: process.env.TIKTOK_USERNAME || undefined,
  /** tiktok-live-connector >=2.x signs requests via Euler Stream; a key is required since the keyless free tier became paid-only. */
  tiktokSignApiKey: process.env.TIKTOK_SIGN_API_KEY || undefined,
  /**
   * Optional TikTok login session (browser cookies `sessionid` + `tt-target-idc`).
   * When both are set the LIVE WebSocket connects as that account, which TikTok
   * may require before it pushes chat comments. NOTE: the session is forwarded to
   * the Euler Stream sign server — use a secondary account, never your main one.
   */
  tiktokSessionId: process.env.TIKTOK_SESSION_ID || undefined,
  tiktokTargetIdc: process.env.TIKTOK_TT_TARGET_IDC || undefined,
  /** Who goes live: Streamlabs Desktop on this PC (default) or this machine itself ("vps": Streamlabs TikTok API + ffmpeg). */
  liveOutput: (process.env.LIVE_OUTPUT === "vps" ? "vps" : "streamlabs-desktop") as "vps" | "streamlabs-desktop",
  /** Streamlabs token with TikTok LIVE access (same as the Stream Key Generator's). Keep it secret. */
  streamlabsTiktokToken: process.env.STREAMLABS_TIKTOK_TOKEN ?? "",
  streamTitle: process.env.STREAM_TITLE || "Game LIVE",
  /** TikTok game_mask_id; empty = Other. */
  streamCategory: process.env.STREAM_CATEGORY ?? "",
  streamAudience: process.env.STREAM_AUDIENCE === "1" ? "1" : "0",
  streamDisplay: process.env.STREAM_DISPLAY || ":99",
  streamSize: process.env.STREAM_SIZE || "720x1280",
  streamFps: Number(process.env.STREAM_FPS ?? 30),
  streamBitrate: process.env.STREAM_BITRATE || "2500k",
  streamAudioSource: process.env.STREAM_AUDIO_SOURCE ?? "overlay.monitor",
  streamMusic: process.env.STREAM_MUSIC ?? "",
  streamMusicVolume: Number(process.env.STREAM_MUSIC_VOLUME ?? 0.25),
};

export function isEnabledGame(value: unknown): value is GameType {
  return isGameType(value) && env.games.includes(value);
}
