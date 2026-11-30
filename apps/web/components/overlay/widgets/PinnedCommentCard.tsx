"use client";

import { useRef } from "react";
import type { PinnedComment } from "@tebak-kata/shared";
import { useAnchoredPos, type StagePos } from "../giftFx";

/** Layouts without a chat box. */
const FALLBACK_POS: StagePos = { left: 72, top: 1180, width: 430, height: 0 };

/** Pinned viewer comment, or the host's own message (styled as the live account), over the top of the chat box. */
export function PinnedCommentCard({ comment, reducedMotion }: { comment: PinnedComment | null | undefined; reducedMotion: boolean }) {
  const stage = useRef<HTMLDivElement>(null);
  const key = comment ? `${comment.username}:${comment.text}` : undefined;
  const chat = useAnchoredPos(stage, "[data-chat-anchor]", FALLBACK_POS, key);

  return (
    <>
      <div ref={stage} className="pointer-events-none absolute inset-0" />
      {comment && (
        // Over the top of the chat box, growing downward: above it is the question, which must stay visible.
        <div className="pointer-events-none absolute z-40" style={{ left: chat.left, top: chat.top, width: chat.width }}>
          {comment.fromHost ? (
            <div key={key} className={`cy-notice flex items-start gap-3 rounded-nb border-4 border-ink bg-ink p-3 text-white shadow-nb-md ${reducedMotion ? "" : "animate-pop-in"}`}>
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-3 border-yellow bg-pink font-display text-[28px] font-black uppercase text-ink">
                {comment.username[0] ?? "📢"}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {comment.username && (
                    <span className="truncate font-display text-[22px] font-black uppercase leading-none text-yellow">{comment.username}</span>
                  )}
                  <span className="shrink-0 rounded-full bg-pink px-2 py-0.5 font-display text-[14px] font-black uppercase leading-none text-ink">Host</span>
                </div>
                <div className="mt-1.5 line-clamp-4 break-words text-[24px] font-bold leading-tight">{comment.text}</div>
              </div>
            </div>
          ) : (
            <div key={key} className={`cy-notice flex items-center gap-3 rounded-nb border-4 border-ink bg-yellow p-3 shadow-nb-md ${reducedMotion ? "" : "animate-pop-in"}`}>
              <span className="shrink-0 text-[34px] leading-none">📌</span>
              {comment.avatarUrl && <img src={comment.avatarUrl} alt="" className="h-12 w-12 shrink-0 rounded-full border-3 border-ink bg-white object-cover" />}
              <div className="min-w-0 flex-1 text-ink">
                <div className="truncate font-display text-[22px] font-black uppercase leading-none">@{comment.username}</div>
                <div className="mt-1 line-clamp-2 text-[22px] font-bold leading-tight">{comment.text}</div>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
