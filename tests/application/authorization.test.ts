import { describe, expect, it } from "vitest";
import { authorize } from "../../src/application/authorization.js";

describe("authorization", () => {
  it("allows sales to edit an owned unapproved record", () => {
    expect(
      authorize("sales", "edit", { isOwner: true, isApproved: false })
    ).toBe(true);
  });

  it("prevents the agent from approving", () => {
    expect(
      authorize("agent", "approve", { isOwner: false, isApproved: false })
    ).toBe(false);
  });

  it("does not give the agent independent global view permission", () => {
    expect(
      authorize("agent", "view", { isOwner: false, isApproved: true })
    ).toBe(false);
  });
});
