import {
  BusinessRecordInputSchema,
  type BusinessRecordInput
} from "../domain/schemas.js";
import type { BitableRepository } from "../feishu/bitable-repository.js";
import type { FinanceRole } from "./authorization.js";
import type { IdempotencyStore } from "./idempotency.js";

function feishuDate(value: string): number {
  return Date.parse(`${value}T00:00:00+08:00`);
}

export async function createBusinessDraft(
  input: BusinessRecordInput,
  actor: { openId: string; role: FinanceRole; requestId: string },
  repository: BitableRepository,
  idempotency: IdempotencyStore
): Promise<{
  recordId: string;
  status: "pending_submitter_confirmation";
}> {
  const value = BusinessRecordInputSchema.parse(input);
  const allowed =
    (value.kind === "sale" && actor.role === "sales") ||
    (value.kind === "purchase" && actor.role === "procurement");
  if (!allowed) {
    throw new Error("role cannot submit this business kind");
  }
  const table = value.kind === "sale" ? "sales" : "purchases";
  const status = "pending_submitter_confirmation" as const;
  const businessId = `${value.kind.toUpperCase()}-${actor.requestId}`;
  const claimed = idempotency.claim(actor.requestId);
  try {
    const existingRecordId = await repository.findByBusinessId(table, businessId);
    if (existingRecordId) {
      if (claimed) idempotency.complete(actor.requestId);
      return { recordId: existingRecordId, status };
    }
    if (!claimed) throw new Error("request is already being processed");
    const fields = value.kind === "sale"
    ? {
        businessId,
        customerId: value.counterpartyId,
        salesOpenId: actor.openId,
        occurredOn: feishuDate(value.occurredOn),
        currency: value.currency,
        grossAmount: Number(value.grossAmount),
        taxRate: Number(value.taxRate),
        directCostNet: Number(value.directCostNet),
        ...(value.dueOn ? { dueOn: feishuDate(value.dueOn) } : {}),
        status
      }
    : {
        businessId,
        supplierId: value.counterpartyId,
        buyerOpenId: actor.openId,
        occurredOn: feishuDate(value.occurredOn),
        currency: value.currency,
        grossAmount: Number(value.grossAmount),
        taxRate: Number(value.taxRate),
        ...(value.dueOn ? { dueOn: feishuDate(value.dueOn) } : {}),
        status
      };
    const recordId = await repository.create(table, fields);
    idempotency.complete(actor.requestId);
    return { recordId, status };
  } catch (error) {
    if (claimed) idempotency.release(actor.requestId);
    throw error;
  }
}
