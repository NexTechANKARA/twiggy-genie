import type { SearchFilters } from "./search";

/** Hindi words for food that the menu writes in English. */
const ENGLISH: Record<string, string> = {
  jhinga: "prawn",
  murgh: "chicken",
  murg: "chicken",
  anda: "egg",
  ande: "egg",
  chawal: "rice",
  machli: "fish",
  machhli: "fish",
  gosht: "mutton",
};
/** Words about taste, diet or meal are never in a dish name, so they become filters. */
const FILTERS: Record<string, Partial<SearchFilters>> = {
  teekha: { min_spice: 4 },
  tikha: { min_spice: 4 },
  spicy: { min_spice: 4 },
  halka: { max_spice: 2 },
  light: { max_spice: 2 },
  mild: { max_spice: 2 },
  jain: { jain_only: true },
  vegetarian: { veg_only: true },
  lunch: { course: "main" },
  dinner: { course: "main" },
};
/** These mean dessert only when nothing else is asked for, because "Sweet Kitchen 81" is a restaurant. */
const SWEET = new Set(["sweet", "sweets", "meetha", "mitha", "mithai", "dessert", "desserts"]);
const FILLERS = new Set(["kuch", "khana", "wala", "wali", "something", "else", "dish", "dishes"]);

/** "kuch teekha" searches for spicy dishes, and "jhinga curry" for prawn curry. Filters the caller set always win. */
export function readFoodWords(filters: SearchFilters): SearchFilters {
  const query: string[] = [];
  let found: Partial<SearchFilters> = {};
  for (const word of (filters.query ?? "").toLowerCase().split(/\s+/).filter(Boolean)) {
    if (Object.hasOwn(FILTERS, word)) found = { ...found, ...FILTERS[word] };
    else if (!FILLERS.has(word)) query.push(Object.hasOwn(ENGLISH, word) ? ENGLISH[word] : word);
  }
  if (query.length && query.every((word) => SWEET.has(word))) {
    found = { ...found, course: "dessert" };
    query.length = 0;
  }
  const given = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined));
  return { ...found, ...given, query: query.join(" ") || undefined };
}
