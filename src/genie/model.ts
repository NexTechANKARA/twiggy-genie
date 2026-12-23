import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { wrapLanguageModel, type LanguageModel } from "ai";

type Model = ReturnType<typeof wrapLanguageModel>;

const FIRST_REPLY_MS = 20_000;

/** Tries each model in order until one starts answering. A slow or failing model costs one attempt. */
export function withFallback([first, ...rest]: Model[]): Model {
  if (!rest.length) return first;
  return wrapLanguageModel({
    model: first,
    middleware: {
      specificationVersion: "v4",
      async wrapStream({ params }) {
        const slow = new AbortController();
        const timer = setTimeout(() => slow.abort(new Error("No reply in time")), FIRST_REPLY_MS);
        try {
          const signals = [slow.signal, params.abortSignal].filter((signal) => signal !== undefined);
          return await first.doStream({ ...params, abortSignal: AbortSignal.any(signals) });
        } catch (error) {
          if (params.abortSignal?.aborted) throw error;
          console.warn(`${first.modelId} failed, trying the next model`, error);
          return withFallback(rest).doStream(params);
        } finally {
          clearTimeout(timer);
        }
      },
    },
  });
}

/** Gemini first, Groq as the backup. Null when no key is set. */
export function genieModel(): LanguageModel | null {
  const { GEMINI_API_KEY, GROQ_API_KEY } = process.env;
  const models: Model[] = [];
  if (GEMINI_API_KEY) models.push(createGoogle({ apiKey: GEMINI_API_KEY })("gemini-3.5-flash-lite"));
  if (GROQ_API_KEY) models.push(createGroq({ apiKey: GROQ_API_KEY })("openai/gpt-oss-120b"));
  return models.length ? withFallback(models) : null;
}
