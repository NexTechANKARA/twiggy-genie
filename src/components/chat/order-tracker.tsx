"use client";

import { useEffect, useState } from "react";
import { Ticket } from "./ticket";
import type { Order } from "./types";

const STEPS = {
  PLACED: "Order placed",
  ACCEPTED: "Restaurant accepted",
  PREPARING: "Cooking",
  OUT_FOR_DELIVERY: "On the way",
  DELIVERED: "Delivered",
};

/** The placed order, updated live by the server until it is delivered. */
export function OrderTracker({ order: first }: { order: Order }) {
  const [order, setOrder] = useState(first);

  useEffect(() => {
    const events = new EventSource(`/api/orders/${first.order_id}/events`);
    events.onmessage = (event) => {
      const latest: Order = JSON.parse(event.data);
      setOrder(latest);
      if (latest.status === "DELIVERED" || latest.status === "CANCELLED") events.close();
    };
    return () => events.close();
  }, [first.order_id]);

  const names = Object.keys(STEPS) as (keyof typeof STEPS)[];
  const current = names.indexOf(order.status as keyof typeof STEPS);
  return (
    <Ticket
      title={order.restaurant}
      status={order.status !== "CANCELLED" && <p className="mb-3 rounded-md bg-leaf px-3 py-1.5 font-semibold text-white">Order placed</p>}
      items={order.items} total={order.total}>
      {order.status === "CANCELLED" ? (
        <p role="status" className="mt-3 font-semibold text-chilli">
          Order cancelled
        </p>
      ) : (
        <ol className="mt-4" aria-label="Order progress">
          {names.map((name, i) => (
            <li
              key={name}
              aria-current={i === current ? "step" : undefined}
              className={`flex items-center gap-3 border-l-4 py-1 pl-3 ${
                i <= current ? "border-leaf" : "border-line text-muted"
              } ${i === current ? "font-semibold" : ""}`}
            >
              {STEPS[name]}
            </li>
          ))}
        </ol>
      )}
      <p className="mt-3 text-sm text-muted">{order.address}</p>
    </Ticket>
  );
}
