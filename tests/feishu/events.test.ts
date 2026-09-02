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

  it("parses an approval instance event", () => {
    expect(
      parseFeishuEvent(
        {
          token: "v",
          header: { event_type: "approval_instance", event_id: "evt_apr" },
          event: { instance_code: "APR-1" }
        },
        "v"
      )
    ).toEqual({
      kind: "approval",
      eventId: "evt_apr",
      instanceCode: "APR-1"
    });
  });

  it("rejects malformed message events with a controlled error", () => {
    expect(() =>
      parseFeishuEvent(
        {
          token: "v",
          header: { event_type: "im.message.receive_v1", event_id: "evt_1" },
          event: {}
        },
        "v"
      )
    ).toThrow("invalid Feishu event");
  });
});
