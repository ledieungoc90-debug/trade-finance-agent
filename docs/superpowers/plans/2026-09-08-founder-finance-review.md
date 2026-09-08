# Founder Finance Review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a founder-only Feishu review queue that approves or rejects pending sales and purchases with an explicit click.

**Architecture:** Extend the existing persistent `CardService` rather than introduce a second worker. Review-list buttons create server-owned review sessions bound to one table and record ID; every decision re-reads the Base record and only transitions `pending_finance_review` records. Reuse the existing job deduplication, retry, dead-letter, and message-card delivery paths.

**Tech Stack:** TypeScript, Vitest, Feishu Node SDK, Feishu Base, Docker Compose

## Global Constraints

- At most two IDs from `FINANCE_FOUNDERS_JSON`; both have identical review permissions.
- Self-review is allowed.
- No automatic approval: `approved` requires a founder click.
- A rejected record remains stored for audit and is not deleted.
- Logs must not contain complete financial form contents.

---

### Task 1: Review cards and state transitions

**Files:**
- Modify: `src/feishu/entry-cards.ts`
- Modify: `src/application/card-service.ts`
- Test: `tests/application/card-service.test.ts`

**Interfaces:**
- Consumes: `BitableRepository.list/get/update`, `CardStore`, founder whitelist.
- Produces: `finance_directory` action card containing `review_list`; review callbacks `review_open`, `review_approve`, and `review_reject`.

- [ ] **Step 1: Write failing tests for list, approval, rejection, authorization, and duplicate clicks**

Add tests that seed sales and purchases with mixed statuses, open `finance_directory`, enqueue `review_list`, open one pending record, and assert the detail card is sent. Assert `review_approve` changes only `pending_finance_review` to `approved`, `review_reject` changes it to `rejected`, repeat clicks do not perform a second update, and a non-founder receives an error toast.

```ts
expect(directoryCard).toContain("待审核单据");
expect(reviewListCard).toContain("SALE-1");
expect(updates).toEqual([{ table: "sales", id: "rec-sale", fields: { status: "approved" } }]);
expect(service.enqueue(nonFounderApprove)).toMatchObject({ toast: { type: "error" } });
```

- [ ] **Step 2: Run the focused tests and verify RED**

Run: `npm test -- tests/application/card-service.test.ts`

Expected: failures because review actions and cards do not exist.

- [ ] **Step 3: Add focused card builders**

Add `reviewListCard(rows)` and `reviewDetailCard(session, version, record)` to `entry-cards.ts`. Buttons must carry only server lookup identifiers and actions; amounts displayed by the detail card must come from the latest repository read.

```ts
button("查看详情", { op: "review_open", table: row.table, recordId: row.recordId })
button("确认入账", { session, version, op: "review_approve" })
button("退回修改", { session, version, op: "review_reject" })
```

- [ ] **Step 4: Extend persistent sessions and jobs**

Add review session kinds `review-sale` and `review-purchase`. `finance_directory` must show three actions: `review_list`, `customers`, and `suppliers`. Queue `review_list` and `review_open` with a stable hash of Feishu event identity. On `review_open`, validate the founder, table allowlist, record identifier, and current status before persisting a session.

For decision actions, re-read the bound record and update only when its current status is `pending_finance_review`:

```ts
const next = job.op === "review_approve" ? "approved" : "rejected";
if (current.status !== "pending_finance_review") {
  return card("单据已处理", [note(`当前状态：${String(current.status)}`)]);
}
await repository.update(table, session.recordId, { status: next });
```

- [ ] **Step 5: Run focused and full verification**

Run: `npm test -- tests/application/card-service.test.ts`

Expected: all focused tests pass.

Run: `npm test && npm run typecheck && npm run build && git diff --check`

Expected: zero failures and zero type/build errors.

- [ ] **Step 6: Commit**

```bash
git add src/feishu/entry-cards.ts src/application/card-service.ts tests/application/card-service.test.ts
git commit -m "feat: add founder finance review cards"
```

### Task 2: Feishu callback contract and operator guidance

**Files:**
- Modify: `tests/feishu/card-callback-contract.test.ts`
- Modify: `docs/operations.md`

**Interfaces:**
- Consumes: Feishu v2 `card.action.trigger` envelope and CardService review actions.
- Produces: contract evidence that callback fields survive SDK dispatch; concise operating instructions.

- [ ] **Step 1: Write a failing SDK-envelope test**

Use `EventDispatcher.invoke()` with a v2 envelope containing `review_approve`. Assert the immediate response is a toast and the background drain updates the pending record exactly once.

```ts
expect(response).toEqual({ toast: { type: "info", content: "已收到，请查看机器人回复" } });
expect(record.status).toBe("approved");
```

- [ ] **Step 2: Run the contract test and verify RED**

Run: `npm test -- tests/feishu/card-callback-contract.test.ts`

Expected: failure until review callbacks are accepted through the dispatcher path.

- [ ] **Step 3: Complete the adapter behavior and documentation**

Keep `main.ts` registration on `card.action.trigger`; do not add a second callback protocol. Document: open “财务操作”, choose “待审核单据”, view a record, then confirm or reject. State explicitly that `approved` is internal-book status, not statutory accounting completion.

- [ ] **Step 4: Verify and commit**

Run: `npm test && npm run typecheck && npm run build && git diff --check`

```bash
git add tests/feishu/card-callback-contract.test.ts docs/operations.md
git commit -m "test: cover Feishu finance review callbacks"
```

### Task 3: Review, merge, configure, deploy, and verify

**Files:**
- No source files unless review finds a defect.
- External configuration: Feishu bot menu label only; preserve event key `finance_directory`.

**Interfaces:**
- Consumes: reviewed branch, existing Docker deployment, published Feishu app.
- Produces: deployed review workflow with one real approved or rejected test record.

- [ ] **Step 1: Request independent code review**

Review the branch against `docs/superpowers/specs/2026-09-08-founder-finance-review-design.md`, focusing on authorization, stale-card handling, idempotency, and status integrity. Fix all Critical and Important findings with failing regression tests.

- [ ] **Step 2: Re-run the complete verification gate**

Run: `npm test && npm run typecheck && npm run build && git diff --check`

Expected: all tests pass and commands exit zero.

- [ ] **Step 3: Push, open PR, and merge after green review**

```bash
git push -u origin codex/finance-review
gh pr create --base master --head codex/finance-review --title "feat: add founder finance review flow"
```

- [ ] **Step 4: Build and deploy the exact reviewed commit**

Build a commit-tagged Docker image, transfer it with size and SHA-256 verification, load it on the server, retag `latest`, and recreate only `finance-agent`. Preserve `.env` and the named finance data volume.

- [ ] **Step 5: Update and publish Feishu configuration**

Rename the third bot menu from “档案维护” to “财务操作” while preserving `finance_directory`. Create and publish the next patch version; do not enable external sharing.

- [ ] **Step 6: Perform real end-to-end verification**

Verify container health and long connection, open “财务操作”, list the existing pending sale, view its details, click a chosen decision, then query Base to confirm exactly one record has the expected new status. Do not claim completion without this evidence.

