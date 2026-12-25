"use client";

import { useEffect, useRef, useState } from "react";
import { replyLanguage } from "@/genie/language";

const LONGEST_MS = 20_000;

/** Tap to talk, tap again when done. `onWords` gets the text; `onNote` gets a message to show. */
export function VoiceButton({ disabled, onWords, onNote }: { disabled: boolean; onWords: (text: string) => void; onNote: (message: string | null) => void }) {
  const [state, setState] = useState<"idle" | "listening" | "reading">("idle");
  const recorder = useRef<MediaRecorder>(null);

  // Let go of the microphone when leaving the page.
  useEffect(() => () => recorder.current?.stream.getTracks().forEach((track) => track.stop()), []);

  async function start() {
    onNote(null);
    unlockSpeaker();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return onNote("I can't use the microphone. Allow it for this site in your browser, or type instead.");
    }
    const chunks: Blob[] = [];
    const recording = new MediaRecorder(stream);
    recorder.current = recording;
    recording.ondataavailable = (event) => chunks.push(event.data);
    recording.onstop = async () => {
      clearTimeout(timer);
      stream.getTracks().forEach((track) => track.stop());
      setState("reading");
      onNote("Working out what you said…");
      try {
        const response = await fetch("/api/speech", {
          method: "POST",
          headers: { "Content-Type": recording.mimeType || "audio/webm" },
          body: new Blob(chunks),
        });
        const answer = await response.json();
        if (response.ok) onWords(answer.text);
        else onNote(answer.error.message);
      } catch {
        onNote("Can't reach Twiggy. Check your internet and try again.");
      } finally {
        setState("idle");
      }
    };
    const timer = setTimeout(() => recording.state === "recording" && recording.stop(), LONGEST_MS);
    recording.start();
    setState("listening");
    onNote("Listening… Tap the red square when you're done.");
  }

  const listening = state === "listening";
  return (
    <button
      type="button"
      aria-label={listening ? "Stop and use what I said" : "Speak your order"}
      aria-pressed={listening}
      disabled={state === "reading" || (disabled && !listening)}
      onClick={() => (listening ? recorder.current?.stop() : void start())}
      className={`flex w-12 shrink-0 cursor-pointer items-center justify-center rounded-md border disabled:cursor-default disabled:opacity-60 ${
        listening ? "border-chilli bg-chilli text-white" : "border-leaf text-leaf hover:bg-leaf-tint"
      }`}
    >
      {listening ? (
        <span className="size-4 rounded-sm bg-current" />
      ) : (
        <svg viewBox="0 0 24 24" className={`size-6 ${state === "reading" ? "animate-pulse" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
      )}
    </button>
  );
}

/** Phones only allow speech that starts from a tap, so a silent one is played on the tap itself. */
function unlockSpeaker() {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  speechSynthesis.speak(new SpeechSynthesisUtterance(""));
}

/** Reads a reply aloud with the phone's own voice. Does nothing where that isn't available. */
export function readAloud(text: string) {
  if (!("speechSynthesis" in window)) return;
  const words = new SpeechSynthesisUtterance(text.replaceAll("**", "").replace(/₹([\d,]+)/g, "$1 rupees"));
  words.lang = replyLanguage(text) === "English" ? "en-IN" : "hi-IN";
  speechSynthesis.cancel();
  speechSynthesis.speak(words);
}

export const stopReading = () => "speechSynthesis" in window && speechSynthesis.cancel();
