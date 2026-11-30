import { DEFAULT_GIFT_GOAL_COINS, DEFAULT_LIVE_TIMER } from "./constants.js";
import type { GameType } from "./gameType.js";
import type { SessionSettings } from "./types.js";

export type GiftSpecialEffect = "DEDUCT_OPPONENTS" | "RESET_ALL";

export interface GiftSpecialRule {
  enabled: boolean;
  /** Gift worth this many coins (or a combo totalling a multiple of it) triggers the rule. */
  triggerCoins: number;
  effect: GiftSpecialEffect;
  /** RESET_ALL: points the gifter starts from, per trigger. */
  gifterPoints: number;
  /** DEDUCT_OPPONENTS: points taken from every opponent, per trigger. */
  opponentPenalty: number;
}

export type GiftTier = "small" | "medium" | "large";
export const GIFT_TIERS: readonly GiftTier[] = ["small", "medium", "large"];

export interface GiftTierEffects {
  /** Points count up from 0 instead of appearing at once. */
  countUp: boolean;
  confetti: boolean;
  /** Screen shake + colour flash. */
  shake: boolean;
  sound: boolean;
  durationSeconds: number;
}

/** How gift notifications look on the overlay. */
export interface GiftEffects {
  /** Gifts worth at least this many coins are "medium"... */
  mediumMinCoins: number;
  /** ...and at least this many "large". Special-rule gifts are always large. */
  largeMinCoins: number;
  tiers: Record<GiftTier, GiftTierEffects>;
  /** Gift sound volume, 0–100. */
  volume: number;
  /** Animate Top 10 point changes caused by gifts. */
  leaderboardFx: boolean;
  /** Animate the LIVE timer when a gift adds time. */
  timerFx: boolean;
}

export const DEFAULT_GIFT_EFFECTS: GiftEffects = {
  mediumMinCoins: 10,
  largeMinCoins: 100,
  tiers: {
    small: { countUp: true, confetti: false, shake: false, sound: true, durationSeconds: 3 },
    medium: { countUp: true, confetti: true, shake: false, sound: true, durationSeconds: 4 },
    large: { countUp: true, confetti: true, shake: true, sound: true, durationSeconds: 5 },
  },
  volume: 80,
  leaderboardFx: true,
  timerFx: true,
};

/** Host-editable gift behaviour, stored per game in `SessionSettings.giftRules`. */
export interface GiftRules {
  /** Points per coin for a regular gift; 0 = gifts give no points. */
  pointsPerCoin: number;
  /** Points for following the host during the session (once per viewer per session). */
  followBonusPoints: number;
  specialRules: GiftSpecialRule[];
  /** LIVE timer seconds added per coin; 0 = gifts don't extend the timer. */
  secondsPerCoin: number;
  /** Cap on initial duration + all gift time, in minutes; 0 = no cap. Host-added time is not capped. */
  maxSessionMinutes: number;
  /** Coins needed for the first Boss Round. */
  bossGoalCoins: number;
  /** "tier": each next Boss needs base × tier coins; "fixed": always base. */
  bossGoalGrowth: "tier" | "fixed";
  /** Boss Round point multiplier (Matematika). */
  bossMultiplier: number;
  effects: GiftEffects;
}

export const DEFAULT_GIFT_RULES: GiftRules = {
  pointsPerCoin: 100,
  followBonusPoints: 50,
  specialRules: [
    { enabled: true, triggerCoins: 100, effect: "RESET_ALL", gifterPoints: 1000, opponentPenalty: 0 },
    { enabled: true, triggerCoins: 30, effect: "DEDUCT_OPPONENTS", gifterPoints: 0, opponentPenalty: 100 },
  ],
  secondsPerCoin: DEFAULT_LIVE_TIMER.secondsPerCoin,
  maxSessionMinutes: 0,
  bossGoalCoins: DEFAULT_GIFT_GOAL_COINS,
  bossGoalGrowth: "tier",
  bossMultiplier: 3,
  effects: DEFAULT_GIFT_EFFECTS,
};

const clampInt = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** Clamps host input; anything missing falls back to `base`. */
export function sanitizeGiftRules(input: Partial<GiftRules> | null | undefined, base: GiftRules = DEFAULT_GIFT_RULES): GiftRules {
  const r = { ...base, ...(input ?? {}) };
  return {
    pointsPerCoin: clampInt(r.pointsPerCoin, 0, 100_000, base.pointsPerCoin),
    followBonusPoints: clampInt(r.followBonusPoints, 0, 100_000, base.followBonusPoints),
    specialRules: (Array.isArray(r.specialRules) ? r.specialRules : base.specialRules).slice(0, 10).map((s) => ({
      enabled: Boolean(s.enabled),
      triggerCoins: clampInt(s.triggerCoins, 1, 100_000, 100),
      effect: s.effect === "RESET_ALL" ? "RESET_ALL" : "DEDUCT_OPPONENTS",
      gifterPoints: clampInt(s.gifterPoints, 0, 1_000_000, 0),
      opponentPenalty: clampInt(s.opponentPenalty, 0, 1_000_000, 0),
    })),
    secondsPerCoin: clampInt(r.secondsPerCoin, 0, 3600, base.secondsPerCoin),
    maxSessionMinutes: clampInt(r.maxSessionMinutes, 0, 24 * 60, base.maxSessionMinutes),
    bossGoalCoins: clampInt(r.bossGoalCoins, 1, 1_000_000, base.bossGoalCoins),
    bossGoalGrowth: r.bossGoalGrowth === "fixed" ? "fixed" : "tier",
    bossMultiplier: clampInt(r.bossMultiplier, 1, 20, base.bossMultiplier),
    effects: sanitizeGiftEffects(r.effects, base.effects),
  };
}

