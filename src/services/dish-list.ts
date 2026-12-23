import type { VegType } from "./rules";

/** "Butter Chicken (Large)" -> "Butter Chicken" */
export const plainName = (name: string) => name.replace(/ \(.*\)$/, "");

/** Each different dish once, A to Z. The dataset repeats the same few dishes in many sizes and restaurants. */
export function differentDishes(rows: { name: string; veg_type: VegType; price: number }[]) {
  return [...Map.groupBy(rows, (row) => plainName(row.name))]
    .map(([name, same]) => ({
      name,
      veg_type: same[0].veg_type,
      from_price: Math.min(...same.map((row) => row.price)),
      choices: same.length,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
