import { api } from "@/lib/api";
import { SearchInput } from "@/lib/inputs";
import { searchRestaurants } from "@/services/search";

const TEXT = ["query", "cuisine", "course", "restaurant_id"];
const LISTS = ["exclude_allergens", "exclude_words"];

/** GET /api/restaurants?query=biryani&max_price=300&veg_only=true&exclude_allergens=peanut,soy */
export function GET(request: Request) {
  return api(request, (user) => {
    const params = [...new URL(request.url).searchParams].map(([key, value]) => {
      if (TEXT.includes(key)) return [key, value];
      if (LISTS.includes(key)) return [key, value.split(",")];
      if (key === "veg_only") return [key, value === "true"];
      return [key, value === "" ? undefined : Number(value)];
    });
    return searchRestaurants(user, SearchInput.parse(Object.fromEntries(params)));
  });
}
