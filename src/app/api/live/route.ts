import { getCurrentUser } from "@/server/auth/current";
import { subscribe } from "@/server/realtime/bus";
import { teacherIdsOf } from "@/server/realtime/worlds";

/** Keeps proxies and mobile networks from closing a quiet connection. */
const HEARTBEAT_MS = 25_000;

/**
 * Server-sent events for the logged-in areas: a `change` event whenever the user's data may have
 * changed (see `src/server/realtime`). The page answers by reloading its data (`LiveRefresh`).
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  const teacherIds = await teacherIdsOf(user);

  const encoder = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream({
    start(controller) {
      let open = true;
      const send = (text: string) => open && controller.enqueue(encoder.encode(text));
      // Reconnect after 5 s when the connection drops.
      send("retry: 5000\n\n");
      const unsubscribe = subscribe(teacherIds, () => send("event: change\ndata: \n\n"));
      const heartbeat = setInterval(() => send(": ping\n\n"), HEARTBEAT_MS);
      stop = () => {
        open = false;
        clearInterval(heartbeat);
        unsubscribe();
      };
      request.signal.addEventListener("abort", () => {
        if (!open) return;
        stop();
        controller.close();
      });
    },
    cancel: () => stop(),
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
