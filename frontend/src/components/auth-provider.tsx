"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  SessionProvider,
  signIn as nextAuthSignIn,
  signOut as nextAuthSignOut,
  useSession,
} from "next-auth/react";
import { api, ApiError } from "@/lib/api";
import type { Gender, UserMe } from "@/lib/types";

interface AuthContextValue {
  user: UserMe | null;
  wsToken: string | null;
  loading: boolean;
  devLoginEnabled: boolean;
  googleOAuthConfigured: boolean;
  refreshUser: () => Promise<UserMe | null>;
  loginWithGoogle: () => Promise<void>;
  loginWithDev: (payload: {
    email: string;
    name: string;
    gender?: Gender;
    phone_whatsapp?: string;
    workplace_hub_id?: number | null;
    work_email_verified?: boolean;
  }) => Promise<UserMe>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function AuthStateBridge({
  children,
  googleOAuthConfigured,
}: {
  children: React.ReactNode;
  googleOAuthConfigured: boolean;
}) {
  const { data: nextSession, status: nextStatus } = useSession();
  const [user, setUser] = useState<UserMe | null>(null);
  const [wsToken, setWsToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [devLoginEnabled, setDevLoginEnabled] = useState(true);
  const exchangedTokenRef = useRef<string | null>(null);

  const refreshUser = useCallback(async (): Promise<UserMe | null> => {
    try {
      const me = await api.getMe();
      setUser(me);
      try {
        const ws = await api.getWsToken();
        setWsToken(ws.ws_token);
      } catch {
        // ignore
      }
      return me;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        setWsToken(null);
      }
      return null;
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const health = await api.health();
        if (mounted) setDevLoginEnabled(health.dev_login);
      } catch {
        // default true if backend still booting
      }
      await refreshUser();
      if (mounted) setLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, [refreshUser]);

  // Exchange NextAuth Google ID token with FastAPI for HttpOnly session cookie
  useEffect(() => {
    const idToken = nextSession?.googleIdToken;
    if (
      nextStatus !== "authenticated" ||
      !idToken ||
      user !== null ||
      exchangedTokenRef.current === idToken
    ) {
      return;
    }
    exchangedTokenRef.current = idToken;
    (async () => {
      try {
        const res = await api.googleExchange(idToken);
        setUser(res.user);
        setWsToken(res.ws_token);
      } catch (err) {
        console.error("Failed to exchange Google token with FastAPI:", err);
      }
    })();
  }, [nextSession, nextStatus, user]);

  const loginWithGoogle = useCallback(async () => {
    await nextAuthSignIn("google");
  }, []);

  const loginWithDev = useCallback(
    async (payload: {
      email: string;
      name: string;
      gender?: Gender;
      phone_whatsapp?: string;
      workplace_hub_id?: number | null;
      work_email_verified?: boolean;
    }) => {
      const res = await api.devLogin(payload);
      setUser(res.user);
      setWsToken(res.ws_token);
      return res.user;
    },
    []
  );

  const logout = useCallback(async () => {
    await api.logout();
    setUser(null);
    setWsToken(null);
    if (nextStatus === "authenticated") {
      await nextAuthSignOut({ redirect: false });
    }
  }, [nextStatus]);

  return (
    <AuthContext.Provider
      value={{
        user,
        wsToken,
        loading,
        devLoginEnabled,
        googleOAuthConfigured,
        refreshUser,
        loginWithGoogle,
        loginWithDev,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function AuthProvider({
  children,
  googleOAuthConfigured,
}: {
  children: React.ReactNode;
  googleOAuthConfigured: boolean;
}) {
  return (
    <SessionProvider>
      <AuthStateBridge googleOAuthConfigured={googleOAuthConfigured}>
        {children}
      </AuthStateBridge>
    </SessionProvider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}

