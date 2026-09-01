# Finance Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建立可独立测试的贸易公司经营内账核心，提供数据校验、税额、汇率、核销、状态和关账接口。

**Architecture:** 核心采用无网络、无飞书依赖的 TypeScript 函数和领域类型。所有金额使用 decimal.js 字符串输入输出；Zod 只负责边界校验；后续飞书适配器只能通过公开接口调用核心。

**Tech Stack:** Node.js 24、TypeScript、Vitest、Zod、decimal.js。

## Global Constraints

- 单一公司主体，人民币为本位币。
- 金额输入输出均为十进制定点字符串，禁止使用 JavaScript `number` 存储金额。
- Agent 不得执行审核、删除、越权或关账。
- 已审核记录不可覆盖修改，只能追加调整。
- 税额、汇率、核销和报表基础值必须由确定性代码计算。
- 第一期不实现库存、复式记账和自动出口退税判断。

## File Map

- `package.json`：脚本和依赖。
- `tsconfig.json`：严格 TypeScript 配置。
- `src/domain/types.ts`：领域枚举和公共类型。
- `src/domain/schemas.ts`：业务输入的 Zod 契约。
- `src/domain/money.ts`：定点金额和税额计算。
- `src/domain/fx.ts`：人民币折算和汇兑损益。
- `src/domain/allocation.ts`：收付款核销规则。
- `src/domain/workflow.ts`：业务状态转换和关账限制。
- `src/domain/audit.ts`：不可变调整与审计事件。
- `src/index.ts`：唯一公开导出入口。
- `tests/domain/*.test.ts`：与每个领域单元对应的测试。

---

### Task 1: 项目骨架与领域契约

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `src/domain/types.ts`
- Create: `src/domain/schemas.ts`
- Create: `src/index.ts`
- Test: `tests/domain/schemas.test.ts`

**Interfaces:**
- Consumes: 无。
- Produces: `BusinessRecordInputSchema`、`BusinessRecordInput`、`RecordStatus`、`CurrencyCode`、`MoneyString`。

- [ ] **Step 1: 创建项目配置**

```json
{
  "name": "trade-finance-agent",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "decimal.js": "^10.6.0",
    "zod": "^4.1.5"
  },
  "devDependencies": {
    "@types/node": "^24.3.0",
    "typescript": "^5.9.2",
    "vitest": "^3.2.4"
  }
}
```

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "declaration": true,
    "outDir": "dist"
  },
  "include": ["src", "tests"]
}
```

- [ ] **Step 2: 安装依赖**

Run: `npm install`

Expected: exit code 0，生成 `package-lock.json`，且 `npm audit` 不报告 critical 漏洞。

- [ ] **Step 3: 写失败的契约测试**

```ts
import { describe, expect, it } from "vitest";
import { BusinessRecordInputSchema } from "../../src/domain/schemas.js";

describe("BusinessRecordInputSchema", () => {
  it("accepts a complete foreign-currency sale", () => {
    const result = BusinessRecordInputSchema.safeParse({
      kind: "sale",
      occurredOn: "2026-09-01",
      counterpartyId: "CUS-0001",
      currency: "USD",
      grossAmount: "1070.00",
      taxRate: "0.07",
      dueOn: "2026-09-30",
      directCostNet: "700.00"
    });
    expect(result.success).toBe(true);
  });

  it("rejects a numeric amount", () => {
    const result = BusinessRecordInputSchema.safeParse({
      kind: "sale",
      occurredOn: "2026-09-01",
      counterpartyId: "CUS-0001",
      currency: "CNY",
      grossAmount: 1070,
      taxRate: "0.07",
      dueOn: "2026-09-30",
      directCostNet: "700.00"
    });
    expect(result.success).toBe(false);
  });
});
```

- [ ] **Step 4: 运行测试并确认失败**

Run: `npm test -- tests/domain/schemas.test.ts`

Expected: FAIL，提示 `src/domain/schemas.js` 不存在。

- [ ] **Step 5: 实现类型与契约**

```ts
// src/domain/types.ts
export type MoneyString = string;
export type CurrencyCode = "CNY" | "USD" | "EUR" | "HKD" | "JPY" | "GBP" | "OTHER";
export type RecordStatus =
  | "draft"
  | "pending_submitter_confirmation"
  | "pending_finance_review"
  | "rejected"
  | "approved"
  | "partially_settled"
  | "settled"
  | "reversed";
