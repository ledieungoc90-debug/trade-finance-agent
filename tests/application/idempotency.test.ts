import { describe, expect, it } from "vitest";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileIdempotencyStore } from "../../src/application/idempotency.js";

describe("FileIdempotencyStore", () => {
  it("atomically allows only the first claim", () => {
    const directory = mkdtempSync(join(tmpdir(), "finance-events-"));
    const store = new FileIdempotencyStore(directory);
    expect(store.claim("evt_1")).toBe(true);
    expect(store.claim("evt_1")).toBe(false);
    rmSync(directory, { recursive: true, force: true });
  });

  it("allows retry after a failed operation releases its claim", () => {
    const directory = mkdtempSync(join(tmpdir(), "finance-events-"));
    const store = new FileIdempotencyStore(directory);
    expect(store.claim("evt_2")).toBe(true);
    store.release("evt_2");
    expect(store.claim("evt_2")).toBe(true);
    rmSync(directory, { recursive: true, force: true });
  });

  it("supports approval keys without exposing them as filenames", () => {
    const directory = mkdtempSync(join(tmpdir(), "finance-events-"));
    const store = new FileIdempotencyStore(directory);
    expect(store.claim("approval:APR-2")).toBe(true);
    expect(store.claim("approval:APR-2")).toBe(false);
    expect(readdirSync(directory)).toEqual([
      expect.stringMatching(/^[a-f0-9]{64}\.claimed$/)
    ]);
    rmSync(directory, { recursive: true, force: true });
  });

  it("recovers an abandoned claim but preserves a completed claim", () => {
    const directory = mkdtempSync(join(tmpdir(), "finance-events-"));
    const store = new FileIdempotencyStore(directory, 0);
    expect(store.claim("evt_stale")).toBe(true);
    expect(store.claim("evt_stale")).toBe(true);
    store.complete("evt_stale");
    expect(store.claim("evt_stale")).toBe(false);
    rmSync(directory, { recursive: true, force: true });
  });
});
