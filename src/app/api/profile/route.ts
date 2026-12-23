import { api, body } from "@/lib/api";
import { ProfileInput } from "@/lib/inputs";
import { updateProfile } from "@/services/users";

export function PUT(request: Request) {
  return api(request, async (user) => {
    await updateProfile(user, ProfileInput.parse(await body(request)));
    return { ok: true };
  });
}
