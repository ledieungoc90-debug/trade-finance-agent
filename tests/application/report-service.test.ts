import { expect, it } from "vitest";
import { ReportService } from "../../src/application/report-service.js";

function repoFixture() {
  const records: Record<string, Map<string, Record<string, unknown>>> = {
    sales: new Map([["sale-1", { businessId: "SALE-1", customerId: "CUS-1", grossAmount: "100", receivedAmount: "0", occurredOn: Date.parse("2026-09-01T00:00:00+08:00"), status: "approved" }]]),
    purchases: new Map(),
    expenses: new Map([["expense-1", { businessId: "EXP-1", grossAmount: "10", occurredOn: Date.parse("2026-09-02T00:00:00+08:00"), status: "approved" }]]),
    allocations: new Map(),
    receivables: new Map(),
    payables: new Map(),
    profitSummary: new Map()
  };
  const creates: Array<{ table: string; fields: Record<string, unknown> }> = [];
  return {
    records,
    creates,
    async list(table: string) { return [...(records[table] ?? new Map()).entries()].map(([record_id, fields]) => ({ record_id, fields })); },
    async get(table: string, id: string) { const row = records[table]?.get(id); if (!row) throw new Error("not found"); return row; },
    async update(table: string, id: string, fields: Record<string, unknown>) { const row = records[table]?.get(id); if (!row) throw new Error("not found"); Object.assign(row, fields); },
    async findByBusinessId(table: string, businessId: string) { return [...(records[table] ?? new Map()).entries()].find(([, fields]) => fields.businessId === businessId)?.[0]; },
    async create(table: string, fields: Record<string, unknown>) { const id = `${table}-${creates.length + 1}`; (records[table] ??= new Map()).set(id, fields); creates.push({ table, fields }); return id; }
  };
}

it("allows founder partial then full collection and preserves approved business status", async () => {
  const repo = repoFixture();
  const service = new ReportService(repo, new Set(["founder"]));
  await expect(service.settleSale("other", "sale-1", "10")).rejects.toThrow("founder required");
  await service.settleSale("founder", "sale-1", "40", 1_000);
  expect(repo.records.sales!.get("sale-1")).toMatchObject({ receivedAmount: "40.00", receivableBalance: "60.00", collectionStatus: "partially_settled", status: "approved" });
  await service.settleSale("founder", "sale-1", "60", 2_000);
  expect(repo.records.sales!.get("sale-1")).toMatchObject({ receivedAmount: "100.00", receivableBalance: "0.00", collectionStatus: "settled", status: "approved" });
});

it("does not double-apply a settlement when summary sync is retried", async () => {
  const repo = repoFixture();
  let failOnce = true;
  const findByBusinessId = repo.findByBusinessId;
  repo.findByBusinessId = async (...args: Parameters<typeof findByBusinessId>) => {
    if (failOnce && args[0] === "receivables") { failOnce = false; throw new Error("summary unavailable"); }
    return findByBusinessId(...args);
  };
  const service = new ReportService(repo, new Set(["founder"]));
  await expect(service.settleSale("founder", "sale-1", "40", 1_000, "settlement-job-1")).rejects.toThrow("summary unavailable");
  await service.settleSale("founder", "sale-1", "40", 1_000, "settlement-job-1");
  expect(repo.records.sales!.get("sale-1")).toMatchObject({ receivedAmount: "40.00", lastSettlementId: "settlement-job-1" });
  expect(repo.creates.filter(item => item.table === "receivables")).toHaveLength(1);
});

it("recovers an older settlement after a later settlement succeeds", async () => {
  const repo = repoFixture();
  let failOnce = true;
  const findByBusinessId = repo.findByBusinessId;
  repo.findByBusinessId = async (...args: Parameters<typeof findByBusinessId>) => {
    if (failOnce && args[0] === "receivables") { failOnce = false; throw new Error("summary unavailable"); }
    return findByBusinessId(...args);
  };
  const service = new ReportService(repo, new Set(["founder"]));
  await expect(service.settleSale("founder", "sale-1", "40", 1_000, "settlement-job-a")).rejects.toThrow("summary unavailable");
  await service.settleSale("founder", "sale-1", "10", 2_000, "settlement-job-b");
  await service.settleSale("founder", "sale-1", "40", 3_000, "settlement-job-a");
  expect(repo.records.sales!.get("sale-1")).toMatchObject({ receivedAmount: "50.00" });
  expect(repo.records.allocations).toBeDefined();
  expect([...repo.records.allocations!.values()].filter(row => row.status === "applied")).toHaveLength(2);
});

it("serializes later settlements behind an older source-write failure", async () => {
  const repo = repoFixture();
  let failSourceOnce = true;
  const update = repo.update;
  repo.update = async (...args: Parameters<typeof update>) => {
    if (failSourceOnce && args[0] === "sales") { failSourceOnce = false; throw new Error("source unavailable"); }
    return update(...args);
  };
  const service = new ReportService(repo, new Set(["founder"]));
  await expect(service.settleSale("founder", "sale-1", "40", 1_000, "settlement-job-a")).rejects.toThrow("source unavailable");
  await expect(service.settleSale("founder", "sale-1", "50", 2_000, "settlement-job-b")).rejects.toThrow("earlier settlement pending");
  await service.settleSale("founder", "sale-1", "40", 3_000, "settlement-job-a");
  await service.settleSale("founder", "sale-1", "50", 4_000, "settlement-job-b");
  expect(repo.records.sales!.get("sale-1")).toMatchObject({ receivedAmount: "90.00" });
});

it("rejects negative, excessive, and non-approved settlement", async () => {
  const repo = repoFixture();
  repo.records.sales!.set("pending", { businessId: "SALE-P", grossAmount: "20", status: "pending_finance_review" });
  const service = new ReportService(repo, new Set(["founder"]));
  await expect(service.settleSale("founder", "sale-1", "-1")).rejects.toThrow("settlement must be non-negative");
  await expect(service.settleSale("founder", "sale-1", "101")).rejects.toThrow("settlement exceeds original amount");
  await expect(service.settleSale("founder", "pending", "1")).rejects.toThrow("approved record required");
});

it("refreshes only approved source rows and idempotently upserts summaries", async () => {
  const repo = repoFixture();
  const service = new ReportService(repo, new Set(["founder"]));
  await service.refresh( Date.parse("2026-09-08T00:00:00+08:00") );
  await service.refresh( Date.parse("2026-09-08T00:00:00+08:00") );
  expect(repo.creates.filter(item => item.table === "receivables")).toHaveLength(1);
  expect(repo.creates.filter(item => item.table === "profitSummary")).toHaveLength(2);
  expect(repo.records.receivables!.get("receivables-1")).toMatchObject({ businessId: "AR-SALE-1", sourceBusinessId: "SALE-1", balance: "100.00", updatedAt: Date.parse("2026-09-08T00:00:00+08:00") });
  const monthly = [...repo.records.profitSummary!.values()].find(row => row.businessId === "PROFIT-month-2026-09");
  expect(monthly).toMatchObject({ businessId: "PROFIT-month-2026-09", periodType: "month", profit: "90.00", updatedAt: Date.parse("2026-09-08T00:00:00+08:00") });
});
