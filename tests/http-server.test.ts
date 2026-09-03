import { afterEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import { createHttpServer } from "../src/http-server.js";

const servers: Server[] = [];

async function start(handler = vi.fn().mockResolvedValue({ code: "0" })) {
  const server = createHttpServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing address");
  return { handler, url: `http://127.0.0.1:${address.port}` };
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) =>
    new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  ));
});

describe("HTTP server", () => {
  it("reports health", async () => {
    const { url } = await start();
    const response = await fetch(`${url}/health`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "ok" });
  });

  it("dispatches Feishu JSON events", async () => {
    const handler = vi.fn().mockResolvedValue({ challenge: "abc" });
    const { url } = await start(handler);
    const body = { token: "v", type: "url_verification", challenge: "abc" };
    const response = await fetch(`${url}/feishu/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe(String(Buffer.byteLength(JSON.stringify({ challenge: "abc" }))));
    expect(response.headers.get("transfer-encoding")).toBeNull();
    await expect(response.json()).resolves.toEqual({ challenge: "abc" });
    expect(handler).toHaveBeenCalledWith(body);
  });

  it("rejects invalid JSON without dispatching", async () => {
    const { handler, url } = await start();
    const response = await fetch(`${url}/feishu/events`, { method: "POST", body: "{" });
    expect(response.status).toBe(400);
    expect(handler).not.toHaveBeenCalled();
  });

  it("returns not found for unknown routes", async () => {
    const { url } = await start();
    expect((await fetch(`${url}/unknown`)).status).toBe(404);
  });
});
