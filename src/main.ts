import { parseFeishuConfig } from "./config/feishu.js";
import { FileIdempotencyStore } from "./application/idempotency.js";
import { BitableRepository } from "./feishu/bitable-repository.js";
import { FeishuApprovalApi, syncExpenseApproval } from "./feishu/approval.js";
import { FeishuClient } from "./feishu/client.js";
import { createHttpServer } from "./http-server.js";
import { createEventHandler } from "./server.js";

const config = parseFeishuConfig(process.env);
const client = new FeishuClient(config);
const repository = new BitableRepository(client, config.baseAppToken, config.tableIds);
const approvalApi = new FeishuApprovalApi(client);
const idempotency = new FileIdempotencyStore(config.idempotencyDirectory);

const handler = createEventHandler({
  verificationToken: config.verificationToken,
  onMessage(event) {
    console.info(JSON.stringify({
      event: "feishu_message_received",
      eventId: event.eventId,
      messageId: event.messageId,
      senderOpenId: event.senderOpenId,
      chatType: event.chatType
    }));
  },
  onApproval(event) {
    return syncExpenseApproval(
      event.instanceCode,
      config.expenseApprovalCode,
      approvalApi,
      repository,
      idempotency
    ).then(() => undefined);
  }
});

const port = Number(process.env.PORT ?? "3000");
const server = createHttpServer(handler);
server.listen(port, "0.0.0.0", () => {
  console.info(JSON.stringify({ event: "server_started", port }));
});
