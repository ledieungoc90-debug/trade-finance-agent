import { describe, expect, it } from "vitest";
import { normalizeExpenseApproval } from "../../src/feishu/approval.js";

describe("expense approval", () => {
  it("maps an approved reimbursement into finance-review fields", () => {
    expect(
      normalizeExpenseApproval({
        instance_code: "APR-1",
        status: "APPROVED",
        user_id: "ou_1",
        form: JSON.stringify([
          { name: "金额", value: "88.50" },
          { name: "币种", value: "CNY" }
        ])
      })
    ).toMatchObject({
      businessId: "EXP-APR-1",
      applicantOpenId: "ou_1",
      grossAmount: "88.50",
      currency: "CNY",
      status: "pending_finance_review"
    });
  });
});
