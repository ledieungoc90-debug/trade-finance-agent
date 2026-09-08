import { it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CardService } from "../../src/application/card-service.js";
import { CardStore } from "../../src/application/card-store.js";
import { ReportService } from "../../src/application/report-service.js";
import type { BitableRepository } from "../../src/feishu/bitable-repository.js";
import type { FeishuClient } from "../../src/feishu/client.js";

it("restores queued submissions, checks ownership, and confirms without duplicate records", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finance-service-"));
  const rows = new Map<string, Record<string, unknown>>();
  const sent: unknown[] = [];
  const repo = {
    async list() { return [{ record_id: "customer", fields: { businessId: "CUS-1", name: "Test", status: "active" } }]; },
    async findByBusinessId(_table: string, id: string) { return [...rows.entries()].find(([,r]) => r.businessId === id)?.[0]; },
    async create(_table: string, fields: Record<string, unknown>) { const id = `rec-${rows.size}`; rows.set(id, fields); return id; },
    async get(_table: string, id: string) { return rows.get(id)!; },
    async update(_table: string, id: string, fields: Record<string, unknown>) { rows.set(id, { ...rows.get(id), ...fields }); }
  } as unknown as BitableRepository;
  const client = { async request(_path: string, init: RequestInit) { sent.push(JSON.parse(String(init.body))); return {}; } } as FeishuClient;
  const create = () => new CardService(dir, new Set(["ou_sales"]), repo, client);
  try {
    let service = create();
    await service.menu("ou_sales", "finance_sale");
    const id = new CardStore(join(dir, "card-sessions")).all()[0]![0];
    const action = (owner: string, op: string, version = 0) => ({ operator: { open_id: owner }, action: { value: { session: id, op, version }, form_value: { counterpartyId: "CUS-1", occurredOn: "2026-09-06", currency: "USD", grossAmount: "100", taxPercent: "0", directCostNet: "50" } } });
    expect(service.enqueue(action("ou_other", "save"))).toMatchObject({ toast: { type: "error" } });
    service.enqueue(action("ou_sales", "save"));
    service.enqueue(action("ou_sales", "save"));
    service = create();
    await service.drain();
    expect(rows.size).toBe(1);
    expect([...rows.values()][0]?.status).toBe("pending_submitter_confirmation");
    service.enqueue(action("ou_sales", "edit"));
    await service.drain();
    expect(service.enqueue(action("ou_sales", "confirm"))).toMatchObject({ toast: { type: "error" } });
    service.enqueue(action("ou_sales", "save", 1));
    await service.drain();
    service.enqueue(action("ou_sales", "confirm", 1));
    await service.drain();
    service.enqueue(action("ou_sales", "confirm", 1));
    await service.drain();
    expect(rows.size).toBe(1);
    expect([...rows.values()][0]?.status).toBe("pending_finance_review");
    expect(sent.length).toBeGreaterThan(2);
    expect(service.enqueue({ operator: { open_id: "ou_sales" }, action: { value: "not-json" } })).toMatchObject({ toast: { type: "error" } });
  } finally { rmSync(dir, { recursive: true }); }
});

it("deduplicates menu and directory-open deliveries using stable Feishu event identity", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finance-menu-"));
  const sent: Array<Record<string, unknown>> = [];
  const repo = { async list() { return []; } } as unknown as BitableRepository;
  const client = { async request(_path: string, init: RequestInit) { sent.push(JSON.parse(String(init.body))); return {}; } } as FeishuClient;
  try {
    const service = new CardService(dir, new Set(["ou_founder"]), repo, client);
    const menu = { event_id: "evt-menu-1", operator: { operator_id: { open_id: "ou_founder" } }, event_key: "finance_sale" };
    expect(service.enqueueMenu(menu)).toMatchObject({ accepted: true });
    expect(service.enqueueMenu(menu)).toMatchObject({ accepted: true });
    await service.drain();
    expect(sent).toHaveLength(1);
    expect(new CardStore(join(dir, "card-sessions")).all()).toHaveLength(1);

    const open = { event_id: "evt-card-1", operator: { open_id: "ou_founder" }, action: { value: { op: "open", kind: "customers" } } };
    service.enqueue(open);
    service.enqueue(open);
    await service.drain();
    expect(sent).toHaveLength(2);
    expect(new CardStore(join(dir, "card-sessions")).all()).toHaveLength(2);
  } finally { rmSync(dir, { recursive: true }); }
});

