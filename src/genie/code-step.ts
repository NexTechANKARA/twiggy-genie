import type { wrapLanguageModel } from "ai";

type Model = ReturnType<typeof wrapLanguageModel>;

const none = { total: 0, noCache: undefined, cacheRead: undefined, cacheWrite: undefined };

/**
 * Stands in for the AI model when there is nothing to decide, such as ordering after a clear yes. It makes one tool call
 * through the same MCP path, uses no quota, and can't fail or choose something else.
 */
export function justCall(toolName: string, input: object = {}): Model {
  return {
    specificationVersion: "v4",
    provider: "twiggy",
    modelId: "code",
    supportedUrls: {},
    doGenerate: () => Promise.reject(new Error("Genie only streams")),
    doStream: async () => ({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue({ type: "stream-start", warnings: [] });
          controller.enqueue({ type: "tool-call", toolCallId: crypto.randomUUID(), toolName, input: JSON.stringify(input) });
          controller.enqueue({
            type: "finish",
            finishReason: { unified: "tool-calls", raw: undefined },
            usage: { inputTokens: none, outputTokens: { total: 0, text: undefined, reasoning: undefined } },
          });
          controller.close();
        },
      }),
    }),
  };
}
