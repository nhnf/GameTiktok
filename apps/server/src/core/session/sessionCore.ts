import {
  bossGoalTarget,
  resolveGiftRules,
  type ChampionEntry,
  type GiftGoalState,
  type GiftRules,
  type PinnedComment,
  type GameStateHost,
  type GameStatePublic,
  type GameType,
  type SessionSettings,
  type SessionStatus,
  type SessionSummary,
} from "@tebak-kata/shared";
import { prisma } from "../db.js";
import type { Broadcaster } from "../realtime/broadcaster.js";
import { createGameAdapters, type GameAdapters } from "../../games/registry.js";
import type { GameAdapter, GameAdapterContext } from "./gameAdapter.js";
import { LiveTimer } from "./liveTimer.js";
import { PlayerRegistry } from "./playerRegistry.js";
import { defaultSessionSettings, mergeSettings } from "./settings.js";
import { settingsStore } from "./settingsStore.js";
import { buildHostState, buildPublicState, type SessionSnapshot } from "./sessionViews.js";
import { env, isEnabledGame } from "../env.js";

type SessionListener = (reason: "HOST" | "TIMER") => void;

/**
 * Session state, settings and broadcasting. The lifecycle and comment/gift
 * ingestion rules live in `GameSessionManager` (sessionManager.ts).
 */
export abstract class SessionCore {
  protected sessionId: string | null = null;
  protected status: SessionStatus = "CREATED";
  protected activeGame: GameType = env.games[0];
  protected settings: SessionSettings = defaultSessionSettings();
  protected readonly players = new PlayerRegistry();
  protected totalComments = 0;
  protected totalValidGuesses = 0;
  protected totalGifts = 0;
  protected lastSessionSummary: SessionSummary | null = null;
  protected readonly endedListeners = new Set<SessionListener>();
  protected readonly timer: LiveTimer;
  protected giftGoal: GiftGoalState = { currentCoins: 0, targetCoins: 100, tier: 1, lastGifter: null };
  protected champions: ChampionEntry[] = [];
  protected viewerCount: number | null = null;
  private lastViewerPush = 0;
  protected pinnedComment: PinnedComment | null = null;
  private pinTimer: NodeJS.Timeout | undefined;
  private liveSourceProbe: (() => GameStateHost["liveSource"]) | null = null;
  private autoLiveProbe: (() => GameStateHost["autoLive"]) | null = null;
  readonly games: GameAdapters;

  constructor(protected readonly broadcaster: Broadcaster) {
    const ctx: GameAdapterContext = {
      getSessionId: () => this.sessionId,
      getOrCreatePlayer: (identity) => this.players.getOrCreate(identity, this.sessionId),
      toPlayerRef: (player) => this.players.toPlayerRef(player),
      broadcastFullState: () => this.broadcastFullState(),
      logEvent: (type, payload) => this.logEvent(type, payload),
      updateLeaderboard: () => this.broadcastLeaderboard(),
      countValidGuess: () => {
        this.totalValidGuesses++;
      },
    };
    this.games = createGameAdapters(broadcaster, ctx);
    this.timer = new LiveTimer({
      onOvertime: (graceEndsAt) => void this.enterOvertime(graceEndsAt).catch(logError("overtime")),
      onExpired: () => void this.endSession("TIMER").catch(logError("timer end")),
    });
  }

  /** Loads persisted settings (call once at startup). */
  async init(): Promise<void> {
    const stored = await settingsStore.load();
    if (stored) this.applySettings(mergeSettings(this.settings, stored));
    if (isEnabledGame(this.settings.activeGame)) this.activeGame = this.settings.activeGame;
    await this.refreshChampions();
  }

