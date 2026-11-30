"use client";

import { createContext, useContext, useEffect, useRef, useState, type RefObject } from "react";
import { OVERLAY_WIDTH } from "./overlayOptions";

/** The latest gift, so the Top 10 can tell gift-caused point changes from answer points. */
export interface LastGift {
  seq: number;
  at: number;
  userId: string;
  /** Opponent penalty or reset: other players' drops are gift effects too. */
  hitsOthers: boolean;
  reset: boolean;
  addedSeconds: number;
}

export interface GiftFxValue {
  lastGift: LastGift | null;
  /** Host toggle (Gift LIVE → efek papan skor). */
  enabled: boolean;
  /** Host toggle (Gift LIVE → efek tambah waktu). */
  timerEnabled: boolean;
  /** Gift points per coin in the active game, for the "1 KOIN = 100 POIN" badge. */
  pointsPerCoin: number;
  reducedMotion: boolean;
}

export const GiftFxContext = createContext<GiftFxValue>({ lastGift: null, enabled: false, timerEnabled: false, pointsPerCoin: 0, reducedMotion: true });

export const useGiftFx = () => useContext(GiftFxContext);

/** Leaderboard updates arrive right after GIFT_REWARD; changes later than this aren't the gift's. */
export const GIFT_FX_WINDOW_MS = 2500;

/** Counts from the previously shown value (or 0 with `fromZero`) to `value` when `animate`, else jumps. */
export function AnimatedNumber({ value, animate, durationMs = 700, prefix = "", fromZero = false }: { value: number; animate: boolean; durationMs?: number; prefix?: string; fromZero?: boolean }) {
  const from = useRef(animate && fromZero ? 0 : value);
  const [shown, setShown] = useState(from.current);

  useEffect(() => {
    if (!animate || from.current === value) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    const begin = from.current;
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const current = Math.round(begin + (value - begin) * eased);
      from.current = current;
      setShown(current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // `animate` is read when the value changes only, so it turning off mid-count doesn't cut the count short.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, durationMs]);

  return (
    <>
      {prefix}
      {shown.toLocaleString("id-ID")}
    </>
  );
}

/** A box on the 1080-wide stage, in stage pixels. */
export type StagePos = { left: number; top: number; width: number; height: number };

/**
 * Tracks the element matching `selector` in stage pixels while `active` is set, every frame: the
 * boxes notices sit on move when the Top 10 / chat above them change. `stage` must cover the whole
 * stage (it may be scaled down to fit the window).
 */
export function useAnchoredPos(stage: RefObject<HTMLElement>, selector: string, fallback: StagePos, active: unknown): StagePos {
  const [pos, setPos] = useState(fallback);
  useEffect(() => {
    if (active === undefined || active === null) return;
    let frame = 0;
    const measure = () => {
      const anchor = document.querySelector(selector);
      let next = fallback;
      if (stage.current && anchor) {
        const s = stage.current.getBoundingClientRect();
        const a = anchor.getBoundingClientRect();
        const scale = s.width / OVERLAY_WIDTH || 1;
        next = { left: (a.left - s.left) / scale, top: (a.top - s.top) / scale, width: a.width / scale, height: a.height / scale };
      }
      setPos((p) => (Object.keys(p).every((k) => Math.abs(p[k as keyof StagePos] - next[k as keyof StagePos]) < 1) ? p : next));
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, selector]);
  return pos;
}
