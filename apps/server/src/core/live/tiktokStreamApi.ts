/**
 * Streamlabs' TikTok LIVE endpoints (the ones Streamlabs Desktop uses): start a LIVE and get a
 * fresh RTMP URL + stream key, end it by id. Undocumented, so they may change without notice.
 */
const BASE = "https://streamlabs.com/api/v5/slobs/tiktok";

export interface TikTokStream {
  id: string;
  rtmp: string;
  key: string;
}

export interface TikTokStreamOptions {
  token: string;
  title: string;
  /** TikTok game_mask_id; "" = Other. */
  category: string;
  /** "1" = mature audience. */
  audienceType: string;
}

export class TikTokStreamApi {
  constructor(
    private readonly options: TikTokStreamOptions,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async start(): Promise<TikTokStream> {
    const form = new FormData();
    form.set("title", this.options.title);
    form.set("device_platform", "win32");
    form.set("category", this.options.category);
    form.set("audience_type", this.options.audienceType);
    const body = await this.request(`${BASE}/stream/start`, form);
    const { id, rtmp, key } = (body ?? {}) as Partial<Record<"id" | "rtmp" | "key", unknown>>;
    if (!id || typeof rtmp !== "string" || typeof key !== "string") {
      const reason = (body as { message?: string; error?: string })?.message ?? (body as { error?: string })?.error;
      throw new Error(`TikTok tidak memberi stream key${reason ? `: ${reason}` : "."}`);
    }
    return { id: String(id), rtmp, key };
  }

  async end(id: string): Promise<void> {
    const body = (await this.request(`${BASE}/stream/${encodeURIComponent(id)}/end`)) as { success?: boolean };
    if (body?.success === false) throw new Error("Streamlabs menolak mengakhiri LIVE.");
  }

  private async request(url: string, form?: FormData): Promise<unknown> {
    const res = await this.fetchImpl(url, {
      method: "POST",
      headers: { authorization: `Bearer ${this.options.token}`, "user-agent": "StreamlabsDesktop" },
      body: form,
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 401 || res.status === 403) throw new Error("Token Streamlabs ditolak — ambil token baru lewat Stream Key Generator.");
    const text = await res.text();
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      // keep null; the status below explains it
    }
    if (!res.ok) throw new Error(`Streamlabs error ${res.status}${text ? `: ${text.slice(0, 160)}` : ""}`);
    return body;
  }
}
