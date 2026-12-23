import { z } from "zod";
import { callerIp, underLimit } from "@/lib/rate-limit";
import { CITIES, DIETS, normalizeAllergens, normalizeCity } from "@/services/rules";
import { createTemporaryUser } from "@/services/users";

const Profile = z.object({
  diet: z.enum(DIETS),
  allergens: z.array(z.string().max(40)).max(20).default([]),
  city: z
    .string()
    .default("Bengaluru")
    .transform((value, ctx) => {
      const city = normalizeCity(value);
      if (!city) {
        ctx.addIssue({ code: "custom", message: `Use one of: ${CITIES.join(", ")}` });
        return z.NEVER;
      }
      return city;
    }),
  budget: z.number().positive().max(1_000_000).transform(Math.floor).nullish(),
});

export async function POST(request: Request) {
  if (!(await underLimit(`eval-token:${callerIp(request)}`, 60))) {
    return Response.json({ error: "Too many requests. Try again in a minute." }, { status: 429 });
  }

  const profile = Profile.safeParse(await request.json().catch(() => null));
  if (!profile.success) {
    return Response.json({ error: "Invalid profile", details: z.prettifyError(profile.error) }, { status: 400 });
  }
  const { diet, allergens, city, budget } = profile.data;
  const token = await createTemporaryUser(
    { diet, allergens: normalizeAllergens(allergens), city, budget: budget ?? null },
    "eval",
  );
  return Response.json({ token });
}
