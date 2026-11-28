import { NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest) {
  const token = request.cookies.get("token")?.value;
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/auth") || pathname.startsWith("/api/dreamteam") || pathname.startsWith("/api/od") || pathname.startsWith("/api/staff-orders") || pathname === "/dreamteam.html" || pathname === "/dreamteam" || pathname === "/dreamteam2.html" || pathname === "/dreamteam2" || pathname === "/od.html" || pathname === "/od" || pathname === "/order") {
    return NextResponse.next();
  }
    return NextResponse.next();
  }

  if (!token && pathname !== "/login") {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  if (token && pathname === "/login") {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/auth).*)"],
};
