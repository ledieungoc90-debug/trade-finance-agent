import { describe, expect, it, vi } from "vitest";
import { createEventHandler } from "../src/server.js";

describe("event handler", () => {
  it("answers URL verification challenges", async () => {
    const handler = createEventHandler({
      verificationToken: "v",
      onMessage: vi.fn(),
      onApproval: vi.fn()
    });
    await expect(
      handler({ token: "v", challenge: "abc", type: "url_verification" })
    ).resolves.toEqual({ challenge: "abc" });
  });

  it("dispatches approval events", async () => {
    const onApproval = vi.fn();
    const handler = createEventHandler({
      verificationToken: "v",
      onMessage: vi.fn(),
      onApproval
    });
    await handler({
      token: "v",
      header: { event_type: "approval_instance", event_id: "evt_apr" },
      event: { instance_code: "APR-1" }
    });
    expect(onApproval).toHaveBeenCalledWith({
      kind: "approval",
      eventId: "evt_apr",
      instanceCode: "APR-1"
    });
  });
});
