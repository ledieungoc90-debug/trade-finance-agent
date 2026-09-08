export const TABLE_DEFINITIONS = {
  customers: ["businessId", "name", "ownerOpenId", "paymentTermsDays", "defaultCurrency", "status"],
  suppliers: ["businessId", "name", "ownerOpenId", "paymentTermsDays", "status"],
  sales: ["businessId", "customerId", "salesOpenId", "occurredOn", "currency", "grossAmount", "taxRate", "directCostNet", "dueOn", "status"],
  purchases: ["businessId", "supplierId", "buyerOpenId", "occurredOn", "currency", "grossAmount", "taxRate", "dueOn", "status"],
  expenses: ["businessId", "applicantOpenId", "occurredOn", "category", "currency", "grossAmount", "approvalInstanceId", "status"],
  transactions: ["businessId", "source", "accountId", "occurredAt", "currency", "amount", "counterparty", "summary", "fingerprint", "status"],
  allocations: ["businessId", "transactionId", "targetType", "targetId", "amount", "differenceType", "status"],
  fxRates: ["businessId", "rateDate", "currency", "rateToCny", "rateType", "status"],
  audit: ["businessId", "recordId", "field", "oldValue", "newValue", "actorOpenId", "reason", "occurredAt"],
  receivables: ["businessId", "sourceBusinessId", "customerId", "originalAmount", "settledAmount", "balance", "dueOn", "age", "status"],
  payables: ["businessId", "sourceBusinessId", "supplierId", "originalAmount", "settledAmount", "balance", "dueOn", "age", "status"],
  profitSummary: ["businessId", "periodType", "period", "revenue", "directCost", "expense", "profit", "margin"]
} as const;

export type FinanceTable = keyof typeof TABLE_DEFINITIONS;
