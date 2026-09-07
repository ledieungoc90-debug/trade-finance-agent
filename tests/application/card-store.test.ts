import { it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CardStore } from "../../src/application/card-store.js";
it("restores durable state and rejects path traversal", () => {
  const dir = mkdtempSync(join(tmpdir(), "finance-cards-"));
  try {
    new CardStore(dir).put("session-1", { owner: "ou_sales", version: 2 });
    expect(new CardStore(dir).get("session-1")).toEqual({ owner: "ou_sales", version: 2 });
    expect(() => new CardStore(dir).get("../secret")).toThrow();
  } finally { rmSync(dir, { recursive: true }); }
});
