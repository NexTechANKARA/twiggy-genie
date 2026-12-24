import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { APICallError, RetryError, wrapLanguageModel, type LanguageModel } from "ai";

type Model = ReturnType<typeof wrapLanguageModel>;
type Stream = Awaited<ReturnType<Model["doStream"]>>["stream"];
type Part = Stream extends ReadableStream<infer P> ? P : never;

const FIRST_REPLY_MS = 10_000;
const REST_MS = 60_000;
/** Models that said their quota is used up, and until when to skip them. Saves a wasted call on every step. */
const resting = new Map<string, number>();

/**
 * Asks the model to use a tool on this step. The SDK's own "required" failed the whole reply when the Groq backup didn't
 * use one, so only Gemini, which always obeys, is held to it.
 */
export const USE_A_TOOL = { genie: { useATool: true } };

function obeys(model: Model): Model {
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v4",
      transformParams: async ({ params }) =>
        params.providerOptions?.genie?.useATool ? { ...params, toolChoice: { type: "required" } } : params,
    },
  });
}

/** Gemini doesn't say which model answered, and without this every reply is recorded as the first model's. */
function withModelName(modelId: string) {
  return new TransformStream<Part, Part>({
    transform(part, controller) {
      if (part.type === "finish") controller.enqueue({ type: "response-metadata", modelId });
      controller.enqueue(part);
    },
  });
}

/** Tries each model in order until one starts answering. A slow or failing model costs one attempt. */
export function withFallback([first, ...rest]: Model[]): Model {
  if (!rest.length) return first;
  return wrapLanguageModel({
    model: first,
    middleware: {
      specificationVersion: "v4",
      async wrapStream({ params }) {
        if ((resting.get(first.modelId) ?? 0) > Date.now()) return withFallback(rest).doStream(params);
        const slow = new AbortController();
        const timer = setTimeout(() => slow.abort(new Error("No reply in time")), FIRST_REPLY_MS);
        try {
          const signals = [slow.signal, params.abortSignal].filter((signal) => signal !== undefined);
          const result = await first.doStream({ ...params, abortSignal: AbortSignal.any(signals) });
          return { ...result, stream: result.stream.pipeThrough(withModelName(first.modelId)) };
        } catch (error) {
          if (params.abortSignal?.aborted) throw error;
          if (APICallError.isInstance(error) && error.statusCode === 429) resting.set(first.modelId, Date.now() + REST_MS);
          console.warn(`${first.modelId} failed, trying the next model`, error);
          return withFallback(rest).doStream(params);
        } finally {
          clearTimeout(timer);
        }
      },
    },
  });
}

/** What to tell the user. Running out of the free limit is not the same as a glitch, and trying again won't help. */
export function whyItFailed(error: unknown): string {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  return APICallError.isInstance(cause) && cause.statusCode === 429
    ? "Genie has used up its free AI limit for now. Your cart is safe. Please try again later."
    : "Genie couldn't answer just now. Your cart is safe.";
}

/**
 * Gemini first. Its older sibling has its own free limit, so it is the first backup. Two Groq models
 * come last: another company, but only 8,000 tokens a minute and 200,000 a day each. Null when no key is set.
 */
export function genieModel(): LanguageModel | null {
  const { GEMINI_API_KEY, GROQ_API_KEY } = process.env;
  const models: Model[] = [];
  if (GEMINI_API_KEY) {
    const google = createGoogle({ apiKey: GEMINI_API_KEY });
    models.push(obeys(google("gemini-3.5-flash-lite")), obeys(google("gemini-3.1-flash-lite")));
  }
  if (GROQ_API_KEY) {
    const groq = createGroq({ apiKey: GROQ_API_KEY });
    models.push(groq("openai/gpt-oss-120b"), groq("openai/gpt-oss-20b"));
  }
  return models.length ? withFallback(models) : null;
}
