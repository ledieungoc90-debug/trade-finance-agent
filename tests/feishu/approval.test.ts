import { describe, expect, it, vi } from "vitest";
import {
  normalizeExpenseApproval,
  syncExpenseApproval
} from "../../src/feishu/approval.js";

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

  it("fetches and idempotently writes an approved expense", async () => {
    const instance = {
      instance_code: "APR-2",
      status: "APPROVED",
      user_id: "ou_2",
      form: JSON.stringify([
        { name: "金额", value: "120.00" },
        { name: "币种", value: "CNY" }
      ])
    };
    const approvalApi = { getInstance: vi.fn().mockResolvedValue(instance) };
    const repository = {
      findByBusinessId: vi.fn().mockResolvedValue(undefined),
      create: vi.fn().mockResolvedValue("rec_expense")
    };
    const idempotency = { claim: vi.fn().mockReturnValue(true), release: vi.fn() };
    await expect(
      syncExpenseApproval(
        "APR-2",
        approvalApi,
        repository as never,
        idempotency
      )
    ).resolves.toBe("rec_expense");
    expect(repository.create).toHaveBeenCalledWith("expenses", {
      businessId: "EXP-APR-2",
      applicantOpenId: "ou_2",
      grossAmount: "120.00",
      currency: "CNY",
      approvalInstanceId: "APR-2",
      status: "pending_finance_review"
    });
  });
});
