# 应收应付与利润报表实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在飞书多维表格中实现已审核业务的部分结算、应收应付汇总和月度/季度利润汇总。

**Architecture:** 用无外部依赖的领域函数计算余额、账龄、期间和利润；由应用服务读取飞书业务表、校验结算、幂等写入三张汇总表；机器人提供结算登记和报表刷新入口，多维表格保留明细视图和汇总视图。

**Tech Stack:** TypeScript、Decimal.js、Vitest、飞书 Node SDK、飞书多维表格、Docker Compose。

## Global Constraints

- 只统计 `approved` 销售、采购和费用记录。
- 结算支持部分收付款，负数和累计超过原金额必须拒绝。
- 利润口径为销售含税金额 − 销售直接成本 − 费用。
- 支持月度和季度汇总；销售额为零时利润率不得除零。
- 所有汇总记录保留来源业务编号；同步重试不得重复创建。
- 继续使用现有创始人白名单和单实例部署，不改变外部共享设置。

---

### Task 1: 结算、账龄和期间领域规则

**Files:**
- Create: `src/domain/settlement.ts`
- Create: `tests/domain/settlement.test.ts`

**Interfaces:**
- Produces `calculateSettlement(original: string, settled: string): { balance: string; status: "approved" | "partially_settled" | "settled" }`。
- Produces `ageBucket(dueOn: number | undefined, asOf: number): "未到期" | "逾期1-7天" | "逾期8-30天" | "逾期31-60天" | "逾期61-90天" | "逾期超过90天"`。
- Produces `periodOf(timestamp: number): { month: string; quarter: string }`，均按 `Asia/Shanghai` 日期计算。

- [ ] **Step 1: Write failing tests**

```ts
it("calculates partial and full settlement with Decimal", () => {
  expect(calculateSettlement("100.00", "40")).toEqual({ balance: "60.00", status: "partially_settled" });
  expect(calculateSettlement("100", "100")).toEqual({ balance: "0.00", status: "settled" });
});
it("rejects negative or over-settlement", () => {
  expect(() => calculateSettlement("100", "-1")).toThrow("settlement must be non-negative");
  expect(() => calculateSettlement("100", "101")).toThrow("settlement exceeds original amount");
});
it("assigns the documented aging buckets", () => {
  const asOf = Date.parse("2026-09-08T00:00:00+08:00");
  expect(ageBucket(Date.parse("2026-09-10T00:00:00+08:00"), asOf)).toBe("未到期");
  expect(ageBucket(Date.parse("2026-09-01T00:00:00+08:00"), asOf)).toBe("逾期1-7天");
});
```

- [ ] **Step 2: Run the focused test and verify RED**

Run: `npm test -- --run tests/domain/settlement.test.ts`

Expected: FAIL because the new module and functions do not exist.

- [ ] **Step 3: Implement with Decimal and timezone-safe date math**

Reject malformed, negative, or excessive amounts; return fixed two-decimal strings. Calculate quarter as `YYYY-Q1` through `YYYY-Q4` from Shanghai calendar month.

- [ ] **Step 4: Run the focused test and verify GREEN**

Run: `npm test -- --run tests/domain/settlement.test.ts`

Expected: all settlement tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/domain/settlement.ts tests/domain/settlement.test.ts
git commit -m "feat: add settlement and aging rules"
```

### Task 2: 应收、应付和利润聚合

**Files:**
- Create: `src/domain/reports.ts`
- Create: `tests/domain/reports.test.ts`

**Interfaces:**
- `buildReceivableRows(rows, asOf)` filters `approved` sales and returns source business ID, customer ID, original amount, settled amount, balance, aging bucket, and status.
- `buildPayableRows(rows, asOf)` applies the equivalent supplier/payment fields to approved purchases.
- `buildProfitRows(sales, expenses)` returns one row per month and quarter with revenue, direct cost, expense, profit, and margin.

- [ ] **Step 1: Write failing tests**

Seed approved, pending, and rejected rows plus a zero-revenue period. Assert only approved rows appear, partial balances are correct, and monthly/quarterly profit equals `revenue - directCost - expense` without division by zero.

- [ ] **Step 2: Run tests and verify RED**

Run: `npm test -- --run tests/domain/reports.test.ts`

Expected: FAIL because the aggregation module does not exist.

- [ ] **Step 3: Implement pure aggregators**

Use the Task 1 functions and Decimal arithmetic; never use JavaScript floating-point addition for money. Preserve source IDs and make output ordering deterministic by period then business ID.

- [ ] **Step 4: Run tests and verify GREEN**

Run: `npm test -- --run tests/domain/reports.test.ts`

Expected: all report aggregation tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/domain/reports.ts tests/domain/reports.test.ts
git commit -m "feat: add receivable payable and profit aggregators"
```

### Task 3: 结算登记和报表刷新应用服务

**Files:**
- Create: `src/application/report-service.ts`
- Modify: `src/application/card-service.ts`
- Modify: `src/feishu/entry-cards.ts`
- Test: `tests/application/report-service.test.ts`
- Test: `tests/application/card-service.test.ts`

