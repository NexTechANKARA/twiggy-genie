import { api } from "@/lib/api";
import { getMenu } from "@/services/menu";

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(request, async (user) => getMenu(user, (await params).id));
}
