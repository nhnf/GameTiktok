import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveTimer } from "../../src/core/session/liveTimer.js";

describe("LiveTimer (session countdown + overtime)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("goes into overtime at zero, a gift rescues it, silence ends it", () => {
    const onOvertime = vi.fn();
    const onExpired = vi.fn();
    const timer = new LiveTimer({ onOvertime, onExpired });
    timer.start({ enabled: true, initialMinutes: 1, secondsPerCoin: 30 });

    vi.advanceTimersByTime(61_000);
    expect(onOvertime).toHaveBeenCalledTimes(1);
    expect(timer.isOvertime).toBe(true);

    expect(timer.addSeconds(timer.secondsForCoins(2))).toBe(true); // rescued with 60s
    expect(timer.isOvertime).toBe(false);
    expect(timer.view().secondsRemaining).toBe(60);

    vi.advanceTimersByTime(61_000); // overtime again
    vi.advanceTimersByTime(121_000); // nobody helped
    expect(onExpired).toHaveBeenCalledTimes(1);
    timer.stop();
  });

  it("switched off it stops and hides; switched on it counts down the host's chosen time", () => {
    const onOvertime = vi.fn();
    const timer = new LiveTimer({ onOvertime, onExpired: vi.fn() });
    timer.start({ enabled: true, initialMinutes: 10, secondsPerCoin: 30 });
    vi.advanceTimersByTime(60_000);
    timer.turnOff();
    expect(timer.enabled).toBe(false);
    expect(timer.addSeconds(60)).toBe(false);

    vi.advanceTimersByTime(30 * 60_000); // long past the original end
    expect(onOvertime).not.toHaveBeenCalled();

    timer.turnOn(5 * 60, false);
    expect(timer.view().secondsRemaining).toBe(5 * 60);
    vi.advanceTimersByTime(5 * 60_000 + 1000);
    expect(onOvertime).toHaveBeenCalledTimes(1);
    timer.stop();
  });

  it("caps gift time at the max session length; host time is not capped; at the cap the end skips overtime", () => {
    const onOvertime = vi.fn();
    const onExpired = vi.fn();
    const timer = new LiveTimer({ onOvertime, onExpired });
    timer.setMaxMinutes(3);
    timer.start({ enabled: true, initialMinutes: 1, secondsPerCoin: 30 });

    expect(timer.addGiftSeconds(90).added).toBe(90);
    expect(timer.addGiftSeconds(90)).toEqual({ added: 30, rescued: false }); // 60 + 90 + 30 = 180s cap
    expect(timer.maxReached).toBe(true);
    expect(timer.addGiftSeconds(60).added).toBe(0);
    expect(timer.view()).toMatchObject({ secondsRemaining: 180, maxReached: true });

    timer.addSeconds(60); // host "+1 menit" still works
    expect(timer.view().secondsRemaining).toBe(240);

    vi.advanceTimersByTime(241_000);
    expect(onOvertime).not.toHaveBeenCalled();
    expect(onExpired).toHaveBeenCalledTimes(1);
    timer.stop();
  });

  it("no cap by default", () => {
    const timer = new LiveTimer({ onOvertime: vi.fn(), onExpired: vi.fn() });
    timer.start({ enabled: true, initialMinutes: 1 });
    expect(timer.addGiftSeconds(10_000).added).toBe(10_000);
    expect(timer.maxReached).toBe(false);
    timer.stop();
  });

  it("freezes while paused and does not publish a ticking endsAt", () => {
    const timer = new LiveTimer({ onOvertime: vi.fn(), onExpired: vi.fn() });
    timer.start({ enabled: true, initialMinutes: 10 });
    vi.advanceTimersByTime(60_000);
    timer.pause();
    vi.advanceTimersByTime(5 * 60_000);
    expect(timer.view()).toMatchObject({ endsAt: null, secondsRemaining: 540 });
    timer.addSeconds(60);
    timer.resume();
    expect(timer.view().secondsRemaining).toBe(600);
    timer.stop();
  });

  it("does nothing when disabled", () => {
    const timer = new LiveTimer({ onOvertime: vi.fn(), onExpired: vi.fn() });
    timer.start({ enabled: false });
    expect(timer.enabled).toBe(false);
    expect(timer.addSeconds(60)).toBe(false);
  });

  it("allows updating secondsPerCoin dynamically", () => {
    const timer = new LiveTimer({ onOvertime: vi.fn(), onExpired: vi.fn() });
    timer.start({ enabled: true, initialMinutes: 10, secondsPerCoin: 30 });
    expect(timer.secondsForCoins(2)).toBe(60);

    timer.setSecondsPerCoin(45);
    expect(timer.secondsPerCoin).toBe(45);
    expect(timer.secondsForCoins(2)).toBe(90);
    expect(timer.view().secondsPerCoin).toBe(45);
    timer.stop();
  });
});
