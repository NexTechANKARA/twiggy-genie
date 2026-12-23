"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Field, FormError } from "@/components/ui";
import { useSubmit } from "@/components/use-submit";

export function LogInForm() {
  const router = useRouter();
  const goHome = () => {
    router.replace("/");
    router.refresh();
  };
  const login = useSubmit("/api/auth/login", (form) => Object.fromEntries(form), goHome);
  const guest = useSubmit("/api/auth/guest", () => ({}), goHome);

  return (
    <>
      <h1 className="font-display text-4xl font-bold">Log in</h1>
      <form method="post" onSubmit={login.onSubmit} noValidate className="mt-6 space-y-4">
        <Field label="Email" name="email" type="email" autoComplete="email" error={login.errorFor("email")} />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          error={login.errorFor("password")}
        />
        <FormError>{login.formError}</FormError>
        <Button disabled={login.busy} className="w-full">
          {login.busy ? "Logging in…" : "Log in"}
        </Button>
      </form>
      <p className="mt-4">
        New here?{" "}
        <Link href="/signup" className="font-semibold text-leaf underline">
          Create an account
        </Link>
      </p>

      <form method="post" onSubmit={guest.onSubmit} className="mt-10 border-t border-line pt-6">
        <h2 className="text-lg font-semibold">Just looking?</h2>
        <p className="mb-3 text-muted">Try it as a vegetarian guest in Bengaluru with a peanut allergy. No sign-up.</p>
        <FormError>{guest.formError}</FormError>
        <Button look="quiet" disabled={guest.busy}>
          {guest.busy ? "Starting…" : "Continue as guest"}
        </Button>
      </form>
    </>
  );
}
