import { z } from "zod";
import { underLimit } from "@/lib/rate-limit";
import { CITIES, DIETS, normalizeAllergens, normalizeCity } from "@/services/rules";
import { createEvalUser } from "@/services/users";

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
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  if (!(await underLimit(`eval-token:${ip}`, 60))) {
    return Response.json({ error: "Too many requests. Try again in a minute." }, { status: 429 });
  }

  const profile = Profile.safeParse(await request.json().catch(() => null));
  if (!profile.success) {
    return Response.json({ error: "Invalid profile", details: z.prettifyError(profile.error) }, { status: 400 });
  }
  const { diet, allergens, city, budget } = profile.data;
  const token = await createEvalUser({ diet, allergens: normalizeAllergens(allergens), city, budget: budget ?? null });
  return Response.json({ token });
}
