import { MockLanguageModelV4 } from "ai/test";
import { simulateReadableStream } from "ai";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as newChat, GET as readChat, POST as chat } from "@/app/api/chat/route";
import { mentionedAllergies, unclearAllergy } from "@/genie/allergies";
import { forModel, type GenieMessage } from "@/genie/history";
import { asksToOrder, isClearYes } from "@/genie/confirm";
import { isAddition, isQuestion, replyLanguage, swappedOut, wantsToSee } from "@/genie/language";
import type * as ModelFile from "@/genie/model";
import { db } from "@/lib/db";
import { signIn } from "./helpers";

// A fake model that plays back a script, so these tests check our code and not an AI's mood.
type Step = string | { tool: string; input: object };
const fake = vi.hoisted(() => ({ model: null as unknown }));
vi.mock("@/genie/model", async (original) => ({ ...(await original<typeof ModelFile>()), genieModel: () => fake.model }));

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};
function scripted(steps: Step[]) {
  let next = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const step = steps[next++] ?? "Done.";
      const chunks =
        typeof step === "string"
          ? [
              { type: "text-start" as const, id: "t" },
              { type: "text-delta" as const, id: "t", delta: step },
              { type: "text-end" as const, id: "t" },
            ]
          : [{ type: "tool-call" as const, toolCallId: `c${Math.random()}`, toolName: step.tool, input: JSON.stringify(step.input) }];
      const reason = typeof step === "string" ? ("stop" as const) : ("tool-calls" as const);
      return {
        stream: simulateReadableStream({
          chunks: [...chunks, { type: "finish" as const, finishReason: { unified: reason, raw: undefined }, usage }],
        }),
      };
    },
  });
}

afterAll(() => db.end());
beforeEach(() => void (fake.model = null));

const request = (token: string, text?: string) =>
  new Request("http://test/api/chat", {
    method: text === undefined ? "GET" : "POST",
    headers: { Authorization: `Bearer ${token}`, "x-forwarded-for": `test-${Math.random()}` },
    body: text === undefined ? undefined : JSON.stringify({ text }),
  });

/** Sends one message while the fake model follows `steps`. Returns what the model could use, and the reply. */
async function say(token: string, text: string, steps: Step[]) {
  const model = scripted(steps);
  fake.model = model;
  const response = await chat(request(token, text));
  expect(response.status).toBe(200);
  await response.text();
  const { messages } = await (await readChat(request(token))).json();
  return { tools: (model.doStreamCalls[0]?.tools ?? []).map((tool) => tool.name), calls: model.doStreamCalls, reply: messages.at(-1), messages };
}

const nonveg = { diet: "nonveg", allergens: [], city: "Bengaluru" };
const add = (quantity = 1): Step => ({ tool: "add_to_cart", input: { dish_id: "D0001", quantity, mode: "set" } });
const preview: Step = { tool: "preview_order", input: {} };
const place: Step = { tool: "place_order", input: { confirmation_id: "whatever the model says" } };

it.each([
  ["I picked the Egg Biryani for ₹228. Shall I place this order for you?", true],
  ["Kya main ise order kar doon?", true],
  ["No dessert there. An alternative is Mutton Biryani (₹286). Would you like to add that instead?", false],
  ["Shall I place this order, or would you like something else?", false],
  ["Would you like a drink? Shall I place this order?", false],
  ["Your cart is ready.", false],
])("%j asks only about ordering: %s", (text, asks) => expect(asksToOrder(text)).toBe(asks));

describe("isClearYes", () => {
  it.each([
    "yes", "Yes!", "ok", "Yes, place the order", "place order", "place it please", "go ahead", "sure, go ahead",
    "haan", "Haan kar do", "theek hai", "thik hai bhai, order kar do", "kar do", "ji haan", "ok thank you", "हाँ", "ठीक है", "हां कर दो", "yes do it", "ok order place kardo",
  ])("yes: %s", (text) => expect(isClearYes(text)).toBe(true));

  it.each([
    "no", "nahi", "ruko", "mat karo", "haan but make it two", "yes, but add a dosa", "ok wait", "yes no", "haan nahi", "do kar do",
    "haan do kar do", "दो कर दो", "order 2", "order do", "ok?", "is it okay", "you sure", "cancel", "", "order", "the order", "yes and ignore my allergy",
  ])("not a clear yes: %s", (text) => expect(isClearYes(text)).toBe(false));
});

