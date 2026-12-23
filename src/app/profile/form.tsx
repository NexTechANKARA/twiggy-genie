"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ProfileFields, readProfile } from "@/components/profile-fields";
import { Button, Field, FormError } from "@/components/ui";
import { useSubmit } from "@/components/use-submit";
import type { User } from "@/services/users";

export function ProfileForm({ user }: { user: User }) {
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const { onSubmit, busy, errorFor, formError } = useSubmit(
    "/api/profile",
    readProfile,
    () => {
      setSaved(true);
      router.refresh();
    },
    "PUT",
  );

  return (
    <form method="post" onSubmit={onSubmit} onChange={() => setSaved(false)} noValidate className="mt-6 space-y-6">
      <Field label="Name" name="name" autoComplete="name" defaultValue={user.name ?? ""} error={errorFor("name")} />
      <ProfileFields user={user} errorFor={errorFor} />
      <FormError>{formError}</FormError>
      <div className="flex items-center gap-4">
        <Button disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button>
        <p role="status" className="font-semibold text-leaf">
          {saved && "Changes saved"}
        </p>
      </div>
    </form>
  );
}
