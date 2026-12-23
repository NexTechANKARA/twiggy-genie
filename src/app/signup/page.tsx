import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { currentUser } from "@/lib/session";
import { SignUpForm } from "./form";

export default async function SignUpPage() {
  if (await currentUser()) redirect("/");
  return (
    <AuthShell>
      <SignUpForm />
    </AuthShell>
  );
}
