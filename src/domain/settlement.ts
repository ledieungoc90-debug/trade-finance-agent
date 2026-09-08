import { Decimal } from "decimal.js";

export type SettlementStatus = "approved" | "partially_settled" | "settled";

function amount(value: string, label: string): Decimal {
  let parsed: Decimal;
  try { parsed = new Decimal(value); } catch { throw new Error(`${label} must be a valid amount`); }
  if (!parsed.isFinite()) throw new Error(`${label} must be a valid amount`);
  return parsed;
}

export function calculateSettlement(original: string, settled: string): { balance: string; status: SettlementStatus } {
  const total = amount(original, "original amount");
  const paid = amount(settled, "settlement");
  if (total.isNegative()) throw new Error("original amount must be non-negative");
  if (paid.isNegative()) throw new Error("settlement must be non-negative");
  if (paid.gt(total)) throw new Error("settlement exceeds original amount");
  const balance = total.minus(paid);
  const status: SettlementStatus = balance.isZero() ? "settled" : paid.isZero() ? "approved" : "partially_settled";
  return { balance: balance.toFixed(2), status };
}

type AgeBucket = "未到期" | "逾期1-7天" | "逾期8-30天" | "逾期31-60天" | "逾期61-90天" | "逾期超过90天";

function shanghaiDateParts(timestamp: number): [number, number, number] {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(timestamp));
  const get = (type: string) => Number(parts.find(part => part.type === type)?.value);
  return [get("year"), get("month"), get("day")];
}

export function ageBucket(dueOn: number | undefined, asOf: number): AgeBucket {
  if (dueOn === undefined || !Number.isFinite(dueOn)) return "未到期";
  const [dueYear, dueMonth, dueDay] = shanghaiDateParts(dueOn);
  const [asOfYear, asOfMonth, asOfDay] = shanghaiDateParts(asOf);
  const days = Math.floor((Date.UTC(asOfYear, asOfMonth - 1, asOfDay) - Date.UTC(dueYear, dueMonth - 1, dueDay)) / 86_400_000);
  if (days <= 0) return "未到期";
  if (days <= 7) return "逾期1-7天";
  if (days <= 30) return "逾期8-30天";
  if (days <= 60) return "逾期31-60天";
  if (days <= 90) return "逾期61-90天";
  return "逾期超过90天";
}

export function periodOf(timestamp: number): { month: string; quarter: string } {
  const [year, month] = shanghaiDateParts(timestamp);
  const monthValue = `${year}-${String(month).padStart(2, "0")}`;
  return { month: monthValue, quarter: `${year}-Q${Math.ceil(month / 3)}` };
}
