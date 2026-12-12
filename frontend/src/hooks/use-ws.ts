"use client";

import { useEffect, useRef, useState } from "react";

export function getWsBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_WS_URL) {
    return process.env.NEXT_PUBLIC_WS_URL.replace(/\/$/, "");
  }
  if (typeof window !== "undefined") {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.hostname}:8000`;
  }
  return "ws://localhost:8000";
}

interface UseWsOptions {
  path: string | null;
  token?: string | null;
  getToken?: () => Promise<string | null>;
  onMessage: (data: Record<string, unknown>) => void;
}

export function useWebSocket({
  path,
  token,
  getToken,
  onMessage,
}: UseWsOptions) {
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const onMessageRef = useRef(onMessage);
  const getTokenRef = useRef(getToken);
  onMessageRef.current = onMessage;
  getTokenRef.current = getToken;

  useEffect(() => {
    if (!path || (!token && !getTokenRef.current)) return;

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = async () => {
      if (cancelled) return;
      const activeToken = getTokenRef.current
        ? await getTokenRef.current()
        : token;
      if (cancelled || !activeToken) return;

      const base = getWsBaseUrl();
      const ws = new WebSocket(`${base}${path}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        // Send scoped short-lived WS token in the first frame instead of URL query strings.
        ws.send(JSON.stringify({ type: "auth", token: activeToken }));
        setConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);
          onMessageRef.current(parsed);
        } catch {
          // ignore invalid json
        }
      };

      ws.onclose = () => {
        if (!cancelled) {
          setConnected(false);
          reconnectTimer = setTimeout(connect, 2500);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
      setConnected(false);
    };
  }, [path, token]);

  const sendJson = (payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
      return true;
    }
    return false;
  };

  return { connected, sendJson };
}
