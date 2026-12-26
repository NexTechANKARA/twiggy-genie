// Finds allergies the user mentions in a message, so saving them never depends on the model.
import { ALLERGEN_WORDS, normalizeAllergens } from "@/services/rules";

// "No paneer" is usually taste, not an allergy, so without the word "allergy" only these count.
const PLAIN = "peanut peanuts groundnut moongfali mungfali nut nuts dairy milk doodh lactose gluten egg eggs anda ande soy soya shellfish".split(" ");
const BEFORE = ["no", "without", "avoid", "bina"];
const AFTER = ["nahi", "nahin", "mat", "free", "bina"];
const ALL = [...Object.keys(ALLERGEN_WORDS).map((tag) => tag.replace("_", " ")), ...Object.values(ALLERGEN_WORDS).flat(), "nut", "nuts", "fish"];

/** The same words in Hindi letters, which people type and voice sometimes gives. */
const HINDI: Record<string, string> = {
  "मूंगफली": "moongfali", "मूँगफली": "moongfali", "काजू": "kaju", "बादाम": "badam", "अखरोट": "akhrot", "पिस्ता": "pista",
  "दूध": "doodh", "पनीर": "paneer", "दही": "dahi", "घी": "ghee", "मक्खन": "butter", "चीज़": "cheese",
  "गेहूं": "gehu", "गेहूँ": "gehu", "मैदा": "maida", "आटा": "atta", "अंडा": "anda", "अंडे": "ande", "अण्डा": "anda",
  "सोया": "soya", "झींगा": "jhinga", "मछली": "fish", "एलर्जी": "allergy", "एलर्जिक": "allergic",
  "नहीं": "nahi", "नही": "nahi", "मत": "mat", "बिना": "bina", "नो": "no", "के": "ke",
};

/**
 * True when someone leaves something out but we don't know what: "मुंखवली नहीं" is moongfali misheard by voice. Then the
 * words must be checked by the person who said them, because a missed allergy is dangerous.
 */
export function unclearAllergy(text: string): boolean {
  const leavesOut = /\b(no|without|avoid|bina|nahi|nahin|mat|allerg\w*)\b|नहीं|नही|बिना|एलर्जी|एलर्जिक|نہیں|بغیر|الرجی/i.test(text);
  return leavesOut && mentionedAllergies(text).length === 0;
}

/** "no peanuts" -> ["peanut"], "I'm allergic to kaju" -> ["tree_nut"], "a peanut chikki" -> [] */
export function mentionedAllergies(text: string): string[] {
  const words = (text.toLowerCase().normalize("NFC").match(/[\p{L}\p{M}]+/gu) ?? []).map((word) => HINDI[word] ?? word);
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
