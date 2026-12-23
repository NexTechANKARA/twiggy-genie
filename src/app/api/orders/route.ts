import { api, body } from "@/lib/api";
import { PlaceOrderInput } from "@/lib/inputs";
import { placeOrder } from "@/services/orders";

export function POST(request: Request) {
  return api(request, async (user) => placeOrder(user, PlaceOrderInput.parse(await body(request)).confirmation_id));
}
