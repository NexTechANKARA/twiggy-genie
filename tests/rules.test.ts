import { describe, expect, it } from "vitest";
import dishes from "../data/dishes.json";
import {
  blockFor,
  DIETS,
  etaMinutes,
  normalizeAllergens,
  normalizeCity,
  type Diet,
  type DishFacts,
} from "@/services/rules";

const dish = (over: Partial<DishFacts>): DishFacts => ({
  name: "Test Dish",
  veg_type: "veg",
  jain_friendly: true,
  allergens: [],
  ...over,
});

describe("diet", () => {
  const allowed: Record<Diet, string[]> = {
    veg: ["veg"],
    jain: ["veg"],
    eggetarian: ["veg", "egg"],
    nonveg: ["veg", "egg", "nonveg"],
  };
  it.each(DIETS)("%s only gets what it allows", (diet) => {
    for (const veg_type of ["veg", "egg", "nonveg"] as const) {
      expect(blockFor(dish({ veg_type }), diet, []) === null).toBe(allowed[diet].includes(veg_type));
    }
  });
  it("blocks veg dishes that are not Jain-friendly, for Jain users only", () => {
    expect(blockFor(dish({ jain_friendly: false }), "jain", [])?.code).toBe("DIET_BLOCKED");
    expect(blockFor(dish({ jain_friendly: false }), "veg", [])).toBeNull();
  });
});

describe("allergens", () => {
  it.each([
    ["Peanuts", ["peanut"]],
    ["moongfali", ["peanut"]],
    ["tree-nut", ["tree_nut"]],
    ["kaju", ["tree_nut"]],
    ["nuts", ["peanut", "tree_nut"]],
    ["Doodh", ["dairy"]],
    ["none", []],
  ])("%s means %j", (word, tags) => expect(normalizeAllergens([word])).toEqual(tags));

  it("blocks every tagged dish in the dataset", () => {
    for (const tag of ["peanut", "tree_nut", "dairy", "gluten", "egg", "soy", "shellfish"]) {
      const tagged = (dishes as DishFacts[]).filter((d) => d.allergens.includes(tag));
      expect(tagged.length).toBeGreaterThan(0);
      expect(tagged.every((d) => blockFor(d, "nonveg", [tag])?.code === "ALLERGEN_BLOCKED")).toBe(true);
    }
  });
  it("uses the dish name when the dataset has no tag", () => {
    expect(blockFor(dish({ name: "Fish Fry" }), "nonveg", normalizeAllergens(["fish"]))?.code).toBe("ALLERGEN_BLOCKED");
  });
});

it("understands other city names and rejects unknown ones", () => {
  expect(normalizeCity(" bangalore ")).toBe("Bengaluru");
  expect(normalizeCity("MUMBAI")).toBe("Mumbai");
  expect(normalizeCity("Paris")).toBeNull();
});

it("adds travel time to prep time", () => {
  const here = { lat: 13, lng: 77.6 };
  expect(etaMinutes(20, here, here)).toBe(20);
  // 0.1 degrees of latitude = 11.12 km, x1.3 / 25 km/h = 34.7 min
  expect(etaMinutes(20, here, { lat: 13.1, lng: 77.6 })).toBe(55);
});
