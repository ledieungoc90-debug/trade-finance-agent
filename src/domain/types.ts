export type MoneyString = string;

export type CurrencyCode =
  | "CNY"
  | "USD"
  | "EUR"
  | "HKD"
  | "JPY"
  | "GBP"
  | "OTHER";

export type RecordStatus =
  | "draft"
  | "pending_submitter_confirmation"
  | "pending_finance_review"
  | "rejected"
  | "approved"
  | "partially_settled"
  | "settled"
  | "reversed";
