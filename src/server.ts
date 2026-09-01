import {
  parseFeishuEvent,
  type NormalizedFeishuEvent
} from "./feishu/events.js";

type MessageEvent = Extract<NormalizedFeishuEvent, { kind: "message" }>;

export function createEventHandler(dependencies: {
  verificationToken: string;
  onMessage: (event: MessageEvent) => Promise<void> | void;
}) {
  return async (body: unknown): Promise<Record<string, string>> => {
    const event = parseFeishuEvent(body, dependencies.verificationToken);
    if (event.kind === "challenge") {
      return { challenge: event.challenge };
    }
    await dependencies.onMessage(event);
    return { code: "0" };
  };
}
