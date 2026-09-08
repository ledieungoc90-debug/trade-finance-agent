import { expect, it } from "vitest";
import { buildPayableRows, buildProfitRows, buildReceivableRows } from "../../src/domain/reports.js";

const asOf = Date.parse("2026-09-08T00:00:00+08:00");

it("builds receivables from approved sales only", () => {
  const rows = buildReceivableRows([
    { businessId: "SALE-1", customerId: "CUS-1", grossAmount: "100", receivedAmount: "40", dueOn: Date.parse("2026-09-01T00:00:00+08:00"), status: "approved" },
    { businessId: "SALE-PENDING", customerId: "CUS-2", grossAmount: "50", status: "pending_finance_review" }
  ], asOf);
  expect(rows).toEqual([expect.objectContaining({ businessId: "SALE-1", originalAmount: "100.00", settledAmount: "40.00", balance: "60.00", status: "partially_settled", age: "逾期1-7天" })]);
});

it("builds payables and defaults missing settlement to zero", () => {
  const rows = buildPayableRows([{ businessId: "PUR-1", supplierId: "SUP-1", grossAmount: "80", status: "approved" }], asOf);
  expect(rows[0]).toMatchObject({ businessId: "PUR-1", supplierId: "SUP-1", originalAmount: "80.00", settledAmount: "0.00", balance: "80.00", status: "approved" });
});

it("aggregates monthly and quarterly profit without floating point drift", () => {
  const sales = [
    { businessId: "SALE-1", occurredOn: Date.parse("2026-09-01T00:00:00+08:00"), grossAmount: "100.10", directCostNet: "40.05", status: "approved" },
    { businessId: "SALE-2", occurredOn: Date.parse("2026-09-15T00:00:00+08:00"), grossAmount: "20", directCostNet: "5", status: "pending_finance_review" }
  ];
  const expenses = [{ businessId: "EXP-1", occurredOn: Date.parse("2026-09-02T00:00:00+08:00"), grossAmount: "10.05", status: "approved" }];
  const result = buildProfitRows(sales, expenses);
  expect(result.monthly).toEqual([expect.objectContaining({ period: "2026-09", revenue: "100.10", directCost: "40.05", expense: "10.05", profit: "50.00", margin: "49.9500%" })]);
  expect(result.quarterly).toEqual([expect.objectContaining({ period: "2026-Q3", revenue: "100.10", profit: "50.00" })]);
});
