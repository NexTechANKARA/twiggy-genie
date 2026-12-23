"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ProfileFields, readProfile } from "@/components/profile-fields";
import { Button, Field, FormError } from "@/components/ui";
import { useSubmit } from "@/components/use-submit";

export function SignUpForm() {
  const router = useRouter();
  const { onSubmit, busy, errorFor, formError } = useSubmit(
    "/api/auth/signup",
    (form) => ({ email: form.get("email"), password: form.get("password"), ...readProfile(form) }),
    () => {
      router.replace("/");
      router.refresh();
    },
  );

  return (
    <>
      <h1 className="font-display text-4xl font-bold">Create your account</h1>
      <p className="mt-1 text-muted">
        Already have one?{" "}
        <Link href="/login" className="font-semibold text-leaf underline">
          Log in
        </Link>
      </p>
      <form method="post" onSubmit={onSubmit} noValidate className="mt-6 space-y-6">
        <div className="space-y-4">
          <Field label="Name" name="name" autoComplete="name" error={errorFor("name")} />
          <Field label="Email" name="email" type="email" autoComplete="email" error={errorFor("email")} />
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete="new-password"
            hint="At least 8 characters"
            error={errorFor("password")}
          />
        </div>
        <ProfileFields errorFor={errorFor} />
        <FormError>{formError}</FormError>
        <Button disabled={busy} className="w-full">
          {busy ? "Creating…" : "Create account"}
        </Button>
      </form>
    </>
  );
}
