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
