# Feishu Entry and Approval Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为财务核心增加飞书自建应用鉴权、多维表格读写、机器人业务登记、角色权限和报销审批同步能力。

**Architecture:** 飞书接口封装在 `src/feishu`，业务用例封装在 `src/application`，二者只通过明确的端口接口连接。所有外部写入先形成草稿或待财务审核记录；金额、税额、汇率和状态仍调用现有确定性领域核心。

**Tech Stack:** Node.js 24、TypeScript、Vitest、Zod、原生 Fetch API、飞书开放平台 REST API。

## Global Constraints

- 第一阶段领域核心是唯一财务规则来源，不在飞书适配器内复制计算公式。
- App Secret、验证令牌和表格标识只从环境变量读取，不提交到 Git。
- Agent 只能创建草稿和建议，不得审核、删除、越权或关账。
- 飞书写入必须携带业务唯一编号，重试不得产生重复正式记录。
- 发送给模型前隐藏完整银行账号、身份证号和手机号。
- 第二阶段不建设报表、定时提醒、历史迁移、库存或复式记账。
- 事件订阅第一期使用验证令牌且不启用 Encrypt Key；启用加密事件前必须单独增加解密实现与测试。

## File Map

- `src/config/feishu.ts`：飞书环境变量校验。
- `src/feishu/client.ts`：tenant token 缓存和 REST 请求。
- `src/feishu/table-map.ts`：九张表的逻辑名称、环境变量和字段契约。
- `src/feishu/bitable-repository.ts`：多维表格记录创建、更新和查询。
- `src/feishu/events.ts`：事件 challenge 校验与消息标准化。
- `src/feishu/approval.ts`：报销审批实例读取与标准化。
- `src/application/authorization.ts`：角色权限决策。
- `src/application/commands.ts`：销售、采购和报销命令用例。
- `src/server.ts`：HTTP 事件入口，仅负责协议转换。
- `tests/feishu/*`、`tests/application/*`：外部边界与业务用例测试。

---

### Task 1: 飞书配置与 tenant token 客户端

**Files:**
- Create: `src/config/feishu.ts`
- Create: `src/feishu/client.ts`
- Modify: `src/index.ts`
- Test: `tests/feishu/client.test.ts`

**Interfaces:**
- Produces: `parseFeishuConfig(env)`、`FeishuClient.getTenantToken()`、`FeishuClient.request(path, init)`。
- Consumes: Node 原生 `fetch`，测试通过构造函数注入。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it, vi } from "vitest";
import { parseFeishuConfig } from "../../src/config/feishu.js";
import { FeishuClient } from "../../src/feishu/client.js";

describe("FeishuClient", () => {
  it("rejects missing credentials", () => {
    expect(() => parseFeishuConfig({})).toThrow("FEISHU_APP_ID");
  });

  it("caches tenant token until expiry", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      code: 0,
      tenant_access_token: "t-1",
      expire: 7200
    }), { status: 200 }));
    const client = new FeishuClient({ appId: "cli_x", appSecret: "secret", verificationToken: "verify", baseAppToken: "base" }, fetcher);
    expect(await client.getTenantToken()).toBe("t-1");
    expect(await client.getTenantToken()).toBe("t-1");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: 运行并确认因模块缺失而失败**

Run: `npm test -- tests/feishu/client.test.ts`

Expected: FAIL，提示 `config/feishu.js` 或 `feishu/client.js` 不存在。

- [ ] **Step 3: 实现配置和客户端**

```ts
// src/config/feishu.ts
import { z } from "zod";

const schema = z.object({
  FEISHU_APP_ID: z.string().min(1),
  FEISHU_APP_SECRET: z.string().min(1),
  FEISHU_VERIFICATION_TOKEN: z.string().min(1),
  FEISHU_BASE_APP_TOKEN: z.string().min(1)
});

export type FeishuConfig = {
  appId: string;
  appSecret: string;
  verificationToken: string;
  baseAppToken: string;
};

export function parseFeishuConfig(env: Record<string, string | undefined>): FeishuConfig {
  const value = schema.parse(env);
  return {
    appId: value.FEISHU_APP_ID,
    appSecret: value.FEISHU_APP_SECRET,
    verificationToken: value.FEISHU_VERIFICATION_TOKEN,
    baseAppToken: value.FEISHU_BASE_APP_TOKEN
  };
}
```

