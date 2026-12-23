import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Header } from "@/components/header";
import { currentUser } from "@/lib/session";
import { ConnectAssistant } from "./connect";
import { ProfileForm } from "./form";

export default async function ProfilePage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const host = (await headers()).get("host") ?? "";
  const origin = `${host.startsWith("localhost") ? "http" : "https"}://${host}`;

  return (
    <>
      <Header />
      <main className="mx-auto max-w-xl px-6 py-10">
        <h1 className="font-display text-4xl font-bold">Your profile</h1>
        <p className="mt-1 text-muted">
          {user.email ? `Signed in as ${user.email}.` : "You're using a guest account."}
          <br />
          Genie and every assistant you connect follow these choices.
        </p>
        <ProfileForm user={user} />
        <ConnectAssistant origin={origin} />
      </main>
    </>
  );
}
