export type AdjustmentEvent = Readonly<{
  recordId: string;
  field: string;
  oldValue: string;
  newValue: string;
  actorId: string;
  reason: string;
  occurredAt: string;
}>;

export function createAdjustment(input: AdjustmentEvent): AdjustmentEvent {
  if (input.reason.trim().length < 8) {
    throw new Error("adjustment reason is too short");
  }
  if (input.oldValue === input.newValue) {
    throw new Error("adjustment must change value");
  }
  return Object.freeze({ ...input });
}