```ts
// src/feishu/client.ts
import type { FeishuConfig } from "../config/feishu.js";

export class FeishuClient {
  private token?: { value: string; expiresAt: number };

  constructor(
    private readonly config: FeishuConfig,
    private readonly fetcher: typeof fetch = fetch
  ) {}

  async getTenantToken(): Promise<string> {
    if (this.token && Date.now() < this.token.expiresAt) return this.token.value;
    const response = await this.fetcher("https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ app_id: this.config.appId, app_secret: this.config.appSecret })
    });
    const body = await response.json() as { code: number; msg?: string; tenant_access_token?: string; expire?: number };
    if (!response.ok || body.code !== 0 || !body.tenant_access_token || !body.expire) {
      throw new Error(`Feishu token request failed: ${body.msg ?? response.status}`);
    }
    this.token = { value: body.tenant_access_token, expiresAt: Date.now() + (body.expire - 60) * 1000 };
    return this.token.value;
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await this.getTenantToken();
    const response = await this.fetcher(`https://open.feishu.cn/open-apis${path}`, {
      ...init,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...init.headers }
    });
    const body = await response.json() as { code: number; msg?: string; data?: T };
    if (!response.ok || body.code !== 0 || body.data === undefined) {
      throw new Error(`Feishu API failed: ${body.msg ?? response.status}`);
    }
    return body.data;
  }
}
```

在 `src/index.ts` 追加配置和客户端导出。

- [ ] **Step 4: 验证并提交**

Run: `npm test -- tests/feishu/client.test.ts && npm run typecheck`

Expected: 2 tests PASS，类型检查通过。

```bash
git add src/config/feishu.ts src/feishu/client.ts src/index.ts tests/feishu/client.test.ts
git commit -m "feat: add Feishu authentication client"
```

---

### Task 2: 九表数据字典与多维表格适配器

**Files:**
- Create: `src/feishu/table-map.ts`
- Create: `src/feishu/bitable-repository.ts`
- Modify: `src/index.ts`
- Test: `tests/feishu/bitable-repository.test.ts`

**Interfaces:**
- Produces: `TABLE_DEFINITIONS`、`BitableRepository.create()`、`update()`、`findByBusinessId()`。
- Consumes: `FeishuClient.request()` 和 `baseAppToken`。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it, vi } from "vitest";
import { BitableRepository } from "../../src/feishu/bitable-repository.js";
import { TABLE_DEFINITIONS } from "../../src/feishu/table-map.js";

describe("BitableRepository", () => {
  it("defines all nine finance tables", () => {
    expect(Object.keys(TABLE_DEFINITIONS)).toEqual([
      "customers", "suppliers", "sales", "purchases", "expenses",
      "transactions", "allocations", "fxRates", "audit"
    ]);
  });

  it("creates a record with the business id", async () => {
    const request = vi.fn().mockResolvedValue({ record: { record_id: "rec_1" } });
    const repository = new BitableRepository({ request } as never, "base_1", { sales: "tbl_sales" });
    await expect(repository.create("sales", { businessId: "SALE-1", status: "draft" })).resolves.toBe("rec_1");
    expect(request).toHaveBeenCalledWith("/bitable/v1/apps/base_1/tables/tbl_sales/records", expect.objectContaining({ method: "POST" }));
  });
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `npm test -- tests/feishu/bitable-repository.test.ts`

Expected: FAIL，提示适配器模块不存在。

- [ ] **Step 3: 实现数据字典和仓储**

```ts
// src/feishu/table-map.ts
export const TABLE_DEFINITIONS = {
  customers: ["businessId", "name", "ownerOpenId", "paymentTermsDays", "defaultCurrency", "status"],
  suppliers: ["businessId", "name", "ownerOpenId", "paymentTermsDays", "status"],
  sales: ["businessId", "customerId", "salesOpenId", "occurredOn", "currency", "grossAmount", "taxRate", "directCostNet", "dueOn", "status"],
  purchases: ["businessId", "supplierId", "buyerOpenId", "occurredOn", "currency", "grossAmount", "taxRate", "dueOn", "status"],
  expenses: ["businessId", "applicantOpenId", "occurredOn", "category", "currency", "grossAmount", "approvalInstanceId", "status"],
  transactions: ["businessId", "source", "accountId", "occurredAt", "currency", "amount", "counterparty", "summary", "fingerprint", "status"],
  allocations: ["businessId", "transactionId", "targetType", "targetId", "amount", "differenceType", "status"],
  fxRates: ["businessId", "rateDate", "currency", "rateToCny", "rateType", "status"],
  audit: ["businessId", "recordId", "field", "oldValue", "newValue", "actorOpenId", "reason", "occurredAt"]
} as const;

