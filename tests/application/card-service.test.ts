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
