import {
  bossGoalTarget,
  giftOutcome,
  resolveGiftRules,
  type GameType,
  type IncomingComment,
  type IncomingGift,
  type SessionGiftRewardView,
  type SessionSettings,
  type SessionSummary,
} from "@tebak-kata/shared";
import { prisma } from "../db.js";
import { mergeSettings } from "./settings.js";
import { settingsStore } from "./settingsStore.js";
import { buildSummary, collectProgress } from "./sessionViews.js";
import { giftCoinValue } from "./giftValue.js";
import { SessionCore, logError } from "./sessionCore.js";
import { isEnabledGame } from "../env.js";
import type { PlayerIdentity } from "./gameAdapter.js";

/**
 * One LIVE session at a time: owns the shared player list/leaderboard, the
 * session countdown and which game module is active. Every game lives in
 * `src/games/<game>` and plugs in through the `GameAdapter` contract.
 */
const GIFT_LOG_LIMIT = 300;

export class GameSessionManager extends SessionCore {
  /** Viewers already thanked for following this session (TikTok re-sends follow on follow/unfollow). */
  private readonly followers = new Set<string>();
  /** Newest first, for the host dashboard's gift history (survives a dashboard reload). */
  private giftLog: SessionGiftRewardView[] = [];

  getGiftLog(): SessionGiftRewardView[] {
    return this.giftLog;
  }

  // ---------------------------------------------------------------------
  // Session lifecycle (PRD sections 28–30)
  // ---------------------------------------------------------------------

  async startSession(overrides?: Partial<SessionSettings>): Promise<void> {
    if (this.isLive()) throw new Error("Sesi LIVE masih berjalan — akhiri dulu sebelum memulai sesi baru.");
    if (overrides?.activeGame !== undefined && !isEnabledGame(overrides.activeGame)) throw new Error("Game tidak dikenal.");

    if (overrides?.mathBattle) {
      await this.games.MATEMATIKA_BATTLE.initialize();
      await this.games.MATEMATIKA_BATTLE.saveConfig(overrides.mathBattle);
    }
    let settings = mergeSettings(this.settings, overrides);
    this.activeGame = settings.activeGame ?? this.activeGame;
    // The start form's timer rate / gift goal belong to the game being started.
    const startRules = {
      ...(overrides?.liveTimer?.secondsPerCoin !== undefined && { secondsPerCoin: overrides.liveTimer.secondsPerCoin }),
      ...(overrides?.giftGoalCoins !== undefined && { bossGoalCoins: overrides.giftGoalCoins }),
    };
    if (Object.keys(startRules).length) settings = this.withGiftRules(settings, this.activeGame, startRules);
    this.giftGoal = { currentCoins: 0, targetCoins: 0, tier: 1, lastGifter: null };
    this.applySettings({ ...settings, activeGame: this.activeGame });
    void settingsStore.save(this.settings);

    this.players.clear();
    this.followers.clear();
    this.giftLog = [];
    this.setPinnedComment(null);
    this.totalComments = 0;
    this.totalValidGuesses = 0;
    this.totalGifts = 0;
    this.lastSessionSummary = null;

    const row = await prisma.liveSession.create({
      data: { status: "ACTIVE", activeGame: this.activeGame, settingsJson: JSON.stringify(this.settings) },
    });
    this.sessionId = row.id;
    this.status = "ACTIVE";
    this.timer.start(this.settings.liveTimer);

    try {
      await Promise.all(Object.values(this.games).map((game) => game.initialize()));
      await this.getCurrentAdapter().start(this.settings);
    } catch (err) {
      // Roll back so the host can fix the problem (e.g. an empty word bank) and retry.
      this.timer.stop();
      await Promise.all(Object.values(this.games).map((game) => game.stop().catch(() => {})));
      await prisma.liveSession.update({ where: { id: row.id }, data: { status: "ENDED", endedAt: new Date() } }).catch(() => {});
      this.sessionId = null;
      this.status = "CREATED";
      this.broadcastFullState();
      throw err;
    }

    await this.logEvent("SESSION_STARTED", { activeGame: this.activeGame });
    this.broadcastFullState();
  }

