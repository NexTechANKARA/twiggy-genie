"use client";

import type { VegType } from "@/services/rules";
import { DietMark } from "../diet-mark";
import { rupees } from "./types";

export type MenuEntry = { name: string; veg_type: VegType; from_price: number; choices: number };

/** Every different dish that was found. Drawn from the tool's answer, so the list is always complete. */
export function MenuCard({ title, entries, onPick }: { title?: string; entries: MenuEntry[]; onPick?: (name: string) => void }) {
  return (
    <div className="max-w-xl rounded-md border border-line">
      <p className="border-b border-line px-4 py-2 font-semibold">
        {title ?? `${entries.length} ${entries.length === 1 ? "dish" : "different dishes"}`}
      </p>
      <ul className="grid sm:grid-cols-2">
        {entries.map((entry) => (
          <li key={entry.name}>
            <button
              disabled={!onPick}
              onClick={() => onPick?.(entry.name)}
              className="flex w-full items-center gap-2 px-4 py-2 text-left enabled:cursor-pointer enabled:hover:bg-leaf-tint"
            >
              <DietMark type={entry.veg_type} size={16} />
              <span className="flex-1">{entry.name}</span>
              <span className="text-sm text-muted">from {rupees(entry.from_price)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
