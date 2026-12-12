"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  BadgeCheck,
  CarFront,
  Check,
  CheckCircle2,
  Copy,
  Lock,
  LockOpen,
  MapPin,
  MessageCircle,
  Phone,
  PhoneOff,
  Send,
  ShieldCheck,
  UserCheck,
  UserX,
  XCircle,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Message, RideDetail } from "@/lib/types";
import { useAuth } from "@/components/auth-provider";
import { useWebSocket } from "@/hooks/use-ws";
import { SignInCard } from "@/components/dev-login-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  cn,
  formatCountdown,
  formatDateTimeIST,
  formatShortHubName,
  formatTimeIST,
  getInitials,
  isValidPhoneNumber,
  parseUtcDate,
  whatsappLink,
} from "@/lib/utils";

const LIFECYCLE_STEPS = [
  { key: "OPEN", label: "Open" },
  { key: "READY_TO_BOOK", label: "Ready" },
  { key: "BOOKED", label: "Booked" },
  { key: "COMPLETED", label: "Done" },
] as const;

const QUICK_RIDE_REPLIES = [
  "At pickup point now",
  "2 mins away",
  "Boarding now!",
];

const AVATAR_TONES = [
  "bg-[#0f766e] text-white",
  "bg-[#216962] text-white",
  "bg-[#ffddb8] text-[#2a1700]",
  "bg-[#a8ece4] text-[#266d67]",
];

