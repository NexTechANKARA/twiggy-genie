export const COURSES = ["main", "side", "snack", "dessert"] as const;
export type Course = (typeof COURSES)[number];

// The dataset has no meal type, so "dinner" could return a dessert. Every other dish is a main.
const NOT_MAIN: Record<string, Course> = {
  "Jeera Rice": "side",
  "Bhel Puri": "snack",
  "Chilli Paneer": "snack",
  Dabeli: "snack",
  "Fish Fry": "snack",
  "Medu Vada": "snack",
  "Pani Puri": "snack",
  "Sprouts Chaat": "snack",
  "Vada Pav": "snack",
  "Veg Manchurian": "snack",
  "Chocolate Brownie": "dessert",
  "Fruit Custard": "dessert",
  "Gulab Jamun": "dessert",
  "Peanut Chikki": "dessert",
  Rasmalai: "dessert",
};

/** "Gulab Jamun (Large)" -> "dessert" */
export function courseOf(dishName: string): Course {
  return NOT_MAIN[dishName.replace(/ \(.*\)$/, "")] ?? "main";
}
