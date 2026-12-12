import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { getNextAuthSecret, isJwtExpired } from "@/lib/auth-options";

const backendInternalUrl =
  process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:8000";

export async function POST(req: NextRequest) {
  try {
    const token = await getToken({ req, secret: getNextAuthSecret() });
    const idToken =
      typeof token?.googleIdToken === "string" ? token.googleIdToken : null;

    if (!idToken) {
      return NextResponse.json(
        { detail: "No Google ID token in server session" },
        { status: 401 }
      );
    }

    if (
      isJwtExpired(
        idToken,
        typeof token?.googleIdTokenExp === "number"
          ? token.googleIdTokenExp
          : undefined,
        10
      )
    ) {
      return NextResponse.json(
        { detail: "Google ID token expired. Please sign in again." },
        { status: 401 }
      );
    }

    const upstream = await fetch(`${backendInternalUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id_token: idToken }),
      cache: "no-store",
    });

    const data = await upstream.json().catch(() => ({}));
    const res = NextResponse.json(data, { status: upstream.status });

    const setCookie = upstream.headers.get("set-cookie");
    if (setCookie) {
      res.headers.set("set-cookie", setCookie);
    }
    return res;
  } catch (err) {
    return NextResponse.json(
      {
        detail:
          err instanceof Error ? err.message : "Google token exchange failed",
      },
      { status: 500 }
    );
  }
}
