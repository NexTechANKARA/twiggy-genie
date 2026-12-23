"use client";

import { useState, type FormEvent } from "react";

type Failure = { message: string; fields?: Record<string, string[] | undefined> };

/** Sends JSON to our API. Returns null if it worked, or what to show if it didn't. */
export async function send(url: string, body?: unknown, method = "POST"): Promise<{ data?: Record<string, string>; failure?: Failure }> {
  try {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    const data = await response.json();
    return response.ok ? { data } : { failure: data.error };
  } catch {
    return { failure: { message: "Can't reach Twiggy. Check your internet and try again." } };
  }
}

/**
 * The shared form behaviour: one submit at a time, with an error per field.
 * Give the form method="post", or a click before this script loads would put the password in the URL.
 */
export function useSubmit(url: string, read: (form: FormData) => unknown, done: () => void, method = "POST") {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    const result = await send(url, read(new FormData(form)), method);
    setBusy(false);
    setFailure(result.failure);
    if (!result.failure) return done();
    const wrong = result.failure.fields ?? {};
    [...form.querySelectorAll<HTMLInputElement>("[name]")].find((input) => wrong[input.name])?.focus();
  }

  const errors = failure?.fields ?? {};
  return {
    onSubmit,
    busy,
    errorFor: (name: string) => errors[name]?.[0],
    formError: failure && (Object.keys(errors).length ? "Check the marked fields." : failure.message),
  };
}
