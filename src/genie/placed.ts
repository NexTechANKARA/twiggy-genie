import type { UIMessageChunk } from "ai";
import type { replyLanguage } from "./language";

type Step = { toolResults: { toolName: string; output: unknown }[] };
type Result = { isError?: boolean; structuredContent?: { restaurant?: string } };

/** The restaurant's name if this turn placed an order, else null. Asking for a second yes above ₹2,000 is an error, so null. */
export function placedAt(steps: Step[]): string | null {
  const result = steps.flatMap((step) => step.toolResults).findLast(({ toolName }) => toolName === "place_order");
  const output = result?.output as Result | undefined;
  return (!output?.isError && output?.structuredContent?.restaurant) || null;
}

/** Written by code, not the model: the order is already placed, and a backup model once followed one with pages of dots. */
export function placedText(restaurant: string, language: ReturnType<typeof replyLanguage>): string {
  if (language === "Hindi") return `आपका ऑर्डर हो गया है, ${restaurant} से आ रहा है। ऊपर के टिकट पर इसे ट्रैक करें।`;
  if (language === "Hinglish") return `Order ho gaya! ${restaurant} se aa raha hai. Upar ticket par track kar sakte ho.`;
  return `Your order from ${restaurant} is placed. You can follow it on the ticket above.`;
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
