"use client";

import { useEffect, useRef, useState } from "react";
import type { ServerEvent } from "@tebak-kata/shared";
import { useAnchoredPos, type StagePos } from "../giftFx";

type Follower = Extract<ServerEvent, { type: "NEW_FOLLOWER" }>["payload"] & { key: number };

const SHOW_MS = 2600;
const HEIGHT = 92;
/** Layouts without a chat box: the left column, above TikTok's own comment area. */
const FALLBACK_POS: StagePos = { left: 72, top: 1100, width: 430, height: 180 };
const HEARTS = [
  { left: "8%", delay: 0, size: 34 },
  { left: "26%", delay: 180, size: 26 },
  { left: "48%", delay: 90, size: 38 },
  { left: "68%", delay: 260, size: 28 },
  { left: "86%", delay: 140, size: 32 },
];

interface FollowNoticeProps {
  subscribe?: (listener: (event: ServerEvent & { seq: number }) => void) => () => void;
  lastEvent?: (ServerEvent & { seq: number }) | null;
  reducedMotion: boolean;
}

/** "💖 @nama baru follow!" ribbon over the bottom of the chat box, one follower at a time. */
export function FollowNotice({ subscribe, lastEvent, reducedMotion }: FollowNoticeProps) {
  const [current, setCurrent] = useState<Follower | null>(null);
  const queue = useRef<Follower[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const showing = useRef(false);
  const stage = useRef<HTMLDivElement>(null);

  const show = (f: Follower) => {
    showing.current = true;
    setCurrent(f);
    timer.current = setTimeout(() => {
      const next = queue.current.shift();
      if (next) show(next);
      else {
        showing.current = false;
        setCurrent(null);
      }
    }, SHOW_MS);
  };
  const onEvent = (e: ServerEvent) => {
    if (e.type === "SESSION_ENDED" || e.type === "GAME_CHANGED") {
      clearTimeout(timer.current);
      queue.current = [];
      showing.current = false;
      setCurrent(null);
      return;
    }
    if (e.type !== "NEW_FOLLOWER") return;
    const f = { ...e.payload, key: Date.now() + Math.random() };
    if (showing.current) queue.current.push(f);
    else show(f);
  };
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => subscribe?.((e) => handler.current(e)), [subscribe]);
  useEffect(() => {
    if (!subscribe && lastEvent) handler.current(lastEvent);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastEvent?.seq, subscribe]);

  const chat = useAnchoredPos(stage, "[data-chat-anchor]", FALLBACK_POS, current?.key);
  const motion = !reducedMotion;

  return (
    <>
      <div ref={stage} className="pointer-events-none absolute inset-0" />
      {current && (
        <div
          className="pointer-events-none absolute z-50"
          style={{ left: chat.left, top: chat.top + chat.height - HEIGHT - 10, width: chat.width }}
        >
          {motion &&
            HEARTS.map((h, i) => (
              <span
                key={`${current.key}-${i}`}
                className="absolute bottom-[60px] leading-none"
                style={{ left: h.left, fontSize: h.size, animation: `heart-float 1600ms ease-out ${h.delay}ms both` }}
              >
                💖
              </span>
            ))}
          <div
            key={current.key}
            className={`cy-notice flex items-center gap-3 rounded-full border-4 border-ink bg-pink px-3 shadow-nb-md ${motion ? "animate-slide-in-right" : ""}`}
            style={{ height: HEIGHT }}
          >
            {current.avatarUrl ? (
              <img src={current.avatarUrl} alt="" className="h-16 w-16 shrink-0 rounded-full border-3 border-ink bg-white object-cover" />
            ) : (
              <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-3 border-ink bg-white text-[32px] leading-none">💖</span>
            )}
            <div className="min-w-0 flex-1 text-ink">
              <div className="truncate font-display text-[30px] font-black uppercase leading-none">@{current.username}</div>
              <div className="mt-1 font-display text-[20px] uppercase leading-none">
                Baru follow! Makasih 💖{current.bonusPoints > 0 ? ` +${current.bonusPoints} poin` : ""}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
