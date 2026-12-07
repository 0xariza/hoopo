import { hasLocale } from "next-intl";
import createMiddleware from "next-intl/middleware";
import { type NextRequest, NextResponse } from "next/server";
import { routing } from "./i18n/routing";
import { SESSION_COOKIE, sessionCookieOptions } from "./server/auth/constants";
import { RESERVED_SLUGS, teacherPage } from "./server/teachers/teachers";

const intl = createMiddleware(routing);
const PROTECTED = new RegExp(`^/(${routing.locales.join("|")})(/(?:admin|app|owner))(/.*)?$`);
const SLUG = new RegExp(`^/(${routing.locales.join("|")})/([^/]+)/?$`);

export default async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // `localeDetection: false` ignores Accept-Language *and* the cookie, but we do want
  // to remember an explicit choice: unprefixed paths go to the saved locale.
  const prefixed = routing.locales.some(
    (l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`),
  );
  const saved = request.cookies.get("NEXT_LOCALE")?.value;
  if (!prefixed && hasLocale(routing.locales, saved)) {
    const url = request.nextUrl.clone();
    url.pathname = `/${saved}${pathname === "/" ? "" : pathname}`;
    url.search = search;
    return NextResponse.redirect(url);
  }

  const session = request.cookies.get(SESSION_COOKIE)?.value;

  // Optimistic check only (no DB): no cookie → login. Pages and actions do the real check.
  const match = PROTECTED.exec(pathname);
  if (match && !session) {
    const url = request.nextUrl.clone();
    url.pathname = `/${match[1]}/login`;
    url.search = `?next=${encodeURIComponent(match[2] + (match[3] ?? ""))}`;
    return NextResponse.redirect(url);
  }

  // An unknown teacher address must be a real 404. The page can't give one: with Cache Components
  // its shell streams with a 200 before the lookup ends. The catch-all route 404s before streaming.
  const slug = SLUG.exec(pathname);
  if (slug && !RESERVED_SLUGS.has(slug[2]) && !(await teacherPage(slug[2], "en"))) {
    const url = request.nextUrl.clone();
    url.pathname = `/${slug[1]}/_/not-found`;
    // Next turns 127.0.0.1 into "localhost" here, so in production (HOSTNAME=127.0.0.1) it serves
    // the rewrite by calling itself; behind Caddy the URL says https, but the app speaks plain http.
    url.protocol = "http:";
    return NextResponse.rewrite(url);
  }

  const response = intl(request);

  // Keep the cookie's lifetime in step with the sliding session (renewed in the DB on use).
  // Server Components can't set cookies, so this happens here on page loads.
  if (session && request.method === "GET") {
    response.cookies.set(SESSION_COOKIE, session, sessionCookieOptions);
  }
  return response;
}

export const config = {
  // Everything except API routes, share links (/j/*, /b/*), Next internals and files with an extension.
  matcher: ["/((?!api|j/|b/|_next|_vercel|.*\\..*).*)"],
};
