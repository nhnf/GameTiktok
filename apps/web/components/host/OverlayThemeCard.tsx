"use client";

import { useState } from "react";
import type { OverlayTheme } from "@tebak-kata/shared";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { Card, CardTitle } from "@/components/ui/Card";
import { ErrorNote } from "@/components/ui/ErrorNote";

const THEMES: { id: OverlayTheme; label: string; swatch: string }[] = [
  { id: "brutal", label: "Neo Brutal", swatch: "bg-[#FFD60A]" },
  { id: "cyber", label: "Neon Cyber", swatch: "bg-[#0B0820] ring-2 ring-[#00E5FF]" },
];

/** Overlay look; switches the overlay instantly, even mid-LIVE. */
export function OverlayThemeCard({ token, current }: { token: string; current: OverlayTheme | undefined }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = current ?? "brutal";

  const pick = async (overlayTheme: OverlayTheme) => {
    setBusy(true);
    setError(null);
    try {
      await api.updateSettings(token, { overlayTheme });
    } catch (err) {
      setError(errorMessage(err, "Gagal mengganti tema."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardTitle>🎨 Tema overlay</CardTitle>
      <div className="grid grid-cols-2 gap-2">
        {THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            disabled={busy}
            onClick={() => void pick(t.id)}
            aria-pressed={active === t.id}
            className={`flex items-center gap-2 rounded-nb-sm border-2 border-ink px-2 py-2 text-left text-xs font-bold ${active === t.id ? "bg-ink text-yellow" : "bg-white hover:bg-paper-deep"}`}
          >
            <span className={`h-5 w-5 shrink-0 rounded-full border-2 border-ink ${t.swatch}`} />
            {t.label}
          </button>
        ))}
      </div>
      {error && <ErrorNote message={error} className="mt-2" />}
    </Card>
  );
}
