"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_GIFT_RULES,
  GAME_INFO,
  resolveGiftRules,
  type GameType,
  type GiftRules,
  type GiftSpecialRule,
  type SessionSettings,
} from "@tebak-kata/shared";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { useAdminToken } from "@/lib/hostTokenContext";
import { coinRuleLabel, formatAddedTime } from "@/lib/useLiveCountdown";
import { ENABLED_GAMES } from "@/games/nav";
import { Button } from "@/components/ui/Button";
import { Card, CardTitle } from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toast";
import { QuickGiftTestCard } from "@/components/host/QuickGiftTestCard";
import { AdminPageHeader } from "@/components/shell/AdminPageHeader";
import { GiftEffectsCard } from "./GiftEffectsCard";

const NEW_RULE: GiftSpecialRule = { enabled: true, triggerCoins: 10, effect: "DEDUCT_OPPONENTS", gifterPoints: 0, opponentPenalty: 50 };

/** Per-game gift rules: points, special gifts, LIVE timer and Boss Round, plus a test sender. */
export function GiftRulesManager() {
  const token = useAdminToken();
  const toast = useToast();
  const [settings, setSettings] = useState<SessionSettings | null>(null);
  const [game, setGame] = useState<GameType>(ENABLED_GAMES[0]);
  const [draft, setDraft] = useState<GiftRules>(DEFAULT_GIFT_RULES);
  const [live, setLive] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.getSettings(token).then(setSettings, (err: unknown) => toast(errorMessage(err, "Gagal memuat pengaturan gift."), "error"));
    api.getHostState(token).then(
      (s) => {
        setLive(s.status === "ACTIVE" || s.status === "PAUSED");
        if (ENABLED_GAMES.includes(s.activeGame)) setGame(s.activeGame);
      },
      () => {},
    );
  }, [token, toast]);

  useEffect(() => {
    if (settings) setDraft(resolveGiftRules(settings, game));
  }, [settings, game]);

  const set = (patch: Partial<GiftRules>) => setDraft((d) => ({ ...d, ...patch }));
  const setRule = (index: number, patch: Partial<GiftSpecialRule>) =>
    set({ specialRules: draft.specialRules.map((r, i) => (i === index ? { ...r, ...patch } : r)) });

  const save = async (rules: GiftRules) => {
    setSaving(true);
    try {
      setSettings(await api.updateSettings(token, { giftRules: { [game]: rules } }));
      toast(`Pengaturan gift ${GAME_INFO[game].label} disimpan.`, "success");
    } catch (err) {
      toast(errorMessage(err, "Gagal menyimpan pengaturan gift."), "error");
    } finally {
      setSaving(false);
    }
  };

  const num = (value: string, min = 0) => Math.max(min, Math.round(Number(value) || 0));

  return (
    <div className="max-w-3xl space-y-6">
      <AdminPageHeader title="Pengaturan Gift" description="Atur efek gift penonton untuk tiap game. Perubahan langsung berlaku, juga saat sesi LIVE berjalan." />
      {ENABLED_GAMES.length > 1 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Pilih game">
          {ENABLED_GAMES.map((g) => (
            <Button key={g} role="tab" aria-selected={g === game} size="sm" variant={g === game ? "primary" : "secondary"} onClick={() => setGame(g)}>
              {GAME_INFO[g].emoji} {GAME_INFO[g].label}
            </Button>
          ))}
        </div>
      )}

      <Card>
        <CardTitle>Poin & waktu dari gift — {GAME_INFO[game].label}</CardTitle>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="nb-label mb-1.5 block">Poin per 1 koin</span>
            <input type="number" min={0} className="nb-input font-mono" value={draft.pointsPerCoin} onChange={(e) => set({ pointsPerCoin: num(e.target.value) })} />
            <span className="mt-1 block text-xs text-muted">0 = gift biasa tidak memberi poin.</span>
          </label>
          <label className="block">
            <span className="nb-label mb-1.5 block">Tambah waktu LIVE per 1 koin (detik)</span>
            <input type="number" min={0} max={3600} className="nb-input font-mono" value={draft.secondsPerCoin} onChange={(e) => set({ secondsPerCoin: num(e.target.value) })} />
            <span className="mt-1 block text-xs text-muted">Tampil ke penonton: &quot;{coinRuleLabel(draft.secondsPerCoin)}&quot;. 0 = gift tidak menambah waktu.</span>
          </label>
          <label className="block">
            <span className="nb-label mb-1.5 block">Bonus poin follow</span>
            <input type="number" min={0} className="nb-input font-mono" value={draft.followBonusPoints} onChange={(e) => set({ followBonusPoints: num(e.target.value) })} />
            <span className="mt-1 block text-xs text-muted">Poin untuk penonton yang follow saat live, sekali per orang per sesi. 0 = notif saja tanpa poin.</span>
          </label>
          <label className="block">
            <span className="nb-label mb-1.5 block">Batas maksimal durasi sesi (menit)</span>
            <input type="number" min={0} max={1440} className="nb-input font-mono" value={draft.maxSessionMinutes} onChange={(e) => set({ maxSessionMinutes: Math.min(1440, num(e.target.value)) })} />
            <span className="mt-1 block text-xs text-muted">
              {draft.maxSessionMinutes > 0
                ? `Durasi awal + tambahan dari gift maksimal ${formatAddedTime(draft.maxSessionMinutes * 60).toLowerCase()}. Setelah itu gift tetap memberi poin tapi tidak menambah waktu. Tombol tambah waktu host tidak dibatasi.`
                : "0 = tanpa batas."}
            </span>
          </label>
        </div>
      </Card>

      <Card>
        <CardTitle>Gift spesial</CardTitle>
        <p className="mb-3 text-xs font-medium text-muted">
          Gift senilai koin pemicu (atau kelipatannya dari gift yang lebih mahal) menjalankan efek di bawah. Jika cocok dengan beberapa aturan, yang koinnya terbesar dipakai.
        </p>
        <div className="space-y-3">
          {draft.specialRules.length === 0 && <p className="text-sm font-bold text-muted">Belum ada gift spesial.</p>}
          {draft.specialRules.map((rule, i) => (
            <div key={i} className={`flex flex-wrap items-end gap-3 rounded-nb-sm border-2 border-ink p-3 ${rule.enabled ? "bg-white" : "bg-paper-deep opacity-70"}`}>
              <label className="flex items-center gap-2 self-center text-sm font-bold">
                <input type="checkbox" className="h-5 w-5 accent-ink" checked={rule.enabled} onChange={(e) => setRule(i, { enabled: e.target.checked })} />
                Aktif
              </label>
              <label className="w-28">
                <span className="nb-label mb-1 block">Koin pemicu</span>
                <input type="number" min={1} className="nb-input font-mono" value={rule.triggerCoins} onChange={(e) => setRule(i, { triggerCoins: num(e.target.value, 1) })} />
              </label>
              <label className="min-w-[180px] flex-1">
                <span className="nb-label mb-1 block">Efek</span>
                <select className="nb-input" value={rule.effect} onChange={(e) => setRule(i, { effect: e.target.value as GiftSpecialRule["effect"] })}>
                  <option value="DEDUCT_OPPONENTS">Kurangi poin semua lawan</option>
                  <option value="RESET_ALL">Reset poin semua penonton</option>
                </select>
              </label>
              {rule.effect === "DEDUCT_OPPONENTS" ? (
                <label className="w-36">
                  <span className="nb-label mb-1 block">Poin dikurangi</span>
                  <input type="number" min={0} className="nb-input font-mono" value={rule.opponentPenalty} onChange={(e) => setRule(i, { opponentPenalty: num(e.target.value) })} />
                </label>
              ) : (
                <label className="w-36">
                  <span className="nb-label mb-1 block">Poin pengirim</span>
                  <input type="number" min={0} className="nb-input font-mono" value={rule.gifterPoints} onChange={(e) => setRule(i, { gifterPoints: num(e.target.value) })} />
                </label>
              )}
              <Button size="sm" variant="danger" onClick={() => set({ specialRules: draft.specialRules.filter((_, j) => j !== i) })}>
                Hapus
              </Button>
              <p className="w-full text-xs font-medium text-muted">{describeRule(rule, draft.pointsPerCoin)}</p>
            </div>
          ))}
        </div>
        <Button className="mt-3" size="sm" variant="secondary" disabled={draft.specialRules.length >= 10} onClick={() => set({ specialRules: [...draft.specialRules, NEW_RULE] })}>
          + Tambah gift spesial
        </Button>
      </Card>

      <Card>
        <CardTitle>Target gift → Boss Round</CardTitle>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className="nb-label mb-1.5 block">Target koin pertama</span>
            <input type="number" min={1} className="nb-input font-mono" value={draft.bossGoalCoins} onChange={(e) => set({ bossGoalCoins: num(e.target.value, 1) })} />
          </label>
          <label className="block">
            <span className="nb-label mb-1.5 block">Target berikutnya</span>
            <select className="nb-input" value={draft.bossGoalGrowth} onChange={(e) => set({ bossGoalGrowth: e.target.value as GiftRules["bossGoalGrowth"] })}>
              <option value="tier">Naik bertahap ({draft.bossGoalCoins}, {draft.bossGoalCoins * 2}, {draft.bossGoalCoins * 3}…)</option>
              <option value="fixed">Tetap {draft.bossGoalCoins} koin</option>
            </select>
          </label>
          {game === "MATEMATIKA" && (
            <label className="block">
              <span className="nb-label mb-1.5 block">Pengali poin Boss</span>
              <input type="number" min={1} max={20} className="nb-input font-mono" value={draft.bossMultiplier} onChange={(e) => set({ bossMultiplier: Math.min(20, num(e.target.value, 1)) })} />
            </label>
          )}
        </div>
        {(game === "MATEMATIKA_BATTLE" || game === "AUTO_BATTLE") && (
          <p className="mt-2 text-xs font-bold text-orange">Game ini belum punya Boss Round; target gift hanya tampil sebagai progres.</p>
        )}
      </Card>

      <GiftEffectsCard effects={draft.effects} onChange={(effects) => set({ effects })} />

      <div className="flex flex-wrap gap-3">
        <Button size="lg" disabled={saving || !settings} onClick={() => void save(draft)}>
          {saving ? "Menyimpan..." : "Simpan pengaturan gift"}
        </Button>
        <Button size="lg" variant="secondary" disabled={saving || !settings} onClick={() => void save(DEFAULT_GIFT_RULES)}>
          Kembalikan ke default
        </Button>
      </div>

      <div>
        {!live && <p className="mb-2 text-sm font-bold text-muted">Tes gift hanya berlaku saat sesi LIVE berjalan — mulai sesi dari Host Dashboard dulu.</p>}
        <QuickGiftTestCard token={token} disabled={!live} />
      </div>
    </div>
  );
}

function describeRule(rule: GiftSpecialRule, pointsPerCoin: number): string {
  const c = rule.triggerCoins;
  if (rule.effect === "RESET_ALL") return `Gift ${c} koin: poin semua penonton jadi 0, pengirim mulai dari ${rule.gifterPoints} poin.`;
  return `Gift ${c} koin: pengirim dapat ${c * pointsPerCoin} poin, semua lawan -${rule.opponentPenalty} poin.`;
}
