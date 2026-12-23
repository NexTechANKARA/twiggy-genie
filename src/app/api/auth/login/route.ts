import { answer, body, tooMany } from "@/lib/api";
import { LogInInput } from "@/lib/inputs";
import { callerIp, underLimit } from "@/lib/rate-limit";
import { startSession } from "@/lib/session";
import { logIn } from "@/services/users";

export async function POST(request: Request) {
  if (!(await underLimit(`login:${callerIp(request)}`, 10))) return tooMany();
  return answer(request, async () => {
    const { email, password } = LogInInput.parse(await body(request));
    await startSession(await logIn(email, password));
    return { ok: true };
  });
}
