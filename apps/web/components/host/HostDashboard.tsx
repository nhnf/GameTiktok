"use client";

import type { BattleGiftLogView, BattleSnapshot, ChatMessageView, GameStateHost, ServerEvent } from "@tebak-kata/shared";
import type { AppConfig } from "@/lib/api";
import { useAppConfig } from "@/lib/useAppConfig";
import { useGameSocket, type ConnectionStatus, type LiveComment } from "@/lib/useGameSocket";
import { HOST_GAMES } from "@/games/hostRegistry";
import { Button } from "@/components/ui/Button";
import { Sidebar } from "@/components/shell/Sidebar";
import { Topbar } from "@/components/shell/Topbar";
import { GiftLogPanel } from "./GiftLogPanel";
import { HostMessageCard } from "./HostMessageCard";
import { OverlayThemeCard } from "./OverlayThemeCard";
import { AutoLiveCard } from "./AutoLiveCard";
import { LiveChatPanel } from "./LiveChatPanel";
import { LeaderboardCard } from "./LeaderboardCard";
import { SessionLiveCard } from "./SessionLiveCard";
import { SessionStartCard } from "./SessionStartCard";
import { SessionStatsBar } from "./SessionStatsBar";
import { QuickGiftTestCard } from "./QuickGiftTestCard";
import { ChampionsHostCard } from "./ChampionsHostCard";

/** Design System §23 / PLAN §9 — Host Dashboard. */
export function HostDashboard({ token, signOut }: { token: string; signOut?: () => void }) {
  const { status, hostState, chatLog, commentLog, battleFrame, battleGiftLog, subscribeEvents } = useGameSocket("host", token);
  const { config, failed } = useAppConfig();

  return (
    <div className="h-screen">
      <HostDashboardView
        token={token}
        socketStatus={status}
        hostState={hostState}
        chatLog={chatLog}
        commentLog={commentLog}
        config={config}
        configFailed={failed}
        battleFrame={battleFrame}
        battleGiftLog={battleGiftLog}
        subscribeEvents={subscribeEvents}
        onSignOut={signOut}
      />
    </div>
  );
}

export interface HostDashboardViewProps {
  token: string;
  socketStatus: ConnectionStatus;
  hostState: GameStateHost | null;
  chatLog: ChatMessageView[];
  /** Every comment (live host socket only). */
  commentLog?: LiveComment[];
  config: AppConfig | null;
  configFailed: boolean;
  battleFrame?: BattleSnapshot | null;
  battleGiftLog?: BattleGiftLogView[];
  /** Live event stream for the gift history panel (absent in the dev preview). */
  subscribeEvents?: (listener: (event: ServerEvent & { seq: number }) => void) => () => void;
  onSignOut?: () => void;
}

export function HostDashboardView({
  token,
  socketStatus,
  hostState,
  chatLog,
  commentLog,
  config,
  configFailed,
  battleFrame = null,
  battleGiftLog = [],
  subscribeEvents,
  onSignOut,
}: HostDashboardViewProps) {
  const sessionStatus = hostState?.status ?? "CREATED";
  const live = sessionStatus === "ACTIVE" || sessionStatus === "PAUSED";
  const game = HOST_GAMES[hostState?.activeGame ?? "TEBAK_KATA"];
  const gameProps = hostState ? { token, hostState, chatLog, battleFrame, battleGiftLog } : null;

  return (
    // Phone: the whole page scrolls (topbar scrolls away, stats stick on top). Desktop (lg): fixed frame, each column scrolls.
    <div className="flex h-full flex-col overflow-y-auto bg-paper text-ink lg:overflow-hidden">
      <Topbar
        token={token}
        activeGame={hostState?.activeGame ?? "TEBAK_KATA"}
        status={sessionStatus}
        socketStatus={socketStatus}
        config={config}
        timer={hostState?.timer ?? null}
        liveSource={hostState?.liveSource ?? null}
        onSignOut={onSignOut}
      />
      <div className="flex flex-1 lg:min-h-0">
        <Sidebar active="/host" />
        <main className="bg-dots flex min-w-0 flex-1 flex-col gap-4 p-3 lg:min-h-0 lg:flex-row lg:gap-5 lg:overflow-hidden lg:p-5">
          {socketStatus === "unauthorized" ? (
            <div className="m-auto max-w-md rounded-nb border-3 border-ink bg-white p-6 text-center shadow-nb-md">
              <p className="mb-4 font-bold">Host token ditolak server. Masukkan token yang benar (lihat HOST_TOKEN di apps/server/.env).</p>
              {onSignOut && <Button onClick={onSignOut}>Masukkan ulang token</Button>}
            </div>
          ) : !gameProps ? (
            <p className="m-auto text-sm font-bold text-muted">{socketStatus === "closed" ? "Server game tidak terhubung — menyambung ulang..." : "Memuat dashboard..."}</p>
          ) : (
            <>
              <SessionStatsBar stats={gameProps.hostState.stats} items={game.stats(gameProps.hostState)} className="sticky top-0 z-30 -mx-3 -mt-3 lg:hidden" />
              <div className="flex w-full flex-col gap-4 lg:w-[460px] lg:shrink-0 lg:gap-5 lg:overflow-y-auto lg:pb-2 lg:pr-2">
                {!live && <SessionStartCard token={token} hostState={hostState} config={config} configFailed={configFailed} />}
                <AutoLiveCard token={token} state={hostState?.autoLive} />
                <game.Main {...gameProps} />
                {live && hostState && <SessionLiveCard token={token} hostState={hostState} />}
                {live && <HostMessageCard token={token} pinned={hostState?.pinnedComment} />}
                {live && <QuickGiftTestCard token={token} />}
                <OverlayThemeCard token={token} current={hostState?.overlayTheme} />
              </div>
              <div className="flex flex-col gap-4 lg:min-h-0 lg:min-w-[260px] lg:flex-1 lg:pb-2">
                {subscribeEvents && (
                  <div className="flex h-[320px] min-h-[190px] flex-col lg:h-[34%]">
                    <GiftLogPanel token={token} sessionId={hostState?.sessionId ?? null} subscribeEvents={subscribeEvents} />
                  </div>
                )}
                <div className="flex h-[70vh] min-h-0 flex-col lg:h-auto lg:flex-1">
                  {game.Middle ? <game.Middle {...gameProps} /> : <LiveChatPanel token={token} chatLog={chatLog} comments={commentLog} pinned={hostState?.pinnedComment} canSend={sessionStatus === "ACTIVE"} paused={sessionStatus === "PAUSED"} />}
                </div>
              </div>
              <div className="flex w-full flex-col gap-4 pb-2 lg:min-h-0 lg:w-[300px] lg:shrink-0 lg:overflow-y-auto lg:pr-2">
                {game.Side ? <game.Side {...gameProps} /> : <LeaderboardCard entries={hostState?.leaderboard ?? []} />}
                <ChampionsHostCard token={token} champions={hostState?.champions} />
              </div>
            </>
          )}
        </main>
      </div>
      {hostState && <SessionStatsBar stats={hostState.stats} items={game.stats(hostState)} className="hidden lg:flex" />}
    </div>
  );
}
