import { describe, expect, it, vi } from "vitest";
import { createEventHandler } from "../src/server.js";

describe("event handler", () => {
  it("answers URL verification challenges", async () => {
    const handler = createEventHandler({
      verificationToken: "v",
      onMessage: vi.fn()
    });
    await expect(
      handler({ token: "v", challenge: "abc", type: "url_verification" })
    ).resolves.toEqual({ challenge: "abc" });
  });
});
