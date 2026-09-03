import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

type EventHandler = (body: unknown) => Promise<Record<string, string>>;
const MAX_BODY_BYTES = 1024 * 1024;

function json(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload)
  });
  response.end(payload);
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new Error("request body too large");
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function createHttpServer(handler: EventHandler) {
  return createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/health") {
      json(response, 200, { status: "ok" });
      return;
    }
    if (request.method !== "POST" || request.url !== "/feishu/events") {
      json(response, 404, { error: "not found" });
      return;
    }
    try {
      const body = await readJson(request);
      json(response, 200, await handler(body));
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      const clientError = error instanceof SyntaxError ||
        message === "invalid Feishu event" ||
        message === "invalid verification token";
      json(response, message === "request body too large" ? 413 : clientError ? 400 : 500, {
        error: clientError ? "invalid request" : message === "request body too large" ? message : "internal error"
      });
    }
  });
}
