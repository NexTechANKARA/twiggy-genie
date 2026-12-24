import type { ReactNode } from "react";
import { rupees, type Item } from "./types";

/** A kitchen order ticket: the cart, the preview and the placed order all look like this. */
export function Ticket({ title, status, items, total, children }: { title: string; status?: ReactNode; items: Item[]; total: number; children?: ReactNode }) {
  return (
    <div className="ticket bg-white px-5 pt-4">
      {status}
      <p className="text-lg font-semibold">{title}</p>
      <ul className="mt-2 space-y-1">
        {items.map((item) => (
          <li key={item.dish_id} className="flex gap-3">
            <span className="w-8 shrink-0 text-muted">{item.quantity} ×</span>
            <span className="flex-1">{item.name}</span>
            <span>{rupees(item.price * item.quantity)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex justify-between border-t border-dashed border-line pt-3 text-lg font-semibold">
        Total <span>{rupees(total)}</span>
      </p>
      {children}
    </div>
  );
}

export function Warnings({ children }: { children: string[] }) {
  return children.map((warning) => (
    <p key={warning} className="mt-2 rounded-md bg-turmeric/20 px-3 py-2">
      {warning}
    </p>
  ));
}
