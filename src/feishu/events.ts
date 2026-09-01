export type NormalizedFeishuEvent =
  | { kind: "challenge"; challenge: string }
  | {
      kind: "message";
      eventId: string;
      senderOpenId: string;
      chatType: string;
      messageId: string;
      text: string;
    };

export function parseFeishuEvent(
  body: unknown,
  verificationToken: string
): NormalizedFeishuEvent {
  const value = body as Record<string, any>;
  const token = value.token ?? value.header?.token;
  if (token !== verificationToken) {
    throw new Error("invalid verification token");
  }
  if (value.type === "url_verification") {
    return { kind: "challenge", challenge: String(value.challenge) };
  }
  if (value.header?.event_type !== "im.message.receive_v1") {
    throw new Error("unsupported event type");
  }
  const content = JSON.parse(value.event.message.content) as { text?: string };
  return {
    kind: "message",
    eventId: String(value.header.event_id),
    senderOpenId: String(value.event.sender.sender_id.open_id),
    chatType: String(value.event.message.chat_type),
    messageId: String(value.event.message.message_id),
    text: content.text ?? ""
  };
}