it("expires sensitive state and dead-letters permanently failing jobs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finance-lifecycle-"));
  const repo = { async list() { return []; } } as unknown as BitableRepository;
  const client = { async request() { throw new Error("offline"); } } as unknown as FeishuClient;
  try {
    const service = new CardService(dir, new Set(["ou_founder"]), repo, client);
    service.enqueueMenu({ event_id: "evt-fail", operator: { operator_id: { open_id: "ou_founder" } }, event_key: "finance_sale" });
    for (let attempt = 0; attempt < 10; attempt++) await service.drain(Date.now() + attempt * 600_000);
    const jobs = new CardStore<Record<string, unknown>>(join(dir, "card-jobs")).all();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]![1]).toMatchObject({ attempts: 8, dead: true });

    const old = Date.now() - 8 * 86_400_000;
    new CardStore(join(dir, "card-sessions")).put("expired", { owner: "ou_founder", kind: "sale", version: 0, expires: old, state: "form" });
    new CardStore(join(dir, "card-jobs")).put("completed-old", { owner: "ou_founder", session: "", version: 0, op: "menu:finance_sale", form: {}, done: true, dead: false, attempts: 0, nextAt: 0, createdAt: old, finishedAt: old });
    await service.drain(Date.now());
    expect(new CardStore(join(dir, "card-sessions")).get("expired")).toBeUndefined();
    expect(new CardStore(join(dir, "card-jobs")).get("completed-old")).toBeUndefined();
  } finally { rmSync(dir, { recursive: true }); }
});

it("offers only counterparties explicitly marked active", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finance-active-"));
  const sent: Array<Record<string, unknown>> = [];
  const repo = { async list() { return [
    { record_id: "a", fields: { businessId: "CUS-A", name: "Active", status: "active" } },
    { record_id: "u", fields: { businessId: "CUS-U", name: "Unknown" } }
  ]; } } as unknown as BitableRepository;
  const client = { async request(_path: string, init: RequestInit) { sent.push(JSON.parse(String(init.body))); return {}; } } as FeishuClient;
  try {
    const service = new CardService(dir, new Set(["ou_founder"]), repo, client);
    await service.menu("ou_founder", "finance_sale", "active-test");
    const content = String(sent[0]?.content);
    expect(content).toContain("CUS-A");
    expect(content).not.toContain("CUS-U");
  } finally { rmSync(dir, { recursive: true }); }
});

it("does not roll back a progressed deterministic session when delivery is retried", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finance-retry-session-"));
  const repo = { async list() { return [{ record_id: "a", fields: { businessId: "CUS-A", name: "Active", status: "active" } }]; } } as unknown as BitableRepository;
  const client = { async request() { return {}; } } as unknown as FeishuClient;
  try {
    const service = new CardService(dir, new Set(["ou_founder"]), repo, client);
    await service.menu("ou_founder", "finance_sale", "same-delivery");
    const sessions = new CardStore<Record<string, unknown>>(join(dir, "card-sessions"));
    const progressed = { ...sessions.get("same-delivery"), version: 1, state: "review", recordId: "rec-1" };
    sessions.put("same-delivery", progressed);
    await service.menu("ou_founder", "finance_sale", "same-delivery");
    expect(sessions.get("same-delivery")).toMatchObject({ version: 1, state: "review", recordId: "rec-1" });
  } finally { rmSync(dir, { recursive: true }); }
});

