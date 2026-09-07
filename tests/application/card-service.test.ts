import { it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CardService } from "../../src/application/card-service.js";
import { CardStore } from "../../src/application/card-store.js";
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
