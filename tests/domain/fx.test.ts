import { describe, expect, it } from "vitest";
import { convertToCny, realizedFxGain } from "../../src/domain/fx.js";

describe("foreign exchange rules", () => {
  it("converts original currency into CNY", () => {
    expect(convertToCny("1000.00", "7.2000")).toBe("7200.00");
  });

  it("calculates realized gain for a foreign-currency receivable", () => {
    expect(realizedFxGain("1000.00", "7.2000", "7.2500")).toBe("50.00");
  });
});
