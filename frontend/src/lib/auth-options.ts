import type { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";

declare module "next-auth/jwt" {
  interface JWT {
    googleIdToken?: string;
    googleIdTokenExp?: number;
  }
}

const googleClientId = process.env.GOOGLE_CLIENT_ID || "";
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET || "";

export function parseJwtExp(idToken: string): number | undefined {
  try {
    const parts = idToken.split(".");
    if (parts.length !== 3) return undefined;
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8")
    ) as { exp?: unknown };
    return typeof payload.exp === "number" ? payload.exp : undefined;
  } catch {
    return undefined;
  }
}

export function isJwtExpired(
  idToken: string,
  expOverride?: number,
  skewSeconds = 30
): boolean {
  const exp = typeof expOverride === "number" ? expOverride : parseJwtExp(idToken);
  if (typeof exp !== "number") return false;
  return Math.floor(Date.now() / 1000) >= exp - skewSeconds;
}

export function getNextAuthSecret(): string {
  if (process.env.NEXTAUTH_SECRET) {
    return process.env.NEXTAUTH_SECRET;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("NEXTAUTH_SECRET must be set in production.");
  }
  return "dev-nextauth-secret-change-me";
}

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET || (process.env.NODE_ENV !== "production" ? "dev-nextauth-secret-change-me" : undefined),
  session: {
    strategy: "jwt",
    // Google ID tokens expire after ~1 hour; FastAPI's qst_session cookie
    // maintains the longer app session independently after initial exchange.
    maxAge: 60 * 60,
  },
  providers:
    googleClientId && googleClientSecret
      ? [
          GoogleProvider({
            clientId: googleClientId,
            clientSecret: googleClientSecret,
            authorization: {
              params: {
                prompt: "select_account",
                scope: "openid email profile",
              },
            },
          }),
        ]
      : [],
  callbacks: {
    async jwt({ token, account }) {
      if (account?.id_token) {
        token.googleIdToken = account.id_token;
        token.googleIdTokenExp =
          account.expires_at ?? parseJwtExp(account.id_token);
      } else if (
        token.googleIdToken &&
        isJwtExpired(token.googleIdToken, token.googleIdTokenExp)
      ) {
        delete token.googleIdToken;
        delete token.googleIdTokenExp;
      }
      return token;
    },
    async session({ session }) {
      // Never expose raw googleIdToken to client-side JS; exchange happens server-side via /api/auth/exchange.
      return session;
    },
  },
};
