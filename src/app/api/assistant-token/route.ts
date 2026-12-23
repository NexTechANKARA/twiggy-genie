import { api } from "@/lib/api";
import { createAssistantToken } from "@/services/users";

export function POST(request: Request) {
  return api(request, async (user) => ({ token: await createAssistantToken(user) }));
}
