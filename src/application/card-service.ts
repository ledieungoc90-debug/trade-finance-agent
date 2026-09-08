import { randomUUID, createHash } from "node:crypto";
import { Decimal } from "decimal.js";
import { join } from "node:path";
import { CardStore } from "./card-store.js";
import { validateEntry } from "./card-entry.js";
import type { BitableRepository } from "../feishu/bitable-repository.js";
import type { FeishuClient } from "../feishu/client.js";
import { card, button, note, entryForm, directoryForm, searchForm, reviewListCard, reviewDetailCard, settlementListCard, settlementForm, reportRefreshCard, type Card } from "../feishu/entry-cards.js";
import type { ReportService } from "./report-service.js";

type SessionKind = "sale" | "purchase" | "customers" | "suppliers" | "review-sale" | "review-purchase" | "settlement-sale" | "settlement-purchase";
type Session = { owner: string; kind: SessionKind; version: number; expires: number; state: "form" | "review" | "submitted"; values?: Record<string, string>; recordId?: string; query?: string };
type Job = { owner: string; session: string; version: number; op: string; form: Record<string, unknown>; done: boolean; dead?: boolean; attempts: number; nextAt: number; createdAt: number; finishedAt?: number; result?: Card };
const JOB_RETENTION_MS = 7 * 86_400_000;
const MAX_ATTEMPTS = 8;
export class CardService {
  private sessions: CardStore<Session>;
  private jobs: CardStore<Job>;
  private busy = false;
  constructor(directory: string, private readonly founders: Set<string>, private readonly repository: BitableRepository, private readonly client: FeishuClient, private readonly reports?: ReportService) {
    this.sessions = new CardStore(join(directory, "card-sessions"));
    this.jobs = new CardStore(join(directory, "card-jobs"));
  }
  private allowed(owner: string, kind: Session["kind"]) {
    return this.founders.has(owner);
  }
  private async send(owner: string, value: Card, uuid: string) {
    await this.client.request("/im/v1/messages?receive_id_type=open_id", { method: "POST", body: JSON.stringify({ receive_id: owner, msg_type: "interactive", content: JSON.stringify(value), uuid }) });
  }
  async menu(owner: string, key: string, requestId: string = randomUUID()) {
    if (key === "finance_directory") {
      const actions = this.founders.has(owner) ? [button("待审核单据", { op: "review_list" }), button("登记收款", { op: "settlement_list", table: "sales" }), button("登记付款", { op: "settlement_list", table: "purchases" }), button("刷新报表", { op: "report_refresh" }), button("新增客户", { op: "open", kind: "customers" }), button("新增供应商", { op: "open", kind: "suppliers" })] : [];
      await this.send(owner, card("财务操作", actions.length ? actions : [note("当前账号无财务操作权限。")]), requestId.slice(0, 32));
      return;
    }
    const kinds: Record<string, Session["kind"]> = { finance_sale: "sale", finance_purchase: "purchase", customers: "customers", suppliers: "suppliers" };
    const kind = kinds[key];
    if (!kind || !this.allowed(owner, kind)) {
      await this.send(owner, card("权限提示", [note("当前账号不在创始人白名单中。")]), requestId.slice(0, 32));
      return;
    }
    const id = requestId;
    const existing = this.sessions.get(id);
    if (existing && (existing.owner !== owner || existing.kind !== kind)) throw new Error("session identity mismatch");
    const session: Session = existing ?? { owner, kind, version: 0, expires: Date.now() + 86400000, state: "form" };
    if (!existing) this.sessions.put(id, session);
    await this.send(owner, await this.form(id, session), requestId.slice(0, 32));
  }
  enqueueMenu(raw: unknown): Record<string, unknown> {
    const event = raw as { event_id?: string; uuid?: string; timestamp?: number; operator?: { operator_id?: { open_id?: string } }; event_key?: string };
    const owner = event.operator?.operator_id?.open_id;
    const key = event.event_key;
    const identity = event.event_id ?? event.uuid ?? (event.timestamp ? `${owner}:${key}:${event.timestamp}` : undefined);
    if (!owner || !key || !identity) return { accepted: false };
    const id = createHash("sha256").update(`menu:${identity}`).digest("hex");
    if (!this.jobs.get(id)) this.jobs.put(id, { owner, session: "", version: 0, op: `menu:${key}`, form: {}, done: false, attempts: 0, nextAt: 0, createdAt: Date.now() });
    return { accepted: true };
  }
  private async form(id: string, s: Session): Promise<Card> {
    if (s.kind === "customers" || s.kind === "suppliers") return directoryForm(id, s.version, s.kind);
    if (s.kind === "review-sale" || s.kind === "review-purchase") throw new Error("review session has no entry form");
    if (s.kind === "settlement-sale" || s.kind === "settlement-purchase") throw new Error("settlement session has no entry form");
    const table = s.kind === "sale" ? "customers" : "suppliers";
    const choices = (await this.repository.list(table)).filter(r => r.fields.status === "active").map(r => ({ id: String(r.fields.businessId ?? ""), name: String(r.fields.name ?? "") })).filter(r => r.id && r.name && (!s.query || `${r.name} ${r.id}`.toLowerCase().includes(s.query.toLowerCase())));
    if (!choices.length && s.query) return searchForm(id, s.version);
    if (!choices.length) return card("请先补建档案", [note("当前没有可用档案，保存档案后请重新打开登记菜单。"), ...(this.allowed(s.owner, table) ? [button("新增档案", { op: "open", kind: table })] : [])]);
    if (choices.length > 100) return searchForm(id, s.version);
    return entryForm(id, s.version, s.kind, choices, s.values);
  }
  enqueue(raw: unknown): Record<string, unknown> {
    const e = raw as { event_id?: string; eventId?: string; token?: string; context?: { open_message_id?: string; openMessageId?: string }; operator?: { open_id?: string; openId?: string }; action?: { value?: unknown; form_value?: unknown; formValue?: unknown } };
    const parseObject = (value: unknown): Record<string, unknown> | undefined => {
      if (typeof value === "string") {
        try { value = JSON.parse(value); } catch { return undefined; }
      }
      return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
    };
    const owner = e.operator?.open_id ?? e.operator?.openId;
    const v = parseObject(e.action?.value) as { session?: string; version?: number; op?: string; kind?: string; table?: string; recordId?: string } | undefined;
    if (!owner || !v) return { toast: { type: "error", content: "无效操作" } };
    if (v.op === "open" && ["customers", "suppliers"].includes(v.kind ?? "")) {
      const identity = e.event_id ?? e.eventId ?? e.token ?? e.context?.open_message_id ?? e.context?.openMessageId;
      if (!identity) return { toast: { type: "error", content: "缺少事件标识，请重新打开菜单" } };
      const id = createHash("sha256").update(`open:${owner}:${v.kind}:${identity}`).digest("hex");
      if (!this.jobs.get(id)) this.jobs.put(id, { owner, session: "", version: 0, op: `open:${v.kind}`, form: {}, done: false, attempts: 0, nextAt: 0, createdAt: Date.now() });
      return { toast: { type: "info", content: "正在打开档案表单" } };
    }
    if (v.op === "report_refresh" || v.op === "settlement_list" || v.op === "settlement_open") {
      if (!this.founders.has(owner)) return { toast: { type: "error", content: "无权执行财务操作" } };
      const identity = e.event_id ?? e.eventId ?? e.token ?? e.context?.open_message_id ?? e.context?.openMessageId;
      const validTable = v.op === "report_refresh" || ["sales", "purchases"].includes(v.table ?? "");
      const validRecord = v.op !== "settlement_open" || (typeof v.recordId === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(v.recordId));
      if (!identity || !validTable || !validRecord) return { toast: { type: "error", content: "无效财务操作" } };
      const id = createHash("sha256").update(`${v.op}:${owner}:${identity}:${v.table ?? ""}:${v.recordId ?? ""}`).digest("hex");
      if (!this.jobs.get(id)) this.jobs.put(id, { owner, session: v.op === "settlement_open" ? id : "", version: 0, op: v.op === "settlement_open" ? "settlement-open" : v.op === "settlement_list" ? "settlement-list" : "report-refresh", form: v.op === "settlement_open" ? { table: v.table!, recordId: v.recordId! } : { table: v.table }, done: false, attempts: 0, nextAt: 0, createdAt: Date.now() });
      return { toast: { type: "info", content: "已收到，请查看机器人回复" } };
    }
    if (v.op === "review_list" || v.op === "review_open") {
      if (!this.founders.has(owner)) return { toast: { type: "error", content: "无权执行审核操作" } };
      const identity = e.event_id ?? e.eventId ?? e.token ?? e.context?.open_message_id ?? e.context?.openMessageId;
      const validOpen = v.op === "review_list" || (["sales", "purchases"].includes(v.table ?? "") && typeof v.recordId === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(v.recordId));
      if (!identity || !validOpen) return { toast: { type: "error", content: "无效审核操作" } };
      const id = createHash("sha256").update(`${v.op}:${owner}:${identity}:${v.table ?? ""}:${v.recordId ?? ""}`).digest("hex");
      if (!this.jobs.get(id)) this.jobs.put(id, { owner, session: v.op === "review_open" ? id : "", version: 0, op: v.op === "review_open" ? "review-open" : "review-list", form: v.op === "review_open" ? { table: v.table!, recordId: v.recordId! } : {}, done: false, attempts: 0, nextAt: 0, createdAt: Date.now() });
      return { toast: { type: "info", content: "已收到，请查看机器人回复" } };
    }
    if (!v.session || !Number.isInteger(v.version) || !["save", "confirm", "edit", "directory", "search", "review_approve", "review_reject", "settlement_save"].includes(v.op ?? "")) return { toast: { type: "error", content: "无效操作" } };
    let s: Session | undefined;
    try { s = this.sessions.get(v.session); } catch { /* reject invalid identifiers */ }
    if (!s || s.owner !== owner || !this.allowed(owner, s.kind)) return { toast: { type: "error", content: "无权操作此卡片" } };
    if (s.expires < Date.now() || s.version !== v.version) return { toast: { type: "error", content: "卡片已更新或过期，请使用最新卡片" } };
    const id = createHash("sha256").update(`${v.session}:${v.version}:${v.op}`).digest("hex");
    if (!this.jobs.get(id)) this.jobs.put(id, { owner, session: v.session, version: v.version!, op: v.op!, form: parseObject(e.action?.form_value ?? e.action?.formValue) ?? {}, done: false, attempts: 0, nextAt: 0, createdAt: Date.now() });
    return { toast: { type: "info", content: "已收到，请查看机器人回复" } };
  }
  async drain(now = Date.now()) {
    if (this.busy) return;
    this.busy = true;
    try {
      this.sessions.prune(session => session.expires < now);
      this.jobs.prune(job => Boolean((job.done || job.dead) && (job.finishedAt ?? job.createdAt ?? now) < now - JOB_RETENTION_MS));
      for (const [id, job] of this.jobs.all()) {
        if (job.done || job.dead || job.nextAt > now) continue;
        try {
          if (job.op.startsWith("open:")) { await this.menu(job.owner, job.op.slice(5), id); }
          else if (job.op.startsWith("menu:")) { await this.menu(job.owner, job.op.slice(5), id); }
          else {
            if (!job.result) { job.result = await this.execute(job, id); this.jobs.put(id, job); }
            await this.send(job.owner, job.result, id.slice(0, 32));
          }
          job.done = true; job.finishedAt = now;
        } catch {
          job.attempts++;
          job.nextAt = now + Math.min(300000, 1000 * 2 ** Math.min(job.attempts, 8));
          if (job.attempts >= MAX_ATTEMPTS) {
            job.dead = true; job.finishedAt = now;
            console.error(JSON.stringify({ event: "card_job_dead", id, attempts: job.attempts }));
          } else console.warn(JSON.stringify({ event: "card_job_retry", id, attempts: job.attempts }));
        }
        this.jobs.put(id, job);
      }
    } finally { this.busy = false; }
  }
  private async execute(job: Job, operationId: string): Promise<Card> {
    if (job.op === "report-refresh") {
      if (!this.founders.has(job.owner)) return card("权限提示", [note("当前无权刷新报表。")]);
      if (!this.reports) return card("报表未配置", [note("请先配置应收、应付和利润汇总表。")]);
      await this.reports.refresh();
      return reportRefreshCard();
    }
    if (job.op === "settlement-list") {
      if (!this.founders.has(job.owner)) return card("权限提示", [note("当前无权查看待结算业务。")]);
      const table: "sales" | "purchases" = job.form.table === "purchases" ? "purchases" : "sales";
      const rows = (await this.repository.list(table)).filter(row => ["approved", "partially_settled"].includes(String(row.fields.status)));
      return settlementListCard(rows.map(row => ({ table, recordId: row.record_id, businessId: String(row.fields.businessId ?? "-"), currency: row.fields.currency, balance: new Decimal(String(row.fields[table === "sales" ? "grossAmount" : "grossAmount"] ?? "0")).minus(String(row.fields[table === "sales" ? "receivedAmount" : "paidAmount"] ?? "0")).toFixed(2) })).filter(row => new Decimal(String(row.balance)).gt(0)));
    }
    if (job.op === "settlement-open") {
      if (!this.founders.has(job.owner)) return card("权限提示", [note("当前无权登记结算。")]);
      const table = job.form.table === "purchases" ? "purchases" : "sales";
      const recordId = String(job.form.recordId ?? "");
      const fields = await this.repository.get(table, recordId);
      if (!['approved', 'partially_settled'].includes(String(fields.status))) return card("业务不可结算", [note(`当前状态：${String(fields.status ?? "-")}`)]);
      const settledField = table === "sales" ? "receivedAmount" : "paidAmount";
      const balance = new Decimal(String(fields.grossAmount ?? "0")).minus(String(fields[settledField] ?? "0"));
      if (!balance.gt(0)) return card("业务已结清", [note(`业务编号：${String(fields.businessId ?? "-")}`)]);
      const kind: SessionKind = table === "sales" ? "settlement-sale" : "settlement-purchase";
      const session: Session = { owner: job.owner, kind, recordId, version: 0, expires: Date.now() + 86400000, state: "form" };
      this.sessions.put(job.session, session);
      return settlementForm(job.session, session.version, table, { ...fields, balance: balance.toFixed(2) });
    }
    if (job.op === "review-list") {
      if (!this.founders.has(job.owner)) return card("权限提示", [note("当前无权查看审核单据。")]);
      const rows = (await Promise.all((["sales", "purchases"] as const).map(async table => (await this.repository.list(table)).map(row => ({ table, recordId: row.record_id, fields: row.fields })))))
        .flat()
        .filter(row => row.fields.status === "pending_finance_review")
        .sort((a, b) => Number(b.fields.occurredOn ?? 0) - Number(a.fields.occurredOn ?? 0))
        .slice(0, 20)
        .map(row => ({ table: row.table, recordId: row.recordId, businessId: String(row.fields.businessId ?? "-"), occurredOn: row.fields.occurredOn, currency: row.fields.currency, grossAmount: row.fields.grossAmount }));
      return reviewListCard(rows);
    }
    if (job.op === "review-open") {
      if (!this.founders.has(job.owner)) return card("权限提示", [note("当前无权查看审核单据。")]);
      const table = job.form.table;
      const recordId = job.form.recordId;
      if ((table !== "sales" && table !== "purchases") || typeof recordId !== "string") return card("无效审核操作", [note("请重新打开待审核列表。")]);
      const fields = await this.repository.get(table, recordId);
      if (fields.status !== "pending_finance_review") return card("单据已处理", [note(`当前状态：${String(fields.status)}`)]);
      const kind: SessionKind = table === "sales" ? "review-sale" : "review-purchase";
      const existing = this.sessions.get(job.session);
      if (existing && (existing.owner !== job.owner || existing.kind !== kind || existing.recordId !== recordId)) throw new Error("review session identity mismatch");
      const session: Session = existing ?? { owner: job.owner, kind, recordId, version: 0, expires: Date.now() + 86400000, state: "review" };
      if (!existing) this.sessions.put(job.session, session);
      return reviewDetailCard(job.session, session.version, table, fields);
    }
    const s = this.sessions.get(job.session);
    if (!s || s.owner !== job.owner || !this.allowed(job.owner, s.kind)) return card("权限提示", [note("当前无权进行此操作。")]);
    if (s.version !== job.version) return card("状态已更新", [note(`当前状态：${s.state}，请使用最新卡片。`)]);
    if (s.expires < Date.now()) return card("卡片过期", [note("请重新打开登记菜单。")]);
    if (s.kind === "review-sale" || s.kind === "review-purchase") {
      const reviewTable = s.kind === "review-sale" ? "sales" : "purchases";
      if (!s.recordId || !["review_approve", "review_reject"].includes(job.op)) return card("无效审核操作", [note("请重新打开待审核列表。")]);
      const current = await this.repository.get(reviewTable, s.recordId);
      if (current.status !== "pending_finance_review") {
        if (current.status === "approved" && job.op === "review_approve" && this.reports) await this.reports.refresh();
        else return card("单据已处理", [note(`当前状态：${String(current.status)}`)]);
        s.state = "submitted"; this.sessions.put(job.session, s);
        return card("已确认入账", [note(`业务编号：${String(current.businessId ?? "-")}`)]);
      }
      const status = job.op === "review_approve" ? "approved" : "rejected";
      await this.repository.update(reviewTable, s.recordId, { status });
      if (status === "approved" && this.reports) await this.reports.refresh();
      s.state = "submitted";
      this.sessions.put(job.session, s);
      return card(status === "approved" ? "已确认入账" : "已退回修改", [note(`业务编号：${String(current.businessId ?? "-")}`)]);
    }
    if ((s.kind === "settlement-sale" || s.kind === "settlement-purchase") && job.op === "settlement_save") {
      if (!this.reports || !s.recordId || typeof job.form.amount !== "string") return card("结算失败", [note("请重新打开结算入口。")]);
      if (s.kind === "settlement-sale") await this.reports.settleSale(job.owner, s.recordId, job.form.amount, Date.now(), operationId);
      else await this.reports.settlePurchase(job.owner, s.recordId, job.form.amount, Date.now(), operationId);
      s.state = "submitted"; this.sessions.put(job.session, s);
      return card("结算已登记", [note("汇总表将在本次操作后同步。")]);
    }
    const table = s.kind === "sale" ? "sales" : "purchases";
    const businessId = `${s.kind.toUpperCase()}-${job.session}`;
    if (job.op === "directory" && (s.kind === "customers" || s.kind === "suppliers")) {
      const name = typeof job.form.name === "string" ? job.form.name.normalize("NFKC").trim().replace(/\s+/g, " ") : "";
      if (!name || name.length > 100) return card("名称不合法", [note("请输入 1–100 字的档案名称。"), button("重新填写", { op: "open", kind: s.kind })]);
      const rows = await this.repository.list(s.kind);
      const existing = rows.find(r => String(r.fields.name).normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase() === name.toLowerCase());
      const recordId = existing?.record_id ?? await this.repository.findByBusinessId(s.kind, businessId) ?? await this.repository.create(s.kind, { businessId, name, ownerOpenId: s.owner, status: "active" });
      s.recordId = recordId; s.state = "submitted"; this.sessions.put(job.session, s);
      return card("档案已就绪", [note(`${name}，请通过登记菜单选择该档案。`)]);
    }
    if (s.kind !== "sale" && s.kind !== "purchase") return card("无效操作", [note("请使用对应表单。")]);
    if (job.op === "search" && s.state === "form") {
      s.query = typeof job.form.query === "string" ? job.form.query.trim().slice(0, 100) : "";
      s.version++; this.sessions.put(job.session, s);
      return this.form(job.session, s);
    }
    if (job.op === "save" && s.state === "form") {
      let value;
      try { value = validateEntry(s.kind, job.form); } catch { return card("表单校验未通过", [note("请检查日期、金额、税率及必填项，返回原表单重新填写。"), button("重新填写", { session: job.session, version: s.version, op: "edit" })]); }
      const counterparties = await this.repository.list(s.kind === "sale" ? "customers" : "suppliers");
      if (!counterparties.some(r => r.fields.businessId === value.counterpartyId && r.fields.status === "active")) return card("档案不可用", [note("请选择有效档案。"), button("返回修改", { session: job.session, version: s.version, op: "edit" })]);
      const fields = { businessId, [s.kind === "sale" ? "customerId" : "supplierId"]: value.counterpartyId, [s.kind === "sale" ? "salesOpenId" : "buyerOpenId"]: s.owner, occurredOn: Date.parse(`${value.occurredOn}T00:00:00+08:00`), currency: value.currency, grossAmount: Number(value.grossAmount), taxRate: Number(value.taxRate), ...(value.directCostNet !== undefined ? { directCostNet: Number(value.directCostNet) } : {}), ...(value.dueOn ? { dueOn: Date.parse(`${value.dueOn}T00:00:00+08:00`) } : {}), status: "pending_submitter_confirmation" };
      const recordId = s.recordId ?? await this.repository.findByBusinessId(table, businessId);
      if (recordId) {
        const current = await this.repository.get(table, recordId);
        if (current.status !== "pending_submitter_confirmation" || current[s.kind === "sale" ? "salesOpenId" : "buyerOpenId"] !== s.owner) return card("记录不可修改", [note("当前记录已提交或所有人不匹配。")]);
        await this.repository.update(table, recordId, fields);
        s.recordId = recordId;
      } else s.recordId = await this.repository.create(table, fields);
      s.values = Object.fromEntries(Object.entries(job.form).filter((pair): pair is [string, string] => typeof pair[1] === "string"));
      s.state = "review";
      this.sessions.put(job.session, s);
    }
    if (job.op === "confirm" && s.recordId && s.state === "review") {
      const current = await this.repository.get(table, s.recordId);
      if (current[s.kind === "sale" ? "salesOpenId" : "buyerOpenId"] !== s.owner || !["pending_submitter_confirmation", "pending_finance_review"].includes(String(current.status))) return card("记录不可提交", [note("记录状态或所有人已变化。")]);
      await this.repository.update(table, s.recordId, { status: "pending_finance_review" });
      s.state = "submitted"; this.sessions.put(job.session, s);
    }
    if (job.op === "edit" && s.state !== "submitted") {
      s.state = "form"; s.version++; this.sessions.put(job.session, s);
      return this.form(job.session, s);
    }
    if (s.state === "submitted") return card("已提交财务审核", [note(`业务编号：${businessId}。当前尚未正式入账。`)]);
    if (s.state === "review") return card("请确认业务信息", [note(`业务编号：${businessId}\n${Object.entries(s.values ?? {}).map(([k,v]) => `${({ counterpartyId: "往来单位", occurredOn: "发生日期", currency: "币种", grossAmount: "含税金额", taxPercent: "税率（%）", directCostNet: "直接成本", dueOn: "到期日" } as Record<string,string>)[k] ?? k}：${v}`).join("\n")}`), button("确认提交", { session: job.session, version: s.version, op: "confirm" }), button("返回修改", { session: job.session, version: s.version, op: "edit" })]);
    return card("请重新填写", [note("当前操作与草稿状态不一致。")]);
  }
}
