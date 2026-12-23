import { answer } from "@/lib/api";
import { endSession, sessionToken } from "@/lib/session";
import { logOut } from "@/services/users";

export function POST(request: Request) {
  return answer(request, async () => {
    const token = await sessionToken();
    if (token) await logOut(token);
    await endSession();
    return { ok: true };
  });
}
