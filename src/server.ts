import {
  parseFeishuEvent,
  type NormalizedFeishuEvent
} from "./feishu/events.js";

type MessageEvent = Extract<NormalizedFeishuEvent, { kind: "message" }>;
type ApprovalEvent = Extract<NormalizedFeishuEvent, { kind: "approval" }>;

export function createEventHandler(dependencies: {
  verificationToken: string;
  onMessage: (event: MessageEvent) => Promise<void> | void;
  onApproval: (event: ApprovalEvent) => Promise<void> | void;
}) {
  return async (body: unknown): Promise<Record<string, string>> => {
    const event = parseFeishuEvent(body, dependencies.verificationToken);
    if (event.kind === "challenge") {
      return { challenge: event.challenge };
    }
    if (event.kind === "approval") {
      await dependencies.onApproval(event);
    } else {
      await dependencies.onMessage(event);
    }
    return { code: "0" };
  };
}
