"use client";

import { useEffect, useRef, useState } from "react";
import { DESIGN_COLORS, type LiveSessionTimer } from "@tebak-kata/shared";
import { coinRuleLabel, formatAddedTime, formatDuration, useLiveCountdown } from "@/lib/useLiveCountdown";
import { GIFT_FX_WINDOW_MS, useGiftFx } from "../giftFx";

const BONUS_MS = 2400;

interface LiveSessionTimerWidgetProps {
  timer: LiveSessionTimer | null;
  status: string;
  reducedMotion?: boolean;
}

/** Full-width LIVE countdown banner ("gift = more time"), or the overtime alarm. */
export function LiveSessionTimerWidget({ timer, status, reducedMotion = false }: LiveSessionTimerWidgetProps) {
  const { remaining, grace } = useLiveCountdown(timer);
  const bonus = useTimeBonus();
  const { pointsPerCoin } = useGiftFx();
  if (!timer || !timer.enabled || status === "ENDED" || status === "CREATED") return null;
  const rule = coinRuleLabel(timer.secondsPerCoin);

  if (timer.isOvertimeGrace) {
    return (
      <div className={`w-full rounded-full border-5 border-ink bg-red px-6 py-3 shadow-nb-lg ${reducedMotion ? "" : "animate-pulse"}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-[34px] leading-none">🚨</span>
            <span className="font-display text-[26px] uppercase text-white">Waktu habis!</span>
            <span className="rounded-full border-3 border-ink bg-yellow px-4 py-0.5 font-mono text-[28px] font-black text-ink shadow-nb-sm">⏱ {formatDuration(grace)}</span>
          </div>
          <span className="rounded-full border-3 border-ink bg-white px-4 py-1 font-display text-[20px] uppercase text-ink shadow-nb-sm">
            Kirim gift: <span className="font-mono text-red underline">{rule}</span>
          </span>
        </div>
      </div>
    );
  }

  const warning = status === "ACTIVE" && remaining <= 60 && remaining > 0;
  return (
    <div
      ref={bonus.box}
      className={`relative flex w-full items-center justify-between rounded-full border-4 border-ink px-6 py-2 shadow-nb-md transition-all ${
        warning ? `bg-red text-white ${reducedMotion ? "" : "animate-pulse"}` : "bg-white text-ink"
      }`}
    >
      <div className="flex items-center gap-3">
        <span className="text-[30px] leading-none">{status === "PAUSED" ? "⏸" : "⏳"}</span>
        <div className="flex items-baseline gap-2">
          <span className={`font-display text-[20px] uppercase tracking-wider ${warning ? "text-white/80" : "text-ink/70"}`}>Sesi LIVE:</span>
          <span className="font-mono text-[36px] font-black leading-none">{formatDuration(remaining)}</span>
        </div>
      </div>
      {bonus.seconds > 0 && (
        <span
          key={bonus.key}
          className="pointer-events-none absolute -top-9 left-[150px] z-10 whitespace-nowrap rounded-full border-4 border-ink bg-green px-5 py-1.5 font-display text-[32px] font-black uppercase leading-none text-ink shadow-nb-md"
          style={{ animation: `delta-float ${BONUS_MS}ms ease-out both` }}
        >
          ⏰ +{formatAddedTime(bonus.seconds)}
        </span>
      )}
      <div className="flex items-center gap-2">
        {timer.maxReached ? (
          <div className="flex items-center gap-2 rounded-full border-3 border-ink bg-paper-deep px-4 py-1.5 shadow-nb-sm">
            <span className="text-[20px]">🏁</span>
            <span className="font-display text-[20px] uppercase text-ink">Durasi maks</span>
          </div>
        ) : timer.secondsPerCoin > 0 && (
          <div className="flex items-center gap-2 rounded-full border-3 border-ink bg-yellow px-4 py-1.5 shadow-nb-sm">
            <span className="text-[20px]">🎁</span>
            <span className="font-display text-[20px] uppercase text-ink">{rule}</span>
          </div>
        )}
        {pointsPerCoin > 0 && (
          <div className="flex items-center gap-2 rounded-full border-3 border-ink bg-green px-4 py-1.5 shadow-nb-sm">
            <span className="text-[20px]">⭐</span>
            <span className="font-display text-[20px] uppercase text-ink">10 Koin = {(pointsPerCoin * 10).toLocaleString("id-ID")} Poin</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** Pops the timer and floats "+15 MENIT" when a gift adds time; repeat gifts while it shows add up. */
function useTimeBonus() {
  const { lastGift, timerEnabled, reducedMotion } = useGiftFx();
  const box = useRef<HTMLDivElement>(null);
  const [bonus, setBonus] = useState({ key: 0, seconds: 0 });

  useEffect(() => {
    if (!lastGift?.addedSeconds || !timerEnabled || reducedMotion || Date.now() - lastGift.at > GIFT_FX_WINDOW_MS) return;
    setBonus((b) => ({ key: lastGift.seq, seconds: b.seconds + lastGift.addedSeconds }));
    box.current?.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.07) rotate(-1deg)", backgroundColor: DESIGN_COLORS.green },
        { transform: "scale(0.98)", backgroundColor: DESIGN_COLORS.green, offset: 0.6 },
        { transform: "scale(1)" },
      ],
      { duration: 800, easing: "ease-out" },
    );
    const t = setTimeout(() => setBonus((b) => ({ ...b, seconds: 0 })), BONUS_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastGift?.seq]);

  return { box, ...bonus };
}
