import { answer, body, tooMany } from "@/lib/api";
import { LogInInput } from "@/lib/inputs";
import { callerIp, underLimit } from "@/lib/rate-limit";
import { startSession } from "@/lib/session";
import { RuleError } from "@/services/errors";
import { logIn } from "@/services/users";

export async function POST(request: Request) {
  if (!(await underLimit(`login:${callerIp(request)}`, 10))) return tooMany();
  return answer(request, async () => {
    const { email, password } = LogInInput.parse(await body(request));
    // Also counted per account, so guessing from many addresses is slow too.
    if (!(await underLimit(`login:${email}`, 10))) {
      throw new RuleError("WRONG_LOGIN", "Too many tries for this email. Wait a minute.", "Try again in a minute.");
    }
    await startSession(await logIn(email, password));
    return { ok: true };
  });
}
