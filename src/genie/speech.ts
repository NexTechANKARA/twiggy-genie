// Turns a voice clip into text with Whisper on Groq. Browsers' own speech recognition doesn't work in Brave or Firefox.
const URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const MODELS = ["whisper-large-v3", "whisper-large-v3-turbo"]; // each has its own free daily limit
const TIMEOUT_MS = 15_000;

/**
 * Shows Whisper the spelling we want: Hinglish in English letters, and names of dishes. It has no "yes" in it on purpose,
 * because Whisper can repeat its prompt when it hears only noise.
 */
const PROMPT =
  "Genie, menu batao. Kuch teekha chahiye 300 ke andar, moongfali nahi. Paneer butter masala, masala dosa, egg biryani, kadai paneer, " +
  "pav bhaji, gulab jamun, chole bhature, lemon rice. Make it two.";

type Segment = { no_speech_prob: number; avg_logprob: number };

/** What was said, or null when there was only noise or silence. Throws when no model could answer. */
export async function transcribe(clip: Blob, key: string): Promise<string | null> {
  // Groq reads the format from the file name. Safari records mp4, others webm or ogg.
  const kind = ["mp4", "ogg", "wav"].find((type) => clip.type.includes(type)) ?? "webm";
  let failure = "";
  for (const model of MODELS) {
    const form = new FormData();
    form.set("file", clip, `clip.${kind}`);
    form.set("model", model);
    form.set("prompt", PROMPT);
    form.set("response_format", "verbose_json");
    form.set("temperature", "0");
    const response = await fetch(URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) {
      const { text, segments = [] } = (await response.json()) as { text: string; segments?: Segment[] };
      const heard = segments.some((segment) => segment.no_speech_prob < 0.6 && segment.avg_logprob > -1);
      return (heard && text.trim()) || null;
    }
    failure = `${model}: ${response.status} ${(await response.text()).slice(0, 200)}`;
    console.warn("Whisper failed", failure);
  }
  throw new Error(failure);
}
