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
  getFreshWsToken: () => Promise<string | null>;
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
  const { status: nextStatus } = useSession();
  const [user, setUser] = useState<UserMe | null>(null);
  const [wsToken, setWsToken] = useState<string | null>(null);
  const [bootstrapped, setBootstrapped] = useState(false);
  const [exchanging, setExchanging] = useState(false);
  const [devLoginEnabled, setDevLoginEnabled] = useState(false);
  const exchangedSessionRef = useRef(false);
  const loading = !bootstrapped || exchanging;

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

  const getFreshWsToken = useCallback(async (): Promise<string | null> => {
    try {
      const ws = await api.getWsToken();
      setWsToken(ws.ws_token);
      return ws.ws_token;
    } catch {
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
        if (mounted) setDevLoginEnabled(false);
      }
      await refreshUser();
      if (mounted) setBootstrapped(true);
    })();
    return () => {
      mounted = false;
    };
  }, [refreshUser]);

  // Exchange NextAuth Google ID token server-side for HttpOnly session cookie
  useEffect(() => {
    if (
      !bootstrapped ||
      nextStatus !== "authenticated" ||
      user !== null ||
      exchangedSessionRef.current
    ) {
      return;
    }
    exchangedSessionRef.current = true;
    setExchanging(true);
    (async () => {
      try {
        const res = await api.googleExchangeServer();
        setUser(res.user);
        setWsToken(res.ws_token);
      } catch (err) {
        if (
          err instanceof ApiError &&
          err.status === 401 &&
          /expired|no google id token/i.test(err.message)
        ) {
          await nextAuthSignOut({ redirect: false });
          exchangedSessionRef.current = false;
          return;
        }
        console.error("Failed to exchange Google session with FastAPI:", err);
      } finally {
        setExchanging(false);
      }
    })();
  }, [bootstrapped, nextStatus, user]);

  const loginWithGoogle = useCallback(async () => {
    exchangedSessionRef.current = false;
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
    exchangedSessionRef.current = false;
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
        getFreshWsToken,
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