```

```ts
// src/domain/schemas.ts
import { z } from "zod";

const money = z.string().regex(/^-?\d+(\.\d{1,6})?$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const BusinessRecordInputSchema = z.object({
  kind: z.enum(["sale", "purchase", "expense", "tax_rebate"]),
  occurredOn: date,
  counterpartyId: z.string().min(1),
  currency: z.enum(["CNY", "USD", "EUR", "HKD", "JPY", "GBP", "OTHER"]),
  grossAmount: money,
  taxRate: money,
  dueOn: date.optional(),
  directCostNet: money.optional()
}).superRefine((value, context) => {
  if (value.kind === "sale" && value.directCostNet === undefined) {
    context.addIssue({ code: "custom", path: ["directCostNet"], message: "sale requires directCostNet" });
  }
});

export type BusinessRecordInput = z.infer<typeof BusinessRecordInputSchema>;
```

```ts
// src/index.ts
export * from "./domain/types.js";
export * from "./domain/schemas.js";
```

- [ ] **Step 6: 验证契约**

Run: `npm test -- tests/domain/schemas.test.ts && npm run typecheck`

Expected: 2 tests PASS，TypeScript exit code 0。

- [ ] **Step 7: 提交**

```bash
git add package.json package-lock.json tsconfig.json src tests
git commit -m "feat: define finance domain contracts"
```

---

### Task 2: 定点金额、增值税与毛利

**Files:**
- Create: `src/domain/money.ts`
- Modify: `src/index.ts`
- Test: `tests/domain/money.test.ts`

**Interfaces:**
- Consumes: `MoneyString` from `src/domain/types.ts`。
- Produces: `splitTax(gross, rate)`、`calculateOrderMargin(netRevenue, directCostNet)`，均返回两位小数字符串。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from "vitest";
import { calculateOrderMargin, splitTax } from "../../src/domain/money.js";

describe("money rules", () => {
  it("splits VAT from tax-inclusive amount", () => {
    expect(splitTax("1070.00", "0.07")).toEqual({ net: "1000.00", tax: "70.00" });
  });

  it("calculates order margin using net direct cost", () => {
    expect(calculateOrderMargin("1000.00", "700.00")).toBe("300.00");
  });
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `npm test -- tests/domain/money.test.ts`

Expected: FAIL，提示 `money.js` 不存在。

- [ ] **Step 3: 实现确定性计算**

```ts
import Decimal from "decimal.js";
import type { MoneyString } from "./types.js";

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

const amount = (value: MoneyString): Decimal => new Decimal(value);
const rounded = (value: Decimal): MoneyString => value.toDecimalPlaces(2).toFixed(2);

export function splitTax(gross: MoneyString, rate: MoneyString): { net: MoneyString; tax: MoneyString } {
  const grossValue = amount(gross);
  const netValue = grossValue.div(amount("1").plus(rate));
  return { net: rounded(netValue), tax: rounded(grossValue.minus(netValue)) };
}

export function calculateOrderMargin(netRevenue: MoneyString, directCostNet: MoneyString): MoneyString {
  return rounded(amount(netRevenue).minus(directCostNet));
}
```

在 `src/index.ts` 追加：

```ts
export * from "./domain/money.js";
```

- [ ] **Step 4: 验证并提交**

Run: `npm test -- tests/domain/money.test.ts && npm run typecheck`

Expected: 2 tests PASS，TypeScript exit code 0。

```bash
git add src/domain/money.ts src/index.ts tests/domain/money.test.ts
git commit -m "feat: add tax and margin calculations"
```

---

### Task 3: 外币折算与汇兑损益

**Files:**
- Create: `src/domain/fx.ts`
- Modify: `src/index.ts`
- Test: `tests/domain/fx.test.ts`

**Interfaces:**
- Consumes: `MoneyString`。
- Produces: `convertToCny(originalAmount, rate)`、`realizedFxGain(originalAmount, businessRate, settlementRate)`。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from "vitest";
import { convertToCny, realizedFxGain } from "../../src/domain/fx.js";

describe("foreign exchange rules", () => {
  it("converts original currency into CNY", () => {
    expect(convertToCny("1000.00", "7.2000")).toBe("7200.00");
  });

  it("calculates realized gain for a foreign-currency receivable", () => {
    expect(realizedFxGain("1000.00", "7.2000", "7.2500")).toBe("50.00");
  });
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `npm test -- tests/domain/fx.test.ts`

Expected: FAIL，提示 `fx.js` 不存在。

- [ ] **Step 3: 实现折算规则**

```ts
import Decimal from "decimal.js";
import type { MoneyString } from "./types.js";

const cny = (value: Decimal): MoneyString => value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

export function convertToCny(originalAmount: MoneyString, rate: MoneyString): MoneyString {
  return cny(new Decimal(originalAmount).mul(rate));
}

export function realizedFxGain(
  originalAmount: MoneyString,
  businessRate: MoneyString,
  settlementRate: MoneyString
): MoneyString {
  return cny(new Decimal(originalAmount).mul(new Decimal(settlementRate).minus(businessRate)));
}
```

在 `src/index.ts` 追加：

```ts
export * from "./domain/fx.js";
```

- [ ] **Step 4: 验证并提交**

Run: `npm test -- tests/domain/fx.test.ts && npm run typecheck`

Expected: 2 tests PASS，TypeScript exit code 0。

```bash
git add src/domain/fx.ts src/index.ts tests/domain/fx.test.ts
git commit -m "feat: add foreign exchange calculations"
```

---

### Task 4: 收付款核销与幂等保护

**Files:**
- Create: `src/domain/allocation.ts`
- Modify: `src/index.ts`
- Test: `tests/domain/allocation.test.ts`

**Interfaces:**
- Consumes: 字符串金额和现有核销列表。
- Produces: `allocatePayment(input)` 返回核销后余额；`transactionFingerprint(input)` 返回稳定 SHA-256 指纹。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from "vitest";
import { allocatePayment, transactionFingerprint } from "../../src/domain/allocation.js";

describe("allocation", () => {
  it("supports partial settlement", () => {
    expect(allocatePayment({ due: "1000.00", allocated: ["300.00", "250.00"] })).toEqual({
      allocatedTotal: "550.00",
      balance: "450.00",
      status: "partially_settled"
    });
  });

  it("rejects over-allocation", () => {
    expect(() => allocatePayment({ due: "1000.00", allocated: ["1000.01"] })).toThrow("allocation exceeds due amount");
  });

  it("creates the same fingerprint for the same source row", () => {
    const row = { source: "bank", accountId: "ACC-1", occurredAt: "2026-09-01T10:00:00+08:00", amount: "100.00", externalId: "TX-1" };
    expect(transactionFingerprint(row)).toBe(transactionFingerprint(row));
  });
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `npm test -- tests/domain/allocation.test.ts`

Expected: FAIL，提示 `allocation.js` 不存在。

- [ ] **Step 3: 实现核销与指纹**

```ts
import { createHash } from "node:crypto";
import Decimal from "decimal.js";

export function allocatePayment(input: { due: string; allocated: string[] }): {
  allocatedTotal: string;
  balance: string;
  status: "approved" | "partially_settled" | "settled";
} {
  const due = new Decimal(input.due);
  const total = input.allocated.reduce((sum, item) => sum.plus(item), new Decimal(0));
  if (total.greaterThan(due)) throw new Error("allocation exceeds due amount");
  const balance = due.minus(total);
  const status = total.isZero() ? "approved" : balance.isZero() ? "settled" : "partially_settled";
  return { allocatedTotal: total.toFixed(2), balance: balance.toFixed(2), status };
}

export function transactionFingerprint(input: {
  source: string;
  accountId: string;
  occurredAt: string;
  amount: string;
  externalId: string;
}): string {
  const canonical = [input.source, input.accountId, input.occurredAt, input.amount, input.externalId].join("|");
  return createHash("sha256").update(canonical).digest("hex");
}
```

在 `src/index.ts` 追加：

```ts
export * from "./domain/allocation.js";
```

- [ ] **Step 4: 验证并提交**

Run: `npm test -- tests/domain/allocation.test.ts && npm run typecheck`

Expected: 3 tests PASS，TypeScript exit code 0。

```bash
git add src/domain/allocation.ts src/index.ts tests/domain/allocation.test.ts
git commit -m "feat: add payment allocation and deduplication"
```

---

### Task 5: 审核状态、关账锁定与审计调整

**Files:**
- Create: `src/domain/workflow.ts`
- Create: `src/domain/audit.ts`
- Modify: `src/index.ts`
- Test: `tests/domain/workflow.test.ts`
- Test: `tests/domain/audit.test.ts`

**Interfaces:**
- Consumes: `RecordStatus` 和当前期间状态。
- Produces: `transitionRecord(status, action, actorRole)`、`assertPeriodOpen(period)`、`createAdjustment(input)`。

- [ ] **Step 1: 写失败测试**

```ts
// tests/domain/workflow.test.ts
import { describe, expect, it } from "vitest";
import { assertPeriodOpen, transitionRecord } from "../../src/domain/workflow.js";

describe("workflow", () => {
  it("allows finance to approve a reviewed record", () => {
    expect(transitionRecord("pending_finance_review", "approve", "finance")).toBe("approved");
  });

  it("prevents an agent from approving", () => {
    expect(() => transitionRecord("pending_finance_review", "approve", "agent")).toThrow("finance role required");
  });

  it("blocks direct writes to a closed period", () => {
    expect(() => assertPeriodOpen("closed")).toThrow("period is closed");
  });
});
```

```ts
// tests/domain/audit.test.ts
import { describe, expect, it } from "vitest";
import { createAdjustment } from "../../src/domain/audit.js";

describe("audit adjustment", () => {
  it("retains old value, new value, actor and reason", () => {
    expect(createAdjustment({
      recordId: "SALE-1",
      field: "grossAmount",
      oldValue: "100.00",
      newValue: "120.00",
      actorId: "FIN-1",
      reason: "correct customer-confirmed amount",
      occurredAt: "2026-09-01T12:00:00+08:00"
    })).toMatchObject({ recordId: "SALE-1", oldValue: "100.00", newValue: "120.00", actorId: "FIN-1" });
  });
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `npm test -- tests/domain/workflow.test.ts tests/domain/audit.test.ts`

Expected: FAIL，提示 `workflow.js` 和 `audit.js` 不存在。

- [ ] **Step 3: 实现状态与关账规则**

```ts
// src/domain/workflow.ts
import type { RecordStatus } from "./types.js";

export function transitionRecord(
  status: RecordStatus,
  action: "submit" | "confirm" | "approve" | "reject",
  actorRole: "sales" | "procurement" | "employee" | "finance" | "owner" | "agent"
): RecordStatus {
  if ((action === "approve" || action === "reject") && actorRole !== "finance") {
    throw new Error("finance role required");
  }
  const key = `${status}:${action}`;
  const transitions: Partial<Record<string, RecordStatus>> = {
    "draft:submit": "pending_submitter_confirmation",
    "pending_submitter_confirmation:confirm": "pending_finance_review",
    "pending_finance_review:approve": "approved",
    "pending_finance_review:reject": "rejected",
    "rejected:submit": "pending_submitter_confirmation"
  };
  const next = transitions[key];
  if (!next) throw new Error(`invalid transition: ${key}`);
  return next;
}

export function assertPeriodOpen(status: "open" | "closed"): void {
  if (status === "closed") throw new Error("period is closed");
}
```

- [ ] **Step 4: 实现不可变审计事件**

```ts
// src/domain/audit.ts
export type AdjustmentEvent = Readonly<{
  recordId: string;
  field: string;
  oldValue: string;
  newValue: string;
  actorId: string;
  reason: string;
  occurredAt: string;
}>;

export function createAdjustment(input: AdjustmentEvent): AdjustmentEvent {
  if (input.reason.trim().length < 8) throw new Error("adjustment reason is too short");
  if (input.oldValue === input.newValue) throw new Error("adjustment must change value");
  return Object.freeze({ ...input });
}
```

在 `src/index.ts` 追加：

```ts
export * from "./domain/workflow.js";
export * from "./domain/audit.js";
```

- [ ] **Step 5: 运行全套验证**

Run: `npm test && npm run typecheck`

Expected: 13 tests PASS，TypeScript exit code 0。

- [ ] **Step 6: 提交**

```bash
git add src/domain/workflow.ts src/domain/audit.ts src/index.ts tests/domain/workflow.test.ts tests/domain/audit.test.ts
git commit -m "feat: enforce finance workflow and audit rules"
```

---

## Phase Completion Check

- [ ] Run: `npm test` — Expected: all tests PASS。
- [ ] Run: `npm run typecheck` — Expected: exit code 0。
- [ ] Run: `git status --short` — Expected: no output。
- [ ] 对照需求规格第 6、7、8、9、12 和 13 节，确认金额、税额、外币、核销、幂等、状态、关账和审计均有对应测试。
