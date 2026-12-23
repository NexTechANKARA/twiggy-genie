import { identify, notSignedIn } from "@/lib/api";
import { getOrder } from "@/services/orders";

export const maxDuration = 300;

const CHECK_MS = 3000;
const CLOSE_AFTER_MS = 240_000; // the platform stops us at 300 s; the browser reconnects by itself

/** Pushes an order to the browser each time its status changes (server-sent events). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const caller = await identify(request);
  if (!caller) return notSignedIn();
  const { id } = await params;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const closeAt = Date.now() + CLOSE_AFTER_MS;
      let sent = "";
      try {
        while (!request.signal.aborted && Date.now() < closeAt) {
          const order = await getOrder(caller.user, id);
          if (order.status !== sent) controller.enqueue(encoder.encode(`data: ${JSON.stringify(order)}\n\n`));
          sent = order.status;
          if (sent === "DELIVERED" || sent === "CANCELLED") break;
          await new Promise((resolve) => setTimeout(resolve, CHECK_MS));
        }
      } catch {
        // Unknown order or lost database: end the stream, and the page keeps what it last showed.
      }
      if (!request.signal.aborted) controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
}
