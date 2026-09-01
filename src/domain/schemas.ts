import { z } from "zod";

const money = z.string().regex(/^-?\d+(\.\d{1,6})?$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const BusinessRecordInputSchema = z
  .object({
    kind: z.enum(["sale", "purchase", "expense", "tax_rebate"]),
    occurredOn: date,
    counterpartyId: z.string().min(1),
    currency: z.enum(["CNY", "USD", "EUR", "HKD", "JPY", "GBP", "OTHER"]),
    grossAmount: money,
    taxRate: money,
    dueOn: date.optional(),
    directCostNet: money.optional()
  })
  .superRefine((value, context) => {
    if (value.kind === "sale" && value.directCostNet === undefined) {
      context.addIssue({
        code: "custom",
        path: ["directCostNet"],
        message: "sale requires directCostNet"
      });
    }
  });

export type BusinessRecordInput = z.infer<typeof BusinessRecordInputSchema>;
