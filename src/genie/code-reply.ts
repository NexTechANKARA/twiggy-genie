import type { UIMessageChunk } from "ai";
import { asksToOrder } from "./confirm";
import type { replyLanguage } from "./language";

type Step = { text: string; finishReason: string; toolResults: { toolName: string; output: unknown }[] };
type Found = { city: string; total_choices: number; sold_in: string[]; alternatives: { name: string; restaurant: string; price: number }[] };
type Result = { isError?: boolean; structuredContent?: Partial<Found> & { restaurant?: string }; content?: { text?: string }[] };

const say = (language: ReturnType<typeof replyLanguage>, English: string, Hinglish: string, Hindi: string) =>
  ({ English, Hinglish, Hindi })[language];

/**
 * Replies about ordering are written by code, not the model. A backup model once followed an order with pages of dots,
 * and another added "or would you like a Mutton Biryani instead?", which makes a plain yes unclear.
 * Null means the model should answer. `addingTo` is the cart's restaurant, when they asked to add something to the order.
 */
export function codeReply(steps: Step[], language: ReturnType<typeof replyLanguage>, addingTo: string | null, asked: string): string | null {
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
  const found = last?.toolName === "search_restaurants" ? output?.structuredContent : undefined;
  if (found?.sold_in?.length && !addingTo) return notInThisCity(found as Found, asked, language);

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

/** "Dessert" in Mumbai: nobody there sells any, but Pune does. Models kept blaming one restaurant instead. */
function notInThisCity({ city, sold_in, alternatives }: Found, asked: string, language: ReturnType<typeof replyLanguage>): string {
  const words = asked.toLowerCase().match(/[a-z]{4,}/g) ?? [];
  const close = alternatives.find(({ name }) => words.some((word) => name.toLowerCase().includes(word)));
  const cities = sold_in.join(", ");
  const dish = close && `${close.name} (₹${close.price})`;
  return [
    say(
      language,
      `No restaurant in ${city} sells that. It's available in ${cities}. If you're in one of those cities, change your city in Profile.`,
      `${city} mein ye kisi restaurant mein nahi milta. Ye ${cities} mein milta hai. Agar aap wahan ho, toh Profile mein city badal lo.`,
      `${city} में यह किसी रेस्टोरेंट में नहीं मिलता। यह ${cities} में मिलता है। अगर आप वहाँ हैं, तो Profile में शहर बदल लें।`,
    ),
    close
      ? say(
          language,
          `The closest here is ${dish} from ${close.restaurant}. Would you like that instead?`,
          `Yahan sabse milta-julta ${close.restaurant} ka ${dish} hai. Kya wo chahiye?`,
          `यहाँ सबसे मिलता-जुलता ${close.restaurant} का ${dish} है। क्या वह चाहिए?`,
        )
      : say(language, "What else would you like?", "Aur kya khana chahoge?", "और क्या खाना चाहेंगे?"),
  ].join(" ");
}

/** Text to add when the model showed a ticket but forgot to ask for a yes, or said nothing at all. */
export function missingQuestion(steps: Step[], language: ReturnType<typeof replyLanguage>): string | null {
  const text = steps.map((step) => step.text).join(" ").trim();
  if (!text && steps.at(-1)?.finishReason !== "stop") return null; // it failed, and the page shows that error
  const last = steps.flatMap((step) => step.toolResults).at(-1);
  const shown = last?.toolName === "preview_order" && !(last.output as Result).isError;
  if (!shown && !text) {
    return say(language, "Sorry, I lost my words there. Could you say that again?", "Sorry, main kuch bol nahi paaya. Ek baar phir se bolo?", "माफ़ कीजिए, मैं जवाब नहीं दे पाया। एक बार फिर से कहिए?");
  }
  if (!shown || text.includes("?") || asksToOrder(text)) return null;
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
