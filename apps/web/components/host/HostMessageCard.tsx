"use client";

import { useState } from "react";
import type { PinnedComment } from "@tebak-kata/shared";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { useSecondsUntil } from "@/lib/useLiveCountdown";
import { Button } from "@/components/ui/Button";
import { Card, CardTitle } from "@/components/ui/Card";
import { ErrorNote } from "@/components/ui/ErrorNote";

const TEMPLATES = [
  "Makasih banyak giftnya kak! 🙏💖",
  "Jangan lupa follow ya biar nggak ketinggalan live berikutnya! 💖",
  "Selamat datang yang baru gabung! Langsung ikut main ya 👋",
  "Ketik angka jawabannya di kolom komentar! Tercepat dapat poin terbanyak ⚡",
  "Kirim gift untuk tambah waktu live & buka Boss Round! 🎁",
  "Tap-tap layarnya biar live-nya makin rame! ❤️",
  "Share live ini ke temen kamu ya, makin rame makin seru! 🔗",
  "Juara #1 sesi ini masuk Daftar Juara Bertahan! 👑",
];
const DURATIONS = [15, 30, 60, 120, 300];
const MAX_LENGTH = 200;

/** Host types (or picks) a message that shows on the overlay as the live account's own message for a while. */
export function HostMessageCard({ token, pinned }: { token: string; pinned: PinnedComment | null | undefined }) {
  const [text, setText] = useState("");
  const [duration, setDuration] = useState(60);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const showing = pinned?.fromHost ? pinned : null;
  const secondsLeft = useSecondsUntil(showing?.expiresAt ?? null, 500);

  const run = async (body: Parameters<typeof api.pinComment>[1]) => {
    setBusy(true);
    setError(null);
    try {
      await api.pinComment(token, body);
    } catch (err) {
      setError(errorMessage(err, "Gagal menampilkan pesan."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardTitle>📢 Pesan host ke overlay</CardTitle>

      {showing && (
        <div className="mb-3 flex items-start gap-2 rounded-nb-sm border-2 border-ink bg-yellow p-2 text-xs">
          <div className="min-w-0 flex-1">
            <div className="font-bold uppercase">Sedang tampil · sisa {secondsLeft}s</div>
            <div className="mt-0.5 break-words">{showing.text}</div>
          </div>
          <Button size="sm" variant="danger" className="h-7 shrink-0 px-2 text-[11px]" disabled={busy} onClick={() => void run({})}>
            Hapus
          </Button>
        </div>
      )}

      <div className="mb-2 flex flex-wrap gap-1.5">
        {TEMPLATES.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setText(t)}
            className={`max-w-full truncate rounded-full border-2 border-ink px-2 py-0.5 text-left text-[11px] font-bold ${text === t ? "bg-ink text-yellow" : "bg-white hover:bg-paper-deep"}`}
            title={t}
          >
            {t}
          </button>
        ))}
      </div>

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value.slice(0, MAX_LENGTH))}
        rows={3}
        placeholder="Tulis pesan untuk penonton, atau pilih template di atas"
        aria-label="Isi pesan host"
        className="nb-input mb-1 resize-none text-sm"
      />
      <div className="mb-3 text-right font-mono text-[10px] text-muted">
        {text.length}/{MAX_LENGTH}
      </div>

      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs font-bold">
          Tampil
          <select className="nb-input h-9 w-24 py-1 text-xs" value={duration} onChange={(e) => setDuration(Number(e.target.value))} aria-label="Lama pesan tampil">
            {DURATIONS.map((d) => (
              <option key={d} value={d}>
                {d < 60 ? `${d} detik` : `${d / 60} menit`}
              </option>
            ))}
          </select>
        </label>
        <Button
          className="ml-auto"
          disabled={busy || !text.trim()}
          onClick={() => void run({ text, fromHost: true, durationSeconds: duration })}
        >
          📢 Tampilkan
        </Button>
      </div>
      {error && <ErrorNote message={error} className="mt-2" />}
    </Card>
  );
}
