"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  BadgeCheck,
  Plus,
  Send,
  ShieldCheck,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Hub, Message } from "@/lib/types";
import { useAuth } from "@/components/auth-provider";
import { useWebSocket } from "@/hooks/use-ws";
import { SignInCard } from "@/components/dev-login-card";
import {
  cn,
  CORRIDOR_PRESETS,
  formatShortHubName,
  formatTimeIST,
  getInitials,
} from "@/lib/utils";

const QUICK_CORRIDOR_PROMPTS = [
  "Waiting at pickup for 1 more",
  "Need 2 more for a cab",
  "Splitting an auto in 5 mins",
];

export default function CorridorCommunityPage() {
  const { user, wsToken, getFreshWsToken } = useAuth();
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [originId, setOriginId] = useState<string>("");
  const [destId, setDestId] = useState<string>("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    api.getHubs().then((list) => {
      setHubs(list);
      if (list.length >= 8) {
        setOriginId(String(list[0].id));
        setDestId(String(list[7].id));
      } else if (list.length >= 2) {
        setOriginId(String(list[0].id));
        setDestId(String(list[1].id));
      }
    });
  }, []);

  const validCorridor =
    Boolean(originId) && Boolean(destId) && originId !== destId;

  const loadHistory = useCallback(async () => {
    if (!validCorridor || !user) {
      setMessages([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await api.getCorridorMessages(
        Number(originId),
        Number(destId)
      );
      setMessages(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load corridor chat"
      );
    } finally {
      setLoading(false);
    }
  }, [originId, destId, validCorridor, user]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const handleWsMessage = useCallback((payload: Record<string, unknown>) => {
    if (payload.type === "chat_message" && payload.message) {
      const incoming = payload.message as Message;
      setMessages((prev) =>
        prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
      );
    } else if (payload.type === "error" && typeof payload.detail === "string") {
      setError(payload.detail);
    }
  }, []);

  const { connected, sendJson } = useWebSocket({
    path: validCorridor && user ? `/ws/corridor/${originId}/${destId}` : null,
    token: wsToken,
    getToken: getFreshWsToken,
    onMessage: handleWsMessage,
  });

  const applyPreset = (originMatch: string, destMatch: string) => {
    const o = hubs.find((h) => h.name.includes(originMatch));
    const d = hubs.find((h) => h.name.includes(destMatch));
    if (o && d) {
      setOriginId(String(o.id));
      setDestId(String(d.id));
    }
  };

  const swapHubs = () => {
    setOriginId(destId);
    setDestId(originId);
  };

  const sendMessageContent = async (raw: string) => {
    const content = raw.trim();
    if (!content || !validCorridor || !user) return;
    setChatInput("");
    setError(null);

    if (connected && sendJson({ content })) {
      return;
    }
    try {
      const saved = await api.postCorridorMessage(
        Number(originId),
        Number(destId),
        content
      );
      setMessages((prev) =>
        prev.some((m) => m.id === saved.id) ? prev : [...prev, saved]
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send message");
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendMessageContent(chatInput);
  };

  const originHub = hubs.find((h) => String(h.id) === originId);
  const destHub = hubs.find((h) => String(h.id) === destId);
  const postRideHref = validCorridor
    ? `/rides/new?origin=${originId}&dest=${destId}`
    : "/rides/new";

  return (
    <div className="bg-white">
      {/* 1. Spatial Corridor Pulse Header */}
      <section className="relative w-full overflow-hidden bg-gradient-to-br from-[#00201d] via-[#005c55] to-[#0f766e] px-4 pt-3.5 pb-9 text-white">
        <div className="relative z-10 mb-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2 w-2">
              {connected && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#ffb95f] opacity-75" />
              )}
              <span
                className={cn(
                  "relative inline-flex h-2 w-2 rounded-full",
                  connected ? "bg-[#ffb95f]" : "bg-white/50"
                )}
              />
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#a3faef]">
              Corridors · {connected ? "Live Pulse" : "Connecting"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href={postRideHref}
              aria-label="Post a shared ride"
              className="inline-flex h-8 items-center gap-1 rounded-full bg-white px-2.5 text-[12px] font-bold text-[#191c1d] shadow-md transition-all hover:bg-[#a8ece4] active:scale-95"
            >
              <Plus className="h-3.5 w-3.5 text-[#005c55]" strokeWidth={2.5} />
              <span>Ride</span>
            </Link>

            <Link
              href="/profile"
              aria-label={
                user ? `Commuter profile ${user.name}` : "Sign in to QuickShare"
              }
              className={cn(
                "relative flex h-8 items-center justify-center rounded-full border border-white/30 bg-[#00201d]/60 text-[12px] font-bold text-white backdrop-blur-sm transition-all hover:bg-[#00201d]/80",
                user ? "w-8" : "px-2.5"
              )}
            >
              {user ? (
                <>
                  <span>{getInitials(user.name)}</span>
                  {user.work_email_verified && (
                    <ShieldCheck
                      className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full bg-[#005c55] text-[#a3faef]"
                      aria-label="Verified work email"
                    />
                  )}
                </>
              ) : (
                <span>Sign In</span>
              )}
            </Link>
          </div>
        </div>

        <div className="relative z-10 flex items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display truncate text-[20px] font-bold text-white">
              {originHub ? formatShortHubName(originHub.name) : "Origin"} →{" "}
              {destHub ? formatShortHubName(destHub.name) : "Destination"}
            </h1>
            <p className="mt-0.5 text-[12px] text-[#a3faef]">
              Live public rush-hour chat · {messages.length}{" "}
              {messages.length === 1 ? "update" : "updates"}
            </p>
          </div>
        </div>
      </section>

      {/* 2. Borderless Sheet */}
      <div className="relative z-20 -mt-5 rounded-t-3xl bg-white px-4 pt-3.5">
        <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-[#bdc9c6]/60" />

        {/* Inline From -> To Selector */}
        <div className="mb-3 flex items-center gap-1.5 rounded-full bg-[#f2f4f4] px-3 py-1.5">
          <span className="h-2 w-2 shrink-0 rounded-full bg-[#0f766e]" />
          <select
            id="corr-origin"
            aria-label="From hub"
            value={originId}
            onChange={(e) => setOriginId(e.target.value)}
            className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-[12px] font-semibold text-[#191c1d] focus:outline-none focus:ring-0"
          >
            {hubs.map((h) => (
              <option key={h.id} value={h.id}>
                {formatShortHubName(h.name)}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={swapHubs}
            aria-label="Swap corridor hubs"
            title="Swap corridor direction"
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#005c55] transition-all hover:bg-[#eceeee] active:scale-90"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
          </button>

          <span className="h-2 w-2 shrink-0 rounded-full bg-[#945d00]" />
          <select
            id="corr-dest"
            aria-label="To hub"
            value={destId}
            onChange={(e) => setDestId(e.target.value)}
            className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-[12px] font-semibold text-[#191c1d] focus:outline-none focus:ring-0"
          >
            {hubs.map((h) => (
              <option key={h.id} value={h.id}>
                {formatShortHubName(h.name)}
              </option>
            ))}
          </select>
        </div>

        {/* Underline Corridor Tabs */}
        <div className="no-scrollbar mb-4 flex items-center gap-5 overflow-x-auto border-b border-[#bdc9c6]/40">
          {CORRIDOR_PRESETS.map((preset) => {
            const o = hubs.find((h) => h.name.includes(preset.originMatch));
            const d = hubs.find((h) => h.name.includes(preset.destMatch));
            const active = Boolean(
              o && d && originId === String(o.id) && destId === String(d.id)
            );
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyPreset(preset.originMatch, preset.destMatch)}
                className={cn(
                  "shrink-0 cursor-pointer border-b-2 pb-2.5 text-[12px] transition-all",
                  active
                    ? "border-[#005c55] font-bold text-[#005c55]"
                    : "border-transparent font-medium text-[#3e4947] hover:text-[#191c1d]"
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {!validCorridor && originId && (
          <div className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            Select two different hubs to join a corridor room.
          </div>
        )}

        {error && (
          <div className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        {/* Open Public Rush-Hour Stream */}
        <div className="space-y-3.5">
          {!user ? (
            <div className="py-4">
              <p className="mb-3 text-center text-[13px] text-[#3e4947]">
                Sign in to view and join live rush-hour corridor chat.
              </p>
              <SignInCard onSuccess={loadHistory} />
            </div>
          ) : loading ? (
            <div className="space-y-3 py-6 animate-pulse" aria-busy="true">
              <div className="h-12 w-3/4 rounded-2xl bg-[#f2f4f4]" />
              <div className="ml-auto h-10 w-2/3 rounded-2xl bg-[#eceeee]" />
              <div className="h-12 w-4/5 rounded-2xl bg-[#f2f4f4]" />
            </div>
          ) : messages.length === 0 ? (
            <div className="space-y-1.5 py-10 text-center">
              <p className="text-[14px] font-semibold text-[#191c1d]">
                No messages on this corridor yet
              </p>
              <p className="text-[12px] text-[#3e4947]">
                Example: &ldquo;3 of us at Plat. 1 waiting for 1 more to UL
                CyberPark&rdquo;
              </p>
            </div>
          ) : (
            messages.map((m) => {
              const isMine = m.sender_id === user?.id;
              return (
                <div
                  key={m.id}
                  className={cn(
                    "flex max-w-[88%] flex-col",
                    isMine ? "ml-auto items-end" : "items-start"
                  )}
                >
                  {!isMine && (
                    <div className="mb-1 flex items-center gap-1 px-1">
                      <span className="text-[12px] font-semibold text-[#191c1d]">
                        {m.sender.name}
                      </span>
                      {m.sender.work_email_verified && (
                        <BadgeCheck className="h-3.5 w-3.5 text-[#0f766e]" />
                      )}
                      <span className="text-[12px] text-[#3e4947]">
                        · {formatTimeIST(m.created_at)}
                      </span>
                    </div>
                  )}
                  <div
                    className={cn(
                      "px-3.5 py-2.5 text-[14px] leading-snug",
                      isMine
                        ? "rounded-2xl rounded-tr-sm bg-[#0f766e] text-white"
                        : "rounded-2xl rounded-tl-sm bg-[#f2f4f4] text-[#191c1d]"
                    )}
                  >
                    {m.content}
                  </div>
                  {isMine && (
                    <span className="mt-1 px-1 text-[11px] text-[#3e4947]">
                      You · {formatTimeIST(m.created_at)}
                    </span>
                  )}
                </div>
              );
            })
          )}
          <div ref={chatEndRef} />
        </div>
      </div>

      {/* Floating Composer Docked Above Bottom Nav */}
      {user && (
        <div className="fixed bottom-[64px] left-1/2 z-40 w-full max-w-md -translate-x-1/2 border-t border-[#bdc9c6]/30 bg-white/95 px-4 py-2 backdrop-blur-md">
          <div className="no-scrollbar mb-2 flex gap-1.5 overflow-x-auto">
            {QUICK_CORRIDOR_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={!validCorridor}
                onClick={() => sendMessageContent(prompt)}
                className="shrink-0 cursor-pointer rounded-full bg-[#f2f4f4] px-2.5 py-1 text-[11px] font-semibold text-[#3e4947] transition-all hover:bg-[#eceeee] disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>
          <form onSubmit={handleSend} className="flex items-center gap-2">
            <input
              type="text"
              className="h-10 flex-1 rounded-full border-0 bg-[#f2f4f4] px-4 text-[14px] text-[#191c1d] placeholder:text-[#3e4947] focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
              placeholder="Share pickup spot or seat count..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              disabled={!validCorridor}
              maxLength={1000}
            />
            <button
              aria-label="Send corridor message"
              type="submit"
              disabled={!validCorridor || !chatInput.trim()}
              className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#0f766e] text-white transition-all hover:bg-[#005c55] active:scale-95 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
