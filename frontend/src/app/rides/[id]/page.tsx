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
  Clock,
  Copy,
  IndianRupee,
  Lock,
  MapPin,
  MessageCircle,
  Send,
  ShieldCheck,
  Sparkles,
  TrainFront,
  UserCheck,
  UserX,
  Wifi,
  WifiOff,
  XCircle,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Message, RideDetail } from "@/lib/types";
import { useAuth } from "@/components/auth-provider";
import { useWebSocket } from "@/hooks/use-ws";
import { SignInCard } from "@/components/dev-login-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  cn,
  formatCountdown,
  formatDateTimeIST,
  formatTimeIST,
  getInitials,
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

export default function RideDetailPage() {
  const params = useParams<{ id: string }>();
  const rideId = Number(params.id);
  const { user, wsToken, refreshUser } = useAuth();

  const [ride, setRide] = useState<RideDetail | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const [showBookingForm, setShowBookingForm] = useState(false);
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [pickupSpotNote, setPickupSpotNote] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmNoShowId, setConfirmNoShowId] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [chatInput, setChatInput] = useState("");
  const [sendingChat, setSendingChat] = useState(false);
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

  // Real-time WebSocket for ride status updates + private ride chat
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

  const { connected: wsConnected, sendJson } = useWebSocket({
    path: Number.isFinite(rideId) ? `/ws/rides/${rideId}` : null,
    token: wsToken,
    onMessage: handleWsMessage,
  });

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

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse" aria-busy="true">
        <div className="h-6 w-28 rounded bg-slate-200" />
        <div className="h-52 rounded-2xl border border-slate-200 bg-white" />
        <div className="h-36 rounded-2xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (!ride) {
    return (
      <div className="space-y-3 py-8 text-center">
        <p className="text-sm font-semibold text-rose-700">
          {error || "Ride not found"}
        </p>
        <Link href="/">
          <Button variant="outline" size="sm">
            Back to Rides
          </Button>
        </Link>
      </div>
    );
  }

  const isOwner = user?.id === ride.creator_id;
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

  const canBookTrigger =
    isOwner &&
    (ride.status === "OPEN" || ride.status === "READY_TO_BOOK") &&
    ride.checked_in_count >= 1;

  const whatsappContacts = activeGroup.filter(
    (p) => p.user_id !== user?.id && Boolean(p.user.phone_whatsapp)
  );

  const currentStepIndex = LIFECYCLE_STEPS.findIndex(
    (s) => s.key === ride.status
  );
  const countdown =
    ride.status !== "COMPLETED" && ride.status !== "CANCELLED"
      ? formatCountdown(ride.departure_time)
      : null;
  const savingsAmount = Math.max(
    0,
    ride.estimated_total_fare - ride.per_person_fare
  );
  const finalSplitFare = completionBanner?.finalFare ?? ride.per_person_fare;
  const finalSplitCount = completionBanner?.count ?? ride.checked_in_count;

  return (
    <div className="space-y-4">
      {/* Back link + Live Indicator */}
      <div className="flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-[#0F766E]"
        >
          <ArrowLeft className="h-4 w-4" />
          All Rides
        </Link>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold",
            wsConnected
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-slate-200 bg-white text-slate-500"
          )}
        >
          {wsConnected ? (
            <>
              <Wifi className="h-3 w-3 text-emerald-600" />
              Live updates on
            </>
          ) : (
            <>
              <WifiOff className="h-3 w-3 text-slate-400" />
              Connecting...
            </>
          )}
        </span>
      </div>

      {/* Compact Ride Lifecycle Stepper */}
      {ride.status !== "CANCELLED" ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5">
          <div className="grid grid-cols-4 gap-1">
            {LIFECYCLE_STEPS.map((step, idx) => {
              const reached = currentStepIndex >= idx;
              const isCurrent = currentStepIndex === idx;
              return (
                <div key={step.key} className="flex flex-col items-center gap-1">
                  <div
                    className={cn(
                      "h-1.5 w-full rounded-full transition-colors",
                      reached ? "bg-[#0F766E]" : "bg-slate-200"
                    )}
                  />
                  <span
                    className={cn(
                      "text-[10px] font-bold uppercase tracking-wide",
                      isCurrent
                        ? "text-[#005C55]"
                        : reached
                        ? "text-slate-700"
                        : "text-slate-400"
                    )}
                  >
                    {step.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800">
          This ride was cancelled by the owner.
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      {/* Completed UPI Split Banner */}
      {(ride.status === "COMPLETED" || completionBanner) && (
        <Card className="border-emerald-300 bg-emerald-50">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-extrabold text-emerald-900">
                <CheckCircle2 className="h-5 w-5 text-emerald-700" />
                Ride Completed — Offline UPI Split
              </div>
              <button
                type="button"
                onClick={() =>
                  copyText(
                    "upi-split",
                    `Kozhikode QuickShare (${ride.origin_hub.name} → ${ride.destination_hub.name}): ₹${finalSplitFare}/person (${finalSplitCount} riders, Est. total ₹${ride.estimated_total_fare})`
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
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
            <div className="font-display tabular-nums text-2xl font-black text-emerald-900">
              ₹{finalSplitFare}{" "}
              <span className="font-sans text-xs font-semibold text-emerald-700">
                per person ({finalSplitCount} checked-in riders)
              </span>
            </div>
            <p className="text-xs text-emerald-800/85">
              Total estimated fare ₹{ride.estimated_total_fare}. Settle directly via GPay / PhonePe / cash.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Main Ride Summary Card */}
      <Card>
        <CardContent className="p-4 space-y-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              <Badge
                variant={
                  ride.status === "BOOKED"
                    ? "emerald"
                    : ride.status === "READY_TO_BOOK"
                    ? "amber"
                    : ride.status === "CANCELLED"
                    ? "rose"
                    : ride.status === "COMPLETED"
                    ? "slate"
                    : "default"
                }
              >
                {ride.status.replaceAll("_", " ")}
              </Badge>
              <Badge variant={ride.vehicle_type === "AUTO_3" ? "amber" : "slate"}>
                <CarFront className="h-3 w-3" />
                {ride.vehicle_type === "AUTO_3"
                  ? "Auto · 3 seats"
                  : "Cab · 4 seats"}
              </Badge>
              {ride.gender_preference === "WOMEN_ONLY" && (
                <Badge variant="pink">
                  <Sparkles className="h-3 w-3" />
                  Women Only
                </Badge>
              )}
            </div>

            <div className="text-right shrink-0">
              <div className="flex items-center justify-end font-display tabular-nums text-xl font-black text-[#005C55]">
                <IndianRupee className="h-4 w-4" />
                {ride.per_person_fare}
                <span className="ml-0.5 font-sans text-xs font-semibold text-slate-500">
                  /person
                </span>
              </div>
              <div className="tabular-nums text-[11px] text-slate-500">
                {ride.seats_filled}/{ride.total_seats} seats · ₹
                {ride.estimated_total_fare} est.
              </div>
              {savingsAmount > 0 && (
                <div className="mt-0.5 text-[10px] font-bold text-emerald-700">
                  Save ₹{savingsAmount} vs solo
                </div>
              )}
            </div>
          </div>

          {/* Route + Landmarks */}
          <div className="rounded-xl border border-slate-200/70 bg-[#F6F8F8] p-3 space-y-2">
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
              <div className="flex-1">
                <div className="text-sm font-bold text-slate-900">
                  {ride.origin_hub.name}
                </div>
                <div className="text-[11px] text-slate-500">
                  {ride.origin_hub.landmark_note}
                </div>
              </div>
            </div>
            <div className="ml-2 border-l-2 border-dashed border-slate-300 h-3" />
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
              <div className="flex-1">
                <div className="text-sm font-bold text-slate-900">
                  {ride.destination_hub.name}
                </div>
                <div className="text-[11px] text-slate-500">
                  {ride.destination_hub.landmark_note}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-bold text-slate-800">
              <Clock className="h-4 w-4 text-[#0F766E]" />
              {formatDateTimeIST(ride.departure_time)}
              {countdown && (
                <span className="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F766E]">
                  {countdown}
                </span>
              )}
            </span>
            {ride.train_or_bus_note && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200/70 bg-amber-50 px-2.5 py-1 font-semibold text-amber-900">
                <TrainFront className="h-3.5 w-3.5" />
                {ride.train_or_bus_note}
              </span>
            )}
          </div>

          {/* Booked Vehicle Details */}
          {(ride.status === "BOOKED" ||
            ride.vehicle_number ||
            ride.pickup_spot_note) && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wide text-emerald-900">
                  Assigned Vehicle &amp; Pickup Spot
                </span>
                <div className="flex items-center gap-2">
                  {ride.vehicle_number && (
                    <button
                      type="button"
                      onClick={() => copyText("veh", ride.vehicle_number!)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                    >
                      {copiedKey === "veh" ? (
                        <>
                          <Check className="h-3 w-3" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy Plate
                        </>
                      )}
                    </button>
                  )}
                  {isOwner && ride.status === "BOOKED" && (
                    <button
                      type="button"
                      onClick={() => setShowBookingForm((v) => !v)}
                      className="text-xs font-bold text-[#0F766E] underline cursor-pointer"
                    >
                      {showBookingForm ? "Hide" : "Edit"}
                    </button>
                  )}
                </div>
              </div>
              <div className="font-display text-base font-extrabold tracking-wide text-slate-900">
                {ride.vehicle_number || "Vehicle number pending..."}
              </div>
              <div className="text-xs text-slate-700">
                {ride.pickup_spot_note ||
                  "Owner will share exact pickup landmark shortly."}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Commuter Action Section */}
      {!user ? (
        <SignInCard onSuccess={loadRide} />
      ) : (
        <div className="space-y-3">
          {/* Non-owner commuter states */}
          {!isOwner &&
            !ride.my_status &&
            ["OPEN", "READY_TO_BOOK"].includes(ride.status) && (
              <Button
                size="lg"
                className="w-full"
                disabled={
                  actionBusy || ride.seats_filled >= ride.total_seats
                }
                onClick={() => runAction(() => api.requestSeat(rideId))}
              >
                {ride.seats_filled >= ride.total_seats
                  ? "Ride Full"
                  : `Request Seat (Est. ₹${Math.ceil(
                      ride.estimated_total_fare / (ride.seats_filled + 1)
                    )})`}
              </Button>
            )}

          {!isOwner && ride.my_status === "REQUESTED" && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs font-semibold text-amber-900">
              Seat request sent! Waiting for {ride.creator.name} to approve.
            </div>
          )}

          {!isOwner && ride.my_status === "DECLINED" && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-semibold text-rose-800">
              Your seat request was declined for this ride.
            </div>
          )}

          {canCheckIn && (
            <Button
              size="lg"
              variant="amber"
              className="w-full font-extrabold shadow-sm"
              disabled={actionBusy}
              onClick={() => runAction(() => api.checkIn(rideId))}
            >
              <MapPin className="h-5 w-5" />
              I&apos;m at Pickup — Check In
            </Button>
          )}

          {!isOwner && ride.my_status === "CHECKED_IN" && (
            <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-bold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              You&apos;re checked in at the pickup hub.
            </div>
          )}

          {/* Owner Controls */}
          {isOwner &&
            ride.status !== "COMPLETED" &&
            ride.status !== "CANCELLED" && (
              <Card className="border-teal-200">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm text-[#005C55]">
                    Owner Controls
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {canBookTrigger && (
                    <Button
                      size="lg"
                      variant="amber"
                      className="w-full font-extrabold"
                      disabled={actionBusy}
                      onClick={handleBookTrigger}
                    >
                      <CarFront className="h-5 w-5" />
                      Everyone Here — Book Cab
                    </Button>
                  )}

                  {(showBookingForm ||
                    (ride.status === "BOOKED" && !ride.vehicle_number)) && (
                    <form
                      onSubmit={handleSaveBookingDetails}
                      className="space-y-2.5 rounded-xl border border-slate-200 bg-[#F6F8F8] p-3"
                    >
                      <div className="text-xs font-bold text-slate-800">
                        Enter Auto / Cab Details for Riders
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="veh-num">
                          Auto / Cab Registration Number
                        </Label>
                        <Input
                          id="veh-num"
                          placeholder="e.g. KL-11-XX-1234"
                          value={vehicleNumber}
                          onChange={(e) => setVehicleNumber(e.target.value)}
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="pickup-spot">Exact Pickup Spot</Label>
                        <Input
                          id="pickup-spot"
                          placeholder="e.g. Parked near Platform 1 prepaid counter"
                          value={pickupSpotNote}
                          onChange={(e) => setPickupSpotNote(e.target.value)}
                          required
                        />
                      </div>
                      <Button
                        type="submit"
                        size="sm"
                        className="w-full"
                        disabled={actionBusy}
                      >
                        Save Vehicle &amp; Pickup Spot
                      </Button>
                    </form>
                  )}

                  {!confirmCancel ? (
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        variant="default"
                        size="sm"
                        disabled={actionBusy}
                        onClick={handleCompleteRide}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Complete Ride
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-rose-700 hover:bg-rose-50 hover:border-rose-300"
                        disabled={actionBusy}
                        onClick={() => setConfirmCancel(true)}
                      >
                        <XCircle className="h-4 w-4" />
                        Cancel Ride
                      </Button>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 space-y-2">
                      <div className="text-xs font-bold text-rose-900">
                        Cancel this ride for all approved commuters?
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={actionBusy}
                          onClick={() => setConfirmCancel(false)}
                        >
                          Keep Ride
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={actionBusy}
                          onClick={() => {
                            setConfirmCancel(false);
                            runAction(() => api.cancelRide(rideId));
                          }}
                        >
                          Confirm Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
        </div>
      )}

      {/* Owner: Pending Seat Requests */}
      {isOwner && pendingRequests.length > 0 && (
        <Card className="border-amber-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-amber-900">
              Pending Seat Requests ({pendingRequests.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {pendingRequests.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-[#F6F8F8] p-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-xs font-extrabold text-amber-900">
                    {getInitials(p.user.name)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900 truncate">
                      <span className="truncate">{p.user.name}</span>
                      {p.user.work_email_verified && (
                        <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F766E]" />
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {p.user.completed_rides} rides completed •{" "}
                      {p.user.no_show_count} no-shows
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    size="sm"
                    variant="default"
                    disabled={actionBusy}
                    onClick={() =>
                      runAction(() =>
                        api.respondParticipant(rideId, p.user_id, "APPROVE")
                      )
                    }
                  >
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actionBusy}
                    onClick={() =>
                      runAction(() =>
                        api.respondParticipant(rideId, p.user_id, "DECLINE")
                      )
                    }
                  >
                    Decline
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Confirmed Co-Commuters */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center justify-between text-sm">
            <span>
              Ride Group ({activeGroup.length}/{ride.total_seats})
            </span>
            <Badge variant="default">
              {ride.checked_in_count} checked in
            </Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {activeGroup.map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-[#F6F8F8] px-3 py-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold",
                    p.status === "CHECKED_IN"
                      ? "bg-[#0F766E] text-white"
                      : "bg-amber-100 text-amber-900"
                  )}
                >
                  {getInitials(p.user.name)}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <span className="truncate">{p.user.name}</span>
                    {p.user.work_email_verified && (
                      <BadgeCheck className="h-4 w-4 shrink-0 text-[#0F766E]" />
                    )}
                    {p.role === "OWNER" && (
                      <Badge variant="slate" className="text-[10px]">
                        Owner
                      </Badge>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {p.user.completed_rides} rides completed
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {p.status === "CHECKED_IN" ? (
                  <Badge variant="emerald">
                    <UserCheck className="h-3 w-3" />
                    At Pickup
                  </Badge>
                ) : (
                  <Badge variant="amber">Approved</Badge>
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
                        className="rounded-lg bg-rose-600 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                      >
                        No-Show
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmNoShowId(null)}
                        className="rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-[10px] font-semibold text-slate-600 cursor-pointer"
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
                      className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-rose-300 hover:text-rose-700 cursor-pointer"
                    >
                      <UserX className="h-3.5 w-3.5" />
                    </button>
                  ))}
              </div>
            </div>
          ))}

          {/* One-Tap WhatsApp Shortcuts (only visible when unlocked) */}
          {ride.chat_unlocked && whatsappContacts.length > 0 && (
            <div className="pt-2 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                WhatsApp Quick Connect
              </div>
              <div className="grid gap-2">
                {whatsappContacts.map((p) => (
                  <a
                    key={p.id}
                    href={whatsappLink(
                      p.user.phone_whatsapp!,
                      `Hi ${p.user.name}, joining the Kozhikode QuickShare ride from ${ride.origin_hub.name} to ${ride.destination_hub.name}.`
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="block"
                  >
                    <Button
                      type="button"
                      size="sm"
                      variant="whatsapp"
                      className="w-full h-10 font-bold"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Message {p.user.name.split(" ")[0]} on WhatsApp
                    </Button>
                  </a>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Private Ride Room (Tier 2 Chat) */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-1.5">
              <MessageCircle className="h-4 w-4 text-[#0F766E]" />
              Private Ride Room
            </span>
            {ride.chat_unlocked ? (
              <Badge variant="emerald">Unlocked</Badge>
            ) : (
              <Badge variant="slate">
                <Lock className="h-3 w-3" />
                Locked
              </Badge>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {!ride.chat_unlocked ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-[#F6F8F8] p-4 text-center text-xs text-slate-500">
              Private ride chat and WhatsApp numbers unlock automatically once your seat request is approved.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="max-h-64 space-y-2.5 overflow-y-auto rounded-xl border border-slate-100 bg-[#F6F8F8] p-3">
                {messages.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-400">
                    Say hi! Coordinate exact exit gate or auto stand spot here.
                  </p>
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
                        <span className="mb-0.5 text-[10px] font-semibold text-slate-500">
                          {isMine ? "You" : m.sender.name} •{" "}
                          {formatTimeIST(m.created_at)}
                        </span>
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

              {/* 1-Tap Quick Reply Chips */}
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
                {QUICK_RIDE_REPLIES.map((reply) => (
                  <button
                    key={reply}
                    type="button"
                    disabled={sendingChat}
                    onClick={() => sendMessageContent(reply)}
                    className="shrink-0 rounded-full border border-slate-200 bg-[#F6F8F8] px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-teal-300 hover:bg-teal-50/50 cursor-pointer"
                  >
                    {reply}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSendChat} className="flex gap-2">
                <Input
                  placeholder="Message ride group..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  maxLength={1000}
                />
                <Button
                  type="submit"
                  size="icon"
                  className="h-12 w-12 shrink-0 rounded-2xl"
                  disabled={!chatInput.trim() || sendingChat}
                  aria-label="Send message"
                >
                  <Send className="h-4 w-4" />
                </Button>
              </form>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

