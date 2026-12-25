import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/speech/route";
import { db } from "@/lib/db";
import { signIn } from "./helpers";

afterAll(() => db.end());
beforeEach(() => vi.stubEnv("GROQ_API_KEY", "test"));
afterEach(() => (vi.unstubAllGlobals(), vi.unstubAllEnvs()));

const speech = { no_speech_prob: 0.01, avg_logprob: -0.2 };
const whisper = (...answers: Response[]) => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => answers.shift()!);
  vi.stubGlobal("fetch", fetch);
  return fetch;
};
const send = (token: string, body: BodyInit = "sound", type = "audio/webm;codecs=opus") =>
  POST(new Request("http://test/api/speech", { method: "POST", headers: { "content-type": type, authorization: `Bearer ${token}` }, body }));
const user = async () => (await signIn({ diet: "veg", allergens: [], city: "Pune" })).token;

it("returns the words, and names the file so Groq knows its format", async () => {
  const token = await user();
  const fetch = whisper(Response.json({ text: " Kuch teekha chahiye ", segments: [speech] }));
  expect(await (await send(token, "sound", "audio/mp4")).json()).toEqual({ text: "Kuch teekha chahiye" });
  expect(((fetch.mock.calls[0][1]!.body as FormData).get("file") as File).name).toBe("clip.mp4");
});

it("hears nothing in noise, even when Whisper makes up a yes", async () => {
  const token = await user();
  whisper(Response.json({ text: "Yes.", segments: [{ no_speech_prob: 0.9, avg_logprob: -0.3 }] }));
  expect((await send(token)).status).toBe(422);
});

it("tries the second model when the first is out of quota, then asks to type", async () => {
  const token = await user();
  whisper(new Response("limit", { status: 429 }), Response.json({ text: "menu batao", segments: [speech] }));
  expect(await (await send(token)).json()).toEqual({ text: "menu batao" });
  whisper(new Response("limit", { status: 429 }), new Response("limit", { status: 429 }));
  expect((await send(token)).status).toBe(503);
});

it("refuses strangers, other files and long clips without calling Groq", async () => {
  const token = await user();
  const fetch = whisper();
  expect((await send("wrong")).status).toBe(401);
  expect((await send(token, "hello", "text/plain")).status).toBe(400);
  expect((await send(token, new Uint8Array(1_000_001))).status).toBe(413);
  expect(fetch).not.toHaveBeenCalled();
});

it("limits how often one person can use it", async () => {
  const token = await user();
  for (let i = 0; i < 6; i++) {
    whisper(Response.json({ text: "dosa", segments: [speech] }));
    expect((await send(token)).status).toBe(200);
  }
  expect((await send(token)).status).toBe(429);
});
