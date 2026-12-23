import { answer, tooMany } from "@/lib/api";
import { callerIp, underLimit } from "@/lib/rate-limit";
import { startSession } from "@/lib/session";
import { createTemporaryUser } from "@/services/users";

/** One click, no form. Everyone gets their own user, so visitors never share a cart. */
export async function POST(request: Request) {
  if (!(await underLimit(`guest:${callerIp(request)}`, 10))) return tooMany();
  return answer(request, async () => {
    const guest = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 } as const;
    await startSession(await createTemporaryUser({ ...guest, allergens: [...guest.allergens] }, "session"));
    return { ok: true };
  });
}