  async pauseSession(): Promise<void> {
    if (this.status !== "ACTIVE") throw new Error("Sesi tidak sedang berjalan.");
    this.status = "PAUSED";
    this.timer.pause();
    await this.getCurrentAdapter().pause();
    await this.persistStatus();
    await this.logEvent("SESSION_PAUSED", {});
    this.broadcaster.publish({ type: "SESSION_PAUSED", payload: {} });
    this.broadcastFullState();
  }

  async resumeSession(): Promise<void> {
    if (this.status !== "PAUSED") throw new Error("Sesi tidak sedang dijeda.");
    if (this.timer.isOvertime) {
      throw new Error("Waktu LIVE sudah habis — tambah waktu (+5/+10 menit) atau tunggu gift untuk melanjutkan.");
    }
    await this.resumeInternal();
  }

  protected async resumeInternal(): Promise<void> {
    this.status = "ACTIVE";
    this.timer.resume();
    await this.getCurrentAdapter().resume();
    await this.persistStatus();
    await this.logEvent("SESSION_RESUMED", {});
    this.broadcaster.publish({ type: "SESSION_RESUMED", payload: {} });
    this.broadcastFullState();
  }

  protected async enterOvertime(graceEndsAt: Date): Promise<void> {
    if (this.status !== "ACTIVE") return;
    this.status = "PAUSED";
    await this.getCurrentAdapter().pause();
    await this.persistStatus();
    await this.logEvent("LIVE_TIMER_OVERTIME", { graceEndsAt: graceEndsAt.toISOString() });
    const graceSeconds = Math.round((graceEndsAt.getTime() - Date.now()) / 1000);
    this.broadcaster.publish({ type: "LIVE_TIMER_OVERTIME", payload: { graceEndsAt: graceEndsAt.toISOString(), graceSeconds } });
    this.broadcaster.publish({ type: "SESSION_PAUSED", payload: {} });
    this.broadcastFullState();
  }

  async endSession(reason: "HOST" | "TIMER" = "HOST"): Promise<SessionSummary> {
    if (!this.sessionId || !this.isLive()) throw new Error("Belum ada sesi LIVE yang berjalan.");
    const sessionId = this.sessionId;

    this.timer.stop();
    for (const game of Object.values(this.games)) await game.stop().catch(logError(`stop ${game.gameType}`));

    const summary = buildSummary(sessionId, this.snapshot(), collectProgress(this.games));
    await this.players.persistScores().catch(logError("persist final scores"));
    this.status = "ENDED";
    await prisma.liveSession
      .update({ where: { id: sessionId }, data: { status: "ENDED", endedAt: new Date() } })
      .catch(logError("persist end"));
    await this.logEvent("SESSION_ENDED", { ...summary, reason, leaderboard: undefined });
    this.lastSessionSummary = summary;
    this.broadcaster.publish({ type: "SESSION_ENDED", payload: { summary } });

    this.sessionId = null;
    await this.refreshChampions();
    this.broadcastFullState();
    for (const listener of this.endedListeners) listener(reason);
    return summary;
  }

  // ---------------------------------------------------------------------
  // Switching game (PRD sections 28–31)
  // ---------------------------------------------------------------------

  async switchGame(newGame: GameType, newSettings?: Partial<SessionSettings>): Promise<void> {
    if (!isEnabledGame(newGame)) throw new Error("Game tidak dikenal.");
    if (newSettings) this.applySettings(mergeSettings(this.settings, newSettings));
    if (this.activeGame === newGame) {
      this.broadcastFullState();
      return;
    }

    await this.getCurrentAdapter().stop();
    this.activeGame = newGame;
    this.applySettings({ ...this.settings, activeGame: newGame });
    void settingsStore.save(this.settings);

    if (this.sessionId) {
      await prisma.liveSession
        .update({ where: { id: this.sessionId }, data: { activeGame: newGame, settingsJson: JSON.stringify(this.settings) } })
        .catch(logError("persist game switch"));
      await this.logEvent("GAME_CHANGED", { gameType: newGame });
    }
    this.broadcaster.publish({ type: "GAME_CHANGED", payload: { gameType: newGame } });

    if (this.isLive()) {
      const next = this.getCurrentAdapter();
      await next.initialize();
      await next.start(this.settings);
      if (this.status === "PAUSED") await next.pause();
    }
    this.broadcastFullState();
  }

