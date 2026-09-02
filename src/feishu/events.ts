import { z } from "zod";

export type NormalizedFeishuEvent =
  | { kind: "challenge"; challenge: string }
  | { kind: "message"; eventId: string; senderOpenId: string; chatType: string; messageId: string; text: string }
  | { kind: "approval"; eventId: string; instanceCode: string };

const challengeSchema = z.object({
  token: z.string().min(1),
  challenge: z.string().min(1),
  type: z.literal("url_verification")
});

const eventHeader = {
  token: z.string().min(1).optional(),
  event_id: z.string().min(1)
};

const approvalSchema = z.object({
  token: z.string().min(1).optional(),
  header: z.object({ ...eventHeader, event_type: z.literal("approval_instance") }),
  event: z.object({ instance_code: z.string().min(1) })
});

const messageSchema = z.object({
  token: z.string().min(1).optional(),
  header: z.object({ ...eventHeader, event_type: z.literal("im.message.receive_v1") }),
  event: z.object({
    sender: z.object({ sender_id: z.object({ open_id: z.string().min(1) }) }),
    message: z.object({
      chat_type: z.string().min(1),
      message_id: z.string().min(1),
      message_type: z.literal("text"),
      content: z.string().min(1)
    })
  })
});

function assertToken(token: string | undefined, expected: string): void {
  if (token !== expected) throw new Error("invalid verification token");
}

export function parseFeishuEvent(body: unknown, verificationToken: string): NormalizedFeishuEvent {
  const challenge = challengeSchema.safeParse(body);
  if (challenge.success) {
    assertToken(challenge.data.token, verificationToken);
    return { kind: "challenge", challenge: challenge.data.challenge };
  }
  const approval = approvalSchema.safeParse(body);
  if (approval.success) {
    assertToken(approval.data.token ?? approval.data.header.token, verificationToken);
    return { kind: "approval", eventId: approval.data.header.event_id, instanceCode: approval.data.event.instance_code };
  }
  const message = messageSchema.safeParse(body);
  if (!message.success) throw new Error("invalid Feishu event");
  assertToken(message.data.token ?? message.data.header.token, verificationToken);
  let content: { text?: unknown };
  try {
    content = JSON.parse(message.data.event.message.content) as { text?: unknown };
  } catch {
    throw new Error("invalid Feishu event");
  }
  if (typeof content.text !== "string") throw new Error("invalid Feishu event");
  return {
    kind: "message",
    eventId: message.data.header.event_id,
    senderOpenId: message.data.event.sender.sender_id.open_id,
    chatType: message.data.event.message.chat_type,
    messageId: message.data.event.message.message_id,
    text: content.text
  };
}
