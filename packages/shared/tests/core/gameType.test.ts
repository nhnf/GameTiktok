import { describe, expect, it } from "vitest";
import { GAME_TYPES, parseEnabledGames } from "../../src/index.js";

describe("parseEnabledGames", () => {
  it("unset or empty = bundle (all games)", () => {
    expect(parseEnabledGames(undefined)).toEqual(GAME_TYPES);
    expect(parseEnabledGames(" , ")).toEqual(GAME_TYPES);
  });
  it("keeps only listed games, in registry order", () => {
    expect(parseEnabledGames(" MATEMATIKA_BATTLE,MATEMATIKA ")).toEqual(["MATEMATIKA", "MATEMATIKA_BATTLE"]);
  });
  it("throws on a typo instead of unlocking everything", () => {
    expect(() => parseEnabledGames("TEBAK_KATA,TEBAKKATA")).toThrow(/TEBAKKATA/);
  });
});
