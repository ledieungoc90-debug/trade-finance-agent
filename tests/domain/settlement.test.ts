import { expect, it } from "vitest";
import { ageBucket, calculateSettlement, periodOf } from "../../src/domain/settlement.js";

it("calculates partial and full settlement with Decimal", () => {
  expect(calculateSettlement("100.00", "40")).toEqual({ balance: "60.00", status: "partially_settled" });
  expect(calculateSettlement("100", "100")).toEqual({ balance: "0.00", status: "settled" });
});

it("rejects negative or over-settlement", () => {
  expect(() => calculateSettlement("100", "-1")).toThrow("settlement must be non-negative");
  expect(() => calculateSettlement("100", "101")).toThrow("settlement exceeds original amount");
});

it("assigns documented aging buckets", () => {
  const asOf = Date.parse("2026-09-08T00:00:00+08:00");
  expect(ageBucket(Date.parse("2026-09-10T00:00:00+08:00"), asOf)).toBe("未到期");
  expect(ageBucket(Date.parse("2026-09-01T00:00:00+08:00"), asOf)).toBe("逾期1-7天");
  expect(ageBucket(Date.parse("2026-05-01T00:00:00+08:00"), asOf)).toBe("逾期超过90天");
});

it("returns Shanghai month and quarter periods", () => {
  expect(periodOf(Date.parse("2026-09-30T23:30:00Z"))).toEqual({ month: "2026-10", quarter: "2026-Q4" });
});