  // ---------------------------------------------------------------------
  // Comment & gift ingestion
  // ---------------------------------------------------------------------

  async handleComment(comment: IncomingComment): Promise<void> {
    this.totalComments++;
    // Every comment for the dashboard chat, not just the ones the game judged as answers.
    this.broadcaster.publish(
      {
        type: "LIVE_COMMENT",
        payload: {
          id: `lc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          userId: comment.platformUserId,
          username: comment.username,
          avatarUrl: comment.avatarUrl,
          rawComment: comment.rawComment,
          createdAt: new Date().toISOString(),
        },
      },
      "host",
    );
    if (this.status !== "ACTIVE") return;
    await this.getCurrentAdapter().handleComment(comment);
  }

  /** A viewer followed the host: thanked on the overlay once per session, with the game's follow bonus. */
  async handleFollow(identity: PlayerIdentity): Promise<void> {
    if (!this.isLive() || this.followers.has(identity.platformUserId)) return;
    this.followers.add(identity.platformUserId);
    const bonusPoints = this.giftRulesFor().followBonusPoints;
    if (bonusPoints > 0) {
      this.players.getOrCreate(identity, this.sessionId).points += bonusPoints;
      this.broadcastLeaderboard();
    }
    await this.logEvent("NEW_FOLLOWER", { username: identity.username, bonusPoints });
    this.broadcaster.publish({
      type: "NEW_FOLLOWER",
      payload: { userId: identity.platformUserId, username: identity.username, avatarUrl: identity.avatarUrl, bonusPoints },
    });
  }

  async handleGift(gift: IncomingGift): Promise<void> {
    if (!this.isLive()) return;
    const count = typeof gift.count === "number" ? Math.max(0, Math.floor(gift.count)) : 1;

    if (count > 0) {
      this.totalGifts += count;
      const unitCoins = await giftCoinValue(gift);
      const coins = unitCoins * count;
      const { added: addedSeconds, rescued } = this.timer.addGiftSeconds(this.timer.secondsForCoins(coins));
      if (addedSeconds > 0) {
        const endsAt = this.timer.currentEndsAt ?? new Date(Date.now() + this.timer.view().secondsRemaining * 1000);
        this.broadcaster.publish({
          type: "LIVE_TIMER_EXTENDED",
          payload: { addedSeconds, coins, username: gift.username, newEndsAt: endsAt.toISOString() },
        });
        if (rescued && this.status === "PAUSED") await this.resumeInternal();
      }

      if (coins > 0) {
        const oldRank = this.players.getPlayerRank(gift.platformUserId);
        const gifter = this.players.getOrCreate(gift, this.sessionId);
        const outcome = giftOutcome(this.giftRulesFor(), unitCoins, count);
        const pointsAwarded = outcome.pointsAwarded;
        const isScoreReset = outcome.kind === "RESET_ALL";
        const deductedOpponentPoints = outcome.kind === "DEDUCT_OPPONENTS" ? outcome.opponentPenalty : 0;

        if (outcome.kind === "RESET_ALL") {
          this.players.resetAllPoints();
          gifter.points = pointsAwarded;
          await this.logEvent("GIFT_SCORE_RESET", { username: gift.username, giftId: gift.giftId, coins, pointsAwarded });
        } else if (outcome.kind === "DEDUCT_OPPONENTS") {
          gifter.points += pointsAwarded;
          let opponentUserIds: string[] | undefined;
          if (this.activeGame === "MATEMATIKA_BATTLE") {
            const opps = this.games.MATEMATIKA_BATTLE.getOpponentUserIds(gift.platformUserId, gift.giftId, gift.giftName);
            if (opps.length > 0) opponentUserIds = opps;
          }
          this.players.deductOpponentPoints(gift.platformUserId, deductedOpponentPoints, opponentUserIds);
          await this.logEvent("GIFT_DEDUCT_OPPONENT", { username: gift.username, giftId: gift.giftId, coins, pointsAwarded, deducted: deductedOpponentPoints });
        } else {
          gifter.points += pointsAwarded;
          await this.logEvent("GIFT_POINTS_AWARDED", { username: gift.username, giftId: gift.giftId, coins, pointsAwarded });
        }

        const newRank = this.players.getPlayerRank(gift.platformUserId);
        const rankRose = newRank !== null && (oldRank === null || newRank < oldRank);

        this.giftGoal.currentCoins += coins;
        this.giftGoal.lastGifter = gift.username;

        if (this.giftGoal.currentCoins >= this.giftGoal.targetCoins) {
          const reachedGoal = { ...this.giftGoal };
          const leftover = this.giftGoal.currentCoins - this.giftGoal.targetCoins;
          this.giftGoal.tier += 1;
          this.giftGoal.targetCoins = bossGoalTarget(this.giftRulesFor(), this.giftGoal.tier);
          // One gift earns one Boss Round; leftover coins carry over but never fill the next target too.
          this.giftGoal.currentCoins = Math.max(0, Math.min(leftover, this.giftGoal.targetCoins - 1));

          this.games.MATEMATIKA.setNextBoss(true);
          this.games.TEBAK_KATA.setNextBoss(true);
          this.games.TEKA_KATA.setNextBoss(true);

          this.broadcaster.publish({
            type: "GIFT_GOAL_ACHIEVED",
            payload: {
              goal: reachedGoal,
              reward: "BOSS_ROUND",
              message: "TARGET TERCAPAI! SOAL BERIKUTNYA: BOSS ROUND (POIN BERLIPAT)",
            },
          });
        } else {
          this.broadcaster.publish({
            type: "GIFT_GOAL_UPDATED",
            payload: { ...this.giftGoal },
          });
        }

        const reward: SessionGiftRewardView = {
          id: `gr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          userId: gift.platformUserId,
          username: gift.username,
          displayName: gift.displayName,
          avatarUrl: gift.avatarUrl,
          giftId: gift.giftId,
          giftName: gift.giftName,
          coins,
          count,
          pointsAwarded,
          addedSeconds,
          isScoreReset,
          deductedOpponentPoints,
          oldRank,
          newRank,
          rankRose,
          createdAt: new Date().toISOString(),
        };
        this.giftLog = [reward, ...this.giftLog].slice(0, GIFT_LOG_LIMIT);
        this.broadcaster.publish({ type: "GIFT_REWARD", payload: reward });

        this.broadcastLeaderboard();
        this.broadcastFullState();
      }
    }

    const adapter = this.getCurrentAdapter();
    if (this.status !== "ACTIVE" && !adapter.acceptsGiftsWhilePaused) return;
    const act = adapter.giftMode === "PER_DELTA" ? count > 0 : gift.comboEnded !== false;
    if (act) await adapter.handleGift({ ...gift, count });
  }

