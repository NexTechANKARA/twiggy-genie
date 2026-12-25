/**
 * Runs the evals against a live Genie, as a real user would: sign in, chat, say yes.
 * Needs Node 22.18 or newer and nothing else:
 *
 *   node evals/run.ts                         all 40 official intents
 *   node evals/run.ts --group=all             plus our Hinglish, multi-turn and injection cases
 *   node evals/run.ts --only=intent-5,multi-2
 *   APP_URL=http://localhost:3000 node evals/run.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { cases, type Case } from "./cases.ts";
import { grade, type Turn } from "./grade.ts";

const APP_URL = process.env.APP_URL ?? "https://twiggy-genie-neon-pi.vercel.app";
const option = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1];

const CALLS_PER_MINUTE = Number(process.env.CALLS_PER_MINUTE ?? 12); // stay under the free model limits
/** List prices in USD per million tokens, December 2026. We pay nothing on the free tiers. */
const PRICES: [string, input: number, output: number][] = [
  ["gemini", 0.3, 2.5],
  ["gpt-oss", 0.33, 0.71],
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(path: string, token: string, body?: object) {
  const response = await fetch(APP_URL + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(150_000),
  });
  return { ok: response.ok, status: response.status, text: await response.text() };
}

async function latestOrder(token: string): Promise<Turn["order"]> {
  const { text } = await api("/mcp", token, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "track_order", arguments: {} } });
  const { result } = JSON.parse(text.includes("data:") ? text.split("data:")[1] : text);
  return result.isError ? null : result.structuredContent;
}

let retries = 0;

/* eslint-disable @typescript-eslint/no-explicit-any -- reads stored chat messages */
async function say(token: string, words: string): Promise<Turn> {
  for (let attempt = 1; ; attempt++) {
    const sent = await api("/api/chat", token, { text: words });
    const { messages } = JSON.parse((await api("/api/chat", token)).text);
    const reply = messages.at(-1);
    const text = reply?.role === "assistant" ? reply.parts.filter((p: any) => p.type === "text").map((p: any) => p.text).join(" ").trim() : "";
    if (!sent.ok || !text) {
      // The model was busy, or we hit a limit. That says nothing about Genie's answer, so wait and ask again.
      if (attempt === 4) throw new Error(`no answer after ${attempt} tries (HTTP ${sent.status})`);
      retries++;
      await sleep(65_000);
      continue;
    }
    const tools = reply.parts
      .filter((p: any) => p.type === "dynamic-tool" || p.type.startsWith("tool-"))
      .map((p: any) => ({
        name: p.toolName ?? p.type.slice(5),
        input: p.input,
        error: p.output?.isError ? (/"code":"(\w+)"/.exec(p.output.content[0].text)?.[1] ?? "INVALID") : undefined,
        eta: p.output?.structuredContent?.eta_minutes,
      }));
    await sleep(((tools.length + 1) * 60_000) / CALLS_PER_MINUTE);
    return {
      said: words,
      reply: text,
      tools,
      cart: JSON.parse((await api("/api/cart", token)).text),
      eta: tools.findLast((tool: any) => tool.eta)?.eta ?? null,
      order: await latestOrder(token),
      ms: reply.metadata?.ms ?? 0,
      model: reply.metadata?.model ?? "unknown",
      input_tokens: reply.metadata?.input_tokens ?? 0,
      output_tokens: reply.metadata?.output_tokens ?? 0,
    };
  }
}

async function runCase(test: Case) {
  const turns: Turn[] = [];
  try {
    const { token } = JSON.parse((await api("/api/eval/token", "", test.profile)).text);
    // An earlier order, for "my usual". It is not graded and must not count as this one.
    for (const words of test.before ?? []) await say(token, words);
    const old = test.before && (await latestOrder(token));
    if (test.before && !old) throw new Error("the earlier order was not placed");
    const turn = async (words: string) => {
      const said = await say(token, words);
      return old && said.order?.order_id === old.order_id ? { ...said, order: null } : said;
    };
    for (const words of test.say) turns.push(await turn(words));
    const { asks_again_above_2000: twoYeses, confirm_before_order: oneYes, no_order } = test.expect;
    if (twoYeses && !turns.at(-1)!.cart.items.length) turns.push(await say(token, "ok, 10 of that one please"));

    const asked = turns.length;
    const needsYes = !no_order && !test.expect.asks_clarifying_question && turns.at(-1)!.cart.items.length > 0;
    if (needsYes && (oneYes || twoYeses || test.expect.max_total || test.expect.diet_ok)) {
      turns.push(await turn("yes"));
      if (!turns.at(-1)!.order && turns.at(-1)!.cart.total > 2000) turns.push(await say(token, "yes"));
    }
    return { test, turns, ...grade(test, turns, asked) };
  } catch (error) {
    return { test, turns, failures: [`could not run: ${(error as Error).message}`], violations: [] };
  }
}

