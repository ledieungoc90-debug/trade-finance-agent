import type { IdempotencyStore } from "../application/idempotency.js";
import type { BitableRepository } from "./bitable-repository.js";
import type { FeishuClient } from "./client.js";

export type ApprovalInstance = {
  instance_code: string;
  status: string;
  user_id: string;
  form: string;
};

export interface ApprovalApi {
  getInstance(instanceCode: string): Promise<ApprovalInstance>;
}

export class FeishuApprovalApi implements ApprovalApi {
  constructor(private readonly client: FeishuClient) {}

  async getInstance(instanceCode: string): Promise<ApprovalInstance> {
    return this.client.request<ApprovalInstance>(
      `/approval/v4/instances/${encodeURIComponent(instanceCode)}`
    );
  }
}

export function normalizeExpenseApproval(
  instance: ApprovalInstance
): Record<string, string> {
  if (instance.status !== "APPROVED") {
    throw new Error("approval is not approved");
  }
  const fields = JSON.parse(instance.form) as Array<{
    name: string;
    value: string;
  }>;
  const field = (name: string): string => {
    const value = fields.find((item) => item.name === name)?.value;
    if (!value) throw new Error(`missing approval field: ${name}`);
    return value;
  };
  return {
    businessId: `EXP-${instance.instance_code}`,
    applicantOpenId: instance.user_id,
    grossAmount: field("金额"),
    currency: field("币种"),
    approvalInstanceId: instance.instance_code,
    status: "pending_finance_review"
  };
}

export async function syncExpenseApproval(
  instanceCode: string,
  approvalApi: ApprovalApi,
  repository: BitableRepository,
  idempotency: IdempotencyStore
): Promise<string> {
  const claimKey = `approval:${instanceCode}`;
  const businessId = `EXP-${instanceCode}`;
  const claimed = idempotency.claim(claimKey);
  const existing = await repository.findByBusinessId("expenses", businessId);
  if (existing) return existing;
  if (!claimed) throw new Error("approval is already being processed");
  try {
    const instance = await approvalApi.getInstance(instanceCode);
    const fields = normalizeExpenseApproval(instance);
    return await repository.create("expenses", fields);
  } catch (error) {
    idempotency.release(claimKey);
    throw error;
  }
}
