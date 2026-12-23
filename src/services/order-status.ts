// The order simulator. Status is worked out from the time since the order was placed,
// so there is no background job to crash or fall behind.

export const STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type OrderStatus = (typeof STATUSES)[number] | "CANCELLED";

const ACCEPTED_AFTER = 30; // seconds
/** The kitchen starts now, so cancelling stops here. */
export const PREPARING_AFTER = 90;
const SECONDS_PER_MINUTE = 3; // demo clock: one minute of cooking or riding takes 3 seconds

type OrderTimes = { placed_at: Date; cancelled_at: Date | null; prep_minutes: number; travel_minutes: number };

export function timelineOf(order: OrderTimes, now = new Date()) {
  const out = PREPARING_AFTER + order.prep_minutes * SECONDS_PER_MINUTE;
  const startsAfter = [0, ACCEPTED_AFTER, PREPARING_AFTER, out, out + order.travel_minutes * SECONDS_PER_MINUTE];
  const steps = STATUSES.map((status, i) => ({
    status: status as OrderStatus,
    at: new Date(order.placed_at.getTime() + startsAfter[i] * 1000),
  }));

  const end = order.cancelled_at ?? now;
  const reached = steps.filter((step) => step.at <= end);
  if (order.cancelled_at) reached.push({ status: "CANCELLED", at: order.cancelled_at });
  return {
    // The database clock can run slightly ahead of ours, so an order is always at least PLACED.
    status: reached.at(-1)?.status ?? "PLACED",
    timeline: (reached.length ? reached : steps.slice(0, 1)).map((step) => ({ ...step, at: step.at.toISOString() })),
    delivery_expected_at: order.cancelled_at ? null : steps[4].at.toISOString(),
  };
}
