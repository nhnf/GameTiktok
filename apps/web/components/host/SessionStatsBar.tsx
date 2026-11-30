import type { EngagementStats } from "@tebak-kata/shared";
import type { StatItem } from "@/games/hostTypes";

/** Design System §23 — bottom SESSION STATS bar: shared engagement numbers + the active game's counters. */
export function SessionStatsBar({ stats, items, className = "" }: { stats: EngagementStats; items: StatItem[]; className?: string }) {
  const all: (Omit<StatItem, "value"> & { value: number | null })[] = [
    // Only known when connected to a real TikTok LIVE; "–" until then.
    { label: "👁 Penonton", value: stats.viewers ?? null, tone: "bg-red text-white" },
    { label: "Pemain", value: stats.totalPlayers, tone: "bg-blue" },
    { label: "Komentar", value: stats.totalComments, tone: "bg-white" },
    { label: "Tebakan/jawaban", value: stats.totalValidGuesses, tone: "bg-yellow" },
    ...items,
    { label: "Gift", value: stats.totalGifts, tone: "bg-pink" },
  ];

  return (
    <div className={`flex h-14 shrink-0 items-center gap-2 overflow-x-auto border-b-3 border-ink bg-paper px-3 lg:h-[72px] lg:gap-3 lg:border-b-0 lg:border-t-3 lg:px-5 ${className}`}>
      {all.map((item) => (
        <div key={item.label} className={`flex shrink-0 items-baseline gap-2 rounded-nb-sm border-2 border-ink px-3 py-1.5 shadow-nb-sm ${item.tone}`}>
          <span className="font-mono text-lg font-bold leading-none">{item.value?.toLocaleString("id-ID") ?? "–"}</span>
          <span className="text-[11px] font-bold uppercase tracking-wide">{item.label}</span>
        </div>
      ))}
    </div>
  );
}
