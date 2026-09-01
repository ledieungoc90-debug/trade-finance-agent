import type { RecordStatus } from "./types.js";

export function transitionRecord(
  status: RecordStatus,
  action: "submit" | "confirm" | "approve" | "reject",
  actorRole:
    | "sales"
    | "procurement"
    | "employee"
    | "finance"
    | "owner"
    | "agent"
): RecordStatus {
  if (
    (action === "approve" || action === "reject") &&
    actorRole !== "finance"
  ) {
    throw new Error("finance role required");
  }

  const key = `${status}:${action}`;
  const transitions: Partial<Record<string, RecordStatus>> = {
    "draft:submit": "pending_submitter_confirmation",
    "pending_submitter_confirmation:confirm": "pending_finance_review",
    "pending_finance_review:approve": "approved",
    "pending_finance_review:reject": "rejected",
    "rejected:submit": "pending_submitter_confirmation"
  };
  const next = transitions[key];
  if (!next) {
    throw new Error(`invalid transition: ${key}`);
  }
  return next;
}

export function assertPeriodOpen(status: "open" | "closed"): void {
  if (status === "closed") {
    throw new Error("period is closed");
  }
}
