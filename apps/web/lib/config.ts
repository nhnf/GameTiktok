/**
 * Opened on this laptop (dashboard, OBS): talk to the game server directly. Opened from another
 * device (phone over a Cloudflare tunnel, Tailscale or Wi-Fi): "localhost" there is the phone, so go
 * through this same site, which forwards /api and /ws to the game server (next.config.mjs rewrites).
 */
const remote = typeof window !== "undefined" && !["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);

export const API_BASE = remote ? "" : (process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:4000");
export const WS_BASE = remote
  ? `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}`
  : (process.env.NEXT_PUBLIC_WS_BASE ?? "ws://localhost:4000");
export const HOST_TOKEN_STORAGE_KEY = "tk-host-token";