  /** Same code path as a real gift (used by the simulator and test buttons). */
  async applyGift(gift: IncomingGift): Promise<void> {
    await this.handleGift(gift);
  }

  /** Host turns the LIVE countdown off mid-session (no time limit) or back on with `minutes` left. */
  async setLiveTimerEnabled(enabled: boolean, minutes = 10): Promise<void> {
    if (!this.sessionId || !this.isLive()) throw new Error("Belum ada sesi LIVE yang berjalan.");
    if (enabled && this.timer.isOff) {
      this.timer.turnOn(minutes * 60, this.status === "PAUSED");
    } else if (enabled && !this.timer.enabled) {
      // The session started without a countdown: begin one.
      this.timer.start({ ...this.settings.liveTimer, enabled: true, initialMinutes: minutes });
      // start() takes secondsPerCoin from liveTimer; the per-game gift rule wins, as in applySettings.
      this.timer.setSecondsPerCoin(resolveGiftRules(this.settings, this.activeGame).secondsPerCoin);
      if (this.status === "PAUSED") this.timer.pause();
    } else if (!enabled && this.timer.enabled) {
      const wasOvertime = this.timer.isOvertime;
      this.timer.turnOff();
      // Overtime had paused the game waiting for a gift; with no limit it just carries on.
      if (wasOvertime && this.status === "PAUSED") return this.resumeInternal();
    }
    this.broadcastFullState();
  }

  addLiveTimerSeconds(seconds: number): void {
    if (!this.sessionId || !this.timer.enabled) throw new Error("Timer sesi LIVE tidak aktif.");
    const rescued = this.timer.addSeconds(seconds);
    if (rescued && this.status === "PAUSED") {
      void this.resumeInternal().catch(logError("resume after add-time"));
      return;
    }
    this.broadcastFullState();
  }
}
