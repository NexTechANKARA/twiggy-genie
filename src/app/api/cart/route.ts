import { api, body } from "@/lib/api";
import { AddToCartInput } from "@/lib/inputs";
import { addToCart, getCart } from "@/services/cart";

export function GET(request: Request) {
  return api(request, (user) => getCart(user));
}

export function POST(request: Request) {
  return api(request, async (user) => addToCart(user, AddToCartInput.parse(await body(request))));
}
