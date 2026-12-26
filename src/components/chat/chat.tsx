"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, isToolUIPart } from "ai";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { unclearAllergy } from "@/genie/allergies";
import { pendingConfirmation } from "@/genie/confirm";
import type { GenieMessage } from "@/genie/history";
import { Button } from "../ui";
import { Message } from "./message";
import { Ticket, Warnings } from "./ticket";
import type { Cart } from "./types";
import { readAloud, stopReading, VoiceButton } from "./voice";

const EXAMPLES = [
  "Something spicy under ₹300 that arrives in 30 minutes",
  "Dinner without dairy, under ₹350",
  "Kuch halka khana hai, ₹250 ke andar",
];
const NEAR_BOTTOM = 120;

const transport = new DefaultChatTransport<GenieMessage>({
  api: "/api/chat",
  // The server has the history, so only the new words are sent.
  prepareSendMessagesRequest: ({ messages }) => ({
    body: { text: messages.at(-1)?.parts.map((part) => (part.type === "text" ? part.text : "")).join("") },
  }),
});

export function Chat({ initialMessages, initialCart, name }: { initialMessages: GenieMessage[]; initialCart: Cart; name: string | null }) {
  const spoken = useRef(false); // asked by voice, so the reply is read aloud
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const { messages, sendMessage, regenerate, setMessages, status, error, clearError } = useChat<GenieMessage>({
    messages: initialMessages,
    transport,
    onFinish: ({ message, isError }) => {
      if (spoken.current && !isError) readAloud(message.parts.map((part) => (part.type === "text" ? part.text : "")).join(" "));
    },
  });
  const [text, setText] = useState("");
  const [cart, setCart] = useState(initialCart);
  const end = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";

  // Refresh the cart each time a tool finishes, not only at the end of the reply.
  const toolsDone = messages.at(-1)?.parts.filter((part) => isToolUIPart(part) && part.state === "output-available").length ?? 0;
  useEffect(() => {
    if (!toolsDone) return;
    const stop = new AbortController();
    fetch("/api/cart", { signal: stop.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((latest) => latest && setCart(latest))
      .catch(() => {}); // keep showing the last cart
    return () => stop.abort();
  }, [toolsDone, messages.length]);

  // Follow the reply, unless the user has scrolled up to read something.
  useEffect(() => {
    const page = document.documentElement;
    if (page.scrollHeight - page.scrollTop - page.clientHeight < NEAR_BOTTOM + page.clientHeight / 2) end.current?.scrollIntoView({ block: "end" });
  }, [messages, status]);

  function send(words: string) {
    if (!words.trim() || busy) return;
    clearError();
    setText("");
    setVoiceNote(null);
    stopReading();
    void sendMessage({ text: words });
  }

  /**
   * A spoken request is sent at once. While a ticket is waiting for a yes, the words go in the box instead, because
   * noise can be misheard as "yes". So voice alone never places an order. The same goes for an allergy we can't make out.
   */
  function heard(words: string) {
    spoken.current = true;
    const unclear = unclearAllergy(words);
    if (!unclear && !waitingForYes(messages.at(-1))) return send(words);
    setText(words);
    setVoiceNote(unclear ? "I'm not sure what to leave out. Correct it if needed, then tap Send." : "Check what I heard, then tap Send.");
  }

  async function startOver() {
    const response = await fetch("/api/chat", { method: "DELETE" });
    if (!response.ok) return;
    setMessages([]);
    setCart({ ...cart, restaurant: null, items: [], total: 0, warnings: [] });
    clearError();
  }

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_22rem]">
      <main className="flex min-h-[calc(100dvh-3.25rem)] flex-col px-5">
        <h1 className="sr-only">Chat with Genie</h1>
        {messages.length === 0 ? (
          <div className="my-auto py-10">
            <p className="font-display text-4xl leading-tight font-bold">
              {name ? `Hi ${name}. ` : ""}What do you feel like eating?
            </p>
            <div className="mt-6 flex flex-col items-start gap-2">
              {EXAMPLES.map((example) => (
                <button
                  key={example}
                  onClick={() => send(example)}
                  className="cursor-pointer rounded-md border border-line px-4 py-2 text-left hover:border-leaf hover:bg-leaf-tint"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div role="log" aria-label="Conversation" className="flex-1 space-y-6 py-6">
            {messages.map((message, i) => (
              <Message
                key={message.id}
                message={message}
                newest={i === messages.length - 1}
                working={busy && i === messages.length - 1}
                onYes={i === messages.length - 1 && !busy ? () => send("Yes, place the order") : undefined}
                onPick={i === messages.length - 1 && !busy ? send : undefined}
              />
            ))}
            {status === "submitted" && <p className="text-muted">Genie is thinking…</p>}
          </div>
        )}
        {error && (
          <p role="alert" className="mb-3 rounded-md bg-chilli-tint px-3 py-2.5 text-chilli">
            {readable(error.message)}{" "}
            <button onClick={() => void regenerate()} className="cursor-pointer font-semibold underline">
              Try again
            </button>
          </p>
        )}

        <div className="sticky bottom-0 bg-white pt-2 pb-4">
          <details className="mb-2 rounded-md bg-leaf-tint lg:hidden">
            <summary className="cursor-pointer px-4 py-2 font-semibold">{summary(cart)}</summary>
            <div className="px-3 pb-3">
              <CartTicket cart={cart} />
            </div>
          </details>
          {voiceNote && (
            <p role="status" className="mb-2 text-sm font-semibold">
              {voiceNote}
            </p>
          )}
          <form
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              send(text);
              if (!voiceNote) spoken.current = false;
            }}
            className="flex gap-2"
          >
            <input
              aria-label="Message Genie"
              value={text}
              onChange={(event) => setText(event.target.value)}
              maxLength={1000}
              placeholder="Tell Genie what you want"
              className="min-w-0 flex-1 rounded-md border border-line px-4 py-3 text-base"
            />
            <VoiceButton disabled={busy} onWords={heard} onNote={setVoiceNote} />
            <Button disabled={busy || !text.trim()} className="disabled:cursor-default">
              Send
            </Button>
          </form>
          {messages.length > 0 && !busy && (
            <button onClick={startOver} className="mt-2 cursor-pointer text-sm text-muted hover:underline">
              Start a new chat and empty the cart
            </button>
          )}
        </div>
        <div ref={end} />
      </main>

      <aside aria-label="Your cart" className="hidden bg-leaf-tint p-6 lg:block">
        <div className="sticky top-6">
          <h2 className="mb-3 font-display text-2xl font-bold">Your cart</h2>
          <CartTicket cart={cart} />
        </div>
      </aside>
    </div>
  );
}

const waitingForYes = (last?: GenieMessage) => Boolean(pendingConfirmation(last));

function CartTicket({ cart }: { cart: Cart }) {
  if (!cart.restaurant) return <p className="text-muted">Nothing here yet. Ask Genie for something.</p>;
  return (
    <Ticket title={cart.restaurant.name} items={cart.items} total={cart.total}>
      <Warnings>{cart.warnings}</Warnings>
      {cart.avoiding.length > 0 && (
        <p className="mt-3 text-sm text-muted">Kept out: {cart.avoiding.join(", ").replaceAll("_", " ")}</p>
      )}
    </Ticket>
  );
}

const summary = ({ items, total }: Cart) => {
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  return count ? `Cart: ${count} ${count === 1 ? "item" : "items"}, ₹${total.toLocaleString("en-IN")}` : "Your cart is empty";
};

/** Our API answers errors as JSON; streaming errors are already plain words. */
function readable(message: string): string {
  try {
    return JSON.parse(message).error.message;
  } catch {
    return message.startsWith("Genie") ? message : "Can't reach Genie. Check your internet and try again.";
  }
}
