import { api } from "@/lib/api";
import { cancelOrder } from "@/services/orders";

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(request, async (user) => cancelOrder(user, (await params).id));
}
