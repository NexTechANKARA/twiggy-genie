import { expect, it } from "vitest";
import { timelineOf } from "@/services/order-status";

const placed_at = new Date("2026-12-24T12:00:00Z");
const order = { placed_at, cancelled_at: null, prep_minutes: 20, travel_minutes: 10 };
const after = (seconds: number) => new Date(placed_at.getTime() + seconds * 1000);

it.each([
  [-1, "PLACED"], // database clock slightly ahead of ours
  [0, "PLACED"],
  [29, "PLACED"],
  [30, "ACCEPTED"],
  [89, "ACCEPTED"],
  [90, "PREPARING"],
  [149, "PREPARING"],
  [150, "OUT_FOR_DELIVERY"], // 90 + 20 min x 3 s
  [179, "OUT_FOR_DELIVERY"],
  [180, "DELIVERED"], // + 10 min x 3 s
  [99_999, "DELIVERED"],
])("after %i seconds the order is %s", (seconds, status) => {
  expect(timelineOf(order, after(seconds)).status).toBe(status);
});

it("a cancelled order stays cancelled", () => {
  const cancelled = timelineOf({ ...order, cancelled_at: after(40) }, after(9999));
  expect(cancelled.status).toBe("CANCELLED");
  expect(cancelled.timeline.map((step) => step.status)).toEqual(["PLACED", "ACCEPTED", "CANCELLED"]);
  expect(cancelled.delivery_expected_at).toBeNull();
});
