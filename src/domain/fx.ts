import { Decimal } from "decimal.js";
import type { MoneyString } from "./types.js";

const cny = (value: Decimal): MoneyString =>
  value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

export function convertToCny(
  originalAmount: MoneyString,
  rate: MoneyString
): MoneyString {
  return cny(new Decimal(originalAmount).mul(rate));
}

export function realizedFxGain(
  originalAmount: MoneyString,
  businessRate: MoneyString,
  settlementRate: MoneyString
): MoneyString {
  return cny(
    new Decimal(originalAmount).mul(
      new Decimal(settlementRate).minus(businessRate)
    )
  );
}
