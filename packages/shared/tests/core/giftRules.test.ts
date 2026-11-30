import { describe, expect, it } from "vitest";
import { DEFAULT_GIFT_RULES, bossGoalTarget, giftOutcome, giftTier, resolveGiftRules, sanitizeGiftRules } from "../../src/index.js";

describe("giftOutcome (defaults match the old hard-coded rules)", () => {
  const r = DEFAULT_GIFT_RULES;
  it("regular gift: coins × 100 points", () => {
    expect(giftOutcome(r, 1, 5)).toEqual({ kind: "POINTS", pointsAwarded: 500 });
  });
  it("30-coin gift deducts 100 from opponents per gift", () => {
    expect(giftOutcome(r, 30, 2)).toEqual({ kind: "DEDUCT_OPPONENTS", pointsAwarded: 6000, opponentPenalty: 200 });
    expect(giftOutcome(r, 1, 30)).toEqual({ kind: "DEDUCT_OPPONENTS", pointsAwarded: 3000, opponentPenalty: 100 });
  });
  it("100-coin gift resets all, gifter gets 1000 per gift; bigger rule wins", () => {
    expect(giftOutcome(r, 100, 1)).toEqual({ kind: "RESET_ALL", pointsAwarded: 1000 });
    expect(giftOutcome(r, 500, 1)).toEqual({ kind: "RESET_ALL", pointsAwarded: 5000 });
  });
  it("a combo of small gifts reaching a multiple does not trigger", () => {
    expect(giftOutcome(r, 1, 60).kind).toBe("POINTS");
  });
});

describe("host-edited rules", () => {
  it("disabled rules and zero points are respected", () => {
    const rules = sanitizeGiftRules({ pointsPerCoin: 0, specialRules: DEFAULT_GIFT_RULES.specialRules.map((s) => ({ ...s, enabled: false })) });
    expect(giftOutcome(rules, 100, 1)).toEqual({ kind: "POINTS", pointsAwarded: 0 });
  });
  it("clamps bad input", () => {
    const rules = sanitizeGiftRules({ pointsPerCoin: -5, bossMultiplier: 99, bossGoalCoins: 0 } as never);
    expect(rules.pointsPerCoin).toBe(0);
    expect(rules.bossMultiplier).toBe(20);
    expect(rules.bossGoalCoins).toBe(1);
  });
  it("per-game rules fall back to the global timer rate and goal", () => {
    const settings = { liveTimer: { enabled: true, initialMinutes: 30, secondsPerCoin: 10 }, giftGoalCoins: 50, giftRules: { MATEMATIKA: { secondsPerCoin: 5 } } };
    expect(resolveGiftRules(settings, "MATEMATIKA")).toMatchObject({ secondsPerCoin: 5, bossGoalCoins: 50 });
    expect(resolveGiftRules(settings, "TEBAK_KATA")).toMatchObject({ secondsPerCoin: 10, bossGoalCoins: 50 });
  });
  it("boss goal grows per tier or stays fixed", () => {
    expect(bossGoalTarget({ ...DEFAULT_GIFT_RULES, bossGoalCoins: 100 }, 3)).toBe(300);
    expect(bossGoalTarget({ ...DEFAULT_GIFT_RULES, bossGoalCoins: 100, bossGoalGrowth: "fixed" }, 3)).toBe(100);
  });
});

describe("gift notification effects", () => {
  const fx = DEFAULT_GIFT_RULES.effects;
  it("tiers by coins; special gifts are always large", () => {
    expect(giftTier(fx, 5, false)).toBe("small");
    expect(giftTier(fx, 10, false)).toBe("medium");
    expect(giftTier(fx, 100, false)).toBe("large");
    expect(giftTier(fx, 1, true)).toBe("large");
  });
  it("keeps large ≥ medium and fills missing tier fields", () => {
    const rules = sanitizeGiftRules({ effects: { ...fx, mediumMinCoins: 50, largeMinCoins: 20, volume: 300, tiers: { ...fx.tiers, small: { confetti: true } as never } } });
    expect(rules.effects.largeMinCoins).toBe(50);
    expect(rules.effects.volume).toBe(100);
    expect(rules.effects.timerFx).toBe(true);
    expect(rules.effects.tiers.small).toEqual({ ...fx.tiers.small, confetti: true });
  });
});