it("lists pending records and lets a founder approve exactly once", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finance-review-"));
  const records: Record<"sales" | "purchases", Map<string, Record<string, unknown>>> = {
    sales: new Map([
      ["rec-sale", { businessId: "SALE-1", customerId: "CUS-1", salesOpenId: "ou_founder", occurredOn: Date.parse("2026-09-08T00:00:00+08:00"), currency: "CNY", grossAmount: 100, taxRate: 0.13, directCostNet: 40, status: "pending_finance_review" }],
      ["rec-approved", { businessId: "SALE-OLD", status: "approved" }]
    ]),
    purchases: new Map([["rec-purchase", { businessId: "PURCHASE-1", supplierId: "SUP-1", buyerOpenId: "ou_founder", occurredOn: Date.parse("2026-09-07T00:00:00+08:00"), currency: "USD", grossAmount: 20, taxRate: 0, status: "pending_finance_review" }]])
  };
  const updates: Array<{ table: string; id: string; fields: Record<string, unknown> }> = [];
  const sent: Array<Record<string, unknown>> = [];
  const repo = {
    async list(table: "sales" | "purchases") { return [...records[table].entries()].map(([record_id, fields]) => ({ record_id, fields })); },
    async get(table: "sales" | "purchases", id: string) { return records[table].get(id)!; },
    async update(table: "sales" | "purchases", id: string, fields: Record<string, unknown>) {
      updates.push({ table, id, fields });
      records[table].set(id, { ...records[table].get(id), ...fields });
    }
  } as unknown as BitableRepository;
  const client = { async request(_path: string, init: RequestInit) { sent.push(JSON.parse(String(init.body))); return {}; } } as FeishuClient;
  try {
    const service = new CardService(dir, new Set(["ou_founder"]), repo, client);
    await service.menu("ou_founder", "finance_directory", "directory-menu");
    expect(String(sent.at(-1)?.content)).toContain("待审核单据");
    expect(String(sent.at(-1)?.content)).toContain("登记收款");
    expect(String(sent.at(-1)?.content)).toContain("登记付款");
    expect(String(sent.at(-1)?.content)).toContain("刷新报表");

    service.enqueue({ event_id: "evt-list", operator: { open_id: "ou_founder" }, action: { value: { op: "review_list" } } });
    await service.drain();
    const list = String(sent.at(-1)?.content);
    expect(list).toContain("SALE-1");
    expect(list).toContain("PURCHASE-1");
    expect(list).not.toContain("SALE-OLD");

    service.enqueue({ event_id: "evt-open", operator: { open_id: "ou_founder" }, action: { value: { op: "review_open", table: "sales", recordId: "rec-sale" } } });
    await service.drain();
    const detail = String(sent.at(-1)?.content);
    expect(detail).toContain("确认入账");
    expect(detail).toContain("税率：13%");
    expect(detail).not.toContain("税率：0.13");
    const reviewSession = new CardStore<Record<string, unknown>>(join(dir, "card-sessions")).all().find(([, value]) => value.kind === "review-sale")![0];
    const approve = { event_id: "evt-approve", operator: { open_id: "ou_founder" }, action: { value: { op: "review_approve", session: reviewSession, version: 0 } } };
    expect(service.enqueue({ ...approve, operator: { open_id: "ou_other" } })).toMatchObject({ toast: { type: "error" } });
    service.enqueue(approve);
    service.enqueue(approve);
    await service.drain();
    expect(updates).toEqual([{ table: "sales", id: "rec-sale", fields: { status: "approved" } }]);
    expect(records.sales.get("rec-sale")?.status).toBe("approved");
  } finally { rmSync(dir, { recursive: true }); }
});

it("lets a founder reject a pending purchase", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finance-reject-"));
  const record: Record<string, unknown> = { businessId: "PURCHASE-2", supplierId: "SUP-1", buyerOpenId: "ou_founder", occurredOn: Date.now(), currency: "CNY", grossAmount: 50, taxRate: 0, status: "pending_finance_review" };
  const repo = {
    async list() { return [{ record_id: "rec-purchase", fields: record }]; },
    async get() { return record; },
    async update(_table: string, _id: string, fields: Record<string, unknown>) { Object.assign(record, fields); }
  } as unknown as BitableRepository;
  const client = { async request() { return {}; } } as unknown as FeishuClient;
  try {
    const service = new CardService(dir, new Set(["ou_founder"]), repo, client);
    service.enqueue({ event_id: "evt-open-purchase", operator: { open_id: "ou_founder" }, action: { value: { op: "review_open", table: "purchases", recordId: "rec-purchase" } } });
    await service.drain();
    const session = new CardStore<Record<string, unknown>>(join(dir, "card-sessions")).all().find(([, value]) => value.kind === "review-purchase")![0];
    service.enqueue({ event_id: "evt-reject", operator: { open_id: "ou_founder" }, action: { value: { op: "review_reject", session, version: 0 } } });
    await service.drain();
    expect(record.status).toBe("rejected");
  } finally { rmSync(dir, { recursive: true }); }
});

