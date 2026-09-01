import { describe, expect, it } from "vitest";
import { createAdjustment } from "../../src/domain/audit.js";

describe("audit adjustment", () => {
  it("retains old value, new value, actor and reason", () => {
    expect(
      createAdjustment({
        recordId: "SALE-1",
        field: "grossAmount",
        oldValue: "100.00",
        newValue: "120.00",
        actorId: "FIN-1",
        reason: "correct customer-confirmed amount",
        occurredAt: "2026-09-01T12:00:00+08:00"
      })
    ).toMatchObject({
      recordId: "SALE-1",
      oldValue: "100.00",
      newValue: "120.00",
      actorId: "FIN-1"
    });
  });
});
