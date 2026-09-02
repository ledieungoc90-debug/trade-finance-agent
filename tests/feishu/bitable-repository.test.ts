import { describe, expect, it, vi } from "vitest";
import { BitableRepository } from "../../src/feishu/bitable-repository.js";
import { TABLE_DEFINITIONS } from "../../src/feishu/table-map.js";

describe("BitableRepository", () => {
  it("defines all nine finance tables", () => {
    expect(Object.keys(TABLE_DEFINITIONS)).toEqual([
      "customers", "suppliers", "sales", "purchases", "expenses",
      "transactions", "allocations", "fxRates", "audit"
    ]);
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
});