it("lets a founder register a partial collection from the finance menu", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finance-settlement-card-"));
  const records: Record<string, Map<string, Record<string, unknown>>> = {
    sales: new Map([["sale", { businessId: "SALE-SETTLE", customerId: "CUS-1", occurredOn: Date.now(), currency: "CNY", grossAmount: "100", receivedAmount: "0", status: "approved" }]]),
    purchases: new Map(), expenses: new Map(), receivables: new Map(), payables: new Map(), profitSummary: new Map()
  };
  const tableRecords = (table: string) => records[table] ?? (records[table] = new Map());
  const repo = {
    async list(table: string) { return [...(records[table] ?? new Map()).entries()].map(([record_id, fields]) => ({ record_id, fields })); },
    async get(table: string, id: string) { return tableRecords(table).get(id)!; },
    async update(table: string, id: string, fields: Record<string, unknown>) { Object.assign(tableRecords(table).get(id)!, fields); },
    async findByBusinessId(table: string, businessId: string) { return [...(records[table] ?? new Map()).entries()].find(([, fields]) => fields.businessId === businessId)?.[0]; },
    async create(table: string, fields: Record<string, unknown>) { const map = tableRecords(table); const id = `${table}-${map.size + 1}`; map.set(id, fields); return id; }
  } as unknown as BitableRepository;
  const sent: Array<Record<string, unknown>> = [];
  const client = { async request(_path: string, init: RequestInit) { sent.push(JSON.parse(String(init.body))); return {}; } } as FeishuClient;
  try {
    const reports = new ReportService(repo, new Set(["ou_founder"]));
    const service = new CardService(dir, new Set(["ou_founder"]), repo, client, reports);
    service.enqueue({ event_id: "evt-settlement-list", operator: { open_id: "ou_founder" }, action: { value: { op: "settlement_list", table: "sales" } } });
    await service.drain();
    expect(String(sent.at(-1)?.content)).toContain("SALE-SETTLE");
    service.enqueue({ event_id: "evt-settlement-open", operator: { open_id: "ou_founder" }, action: { value: { op: "settlement_open", table: "sales", recordId: "sale" } } });
    await service.drain();
    const session = new CardStore<Record<string, unknown>>(join(dir, "card-sessions")).all().find(([, value]) => value.kind === "settlement-sale")![0];
    service.enqueue({ event_id: "evt-settlement-save", operator: { open_id: "ou_founder" }, action: { value: { op: "settlement_save", session, version: 0 }, form_value: { amount: "40" } } });
    await service.drain();
    expect(records.sales?.get("sale")).toMatchObject({ receivedAmount: "40.00", receivableBalance: "60.00", collectionStatus: "partially_settled" });
  } finally { rmSync(dir, { recursive: true }); }
});

it("rechecks founder access when queued report jobs execute", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finance-report-auth-"));
  const founders = new Set(["ou_founder"]);
  let listCalls = 0;
  let refreshCalls = 0;
  const repo = { async list() { listCalls++; return []; } } as unknown as BitableRepository;
  const reports = { async refresh() { refreshCalls++; } } as unknown as ReportService;
  const sent: Array<Record<string, unknown>> = [];
  const client = { async request(_path: string, init: RequestInit) { sent.push(JSON.parse(String(init.body))); return {}; } } as FeishuClient;
  try {
    const service = new CardService(dir, founders, repo, client, reports);
    service.enqueue({ event_id: "evt-refresh-auth", operator: { open_id: "ou_founder" }, action: { value: { op: "report_refresh" } } });
    service.enqueue({ event_id: "evt-list-auth", operator: { open_id: "ou_founder" }, action: { value: { op: "settlement_list", table: "sales" } } });
    founders.delete("ou_founder");
    await service.drain();
    expect(listCalls).toBe(0);
    expect(refreshCalls).toBe(0);
    expect(String(sent.at(-1)?.content)).toContain("无权");
  } finally { rmSync(dir, { recursive: true }); }
});

it("refreshes reports after a founder approves a business record", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finance-review-report-"));
  const record = { businessId: "SALE-REPORT", status: "pending_finance_review" };
  let refreshCalls = 0;
  const repo = {
    async list() { return [{ record_id: "sale", fields: record }]; },
    async get() { return record; },
    async update(_table: string, _id: string, fields: Record<string, unknown>) { Object.assign(record, fields); }
  } as unknown as BitableRepository;
  const reports = { async refresh() { refreshCalls++; } } as unknown as ReportService;
  const client = { async request() { return {}; } } as unknown as FeishuClient;
  try {
    const service = new CardService(dir, new Set(["ou_founder"]), repo, client, reports);
    service.enqueue({ event_id: "evt-report-open", operator: { open_id: "ou_founder" }, action: { value: { op: "review_open", table: "sales", recordId: "sale" } } });
    await service.drain();
    const session = new CardStore<Record<string, unknown>>(join(dir, "card-sessions")).all().find(([, value]) => value.kind === "review-sale")![0];
    service.enqueue({ event_id: "evt-report-approve", operator: { open_id: "ou_founder" }, action: { value: { op: "review_approve", session, version: 0 } } });
    await service.drain();
    expect(record.status).toBe("approved");
    expect(refreshCalls).toBe(1);
  } finally { rmSync(dir, { recursive: true }); }
});
