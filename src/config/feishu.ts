import { z } from "zod";

const schema = z.object({
  FEISHU_APP_ID: z.string().min(1),
  FEISHU_APP_SECRET: z.string().min(1),
  FEISHU_VERIFICATION_TOKEN: z.string().min(1),
  FEISHU_BASE_APP_TOKEN: z.string().min(1),
  FEISHU_TABLE_IDS_JSON: z.string().min(2),
  FEISHU_EXPENSE_APPROVAL_CODE: z.string().min(1),
  FINANCE_IDEMPOTENCY_DIR: z.string().min(1),
  FINANCE_REPORT_TABLE_IDS_JSON: z.string().min(2).optional()
});

export type FeishuConfig = {
  appId: string;
  appSecret: string;
  verificationToken: string;
  baseAppToken: string;
  tableIds: Record<string, string>;
  reportTableIds?: { receivables: string; payables: string; profitSummary: string };
  expenseApprovalCode: string;
  idempotencyDirectory: string;
};

const tableIdsSchema = z
  .object({
    customers: z.string().min(1),
    suppliers: z.string().min(1),
    sales: z.string().min(1),
    purchases: z.string().min(1),
    expenses: z.string().min(1),
    transactions: z.string().min(1),
    allocations: z.string().min(1),
    fxRates: z.string().min(1),
    audit: z.string().min(1)
  })
  .strict();
const reportTableIdsSchema = z.object({ receivables: z.string().min(1), payables: z.string().min(1), profitSummary: z.string().min(1) }).strict();

export function parseFeishuConfig(
  env: Record<string, string | undefined>
): FeishuConfig {
  const value = schema.parse(env);
  const tableIds = tableIdsSchema.parse(
    JSON.parse(value.FEISHU_TABLE_IDS_JSON)
  );
  const reportTableIds = value.FINANCE_REPORT_TABLE_IDS_JSON === undefined ? undefined : reportTableIdsSchema.parse(JSON.parse(value.FINANCE_REPORT_TABLE_IDS_JSON));
  return {
    appId: value.FEISHU_APP_ID,
    appSecret: value.FEISHU_APP_SECRET,
    verificationToken: value.FEISHU_VERIFICATION_TOKEN,
    baseAppToken: value.FEISHU_BASE_APP_TOKEN,
    tableIds,
    ...(reportTableIds === undefined ? {} : { reportTableIds }),
    expenseApprovalCode: value.FEISHU_EXPENSE_APPROVAL_CODE,
    idempotencyDirectory: value.FINANCE_IDEMPOTENCY_DIR
  };
}
