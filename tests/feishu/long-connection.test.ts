import { describe, expect, it, vi } from "vitest";
import { handleApprovedExpense } from "../../src/feishu/long-connection.js";

describe("Feishu long connection adapters", () => {
  it("syncs only an approved instance for the configured definition", async () => {
    const sync = vi.fn().mockResolvedValue(undefined);
    await expect(handleApprovedExpense({
      approval_code: "expense-code",
      instance_code: "instance-1",
      status: "APPROVED"
    }, "expense-code", sync)).resolves.toBe(true);
    expect(sync).toHaveBeenCalledWith("instance-1");
  });

  it.each([
    { approval_code: "other", instance_code: "instance-1", status: "APPROVED" },
    { approval_code: "expense-code", instance_code: "instance-1", status: "PENDING" },
    { approval_code: "expense-code", status: "APPROVED" }
  ])("ignores unrelated or incomplete approval events", async (event) => {
    const sync = vi.fn().mockResolvedValue(undefined);
    await expect(handleApprovedExpense(event, "expense-code", sync)).resolves.toBe(false);
    expect(sync).not.toHaveBeenCalled();
  });
});
