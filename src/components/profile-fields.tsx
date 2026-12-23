"use client";

import { useState } from "react";
import { AREAS } from "@/lib/areas";
import type { City, Diet } from "@/services/rules";
import type { User } from "@/services/users";
import { DietMark } from "./diet-mark";
import { Field } from "./ui";

const DIET_LABELS: Record<Diet, string> = { veg: "Veg", jain: "Jain", eggetarian: "Veg + egg", nonveg: "Non-veg" };
const ALLERGENS = {
  peanut: "Peanut",
  tree_nut: "Tree nuts",
  dairy: "Dairy",
  gluten: "Gluten",
  egg: "Egg",
  soy: "Soy",
  shellfish: "Shellfish",
};

export function readProfile(form: FormData) {
  const other = String(form.get("other_allergens")).split(",").map((word) => word.trim());
  const budget = form.get("default_budget");
  return {
    name: form.get("name"),
    diet: form.get("diet"),
    allergens: [...form.getAll("allergens"), ...other.filter(Boolean)],
    city: form.get("city"),
    area: form.get("area"),
    street: form.get("street"),
    default_budget: budget ? Number(budget) : null,
  };
}

export function ProfileFields({ user, errorFor }: { user?: User; errorFor: (name: string) => string | undefined }) {
  const [city, setCity] = useState<City>(user?.city ?? "Bengaluru");
  const saved = user?.allergens ?? [];

  return (
    <>
      <fieldset aria-describedby={errorFor("diet") && "diet-error"}>
        <legend className="mb-1 font-semibold">Diet</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(Object.keys(DIET_LABELS) as Diet[]).map((diet) => (
            <label
              key={diet}
              className="flex cursor-pointer items-center gap-2 rounded-md border border-line px-2.5 py-2.5 whitespace-nowrap has-checked:border-leaf has-checked:bg-leaf-tint has-checked:font-semibold has-focus-visible:outline-3 has-focus-visible:outline-turmeric"
            >
              <input type="radio" name="diet" value={diet} defaultChecked={(user?.diet ?? "veg") === diet} className="sr-only" />
              <DietMark type={diet} />
              {DIET_LABELS[diet]}
            </label>
          ))}
        </div>
        {errorFor("diet") && (
          <p id="diet-error" className="mt-1 text-sm text-chilli">
            {errorFor("diet")}
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend className="font-semibold">Allergies</legend>
        <p className="mb-2 text-sm text-muted">Genie never adds a dish tagged with these.</p>
        <div className="mb-3 flex flex-wrap gap-2">
          {Object.entries(ALLERGENS).map(([value, label]) => (
            <label
              key={value}
              className="cursor-pointer rounded-full border border-line px-4 py-1.5 has-checked:border-chilli has-checked:bg-chilli-tint has-checked:font-semibold has-checked:text-chilli has-focus-visible:outline-3 has-focus-visible:outline-turmeric"
            >
              <input type="checkbox" name="allergens" value={value} defaultChecked={saved.includes(value)} className="sr-only" />
              {label}
            </label>
          ))}
        </div>
        <Field
          label="Any others"
          name="other_allergens"
          defaultValue={saved.filter((allergen) => !(allergen in ALLERGENS)).join(", ")}
          placeholder="fish, mustard"
          hint="Restaurants don't tag these, so we can only check dish names."
        />
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="City" name="city" value={city} onChange={(event) => setCity(event.target.value as City)}>
          {Object.keys(AREAS).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </Field>
        <Field key={city} label="Area" name="area" defaultValue={user?.area ?? undefined} error={errorFor("area")}>
          {Object.keys(AREAS[city]).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </Field>
      </div>
      <Field
        label="Flat and street"
        name="street"
        autoComplete="street-address"
        defaultValue={user?.street ?? ""}
        error={errorFor("street")}
      />
      <Field
        label="Usual budget per order, in ₹ (optional)"
        name="default_budget"
        type="number"
        inputMode="numeric"
        min={50}
        max={100000}
        defaultValue={user?.default_budget ?? ""}
        hint="Genie warns you when an order goes over this."
        error={errorFor("default_budget")}
      />
    </>
  );
}
