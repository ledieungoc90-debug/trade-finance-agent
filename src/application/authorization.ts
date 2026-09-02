export type FinanceRole =
  | "sales"
  | "procurement"
  | "employee"
  | "finance"
  | "owner";

export type FinanceAction =
  | "create"
  | "view"
  | "edit"
  | "approve"
  | "allocate"
  | "close";

export function authorize(
  role: FinanceRole,
  action: FinanceAction,
  context: { isOwner: boolean; isApproved: boolean },
  executedByAgent = false
): boolean {
  if (
    executedByAgent &&
    (action === "approve" || action === "allocate" || action === "close")
  ) return false;
  if (role === "finance") return true;
  if (role === "owner") return action === "view";
  if (action === "create" || action === "view") return context.isOwner;
  if (action === "edit") return context.isOwner && !context.isApproved;
  return false;
}
