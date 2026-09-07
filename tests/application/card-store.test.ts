import { it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CardStore } from "../../src/application/card-store.js";
it("restores durable state and rejects path traversal", () => {
  const dir = mkdtempSync(join(tmpdir(), "finance-cards-"));
  try {
    const store = new CardStore<{ owner: string; version: number }>(dir);
    store.put("session-1", { owner: "ou_sales", version: 2 });
    store.put("session-2", { owner: "ou_sales", version: 3 });
    expect(new CardStore(dir).get("session-1")).toEqual({ owner: "ou_sales", version: 2 });
    expect(() => new CardStore(dir).get("../secret")).toThrow();
    expect(store.prune((value) => value.version < 3)).toBe(1);
    expect(store.get("session-1")).toBeUndefined();
    expect(store.get("session-2")).toBeDefined();
  } finally { rmSync(dir, { recursive: true }); }
});
