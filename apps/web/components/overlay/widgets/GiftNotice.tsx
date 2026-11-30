"use client";

import { useEffect, useRef, useState } from "react";
import { DEFAULT_GIFT_EFFECTS, giftTier, type GiftEffects, type GiftTier, type ServerEvent, type SessionGiftRewardView } from "@tebak-kata/shared";
import { playSfx, type SfxName } from "@/lib/sound";
import { formatAddedTime } from "@/lib/useLiveCountdown";
import { AnimatedNumber, useAnchoredPos, type StagePos } from "../giftFx";
import { Confetti } from "./Confetti";

type Reward = SessionGiftRewardView;

/** One on-screen notice; repeat gifts from the same viewer are folded into it while it shows. */
interface Notice {
  key: number;
  userId: string;
  username: string;
  avatarUrl?: string;
  giftName: string | null;
  count: number;
  coins: number;
  points: number;
  seconds: number;
  deducted: number;
  reset: boolean;
  newRank: number | null;
  rankRose: boolean;
  tier: GiftTier;
}


interface GiftNoticeProps {
  subscribe?: (listener: (event: ServerEvent & { seq: number }) => void) => () => void;
  lastEvent?: (ServerEvent & { seq: number }) | null;
  effects?: GiftEffects;
  soundEnabled: boolean;
  reducedMotion: boolean;
  onReward: (reward: Reward) => void;
  onShake: () => void;
}

const TIER_RANK: Record<GiftTier, number> = { small: 0, medium: 1, large: 2 };
const TIER_CARD: Record<GiftTier, string> = { small: "bg-white", medium: "bg-yellow", large: "bg-purple text-white" };
const TIER_SOUND: Record<GiftTier, SfxName> = { small: "giftSmall", medium: "giftMedium", large: "giftLarge" };

/** Where the game has no champions box (e.g. Tarik Tambang), use the right column. */
const FALLBACK_POS: StagePos = { left: 528, top: 1000, width: 480, height: 0 };

/** With several viewers waiting, notices shorten so a busy LIVE doesn't fall minutes behind. */
const noticeMs = (configuredMs: number, waiting: number) => (waiting >= 3 ? Math.min(configuredMs, 1500) : waiting >= 1 ? Math.min(configuredMs, 2500) : configuredMs);

const isSpecial = (r: Reward) => Boolean(r.isScoreReset) || (r.deductedOpponentPoints ?? 0) > 0;

