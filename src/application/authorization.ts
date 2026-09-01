export type FinanceRole =
  | "sales"
  | "procurement"
  | "employee"
  | "finance"
  | "owner"
  | "agent";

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
  context: { isOwner: boolean; isApproved: boolean }
): boolean {
  if (role === "agent") return action === "create" || action === "view";
  if (role === "finance") return true;
  if (role === "owner") return action === "view";
  if (action === "create" || action === "view") return context.isOwner;
  if (action === "edit") return context.isOwner && !context.isApproved;
  return false;
}
