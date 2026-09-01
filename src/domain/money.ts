import { Decimal } from "decimal.js";
import type { MoneyString } from "./types.js";

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

const amount = (value: MoneyString): Decimal => new Decimal(value);
const rounded = (value: Decimal): MoneyString =>
  value.toDecimalPlaces(2).toFixed(2);

export function splitTax(
  gross: MoneyString,
  rate: MoneyString
): { net: MoneyString; tax: MoneyString } {
  const grossValue = amount(gross);
  const netValue = grossValue.div(amount("1").plus(rate));
  return {
    net: rounded(netValue),
    tax: rounded(grossValue.minus(netValue))
  };
}

export function calculateOrderMargin(
  netRevenue: MoneyString,
  directCostNet: MoneyString
): MoneyString {
  return rounded(amount(netRevenue).minus(directCostNet));
}
