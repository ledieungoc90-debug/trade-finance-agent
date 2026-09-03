export type ApprovalStatusEvent = {
  approval_code?: string;
  instance_code?: string;
  status?: string;
};

export async function handleApprovedExpense(
  event: ApprovalStatusEvent,
  expectedApprovalCode: string,
  sync: (instanceCode: string) => Promise<void>
): Promise<boolean> {
  if (event.status !== "APPROVED" || event.approval_code !== expectedApprovalCode || !event.instance_code) {
    return false;
  }
  await sync(event.instance_code);
  return true;
}

export function exitOnTerminalConnectionError(
  error: Error,
  exit: (code: number) => never = process.exit
): never {
  console.error(JSON.stringify({ event: "feishu_long_connection_error", message: error.message }));
  return exit(1);
}
