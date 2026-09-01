import { randomUUID } from "node:crypto";
import {
  BusinessRecordInputSchema,
  type BusinessRecordInput
} from "../domain/schemas.js";
import type { BitableRepository } from "../feishu/bitable-repository.js";
import type { FinanceRole } from "./authorization.js";

export async function createBusinessDraft(
  input: BusinessRecordInput,
  actor: { openId: string; role: FinanceRole },
  repository: BitableRepository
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
  const recordId = await repository.create(table, {
    ...value,
    businessId: `${value.kind.toUpperCase()}-${randomUUID()}`,
    submitterOpenId: actor.openId,
    status
  });
  return { recordId, status };
}
