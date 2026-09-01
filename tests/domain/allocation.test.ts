import { describe, expect, it } from "vitest";
import {
  allocatePayment,
  transactionFingerprint
} from "../../src/domain/allocation.js";

describe("allocation", () => {
  it("supports partial settlement", () => {
    expect(
      allocatePayment({ due: "1000.00", allocated: ["300.00", "250.00"] })
    ).toEqual({
      allocatedTotal: "550.00",
      balance: "450.00",
      status: "partially_settled"
    });
  });

  it("rejects over-allocation", () => {
    expect(() =>
      allocatePayment({ due: "1000.00", allocated: ["1000.01"] })
    ).toThrow("allocation exceeds due amount");
  });

  it("creates the same fingerprint for the same source row", () => {
    const row = {
      source: "bank",
      accountId: "ACC-1",
      occurredAt: "2026-09-01T10:00:00+08:00",
      amount: "100.00",
      externalId: "TX-1"
    };
    expect(transactionFingerprint(row)).toBe(transactionFingerprint(row));
  });
});
