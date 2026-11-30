"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DESIGN_COLORS, type LeaderboardEntry } from "@tebak-kata/shared";
import { GIFT_FX_WINDOW_MS, useGiftFx } from "../giftFx";

const ROW_PX = 62;
const DELTA_MS = 1800;

/**
 * Top 10 effects for point changes caused by a gift: rows flash green/red,
 * slide to their new rank, show a floating "+300"/"-100", and a score reset
 * blows the board up. Answer points never trigger any of it.
 */
export function useLeaderboardGiftFx(top: LeaderboardEntry[]) {
  const { lastGift, enabled, reducedMotion } = useGiftFx();
  const prev = useRef(new Map<string, { points: number; index: number }>());
  const rows = useRef(new Map<string, HTMLElement>());
  const board = useRef<HTMLDivElement>(null);
  const handled = useRef(0);
  const [deltas, setDeltas] = useState(() => new Map<string, number>());
  const [explosion, setExplosion] = useState(0);

  const live = Boolean(enabled && !reducedMotion && lastGift && lastGift.seq !== handled.current && Date.now() - lastGift.at < GIFT_FX_WINDOW_MS);
  /** Whether this row's point change (if any) comes from the pending gift — decided during render so numbers can count. */
  const countsFor = (userId: string) => live && (userId === lastGift?.userId || Boolean(lastGift?.hitsOthers));
  const signature = top.map((e) => `${e.userId}:${e.points}`).join("|");

  useLayoutEffect(() => {
    const before = prev.current;
    prev.current = new Map(top.map((e, index) => [e.userId, { points: e.points, index }]));
    if (!live || !lastGift) return;

    const changed = new Map<string, number>();
    top.forEach((e) => {
      const delta = e.points - (before.get(e.userId)?.points ?? 0);
      if (delta !== 0 && (e.userId === lastGift.userId || (lastGift.hitsOthers && delta < 0))) changed.set(e.userId, delta);
    });
    if (changed.size === 0 && !lastGift.reset) return;
    handled.current = lastGift.seq;

    if (lastGift.reset) {
      setExplosion((n) => n + 1);
      board.current?.animate(
        [
          { transform: "scale(1) rotate(0)", filter: "none" },
          { transform: "scale(1.08) rotate(-3deg)", filter: "brightness(1.6) saturate(2)" },
          { transform: "scale(0.94) rotate(3deg)" },
          { transform: "scale(1.03) rotate(-1deg)" },
          { transform: "scale(1) rotate(0)", filter: "none" },
        ],
        { duration: 700, easing: "ease-out" },
      );
    }

    top.forEach((e, index) => {
      const el = rows.current.get(e.userId);
      if (!el) return;
      const old = before.get(e.userId)?.index;
      if (lastGift.reset || old === undefined) {
        el.animate([{ transform: `translateY(${ROW_PX}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 450, delay: lastGift.reset ? 350 + index * 60 : 0, easing: "ease-out", fill: "backwards" });
      } else if (old !== index) {
        el.animate([{ transform: `translateY(${(old - index) * ROW_PX}px)` }, { transform: "none" }], { duration: 550, easing: "cubic-bezier(.2,.9,.3,1.2)" });
      }
      const delta = changed.get(e.userId);
      if (delta) {
        const tint = delta > 0 ? DESIGN_COLORS.green : DESIGN_COLORS.red;
        el.animate([{ boxShadow: `inset 0 0 0 999px ${tint}` }, { boxShadow: "inset 0 0 0 999px transparent" }], { duration: 1200, easing: "ease-out" });
      }
    });

    setDeltas(changed);
    const t = setTimeout(() => setDeltas(new Map()), DELTA_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, lastGift?.seq]);

  const rowRef = (userId: string) => (el: HTMLElement | null) => {
    if (el) rows.current.set(userId, el);
    else rows.current.delete(userId);
  };

  return { board, rowRef, deltas, explosion, countsFor };
}

/** "+300" / "-100" inside a row, next to the player's name; floats up and fades. */
export function PointDelta({ delta }: { delta: number }) {
  const up = delta > 0;
  return (
    <span
      className={`pointer-events-none relative z-10 shrink-0 rounded-full border-3 border-ink px-2.5 py-0.5 font-display text-[22px] font-black leading-none shadow-nb-sm ${up ? "bg-green text-ink" : "bg-red text-white"}`}
      style={{ animation: `delta-float ${DELTA_MS}ms ease-out both` }}
    >
      {up ? "+" : ""}
      {delta.toLocaleString("id-ID")}
    </span>
  );
}

const SHARD_COLORS = [DESIGN_COLORS.red, DESIGN_COLORS.yellow, DESIGN_COLORS.orange, DESIGN_COLORS.white];

/** Board pieces flying outward on a score reset. */
export function ShardBurst({ seed }: { seed: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[data-boom]")?.animate(
      [
        { transform: "translate(-50%, -50%) scale(0.3)", opacity: 1 },
        { transform: "translate(-50%, -50%) scale(1.6)", opacity: 1, offset: 0.4 },
        { transform: "translate(-50%, -50%) scale(2)", opacity: 0 },
      ],
      { duration: 800, easing: "ease-out", fill: "forwards" },
    );
    ref.current?.querySelectorAll<HTMLElement>("[data-shard]").forEach((el, i) => {
      const angle = (i / 18) * Math.PI * 2 + seed;
      const dist = 260 + ((i * 37) % 160);
      el.animate(
        [
          { transform: "translate(-50%, -50%) rotate(0)", opacity: 1 },
          { transform: `translate(calc(-50% + ${Math.cos(angle) * dist}px), calc(-50% + ${Math.sin(angle) * dist}px)) rotate(${(i % 2 ? 1 : -1) * 540}deg)`, opacity: 0 },
        ],
        { duration: 900, easing: "cubic-bezier(.1,.7,.3,1)", fill: "forwards" },
      );
    });
  }, [seed]);

  return (
    <div ref={ref} className="pointer-events-none absolute inset-0 z-20">
      <span data-boom className="absolute left-1/2 top-1/2 font-display text-[120px] leading-none opacity-0">
        💥
      </span>
      {Array.from({ length: 18 }, (_, i) => (
        <span
          key={i}
          data-shard
          className="absolute left-1/2 top-1/2 border-3 border-ink"
          style={{ width: 28 + (i % 4) * 10, height: 18 + (i % 3) * 10, backgroundColor: SHARD_COLORS[i % SHARD_COLORS.length] }}
        />
      ))}
    </div>
  );
}