  async refreshChampions(): Promise<void> {
    try {
      const endedSessions = await prisma.liveSession.findMany({
        where: {
          status: "ENDED",
          ...(this.settings.championsResetAt && { endedAt: { gt: new Date(this.settings.championsResetAt) } }),
        },
        orderBy: { endedAt: "desc" },
        take: 200,
        include: {
          players: {
            orderBy: { points: "desc" },
            take: 1,
          },
        },
      });

      const map = new Map<string, ChampionEntry>();

      for (const session of endedSessions) {
        const top = session.players[0];
        if (top && (top.points > 0 || top.wins > 0)) {
          const existing = map.get(top.platformUserId);
          if (existing) {
            existing.championCount += 1;
            existing.totalPoints = (existing.totalPoints ?? 0) + top.points;
            if (top.avatarUrl) existing.avatarUrl = top.avatarUrl;
            if (top.username) existing.username = top.username;
          } else {
            map.set(top.platformUserId, {
              userId: top.platformUserId,
              username: top.username,
              displayName: top.displayName ?? undefined,
              avatarUrl: top.avatarUrl ?? undefined,
              championCount: 1,
              totalPoints: top.points,
              lastSessionDate: session.endedAt?.toISOString() || session.startedAt.toISOString(),
            });
          }
        }
      }

      this.champions = [...map.values()]
        .sort((a, b) => {
          // 1. Paling banyak kali juara (descending)
          if (b.championCount !== a.championCount) {
            return b.championCount - a.championCount;
          }
          // 2. Baru saja juara (sesi terbaru di atas)
          const timeA = a.lastSessionDate ? new Date(a.lastSessionDate).getTime() : 0;
          const timeB = b.lastSessionDate ? new Date(b.lastSessionDate).getTime() : 0;
          if (timeB !== timeA) {
            return timeB - timeA;
          }
          // Fallback poin
          return (b.totalPoints ?? 0) - (a.totalPoints ?? 0);
        })
        .slice(0, 5);
    } catch (err) {
      console.error("[champions] failed to fetch champions:", err);
    }
  }

  /** Clears the champions list without deleting session history (export still has it). */
  async clearChampions(): Promise<void> {
    this.settings = { ...this.settings, championsResetAt: new Date().toISOString() };
    await settingsStore.save(this.settings);
    await this.refreshChampions();
    this.broadcastFullState();
  }

  async removeChampion(userId: string): Promise<void> {
    try {
      const players = await prisma.sessionPlayer.findMany({ where: { platformUserId: userId }, select: { id: true } });
      const ids = players.map((p) => p.id);
      if (ids.length > 0) {
        await prisma.mathAnswer.deleteMany({ where: { playerId: { in: ids } } }).catch(() => {});
        await prisma.puzzleGuess.deleteMany({ where: { playerId: { in: ids } } }).catch(() => {});
        await prisma.tekaKataFoundWord.deleteMany({ where: { playerId: { in: ids } } }).catch(() => {});
        await prisma.sessionPlayer.deleteMany({ where: { id: { in: ids } } }).catch(() => {});
      }
      await this.refreshChampions();
      this.broadcastFullState();
    } catch (err) {
      console.error("[champions] failed to remove champion:", err);
    }
  }