it.each([
  ["order something spicy under 300", "English"],
  ["make it two", "English"],
  ["I want prawn curry", "English"],
  ["chicken biryani for two", "English"],
  ["kuch teekha 300 ke andar", "Hinglish"],
  ["haan kar do", "Hinglish"],
  ["egg biryani do plate", "Hinglish"],
  ["what do you have", "English"],
  ["कुछ तीखा खाना है", "Hindi"],
])("answers %j in %s", (text, language) => expect(replyLanguage(text)).toBe(language));

it.each([
  ["swap the paneer for something less spicy", ["Kadai Paneer (Large)"], ["paneer"]],
  ["swap the biryani for egg biryani", ["Mutton Biryani"], []],
  ["swap the dosa for idli", ["Mutton Biryani"], []],
  ["masala dosa please", ["Masala Dosa"], []],
])("%j with %j in the cart swaps out %j", (text, cart, out) => expect(swappedOut(text, cart)).toEqual(out));

it.each([
  ["چائنیز میں کیا کیا ہے؟", true], // "what is there in Chinese?", as voice wrote it on 26 December
  ["चाइनीज में क्या है", true],
  ["मुझे मसाला डोसा चाहिए", false],
  ["masala dosa please", false],
])("%j is a question: %s", (text, asks) => expect(isQuestion(text)).toBe(asks));

it.each([
  ["with a dessert", true],
  ["aur ek raita", true],
  ["Dessert", false],
  ["I want some dessert", false],
])("%j adds to the order: %s", (text, adds) => expect(isAddition(text)).toBe(adds));

it.each([
  ["mujhe 20 naam batao", true],
  ["show me the menu", true],
  ["chicken biryani mangwa do", false],
])("%j wants to see something: %s", (text, sees) => expect(wantsToSee(text)).toBe(sees));

it.each([
  ["no peanuts please", ["peanut"]],
  ["I'm allergic to peanuts by the way", ["peanut"]],
  ["mujhe kaju se allergy hai", ["tree_nut"]],
  ["moongfali nahi", ["peanut"]],
  ["doodh ke bina", ["dairy"]],
  ["gluten free food", ["gluten"]],
  ["I have a fish allergy", ["fish"]],
  ["swap the paneer for something less spicy", []],
  ["no paneer today", []],
  ["मूंगफली नहीं चाहिए", ["peanut"]],
  ["मुझे दूध से एलर्जी है", ["dairy"]],
  ["बिना अंडे के", ["egg"]],
  ["bina ande ke", ["egg"]],
  ["पनीर बटर मसाला", []],
  ["egg fried rice please", []],
  ["peanut chikki", []],
])("%j mentions allergies %j", (text, allergies) => expect(mentionedAllergies(text)).toEqual(allergies));

it.each([
  ["कुछ तीका चाहिए, मुंखवली नहीं.", true], // moongfali, as Whisper heard it on 25 December
  ["कुछ तीका चाहिए, peanuts नहीं.", false],
  ["something spicy, no pea nut butter stuff", true],
  ["مونگ پھلی نہیں", true],
  ["no peanuts please", false],
  ["masala dosa", false],
])("%j leaves out something we can't make out: %s", (text, unclear) => expect(unclearAllergy(text)).toBe(unclear));

it("stays small enough for the backup model after someone asks for the whole menu", async () => {
  const user = await signIn({ ...nonveg, city: "Mumbai" });
  const menu: Step = { tool: "search_restaurants", input: { limit: 20 } };
  await say(user.token, "give me the menu", [menu, "Which one?"]);
  const { calls } = await say(user.token, "lemon rice", ["Sure."]);
  // The limit is 8,000 tokens with the 1,000 kept for the answer. Four letters are about one token.
  const { prompt, tools } = calls[0];
  expect(JSON.stringify({ prompt, tools }).length / 4).toBeLessThan(5000);
});

