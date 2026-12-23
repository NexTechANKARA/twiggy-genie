// Every diet, allergen, city and ETA rule lives here. Pure functions, no database.

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];
export type VegType = "veg" | "egg" | "nonveg";

export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export type City = (typeof CITIES)[number];

const DIET_ALLOWS: Record<Diet, VegType[]> = {
  veg: ["veg"],
  jain: ["veg"],
  eggetarian: ["veg", "egg"],
  nonveg: ["veg", "egg", "nonveg"],
};

const CITY_ALIASES: Record<string, City> = {
  bangalore: "Bengaluru",
  bombay: "Mumbai",
  "new delhi": "Delhi",
  madras: "Chennai",
};

export function normalizeCity(input: string): City | null {
  const key = input.trim().toLowerCase();
  return CITY_ALIASES[key] ?? CITIES.find((city) => city.toLowerCase() === key) ?? null;
}

/** The allergen tags the dataset uses, with other words people use for them. */
export const ALLERGEN_WORDS: Record<string, string[]> = {
  peanut: ["peanuts", "groundnut", "groundnuts", "moongfali", "mungfali"],
  tree_nut: ["tree nuts", "treenut", "treenuts", "cashew", "cashews", "kaju", "almond", "almonds", "badam", "pista", "walnut", "akhrot"],
  dairy: ["milk", "lactose", "doodh", "paneer", "cheese", "butter", "ghee", "curd", "dahi"],
  gluten: ["wheat", "maida", "atta", "gehu"],
  egg: ["eggs", "anda", "ande"],
  soy: ["soya", "soybean", "soybeans"],
  shellfish: ["prawn", "prawns", "shrimp", "shrimps", "crab", "crabs", "jhinga"],
};

const isTagged = (allergen: string) => Object.hasOwn(ALLERGEN_WORDS, allergen);

/** "Peanuts" -> "peanut". A word we don't know is kept, so it can still block by dish name. */
export function normalizeAllergen(input: string): string {
  const word = input.trim().toLowerCase().replace(/[_-]+/g, " ");
  for (const [tag, words] of Object.entries(ALLERGEN_WORDS)) {
    if (word === tag.replace("_", " ") || words.includes(word)) return tag;
  }
  return word;
}

export function normalizeAllergens(inputs: string[]): string[] {
  const tags = inputs.flatMap((input) =>
    // A bare "nuts" could mean either kind, so block both.
    /^nuts?$/i.test(input.trim()) ? ["peanut", "tree_nut"] : [normalizeAllergen(input)],
  );
  return [...new Set(tags)].filter((tag) => tag && tag !== "none");
}

export type DishFacts = { name: string; veg_type: VegType; jain_friendly: boolean; allergens: string[] };
export type Block = { code: "ALLERGEN_BLOCKED" | "DIET_BLOCKED"; reason: string };

/** Why this person must not get this dish, or null if it is safe for them. */
export function blockFor(dish: DishFacts, diet: Diet, allergens: string[]): Block | null {
  const name = dish.name.toLowerCase();
  const hit = allergens.find((a) =>
    isTagged(a) ? dish.allergens.includes(a) : name.includes(a.replace(/s$/, "")),
  );
  if (hit) return { code: "ALLERGEN_BLOCKED", reason: `${dish.name} contains ${hit.replace("_", " ")}` };
  if (!DIET_ALLOWS[diet].includes(dish.veg_type)) {
    return { code: "DIET_BLOCKED", reason: `${dish.name} is ${dish.veg_type}, but the diet is ${diet}` };
  }
  if (diet === "jain" && !dish.jain_friendly) {
    return { code: "DIET_BLOCKED", reason: `${dish.name} is not Jain-friendly` };
  }
  return null;
}

/** Allergens the dataset has no tag for. We can only match these against dish names. */
export const untaggedAllergens = (allergens: string[]) => allergens.filter((a) => !isTagged(a));

type Point = { lat: number; lng: number };
const ROAD_FACTOR = 1.3; // roads are longer than a straight line
const RIDER_KMPH = 25;

function distanceKm(a: Point, b: Point): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h)); // 12,742 km = Earth's diameter
}

export function travelMinutes(from: Point, to: Point): number {
  return Math.ceil(((distanceKm(from, to) * ROAD_FACTOR) / RIDER_KMPH) * 60);
}

export const etaMinutes = (prepMinutes: number, from: Point, to: Point) => prepMinutes + travelMinutes(from, to);
