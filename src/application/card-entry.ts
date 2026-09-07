import { z } from "zod";
import { Decimal } from "decimal.js";
import { BusinessRecordInputSchema } from "../domain/schemas.js";
import type { FinanceRole } from "./authorization.js";

const founders = z.array(z.string().regex(/^ou_[A-Za-z0-9_-]+$/)).max(2);
export function parseFounders(value: string | undefined): Set<string> {
  return new Set(founders.parse(JSON.parse(value ?? "[]")));
}
export function canMaintain(assigned: FinanceRole[], table: "customers" | "suppliers"): boolean {
  return assigned.includes("finance") || assigned.includes(table === "customers" ? "sales" : "procurement");
}
export function validateEntry(kind: "sale" | "purchase", form: Record<string, unknown>) {
  const text = (key: string) => typeof form[key] === "string" ? form[key].trim() : "";
  for (const key of ["occurredOn", "dueOn"]) {
    const value = text(key);
    if (!value && key === "dueOn") continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) throw new Error("请填写有效日期");
  }
  for (const key of ["grossAmount", "taxPercent", ...(kind === "sale" ? ["directCostNet"] : [])]) {
    const value = text(key);
    if (!/^\d{1,12}(\.\d{1,6})?$/.test(value)) throw new Error("金额和税率必须为非负数字");
  }
  if (new Decimal(text("grossAmount")).lte(0) || new Decimal(text("taxPercent")).gt(100)) throw new Error("金额须大于零，税率须在 0 到 100 之间");
  return BusinessRecordInputSchema.parse({
    kind, counterpartyId: text("counterpartyId"), occurredOn: text("occurredOn"), currency: text("currency"),
    grossAmount: text("grossAmount"), taxRate: new Decimal(text("taxPercent")).div(100).toFixed(),
    ...(kind === "sale" ? { directCostNet: text("directCostNet") } : {}),
    ...(text("dueOn") ? { dueOn: text("dueOn") } : {})
  });
}
