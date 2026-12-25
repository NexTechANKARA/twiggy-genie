"use client";

import { rupees, type ToolError } from "./types";

type Input = Record<string, unknown> | undefined;

/** One line of plain words for each thing Genie does, with the details behind a click. */
export function ToolStep({ name, input, result, error, done }: { name: string; input: Input; result?: Record<string, unknown>; error?: ToolError; done: boolean }) {
  return (
    <details className="text-sm text-muted">
      <summary className="w-fit cursor-pointer hover:text-ink">
        {done ? describe(name, input, result, error) : `${DOING[name] ?? "Working"}…`}
      </summary>
      <pre className="mt-1 max-h-60 overflow-auto rounded-md bg-leaf-tint p-3 text-xs whitespace-pre-wrap text-ink">
        {`${name}(${JSON.stringify(input ?? {}, null, 1)})\n\n${JSON.stringify(error ?? result ?? "…", null, 1)}`}
      </pre>
    </details>
  );
}

const DOING: Record<string, string> = {
  search_restaurants: "Searching restaurants",
  get_menu: "Reading the menu",
  add_to_cart: "Updating the cart",
  view_cart: "Checking the cart",
  preview_order: "Checking the order",
  place_order: "Placing the order",
  track_order: "Checking your order",
  cancel_order: "Cancelling the order",
};

function describe(name: string, input: Input, result?: Record<string, unknown>, error?: ToolError): string {
  if (error) return error.code === "HIGH_VALUE_CONFIRMATION_REQUIRED" ? "Stopped for a second yes" : `Not possible: ${error.message}`;
  switch (name) {
    case "search_restaurants": {
      const { query, cuisine, course, max_price, max_eta_minutes, min_spice, max_spice, exclude_allergens, jain_only } = input ?? {};
      const about = [
        query && `“${query}”`,
        jain_only && "Jain",
        cuisine,
        course && `${course}s`,
        Number(min_spice) >= 3 && "spicy",
        Number(max_spice) <= 2 && "mild",
        max_price && `under ${rupees(Number(max_price))}`,
        max_eta_minutes && `within ${max_eta_minutes} minutes`,
        Array.isArray(exclude_allergens) && exclude_allergens.length > 0 && `without ${exclude_allergens.join(", ").replaceAll("_", " ")}`,
      ].filter(Boolean);
      const count = (result?.different_dishes as unknown[])?.length ?? 0;
      return `Searched ${about.join(", ") || "everything"}: ${count || "no"} ${count === 1 ? "dish" : count ? "different dishes" : "dishes"}`;
    }
    case "get_menu":
      return `Read the menu at ${result?.name}`;
    case "add_to_cart":
      return input?.quantity === 0 ? "Removed a dish from the cart" : "Updated the cart";
    case "view_cart":
      return "Checked the cart";
    case "preview_order":
      return "Checked the order";
    case "place_order":
      return "Placed the order";
    case "track_order":
      return "Checked your order";
    case "cancel_order":
      return "Cancelled the order";
  }
  return name;
}
