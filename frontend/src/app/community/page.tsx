"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpDown,
  MapPin,
  MessageSquareText,
  Plus,
  Send,
  ShieldCheck,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Hub, Message } from "@/lib/types";
import { useAuth } from "@/components/auth-provider";
import { useWebSocket } from "@/hooks/use-ws";
import { SignInCard } from "@/components/dev-login-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { cn, CORRIDOR_PRESETS, formatTimeIST } from "@/lib/utils";

const QUICK_CORRIDOR_PROMPTS = [
  "Waiting at pickup for 1 more",
  "Need 2 more for a cab",
  "Splitting an auto in 5 mins",
];

export default function CorridorCommunityPage() {
  const { user, wsToken } = useAuth();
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
    if (!validCorridor) return;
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
  }, [originId, destId, validCorridor]);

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
    path: validCorridor ? `/ws/corridor/${originId}/${destId}` : null,
    token: wsToken,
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
  const postRideHref =
    validCorridor
      ? `/rides/new?origin=${originId}&dest=${destId}`
      : "/rides/new";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 px-1">
        <div>
          <h1 className="font-display text-xl font-extrabold text-slate-900">
            Corridor Community Feed
          </h1>
          <p className="text-xs text-slate-500">
            Live public rush-hour chat per Kozhikode route.
          </p>
        </div>
        <Link href={postRideHref} className="shrink-0">
          <Button size="sm" variant="amber" className="font-bold">
            <Plus className="h-4 w-4" />
            Post Ride
          </Button>
        </Link>
      </div>

      {/* Corridor Selector */}
      <Card>
        <CardContent className="p-3.5 space-y-3">
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
            {CORRIDOR_PRESETS.map((p) => {
              const o = hubs.find((h) => h.name.includes(p.originMatch));
              const d = hubs.find((h) => h.name.includes(p.destMatch));
              const active =
                o && d && originId === String(o.id) && destId === String(d.id);
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => applyPreset(p.originMatch, p.destMatch)}
                  className={cn(
                    "shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-bold transition cursor-pointer",
                    active
                      ? "border-[#0F766E] bg-[#0F766E] text-white"
                      : "border-teal-200 bg-teal-50/70 text-[#005C55] hover:bg-teal-100/70"
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex-1 space-y-2">
              <div>
                <Label htmlFor="corr-origin" className="sr-only">
                  From Hub
                </Label>
                <div className="relative">
                  <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0F766E]" />
                  <Select
                    id="corr-origin"
                    className="pl-9"
                    value={originId}
                    onChange={(e) => setOriginId(e.target.value)}
                  >
                    {hubs.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              <div>
                <Label htmlFor="corr-dest" className="sr-only">
                  To Hub
                </Label>
                <div className="relative">
                  <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#F59E0B]" />
                  <Select
                    id="corr-dest"
                    className="pl-9"
                    value={destId}
                    onChange={(e) => setDestId(e.target.value)}
                  >
                    {hubs.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={swapHubs}
              className="h-11 w-11 shrink-0 rounded-full"
              title="Swap corridor direction"
              aria-label="Swap corridor hubs"
            >
              <ArrowUpDown className="h-4 w-4 text-[#0F766E]" />
            </Button>
          </div>

          {!validCorridor && originId && (
            <p className="text-xs font-semibold text-rose-700">
              Select two different hubs to join a corridor room.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Live Chat Room */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center justify-between gap-2 text-xs font-bold">
            <span className="flex items-center gap-1.5 truncate text-slate-800">
              <MessageSquareText className="h-4 w-4 shrink-0 text-[#0F766E]" />
              <span className="truncate">{originHub?.name || "Origin"}</span>
              <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
              <span className="truncate">{destHub?.name || "Dest"}</span>
            </span>
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                connected
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : "bg-slate-100 text-slate-500 border border-slate-200"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  connected ? "bg-emerald-600" : "bg-slate-400"
                )}
              />
              {connected ? "Live" : "Offline"}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {error && (
            <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <div className="h-80 space-y-2.5 overflow-y-auto rounded-xl border border-slate-100 bg-[#F6F8F8] p-3">
            {loading ? (
              <div className="py-12 text-center text-xs text-slate-400">
                Loading messages...
              </div>
            ) : messages.length === 0 ? (
              <div className="py-10 text-center space-y-1.5">
                <p className="text-xs font-semibold text-slate-600">
                  No messages on this corridor yet
                </p>
                <p className="text-[11px] text-slate-400">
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
                      "flex flex-col max-w-[85%]",
                      isMine ? "ml-auto items-end" : "items-start"
                    )}
                  >
                    <div className="mb-0.5 flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                      <span>{isMine ? "You" : m.sender.name}</span>
                      {m.sender.work_email_verified && (
                        <ShieldCheck className="h-3 w-3 text-[#0F766E]" />
                      )}
                      <span>• {formatTimeIST(m.created_at)}</span>
                    </div>
                    <div
                      className={cn(
                        "rounded-2xl px-3 py-2 text-xs leading-relaxed",
                        isMine
                          ? "bg-[#0F766E] text-white rounded-br-xs"
                          : "bg-white border border-slate-200 text-slate-900 rounded-bl-xs"
                      )}
                    >
                      {m.content}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          {user ? (
            <div className="space-y-2">
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
                {QUICK_CORRIDOR_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={!validCorridor}
                    onClick={() => sendMessageContent(prompt)}
                    className="shrink-0 rounded-full border border-slate-200 bg-[#F6F8F8] px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-teal-300 hover:bg-teal-50/50 cursor-pointer disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
              <form onSubmit={handleSend} className="flex gap-2">
                <Input
                  placeholder="e.g. 2 of us at Platform 1 heading to Cyberpark..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  disabled={!validCorridor}
                  maxLength={1000}
                />
                <Button
                  type="submit"
                  size="icon"
                  className="h-12 w-12 shrink-0 rounded-2xl"
                  disabled={!validCorridor || !chatInput.trim()}
                  aria-label="Send corridor message"
                >
                  <Send className="h-4 w-4" />
                </Button>
              </form>
            </div>
          ) : (
            <div className="pt-1">
              <SignInCard />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

