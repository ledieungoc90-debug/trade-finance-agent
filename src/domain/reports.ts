import { Decimal } from "decimal.js";
import { ageBucket, calculateSettlement, periodOf, type SettlementStatus } from "./settlement.js";

export type ReportFields = Record<string, unknown>;
type ReportRow = { businessId: string; status: string; grossAmount?: string | number; [key: string]: unknown };
export type ReceivableRow = { businessId: string; customerId: string; originalAmount: string; settledAmount: string; balance: string; status: SettlementStatus; age: string; dueOn?: number };
export type PayableRow = { businessId: string; supplierId: string; originalAmount: string; settledAmount: string; balance: string; status: SettlementStatus; age: string; dueOn?: number };
type ProfitRow = { period: string; revenue: string; directCost: string; expense: string; profit: string; margin: string };

const toAmount = (value: unknown) => String(value ?? "0");
const toTimestamp = (value: unknown): number | undefined => typeof value === "number" && Number.isFinite(value) ? value : undefined;

export function buildReceivableRows(rows: ReportRow[], asOf: number): ReceivableRow[] {
  return rows.filter(row => row.status === "approved").map(row => {
    const dueOn = toTimestamp(row.dueOn);
    const settled = toAmount(row.receivedAmount);
    const settlement = calculateSettlement(toAmount(row.grossAmount), settled);
    return { businessId: row.businessId, customerId: String(row.customerId ?? "-"), originalAmount: new Decimal(toAmount(row.grossAmount)).toFixed(2), settledAmount: new Decimal(settled).toFixed(2), balance: settlement.balance, status: settlement.status, age: ageBucket(dueOn, asOf), ...(dueOn === undefined ? {} : { dueOn }) };
  }).sort((a, b) => a.businessId.localeCompare(b.businessId));
}

export function buildPayableRows(rows: ReportRow[], asOf: number): PayableRow[] {
  return rows.filter(row => row.status === "approved").map(row => {
    const dueOn = toTimestamp(row.dueOn);
    const settled = toAmount(row.paidAmount);
    const settlement = calculateSettlement(toAmount(row.grossAmount), settled);
    return { businessId: row.businessId, supplierId: String(row.supplierId ?? "-"), originalAmount: new Decimal(toAmount(row.grossAmount)).toFixed(2), settledAmount: new Decimal(settled).toFixed(2), balance: settlement.balance, status: settlement.status, age: ageBucket(dueOn, asOf), ...(dueOn === undefined ? {} : { dueOn }) };
  }).sort((a, b) => a.businessId.localeCompare(b.businessId));
}

function add(map: Map<string, { revenue: Decimal; directCost: Decimal; expense: Decimal }>, period: string, values: Partial<{ revenue: string | number; directCost: string | number; expense: string | number }>) {
  const current = map.get(period) ?? { revenue: new Decimal(0), directCost: new Decimal(0), expense: new Decimal(0) };
  if (values.revenue !== undefined) current.revenue = current.revenue.plus(String(values.revenue));
  if (values.directCost !== undefined) current.directCost = current.directCost.plus(String(values.directCost));
  if (values.expense !== undefined) current.expense = current.expense.plus(String(values.expense));
  map.set(period, current);
}

function render(map: Map<string, { revenue: Decimal; directCost: Decimal; expense: Decimal }>): ProfitRow[] {
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([period, value]) => {
    const profit = value.revenue.minus(value.directCost).minus(value.expense);
    const margin = value.revenue.isZero() ? "-" : `${profit.div(value.revenue).mul(100).toFixed(4)}%`;
    return { period, revenue: value.revenue.toFixed(2), directCost: value.directCost.toFixed(2), expense: value.expense.toFixed(2), profit: profit.toFixed(2), margin };
  });
}

export function buildProfitRows(sales: ReportRow[], expenses: ReportRow[]): { monthly: ProfitRow[]; quarterly: ProfitRow[] } {
  const monthly = new Map<string, { revenue: Decimal; directCost: Decimal; expense: Decimal }>();
  const quarterly = new Map<string, { revenue: Decimal; directCost: Decimal; expense: Decimal }>();
  const addPeriod = (timestamp: unknown, values: Partial<{ revenue: string | number; directCost: string | number; expense: string | number }>) => {
    if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return;
    const period = periodOf(timestamp);
    add(monthly, period.month, values);
    add(quarterly, period.quarter, values);
  };
  sales.filter(row => row.status === "approved").forEach(row => addPeriod(row.occurredOn, { revenue: toAmount(row.grossAmount), directCost: String(row.directCostNet ?? "0") }));
  expenses.filter(row => row.status === "approved").forEach(row => addPeriod(row.occurredOn, { expense: toAmount(row.grossAmount) }));
  return { monthly: render(monthly), quarterly: render(quarterly) };
}