function sanitizeGiftEffects(input: Partial<GiftEffects> | undefined, base: GiftEffects): GiftEffects {
  const e = { ...base, ...(input ?? {}) };
  const mediumMinCoins = clampInt(e.mediumMinCoins, 1, 1_000_000, base.mediumMinCoins);
  const tier = (t: GiftTier): GiftTierEffects => {
    const v = { ...base.tiers[t], ...(e.tiers?.[t] ?? {}) };
    return {
      countUp: Boolean(v.countUp),
      confetti: Boolean(v.confetti),
      shake: Boolean(v.shake),
      sound: Boolean(v.sound),
      durationSeconds: clampInt(v.durationSeconds, 1, 30, base.tiers[t].durationSeconds),
    };
  };
  return {
    mediumMinCoins,
    largeMinCoins: clampInt(e.largeMinCoins, mediumMinCoins, 1_000_000, Math.max(mediumMinCoins, base.largeMinCoins)),
    tiers: { small: tier("small"), medium: tier("medium"), large: tier("large") },
    volume: clampInt(e.volume, 0, 100, base.volume),
    leaderboardFx: e.leaderboardFx === undefined ? base.leaderboardFx : Boolean(e.leaderboardFx),
    timerFx: e.timerFx === undefined ? base.timerFx : Boolean(e.timerFx),
  };
}

/** Notification tier of a gift; special effects (reset / opponent penalty) are always large. */
export function giftTier(effects: GiftEffects, coins: number, special: boolean): GiftTier {
  if (special || coins >= effects.largeMinCoins) return "large";
  return coins >= effects.mediumMinCoins ? "medium" : "small";
}

/**
 * Effective rules for one game. Games without their own rules inherit the
 * older global timer rate / gift goal so existing setups keep working.
 */
export function resolveGiftRules(settings: Pick<SessionSettings, "giftRules" | "liveTimer" | "giftGoalCoins">, game: GameType): GiftRules {
  const base: GiftRules = {
    ...DEFAULT_GIFT_RULES,
    secondsPerCoin: settings.liveTimer?.secondsPerCoin ?? DEFAULT_GIFT_RULES.secondsPerCoin,
    bossGoalCoins: settings.giftGoalCoins ?? DEFAULT_GIFT_RULES.bossGoalCoins,
  };
  return sanitizeGiftRules(settings.giftRules?.[game], base);
}

/** Coins needed for the Boss Round at `tier` (1 = first). */
export function bossGoalTarget(rules: GiftRules, tier: number): number {
  return rules.bossGoalGrowth === "fixed" ? rules.bossGoalCoins : rules.bossGoalCoins * Math.max(1, tier);
}

export type GiftOutcome =
  | { kind: "POINTS"; pointsAwarded: number }
  | { kind: "DEDUCT_OPPONENTS"; pointsAwarded: number; opponentPenalty: number }
  | { kind: "RESET_ALL"; pointsAwarded: number };

/**
 * What a gift of `count` × `unitCoins` does. The biggest enabled special rule
 * wins; it fires for a gift worth exactly its trigger, a total equal to it, or
 * a total that is a multiple of it from a gift worth at least the trigger.
 */
export function giftOutcome(rules: GiftRules, unitCoins: number, count: number): GiftOutcome {
  const coins = unitCoins * count;
  const special = rules.specialRules
    .filter((s) => s.enabled && s.triggerCoins > 0)
    .sort((a, b) => b.triggerCoins - a.triggerCoins)
    .find((s) => unitCoins === s.triggerCoins || coins === s.triggerCoins || (coins > 0 && coins % s.triggerCoins === 0 && unitCoins >= s.triggerCoins));
  if (!special) return { kind: "POINTS", pointsAwarded: coins * rules.pointsPerCoin };

  const times = Math.max(1, unitCoins === special.triggerCoins ? count : Math.floor(coins / special.triggerCoins));
  if (special.effect === "RESET_ALL") return { kind: "RESET_ALL", pointsAwarded: special.gifterPoints * times };
  return { kind: "DEDUCT_OPPONENTS", pointsAwarded: coins * rules.pointsPerCoin, opponentPenalty: special.opponentPenalty * times };
}