export type FinanceTable = keyof typeof TABLE_DEFINITIONS;
```

```ts
// src/feishu/bitable-repository.ts
import type { FeishuClient } from "./client.js";
import type { FinanceTable } from "./table-map.js";

type TableIds = Partial<Record<FinanceTable, string>>;

export class BitableRepository {
  constructor(private readonly client: FeishuClient, private readonly appToken: string, private readonly tableIds: TableIds) {}

  private tableId(table: FinanceTable): string {
    const id = this.tableIds[table];
    if (!id) throw new Error(`missing table id: ${table}`);
    return id;
  }

  async create(table: FinanceTable, fields: Record<string, unknown>): Promise<string> {
    const data = await this.client.request<{ record: { record_id: string } }>(
      `/bitable/v1/apps/${this.appToken}/tables/${this.tableId(table)}/records`,
      { method: "POST", body: JSON.stringify({ fields }) }
    );
    return data.record.record_id;
  }

  async update(table: FinanceTable, recordId: string, fields: Record<string, unknown>): Promise<void> {
    await this.client.request(`/bitable/v1/apps/${this.appToken}/tables/${this.tableId(table)}/records/${recordId}`, {
      method: "PUT", body: JSON.stringify({ fields })
    });
  }

  async findByBusinessId(table: FinanceTable, businessId: string): Promise<string | undefined> {
    const filter = encodeURIComponent(`CurrentValue.[businessId] = \"${businessId}\"`);
    const data = await this.client.request<{ items?: Array<{ record_id: string }> }>(
      `/bitable/v1/apps/${this.appToken}/tables/${this.tableId(table)}/records?filter=${filter}&page_size=1`
    );
    return data.items?.[0]?.record_id;
  }
}
```

在 `src/index.ts` 追加导出。

- [ ] **Step 4: 验证并提交**

Run: `npm test -- tests/feishu/bitable-repository.test.ts && npm run typecheck`

Expected: 2 tests PASS，类型检查通过。

```bash
git add src/feishu/table-map.ts src/feishu/bitable-repository.ts src/index.ts tests/feishu/bitable-repository.test.ts
git commit -m "feat: add Feishu finance table repository"
```

---

### Task 3: 机器人事件标准化与角色权限

**Files:**
- Create: `src/feishu/events.ts`
- Create: `src/application/authorization.ts`
- Modify: `src/index.ts`
- Test: `tests/feishu/events.test.ts`
- Test: `tests/application/authorization.test.ts`

**Interfaces:**
- Produces: `parseFeishuEvent(body, verificationToken)`、`authorize(role, action, ownership)`。
- Consumes: 飞书 URL challenge 或 `im.message.receive_v1` 事件。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from "vitest";
import { parseFeishuEvent } from "../../src/feishu/events.js";
import { authorize } from "../../src/application/authorization.js";

describe("Feishu events", () => {
  it("returns URL verification challenge", () => {
    expect(parseFeishuEvent({ token: "v", challenge: "abc", type: "url_verification" }, "v")).toEqual({ kind: "challenge", challenge: "abc" });
  });
});

describe("authorization", () => {
  it("allows sales to edit an owned unapproved record", () => {
    expect(authorize("sales", "edit", { isOwner: true, isApproved: false })).toBe(true);
  });

  it("prevents the agent from approving", () => {
    expect(authorize("agent", "approve", { isOwner: false, isApproved: false })).toBe(false);
  });
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `npm test -- tests/feishu/events.test.ts tests/application/authorization.test.ts`

Expected: FAIL，提示事件或权限模块不存在。

- [ ] **Step 3: 实现事件和权限**

```ts
// src/feishu/events.ts
export type NormalizedFeishuEvent =
  | { kind: "challenge"; challenge: string }
  | { kind: "message"; eventId: string; senderOpenId: string; chatType: string; messageId: string; text: string };

