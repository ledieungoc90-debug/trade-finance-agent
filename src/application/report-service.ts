import { Decimal } from "decimal.js";
import { buildPayableRows, buildProfitRows, buildReceivableRows, type PayableRow, type ReceivableRow } from "../domain/reports.js";
import { calculateSettlement } from "../domain/settlement.js";
import type { FinanceTable } from "../feishu/table-map.js";

type StoredRow = { record_id: string; fields: Record<string, unknown> };
export interface ReportRepository {
  list(table: FinanceTable): Promise<StoredRow[]>;
  get(table: FinanceTable, recordId: string): Promise<Record<string, unknown>>;
  update(table: FinanceTable, recordId: string, fields: Record<string, unknown>): Promise<void>;
  findByBusinessId(table: FinanceTable, businessId: string): Promise<string | undefined>;
  create(table: FinanceTable, fields: Record<string, unknown>): Promise<string>;
}

export class ReportService {
  constructor(private readonly repository: ReportRepository, private readonly founders: Set<string>) {}

  private requireFounder(owner: string) { if (!this.founders.has(owner)) throw new Error("founder required"); }

  async settleSale(owner: string, recordId: string, amount: string, asOf = Date.now(), operationId?: string): Promise<void> {
    await this.settle(owner, "sales", recordId, amount, "receivedAmount", "receivableBalance", "collectionStatus", "lastReceivedOn", asOf, operationId);
  }

  async settlePurchase(owner: string, recordId: string, amount: string, asOf = Date.now(), operationId?: string): Promise<void> {
    await this.settle(owner, "purchases", recordId, amount, "paidAmount", "payableBalance", "paymentStatus", "lastPaidOn", asOf, operationId);
  }

  private async settle(owner: string, table: "sales" | "purchases", recordId: string, amount: string, totalField: string, balanceField: string, statusField: string, dateField: string, asOf: number, operationId?: string) {
    this.requireFounder(owner);
    const current = await this.repository.get(table, recordId);
    if (!['approved', 'partially_settled', 'settled'].includes(String(current.status))) throw new Error("approved record required");
    const ledgerBusinessId = operationId ? `SETTLEMENT-${operationId}` : undefined;
    let ledgerRecordId: string | undefined;
    if (ledgerBusinessId) {
      const pending = (await this.repository.list("allocations"))
        .filter(row => row.fields.targetId === recordId && row.fields.status === "pending" && row.fields.businessId !== ledgerBusinessId)
        .sort((a, b) => Number(a.fields.createdAt ?? 0) - Number(b.fields.createdAt ?? 0));
      if (pending.length) throw new Error("earlier settlement pending");
      ledgerRecordId = await this.repository.findByBusinessId("allocations", ledgerBusinessId);
      if (ledgerRecordId) {
        const ledger = await this.repository.get("allocations", ledgerRecordId);
        const expectedNext = new Decimal(String(ledger.nextAmount ?? "0"));
        if (ledger.status === "applied" || new Decimal(String(current[totalField] ?? "0")).gte(expectedNext)) {
          if (ledger.status !== "applied") await this.repository.update("allocations", ledgerRecordId, { status: "applied", appliedAt: asOf });
          const existing = { ...current, businessId: String(current.businessId ?? "-"), status: String(current.status ?? "") };
          if (table === "sales") await this.upsertReceivable(buildReceivableRows([existing], asOf)[0], asOf);
          else await this.upsertPayable(buildPayableRows([existing], asOf)[0], asOf);
          return;
        }
      }
    }
    const previous = new Decimal(String(current[totalField] ?? "0"));
    const next = previous.plus(amount);
    const settlement = calculateSettlement(String(current.grossAmount ?? "0"), next.toString());
    if (ledgerBusinessId && !ledgerRecordId) {
      ledgerRecordId = await this.repository.create("allocations", { businessId: ledgerBusinessId, transactionId: operationId, targetType: table, targetId: recordId, amount, previousAmount: previous.toFixed(2), nextAmount: next.toFixed(2), status: "pending", createdAt: asOf });
    }
    const updated: Record<string, unknown> = { ...current, [totalField]: next.toFixed(2), [balanceField]: settlement.balance, [statusField]: settlement.status === "approved" ? "unsettled" : settlement.status, [dateField]: asOf, ...(operationId ? { lastSettlementId: operationId } : {}) };
    await this.repository.update(table, recordId, { [totalField]: next.toFixed(2), [balanceField]: settlement.balance, [statusField]: settlement.status === "approved" ? "unsettled" : settlement.status, [dateField]: asOf, ...(operationId ? { lastSettlementId: operationId } : {}) });
    if (ledgerRecordId) await this.repository.update("allocations", ledgerRecordId, { status: "applied", appliedAt: asOf });
    if (table === "sales") await this.upsertReceivable(buildReceivableRows([{ ...updated, businessId: String(updated.businessId ?? "-"), status: String(updated.status ?? "") }], asOf)[0], asOf);
    else await this.upsertPayable(buildPayableRows([{ ...updated, businessId: String(updated.businessId ?? "-"), status: String(updated.status ?? "") }], asOf)[0], asOf);
  }

