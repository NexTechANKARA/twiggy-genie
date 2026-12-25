import { transcribe } from "@/genie/speech";
import { fail, identify, notSignedIn, tooMany } from "@/lib/api";
import { callerIp, underLimit } from "@/lib/rate-limit";

const MAX_BYTES = 1_000_000; // 20 seconds of speech is about 0.3 MB

/** A voice clip in, its words out. It only listens: ordering still goes through the chat and its checks. */
export async function POST(request: Request) {
  const caller = await identify(request);
  if (!caller) return notSignedIn();
  const key = process.env.GROQ_API_KEY;
  if (!key) return fail(503, "NO_MODEL", "Voice isn't set up. Please type instead.");

  const type = request.headers.get("content-type") ?? "";
  if (!type.startsWith("audio/")) return fail(400, "BAD_REQUEST", "Send an audio clip.");
  if (Number(request.headers.get("content-length")) > MAX_BYTES) return fail(413, "TOO_LONG", "That was too long. Try a shorter message.");
  const clip = await request.blob();
  if (!clip.size) return fail(400, "BAD_REQUEST", "Nothing was recorded. Try again.");
  if (clip.size > MAX_BYTES) return fail(413, "TOO_LONG", "That was too long. Try a shorter message.");

  // The free plan allows about 200 clips a day for everyone together.
  const allowed =
    (await underLimit(`speech:${caller.user.id}`, 6)) &&
    (await underLimit(`speech:${caller.user.id}`, 40, "day")) &&
    (await underLimit(`speech:${callerIp(request)}`, 80, "day"));
  if (!allowed) return tooMany();

  try {
    const text = await transcribe(new Blob([clip], { type }), key);
    return text ? Response.json({ text }) : fail(422, "NOTHING_HEARD", "I couldn't hear any words. Try again, a little closer.");
  } catch (error) {
    console.error("Speech failed", error);
    return fail(503, "SPEECH_DOWN", "Voice isn't working right now. Please type instead.");
  }
}
