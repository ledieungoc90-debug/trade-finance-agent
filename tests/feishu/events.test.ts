import { describe, expect, it } from "vitest";
import { parseFeishuEvent } from "../../src/feishu/events.js";

describe("Feishu events", () => {
  it("returns URL verification challenge", () => {
    expect(
      parseFeishuEvent(
        { token: "v", challenge: "abc", type: "url_verification" },
        "v"
      )
    ).toEqual({ kind: "challenge", challenge: "abc" });
  });
});
