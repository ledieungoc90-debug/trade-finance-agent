import type { FeishuClient } from "./client.js";
import type { FinanceTable } from "./table-map.js";

type TableIds = Partial<Record<FinanceTable, string>>;

export class BitableRepository {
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
      { method: "POST", body: JSON.stringify({ fields }) }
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
      { method: "PUT", body: JSON.stringify({ fields }) }
    );
  }

  async findByBusinessId(
    table: FinanceTable,
    businessId: string
  ): Promise<string | undefined> {
    const filter = encodeURIComponent(
      `CurrentValue.[businessId] = "${businessId}"`
    );
    const data = await this.client.request<{
      items?: Array<{ record_id: string }>;
    }>(
      `/bitable/v1/apps/${this.appToken}/tables/${this.tableId(table)}/records?filter=${filter}&page_size=1`
    );
    return data.items?.[0]?.record_id;
  }
}
