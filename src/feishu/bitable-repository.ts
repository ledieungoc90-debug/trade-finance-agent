import type { FeishuClient } from "./client.js";
import type { FinanceTable } from "./table-map.js";

type TableIds = Partial<Record<FinanceTable, string>>;
const NUMBER_FIELDS = new Set(["grossAmount", "taxRate", "directCostNet", "receivedAmount", "receivableBalance", "paidAmount", "payableBalance", "amount", "previousAmount", "nextAmount", "originalAmount", "settledAmount", "balance", "revenue", "directCost", "expense", "profit"]);
const normalizeFields = (fields: Record<string, unknown>) => Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, NUMBER_FIELDS.has(key) && typeof value === "string" && value.trim() !== "" ? Number(value) : value]));

export class BitableRepository {
  async list(table: FinanceTable): Promise<Array<{ record_id: string; fields: Record<string, unknown> }>> {
    const records: Array<{ record_id: string; fields: Record<string, unknown> }> = [];
    let pageToken = "";
    const seen = new Set<string>();
    do {
      const data = await this.client.request<{ items?: typeof records; has_more?: boolean; page_token?: string }>(
        `/bitable/v1/apps/${this.appToken}/tables/${this.tableId(table)}/records?page_size=500${pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : ""}`
      );
      records.push(...(data.items ?? []));
      if (!data.has_more) break;
      if (!data.page_token || seen.has(data.page_token)) throw new Error("invalid pagination");
      pageToken = data.page_token;
      seen.add(pageToken);
    } while (true);
    return records;
  }

  async get(table: FinanceTable, recordId: string): Promise<Record<string, unknown>> {
    const data = await this.client.request<{ record: { fields: Record<string, unknown> } }>(
      `/bitable/v1/apps/${this.appToken}/tables/${this.tableId(table)}/records/${encodeURIComponent(recordId)}`
    );
    return data.record.fields;
  }
  constructor(
    private readonly client: FeishuClient,
    private readonly appToken: string,
    private readonly tableIds: TableIds
  ) {}

  private tableId(table: FinanceTable): string {
    const id = this.tableIds[table];
    if (!id) throw new Error(`missing table id: ${table}`);
    return id;
  }

  async create(table: FinanceTable, fields: Record<string, unknown>): Promise<string> {
    const data = await this.client.request<{ record: { record_id: string } }>(
      `/bitable/v1/apps/${this.appToken}/tables/${this.tableId(table)}/records`,
      { method: "POST", body: JSON.stringify({ fields: normalizeFields(fields) }) }
    );
    return data.record.record_id;
  }

  async update(
    table: FinanceTable,
    recordId: string,
    fields: Record<string, unknown>
  ): Promise<void> {
    await this.client.request(
      `/bitable/v1/apps/${this.appToken}/tables/${this.tableId(table)}/records/${recordId}`,
      { method: "PUT", body: JSON.stringify({ fields: normalizeFields(fields) }) }
    );
  }

  async findByBusinessId(
    table: FinanceTable,
    businessId: string
  ): Promise<string | undefined> {
    const filter = encodeURIComponent(
      `CurrentValue.[businessId] = ${JSON.stringify(businessId)}`
    );
    const data = await this.client.request<{
      items?: Array<{ record_id: string }>;
    }>(
      `/bitable/v1/apps/${this.appToken}/tables/${this.tableId(table)}/records?filter=${filter}&page_size=1`
    );
    return data.items?.[0]?.record_id;
  }
}
