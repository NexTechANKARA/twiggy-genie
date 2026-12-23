// Finds allergies the user mentions in a message, so saving them never depends on the model.
import { ALLERGEN_WORDS, normalizeAllergens } from "@/services/rules";

// "No paneer" is usually taste, not an allergy, so without the word "allergy" only these count.
const PLAIN = "peanut peanuts groundnut moongfali mungfali nut nuts dairy milk doodh lactose gluten egg eggs anda soy soya shellfish".split(" ");
const BEFORE = ["no", "without", "avoid", "bina"];
const AFTER = ["nahi", "nahin", "mat", "free", "bina"];
const ALL = [...Object.keys(ALLERGEN_WORDS).map((tag) => tag.replace("_", " ")), ...Object.values(ALLERGEN_WORDS).flat(), "nut", "nuts", "fish"];

/** "no peanuts" -> ["peanut"], "I'm allergic to kaju" -> ["tree_nut"], "a peanut chikki" -> [] */
export function mentionedAllergies(text: string): string[] {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.some((word) => word.startsWith("allerg"))) {
    const said = ` ${words.join(" ")} `;
    return normalizeAllergens(ALL.filter((word) => said.includes(` ${word} `)));
  }
  return normalizeAllergens(
    words.filter(
      (word, i) =>
        PLAIN.includes(word) &&
        (BEFORE.includes(words[i - 1]) || AFTER.includes(words[i + 1]) || (words[i + 1] === "ke" && words[i + 2] === "bina")),
    ),
  );
}
