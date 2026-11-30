"use client";

import { useEffect, useMemo, useState } from "react";
import type { ServerEvent, SessionGiftRewardView } from "@tebak-kata/shared";
import { api } from "@/lib/api";
import { formatAddedTime } from "@/lib/useLiveCountdown";
import { Card } from "@/components/ui/Card";

interface GiftLogPanelProps {
  token: string;
  /** Reloads the history when a new session starts. */
  sessionId: string | null;
  subscribeEvents: (listener: (event: ServerEvent & { seq: number }) => void) => () => void;
}

const fmt = (n: number) => n.toLocaleString("id-ID");
const time = (iso: string) => new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** Every gift of the current session with what it did, plus totals and the top gifters. */
export function GiftLogPanel({ token, sessionId, subscribeEvents }: GiftLogPanelProps) {
  const [log, setLog] = useState<SessionGiftRewardView[]>([]);

  useEffect(() => {
    let alive = true;
    api.giftLog(token).then(
      (rows) => alive && setLog(rows),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [token, sessionId]);

  useEffect(
    () =>
      subscribeEvents((e) => {
        if (e.type === "GIFT_REWARD") setLog((prev) => (prev.some((g) => g.id === e.payload.id) ? prev : [e.payload, ...prev].slice(0, 300)));
      }),
    [subscribeEvents],
  );

  const summary = useMemo(() => {
    const byUser = new Map<string, { username: string; coins: number; gifts: number }>();
    for (const g of log) {
      const u = byUser.get(g.userId) ?? { username: g.username, coins: 0, gifts: 0 };
      u.coins += g.coins;
      u.gifts += g.count;
      byUser.set(g.userId, u);
    }
    return {
      coins: log.reduce((sum, g) => sum + g.coins, 0),
      gifts: log.reduce((sum, g) => sum + g.count, 0),
      gifters: byUser.size,
      top: [...byUser.values()].sort((a, b) => b.coins - a.coins).slice(0, 3),
    };
  }, [log]);

  return (
    <Card padded={false} className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b-3 border-ink bg-pink px-4 py-2.5">
        <span className="text-xs font-bold uppercase tracking-widest text-ink">🎁 Riwayat gift</span>
        <span className="font-mono text-xs font-bold text-ink">
          {fmt(summary.gifts)} gift · {fmt(summary.coins)} koin · {summary.gifters} orang
        </span>
      </div>

      {summary.top.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b-2 border-ink/20 bg-white px-3 py-2 text-[11px] font-bold">
          <span className="uppercase text-muted">Top gifter:</span>
          {summary.top.map((u, i) => (
            <span key={u.username + i} className="rounded-full border-2 border-ink bg-yellow px-2 py-0.5">
              {["🥇", "🥈", "🥉"][i]} @{u.username} · {fmt(u.coins)} koin
            </span>
          ))}
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto bg-paper p-2.5">
        {log.length === 0 && <p className="py-5 text-center text-sm font-medium text-muted">Belum ada gift di sesi ini.</p>}
        {log.map((g) => (
          <GiftRow key={g.id} gift={g} />
        ))}
      </div>
    </Card>
  );
}

function GiftRow({ gift: g }: { gift: SessionGiftRewardView }) {
  const chip = "rounded-full border-2 border-ink px-1.5 text-[10px] font-bold uppercase leading-[18px]";
  return (
    <div className="flex items-start gap-2 rounded-nb-sm border-2 border-ink bg-white p-2 text-xs">
      {g.avatarUrl ? (
        <img src={g.avatarUrl} alt="" className="h-8 w-8 shrink-0 rounded-full border-2 border-ink object-cover" />
      ) : (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-blue text-[12px] font-bold">
          {g.username[0]?.toUpperCase() ?? "?"}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate font-bold text-ink">@{g.username}</span>
          <span className="shrink-0 font-mono text-[10px] text-muted">{time(g.createdAt)}</span>
        </div>
        <div className="font-medium text-ink">
          {g.giftName ?? g.giftId ?? "Gift"}
          {g.count > 1 ? ` ×${g.count}` : ""} · <b>{fmt(g.coins)} koin</b>
        </div>
        <div className="mt-1 flex flex-wrap gap-1">
          {g.isScoreReset && <span className={`${chip} bg-ink text-yellow`}>💥 Reset skor</span>}
          {g.pointsAwarded > 0 && <span className={`${chip} bg-green`}>+{fmt(g.pointsAwarded)} poin</span>}
          {(g.deductedOpponentPoints ?? 0) > 0 && <span className={`${chip} bg-red text-white`}>-{fmt(g.deductedOpponentPoints!)} lawan</span>}
          {g.addedSeconds > 0 && <span className={`${chip} bg-blue`}>+{formatAddedTime(g.addedSeconds).toLowerCase()}</span>}
          {g.rankRose && g.newRank != null && (
            <span className={`${chip} bg-yellow`}>
              {g.oldRank == null ? `▲ masuk #${g.newRank}` : `▲ #${g.oldRank} → #${g.newRank}`}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
