import { describe, expect, it } from "vitest";
import { calculateOrderMargin, splitTax } from "../../src/domain/money.js";

describe("money rules", () => {
  it("splits VAT from a tax-inclusive amount", () => {
    expect(splitTax("1070.00", "0.07")).toEqual({
      net: "1000.00",
      tax: "70.00"
    });
  });

  it("calculates order margin using net direct cost", () => {
    expect(calculateOrderMargin("1000.00", "700.00")).toBe("300.00");
  });
});
