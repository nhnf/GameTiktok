"use client";

import { useEffect, useState } from "react";
import { DEFAULT_AUTO_LIVE, type AutoLiveState } from "@tebak-kata/shared";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { formatDuration, useSecondsUntil } from "@/lib/useLiveCountdown";
import { Button } from "@/components/ui/Button";
import { Card, CardTitle } from "@/components/ui/Card";
import { ErrorNote } from "@/components/ui/ErrorNote";

const STREAM_LABEL: Record<AutoLiveState["streaming"], string> = {
  offline: "Offline",
  starting: "Menyambung...",
  live: "● LIVE",
  ending: "Mengakhiri...",
  reconnecting: "Menyambung ulang",
  unknown: "Status tidak diketahui",
};
const STREAM_TONE: Record<AutoLiveState["streaming"], string> = {
  offline: "bg-paper",
  starting: "bg-yellow",
  live: "bg-red text-white",
  ending: "bg-yellow",
  reconnecting: "bg-orange",
  unknown: "bg-paper",
};

const PHASE_LABEL: Record<AutoLiveState["phase"], string> = {
  idle: "",
  waitEnd: "Stream diakhiri dalam",
  ending: "Mengakhiri stream...",
  waitStart: "Live lagi dalam",
  starting: "Go Live...",
  failed: "Gagal",
};

/** Streamlabs auto restart: when a session ends (Akhiri LIVE or time up) end the stream, wait, go live again and start a new session. */
export function AutoLiveCard({ token, state }: { token: string; state: AutoLiveState | null | undefined }) {
  const current: AutoLiveState = state ?? { ...DEFAULT_AUTO_LIVE, phase: "idle", nextAt: null, attempt: 0, message: "", output: "streamlabs-desktop", streaming: "unknown" };
  const vps = current.output === "vps";
  const [endDelay, setEndDelay] = useState(current.endDelayMinutes);
  const [restartDelay, setRestartDelay] = useState(current.restartDelayMinutes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const seconds = useSecondsUntil(current.nextAt, 500);
  const pending = current.phase !== "idle" && current.phase !== "failed";

  useEffect(() => setEndDelay(current.endDelayMinutes), [current.endDelayMinutes]);
  useEffect(() => setRestartDelay(current.restartDelayMinutes), [current.restartDelayMinutes]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err, "Gagal menyimpan."));
    } finally {
      setBusy(false);
    }
  };
  const save = (enabled: boolean) =>
    run(() => api.updateSettings(token, { autoLive: { enabled, endDelayMinutes: endDelay, restartDelayMinutes: restartDelay } }));
  const changed = endDelay !== current.endDelayMinutes || restartDelay !== current.restartDelayMinutes;

  return (
    <Card>
      <CardTitle>{vps ? "📡 Stream TikTok (VPS)" : "🔁 Auto live Streamlabs"}</CardTitle>

      {vps && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-nb-sm border-2 border-ink bg-white p-2">
          <span className={`rounded-full border-2 border-ink px-2 py-0.5 text-[11px] font-black uppercase ${STREAM_TONE[current.streaming]}`}>
            {STREAM_LABEL[current.streaming]}
          </span>
          <div className="ml-auto flex gap-1.5">
            {current.streaming !== "live" ? (
              <Button size="sm" disabled={busy || current.streaming === "starting"} onClick={() => void run(() => api.goLiveStream(token))}>
                🔴 Go Live
              </Button>
            ) : (
              <Button size="sm" variant="danger" disabled={busy} onClick={() => setConfirmEnd(true)}>
                ⏹ Akhiri stream
              </Button>
            )}
          </div>
          {confirmEnd && (
            <div className="flex w-full items-center gap-2 text-xs font-bold">
              Akhiri LIVE TikTok sekarang?
              <Button size="sm" variant="danger" className="h-7 px-2 text-[11px]" disabled={busy} onClick={() => void run(() => api.endStream(token)).then(() => setConfirmEnd(false))}>
                Ya, akhiri
              </Button>
              <Button size="sm" variant="secondary" className="h-7 px-2 text-[11px]" onClick={() => setConfirmEnd(false)}>
                Batal
              </Button>
            </div>
          )}
        </div>
      )}
      <label className="mb-3 flex cursor-pointer items-center gap-2 text-sm font-bold">
        <input type="checkbox" className="h-5 w-5 accent-ink" checked={current.enabled} disabled={busy} onChange={(e) => void save(e.target.checked)} />
        Auto restart — setelah sesi berakhir (Akhiri LIVE atau waktu habis), stream diakhiri lalu live lagi otomatis
      </label>

      <div className="mb-3 grid grid-cols-2 gap-2 text-xs font-bold">
        <label className="flex flex-col gap-1">
          Akhiri stream setelah (menit)
          <input type="number" min={0} max={120} step={0.5} value={endDelay} onChange={(e) => setEndDelay(Math.max(0, Number(e.target.value) || 0))} className="nb-input h-9 py-1 text-sm" />
        </label>
        <label className="flex flex-col gap-1">
          Live lagi setelah jeda (menit)
          <input type="number" min={0} max={240} step={0.5} value={restartDelay} onChange={(e) => setRestartDelay(Math.max(0, Number(e.target.value) || 0))} className="nb-input h-9 py-1 text-sm" />
        </label>
      </div>
      {changed && (
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void save(current.enabled)} className="mb-3">
          Simpan waktu
        </Button>
      )}

      {current.phase !== "idle" && (
        <div className={`flex items-start gap-2 rounded-nb-sm border-2 border-ink p-2 text-xs ${current.phase === "failed" ? "bg-red text-white" : "bg-yellow"}`}>
          <div className="min-w-0 flex-1">
            <div className="font-black uppercase">
              {PHASE_LABEL[current.phase]} {current.nextAt ? formatDuration(seconds) : ""}
            </div>
            {current.message && <div className="mt-0.5 break-words">{current.message}</div>}
          </div>
          <Button size="sm" variant={pending ? "danger" : "secondary"} className="h-7 shrink-0 px-2 text-[11px]" disabled={busy} onClick={() => void run(() => api.cancelAutoLive(token))}>
            {pending ? "Batalkan" : "Tutup"}
          </Button>
        </div>
      )}
      <p className="mt-2 text-[11px] font-medium text-muted">
        {vps
          ? "Server ini yang live ke TikTok (stream key dari Streamlabs). Auto restart berjalan setiap kali sesi berakhir."
          : "Streamlabs Desktop harus terbuka di PC ini. Berjalan setiap kali sesi berakhir (Akhiri LIVE atau waktu habis)."}
      </p>
      {error && <ErrorNote message={error} className="mt-2" />}
    </Card>
  );
}
