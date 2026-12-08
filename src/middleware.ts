import { NextResponse, type NextRequest } from "next/server";
import { bytesToBase64 } from "./secret/base64";
import { contentSecurityPolicy } from "./security/csp";

function nonce(): string {
  return bytesToBase64(crypto.getRandomValues(new Uint8Array(16)));
}

export function middleware(request: NextRequest) {
  const value = nonce();
  const csp = contentSecurityPolicy(value, process.env.NODE_ENV !== "production");
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", value);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  if (request.nextUrl.pathname.startsWith("/s/") || request.nextUrl.pathname.startsWith("/api/")) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icon.svg).*)"],
};
