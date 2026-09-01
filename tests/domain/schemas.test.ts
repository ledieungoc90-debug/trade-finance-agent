import { describe, expect, it } from "vitest";
import { BusinessRecordInputSchema } from "../../src/domain/schemas.js";

describe("BusinessRecordInputSchema", () => {
  it("accepts a complete foreign-currency sale", () => {
    const result = BusinessRecordInputSchema.safeParse({
      kind: "sale",
      occurredOn: "2026-09-01",
      counterpartyId: "CUS-0001",
      currency: "USD",
      grossAmount: "1070.00",
      taxRate: "0.07",
      dueOn: "2026-09-30",
      directCostNet: "700.00"
    });
    expect(result.success).toBe(true);
  });

  it("rejects a numeric amount", () => {
    const result = BusinessRecordInputSchema.safeParse({
      kind: "sale",
      occurredOn: "2026-09-01",
      counterpartyId: "CUS-0001",
      currency: "CNY",
      grossAmount: 1070,
      taxRate: "0.07",
      dueOn: "2026-09-30",
      directCostNet: "700.00"
    });
    expect(result.success).toBe(false);
  });
});
