import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  generateId,
  isStepCount,
  streamText,
  toUIMessageStream,
} from "ai";
import { z } from "zod";
import { mentionedAllergies } from "@/genie/allergies";
import { justCall } from "@/genie/code-step";
import { isClearYes, pendingConfirmation } from "@/genie/confirm";
import { clearMessages, forModel, loadMessages, saveMessage, type GenieMessage } from "@/genie/history";
import { instructionsFor } from "@/genie/instructions";
import { isAddition, isChange, isQuestion, replyLanguage, swappedOut, wantsToSee } from "@/genie/language";
import { genieModel, USE_A_TOOL } from "@/genie/model";
import { endWith, placedAt, placedText } from "@/genie/placed";
import { connectTools } from "@/genie/tools";
import { api, body, fail, identify, notSignedIn, tooMany } from "@/lib/api";
import { db } from "@/lib/db";
import { callerIp, underLimit } from "@/lib/rate-limit";
import { avoidAllergens, avoidedAllergens, emptyCart, getCart } from "@/services/cart";
import { pastOrders } from "@/services/orders";
import { openCuisines } from "@/services/search";

export const maxDuration = 120;

// The SDK logs a harmless warning on every replayed tool call, which hides real problems.
globalThis.AI_SDK_LOG_WARNINGS = false;

const MAX_STEPS = 8;
const Input = z.object({ text: z.string().trim().min(1).max(1000) });

export function GET(request: Request) {
  return api(request, async (user) => ({ messages: await loadMessages(user) }));
}

export function DELETE(request: Request) {
  return api(request, async (user) => {
    await clearMessages(user);
    await emptyCart(user);
    return { ok: true };
  });
}

/** One turn of the conversation. Only the new text is sent; the history comes from the database. */
export async function POST(request: Request) {
  const caller = await identify(request);
  if (!caller) return notSignedIn();
  const { user, token } = caller;

  const input = Input.safeParse(await body(request));
  if (!input.success) return fail(400, "BAD_REQUEST", "Write a message of up to 1,000 characters.");

  const allowed =
    (await underLimit(`chat:${user.id}`, 15)) &&
    (await underLimit(`chat:${user.id}`, 150, "day")) &&
    (await underLimit(`chat:${callerIp(request)}`, 400, "day"));
  if (!allowed) return tooMany();

  const model = genieModel();
  if (!model) return fail(503, "NO_MODEL", "Genie has no AI model set up yet.");

  const started = Date.now();
  const history = await loadMessages(user);
  const message: GenieMessage = { id: generateId(), role: "user", parts: [{ type: "text", text: input.data.text }] };

  // Before the model runs: a new allergy is saved, and dishes it rules out leave the cart.
  const allergies = mentionedAllergies(input.data.text);
  const removed = allergies.length ? await avoidAllergens(user, allergies) : [];

  const pending = pendingConfirmation(history.at(-1));
  const confirmed = pending && !removed.length && isClearYes(input.data.text) ? pending : null;
  const cart = await getCart(user);
  const swapped = swappedOut(input.data.text, cart.items.map((item) => item.name));
  const text = input.data.text;
  const newRequest = cart.items.length > 0 && !confirmed && !isAddition(text) && !isChange(text) && !isQuestion(text);
  const [{ tools, close }, orders, allergens, cuisines] = await Promise.all([
    connectTools(token, confirmed, { swapped, newRequest }),
    pastOrders(user),
    avoidedAllergens(db, user),
    openCuisines(user.city),
  ]);
  // "Try again" after a failed reply sends the same words, which are already saved.
  const last = history.at(-1);
  const again = last?.role === "user" && last.parts.some((part) => part.type === "text" && part.text === input.data.text);
  if (again) history.pop();
  else await saveMessage(user, message);

  const result = streamText({
    model,
    instructions: instructionsFor({ ...user, allergens }, input.data.text, { orders, cart, cuisines, removed }),
    messages: await convertToModelMessages([...forModel(history), message], { tools, ignoreIncompleteToolCalls: true }),
    tools,
    // After a clear yes, code orders. The model isn't asked.
    prepareStep: ({ stepNumber, steps }) => {
      if (stepNumber > 0) {
        const last = steps.at(-1)?.toolResults.at(-1);
        const found = (last?.output as { structuredContent?: { total_choices?: number } })?.structuredContent?.total_choices;
        if (removed.length || isQuestion(input.data.text)) return undefined;
        // The model sometimes said "I picked this, shall I order?" without adding it, so a yes ordered nothing.
        if (last?.toolName === "search_restaurants" && found) {
          return { providerOptions: USE_A_TOOL, activeTools: ["add_to_cart"] };
        }
        // Nothing to add ("with a dessert"): show the ticket for what they have, so a yes to that counts.
        const nothingToAdd = last?.toolName === "get_menu" || (last?.toolName === "search_restaurants" && found === 0);
        return nothingToAdd && cart.items.length && isAddition(input.data.text) ? { model: justCall("preview_order") } : undefined;
      }
      if (confirmed) return { model: justCall("place_order", { confirmation_id: confirmed }) };
      return wantsToSee(input.data.text) ? { providerOptions: USE_A_TOOL } : undefined;
    },
    stopWhen: [isStepCount(MAX_STEPS), ({ steps }) => placedAt(steps) !== null],
    maxOutputTokens: 1000, // a normal reply is under 150
    maxRetries: 1,
    temperature: 0.2,
    timeout: { totalMs: 110_000, chunkMs: 30_000 },
    onError: ({ error }) => console.error("Genie failed", error),
  });
  result.consumeStream(); // finish and save the reply even if the user closes the tab

  const ending = async () => {
    const steps = await result.steps.then((done) => done, () => []); // fails when no model answered
    const restaurant = placedAt(steps);
    return restaurant && placedText(restaurant, replyLanguage(input.data.text));
  };
  return createUIMessageStreamResponse({
    stream: toUIMessageStream<typeof tools, GenieMessage>({
      stream: result.stream,
      originalMessages: [...history, message],
      generateMessageId: generateId,
      messageMetadata: ({ part }) =>
        part.type === "finish"
          ? {
              input_tokens: part.totalUsage.inputTokens,
              output_tokens: part.totalUsage.outputTokens,
              ms: Date.now() - started,
            }
          : part.type === "finish-step"
            ? { model: part.response.modelId }
            : undefined,
      onError: () => "Genie couldn't answer just now. Your cart is safe. Try again in a minute.",
      onEnd: async ({ responseMessage }) => {
        await close();
        const text = await ending();
        if (text) responseMessage.parts.push({ type: "text", text });
        // A reply with no words is one that failed halfway. Not saving it lets "Try again" start clean.
        if (responseMessage.parts.some((part) => part.type === "text")) await saveMessage(user, responseMessage);
      },
    }).pipeThrough(endWith(ending)),
  });
}