  async refresh(asOf = Date.now()): Promise<void> {
    const [sales, purchases, expenses] = await Promise.all([this.repository.list("sales"), this.repository.list("purchases"), this.repository.list("expenses")]);
    for (const row of buildReceivableRows(sales.map(item => ({ ...item.fields, businessId: String(item.fields.businessId ?? "-"), status: String(item.fields.status ?? "") })), asOf)) await this.upsertReceivable(row, asOf);
    for (const row of buildPayableRows(purchases.map(item => ({ ...item.fields, businessId: String(item.fields.businessId ?? "-"), status: String(item.fields.status ?? "") })), asOf)) await this.upsertPayable(row, asOf);
    const profit = buildProfitRows(sales.map(item => ({ ...item.fields, businessId: String(item.fields.businessId ?? "-"), status: String(item.fields.status ?? "") })), expenses.map(item => ({ ...item.fields, businessId: String(item.fields.businessId ?? "-"), status: String(item.fields.status ?? "") })));
    for (const row of profit.monthly) await this.upsert("profitSummary", { businessId: `PROFIT-month-${row.period}`, periodType: "month", period: row.period, revenue: row.revenue, directCost: row.directCost, expense: row.expense, profit: row.profit, margin: row.margin, updatedAt: asOf });
    for (const row of profit.quarterly) await this.upsert("profitSummary", { businessId: `PROFIT-quarter-${row.period}`, periodType: "quarter", period: row.period, revenue: row.revenue, directCost: row.directCost, expense: row.expense, profit: row.profit, margin: row.margin, updatedAt: asOf });
  }

  private async upsertReceivable(row: ReceivableRow | undefined, updatedAt: number) {
    if (!row) return;
    await this.upsert("receivables", { businessId: `AR-${row.businessId}`, sourceBusinessId: row.businessId, customerId: row.customerId, originalAmount: row.originalAmount, settledAmount: row.settledAmount, balance: row.balance, age: row.age, status: row.status, updatedAt, ...(row.dueOn === undefined ? {} : { dueOn: row.dueOn }) });
  }

  private async upsertPayable(row: PayableRow | undefined, updatedAt: number) {
    if (!row) return;
    await this.upsert("payables", { businessId: `AP-${row.businessId}`, sourceBusinessId: row.businessId, supplierId: row.supplierId, originalAmount: row.originalAmount, settledAmount: row.settledAmount, balance: row.balance, age: row.age, status: row.status, updatedAt, ...(row.dueOn === undefined ? {} : { dueOn: row.dueOn }) });
  }

  private async upsert(table: FinanceTable, fields: Record<string, unknown>) {
    const id = await this.repository.findByBusinessId(table, String(fields.businessId));
    if (id) await this.repository.update(table, id, fields);
    else await this.repository.create(table, fields);
  }
}
