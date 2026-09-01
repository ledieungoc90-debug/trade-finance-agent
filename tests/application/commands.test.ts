import { describe, expect, it, vi } from "vitest";
import { createBusinessDraft } from "../../src/application/commands.js";

describe("createBusinessDraft", () => {
  it("creates a sales draft assigned to submitter confirmation", async () => {
    const repository = { create: vi.fn().mockResolvedValue("rec_1") };
    await expect(
      createBusinessDraft(
        {
          kind: "sale",
          occurredOn: "2026-09-01",
          counterpartyId: "CUS-1",
          currency: "USD",
          grossAmount: "1070.00",
          taxRate: "0.07",
          directCostNet: "700.00",
          dueOn: "2026-09-30"
        },
        { openId: "ou_sales", role: "sales" },
        repository as never
      )
    ).resolves.toEqual({
      recordId: "rec_1",
      status: "pending_submitter_confirmation"
    });
    expect(repository.create).toHaveBeenCalledWith(
      "sales",
      expect.objectContaining({
        status: "pending_submitter_confirmation",
        submitterOpenId: "ou_sales"
      })
    );
  });
});
