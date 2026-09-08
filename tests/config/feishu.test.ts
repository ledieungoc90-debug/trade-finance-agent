import { expect, it } from "vitest";
import { parseFeishuConfig } from "../../src/config/feishu.js";

const baseEnv = () => ({
  FEISHU_APP_ID: "app", FEISHU_APP_SECRET: "secret", FEISHU_VERIFICATION_TOKEN: "verify", FEISHU_BASE_APP_TOKEN: "base",
  FEISHU_TABLE_IDS_JSON: JSON.stringify({ customers: "c", suppliers: "s", sales: "sa", purchases: "p", expenses: "e", transactions: "t", allocations: "a", fxRates: "fx", audit: "au" }),
  FEISHU_EXPENSE_APPROVAL_CODE: "approval", FINANCE_IDEMPOTENCY_DIR: "/tmp/idempotency"
});

it("keeps report table IDs optional for existing deployments", () => {
  expect(parseFeishuConfig(baseEnv()).reportTableIds).toBeUndefined();
});

it("parses the three report table IDs when configured", () => {
  const config = parseFeishuConfig({ ...baseEnv(), FINANCE_REPORT_TABLE_IDS_JSON: JSON.stringify({ receivables: "ar", payables: "ap", profitSummary: "profit" }) });
  expect(config.reportTableIds).toEqual({ receivables: "ar", payables: "ap", profitSummary: "profit" });
});

it("rejects incomplete report mapping", () => {
  expect(() => parseFeishuConfig({ ...baseEnv(), FINANCE_REPORT_TABLE_IDS_JSON: JSON.stringify({ receivables: "ar" }) })).toThrow();
});
