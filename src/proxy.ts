import { NextResponse, type NextRequest } from "next/server";

// Fast, optimistic check: requests to signed-in areas without a session cookie
// go straight to the login page. The real check (session, role, company) is
// done on the server for every page and action (src/lib/viewer.ts).
const PROTECTED = ["/app", "/admin", "/account", "/provider"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  const hasSession = request.cookies.getAll().some((c) => c.name.endsWith("hcm.session_token"));
  if (!hasSession) return NextResponse.redirect(new URL("/login", request.url));
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
