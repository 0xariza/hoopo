import { hasLocale } from "next-intl";
import { type NextRequest, NextResponse } from "next/server";
import { routing } from "@/i18n/routing";
import { getCurrentUser } from "@/server/auth/current";
import { isStudent, isTeacher } from "@/server/auth/policy";
import { sessionOfCode } from "@/server/live/guest";
import { roomFor, shareLinkSession } from "@/server/live/room";

/**
 * A class share link (PLAN §4). `/j/<code>` is one session's link: the class's own teacher and
 * learners go to their room, anyone else to the guest page (no login, until the class ends).
 * `/j/<classId>` (older links) sends a learner to the class's current or next session; it grants
 * nothing, so the login check (proxy) and the join rule (the page) still apply.
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/j/[id]">) {
  const saved = request.cookies.get("NEXT_LOCALE")?.value;
  const locale = hasLocale(routing.locales, saved) ? saved : routing.defaultLocale;
  const { id } = await params;
  // Behind Caddy, request.url is the container's own address (localhost:3000), not the site.
  const go = (path: string) =>
    NextResponse.redirect(new URL(`/${locale}${path}`, process.env.APP_URL ?? request.url));

  const sessionId = sessionOfCode(id);
  if (sessionId) {
    const user = await getCurrentUser();
    if (user && (isTeacher(user.role) || isStudent(user.role))) {
      const access = await roomFor(user, sessionId);
      if (access.ok || access.error !== "notFound")
        return go(`/${isTeacher(user.role) ? "admin" : "app"}/classroom/${sessionId}`);
    }
    return go(`/g/${id}`);
  }

  const session = await shareLinkSession(id);
  return go(session ? `/app/classroom/${session}` : "/app");
}
