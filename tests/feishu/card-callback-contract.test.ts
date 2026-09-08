import { expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as lark from "@larksuiteoapi/node-sdk";
import { CardService } from "../../src/application/card-service.js";
import { CardStore } from "../../src/application/card-store.js";
import type { BitableRepository } from "../../src/feishu/bitable-repository.js";
import type { FeishuClient } from "../../src/feishu/client.js";

it("preserves Feishu v2 card form values through EventDispatcher and returns a toast", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finance-card-contract-"));
  const rows = new Map<string, Record<string, unknown>>();
  const repo = {
    async list() { return [{ record_id: "customer", fields: { businessId: "CUS-1", name: "Test", status: "active" } }]; },
    async findByBusinessId() { return undefined; },
    async create(_table: string, fields: Record<string, unknown>) { rows.set("record", fields); return "record"; },
    async get() { return rows.get("record")!; },
    async update() {}
  } as unknown as BitableRepository;
  const client = { async request() { return {}; } } as unknown as FeishuClient;
  try {
    const service = new CardService(dir, new Set(["ou_founder"]), repo, client);
    await service.menu("ou_founder", "finance_sale", "contract-session");
    const session = new CardStore(join(dir, "card-sessions")).all()[0]![0];
    const dispatcher = new lark.EventDispatcher({ loggerLevel: lark.LoggerLevel.warn }).register({
      "card.action.trigger": async (event: unknown) => service.enqueue(event)
    });
    const response = await dispatcher.invoke({
      schema: "2.0",
      header: { event_id: "evt-card-contract", event_type: "card.action.trigger", create_time: "1788720000000", token: "verification-token", app_id: "cli_test", tenant_key: "tenant" },
      event: {
        operator: { open_id: "ou_founder", tenant_key: "tenant" },
        token: "card-callback-token",
        context: { open_message_id: "om_message", open_chat_id: "oc_chat" },
        action: {
          tag: "button",
          value: { session, version: 0, op: "save" },
          form_value: { counterpartyId: "CUS-1", occurredOn: "2026-09-06", currency: "CNY", grossAmount: "100", taxPercent: "13", directCostNet: "40" }
        }
      }
    }, { needCheck: false });
    expect(response).toEqual({ toast: { type: "info", content: "已收到，请查看机器人回复" } });
    await service.drain();
    expect(rows.get("record")).toMatchObject({ customerId: "CUS-1", grossAmount: 100, taxRate: 0.13 });
  } finally { rmSync(dir, { recursive: true }); }
});

it("preserves a founder review decision through the Feishu v2 dispatcher", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finance-review-contract-"));
  const record: Record<string, unknown> = { businessId: "SALE-1", customerId: "CUS-1", occurredOn: Date.now(), currency: "CNY", grossAmount: 100, taxRate: 0.13, directCostNet: 40, status: "pending_finance_review" };
  const repo = {
    async list() { return [{ record_id: "rec-sale", fields: record }]; },
    async get() { return record; },
    async update(_table: string, _id: string, fields: Record<string, unknown>) { Object.assign(record, fields); }
  } as unknown as BitableRepository;
  let messageCount = 0;
  const client = { async request() { messageCount += 1; return {}; } } as unknown as FeishuClient;
  const dispatcherFor = (service: CardService) => new lark.EventDispatcher({ loggerLevel: lark.LoggerLevel.warn }).register({
    "card.action.trigger": async (event: unknown) => service.enqueue(event)
  });
  const envelope = (eventId: string, value: Record<string, unknown>) => ({
    schema: "2.0",
    header: { event_id: eventId, event_type: "card.action.trigger", create_time: "1788720000000", token: "verification-token", app_id: "cli_test", tenant_key: "tenant" },
    event: { operator: { open_id: "ou_founder", tenant_key: "tenant" }, token: "same-card-token", context: { open_message_id: "om_review", open_chat_id: "oc_chat" }, action: { tag: "button", value } }
  });
  try {
    const service = new CardService(dir, new Set(["ou_founder"]), repo, client);
    const dispatcher = dispatcherFor(service);
    await dispatcher.invoke(envelope("evt-open-review", { op: "review_open", table: "sales", recordId: "rec-sale" }), { needCheck: false });
    await service.drain();
    await dispatcher.invoke(envelope("evt-open-review-again", { op: "review_open", table: "sales", recordId: "rec-sale" }), { needCheck: false });
    await service.drain();
    expect(messageCount).toBe(2);
    const session = new CardStore<Record<string, unknown>>(join(dir, "card-sessions")).all().find(([, value]) => value.kind === "review-sale")![0];
    const response = await dispatcher.invoke(envelope("evt-approve-review", { op: "review_approve", session, version: 0 }), { needCheck: false });
    expect(response).toEqual({ toast: { type: "info", content: "已收到，请查看机器人回复" } });
    await service.drain();
    expect(record.status).toBe("approved");
  } finally { rmSync(dir, { recursive: true }); }
});
