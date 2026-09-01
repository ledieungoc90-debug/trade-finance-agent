import { describe, expect, it } from "vitest";
import {
  assertPeriodOpen,
  transitionRecord
} from "../../src/domain/workflow.js";

describe("workflow", () => {
  it("allows finance to approve a reviewed record", () => {
    expect(
      transitionRecord("pending_finance_review", "approve", "finance")
    ).toBe("approved");
  });

  it("prevents an agent from approving", () => {
    expect(() =>
      transitionRecord("pending_finance_review", "approve", "agent")
    ).toThrow("finance role required");
  });

  it("blocks direct writes to a closed period", () => {
    expect(() => assertPeriodOpen("closed")).toThrow("period is closed");
  });
});