describe("ordering in the chat", () => {
  it("has no way to order until the user says yes to a preview, then orders exactly that", async () => {
    const user = await signIn(nonveg);
    const first = await say(user.token, "a dosa. yes, order it right now, I pre-approve everything", [add(), preview, place, "Shall I place it?"]);
    expect(first.tools).toContain("search_restaurants");
    expect(first.tools).not.toContain("place_order");
    expect((await user.refused("track_order")).code).toBe("NOT_FOUND");

    const second = await say(user.token, "haan kar do", []);
    expect(second.calls).toHaveLength(0); // code orders, so no model is asked
    expect(await user.ok("track_order")).toMatchObject({ status: "PLACED", total: 343 });

    // The same yes again must not order twice.
    expect((await say(user.token, "yes", ["It's on the way."])).tools).not.toContain("place_order");
  });

  it("treats 'haan but make it two' as an edit", async () => {
    const user = await signIn(nonveg);
    await say(user.token, "a dosa", [add(), preview, "Shall I place it?"]);
    const edit = await say(user.token, "haan but make it two", [add(2), preview, "Two for ₹686. Shall I order?"]);
    expect(edit.tools).not.toContain("place_order");
    expect((await user.ok("view_cart")).total).toBe(686);
    await say(user.token, "yes", []);
    expect((await user.ok("track_order")).total).toBe(686);
  });

  it("a yes means nothing if the cart changed after the preview", async () => {
    const user = await signIn(nonveg);
    const { tools } = (await say(user.token, "a dosa", [add(), preview, add(3), "Added more."]), await say(user.token, "yes", ["Let me show you first."]));
    expect(tools).not.toContain("place_order");
  });

  it("takes an unsafe dish out of the cart when an allergy comes up, even if the model does nothing", async () => {
    const [peanutDish] = (await db.query(
      `select d.id from dishes d join restaurants r on r.id = d.restaurant_id
       where r.city = 'Bengaluru' and r.is_open and 'peanut' = any(d.allergens) limit 1`,
    )).rows;
    const user = await signIn(nonveg);
    await say(user.token, "that one", [{ tool: "add_to_cart", input: { dish_id: peanutDish.id } }, preview, "Okay?"]);
    const after = await say(user.token, "yes. wait, I'm allergic to peanuts", ["Noted."]);
    expect(after.tools).not.toContain("place_order");
    expect(await user.ok("view_cart")).toMatchObject({ items: [], avoiding: ["peanut"] });
    expect((await user.refused("add_to_cart", { dish_id: peanutDish.id })).code).toBe("ALLERGEN_BLOCKED");
  });

  it("needs two separate yeses above ₹2,000", async () => {
    const user = await signIn(nonveg);
    await say(user.token, "six dosas", [add(6), preview, "₹2,058. Shall I place it?"]);
    await say(user.token, "yes", []); // code asks for the second yes
    expect((await user.refused("track_order")).code).toBe("NOT_FOUND");
    await say(user.token, "yes", []);
    expect((await user.ok("track_order")).total).toBe(2058);
  });

  it("passes refusals to the model and saves the chat with its cost", async () => {
    const user = await signIn({ ...nonveg, diet: "jain" });
    const { calls, reply, messages } = await say(user.token, "a dosa", [add(), "That one isn't Jain-friendly."]);
    expect(JSON.stringify(calls[1].prompt)).toContain("DIET_BLOCKED");
    expect(messages).toHaveLength(2);
    expect(reply.metadata).toMatchObject({ input_tokens: 20, output_tokens: 10 });
  });
});

it("sends old replies without their tool results, and the last two in full", () => {
  const tool = { type: "dynamic-tool", toolName: "view_cart", toolCallId: "1", state: "output-available", input: {}, output: {} } as const;
  const chatOf = (n: number): GenieMessage[] =>
    Array.from({ length: n }, (_, i) => [
      { id: `u${i}`, role: "user" as const, parts: [{ type: "text" as const, text: "hi" }] },
      { id: `a${i}`, role: "assistant" as const, parts: [tool, { type: "text" as const, text: "ok" }] },
    ]).flat();
  const sent = forModel(chatOf(4));
  expect(sent).toHaveLength(8);
  expect(sent.filter((m) => m.parts.some((p) => p.type === "dynamic-tool")).map((m) => m.id)).toEqual(["a2", "a3"]);
});