export default function RideDetailPage() {
  const params = useParams<{ id: string }>();
  const rideId = Number(params.id);
  const { user, wsToken, refreshUser, getFreshWsToken } = useAuth();

  const [ride, setRide] = useState<RideDetail | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const [activeTab, setActiveTab] = useState<"group" | "details">("group");
  const [showBookingForm, setShowBookingForm] = useState(false);
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [pickupSpotNote, setPickupSpotNote] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmNoShowId, setConfirmNoShowId] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [chatInput, setChatInput] = useState("");
  const [sendingChat, setSendingChat] = useState(false);
  const [showSharePhoneInput, setShowSharePhoneInput] = useState(false);
  const [sharePhoneDraft, setSharePhoneDraft] = useState("");
  const [completionBanner, setCompletionBanner] = useState<{
    finalFare: number;
    count: number;
  } | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const loadRide = useCallback(async () => {
    if (!Number.isFinite(rideId)) return;
    try {
      const data = await api.getRide(rideId);
      setRide(data);
      setVehicleNumber((prev) => prev || data.vehicle_number || "");
      setPickupSpotNote((prev) => prev || data.pickup_spot_note || "");
      if (data.chat_unlocked) {
        const msgs = await api.getRideMessages(rideId);
        setMessages(msgs);
      } else {
        setMessages([]);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load ride");
    } finally {
      setLoading(false);
    }
  }, [rideId]);

  useEffect(() => {
    loadRide();
  }, [loadRide, user?.id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // clipboard unavailable
    }
  };

  const handleWsMessage = useCallback(
    (payload: Record<string, unknown>) => {
      if (payload.type === "ride_updated") {
        loadRide();
      } else if (payload.type === "chat_message" && payload.message) {
        const incoming = payload.message as Message;
        setMessages((prev) => {
          if (prev.some((m) => m.id === incoming.id)) return prev;
          return [...prev, incoming];
        });
      }
    },
    [loadRide]
  );

  const isActiveRide = Boolean(
    ride && ["OPEN", "READY_TO_BOOK", "BOOKED"].includes(ride.status)
  );

  const { connected: wsConnected, sendJson } = useWebSocket({
    path:
      Number.isFinite(rideId) && user && ride?.chat_unlocked && isActiveRide
        ? `/ws/rides/${rideId}`
        : null,
    token: wsToken,
    getToken: getFreshWsToken,
    onMessage: handleWsMessage,
  });

  useEffect(() => {
    if (!user || ride?.my_status !== "REQUESTED" || !isActiveRide) return;
    const timer = setInterval(() => {
      loadRide();
    }, 6000);
    return () => clearInterval(timer);
  }, [user, ride?.my_status, isActiveRide, loadRide]);

  const runAction = async (fn: () => Promise<unknown>) => {
    setActionBusy(true);
    setError(null);
    try {
      await fn();
      await loadRide();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setActionBusy(false);
    }
  };

  const handleBookTrigger = async () => {
    setActionBusy(true);
    setError(null);
    try {
      const updated = await api.bookRide(rideId);
      setRide(updated);
      setShowBookingForm(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not book ride");
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveBookingDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vehicleNumber.trim() || !pickupSpotNote.trim()) return;
    await runAction(() =>
      api.updateBookingDetails(rideId, {
        vehicle_number: vehicleNumber.trim(),
        pickup_spot_note: pickupSpotNote.trim(),
      })
    );
    setShowBookingForm(false);
  };

  const handleCompleteRide = async () => {
    setActionBusy(true);
    setError(null);
    try {
      const res = await api.completeRide(rideId);
      setRide(res.ride);
      setCompletionBanner({
        finalFare: res.final_per_person_fare,
        count: res.checked_in_participants,
      });
      await refreshUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete ride");
    } finally {
      setActionBusy(false);
    }
  };

  const sendMessageContent = async (raw: string) => {
    const content = raw.trim();
    if (!content || sendingChat) return;
    setChatInput("");

    if (wsConnected && sendJson({ content })) {
      return;
    }
    setSendingChat(true);
    try {
      const saved = await api.postRideMessage(rideId, content);
      setMessages((prev) =>
        prev.some((m) => m.id === saved.id) ? prev : [...prev, saved]
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send message");
    } finally {
      setSendingChat(false);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendMessageContent(chatInput);
  };

  const handleShareNumberToggle = async (share: boolean) => {
    if (share && !user?.phone_whatsapp && !showSharePhoneInput) {
      setSharePhoneDraft("");
      setShowSharePhoneInput(true);
      return;
    }
    if (share && showSharePhoneInput) {
      const cleaned = sharePhoneDraft.trim();
      if (!isValidPhoneNumber(cleaned)) {
        setError("Enter a valid phone number (10 to 15 digits, optional leading +).");
        return;
      }
      await runAction(async () => {
        await api.sharePhoneNumber(rideId, {
          share: true,
          phone_whatsapp: cleaned,
        });
        await refreshUser();
      });
      setShowSharePhoneInput(false);
      return;
    }
    await runAction(() => api.sharePhoneNumber(rideId, { share }));
  };

  if (loading) {
    return (
      <div className="bg-white animate-pulse" aria-busy="true">
        <div className="h-[220px] w-full bg-[#005c55]/90 px-4 pt-4">
          <div className="flex justify-between">
            <div className="h-7 w-24 rounded-full bg-white/20" />
            <div className="h-7 w-32 rounded-full bg-white/20" />
          </div>
          <div className="mt-6 space-y-2">
            <div className="h-5 w-48 rounded bg-white/25" />
            <div className="h-4 w-36 rounded bg-white/15" />
          </div>
          <div className="mt-6 h-11 w-full rounded-full bg-white/25" />
        </div>
        <div className="relative z-20 -mt-5 rounded-t-3xl bg-white px-4 pt-5 space-y-4">
          <div className="mx-auto h-1 w-9 rounded-full bg-[#bdc9c6]/60" />
          <div className="h-24 rounded-2xl bg-[#f2f4f4]" />
          <div className="h-32 rounded-2xl bg-[#f2f4f4]" />
        </div>
      </div>
    );
  }

  if (!ride) {
    return (
      <div className="space-y-4 bg-white">
        <div className="bg-gradient-to-br from-[#00201d] via-[#005c55] to-[#0f766e] px-4 pt-4 pb-10 text-white">
          <Link
            href="/"
            className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-[#00201d]/60 px-3 py-1 text-xs font-semibold text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Rides
          </Link>
        </div>
        <div className="-mt-5 rounded-t-3xl bg-white px-4 py-10 text-center space-y-3">
          <p className="text-sm font-semibold text-[#93000a]">
            {error || "Ride not found"}
          </p>
          <Link
            href="/"
            className="inline-block rounded-full bg-[#0f766e] px-5 py-2 text-xs font-semibold text-white"
          >
            Back to Rides
          </Link>
        </div>
      </div>
    );
  }

  const isOwner = user?.id === ride.creator_id;
  const isAuto = ride.vehicle_type === "AUTO_3";
  const pendingRequests = ride.participants.filter(
    (p) => p.status === "REQUESTED"
  );
  const activeGroup = ride.participants.filter(
    (p) => p.status === "APPROVED" || p.status === "CHECKED_IN"
  );
  const canCheckIn =
    !isOwner &&
    ride.my_status === "APPROVED" &&
    ["OPEN", "READY_TO_BOOK", "BOOKED"].includes(ride.status);

  const canRequestSeat =
    Boolean(user) &&
    !isOwner &&
    !ride.my_status &&
    ["OPEN", "READY_TO_BOOK"].includes(ride.status) &&
    ride.seats_filled < ride.total_seats;

  const canBookTrigger =
    isOwner &&
    (ride.status === "OPEN" || ride.status === "READY_TO_BOOK") &&
    ride.checked_in_count >= 1;

  const currentStepIndex = LIFECYCLE_STEPS.findIndex(
    (s) => s.key === ride.status
  );
  const countdown =
    ride.status !== "COMPLETED" && ride.status !== "CANCELLED"
      ? formatCountdown(ride.departure_time)
      : null;
  const isPastDeparture =
    parseUtcDate(ride.departure_time).getTime() <= Date.now();
  const savingsAmount = Math.max(
    0,
    ride.estimated_total_fare - ride.per_person_fare
  );
  const finalSplitFare = completionBanner?.finalFare ?? ride.per_person_fare;
  const finalSplitCount = completionBanner?.count ?? ride.checked_in_count;
  const myParticipant = ride.participants.find((p) => p.user_id === user?.id);
  const showFloatingComposer = Boolean(
    user && ride.chat_unlocked && isActiveRide && activeTab === "group"
  );

  return (
    <div className="bg-white">
      {/* 1. Spatial Trip Canvas */}
      <section className="relative w-full overflow-hidden bg-gradient-to-br from-[#00201d] via-[#005c55] to-[#0f766e] px-4 pt-3.5 pb-10 text-white">
        {/* Subtle Route Arc */}
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full opacity-35"
          viewBox="0 0 390 230"
          fill="none"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <path
            d="M24 178 C 120 155, 220 90, 366 48"
            stroke="#a3faef"
            strokeWidth="2.5"
            strokeDasharray="5 5"
            strokeLinecap="round"
          />
        </svg>

        {/* Floating Top Controls */}
        <div className="relative z-10 mb-4 flex items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-[#00201d]/60 px-2.5 py-1 text-[12px] font-semibold text-white backdrop-blur-sm transition-all active:scale-95"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>All Rides</span>
          </Link>

          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-[#00201d]/60 px-2.5 py-1 backdrop-blur-sm">
            <span className="relative flex h-2 w-2">
              {wsConnected && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#ffb95f] opacity-75" />
              )}
              <span
                className={cn(
                  "relative inline-flex h-2 w-2 rounded-full",
                  wsConnected ? "bg-[#ffb95f]" : "bg-white/50"
                )}
              />
            </span>
            <span className="text-[12px] font-semibold text-white">
              {ride.vehicle_number
                ? `${ride.vehicle_number} · ${isAuto ? "Auto" : "Cab"}`
                : `${isAuto ? "Auto" : "Cab"} · ${
                    wsConnected ? "Live" : "Syncing"
                  }`}
            </span>
          </div>
        </div>

        {/* Trip Headline + Fare */}
        <div className="relative z-10 mb-3.5 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-[#ffb95f] px-2 py-0.5 text-[11px] font-bold text-[#2a1700]">
                {formatDateTimeIST(ride.departure_time)}
                {countdown ? ` · ${countdown}` : ""}
              </span>
              {ride.gender_preference === "WOMEN_ONLY" && (
                <span className="rounded-full bg-[#ffdad6] px-2 py-0.5 text-[11px] font-semibold text-[#93000a]">
                  Women Only
                </span>
              )}
              {ride.status !== "OPEN" && (
                <span className="rounded-full border border-white/25 bg-white/15 px-2 py-0.5 text-[11px] font-semibold text-white">
                  {ride.status.replaceAll("_", " ")}
                </span>
              )}
            </div>

            <h1 className="font-display text-[20px] font-bold leading-snug text-white">
              {formatShortHubName(ride.origin_hub.name)} →{" "}
              {formatShortHubName(ride.destination_hub.name)}
            </h1>
            <p className="text-[12px] text-[#a3faef]">
              {ride.origin_hub.landmark_note}
              {ride.train_or_bus_note ? ` · ${ride.train_or_bus_note}` : ""}
            </p>
          </div>

          <div className="shrink-0 text-right">
            <span className="font-display tabular-nums text-[20px] font-bold text-white">
              ₹{ride.per_person_fare}
            </span>
            <span className="block text-[12px] text-[#a3faef] tabular-nums">
              {ride.seats_filled}/{ride.total_seats} filled
            </span>
          </div>
        </div>

        {/* Tactile Primary Action in Trip Hero */}
        <div className="relative z-10">
          {!user ? (
            <div className="flex h-11 w-full items-center justify-center rounded-full border border-white/25 bg-[#00201d]/55 text-[13px] font-semibold text-[#a3faef]">
              Sign in below to join or check in
            </div>
          ) : canCheckIn ? (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => runAction(() => api.checkIn(rideId))}
              className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#ffb95f] text-[14px] font-bold text-[#2a1700] shadow-lg transition-all hover:bg-[#ffddb8] active:scale-[0.98] disabled:opacity-60"
            >
              <MapPin className="h-4 w-4" strokeWidth={2.4} />
              <span>
                {actionBusy ? "Checking In..." : "I'm at Pickup — Check In"}
              </span>
            </button>
          ) : !isOwner && ride.my_status === "CHECKED_IN" ? (
            <div className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#a8ece4] text-[14px] font-bold text-[#266d67] shadow-md">
              <CheckCircle2 className="h-4 w-4" strokeWidth={2.4} />
              <span>Checked In at Pickup ✓</span>
            </div>
          ) : canRequestSeat ? (
            isPastDeparture ? (
              <div className="flex h-11 w-full items-center justify-center rounded-full border border-white/20 bg-[#00201d]/60 text-[13px] font-semibold text-[#a3faef]">
                Departure time passed · Closed for requests
              </div>
            ) : (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => runAction(() => api.requestSeat(rideId))}
                className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#ffb95f] text-[14px] font-bold text-[#2a1700] shadow-lg transition-all hover:bg-[#ffddb8] active:scale-[0.98] disabled:opacity-60"
              >
                <span>
                  {actionBusy
                    ? "Requesting Seat..."
                    : `Request Seat · Est. ₹${Math.ceil(
                        ride.estimated_total_fare / (ride.seats_filled + 1)
                      )}`}
                </span>
              </button>
            )
          ) : !isOwner && ride.my_status === "REQUESTED" ? (
            <div className="flex h-11 w-full items-center justify-center rounded-full border border-white/25 bg-[#00201d]/55 text-[13px] font-semibold text-[#ffb95f]">
              Seat Request Sent · Waiting for {ride.creator.name}
            </div>
          ) : canBookTrigger ? (
            <button
              type="button"
              disabled={actionBusy}
              onClick={handleBookTrigger}
              className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#ffb95f] text-[14px] font-bold text-[#2a1700] shadow-lg transition-all hover:bg-[#ffddb8] active:scale-[0.98] disabled:opacity-60"
            >
              <CarFront className="h-4 w-4" strokeWidth={2.3} />
              <span>
                {actionBusy
                  ? "Updating..."
                  : `Everyone Here — Book ${isAuto ? "Auto" : "Cab"}`}
              </span>
            </button>
          ) : ride.status === "COMPLETED" ? (
            <div className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#a8ece4] text-[14px] font-bold text-[#266d67] shadow-md">
              <CheckCircle2 className="h-4 w-4" />
              <span>Ride Completed · ₹{finalSplitFare}/person</span>
            </div>
          ) : ride.status === "CANCELLED" ? (
            <div className="flex h-11 w-full items-center justify-center rounded-full bg-[#ffdad6] text-[13px] font-bold text-[#93000a]">
              This ride was cancelled by the owner
            </div>
          ) : isOwner && ride.status === "BOOKED" ? (
            <div className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#a8ece4] text-[14px] font-bold text-[#266d67]">
              <CarFront className="h-4 w-4" />
              <span>
                {ride.vehicle_number
                  ? `${ride.vehicle_number} Booked`
                  : "Booked — Add Vehicle Plate Below"}
              </span>
            </div>
          ) : null}
        </div>
      </section>

      {/* 2. Borderless Sheet */}
      <div className="relative z-20 -mt-5 rounded-t-3xl bg-white px-4 pt-3.5">
        <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-[#bdc9c6]/60" />

        {/* Underline View Tabs */}
        <div className="mb-3 flex items-center justify-between border-b border-[#bdc9c6]/40">
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setActiveTab("group")}
              className={cn(
                "cursor-pointer border-b-2 pb-2.5 text-[12px] transition-all",
                activeTab === "group"
                  ? "border-[#005c55] font-bold text-[#005c55]"
                  : "border-transparent font-medium text-[#3e4947] hover:text-[#191c1d]"
              )}
            >
              Group &amp; Chat ({activeGroup.length}/{ride.total_seats})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("details")}
              className={cn(
                "cursor-pointer border-b-2 pb-2.5 text-[12px] transition-all",
                activeTab === "details"
                  ? "border-[#005c55] font-bold text-[#005c55]"
                  : "border-transparent font-medium text-[#3e4947] hover:text-[#191c1d]"
              )}
            >
              Pickup &amp; Fare Split
            </button>
          </div>
          <span className="pb-2.5 text-[12px] font-semibold text-[#005c55]">
            {ride.checked_in_count} checked in
          </span>
        </div>

        {error && (
          <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            {error}
          </div>
        )}

        {/* Completed UPI Split Banner */}
        {(ride.status === "COMPLETED" || completionBanner) && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-[#a8ece4]/45 px-3.5 py-3">
            <div>
              <p className="text-[12px] font-bold text-[#00504a]">
                Offline UPI Split · {finalSplitCount} riders
              </p>
              <p className="font-display tabular-nums text-[20px] font-bold text-[#005c55]">
                ₹{finalSplitFare}
                <span className="ml-1 font-sans text-[12px] font-medium text-[#266d67]">
                  /person (Est. ₹{ride.estimated_total_fare} total)
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                copyText(
                  "upi-split",
                  `Kozhikode QuickShare (${ride.origin_hub.name} → ${ride.destination_hub.name}): ₹${finalSplitFare}/person (${finalSplitCount} riders, Est. total ₹${ride.estimated_total_fare})`
                )
              }
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-[#005c55] shadow-xs"
            >
              {copiedKey === "upi-split" ? (
                <>
                  <Check className="h-3 w-3" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Copy Split
                </>
              )}
            </button>
          </div>
        )}

        {!user && (
          <div className="mb-4">
            <SignInCard onSuccess={loadRide} />
          </div>
        )}

        {!isOwner && ride.my_status === "DECLINED" && (
          <div className="mb-3 rounded-2xl bg-[#ffdad6]/70 px-3.5 py-2.5 text-xs font-semibold text-[#93000a]">
            Your seat request was declined for this ride.
          </div>
        )}

        {/* Tab 1: Group & Private Chat */}
        {activeTab === "group" && (
          <div className="space-y-4">
            {/* Owner Pending Seat Requests */}
            {isOwner && pendingRequests.length > 0 && (
              <div className="space-y-2 rounded-2xl bg-[#ffddb8]/40 p-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#653e00]">
                  Pending Seat Requests ({pendingRequests.length})
                </p>
                <div className="divide-y divide-[#945d00]/15">
                  {pendingRequests.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#ffb95f] text-xs font-bold text-[#2a1700]">
                          {getInitials(p.user.name)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1 truncate text-[13px] font-semibold text-[#191c1d]">
                            <span className="truncate">{p.user.name}</span>
                            {p.user.work_email_verified && (
                              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0f766e]" />
                            )}
                          </div>
                          <p className="text-[11px] text-[#3e4947]">
                            {p.user.completed_rides} rides
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() =>
                            runAction(() =>
                              api.respondParticipant(rideId, p.user_id, "APPROVE")
                            )
                          }
                          className="cursor-pointer rounded-full bg-[#0f766e] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#005c55] disabled:opacity-50"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() =>
                            runAction(() =>
                              api.respondParticipant(rideId, p.user_id, "DECLINE")
                            )
                          }
                          className="cursor-pointer rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#3e4947] hover:bg-[#f2f4f4] disabled:opacity-50"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Compact Co-Commuters Strip */}
            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
              {activeGroup.map((p, idx) => {
                const isSelf = p.user_id === user?.id;
                const tone =
                  p.status === "CHECKED_IN"
                    ? AVATAR_TONES[idx % 2]
                    : "bg-[#ffddb8] text-[#2a1700]";
                return (
                  <div
                    key={p.id}
                    className="flex shrink-0 items-center gap-2 rounded-full bg-[#f2f4f4] py-1.5 pl-1.5 pr-3"
                  >
                    <div
                      className={cn(
                        "flex h-8 w-8 items-center justify-center rounded-full text-[12px] font-bold",
                        tone
                      )}
                    >
                      {getInitials(p.user.name)}
                    </div>
                    <div>
                      <div className="flex items-center gap-1">
                        <span className="text-[12px] font-semibold text-[#191c1d]">
                          {p.user.name}
                        </span>
                        {p.user.work_email_verified && (
                          <BadgeCheck className="h-3.5 w-3.5 text-[#0f766e]" />
                        )}
                        {p.status === "CHECKED_IN" && (
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-[#0f766e]"
                            title="At Pickup"
                          />
                        )}
                      </div>
                      <span className="block text-[11px] text-[#3e4947]">
                        {p.role === "OWNER"
                          ? "Owner"
                          : isSelf
                          ? "You"
                          : `${p.user.completed_rides} rides`}{" "}
                        ·{" "}
                        {p.status === "CHECKED_IN" ? (
                          "At Pickup"
                        ) : (
                          <span className="text-[#734700]">Approved</span>
                        )}
                      </span>
                    </div>

                    {isActiveRide &&
                      ride.chat_unlocked &&
                      !isSelf &&
                      p.phone_shared &&
                      p.shared_phone && (
                        <a
                          href={whatsappLink(
                            p.shared_phone,
                            `Hi ${p.user.name}, joining Kozhikode QuickShare (${formatShortHubName(ride.origin_hub.name)} → ${formatShortHubName(ride.destination_hub.name)}).`
                          )}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Message ${p.user.name} on WhatsApp`}
                          className="ml-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-[#a8ece4] text-[#266d67] transition-all hover:brightness-95"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                        </a>
                      )}

                    {isOwner &&
                      p.role !== "OWNER" &&
                      p.status === "APPROVED" &&
                      ride.status !== "COMPLETED" &&
                      ride.status !== "CANCELLED" &&
                      (confirmNoShowId === p.user_id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => {
                              setConfirmNoShowId(null);
                              runAction(() => api.markNoShow(rideId, p.user_id));
                            }}
                            className="cursor-pointer rounded-full bg-[#ba1a1a] px-2 py-0.5 text-[10px] font-bold text-white"
                          >
                            No-Show
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmNoShowId(null)}
                            className="cursor-pointer rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#3e4947]"
                          >
                            Undo
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          title="Mark No-Show"
                          disabled={actionBusy}
                          onClick={() => setConfirmNoShowId(p.user_id)}
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white text-[#3e4947] hover:text-[#ba1a1a]"
                        >
                          <UserX className="h-3.5 w-3.5" />
                        </button>
                      ))}
                  </div>
                );
              })}
            </div>

            {/* Explicit Per-Ride Share Number Opt-In Control */}
            {ride.chat_unlocked && isActiveRide && myParticipant && (
              <div className="space-y-2 rounded-2xl bg-[#f2f4f4] px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[12px] font-semibold text-[#191c1d]">
                      {myParticipant.phone_shared
                        ? "Your number is visible to approved riders"
                        : "Phone number hidden for privacy"}
                    </p>
                    <p className="text-[11px] text-[#3e4947]">
                      {myParticipant.phone_shared
                        ? "Auto-hides when this ride ends"
                        : "Only shown if you tap Share Number"}
                    </p>
                  </div>
                  {myParticipant.phone_shared ? (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleShareNumberToggle(false)}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-white px-3 py-1.5 text-[11px] font-semibold text-[#ba1a1a] shadow-xs hover:bg-[#ffdad6]/50 disabled:opacity-50"
                    >
                      <PhoneOff className="h-3 w-3" />
                      <span>Hide Number</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleShareNumberToggle(true)}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[#0f766e] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#005c55] disabled:opacity-50"
                    >
                      <Phone className="h-3 w-3" />
                      <span>Share Number</span>
                    </button>
                  )}
                </div>

                {showSharePhoneInput && !myParticipant.phone_shared && (
                  <div className="flex items-center gap-2 pt-1">
                    <Input
                      type="tel"
                      placeholder="+91 98765 43210"
                      value={sharePhoneDraft}
                      onChange={(e) => setSharePhoneDraft(e.target.value)}
                      className="h-9 flex-1 rounded-xl border-0 bg-white text-[13px]"
                    />
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleShareNumberToggle(true)}
                      className="cursor-pointer rounded-full bg-[#0f766e] px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                    >
                      Save &amp; Share
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSharePhoneInput(false)}
                      className="cursor-pointer rounded-full bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#3e4947]"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Owner Vehicle & Trip Controls (Inline, Borderless) */}
            {isOwner &&
              ride.status !== "COMPLETED" &&
              ride.status !== "CANCELLED" && (
                <div className="space-y-2.5 border-t border-[#bdc9c6]/40 pt-3">
                  {(showBookingForm ||
                    (ride.status === "BOOKED" && !ride.vehicle_number)) && (
                    <form
                      onSubmit={handleSaveBookingDetails}
                      className="space-y-2.5 rounded-2xl bg-[#f2f4f4] p-3"
                    >
                      <p className="text-[12px] font-bold text-[#191c1d]">
                        Auto / Cab Details for Riders
                      </p>
                      <div className="space-y-1">
                        <Label htmlFor="veh-num" className="text-[11px]">
                          Registration Number
                        </Label>
                        <Input
                          id="veh-num"
                          placeholder="e.g. KL-11-BG-4821"
                          value={vehicleNumber}
                          onChange={(e) => setVehicleNumber(e.target.value)}
                          className="h-10 rounded-xl border-0 bg-white"
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="pickup-spot" className="text-[11px]">
                          Exact Pickup Spot
                        </Label>
                        <Input
                          id="pickup-spot"
                          placeholder="e.g. Parked near Platform 1 prepaid counter"
                          value={pickupSpotNote}
                          onChange={(e) => setPickupSpotNote(e.target.value)}
                          className="h-10 rounded-xl border-0 bg-white"
                          required
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={actionBusy}
                        className="w-full cursor-pointer rounded-full bg-[#0f766e] py-2 text-[12px] font-semibold text-white hover:bg-[#005c55] disabled:opacity-50"
                      >
                        Save Vehicle &amp; Pickup Spot
                      </button>
                    </form>
                  )}

                  {!confirmCancel ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleCompleteRide}
                        className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#0f766e] px-3 py-2 text-[12px] font-semibold text-white hover:bg-[#005c55] disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Complete Ride
                      </button>
                      {ride.status === "BOOKED" && (
                        <button
                          type="button"
                          onClick={() => setShowBookingForm((v) => !v)}
                          className="cursor-pointer rounded-full bg-[#f2f4f4] px-3 py-2 text-[12px] font-semibold text-[#191c1d] hover:bg-[#eceeee]"
                        >
                          {showBookingForm ? "Hide Plate" : "Edit Plate"}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => setConfirmCancel(true)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#f2f4f4] px-3 py-2 text-[12px] font-semibold text-[#ba1a1a] hover:bg-[#ffdad6]/60 disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#ffdad6]/70 px-3 py-2.5">
                      <span className="text-[12px] font-semibold text-[#93000a]">
                        Cancel ride for everyone?
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmCancel(false)}
                          className="cursor-pointer rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-[#191c1d]"
                        >
                          Keep
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => {
                            setConfirmCancel(false);
                            runAction(() => api.cancelRide(rideId));
                          }}
                          className="cursor-pointer rounded-full bg-[#ba1a1a] px-3 py-1 text-[11px] font-semibold text-white"
                        >
                          Confirm Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

            {/* Open Private Ride Chat Stream */}
            <div className="space-y-3 border-t border-[#bdc9c6]/40 pt-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#3e4947]">
                  {ride.chat_unlocked ? (
                    <LockOpen className="h-3.5 w-3.5 text-[#005c55]" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 text-[#3e4947]" />
                  )}
                  Private Ride Room
                </span>
                <span className="text-[11px] text-[#3e4947]">
                  {ride.chat_unlocked
                    ? "Approved group chat"
                    : "Unlocks on approval"}
                </span>
              </div>

              {!ride.chat_unlocked ? (
                <div className="rounded-2xl bg-[#f2f4f4] px-4 py-6 text-center text-[12px] text-[#3e4947]">
                  Private ride chat unlocks automatically once your seat request
                  is approved. Phone numbers stay hidden unless you click Share
                  Number.
                </div>
              ) : (
                <div className="space-y-3">
                  {messages.length === 0 ? (
                    <p className="py-4 text-center text-[12px] text-[#3e4947]">
                      Say hi! Coordinate exact exit gate or auto stand spot here.
                    </p>
                  ) : (
                    messages.map((m) => {
                      const isMine = m.sender_id === user?.id;
                      return (
                        <div
                          key={m.id}
                          className={cn(
                            "flex max-w-[85%] flex-col",
                            isMine ? "ml-auto items-end" : "items-start"
                          )}
                        >
                          {!isMine && (
                            <span className="mb-1 ml-1 text-[11px] font-medium text-[#3e4947]">
                              {m.sender.name} · {formatTimeIST(m.created_at)}
                            </span>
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
                            <span className="mr-1 mt-1 text-[11px] text-[#3e4947]">
                              {formatTimeIST(m.created_at)}
                            </span>
                          )}
                        </div>
                      );
                    })
                  )}
                  <div ref={chatEndRef} />

                  {/* 1-Tap Quick Reply Chips */}
                  {isActiveRide ? (
                    <div className="no-scrollbar flex gap-1.5 overflow-x-auto pt-1">
                      {QUICK_RIDE_REPLIES.map((reply) => (
                        <button
                          key={reply}
                          type="button"
                          disabled={sendingChat}
                          onClick={() => sendMessageContent(reply)}
                          className="shrink-0 cursor-pointer rounded-full bg-[#f2f4f4] px-3 py-1 text-[11px] font-semibold text-[#3e4947] transition-all hover:bg-[#eceeee]"
                        >
                          {reply}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-xl bg-[#f2f4f4] px-3 py-2 text-center text-[11px] font-medium text-[#3e4947]">
                      Private ride chat is closed because this trip has ended.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Pickup & Fare Split */}
        {activeTab === "details" && (
          <div className="divide-y divide-[#bdc9c6]/40">
            {ride.status !== "CANCELLED" && (
              <div className="pb-3.5 pt-1">
                <span className="mb-2 block text-[11px] font-semibold uppercase text-[#3e4947]">
                  Trip Stage
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {LIFECYCLE_STEPS.map((step, idx) => {
                    const reached = currentStepIndex >= idx;
                    const isCurrent = currentStepIndex === idx;
                    return (
                      <div
                        key={step.key}
                        className="flex flex-col items-center gap-1"
                      >
                        <div
                          className={cn(
                            "h-1.5 w-full rounded-full",
                            reached ? "bg-[#0f766e]" : "bg-[#eceeee]"
                          )}
                        />
                        <span
                          className={cn(
                            "text-[10px] font-bold uppercase tracking-wide",
                            isCurrent
                              ? "text-[#005c55]"
                              : reached
                              ? "text-[#191c1d]"
                              : "text-[#3e4947]/60"
                          )}
                        >
                          {step.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2.5 py-3.5">
              <span className="block text-[11px] font-semibold uppercase text-[#3e4947]">
                Pickup &amp; Drop Landmarks
              </span>
              <div className="space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-[#0f766e]" />
                  <div>
                    <p className="text-[14px] font-semibold text-[#191c1d]">
                      {ride.origin_hub.name}
                    </p>
                    <p className="text-[12px] text-[#3e4947]">
                      {ride.origin_hub.landmark_note}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-[#945d00]" />
                  <div>
                    <p className="text-[14px] font-semibold text-[#191c1d]">
                      {ride.destination_hub.name}
                    </p>
                    <p className="text-[12px] text-[#3e4947]">
                      {ride.destination_hub.landmark_note}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 py-3.5">
              <div>
                <p className="text-[14px] font-semibold text-[#191c1d]">
                  {ride.vehicle_number
                    ? `Vehicle · ${ride.vehicle_number}`
                    : isAuto
                    ? "3-seater Auto"
                    : "4-seater Cab"}
                </p>
                <p className="text-[12px] text-[#3e4947]">
                  Est. ₹{ride.estimated_total_fare} total
                  {savingsAmount > 0 ? ` · Save ₹${savingsAmount} vs solo` : ""}
                </p>
                {ride.pickup_spot_note && (
                  <p className="mt-0.5 text-[12px] font-medium text-[#005c55]">
                    Pickup: {ride.pickup_spot_note}
                  </p>
                )}
              </div>

              <div className="shrink-0 text-right">
                <span className="font-display tabular-nums text-[18px] font-bold text-[#005c55]">
                  ₹{ride.per_person_fare} /seat
                </span>
                {ride.vehicle_number && (
                  <button
                    type="button"
                    onClick={() => copyText("veh", ride.vehicle_number!)}
                    className="mt-1 flex items-center justify-end gap-1 text-[11px] font-semibold text-[#005c55] cursor-pointer ml-auto"
                  >
                    {copiedKey === "veh" ? (
                      <>
                        <Check className="h-3 w-3" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy plate
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {ride.status === "BOOKED" && (
              <div className="py-3.5 flex items-center gap-2 text-[12px] font-medium text-[#005c55]">
                <UserCheck className="h-4 w-4 shrink-0" />
                <span>
                  Vehicle is booked — meet co-commuters at the pickup spot and
                  settle via UPI after arrival.
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Floating Chat Composer Docked Above Bottom Nav */}
      {showFloatingComposer && (
        <div className="fixed bottom-[64px] left-1/2 z-40 w-full max-w-md -translate-x-1/2 border-t border-[#bdc9c6]/30 bg-white/95 px-4 py-2 backdrop-blur-md">
          <form onSubmit={handleSendChat} className="flex items-center gap-2">
            <input
              autoComplete="off"
              className="h-10 flex-1 rounded-full border-0 bg-[#f2f4f4] px-4 text-[14px] text-[#191c1d] placeholder:text-[#3e4947] focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
              placeholder="Message ride group..."
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              maxLength={1000}
            />
            <button
              aria-label="Send message"
              className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#0f766e] text-white transition-all hover:bg-[#005c55] active:scale-95 disabled:opacity-50"
              type="submit"
              disabled={!chatInput.trim() || sendingChat}
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
