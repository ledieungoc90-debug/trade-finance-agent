import { describe, expect, it } from "vitest";
import { authorize } from "../../src/application/authorization.js";

describe("authorization", () => {
  it("allows sales to edit an owned unapproved record", () => {
    expect(
      authorize("sales", "edit", { isOwner: true, isApproved: false })
    ).toBe(true);
  });

  it("prevents agent execution from approving for a human", () => {
    expect(
      authorize("finance", "approve", { isOwner: false, isApproved: false }, true)
    ).toBe(false);
  });

  it("lets agent execution create only within invoking human scope", () => {
    expect(
      authorize("sales", "create", { isOwner: true, isApproved: false }, true)
    ).toBe(true);
  });
});
