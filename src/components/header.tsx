"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { send } from "./use-submit";

export function Header() {
  const router = useRouter();
  async function logOut() {
    await send("/api/auth/logout");
    router.replace("/login");
    router.refresh();
  }
  return (
    <header className="bg-leaf text-white">
      <nav className="mx-auto flex max-w-6xl items-center gap-5 px-5 py-3">
        <Link href="/" className="mr-auto font-display text-xl font-bold">
          Twiggy Genie
        </Link>
        <Link href="/profile" className="hover:underline">
          Profile
        </Link>
        <button onClick={logOut} className="cursor-pointer hover:underline">
          Log out
        </button>
      </nav>
    </header>
  );
}