**Interfaces:**
- `ReportService.settleSale(owner, recordId, amount)` and `settlePurchase(owner, recordId, amount)` re-read the record, require founder authorization and `approved`, update cumulative settlement fields, then synchronize the corresponding summary row.
- `ReportService.refresh(asOf)` reads approved sales, purchases, and expenses and idempotently upserts the three summary tables.
- `finance_directory` adds `登记收款`, `登记付款`, and `刷新报表` actions while retaining existing review and directory actions.

- [ ] **Step 1: Write failing application tests**

Cover founder-only access, partial then full settlement, negative/over amount rejection, pending-record rejection, refresh excluding non-approved records, and repeated refresh updating one summary row rather than creating duplicates.

- [ ] **Step 2: Run focused tests and verify RED**

Run: `npm test -- --run tests/application/report-service.test.ts tests/application/card-service.test.ts`

Expected: FAIL because settlement sessions and report service do not exist.

- [ ] **Step 3: Implement server-owned settlement sessions**

Add settlement session kinds and cards containing only session, version, table, and record IDs. Re-read source records before every write; derive cumulative amounts from server data. Use the existing persistent job queue and event identity deduplication.

- [ ] **Step 4: Implement idempotent summary upserts**

Extend `BitableRepository` with `findByBusinessId`/`create`/`update` use for report tables. Summary rows use stable IDs such as `AR-${businessId}`, `AP-${businessId}`, `PROFIT-${periodType}-${period}`.

- [ ] **Step 5: Run focused tests and verify GREEN**

Run: `npm test -- --run tests/application/report-service.test.ts tests/application/card-service.test.ts`

Expected: all settlement and refresh tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/application/report-service.ts src/application/card-service.ts src/feishu/entry-cards.ts tests/application/report-service.test.ts tests/application/card-service.test.ts
git commit -m "feat: add settlement and report refresh workflow"
```

### Task 4: 飞书表结构、视图和运行配置

**Files:**
- Modify: `src/config/feishu.ts`
- Modify: `src/feishu/table-map.ts`
- Modify: `docs/operations.md`
- Modify: `deploy/compose.yml`
- Test: `tests/config/feishu.test.ts`

**Interfaces:**
- Optional `FINANCE_REPORT_TABLE_IDS_JSON` config contains `receivables`, `payables`, and `profitSummary` table IDs during migration; production deployment enables all three before refresh is exposed.
- `TABLE_DEFINITIONS` documents summary fields and settlement fields used by the service.

- [ ] **Step 1: Write config regression tests**

Assert current deployments still parse without report IDs, while a configured report mapping validates all three IDs and rejects unknown or missing required keys once report mode is enabled.

- [ ] **Step 2: Run test and verify RED**

Run: `npm test -- --run tests/config/feishu.test.ts`

Expected: FAIL because report mappings and definitions do not exist.

- [ ] **Step 3: Implement backward-compatible config and table definitions**

Keep existing nine-table startup compatible; fail closed with a clear message when a user requests refresh before report table IDs are configured.

- [ ] **Step 4: Create Base tables and views**

In the company Base, create `应收汇总`, `应付汇总`, and `利润汇总` with the fields from the approved spec. Add sales/payments settlement fields and the documented grouped views. Record the resulting IDs in the server `.env` without exposing secrets.

- [ ] **Step 5: Verify and document operations**

Document settlement entry, refresh, monthly/quarterly views, data cutoff, and the single-instance constraint. Do not enable external sharing.

- [ ] **Step 6: Run full verification and commit**

Run: `npm test -- --run && npm run typecheck && npm run build && git diff --check`

```bash
git add src/config/feishu.ts src/feishu/table-map.ts docs/operations.md deploy/compose.yml tests/config/feishu.test.ts
git commit -m "feat: configure finance report tables"
```

### Task 5: Review, deploy, and end-to-end acceptance

**Files:**
- No source files unless review finds a defect.

- [ ] **Step 1: Request independent review**

Review against `docs/superpowers/specs/2026-09-08-reporting-settlement-design.md`, especially money precision, approved-only filtering, authorization, idempotent upserts, and stale-card handling.

- [ ] **Step 2: Run the complete verification gate**

Run: `npm test -- --run && npm run typecheck && npm run build && git diff --check`.

- [ ] **Step 3: Merge and deploy the exact reviewed commit**

Push a PR, merge to `master`, build a commit-tagged Docker image, transfer with size/SHA-256 verification, recreate only `finance-agent`, and preserve `.env` and the named data volume.

- [ ] **Step 4: Publish Feishu configuration if a new app version is required**

Keep the existing three-menu structure and event IDs; publish only after the Base tables and server configuration are ready.

- [ ] **Step 5: Perform acceptance checks**

Register a partial payment, verify balance/status, register the remaining payment, refresh reports, verify one receivable row is settled, and compare a monthly and quarterly profit row against a manual calculation. Confirm container health and long connection.
