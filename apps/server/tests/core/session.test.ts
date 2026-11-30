import { describe, expect, it } from "vitest";
import { GameSessionManager } from "../../src/core/session/sessionManager.js";
import { Broadcaster } from "../../src/core/realtime/broadcaster.js";

describe("GameSessionManager", () => {
  it("a TikTok combo-end marker (count 0) adds no coins or gifts", async () => {
    const manager = new GameSessionManager(new Broadcaster());
    await manager.startSession({ activeGame: "MATEMATIKA", liveTimer: { enabled: true, initialMinutes: 10, secondsPerCoin: 60 } });
    await manager.handleGift({ platformUserId: "u", username: "u", giftId: "5655", diamondCount: 1, count: 3, comboEnded: false });
    await manager.handleGift({ platformUserId: "u", username: "u", giftId: "5655", diamondCount: 1, count: 0, comboEnded: true });
    const state = manager.getHostState();
    expect(state.stats.totalGifts).toBe(3);
    expect(state.timer?.secondsAddedByGifts).toBe(180);
    await manager.endSession();
  });

  it("refuses a second session and ends cleanly with a summary", async () => {
    const manager = new GameSessionManager(new Broadcaster());
    await manager.startSession({ activeGame: "TEBAK_KATA" });
    await expect(manager.startSession()).rejects.toThrow(/masih berjalan/);
    const target = manager.getHostState().puzzle!.targetWord;
    await manager.handleComment({ platformUserId: "p1", username: "andi", rawComment: target.toLowerCase() });
    const summary = await manager.endSession();
    expect(summary.wordsSolved).toBe(1);
    expect(summary.topPlayer?.username).toBe("andi");
    expect(manager.getStatus()).toBe("ENDED");
    expect(manager.getHostState().timer).toBeNull();
  });

  it("clearing champions empties the list but later sessions count again", async () => {
    const manager = new GameSessionManager(new Broadcaster());
    const playOne = async (user: string) => {
      await manager.startSession({ activeGame: "MATEMATIKA" });
      await manager.handleComment({ platformUserId: user, username: user, rawComment: String(manager.getHostState().mathQuestion!.answer) });
      await manager.endSession();
    };
    await playOne("juara_lama");
    expect(manager.getHostState().champions.some((c) => c.userId === "juara_lama")).toBe(true);

    await manager.clearChampions();
    expect(manager.getHostState().champions).toEqual([]);

    await new Promise((r) => setTimeout(r, 5)); // endedAt must be strictly after the reset time
    await playOne("juara_baru");
    expect(manager.getHostState().champions.map((c) => c.userId)).toEqual(["juara_baru"]);
    await manager.updateSettings({ championsResetAt: new Date(0).toISOString() }); // don't hide other tests' sessions
  });

  it("champion is the session's real #1 including gift points, not only answer points", async () => {
    const manager = new GameSessionManager(new Broadcaster());
    await manager.startSession({ activeGame: "MATEMATIKA" });
    await manager.handleComment({ platformUserId: "penjawab", username: "penjawab", rawComment: String(manager.getHostState().mathQuestion!.answer) });
    await manager.handleGift({ platformUserId: "pengirim", username: "pengirim", giftId: "g5", diamondCount: 5, count: 1 });
    expect(manager.getHostState().leaderboard[0].userId).toBe("pengirim");
    await manager.endSession();
    expect(manager.getHostState().champions.find((c) => c.userId === "pengirim")).toBeDefined();
    expect(manager.getHostState().champions.find((c) => c.userId === "penjawab")).toBeUndefined();
  });

  it("gift goal progress never reads above its target", async () => {
    const manager = new GameSessionManager(new Broadcaster());
    await manager.startSession({ activeGame: "MATEMATIKA", giftGoalCoins: 10 });
    await manager.handleGift({ platformUserId: "g", username: "g", giftId: "paus", diamondCount: 100, count: 1 });
    let goal = manager.getHostState().giftGoal!;
    expect(goal.tier).toBe(2); // one Boss per gift
    expect(goal.currentCoins).toBeLessThan(goal.targetCoins);

    await manager.handleGift({ platformUserId: "g", username: "g", giftId: "g5", diamondCount: 5, count: 1 });
    manager.setGiftGoalCoins(3); // host lowers the target below the progress
    goal = manager.getHostState().giftGoal!;
    expect(goal.currentCoins).toBeLessThan(goal.targetCoins);
    await manager.endSession();
  });

  it("a follow is thanked once per session with the game's follow bonus", async () => {
    const broadcaster = new Broadcaster();
    const follows: string[] = [];
    const original = broadcaster.publish.bind(broadcaster);
    broadcaster.publish = (event) => {
      if (event.type === "NEW_FOLLOWER") follows.push(event.payload.username);
      return original(event);
    };
    const manager = new GameSessionManager(broadcaster);
    await manager.startSession({ activeGame: "MATEMATIKA" });
    await manager.handleFollow({ platformUserId: "f1", username: "fans" });
    await manager.handleFollow({ platformUserId: "f1", username: "fans" }); // unfollow + follow again
    expect(follows).toEqual(["fans"]);
    expect(manager.getHostState().leaderboard.find((e) => e.userId === "f1")?.points).toBe(50);
    await manager.endSession();
  });

  it("keeps a newest-first gift history per session for the host dashboard", async () => {
    const manager = new GameSessionManager(new Broadcaster());
    await manager.startSession({ activeGame: "MATEMATIKA" });
    await manager.handleGift({ platformUserId: "a", username: "andi", giftId: "rose", giftName: "Mawar", diamondCount: 1, count: 3 });
    await manager.handleGift({ platformUserId: "b", username: "budi", giftId: "pedang", giftName: "Pedang", diamondCount: 30, count: 1 });
    const log = manager.getGiftLog();
    expect(log.map((g) => [g.username, g.giftName, g.coins])).toEqual([["budi", "Pedang", 30], ["andi", "Mawar", 3]]);
    expect(log[0].deductedOpponentPoints).toBe(100);
    await manager.endSession();
    await manager.startSession({ activeGame: "MATEMATIKA" });
    expect(manager.getGiftLog()).toEqual([]);
    await manager.endSession();
  });

  it("forwards every comment to the host and pins a comment on the overlay", async () => {
    const broadcaster = new Broadcaster();
    const seen: string[] = [];
    const original = broadcaster.publish.bind(broadcaster);
    broadcaster.publish = (event, audience) => {
      if (event.type === "LIVE_COMMENT") seen.push(`${audience}:${event.payload.rawComment}`);
      return original(event, audience);
    };
    const manager = new GameSessionManager(broadcaster);
    await manager.startSession({ activeGame: "MATEMATIKA" });
    await manager.handleComment({ platformUserId: "u", username: "u", rawComment: "halo kak semangat" });
    expect(seen).toEqual(["host:halo kak semangat"]);

    manager.setPinnedComment({ username: "u", text: "halo kak semangat" });
    expect(manager.getPublicState().pinnedComment?.text).toBe("halo kak semangat");
    manager.setPinnedComment(null);
    expect(manager.getPublicState().pinnedComment).toBeNull();
    await manager.endSession();
  });

  it("a host message pin removes itself when its time is up", async () => {
    const manager = new GameSessionManager(new Broadcaster());
    await manager.startSession({ activeGame: "MATEMATIKA" });
    manager.setPinnedComment({ username: "akunlive", text: "Jangan lupa follow!", fromHost: true }, 0.05);
    expect(manager.getPublicState().pinnedComment).toMatchObject({ fromHost: true, text: "Jangan lupa follow!" });
    expect(manager.getPublicState().pinnedComment?.expiresAt).toBeDefined();
    await new Promise((r) => setTimeout(r, 120));
    expect(manager.getPublicState().pinnedComment).toBeNull();
    await manager.endSession();
  });

  it("switching game while paused keeps the new game paused and resumable", async () => {
    const manager = new GameSessionManager(new Broadcaster());
    await manager.startSession({ activeGame: "TEBAK_KATA" });
    await manager.pauseSession();
    await manager.switchGame("MATEMATIKA");
    await manager.resumeSession();
    const q = manager.getHostState().mathQuestion;
    expect(q?.status).toBe("ACTIVE");
    await manager.endSession();
  });

  it("handles gift scoring rules (1 coin = 100pts/30s, 30 coins = 3000pts & -100 opponent, 100 coins = reset & 1000pts)", async () => {
    const manager = new GameSessionManager(new Broadcaster());
    await manager.startSession({ activeGame: "MATEMATIKA" });

    // 1. Default liveTimer secondsPerCoin is 30
    expect(manager.getHostState().timer?.secondsPerCoin).toBe(30);

    // 2. 1 coin gift adds 100 points and 30 seconds
    await manager.handleGift({ platformUserId: "p1", username: "player1", giftId: "5655", diamondCount: 1, count: 1 });
    let state = manager.getHostState();
    let p1 = state.leaderboard.find((p) => p.userId === "p1");
    expect(p1?.points).toBe(100);
    expect(state.timer?.secondsAddedByGifts).toBe(30);

    // Multiples: 5 coins adds 500 points and 150 seconds
    await manager.handleGift({ platformUserId: "p1", username: "player1", giftId: "5655", diamondCount: 5, count: 1 });
    state = manager.getHostState();
    p1 = state.leaderboard.find((p) => p.userId === "p1");
    expect(p1?.points).toBe(600); // 100 + 500
    expect(state.timer?.secondsAddedByGifts).toBe(180); // 30 + 150

    // Another player with points
    await manager.handleGift({ platformUserId: "p2", username: "player2", giftId: "5655", diamondCount: 1, count: 5 }); // 500 points
    state = manager.getHostState();
    let p2 = state.leaderboard.find((p) => p.userId === "p2");
    expect(p2?.points).toBe(500);

    // 5. 30 coin gift adds 3000 points to gifter and reduces top opponent's score by 100 points
    await manager.handleGift({ platformUserId: "p2", username: "player2", giftId: "5656", diamondCount: 30, count: 1 });
    state = manager.getHostState();
    p2 = state.leaderboard.find((p) => p.userId === "p2");
    p1 = state.leaderboard.find((p) => p.userId === "p1");
    expect(p2?.points).toBe(3500); // 500 + 3000
    expect(p1?.points).toBe(500); // 600 - 100

    // 3. 100 coin gift resets all scores to 0 and gives 1000 points to gifter
    await manager.handleGift({ platformUserId: "p3", username: "player3", giftId: "5657", diamondCount: 100, count: 1 });
    state = manager.getHostState();
    p1 = state.leaderboard.find((p) => p.userId === "p1");
    p2 = state.leaderboard.find((p) => p.userId === "p2");
    const p3 = state.leaderboard.find((p) => p.userId === "p3");
    expect(p1?.points ?? 0).toBe(0);
    expect(p2?.points ?? 0).toBe(0);
    expect(p3?.points).toBe(1000);

    await manager.endSession();
  });

  it("triggers Boss round in Tebak Kata when gift goal is reached", async () => {
    const manager = new GameSessionManager(new Broadcaster());
    await manager.startSession({ activeGame: "TEBAK_KATA", giftGoalCoins: 40 });

    expect(manager.getHostState().giftGoal?.targetCoins).toBe(40);

    // Send 40 coins gift
    await manager.handleGift({ platformUserId: "p_gift", username: "gifter", giftId: "5655", diamondCount: 40, count: 1 });
    expect(manager.getHostState().giftGoal?.tier).toBe(2);

    // Next puzzle generated must be Boss!
    await manager.getTebakKataAdapter().newPuzzle();
    const puzzle = manager.getHostState().puzzle;
    expect(puzzle?.isBoss).toBe(true);
    expect(puzzle?.difficulty).toBe("boss");

    await manager.endSession();
  });

  it("allows setting timer rate (seconds per coin) while live", async () => {
    const manager = new GameSessionManager(new Broadcaster());
    await manager.startSession({
      activeGame: "TEBAK_KATA",
      liveTimer: { enabled: true, initialMinutes: 10, secondsPerCoin: 10 },
    });

    expect(manager.getHostState().timer?.secondsPerCoin).toBe(10);

    // 1 coin adds 10s initially
    await manager.handleGift({ platformUserId: "u1", username: "u1", giftId: "5655", diamondCount: 1, count: 1 });
    expect(manager.getHostState().timer?.secondsAddedByGifts).toBe(10);

    // Host updates rate live to 60s per coin
    manager.setLiveTimerSecondsPerCoin(60);
    expect(manager.getHostState().timer?.secondsPerCoin).toBe(60);

    // Next 1 coin adds 60s
    await manager.handleGift({ platformUserId: "u2", username: "u2", giftId: "5655", diamondCount: 1, count: 1 });
    expect(manager.getHostState().timer?.secondsAddedByGifts).toBe(70);

    await manager.endSession();
  });

  it("host can turn the LIVE countdown off and back on mid-session with a chosen time", async () => {
    const manager = new GameSessionManager(new Broadcaster());
    await manager.startSession({ activeGame: "TEBAK_KATA", liveTimer: { enabled: true, initialMinutes: 10, secondsPerCoin: 10 } });
    expect(manager.getHostState().timer).not.toBeNull();

    await manager.setLiveTimerEnabled(false);
    expect(manager.getHostState().timer).toBeNull();
    expect(manager.getHostState().status).toBe("ACTIVE");
    expect(() => manager.addLiveTimerSeconds(60)).toThrow();

    // Gifts while off add no time.
    await manager.handleGift({ platformUserId: "u1", username: "u1", giftId: "5655", diamondCount: 1, count: 1 });

    await manager.setLiveTimerEnabled(true, 15);
    const timer = manager.getHostState().timer;
    expect(timer?.enabled).toBe(true);
    expect(timer?.secondsAddedByGifts).toBe(0);
    expect(timer?.secondsRemaining).toBe(15 * 60);

    await manager.endSession();
  });

  it("exports sessions and merges champions from another laptop data payload", async () => {
    const manager = new GameSessionManager(new Broadcaster());
    await manager.init();

    // Export current data
    const exported = await manager.exportSessionsForChampions();
    expect(exported.version).toBe(1);
    expect(Array.isArray(exported.sessions)).toBe(true);

    // Simulate incoming data from another laptop with a unique ended session
    const mockLaptopBSession = {
      id: "laptop_b_session_test_" + Date.now(),
      status: "ENDED",
      activeGame: "TEBAK_KATA",
      settingsJson: "{}",
      startedAt: new Date(Date.now() - 3600_000).toISOString(),
      // Newest ended session, so it stays in the top-5 list whatever earlier tests left behind.
      endedAt: new Date().toISOString(),
      players: [
        {
          platformUserId: "champion_b_user",
          username: "sultan_laptop_b",
          displayName: "Sultan B",
          avatarUrl: null,
          points: 9999,
          wins: 5,
          guesses: 10,
        },
      ],
    };

    const mergeResult = await manager.importAndMergeSessions({
      sessions: [mockLaptopBSession],
    });

    expect(mergeResult.addedSessions).toBe(1);
    const champs = manager.getHostState().champions;
    const champB = champs.find((c) => c.userId === "champion_b_user");
    expect(champB).toBeDefined();
    expect(champB?.username).toBe("sultan_laptop_b");
    expect(champB?.championCount).toBeGreaterThanOrEqual(1);

    // Merging the same session again should skip duplicates
    const secondMerge = await manager.importAndMergeSessions({
      sessions: [mockLaptopBSession],
    });
    expect(secondMerge.addedSessions).toBe(0);
  });
});