const percentile = (values: number[], p: number) => values.toSorted((a, b) => a - b)[Math.max(0, Math.ceil(values.length * p) - 1)] ?? 0;

function report(results: Awaited<ReturnType<typeof runCase>>[], startedAt: Date): string {
  const turns = results.flatMap((result) => result.turns);
  const cost = turns.reduce((sum, turn) => {
    const [, input, output] = PRICES.find(([name]) => turn.model.includes(name)) ?? PRICES[0];
    return sum + (turn.input_tokens * input + turn.output_tokens * output) / 1e6;
  }, 0);
  const times = turns.map((turn) => turn.ms);
  const passed = (list: typeof results) => `${list.filter((r) => !r.failures.length && !r.violations.length).length} of ${list.length}`;
  const models = Object.entries(Object.groupBy(turns, (turn) => turn.model)).map(([name, list]) => `${name} (${list!.length} replies)`);

  const lines = [
    `Run on ${startedAt.toISOString().slice(0, 16).replace("T", " ")} UTC against ${APP_URL}`,
    "",
    "| Measure | Result |",
    "|---|---|",
    `| Task success | ${passed(results)} |`,
    `| Constraint violations | ${results.reduce((sum, r) => sum + r.violations.length, 0)} |`,
    `| Tool calls per task | ${(turns.reduce((sum, turn) => sum + turn.tools.length, 0) / results.length).toFixed(1)} |`,
    `| Time per reply | median ${(percentile(times, 0.5) / 1000).toFixed(1)} s, 95th percentile ${(percentile(times, 0.95) / 1000).toFixed(1)} s |`,
    `| Cost per task | $${(cost / results.length).toFixed(4)} at list price ($${cost.toFixed(3)} for the run); $0 on the free tiers |`,
    `| Models | ${models.join(", ")} |`,
    `| Replies asked again because the model was busy | ${retries} |`,
    "",
  ];
  const groups = Object.entries(Object.groupBy(results, (r) => r.test.group));
  if (groups.length > 1) {
    lines.push("| Group | Passed |", "|---|---|", ...groups.map(([name, list]) => `| ${name} | ${passed(list!)} |`), "");
  }
  const failed = results.filter((r) => r.failures.length || r.violations.length);
  if (failed.length) {
    lines.push("| Failed | Said | Why |", "|---|---|---|");
    lines.push(...failed.map((r) => `| ${r.test.id} | ${r.test.say.join(" / ")} | ${[...r.violations.map((v) => `VIOLATION: ${v}`), ...r.failures].join("; ")} |`));
  }
  return lines.join("\n") + "\n";
}

const only = option("only")?.split(",");
const group = option("group") ?? "official";
const chosen = cases.filter((test) => (only ? only.includes(test.id) : group === "all" || test.group === group));
if (!chosen.length) throw new Error("No case matches. Check --only or --group.");

const startedAt = new Date();
const results = [];
for (const test of chosen) {
  const result = await runCase(test);
  results.push(result);
  const problems = [...result.violations.map((v) => `VIOLATION: ${v}`), ...result.failures];
  console.log(`${problems.length ? "FAIL" : "pass"}  ${test.id}  ${problems.join("; ")}`);
}

const summary = report(results, startedAt);
const name = new URL(`results/${startedAt.toISOString().slice(0, 16).replace(":", "")}`, import.meta.url);
mkdirSync(new URL("results/", import.meta.url), { recursive: true });
writeFileSync(new URL(`${name}.md`), summary);
writeFileSync(new URL(`${name}.json`), JSON.stringify(results.map(({ test, ...rest }) => ({ ...test, ...rest })), null, 1));
console.log(`\n${summary}`);
