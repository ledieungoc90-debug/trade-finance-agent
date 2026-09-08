import { Decimal } from "decimal.js";

export type Card = Record<string, unknown>;
export const plain = (content: string) => ({ tag: "plain_text", content });
export const button = (text: string, value: Record<string, unknown>, submit = false) => ({
  tag: "button", text: plain(text), type: "primary", value,
  ...(submit ? { name: "submit", action_type: "form_submit" } : {})
});
export const card = (title: string, elements: unknown[]): Card => ({
  schema: "2.0", config: { update_multi: true }, header: { title: plain(title), template: "blue" }, body: { elements }
});
export const note = (content: string) => ({ tag: "div", text: plain(content) });
const input = (name: string, label: string, value = "", required = true) => ({
  tag: "input", name, label: plain(label), label_position: "top", default_value: value,
  placeholder: plain(label), required, max_length: 200
});
export function entryForm(id: string, version: number, kind: "sale" | "purchase", choices: Array<{ id: string; name: string }>, values: Record<string, string> = {}): Card {
  const fields: unknown[] = [
    { tag: "select_static", name: "counterpartyId", placeholder: plain(kind === "sale" ? "选择客户" : "选择供应商"), required: true,
      options: choices.map(item => ({ text: plain(`${item.name} (${item.id})`.slice(0, 100)), value: item.id })),
      ...(values.counterpartyId ? { initial_option: values.counterpartyId } : {}) },
    input("occurredOn", "发生日期 YYYY-MM-DD", values.occurredOn),
    { tag: "select_static", name: "currency", placeholder: plain("币种"), required: true, options: ["CNY", "USD", "EUR", "HKD", "JPY", "GBP"].map(value => ({ text: plain(value), value })), ...(values.currency ? { initial_option: values.currency } : {}) },
    input("grossAmount", "含税金额", values.grossAmount), input("taxPercent", "税率（%，例如 13）", values.taxPercent),
    ...(kind === "sale" ? [input("directCostNet", "不含税直接成本", values.directCostNet)] : []),
    input("dueOn", "到期日 YYYY-MM-DD（可选）", values.dueOn, false),
    button("查看并确认", { session: id, version, op: "save" }, true)
  ];
  return card(kind === "sale" ? "登记销售" : "登记采购", [{ tag: "form", name: "entry", elements: fields }]);
}
export function searchForm(id: string, version: number): Card {
  return card("查找往来档案", [{ tag: "form", name: "search", elements: [input("query", "请输入名称或编号关键词"), button("搜索", { session: id, version, op: "search" }, true)] }]);
}
export function directoryForm(id: string, version: number, table: string, name = ""): Card {
  return card(`${name ? "修改" : "新增"}${table === "customers" ? "客户" : "供应商"}`, [{ tag: "form", name: "directory", elements: [input("name", "名称", name), button("保存档案", { session: id, version, op: "directory" }, true)] }]);
}

type ReviewRow = { table: "sales" | "purchases"; recordId: string; businessId: string; occurredOn: unknown; currency: unknown; grossAmount: unknown };
const displayDate = (value: unknown) => typeof value === "number" && Number.isFinite(value)
  ? new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai" }).format(new Date(value))
  : "-";
const displayTaxRate = (value: unknown) => {
  if (value === undefined || value === null || value === "") return "-";
  try { return `${new Decimal(String(value)).mul(100).toFixed()}%`; }
  catch { return "-"; }
};
export function reviewListCard(rows: ReviewRow[]): Card {
  if (!rows.length) return card("待审核单据", [note("当前没有待审核单据。")]);
  return card("待审核单据", rows.map(row => ({
    tag: "div",
    text: plain(`${row.table === "sales" ? "销售" : "采购"}｜${row.businessId}\n${displayDate(row.occurredOn)}｜${String(row.currency ?? "-")} ${String(row.grossAmount ?? "-")}`),
    extra: button("查看详情", { op: "review_open", table: row.table, recordId: row.recordId })
  })));
}
export function reviewDetailCard(session: string, version: number, table: "sales" | "purchases", fields: Record<string, unknown>): Card {
  const lines = [
    `业务编号：${String(fields.businessId ?? "-")}`,
    `往来单位：${String(fields[table === "sales" ? "customerId" : "supplierId"] ?? "-")}`,
    `发生日期：${displayDate(fields.occurredOn)}`,
    `金额：${String(fields.currency ?? "-")} ${String(fields.grossAmount ?? "-")}`,
    `税率：${displayTaxRate(fields.taxRate)}`,
    ...(table === "sales" ? [`直接成本：${String(fields.directCostNet ?? "-")}`] : []),
    `到期日：${displayDate(fields.dueOn)}`
  ];
  return card(table === "sales" ? "销售审核" : "采购审核", [note(lines.join("\n")), button("确认入账", { session, version, op: "review_approve" }), button("退回修改", { session, version, op: "review_reject" })]);
}

type SettlementRow = { table: "sales" | "purchases"; recordId: string; businessId: string; currency: unknown; balance: unknown };
export function settlementListCard(rows: SettlementRow[]): Card {
  if (!rows.length) return card("待结算业务", [note("当前没有可结算业务。")]);
  return card("待结算业务", rows.map(row => ({
    tag: "div",
    text: plain(`${row.table === "sales" ? "收款" : "付款"}｜${row.businessId}\n${String(row.currency ?? "-")} 待结算 ${String(row.balance ?? "-")}`),
    extra: button(row.table === "sales" ? "登记收款" : "登记付款", { op: "settlement_open", table: row.table, recordId: row.recordId })
  })));
}
export function settlementForm(session: string, version: number, table: "sales" | "purchases", fields: Record<string, unknown>): Card {
  const label = table === "sales" ? "本次收款金额" : "本次付款金额";
  return card(table === "sales" ? "登记收款" : "登记付款", [
    note(`业务编号：${String(fields.businessId ?? "-")}\n币种：${String(fields.currency ?? "-")}\n可结算余额：${String(fields.balance ?? fields.grossAmount ?? "-")}`),
    { tag: "form", name: "settlement", elements: [input("amount", label), button("提交结算", { session, version, op: "settlement_save" }, true)] }
  ]);
}
export function reportRefreshCard(): Card { return card("报表刷新", [note("应收、应付及月度/季度利润汇总已刷新。")]); }
