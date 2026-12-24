// Decides, in code, whether the user has just said yes to an order they were shown.
// The model can't place an order unless this says so.
import { getToolName, isToolUIPart, type UIMessage } from "ai";

const YES = "yes yeah yep yup ok okay sure confirm confirmed haan haa han ha ji bilkul theek thik हाँ हां जी ठीक".split(" ");
// Words that can sit around a yes without changing it. Anything else makes the message unclear.
const AROUND =
  "please pls place order it the this now go ahead do buy proceed thanks kar kardo karo de hai h bhai abhi mangwa mangao कर दो दे है ऑर्डर करो".split(
    " ",
  );
const YES_PHRASES = /^place (the |this )?order|^place it|go ahead|^(order |order place )?(kar do|kardo)|^(ऑर्डर )?कर दो/;

/**
 * True only when every word is a yes or harmless. "Haan, but make it two" has other words, so it is
 * an edit. "Nahi" is not on either list, so any no wins.
 */
export function isClearYes(text: string): boolean {
  if (text.includes("?")) return false;
  const words = text.toLowerCase().replaceAll("thank you", "").match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  if (!words.every((word) => YES.includes(word) || AROUND.includes(word))) return false;
  // "Do" is also Hindi for two: "kar do" and "do it" are fine, but "do kar do" means "make it two".
  const saysTwo = words.some(
    (word, i) => (word === "do" || word === "दो") && !["kar", "de", "कर", "दे"].includes(words[i - 1]) && words[i + 1] !== "it",
  );
  return !saysTwo && (words.some((word) => YES.includes(word)) || YES_PHRASES.test(words.join(" ")));
}

/**
 * True when a message asks one thing only: whether to place the order. After "or shall I add a Mutton Biryani instead?"
 * a plain yes could mean the biryani, so it must not order.
 */
export function asksToOrder(text: string): boolean {
  const questions = text.match(/[^.?!।]*\?/g) ?? [];
  if (questions.length !== 1) return false;
  const [question] = questions;
  const other = /\b(or|ya|what|which|kaun\w*|add|instead|else|another|different|change|remove|replace|keep)\b|या /i;
  return /\b(place|order|confirm)\b|ऑर्डर/i.test(question) && !other.test(question);
}

/** The id to order with, if these words are a clear yes to the ticket in Genie's last message. */
export function confirmedBy(text: string, last?: UIMessage): string | null {
  const pending = pendingConfirmation(last);
  if (!pending || !isClearYes(text)) return null;
  const namesTheOrder = /\b(place|order|buy|mangwa|mangao)\b|ऑर्डर/i.test(text); // so does the button
  const asked = last!.parts.map((part) => (part.type === "text" ? part.text : "")).join(" ");
  return namesTheOrder || asksToOrder(asked) ? pending : null;
}

type McpResult = { isError?: boolean; structuredContent?: { confirmation_id?: string }; content?: { text?: string }[] };

/** The confirmation id shown in Genie's last message, if that message ended by asking for a yes. */
export function pendingConfirmation(last?: UIMessage): string | null {
  if (last?.role !== "assistant") return null;
  for (const part of last.parts.toReversed()) {
    if (!isToolUIPart(part) || part.state !== "output-available") continue;
    const output = part.output as McpResult;
    switch (getToolName(part)) {
      case "preview_order":
        return (!output.isError && output.structuredContent?.confirmation_id) || null;
      case "place_order": // above ₹2,000 the refusal carries a new id for the second yes
        return output.isError ? (JSON.parse(output.content?.[0]?.text ?? "{}").error?.confirmation_id ?? null) : null;
      case "add_to_cart": // the cart changed after the preview
        return null;
    }
  }
  return null;
}
