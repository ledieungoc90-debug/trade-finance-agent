import { createHash } from "node:crypto";
import { Decimal } from "decimal.js";

export function allocatePayment(input: {
  due: string;
  allocated: string[];
}): {
  allocatedTotal: string;
  balance: string;
  status: "approved" | "partially_settled" | "settled";
} {
  const due = new Decimal(input.due);
  const total = input.allocated.reduce(
    (sum, item) => sum.plus(item),
    new Decimal(0)
  );
  if (total.greaterThan(due)) {
    throw new Error("allocation exceeds due amount");
  }
  const balance = due.minus(total);
  const status = total.isZero()
    ? "approved"
    : balance.isZero()
      ? "settled"
      : "partially_settled";
  return {
    allocatedTotal: total.toFixed(2),
    balance: balance.toFixed(2),
    status
  };
}

export function transactionFingerprint(input: {
  source: string;
  accountId: string;
  occurredAt: string;
  amount: string;
  externalId: string;
}): string {
  const canonical = [
    input.source,
    input.accountId,
    input.occurredAt,
    input.amount,
    input.externalId
  ].join("|");
  return createHash("sha256").update(canonical).digest("hex");
}
