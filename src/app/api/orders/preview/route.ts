import { api } from "@/lib/api";
import { previewOrder } from "@/services/orders";

export function POST(request: Request) {
  return api(request, previewOrder);
}
