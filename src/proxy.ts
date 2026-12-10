import { NextResponse, type NextRequest } from "next/server";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function getExpectedHost(request: NextRequest) {
  const forwardedHost = request.headers.get("x-forwarded-host");
  if (forwardedHost) return forwardedHost.split(",")[0].trim().toLowerCase();
  return String(request.headers.get("host") || "").trim().toLowerCase();
}

/**
 * Global API CSRF Origin/Referer/Fetch-Metadata protection for all state-changing routes.
 */
export function proxy(request: NextRequest) {
  const method = String(request.method || "GET").toUpperCase();
  if (!STATE_CHANGING_METHODS.has(method)) {
    return NextResponse.next();
  }

  const pathname = request.nextUrl?.pathname || "";
  if (pathname.startsWith("/api/cron/")) {
    return NextResponse.next();
  }

  const secFetchSite = String(request.headers.get("sec-fetch-site") || "").toLowerCase();
  if (secFetchSite === "cross-site") {
    return NextResponse.json(
      { ok: false, code: "CSRF_BLOCKED", message: "Cross-site state-changing request rejected." },
      { status: 403 }
    );
  }

  const expectedHost = getExpectedHost(request);
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (expectedHost && originHost !== expectedHost) {
        return NextResponse.json(
          { ok: false, code: "CSRF_ORIGIN_MISMATCH", message: "Cross-origin request rejected." },
          { status: 403 }
        );
      }
    } catch {
      return NextResponse.json(
        { ok: false, code: "CSRF_INVALID_ORIGIN", message: "Invalid Origin header." },
        { status: 403 }
      );
    }
  } else {
    const referer = request.headers.get("referer");
    if (referer) {
      try {
        const refererHost = new URL(referer).host.toLowerCase();
        if (expectedHost && refererHost !== expectedHost) {
          return NextResponse.json(
            { ok: false, code: "CSRF_REFERER_MISMATCH", message: "Cross-origin referer rejected." },
            { status: 403 }
          );
        }
      } catch {
        return NextResponse.json(
          { ok: false, code: "CSRF_INVALID_REFERER", message: "Invalid Referer header." },
          { status: 403 }
        );
      }
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*"],
};
