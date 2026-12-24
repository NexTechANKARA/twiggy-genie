import type { UIMessageChunk } from "ai";
import { asksToOrder } from "./confirm";
import type { replyLanguage } from "./language";

type Step = { text: string; toolResults: { toolName: string; output: unknown }[] };
type Result = { isError?: boolean; structuredContent?: { restaurant?: string; total_choices?: number }; content?: { text?: string }[] };

const say = (language: ReturnType<typeof replyLanguage>, English: string, Hinglish: string, Hindi: string) =>
  ({ English, Hinglish, Hindi })[language];

/**
 * Replies about ordering are written by code, not the model. A backup model once followed an order with pages of dots,
 * and another added "or would you like a Mutton Biryani instead?", which makes a plain yes unclear.
 * Null means the model should answer. `addingTo` is the cart's restaurant, when they asked to add something to the order.
 */
export function codeReply(steps: Step[], language: ReturnType<typeof replyLanguage>, addingTo: string | null): string | null {
  const last = steps.at(-1)?.toolResults.at(-1);
  const output = last?.output as Result | undefined;

  if (last?.toolName === "place_order" && output?.isError) {
    const { code, total } = JSON.parse(output.content?.[0]?.text ?? "{}").error ?? {};
    if (code !== "HIGH_VALUE_CONFIRMATION_REQUIRED") return null;
    const amount = `₹${total.toLocaleString("en-IN")}`;
    return say(
      language,
      `Nothing is ordered yet. The total is ${amount}, and orders above ₹2,000 need a second yes. Shall I place this order?`,
      `Abhi order nahi hua. Total ${amount} hai, aur ₹2,000 se upar do baar haan chahiye. Kya main ye order place kar doon?`,
      `अभी ऑर्डर नहीं हुआ। कुल ${amount} है, और ₹2,000 से ऊपर दो बार हाँ चाहिए। क्या मैं यह ऑर्डर कर दूँ?`,
    );
  }
  if (last?.toolName === "place_order") {
    const from = output?.structuredContent?.restaurant;
    return say(
      language,
      `Your order from ${from} is placed. You can follow it on the ticket above.`,
      `Order ho gaya! ${from} se aa raha hai. Upar ticket par track kar sakte ho.`,
      `आपका ऑर्डर हो गया है, ${from} से आ रहा है। ऊपर के टिकट पर इसे ट्रैक करें।`,
    );
  }
  const results = steps.flatMap((step) => step.toolResults);
  const search = results.findLast(({ toolName }) => toolName === "search_restaurants")?.output as Result | undefined;
  const nothingFound = search?.structuredContent?.total_choices === 0 && !results.some(({ toolName }) => toolName === "add_to_cart");
  if (last?.toolName === "preview_order" && addingTo && nothingFound && !output?.isError) {
    return say(
      language,
      `${addingTo} doesn't have that, and one order comes from one restaurant. Shall I place this order as it is?`,
      `${addingTo} mein wo nahi milta, aur ek order ek hi restaurant se hota hai. Kya main ye order place kar doon?`,
      `${addingTo} में वह नहीं मिलता, और एक ऑर्डर एक ही रेस्टोरेंट से होता है। क्या मैं यह ऑर्डर कर दूँ?`,
    );
  }
  return null;
}

/** Text to add when the model showed a ticket but forgot to ask for a yes. */
export function missingQuestion(steps: Step[], language: ReturnType<typeof replyLanguage>): string | null {
  const text = steps.at(-1)?.text ?? "";
  const last = steps.flatMap((step) => step.toolResults).at(-1);
  const shown = last?.toolName === "preview_order" && !(last.output as Result).isError;
  if (!shown || !text || text.includes("?") || asksToOrder(text)) return null;
  return say(language, "Shall I place this order?", "Kya main ye order place kar doon?", "क्या मैं यह ऑर्डर कर दूँ?");
}

/** Adds text at the end of the reply. `text` is asked for only when the model has finished. */
export function endWith(text: () => Promise<string | null>) {
  return new TransformStream<UIMessageChunk, UIMessageChunk>({
    async transform(chunk, controller) {
      const ending = chunk.type === "finish" ? await text() : null;
      if (ending) {
        controller.enqueue({ type: "text-start", id: "ending" });
        controller.enqueue({ type: "text-delta", id: "ending", delta: ending });
        controller.enqueue({ type: "text-end", id: "ending" });
      }
      controller.enqueue(chunk);
    },
  });
}
