import { describe, expect, it, vi } from "vitest";
import { BitableRepository } from "../../src/feishu/bitable-repository.js";
import { TABLE_DEFINITIONS } from "../../src/feishu/table-map.js";

describe("BitableRepository", () => {
  it("defines all finance tables", () => {
    expect(Object.keys(TABLE_DEFINITIONS)).toEqual([
      "customers", "suppliers", "sales", "purchases", "expenses",
      "transactions", "allocations", "fxRates", "audit", "receivables", "payables", "profitSummary"
    ]);
    expect(TABLE_DEFINITIONS.sales).toContain("receivedAmount");
    expect(TABLE_DEFINITIONS.sales).toContain("lastSettlementId");
    expect(TABLE_DEFINITIONS.purchases).toContain("paidAmount");
    expect(TABLE_DEFINITIONS.purchases).toContain("lastSettlementId");
    expect(TABLE_DEFINITIONS.allocations).toContain("nextAmount");
    expect(TABLE_DEFINITIONS.receivables).toContain("updatedAt");
    expect(TABLE_DEFINITIONS.payables).toContain("updatedAt");
    expect(TABLE_DEFINITIONS.profitSummary).toContain("updatedAt");
  });

  it("creates a record with the business id", async () => {
    const request = vi.fn().mockResolvedValue({ record: { record_id: "rec_1" } });
    const repository = new BitableRepository(
      { request } as never,
      "base_1",
      { sales: "tbl_sales" }
    );
    await expect(
      repository.create("sales", { businessId: "SALE-1", status: "draft" })
    ).resolves.toBe("rec_1");
    expect(request).toHaveBeenCalledWith(
      "/bitable/v1/apps/base_1/tables/tbl_sales/records",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("normalizes decimal strings for number fields", async () => {
    const request = vi.fn().mockResolvedValue({ record: { record_id: "rec_1" } });
    const repository = new BitableRepository({ request } as never, "base_1", { sales: "tbl_sales" });
    await repository.update("sales", "rec_1", { receivedAmount: "40.00", collectionStatus: "partially_settled" });
    expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body))).toEqual({ fields: { receivedAmount: 40, collectionStatus: "partially_settled" } });
  });

  it("reads every page of an active directory", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce({ items: [{ record_id: "rec_1", fields: { name: "A" } }], has_more: true, page_token: "next" })
      .mockResolvedValueOnce({ items: [{ record_id: "rec_2", fields: { name: "B" } }], has_more: false });
    const repository = new BitableRepository({ request } as never, "base_1", { customers: "tbl_customers" });
    await expect(repository.list("customers")).resolves.toHaveLength(2);
    expect(request.mock.calls[1]?.[0]).toContain("page_token=next");
  });
});
