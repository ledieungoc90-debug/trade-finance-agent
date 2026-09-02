import { describe, expect, it, vi } from "vitest";
import { createBusinessDraft } from "../../src/application/commands.js";

describe("createBusinessDraft", () => {
  it("creates a sales draft assigned to submitter confirmation", async () => {
    const idempotency = { claim: vi.fn().mockReturnValue(true), complete: vi.fn(), release: vi.fn() };
    const repository = {
      findByBusinessId: vi.fn().mockResolvedValue(undefined),
      create: vi.fn().mockResolvedValue("rec_1")
    };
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
        { openId: "ou_sales", role: "sales", requestId: "evt_1" },
        repository as never,
        idempotency
      )
    ).resolves.toEqual({
      recordId: "rec_1",
      status: "pending_submitter_confirmation"
    });
    expect(repository.create).toHaveBeenCalledWith("sales", {
      businessId: "SALE-evt_1",
      customerId: "CUS-1",
      salesOpenId: "ou_sales",
      occurredOn: Date.parse("2026-09-01T00:00:00+08:00"),
      currency: "USD",
      grossAmount: 1070,
      taxRate: 0.07,
      directCostNet: 700,
      dueOn: Date.parse("2026-09-30T00:00:00+08:00"),
      status: "pending_submitter_confirmation"
    });
    expect(idempotency.claim).toHaveBeenCalledWith("evt_1");
  });

  it("returns the existing draft when the same request is retried", async () => {
    const idempotency = { claim: vi.fn().mockReturnValue(false), complete: vi.fn(), release: vi.fn() };
    const repository = {
      findByBusinessId: vi.fn().mockResolvedValue("rec_existing"),
      create: vi.fn()
    };
    await expect(
      createBusinessDraft(
        {
          kind: "purchase",
          occurredOn: "2026-09-01",
          counterpartyId: "SUP-1",
          currency: "CNY",
          grossAmount: "113.00",
          taxRate: "0.13",
          dueOn: "2026-09-30"
        },
        { openId: "ou_buyer", role: "procurement", requestId: "evt_2" },
        repository as never,
        idempotency
      )
    ).resolves.toEqual({
      recordId: "rec_existing",
      status: "pending_submitter_confirmation"
    });
    expect(repository.create).not.toHaveBeenCalled();
    expect(idempotency.claim).toHaveBeenCalledWith("evt_2");
  });

  it("rejects a sales submission from procurement", async () => {
    const idempotency = { claim: vi.fn(), complete: vi.fn(), release: vi.fn() };
    const repository = { findByBusinessId: vi.fn(), create: vi.fn() };
    await expect(
      createBusinessDraft(
        {
          kind: "sale",
          occurredOn: "2026-09-01",
          counterpartyId: "CUS-1",
          currency: "CNY",
          grossAmount: "107.00",
          taxRate: "0.07",
          directCostNet: "70.00"
        },
        { openId: "ou_buyer", role: "procurement", requestId: "evt_3" },
        repository as never,
        idempotency
      )
    ).rejects.toThrow("role cannot submit this business kind");
    expect(idempotency.claim).not.toHaveBeenCalled();
  });

  it("releases a claimed event when lookup fails", async () => {
    const repository = {
      findByBusinessId: vi.fn().mockRejectedValue(new Error("Feishu unavailable")),
      create: vi.fn()
    };
    const idempotency = { claim: vi.fn().mockReturnValue(true), complete: vi.fn(), release: vi.fn() };
    await expect(
      createBusinessDraft(
        {
          kind: "purchase", occurredOn: "2026-09-01", counterpartyId: "SUP-1",
          currency: "CNY", grossAmount: "113.00", taxRate: "0.13"
        },
        { openId: "ou_buyer", role: "procurement", requestId: "evt_fail" },
        repository as never,
        idempotency
      )
    ).rejects.toThrow("Feishu unavailable");
    expect(idempotency.release).toHaveBeenCalledWith("evt_fail");
  });
});
