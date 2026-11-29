// Optional CORS for browsers (the web preview of the app). Off unless CORS_ORIGINS lists the exact origins.
// The mobile app does not need it, and the API uses bearer tokens (no cookies), so this opens nothing else.
import { NextResponse, type NextRequest } from "next/server";

export function proxy(req: NextRequest) {
  const allowed = (process.env.CORS_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.get("origin");
  if (!origin || !allowed.includes(origin)) return NextResponse.next();
  const cors: Record<string, string> = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,HEAD,OPTIONS",
    "Access-Control-Allow-Headers": "authorization,content-type,upload-offset,range",
    "Access-Control-Expose-Headers": "Upload-Offset,Content-Range,Accept-Ranges",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
  if (req.method === "OPTIONS") return new NextResponse(null, { status: 204, headers: cors });
  const res = NextResponse.next();
  for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
  return res;
}

export const config = { matcher: "/api/:path*" };