/** Gift notification: card over the "Juara Bertahan" box (Top 10 and chat stay visible), with per-tier sound, confetti, shake and counting points. */
export function GiftNotice({ subscribe, lastEvent, effects = DEFAULT_GIFT_EFFECTS, soundEnabled, reducedMotion, onReward, onShake }: GiftNoticeProps) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [burst, setBurst] = useState(0);
  const current = useRef<Notice | null>(null);
  const queue = useRef<Reward[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const flash = useRef<HTMLDivElement>(null);
  const latest = useRef({ effects, soundEnabled, reducedMotion, onReward, onShake });
  latest.current = { effects, soundEnabled, reducedMotion, onReward, onShake };

  const fire = (n: Notice) => {
    const { effects: fx, soundEnabled: sound, reducedMotion: still } = latest.current;
    const tier = fx.tiers[n.tier];
    if (tier.sound) playSfx(n.reset ? "giftReset" : TIER_SOUND[n.tier], sound, fx.volume / 100);
    if (still) return;
    if (tier.confetti) setBurst((b) => b + 1);
    if (tier.shake) {
      latest.current.onShake();
      flash.current?.animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 450, easing: "ease-out" });
    }
  };

  const schedule = (n: Notice) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const next = queue.current.shift();
      current.current = null;
      setNotice(null);
      if (next) show(next);
    }, noticeMs(latest.current.effects.tiers[n.tier].durationSeconds * 1000, queue.current.length));
  };

  const show = (r: Reward) => {
    const n: Notice = {
      key: Date.now() + Math.random(),
      userId: r.userId,
      username: r.username,
      avatarUrl: r.avatarUrl,
      giftName: r.giftName ?? null,
      count: r.count,
      coins: r.coins,
      points: r.pointsAwarded,
      seconds: r.addedSeconds,
      deducted: r.deductedOpponentPoints ?? 0,
      reset: Boolean(r.isScoreReset),
      newRank: r.newRank ?? null,
      rankRose: Boolean(r.rankRose),
      tier: giftTier(latest.current.effects, r.coins, isSpecial(r)),
    };
    current.current = n;
    setNotice(n);
    fire(n);
    schedule(n);
  };

  const merge = (n: Notice, r: Reward) => {
    const coins = n.coins + r.coins;
    const tier = giftTier(latest.current.effects, coins, isSpecial(r) || n.reset || n.deducted > 0);
    const merged: Notice = {
      ...n,
      avatarUrl: r.avatarUrl ?? n.avatarUrl,
      giftName: n.giftName === (r.giftName ?? null) ? n.giftName : null,
      count: n.count + r.count,
      coins,
      // A reset sets the gifter's score rather than adding to it.
      points: r.isScoreReset ? r.pointsAwarded : n.points + r.pointsAwarded,
      seconds: n.seconds + r.addedSeconds,
      deducted: n.deducted + (r.deductedOpponentPoints ?? 0),
      reset: n.reset || Boolean(r.isScoreReset),
      newRank: r.newRank ?? n.newRank,
      rankRose: n.rankRose || Boolean(r.rankRose),
      tier: TIER_RANK[tier] > TIER_RANK[n.tier] ? tier : n.tier,
    };
    current.current = merged;
    setNotice(merged);
    fire(merged);
    schedule(merged);
  };

  const onEvent = (e: ServerEvent) => {
    if (e.type === "SESSION_ENDED" || e.type === "GAME_CHANGED") {
      // Queued notices belong to the old session/game; don't let them pop up on the end poster.
      clearTimeout(timer.current);
      queue.current = [];
      current.current = null;
      setNotice(null);
      return;
    }
    if (e.type !== "GIFT_REWARD") return;
    latest.current.onReward(e.payload);
    const n = current.current;
    if (!n) show(e.payload);
    else if (n.userId === e.payload.userId) merge(n, e.payload);
    else queue.current.push(e.payload);
  };
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => () => clearTimeout(timer.current), []);

  // Over the champions box; it moves while shown because the gift itself changes the Top 10 above it.
  const anchored = useAnchoredPos(flash, "[data-gift-anchor]", FALLBACK_POS, notice?.key);
  const pos = { left: anchored.left, top: anchored.top, width: anchored.width };
  useEffect(() => subscribe?.((e) => handler.current(e)), [subscribe]);
  useEffect(() => {
    if (!subscribe && lastEvent) handler.current(lastEvent);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastEvent?.seq, subscribe]);

  const motion = !reducedMotion;
  const tierFx = notice ? effects.tiers[notice.tier] : null;

  return (
    <>
      <div ref={flash} className="pointer-events-none absolute inset-0 z-[60] bg-white opacity-0" />
      {motion && burst > 0 && <Confetti key={burst} seed={burst * 7919} />}
      {notice && tierFx && (
        <div className="pointer-events-none absolute z-50" style={pos}>
          <div
            key={notice.key}
            className={`cy-notice relative flex w-full flex-col gap-3 rounded-nb border-5 border-ink p-4 shadow-nb-xl ${notice.reset ? "bg-red text-white" : TIER_CARD[notice.tier]} ${
              motion ? (notice.tier === "large" ? "animate-drop-in" : "animate-pop-in") : ""
            }`}
          >
            {notice.rankRose && notice.newRank !== null && (
              <div className={`absolute -right-4 -top-5 rotate-6 rounded-nb border-4 border-ink px-3 py-1 text-center text-ink shadow-nb-sm ${notice.newRank === 1 ? "bg-yellow" : "bg-green"}`}>
                <div className="font-display text-[14px] font-black uppercase leading-none">{notice.newRank === 1 ? "👑 TOP" : "▲ NAIK"}</div>
                <div className="font-display text-[32px] font-black leading-none">#{notice.newRank}</div>
              </div>
            )}
            <div className="flex items-center gap-3 pr-10">
              {notice.avatarUrl ? (
                <img src={notice.avatarUrl} alt="" className="h-16 w-16 shrink-0 rounded-full border-4 border-ink bg-white object-cover" />
              ) : (
                <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-4 border-ink bg-white text-[36px] leading-none">🎁</span>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate font-display text-[36px] font-black uppercase leading-none">@{notice.username}</div>
                <div className="mt-1 font-display text-[20px] uppercase leading-tight opacity-90">
                  kirim {notice.count > 1 ? `×${notice.count} ` : ""}
                  {notice.giftName ?? "gift"} · {notice.coins} koin
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-display uppercase leading-none">
              {notice.reset && <span className="rounded-full border-4 border-ink bg-ink px-4 py-1.5 text-[28px] font-black text-yellow">💥 RESET SKOR</span>}
              {notice.points > 0 && (
                <span className="rounded-nb border-4 border-ink bg-green px-4 py-1.5 text-[44px] font-black text-ink">
                  <AnimatedNumber value={notice.points} animate={motion && tierFx.countUp} prefix="+" fromZero /> POIN
                </span>
              )}
              {notice.deducted > 0 && (
                <span className="rounded-nb border-4 border-ink bg-red px-3 py-1.5 text-[28px] font-black text-white">
                  <AnimatedNumber value={notice.deducted} animate={motion && tierFx.countUp} prefix="-" fromZero /> LAWAN
                </span>
              )}
              {notice.seconds > 0 && (
                <span className="rounded-nb border-4 border-ink bg-blue px-3 py-1.5 text-[26px] font-black text-ink">⏰ +{formatAddedTime(notice.seconds)}</span>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
