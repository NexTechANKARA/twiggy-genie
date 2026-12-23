import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { currentUser } from "@/lib/session";
import { LogInForm } from "./form";

export default async function LogInPage() {
  if (await currentUser()) redirect("/");
  return (
    <AuthShell>
      <LogInForm />
    </AuthShell>
  );
}
