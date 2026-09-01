export function normalizeExpenseApproval(instance: {
  instance_code: string;
  status: string;
  user_id: string;
  form: string;
}): Record<string, string> {
  if (instance.status !== "APPROVED") {
    throw new Error("approval is not approved");
  }
  const fields = JSON.parse(instance.form) as Array<{
    name: string;
    value: string;
  }>;
  const field = (name: string): string => {
    const value = fields.find((item) => item.name === name)?.value;
    if (!value) throw new Error(`missing approval field: ${name}`);
    return value;
  };
  return {
    businessId: `EXP-${instance.instance_code}`,
    applicantOpenId: instance.user_id,
    grossAmount: field("金额"),
    currency: field("币种"),
    approvalInstanceId: instance.instance_code,
    status: "pending_finance_review"
  };
}
