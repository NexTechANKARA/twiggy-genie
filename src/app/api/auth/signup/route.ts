import { answer, body, tooMany } from "@/lib/api";
import { SignUpInput } from "@/lib/inputs";
import { callerIp, underLimit } from "@/lib/rate-limit";
import { startSession } from "@/lib/session";
import { signUp } from "@/services/users";

export async function POST(request: Request) {
  if (!(await underLimit(`signup:${callerIp(request)}`, 10))) return tooMany();
  return answer(request, async () => {
    await startSession(await signUp(SignUpInput.parse(await body(request))));
    return { ok: true };
  });
}
