import Link from "next/link";
import { redirect } from "next/navigation";
import { Header } from "@/components/header";
import { currentUser } from "@/lib/session";

export default async function Home() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return (
    <>
      <Header />
      <main className="mx-auto max-w-xl px-6 py-10">
        <h1 className="font-display text-4xl font-bold">Hi {user.name ?? "there"}</h1>
        <p className="mt-2">The Genie chat is being built. You can already order from your own AI assistant.</p>
        <p className="mt-4">
          <Link href="/profile" className="font-semibold text-leaf underline">
            Connect an assistant
          </Link>
        </p>
      </main>
    </>
  );
}
