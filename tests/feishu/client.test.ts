import { describe, expect, it, vi } from "vitest";
import { parseFeishuConfig } from "../../src/config/feishu.js";
import { FeishuClient } from "../../src/feishu/client.js";

describe("FeishuClient", () => {
  it("rejects missing credentials", () => {
    expect(() => parseFeishuConfig({})).toThrow("FEISHU_APP_ID");
  });

  it("loads table ids only from the environment", () => {
    const tableIds = {
      customers: "tbl_customers",
      suppliers: "tbl_suppliers",
      sales: "tbl_sales",
      purchases: "tbl_purchases",
      expenses: "tbl_expenses",
      transactions: "tbl_transactions",
      allocations: "tbl_allocations",
      fxRates: "tbl_fx",
      audit: "tbl_audit"
    };
    expect(
      parseFeishuConfig({
        FEISHU_APP_ID: "cli_x",
        FEISHU_APP_SECRET: "secret",
        FEISHU_VERIFICATION_TOKEN: "verify",
        FEISHU_BASE_APP_TOKEN: "base",
        FEISHU_EXPENSE_APPROVAL_CODE: "EXPENSE-APPROVAL",
        FINANCE_IDEMPOTENCY_DIR: "data/events",
        FEISHU_TABLE_IDS_JSON: JSON.stringify(tableIds)
      }).tableIds
    ).toEqual(tableIds);
  });

  it("rejects a partial table mapping", () => {
    expect(() =>
      parseFeishuConfig({
        FEISHU_APP_ID: "cli_x",
        FEISHU_APP_SECRET: "secret",
        FEISHU_VERIFICATION_TOKEN: "verify",
        FEISHU_BASE_APP_TOKEN: "base",
        FEISHU_EXPENSE_APPROVAL_CODE: "EXPENSE-APPROVAL",
        FINANCE_IDEMPOTENCY_DIR: "data/events",
        FEISHU_TABLE_IDS_JSON: JSON.stringify({ sales: "tbl_sales" })
      })
    ).toThrow();
  });

  it("caches tenant token until expiry", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ code: 0, tenant_access_token: "t-1", expire: 7200 }),
        { status: 200 }
      )
    );
    const client = new FeishuClient(
      {
        appId: "cli_x",
        appSecret: "secret",
        verificationToken: "verify",
        baseAppToken: "base",
        tableIds: {},
        expenseApprovalCode: "EXPENSE-APPROVAL",
        idempotencyDirectory: "data/events"
      },
      fetcher
    );
    expect(await client.getTenantToken()).toBe("t-1");
    expect(await client.getTenantToken()).toBe("t-1");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
