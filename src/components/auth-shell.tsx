import type { ReactNode } from "react";
import { DietMark } from "./diet-mark";

/** Log in and sign up: what Genie does on the left, the form on the right. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="lg:grid lg:min-h-screen lg:grid-cols-[5fr_6fr]">
      <aside className="bg-leaf px-6 py-6 text-white sm:px-10 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:justify-between lg:p-14">
        <p className="font-display text-2xl font-bold">Twiggy Genie</p>
        <div className="hidden lg:block">
          <p className="max-w-md font-display text-5xl leading-[1.05] font-bold">Say what you feel like eating.</p>
          <p className="mt-6 max-w-sm text-xl">“Kuch teekha, ₹300 ke andar, moongfali nahi.”</p>
          <div className="ticket mt-6 max-w-sm bg-white p-5 text-ink">
            <p className="flex items-center gap-2 text-lg font-semibold">
              <DietMark type="veg" /> Mysore Masala Dosa
            </p>
            <p className="mt-1 text-muted">Sweet Corner 85, arrives in 19 minutes</p>
            <p className="mt-3 flex justify-between border-t border-dashed border-line pt-3 text-lg font-semibold">
              Total <span>₹272</span>
            </p>
          </div>
        </div>
        <p className="hidden max-w-sm lg:block">Genie always shows you the order and waits for your yes.</p>
      </aside>
      <main className="mx-auto w-full max-w-xl px-6 py-10 sm:px-10 lg:py-14">{children}</main>
    </div>
  );
}
