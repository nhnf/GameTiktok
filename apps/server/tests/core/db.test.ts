import { describe, expect, it } from "vitest";
import { sqliteUrl } from "../../src/core/db.js";

describe("sqliteUrl", () => {
  it("serializes SQLite writes on one connection without a pool timeout", () => {
    expect(sqliteUrl("file:./dev.db")).toBe("file:./dev.db?connection_limit=1&pool_timeout=0");
  });
  it("keeps params the user set and leaves other databases alone", () => {
    expect(sqliteUrl("file:./dev.db?connection_limit=3")).toBe("file:./dev.db?connection_limit=3&pool_timeout=0");
    expect(sqliteUrl("postgresql://x/y")).toBe("postgresql://x/y");
  });
});
