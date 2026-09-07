import { describe, expect, it } from "vitest";
import { validateEntry, canMaintain, parseFounders } from "../../src/application/card-entry.js";

const sale = { counterpartyId: "CUS-1", occurredOn: "2026-09-06", currency: "CNY", grossAmount: "113.00", taxPercent: "13", directCostNet: "70", dueOn: "" };
describe("card entry boundaries", () => {
  it("converts explicit percent to the decimal domain rate", () => {
    expect(validateEntry("sale", sale)).toMatchObject({ taxRate: "0.13", grossAmount: "113.00" });
  });
  it("rejects impossible dates and negative amounts", () => {
    expect(() => validateEntry("sale", { ...sale, occurredOn: "2026-02-30" })).toThrow();
    expect(() => validateEntry("sale", { ...sale, grossAmount: "-1" })).toThrow();
    expect(() => validateEntry("sale", { ...sale, taxPercent: "101" })).toThrow();
  });
  it("does not grant a caller any role by default", () => {
    expect([...parseFounders(undefined)]).toEqual([]);
    expect([...parseFounders('["ou_founder_1","ou_founder_2"]')]).toEqual(["ou_founder_1", "ou_founder_2"]);
    expect(() => parseFounders('["ou_1","ou_2","ou_3"]')).toThrow();
  });
  it("enforces the agreed customer and supplier matrix", () => {
    expect(canMaintain(["sales"], "customers")).toBe(true);
    expect(canMaintain(["sales"], "suppliers")).toBe(false);
    expect(canMaintain(["procurement"], "customers")).toBe(false);
    expect(canMaintain(["finance"], "suppliers")).toBe(true);
    expect(canMaintain(["owner"], "customers")).toBe(false);
  });
});
