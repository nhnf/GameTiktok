"use client";

import { GIFT_TIERS, type GiftEffects, type GiftTier, type GiftTierEffects } from "@tebak-kata/shared";
import { Card, CardTitle } from "@/components/ui/Card";

const TIER_LABEL: Record<GiftTier, string> = { small: "Kecil", medium: "Sedang", large: "Besar" };
const TOGGLES: { key: keyof Omit<GiftTierEffects, "durationSeconds">; label: string }[] = [
  { key: "countUp", label: "Angka berhitung" },
  { key: "confetti", label: "Confetti" },
  { key: "shake", label: "Getar + kilat" },
  { key: "sound", label: "Suara" },
];

/** Gift notification look per tier, edited inside GiftRulesManager's draft. */
export function GiftEffectsCard({ effects, onChange }: { effects: GiftEffects; onChange: (effects: GiftEffects) => void }) {
  const set = (patch: Partial<GiftEffects>) => onChange({ ...effects, ...patch });
  const setTier = (tier: GiftTier, patch: Partial<GiftTierEffects>) => set({ tiers: { ...effects.tiers, [tier]: { ...effects.tiers[tier], ...patch } } });
  const num = (value: string, min: number) => Math.max(min, Math.round(Number(value) || 0));
  const range: Record<GiftTier, string> = {
    small: `< ${effects.mediumMinCoins} koin`,
    medium: `${effects.mediumMinCoins}–${Math.max(effects.mediumMinCoins, effects.largeMinCoins - 1)} koin`,
    large: `≥ ${effects.largeMinCoins} koin & gift spesial`,
  };

  return (
    <Card>
      <CardTitle>Efek notifikasi gift</CardTitle>
      <div className="mb-4 grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="nb-label mb-1.5 block">Tingkat Sedang mulai (koin)</span>
          <input type="number" min={1} className="nb-input font-mono" value={effects.mediumMinCoins} onChange={(e) => set({ mediumMinCoins: num(e.target.value, 1) })} />
        </label>
        <label className="block">
          <span className="nb-label mb-1.5 block">Tingkat Besar mulai (koin)</span>
          <input type="number" min={1} className="nb-input font-mono" value={effects.largeMinCoins} onChange={(e) => set({ largeMinCoins: num(e.target.value, 1) })} />
        </label>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] border-collapse text-sm">
          <thead>
            <tr className="text-left">
              <th className="nb-label pb-2">Tingkat</th>
              {TOGGLES.map((t) => (
                <th key={t.key} className="nb-label pb-2 text-center">
                  {t.label}
                </th>
              ))}
              <th className="nb-label pb-2 text-center">Lama (detik)</th>
            </tr>
          </thead>
          <tbody>
            {GIFT_TIERS.map((tier) => (
              <tr key={tier} className="border-t-2 border-ink/30">
                <td className="py-2 pr-2">
                  <span className="block font-bold">{TIER_LABEL[tier]}</span>
                  <span className="text-xs text-muted">{range[tier]}</span>
                </td>
                {TOGGLES.map((t) => (
                  <td key={t.key} className="py-2 text-center">
                    <input
                      type="checkbox"
                      aria-label={`${t.label} untuk gift ${TIER_LABEL[tier]}`}
                      className="h-5 w-5 accent-ink"
                      checked={effects.tiers[tier][t.key]}
                      onChange={(e) => setTier(tier, { [t.key]: e.target.checked })}
                    />
                  </td>
                ))}
                <td className="py-2 text-center">
                  <input
                    type="number"
                    min={1}
                    max={30}
                    aria-label={`Lama tampil gift ${TIER_LABEL[tier]}`}
                    className="nb-input mx-auto w-20 text-center font-mono"
                    value={effects.tiers[tier].durationSeconds}
                    onChange={(e) => setTier(tier, { durationSeconds: Math.min(30, num(e.target.value, 1)) })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="nb-label mb-1.5 block">Volume suara gift: {effects.volume}%</span>
          <input type="range" min={0} max={100} step={5} className="w-full accent-ink" value={effects.volume} onChange={(e) => set({ volume: Number(e.target.value) })} />
        </label>
        <label className="flex cursor-pointer items-center gap-3 self-end">
          <input type="checkbox" className="h-5 w-5 accent-ink" checked={effects.leaderboardFx} onChange={(e) => set({ leaderboardFx: e.target.checked })} />
          <span className="text-sm font-bold">Animasi poin naik/turun di papan skor (dari gift)</span>
        </label>
        <label className="flex cursor-pointer items-center gap-3 sm:col-start-2">
          <input type="checkbox" className="h-5 w-5 accent-ink" checked={effects.timerFx} onChange={(e) => set({ timerFx: e.target.checked })} />
          <span className="text-sm font-bold">Animasi timer LIVE saat gift menambah waktu</span>
        </label>
      </div>
      <p className="mt-3 text-xs font-medium text-muted">Gift beruntun dari penonton yang sama digabung dalam satu notifikasi selama notifikasinya masih tampil.</p>
    </Card>
  );
}