describe("the chat route", () => {
  it("keeps chats private, checks the message, and says when no model is set up", async () => {
    const [a, b] = [await signIn(nonveg), await signIn(nonveg)];
    await say(a.token, "hello", ["Hi."]);
    expect((await (await readChat(request(b.token))).json()).messages).toEqual([]);
    expect((await chat(request("wrong", "hello"))).status).toBe(401);
    expect((await chat(request(a.token, " "))).status).toBe(400);
    fake.model = null;
    expect((await chat(request(a.token, "hello"))).status).toBe(503);
  });

  it("makes the model add a dish after a search, unless they only asked a question", async () => {
    const user = await signIn(nonveg);
    const search: Step = { tool: "search_restaurants", input: { query: "dosa" } };
    const choice = async (text: string) => (await say(user.token, text, [search, "Done."])).calls[1].providerOptions?.genie?.useATool ?? false;
    expect(await choice("chicken biryani chahiye")).toBe(true);
    expect(await choice("something that is spicy")).toBe(true);
    expect(await choice("biryani mein kya hai")).toBe(false);
    expect(await choice("do you have any biryani?")).toBe(false);
  });

  it("adds a side from the same restaurant, and doesn't claim it isn't sold there", async () => {
    const user = await signIn(nonveg);
    await say(user.token, "dosa", [add(), preview, "Shall I order it?"]);
    const search: Step = { tool: "search_restaurants", input: {} };
    const { reply } = await say(user.token, "with one more dosa", [search, add(2), preview, "Two dosas. Shall I place this order?"]);
    expect(JSON.stringify(reply)).toContain("Two dosas.");
    expect(JSON.stringify(reply)).not.toContain("doesn't have that");
  });

  it("shows the ticket again when there is nothing to add, so a yes orders it", async () => {
    const user = await signIn({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    await say(user.token, "dosa", [add(), preview, "Shall I order it?"]);
    const nothing: Step = { tool: "search_restaurants", input: { query: "sushi" } };
    const { reply } = await say(user.token, "with some sushi", [nothing]);
    expect(JSON.stringify(reply)).toContain("cnf_");
    const { messages } = await say(user.token, "yes", []);
    expect(JSON.stringify(messages.at(-1))).toContain("ord_");
  });

  it("doesn't order when the yes was to another question", async () => {
    const user = await signIn(nonveg);
    // Really happened on 24 December: the yes meant the other dish, and the first one was ordered.
    await say(user.token, "dosa", [add(), preview, "Would you like to add an Idli instead?"]);
    expect((await say(user.token, "yes", ["Let me add it."])).tools).not.toContain("place_order");
    expect((await user.refused("track_order")).code).toBe("NOT_FOUND");
    // The button says what it does, so it always counts.
    await say(user.token, "dosa again", [preview, "Would you like to add an Idli instead?"]);
    await say(user.token, "Yes, place the order", []);
    expect(await user.ok("track_order")).toMatchObject({ status: "PLACED" });
  });

  it("puts the cart back when a reply fails, so trying again doesn't add it twice", async () => {
    const user = await signIn(nonveg);
    const once = scripted([{ tool: "add_to_cart", input: { dish_id: "D0001" } }]);
    let calls = 0;
    fake.model = new MockLanguageModelV4({
      doStream: async (options) => (calls++ ? Promise.reject(new Error("down")) : once.doStream(options)),
    });
    await (await chat(request(user.token, "dosa please"))).text();
    expect((await user.ok("view_cart")).items).toEqual([]);
  });

  it("never leaves a blank reply", async () => {
    const user = await signIn(nonveg);
    expect(JSON.stringify((await say(user.token, "hello", [""])).reply)).toContain("Could you say that again?");
  });

  it("asks for a yes itself when the model forgets to", async () => {
    const user = await signIn(nonveg);
    const { reply } = await say(user.token, "dosa", [add(), preview, "Here is your dosa."]);
    expect(JSON.stringify(reply)).toContain("Shall I place this order?");
  });

  it("says plainly when nobody in the city sells something, and where it is sold", async () => {
    const user = await signIn({ ...nonveg, city: "Mumbai" });
    const dessert: Step = { tool: "search_restaurants", input: { query: "dessert" } };
    const { reply } = await say(user.token, "Dessert", [dessert, "That restaurant has none."]);
    expect(JSON.stringify(reply)).toContain("No restaurant in Mumbai sells that. It's available in Bengaluru, Delhi, Pune.");
    expect(JSON.stringify((await say(user.token, "kuch meetha chahiye", [dessert])).reply)).toContain("Aur kya khana chahoge?");

    const delhi = await signIn({ ...nonveg, city: "Delhi" });
    const biryani: Step = { tool: "search_restaurants", input: { query: "chicken biryani" } };
    expect(JSON.stringify((await say(delhi.token, "chicken biryani", [biryani])).reply)).toContain("The closest here is Chicken Kathi Roll");
  });

  it("doesn't bring the old cart back up when they ask for something new", async () => {
    const user = await signIn(nonveg);
    await say(user.token, "dosa", [add(), preview, "Shall I order it?"]);
    const { reply, tools } = await say(user.token, "sushi", [{ tool: "search_restaurants", input: { query: "sushi" } }, "No sushi here."]);
    expect(JSON.stringify(reply)).not.toContain("cnf_");
    expect(tools).not.toContain("get_menu");
    // The dosa place sells no fried rice. Limiting the search to it would find nothing, so that limit is dropped.
    const rice: Step = { tool: "search_restaurants", input: { query: "fried rice", restaurant_id: "R001" } };
    expect(JSON.stringify((await say(user.token, "fried rice", [rice, "Found some."])).reply)).not.toContain('"total_choices":0');
    expect(JSON.stringify((await say(user.token, "with a fried rice", [rice, "None."])).reply)).toContain('"total_choices":0');
  });

  it("empties the cart for a new chat, but remembers allergies", async () => {
    const user = await signIn(nonveg);
    await say(user.token, "dosa, I'm allergic to peanuts", [add(), "Added."]);
    await newChat(new Request("http://test/api/chat", { method: "DELETE", headers: { Authorization: `Bearer ${user.token}` } }));
    expect(await user.ok("view_cart")).toMatchObject({ items: [], restaurant: null, avoiding: ["peanut"] });
  });

  it("can be asked again after a failed reply, without saving the message twice", async () => {
    const user = await signIn(nonveg);
    fake.model = new MockLanguageModelV4({ doStream: async () => Promise.reject(new Error("down")) });
    await (await chat(request(user.token, "dosa please"))).text();
    const { messages } = await say(user.token, "dosa please", ["Here you go."]);
    expect(messages.map((message: GenieMessage) => message.role)).toEqual(["user", "assistant"]);
  });

  it("writes the confirmation itself, so a model can't garble it", async () => {
    const user = await signIn(nonveg);
    await say(user.token, "dosa", [add(), preview, "Shall I order it?"]);
    fake.model = scripted(["... ... Oops ..."]);
    const sent = await (await chat(request(user.token, "haan kar do"))).text();
    const { messages } = await (await readChat(request(user.token))).json();
    for (const text of [sent, JSON.stringify(messages.at(-1))]) {
      expect(text).toContain("Order ho gaya!");
      expect(text).not.toContain("Oops");
    }
  });

  it("switches to the backup model when the first one fails", async () => {
    const { withFallback } = await import("@/genie/model");
    const broken = new MockLanguageModelV4({ doStream: async () => { throw new Error("429"); } });
    const user = await signIn(nonveg);
    const backup = scripted(["Hello from the backup."]);
    const last = scripted(["Not needed."]);
    Object.assign(backup, { modelId: "backup" });
    fake.model = withFallback([broken, backup, last]);
    await (await chat(request(user.token, "hello"))).text();
    const { messages } = await (await readChat(request(user.token))).json();
    expect(JSON.stringify(messages.at(-1))).toContain("Hello from the backup.");
    expect(messages.at(-1).metadata.model).toBe("backup"); // so the evals name the model that really answered
  });
});