export function parseFeishuEvent(body: unknown, verificationToken: string): NormalizedFeishuEvent {
  const value = body as Record<string, any>;
  const token = value.token ?? value.header?.token;
  if (token !== verificationToken) throw new Error("invalid verification token");
  if (value.type === "url_verification") return { kind: "challenge", challenge: String(value.challenge) };
  if (value.header?.event_type !== "im.message.receive_v1") throw new Error("unsupported event type");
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
```

```ts
// src/application/authorization.ts
export type FinanceRole = "sales" | "procurement" | "employee" | "finance" | "owner" | "agent";
export type FinanceAction = "create" | "view" | "edit" | "approve" | "allocate" | "close";

export function authorize(role: FinanceRole, action: FinanceAction, context: { isOwner: boolean; isApproved: boolean }): boolean {
  if (role === "agent") return action === "create" || action === "view";
  if (role === "finance") return true;
  if (role === "owner") return action === "view";
  if (action === "create" || action === "view") return context.isOwner;
  if (action === "edit") return context.isOwner && !context.isApproved;
  return false;
}
```

在 `src/index.ts` 追加导出。

- [ ] **Step 4: 验证并提交**

Run: `npm test -- tests/feishu/events.test.ts tests/application/authorization.test.ts && npm run typecheck`

Expected: 3 tests PASS，类型检查通过。

```bash
git add src/feishu/events.ts src/application/authorization.ts src/index.ts tests/feishu/events.test.ts tests/application/authorization.test.ts
git commit -m "feat: validate Feishu events and finance roles"
```

---

### Task 4: 销售与采购登记用例

**Files:**
- Create: `src/application/commands.ts`
- Modify: `src/index.ts`
- Test: `tests/application/commands.test.ts`

**Interfaces:**
- Produces: `createBusinessDraft(input, actor, repository)`。
- Consumes: `BusinessRecordInputSchema`、权限规则和 `BitableRepository.create()`。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it, vi } from "vitest";
import { createBusinessDraft } from "../../src/application/commands.js";

describe("createBusinessDraft", () => {
  it("creates a sales draft assigned to finance review flow", async () => {
    const repository = { create: vi.fn().mockResolvedValue("rec_1") };
    await expect(createBusinessDraft({
      kind: "sale", occurredOn: "2026-09-01", counterpartyId: "CUS-1", currency: "USD",
      grossAmount: "1070.00", taxRate: "0.07", directCostNet: "700.00", dueOn: "2026-09-30"
    }, { openId: "ou_sales", role: "sales" }, repository as never)).resolves.toEqual({ recordId: "rec_1", status: "pending_submitter_confirmation" });
    expect(repository.create).toHaveBeenCalledWith("sales", expect.objectContaining({ status: "pending_submitter_confirmation", submitterOpenId: "ou_sales" }));
  });
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `npm test -- tests/application/commands.test.ts`

Expected: FAIL，提示命令模块不存在。

- [ ] **Step 3: 实现登记用例**

```ts
import { randomUUID } from "node:crypto";
import { BusinessRecordInputSchema, type BusinessRecordInput } from "../domain/schemas.js";
import type { FinanceRole } from "./authorization.js";
import type { BitableRepository } from "../feishu/bitable-repository.js";

export async function createBusinessDraft(
  input: BusinessRecordInput,
  actor: { openId: string; role: FinanceRole },
  repository: BitableRepository
): Promise<{ recordId: string; status: "pending_submitter_confirmation" }> {
  const value = BusinessRecordInputSchema.parse(input);
  const allowed = (value.kind === "sale" && actor.role === "sales") || (value.kind === "purchase" && actor.role === "procurement");
  if (!allowed) throw new Error("role cannot submit this business kind");
  const table = value.kind === "sale" ? "sales" : "purchases";
  const status = "pending_submitter_confirmation" as const;
  const recordId = await repository.create(table, {
    ...value,
    businessId: `${value.kind.toUpperCase()}-${randomUUID()}`,
    submitterOpenId: actor.openId,
    status
  });
  return { recordId, status };
}
```

在 `src/index.ts` 追加导出。

- [ ] **Step 4: 验证并提交**

Run: `npm test -- tests/application/commands.test.ts && npm run typecheck`

Expected: 1 test PASS，类型检查通过。

```bash
git add src/application/commands.ts src/index.ts tests/application/commands.test.ts
git commit -m "feat: add sales and purchase draft commands"
```

---

### Task 5: 报销审批同步与 HTTP 事件入口

**Files:**
- Create: `src/feishu/approval.ts`
- Create: `src/server.ts`
- Modify: `package.json`
- Modify: `src/index.ts`
- Test: `tests/feishu/approval.test.ts`
- Test: `tests/server.test.ts`

**Interfaces:**
- Produces: `normalizeExpenseApproval(instance)`、`createEventHandler(dependencies)`。
- Consumes: 飞书审批实例、事件解析器和多维表格仓储。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it, vi } from "vitest";
import { normalizeExpenseApproval } from "../../src/feishu/approval.js";
import { createEventHandler } from "../../src/server.js";

describe("expense approval", () => {
  it("maps an approved reimbursement into finance-review fields", () => {
    expect(normalizeExpenseApproval({ instance_code: "APR-1", status: "APPROVED", user_id: "ou_1", form: JSON.stringify([{ name: "金额", value: "88.50" }, { name: "币种", value: "CNY" }]) })).toMatchObject({
      businessId: "EXP-APR-1", applicantOpenId: "ou_1", grossAmount: "88.50", currency: "CNY", status: "pending_finance_review"
    });
  });
});

describe("event handler", () => {
  it("answers URL verification challenges", async () => {
    const handler = createEventHandler({ verificationToken: "v", onMessage: vi.fn() });
    await expect(handler({ token: "v", challenge: "abc", type: "url_verification" })).resolves.toEqual({ challenge: "abc" });
  });
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `npm test -- tests/feishu/approval.test.ts tests/server.test.ts`

Expected: FAIL，提示审批或服务入口模块不存在。

- [ ] **Step 3: 实现审批标准化和事件处理器**

```ts
// src/feishu/approval.ts
export function normalizeExpenseApproval(instance: { instance_code: string; status: string; user_id: string; form: string }): Record<string, string> {
  if (instance.status !== "APPROVED") throw new Error("approval is not approved");
  const fields = JSON.parse(instance.form) as Array<{ name: string; value: string }>;
  const field = (name: string): string => {
    const value = fields.find((item) => item.name === name)?.value;
    if (!value) throw new Error(`missing approval field: ${name}`);
    return value;
  };
  return {
    businessId: `EXP-${instance.instance_code}`,
    applicantOpenId: instance.user_id,
    grossAmount: field("金额"),
    currency: field("币种"),
    approvalInstanceId: instance.instance_code,
    status: "pending_finance_review"
  };
}
```

```ts
// src/server.ts
import { parseFeishuEvent } from "./feishu/events.js";

export function createEventHandler(dependencies: {
  verificationToken: string;
  onMessage: (event: Extract<ReturnType<typeof parseFeishuEvent>, { kind: "message" }>) => Promise<void> | void;
}) {
  return async (body: unknown): Promise<Record<string, string>> => {
    const event = parseFeishuEvent(body, dependencies.verificationToken);
    if (event.kind === "challenge") return { challenge: event.challenge };
    await dependencies.onMessage(event);
    return { code: "0" };
  };
}
```

在 `src/index.ts` 追加导出，并在 `package.json` 增加 `test:phase2` 脚本：`vitest run tests/feishu tests/application tests/server.test.ts`。

- [ ] **Step 4: 运行完整验证并提交**

Run: `npm test && npm run typecheck`

Expected: 第一、二阶段全部测试 PASS，类型检查通过。

```bash
git add package.json src/feishu/approval.ts src/server.ts src/index.ts tests/feishu/approval.test.ts tests/server.test.ts
git commit -m "feat: sync expense approvals and handle Feishu events"
```

---

## Phase Completion Check

- [ ] `npm test`：所有第一、二阶段测试通过。
- [ ] `npm run typecheck`：严格类型检查通过。
- [ ] `git diff --check`：无空白错误。
- [ ] `.env` 未被跟踪，仓库中不存在 App Secret、验证令牌或真实财务数据。
- [ ] 使用模拟 Fetch 验证 token 缓存、API 错误、重复业务编号和权限拒绝。
- [ ] 输出《飞书应用配置清单》，列出机器人、消息事件、审批、多维表格所需权限和管理员发布步骤。
- [ ] 在获得真实凭据后进行沙箱联调；未获得前不宣称飞书端已接通。
