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
import { codeReply, endWith, missingQuestion } from "@/genie/code-reply";
import { justCall } from "@/genie/code-step";
import { confirmedBy } from "@/genie/confirm";
import { clearMessages, forModel, loadMessages, saveMessage, type GenieMessage } from "@/genie/history";
import { instructionsFor } from "@/genie/instructions";
import { isAddition, isChange, isQuestion, replyLanguage, swappedOut, wantsToSee } from "@/genie/language";
import { genieModel, USE_A_TOOL, whyItFailed } from "@/genie/model";
import { connectTools } from "@/genie/tools";
import { api, body, fail, identify, notSignedIn, tooMany } from "@/lib/api";
import { db } from "@/lib/db";
import { callerIp, underLimit } from "@/lib/rate-limit";
import { avoidAllergens, avoidedAllergens, emptyCart, getCart, restoreCart } from "@/services/cart";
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
  const text = input.data.text;
  const history = await loadMessages(user);
  const message: GenieMessage = { id: generateId(), role: "user", parts: [{ type: "text", text }] };

  // Before the model runs: a new allergy is saved, and dishes it rules out leave the cart.
  const allergies = mentionedAllergies(text);
  const removed = allergies.length ? await avoidAllergens(user, allergies) : [];

  const language = replyLanguage(text);
  const confirmed = removed.length ? null : confirmedBy(text, history.at(-1));
  const cart = await getCart(user);
  const swapped = swappedOut(text, cart.items.map((item) => item.name));
  const inCart = confirmed || isQuestion(text) || isChange(text) ? null : cart.restaurant;
  const adding = isAddition(text) ? inCart : null;
  const [{ tools, close }, orders, allergens, cuisines] = await Promise.all([
    connectTools(token, confirmed, { swapped, searchIn: adding ?? (inCart ? "city" : undefined) }),
    pastOrders(user),
    avoidedAllergens(db, user),
    openCuisines(user.city),
  ]);
  // "Try again" after a failed reply sends the same words, which are already saved.
  const last = history.at(-1);
  const again = last?.role === "user" && last.parts.some((part) => part.type === "text" && part.text === text);
  if (again) history.pop();
  else await saveMessage(user, message);

  const result = streamText({
    model,
    instructions: instructionsFor({ ...user, allergens }, text, { orders, cart, cuisines, removed }),
    messages: await convertToModelMessages([...forModel(history), message], { tools, ignoreIncompleteToolCalls: true }),
    tools,
    // After a clear yes, code orders. The model isn't asked.
    prepareStep: ({ stepNumber, steps }) => {
      if (stepNumber > 0) {
        const last = steps.at(-1)?.toolResults.at(-1);
        const found = (last?.output as { structuredContent?: { total_choices?: number } })?.structuredContent?.total_choices;
        if (removed.length || isQuestion(text)) return undefined;
        // The model sometimes said "I picked this, shall I order?" without adding it, so a yes ordered nothing.
        if (last?.toolName === "search_restaurants" && found) {
          return { providerOptions: USE_A_TOOL, activeTools: ["add_to_cart"] };
        }
        // Nothing to add ("with a dessert"): show the ticket for what they have, so a yes to that counts.
        if (last?.toolName === "search_restaurants" && adding) return { model: justCall("preview_order") };
        return undefined;
      }
      if (confirmed) return { model: justCall("place_order", { confirmation_id: confirmed }) };
      return wantsToSee(text) ? { providerOptions: USE_A_TOOL } : undefined;
    },
    stopWhen: [isStepCount(MAX_STEPS), ({ steps }) => codeReply(steps, language, adding?.name ?? null, text) !== null],
    maxOutputTokens: 1000, // a normal reply is under 150
    maxRetries: 1,
    temperature: 0.2,
    timeout: { totalMs: 110_000, chunkMs: 30_000 },
    onError: ({ error }) => console.error("Genie failed", error),
  });
  result.consumeStream(); // finish and save the reply even if the user closes the tab

  const ending = async () => {
    const steps = await result.steps.then((done) => done, () => []); // fails when no model answered
    return codeReply(steps, language, adding?.name ?? null, text) ?? missingQuestion(steps, language);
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
      onError: whyItFailed,
      onEnd: async ({ responseMessage }) => {
        await close();
        const added = await ending();
        if (added) responseMessage.parts.push({ type: "text", text: added });
        // A reply with no words is one that failed halfway. Undo it, so "Try again" starts clean.
        if (responseMessage.parts.some((part) => part.type === "text")) await saveMessage(user, responseMessage);
        else await restoreCart(user, cart);
      },
    }).pipeThrough(endWith(ending)),
  });
}
