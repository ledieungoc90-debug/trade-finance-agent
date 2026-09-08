import { parseFeishuConfig } from "./config/feishu.js";
import { FileIdempotencyStore } from "./application/idempotency.js";
import { BitableRepository } from "./feishu/bitable-repository.js";
import { FeishuApprovalApi, syncExpenseApproval } from "./feishu/approval.js";
import { FeishuClient } from "./feishu/client.js";
import { createHttpServer } from "./http-server.js";
import { createEventHandler } from "./server.js";
import * as lark from "@larksuiteoapi/node-sdk";
import { exitOnTerminalConnectionError, handleApprovedExpense } from "./feishu/long-connection.js";
import { CardService } from "./application/card-service.js";
import { parseFounders } from "./application/card-entry.js";
import { ReportService } from "./application/report-service.js";

const config = parseFeishuConfig(process.env);
const client = new FeishuClient(config);
const repository = new BitableRepository(client, config.baseAppToken, { ...config.tableIds, ...(config.reportTableIds ?? {}) });
const approvalApi = new FeishuApprovalApi(client);
const idempotency = new FileIdempotencyStore(config.idempotencyDirectory);
const founders = parseFounders(process.env.FINANCE_FOUNDERS_JSON);
const reportService = config.reportTableIds ? new ReportService(repository, founders) : undefined;
const cardService = new CardService(config.idempotencyDirectory, founders, repository, client, reportService);
setInterval(() => { void cardService.drain().catch(() => console.error(JSON.stringify({ event: "card_worker_error" }))); }, 1000).unref();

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

const eventDispatcher = new lark.EventDispatcher({
  verificationToken: config.verificationToken,
  loggerLevel: lark.LoggerLevel.warn
}).register({
  "application.bot.menu_v6": async (event) => {
    cardService.enqueueMenu(event);
  },
  "card.action.trigger": async (event: unknown) => cardService.enqueue(event),
  "im.message.receive_v1": async (event) => {
    await handler({
      token: config.verificationToken,
      header: {
        event_id: `ws:${event.message.message_id}`,
        event_type: "im.message.receive_v1"
      },
      event
    });
  },
  "approval_instance": async (event: {
    approval_code?: string;
    instance_code?: string;
    status?: string;
  }) => {
    await handleApprovedExpense(event, config.expenseApprovalCode, async (instanceCode) => {
      await syncExpenseApproval(instanceCode, config.expenseApprovalCode, approvalApi, repository, idempotency);
    });
  }
});

const wsClient = new lark.WSClient({
  appId: config.appId,
  appSecret: config.appSecret,
  domain: lark.Domain.Feishu,
  loggerLevel: lark.LoggerLevel.warn,
  autoReconnect: true,
  handshakeTimeoutMs: 15_000,
  onReady() {
    console.info(JSON.stringify({ event: "feishu_long_connection_ready" }));
  },
  onError(error) {
    exitOnTerminalConnectionError(error);
  },
  onReconnecting() {
    console.warn(JSON.stringify({ event: "feishu_long_connection_reconnecting" }));
  },
  onReconnected() {
    console.info(JSON.stringify({ event: "feishu_long_connection_reconnected" }));
  }
});

void wsClient.start({ eventDispatcher });
