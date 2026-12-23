import { api } from "@/lib/api";
import { getOrder } from "@/services/orders";

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(request, async (user) => getOrder(user, (await params).id));
}