  async exportSessionsForChampions() {
    const sessions = await prisma.liveSession.findMany({
      where: { status: "ENDED" },
      orderBy: { endedAt: "desc" },
      include: {
        players: {
          select: {
            platformUserId: true,
            username: true,
            displayName: true,
            avatarUrl: true,
            points: true,
            wins: true,
            guesses: true,
          },
        },
      },
    });

    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      sessions: sessions.map((s) => ({
        id: s.id,
        status: s.status,
        activeGame: s.activeGame,
        settingsJson: s.settingsJson,
        startedAt: s.startedAt.toISOString(),
        endedAt: s.endedAt?.toISOString() ?? null,
        players: s.players.map((p) => ({
          platformUserId: p.platformUserId,
          username: p.username,
          displayName: p.displayName,
          avatarUrl: p.avatarUrl,
          points: p.points,
          wins: p.wins,
          guesses: p.guesses,
        })),
      })),
    };
  }

  async importAndMergeSessions(payload: { sessions?: any[] }): Promise<{ addedSessions: number; updatedChampions: ChampionEntry[] }> {
    let addedCount = 0;
    const incomingSessions = Array.isArray(payload?.sessions) ? payload.sessions : [];

    for (const session of incomingSessions) {
      if (!session.id || !session.startedAt) continue;

      // 1. Skip if session ID already exists in this database
      const existingById = await prisma.liveSession.findUnique({
        where: { id: session.id },
        select: { id: true },
      });
      if (existingById) continue;

      const startedAt = new Date(session.startedAt);
      const endedAt = session.endedAt ? new Date(session.endedAt) : null;

      // 2. Skip if an identical startedAt + endedAt session already exists
      if (endedAt) {
        const existingByTime = await prisma.liveSession.findFirst({
          where: {
            status: "ENDED",
            startedAt,
            endedAt,
          },
          select: { id: true },
        });
        if (existingByTime) continue;
      }

      // 3. Create session and associated players
      const validPlayers = (session.players || []).filter((p: any) => p.platformUserId && p.username);

      await prisma.liveSession.create({
        data: {
          id: session.id,
          status: "ENDED",
          activeGame: session.activeGame || "TEBAK_KATA",
          settingsJson: session.settingsJson || "{}",
          startedAt,
          endedAt,
          players: {
            create: validPlayers.map((p: any) => ({
              platformUserId: String(p.platformUserId),
              username: String(p.username),
              displayName: p.displayName ? String(p.displayName) : null,
              avatarUrl: p.avatarUrl ? String(p.avatarUrl) : null,
              points: typeof p.points === "number" ? p.points : 0,
              wins: typeof p.wins === "number" ? p.wins : 0,
              guesses: typeof p.guesses === "number" ? p.guesses : 0,
            })),
          },
        },
      });

      addedCount++;
    }

    await this.refreshChampions();
    this.broadcastFullState();

    return {
      addedSessions: addedCount,
      updatedChampions: this.champions,
    };
  }

  // Typed access for the game routers --------------------------------------
  getTebakKataAdapter() {
    return this.games.TEBAK_KATA;
  }
  getTekaKataAdapter() {
    return this.games.TEKA_KATA;
  }
  getMatematikaAdapter() {
    return this.games.MATEMATIKA;
  }
  getMathBattleAdapter() {
    return this.games.MATEMATIKA_BATTLE;
  }
  getAutoBattleAdapter() {
    return this.games.AUTO_BATTLE;
  }
  getCurrentAdapter(): GameAdapter {
    return this.games[this.activeGame];
  }
  getActiveGame(): GameType {
    return this.activeGame;
  }
  getStatus(): SessionStatus {
    return this.status;
  }
  getSettings(): SessionSettings {
    return this.settings;
  }
  isLive(): boolean {
    return this.status === "ACTIVE" || this.status === "PAUSED";
  }
  /** Lets the host dashboard show the live source's connection status. */
  setLiveSourceProbe(probe: () => GameStateHost["liveSource"]): void {
    this.liveSourceProbe = probe;
  }

  /** Lets the host dashboard show the Streamlabs auto-live countdown. */
  setAutoLiveProbe(probe: () => GameStateHost["autoLive"]): void {
    this.autoLiveProbe = probe;
  }

  /** Called whenever a session ends (host, timer, or error). */
  onSessionEnded(listener: SessionListener): () => void {
    this.endedListeners.add(listener);
    return () => this.endedListeners.delete(listener);
  }

  protected abstract enterOvertime(graceEndsAt: Date): Promise<void>;
  abstract endSession(reason?: "HOST" | "TIMER"): Promise<SessionSummary>;

  // ---------------------------------------------------------------------
  // Settings & state
  // ---------------------------------------------------------------------

  updateSettings(partial: Partial<SessionSettings>): SessionSettings {
    this.applySettings(mergeSettings(this.settings, partial));
    void settingsStore.save(this.settings);
    this.broadcastFullState();
    return this.settings;
  }

  /**
   * TikTok reports viewers every few seconds; dashboards pick it up with the next full state.
   * shortcut: pushes at most every 5 s on its own, so the number can lag that much.
   */
  setViewerCount(count: number | null): void {
    if (count === this.viewerCount) return;
    this.viewerCount = count;
    if (Date.now() - this.lastViewerPush < 5000) return;
    this.lastViewerPush = Date.now();
    this.broadcastFullState();
  }

  /** Host highlights a viewer comment on the overlay; null removes it. */
  setPinnedComment(comment: PinnedComment | null, durationSeconds?: number): void {
    clearTimeout(this.pinTimer);
    this.pinnedComment = comment && durationSeconds ? { ...comment, expiresAt: new Date(Date.now() + durationSeconds * 1000).toISOString() } : comment;
    if (comment && durationSeconds) {
      this.pinTimer = setTimeout(() => this.setPinnedComment(null), durationSeconds * 1000);
      this.pinTimer.unref?.();
    }
    this.broadcastFullState();
  }

  /** Effective gift rules of a game (the active one by default). */
  giftRulesFor(game: GameType = this.activeGame): GiftRules {
    return resolveGiftRules(this.settings, game);
  }

  /** Returns settings with part of one game's gift rules replaced. */
  protected withGiftRules(settings: SessionSettings, game: GameType, patch: Partial<GiftRules>): SessionSettings {
    return { ...settings, giftRules: { ...settings.giftRules, [game]: { ...resolveGiftRules(settings, game), ...patch } } };
  }

  setGiftGoalCoins(coins: number): void {
    this.applySettings(this.withGiftRules(this.settings, this.activeGame, { bossGoalCoins: Math.max(1, Math.round(coins)) }));
    void settingsStore.save(this.settings);
    this.broadcaster.publish({
      type: "GIFT_GOAL_UPDATED",
      payload: { ...this.giftGoal },
    });
    this.broadcastFullState();
  }

  setLiveTimerSecondsPerCoin(seconds: number): void {
    this.applySettings(this.withGiftRules(this.settings, this.activeGame, { secondsPerCoin: Math.max(0, Math.round(seconds)) }));
    void settingsStore.save(this.settings);
    this.broadcastFullState();
  }

  /** Pushes settings into the game modules that read them live. */
  protected applySettings(settings: SessionSettings): void {
    this.settings = settings;
    const rules = resolveGiftRules(settings, this.activeGame);
    this.giftGoal.targetCoins = bossGoalTarget(rules, this.giftGoal.tier);
    // The host may lower the target mid-session; progress must not read above it.
    this.giftGoal.currentCoins = Math.max(0, Math.min(this.giftGoal.currentCoins, this.giftGoal.targetCoins - 1));
    this.giftGoal.bossMultiplier = this.activeGame === "MATEMATIKA" ? rules.bossMultiplier : undefined;
    this.timer.setSecondsPerCoin(rules.secondsPerCoin);
    this.timer.setMaxMinutes(rules.maxSessionMinutes);
    this.games.MATEMATIKA.setBossMultiplier(resolveGiftRules(settings, "MATEMATIKA").bossMultiplier);
    this.games.TEBAK_KATA.updateSettings(settings);
    if (settings.tekaKata) this.games.TEKA_KATA.updateConfig(settings.tekaKata);
    if (settings.matematika) this.games.MATEMATIKA.updateConfig(settings.matematika);
  }

  protected snapshot(): SessionSnapshot {
    const live = this.isLive() && this.sessionId !== null;
    return {
      sessionId: this.sessionId,
      status: this.status,
      activeGame: this.activeGame,
      settings: this.settings,
      leaderboard: this.players.leaderboard(),
      timer: live && this.timer.enabled ? this.timer.view() : null,
      giftGoal: { ...this.giftGoal },
      champions: this.champions,
      lastSessionSummary: this.lastSessionSummary,
      stats: {
        totalPlayers: this.players.size,
        totalComments: this.totalComments,
        totalValidGuesses: this.totalValidGuesses,
        totalGifts: this.totalGifts,
        viewers: this.viewerCount,
      },
      liveSource: this.liveSourceProbe?.() ?? null,
      autoLive: this.autoLiveProbe?.() ?? null,
      pinnedComment: this.pinnedComment,
    };
  }

  getPublicState(): GameStatePublic {
    return buildPublicState(this.snapshot(), this.games);
  }

  getHostState(): GameStateHost {
    return buildHostState(this.snapshot(), this.games);
  }

  broadcastFullState(): void {
    const snapshot = this.snapshot();
    this.broadcaster.publish({ type: "SESSION_STATE", payload: buildPublicState(snapshot, this.games) }, "overlay");
    this.broadcaster.publish({ type: "SESSION_STATE_HOST", payload: buildHostState(snapshot, this.games) }, "host");
  }

  broadcastLeaderboard(): void {
    this.broadcaster.publish({ type: "LEADERBOARD_UPDATED", payload: { leaderboard: this.players.leaderboard() } });
  }

  protected async persistStatus(): Promise<void> {
    if (!this.sessionId) return;
    await prisma.liveSession
      .update({ where: { id: this.sessionId }, data: { status: this.status, activeGame: this.activeGame } })
      .catch(logError("persist status"));
  }

  async logEvent(type: string, payload: unknown): Promise<void> {
    if (!this.sessionId) return;
    try {
      await prisma.gameEvent.create({ data: { sessionId: this.sessionId, type, payloadJson: JSON.stringify(payload) } });
    } catch (err) {
      console.error("[session] logEvent error:", err);
    }
  }
}
export function logError(what: string) {
  return (err: unknown) => console.error(`[session] ${what} failed:`, err);
}
