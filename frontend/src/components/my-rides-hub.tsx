"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Compass,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { api } from "@/lib/api";
import type {
  GenderPreference,
  Hub,
  Ride,
  VehicleType,
} from "@/lib/types";
import { useAuth } from "@/components/auth-provider";
import { SignInCard } from "@/components/dev-login-card";
import {
  cn,
  CORRIDOR_PRESETS,
  formatCountdown,
  formatDateTimeIST,
  formatShortHubName,
  formatTimePartsIST,
  getInitials,
  getISTDateTimeInputOffset,
  getTomorrowMorningISTDateTimeInput,
  parseISTDateTimeInput,
  parseUtcDate,
  toISTDateTimeInput,
} from "@/lib/utils";

type HubTab = "active" | "past" | "post";
type RoleFilter = "ALL" | "HOSTED" | "JOINED";

const FARE_PRESETS: Record<VehicleType, number[]> = {
  AUTO_3: [150, 210, 240, 300],
  CAB_4: [240, 320, 400, 480],
};

const AVATAR_TONES = [
  "bg-[#a8ece4] text-[#266d67]",
  "bg-[#e6e8e8] text-[#191c1d]",
  "bg-[#ffddb8] text-[#2a1700]",
  "bg-[#9cf2e8] text-[#00201d]",
];

const ACTIVE_RIDE_STATUSES = new Set(["OPEN", "READY_TO_BOOK", "BOOKED"]);
const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

function isRideActive(ride: Ride, nowMs: number): boolean {
  if (!ACTIVE_RIDE_STATUSES.has(ride.status)) return false;
  if (ride.my_status === "DECLINED" || ride.my_status === "NO_SHOW") {
    return false;
  }
  const depMs = parseUtcDate(ride.departure_time).getTime();
  return !Number.isFinite(depMs) || depMs >= nowMs - FOUR_HOURS_MS;
}

function getUrgencyBadge(iso: string): {
  label: string;
  soon: boolean;
} | null {
  const diffMs = parseUtcDate(iso).getTime() - Date.now();
  if (!Number.isFinite(diffMs)) return null;
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < -30) return null;
  if (diffMin <= 0) return { label: "Now", soon: true };
  if (diffMin <= 25) return { label: `${diffMin}m`, soon: true };
  const label = formatCountdown(iso);
  return label ? { label: label.replace(/^In\s+/, ""), soon: false } : null;
}

export function MyRidesHub({
  initialTab = "active",
}: {
  initialTab?: HubTab;
}) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [activeTab, setActiveTab] = useState<HubTab>(initialTab);
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("ALL");

  const [hubs, setHubs] = useState<Hub[]>([]);
  const [myRides, setMyRides] = useState<Ride[]>([]);
  const [ridesLoading, setRidesLoading] = useState(false);
  const [ridesError, setRidesError] = useState<string | null>(null);
  const [checkingInId, setCheckingInId] = useState<number | null>(null);

  // Post Ride composer state
  const [originHubId, setOriginHubId] = useState<string>("");
  const [destHubId, setDestHubId] = useState<string>("");
  const [departureLocal, setDepartureLocal] = useState<string>(() =>
    getISTDateTimeInputOffset(20)
  );
  const [minDepartureLocal, setMinDepartureLocal] = useState<string>("");
  const [activeTimePreset, setActiveTimePreset] = useState<string>("20m");
  const [vehicleType, setVehicleType] = useState<VehicleType>("AUTO_3");
  const [estimatedFare, setEstimatedFare] = useState<string>("240");
  const [fareTouched, setFareTouched] = useState(false);
  const [trainNote, setTrainNote] = useState<string>("");
  const [womenOnly, setWomenOnly] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    if (tabParam === "active" || tabParam === "past" || tabParam === "post") {
      setActiveTab(tabParam);
    }
  }, []);

  useEffect(() => {
    setMinDepartureLocal(toISTDateTimeInput(new Date()));
  }, []);

  useEffect(() => {
    api
      .getHubs()
      .then((list) => {
        setHubs(list);
        const params =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search)
            : null;
        const qOrigin = params?.get("origin");
        const qDest = params?.get("dest");

        if (qOrigin && list.some((h) => String(h.id) === qOrigin)) {
          setOriginHubId(qOrigin);
        } else if (list.length >= 1) {
          setOriginHubId((prev) => prev || String(list[0].id));
        }

        if (qDest && list.some((h) => String(h.id) === qDest)) {
          setDestHubId(qDest);
        } else if (
          user?.workplace_hub_id &&
          list.some((h) => h.id === user.workplace_hub_id)
        ) {
          setDestHubId((prev) => prev || String(user.workplace_hub_id));
        } else if (list.length >= 8) {
          setDestHubId((prev) => prev || String(list[7].id));
        } else if (list.length >= 2) {
          setDestHubId((prev) => prev || String(list[1].id));
        }
      })
      .catch((err) =>
        setRidesError(err instanceof Error ? err.message : "Failed to load hubs")
      );
  }, [user?.workplace_hub_id]);

  const fetchMyRides = useCallback(async () => {
    if (!user) {
      setMyRides([]);
      return;
    }
    setRidesLoading(true);
    setRidesError(null);
    try {
      const data = await api.listRides({ mine: true });
      setMyRides(data);
    } catch (err) {
      setRidesError(
        err instanceof Error ? err.message : "Failed to load your rides"
      );
    } finally {
      setRidesLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchMyRides();
  }, [fetchMyRides]);

  const { activeRides, pastRides } = useMemo(() => {
    const nowMs = Date.now();
    const active: Ride[] = [];
    const past: Ride[] = [];
    for (const ride of myRides) {
      if (isRideActive(ride, nowMs)) {
        active.push(ride);
      } else {
        past.push(ride);
      }
    }
    active.sort(
      (a, b) =>
        parseUtcDate(a.departure_time).getTime() -
        parseUtcDate(b.departure_time).getTime()
    );
    past.sort(
      (a, b) =>
        parseUtcDate(b.departure_time).getTime() -
        parseUtcDate(a.departure_time).getTime()
    );
    return { activeRides: active, pastRides: past };
  }, [myRides]);

  const filteredList = useMemo(() => {
    const source = activeTab === "past" ? pastRides : activeRides;
    if (roleFilter === "ALL") return source;
    if (roleFilter === "HOSTED") {
      return source.filter((r) => r.my_role === "OWNER");
    }
    return source.filter((r) => r.my_role !== "OWNER");
  }, [activeTab, activeRides, pastRides, roleFilter]);

  const handleCheckIn = async (rideId: number) => {
    setCheckingInId(rideId);
    setRidesError(null);
    try {
      await api.checkIn(rideId);
      await fetchMyRides();
    } catch (err) {
      setRidesError(
        err instanceof Error ? err.message : "Could not check in right now"
      );
    } finally {
      setCheckingInId(null);
    }
  };

  const handleRepeatRide = (ride: Ride) => {
    setOriginHubId(String(ride.origin_hub_id));
    setDestHubId(String(ride.destination_hub_id));
    setVehicleType(ride.vehicle_type);
    setEstimatedFare(String(ride.estimated_total_fare));
    setFareTouched(true);
    setTrainNote(ride.train_or_bus_note || "");
    setWomenOnly(
      ride.gender_preference === "WOMEN_ONLY" && user?.gender === "FEMALE"
    );
    setDepartureLocal(getISTDateTimeInputOffset(20));
    setActiveTimePreset("20m");
    setFormError(null);
    setActiveTab("post");
  };

  // Post Ride helpers
  const totalSeats = vehicleType === "AUTO_3" ? 3 : 4;
  const numericFare = Math.max(0, Number(estimatedFare) || 0);
  const perSeatFull = Math.ceil(numericFare / totalSeats);
  const canChooseWomenOnly = user?.gender === "FEMALE";

  const originHub = useMemo(
    () => hubs.find((h) => String(h.id) === originHubId),
    [hubs, originHubId]
  );
  const destHub = useMemo(
    () => hubs.find((h) => String(h.id) === destHubId),
    [hubs, destHubId]
  );

  const fareSplits = useMemo(() => {
    if (numericFare <= 0) return [];
    return Array.from({ length: totalSeats }, (_, idx) => {
      const count = idx + 1;
      return { count, perPerson: Math.ceil(numericFare / count) };
    });
  }, [numericFare, totalSeats]);

  const previewTimeLabel = useMemo(() => {
    const parsed = parseISTDateTimeInput(departureLocal);
    if (Number.isNaN(parsed.getTime())) return "Select time";
    return formatDateTimeIST(parsed.toISOString());
  }, [departureLocal]);

  const applyPreset = (originMatch: string, destMatch: string) => {
    const o = hubs.find((h) => h.name.includes(originMatch));
    const d = hubs.find((h) => h.name.includes(destMatch));
    if (o && d) {
      setOriginHubId(String(o.id));
      setDestHubId(String(d.id));
      setFormError(null);
    }
  };

  const swapHubs = () => {
    setOriginHubId(destHubId);
    setDestHubId(originHubId);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!originHubId || !destHubId) return;
    if (originHubId === destHubId) {
      setFormError("Origin and destination hubs must be different.");
      return;
    }
    if (numericFare < 20 || numericFare > 5000) {
      setFormError(
        "Please enter an estimated total fare between ₹20 and ₹5,000."
      );
      return;
    }
    const parsedDeparture = parseISTDateTimeInput(departureLocal);
    if (Number.isNaN(parsedDeparture.getTime())) {
      setFormError("Please enter a valid departure date and time.");
      return;
    }
    if (parsedDeparture.getTime() < Date.now() - 60_000) {
      setFormError("Departure time must be in the future.");
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const isoTime = parsedDeparture.toISOString();
      const genderPref: GenderPreference = womenOnly ? "WOMEN_ONLY" : "ANY";
      const created = await api.createRide({
        origin_hub_id: Number(originHubId),
        destination_hub_id: Number(destHubId),
        departure_time: isoTime,
        train_or_bus_note: trainNote.trim() || undefined,
        vehicle_type: vehicleType,
        estimated_total_fare: Math.round(numericFare),
        gender_preference: genderPref,
      });
      router.push(`/rides/${created.id}`);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to publish ride"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const totalTracked = user ? user.completed_rides + user.no_show_count : 0;
  const reliabilityPct =
    totalTracked > 0 && user
      ? Math.round((user.completed_rides / totalTracked) * 100)
      : null;

  return (
    <div className="bg-white">
      {/* 1. Spatial Teal Header */}
      <section className="relative w-full overflow-hidden bg-gradient-to-br from-[#00201d] via-[#005c55] to-[#0f766e] px-4 pt-3.5 pb-9 text-white">
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
          viewBox="0 0 390 175"
          fill="none"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <path
            d="M24 140 C 120 120, 230 60, 366 42"
            stroke="#a3faef"
            strokeWidth="2.5"
            strokeDasharray="5 5"
            strokeLinecap="round"
          />
        </svg>

        <div className="relative z-10 mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#ffb95f] opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[#ffb95f]" />
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#a3faef]">
              {activeTab === "post"
                ? "Post a Shared Ride"
                : "My Rides · Kozhikode"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {activeTab === "post" ? (
              <span className="rounded-full border border-white/20 bg-[#00201d]/60 px-2.5 py-0.5 text-[11px] font-medium text-white">
                Auto-checked in
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab("post")}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-white px-2.5 text-[12px] font-bold text-[#191c1d] shadow-md transition-all hover:bg-[#a8ece4] active:scale-95"
              >
                <Plus className="h-3.5 w-3.5 text-[#005c55]" strokeWidth={2.5} />
                <span>Post Ride</span>
              </button>
            )}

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

        {activeTab === "post" ? (
          <div className="relative z-10 flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="font-display truncate text-[20px] font-bold text-white">
                {originHub ? formatShortHubName(originHub.name) : "Origin"} →{" "}
                {destHub ? formatShortHubName(destHub.name) : "Destination"}
              </p>
              <p className="mt-0.5 text-[12px] text-[#a3faef]">
                {previewTimeLabel} ·{" "}
                {vehicleType === "AUTO_3" ? "Auto (3 seats)" : "Cab (4 seats)"}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <span className="font-display tabular-nums text-[20px] font-bold text-[#ffb95f]">
                ₹{perSeatFull}
              </span>
              <span className="block text-[11px] text-[#a3faef]">per seat</span>
            </div>
          </div>
        ) : (
          <div className="relative z-10 space-y-1.5">
            <h1 className="font-display text-[22px] font-bold leading-tight text-white">
              Your Trips
            </h1>
            <div className="flex items-center gap-3 text-[12px]">
              <span className="font-semibold text-[#ffb95f] tabular-nums">
                {activeRides.length} Active
              </span>
              <span className="h-3 w-px bg-white/25" />
              <span className="text-[#a3faef] tabular-nums">
                {user ? user.completed_rides : 0} Completed
              </span>
              <span className="h-3 w-px bg-white/25" />
              <span className="text-[#a3faef] tabular-nums">
                {reliabilityPct !== null ? `${reliabilityPct}% On-Time` : "New"}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* 2. Seamless White Sheet */}
      <div className="relative z-20 -mt-5 rounded-t-3xl bg-white px-4 pt-3.5">
        <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-[#bdc9c6]/60" />

        {/* Clubbed Section Tabs: Active | Past | + Post Ride */}
        <div className="flex items-center justify-between gap-2 border-b border-[#bdc9c6]/40">
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setActiveTab("active")}
              className={cn(
                "shrink-0 cursor-pointer border-b-2 pb-2.5 text-[13px] transition-all",
                activeTab === "active"
                  ? "border-[#005c55] font-bold text-[#005c55]"
                  : "border-transparent font-medium text-[#3e4947] hover:text-[#191c1d]"
              )}
            >
              Active ({user ? activeRides.length : 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("past")}
              className={cn(
                "shrink-0 cursor-pointer border-b-2 pb-2.5 text-[13px] transition-all",
                activeTab === "past"
                  ? "border-[#005c55] font-bold text-[#005c55]"
                  : "border-transparent font-medium text-[#3e4947] hover:text-[#191c1d]"
              )}
            >
              Past ({user ? pastRides.length : 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("post")}
              className={cn(
                "inline-flex shrink-0 cursor-pointer items-center gap-1 border-b-2 pb-2.5 text-[13px] transition-all",
                activeTab === "post"
                  ? "border-[#005c55] font-bold text-[#005c55]"
                  : "border-transparent font-medium text-[#3e4947] hover:text-[#191c1d]"
              )}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Post Ride</span>
            </button>
          </div>

          {activeTab !== "post" && user && (
            <button
              type="button"
              onClick={fetchMyRides}
              aria-label="Refresh my rides"
              className="mb-1.5 flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#f2f4f4] text-[#005c55] transition-all hover:bg-[#a8ece4]/50 active:scale-95"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", ridesLoading && "animate-spin")}
              />
            </button>
          )}
        </div>

        {/* Auth Loading / Sign In Gate */}
        {authLoading ? (
          <div className="space-y-4 py-5 animate-pulse" aria-busy="true">
            <div className="h-14 rounded-2xl bg-[#f2f4f4]" />
            <div className="h-14 rounded-2xl bg-[#f2f4f4]" />
            <div className="h-14 rounded-2xl bg-[#f2f4f4]" />
          </div>
        ) : !user ? (
          <div className="space-y-3 py-4">
            <p className="text-[12px] text-[#3e4947]">
              {activeTab === "post"
                ? "Sign in first so riders can see your reliability badge."
                : "Sign in to view your active & past rides or post a shared ride."}
            </p>
            <SignInCard onSuccess={fetchMyRides} />
          </div>
        ) : activeTab === "post" ? (
          /* TAB 3: POST A SHARED RIDE FORM */
          <form
            onSubmit={handleSubmit}
            className="divide-y divide-[#bdc9c6]/40 pt-3.5"
          >
            {/* Route Selector Row */}
            <div className="space-y-2.5 pb-4">
              <span className="block text-[11px] font-semibold uppercase text-[#3e4947]">
                Corridor
              </span>

              {hubs.length > 0 && (
                <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
                  {CORRIDOR_PRESETS.map((p) => {
                    const o = hubs.find((h) => h.name.includes(p.originMatch));
                    const d = hubs.find((h) => h.name.includes(p.destMatch));
                    const active =
                      o &&
                      d &&
                      originHubId === String(o.id) &&
                      destHubId === String(d.id);
                    return (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => applyPreset(p.originMatch, p.destMatch)}
                        className={cn(
                          "shrink-0 cursor-pointer rounded-full px-3 py-1 text-[11px] font-semibold transition-all",
                          active
                            ? "bg-[#0f766e] text-white"
                            : "bg-[#f2f4f4] text-[#3e4947] hover:bg-[#eceeee]"
                        )}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center gap-1.5 rounded-2xl bg-[#f2f4f4] px-3 py-2">
                <span className="h-2 w-2 shrink-0 rounded-full bg-[#0f766e]" />
                <select
                  id="origin"
                  aria-label="Origin hub"
                  value={originHubId}
                  onChange={(e) => setOriginHubId(e.target.value)}
                  required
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
                  aria-label="Swap origin and destination"
                  title="Swap origin and destination"
                  className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#005c55] transition-all hover:bg-[#eceeee] active:scale-90"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                </button>

                <span className="h-2 w-2 shrink-0 rounded-full bg-[#945d00]" />
                <select
                  id="destination"
                  aria-label="Destination hub"
                  value={destHubId}
                  onChange={(e) => setDestHubId(e.target.value)}
                  required
                  className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-[12px] font-semibold text-[#191c1d] focus:outline-none focus:ring-0"
                >
                  {hubs.map((h) => (
                    <option key={h.id} value={h.id}>
                      {formatShortHubName(h.name)}
                    </option>
                  ))}
                </select>
              </div>

              {(originHub?.landmark_note || destHub?.landmark_note) && (
                <p className="truncate px-1 text-[11px] text-[#3e4947]">
                  {originHub?.landmark_note || ""}
                  {originHub?.landmark_note && destHub?.landmark_note
                    ? " → "
                    : ""}
                  {destHub?.landmark_note || ""}
                </p>
              )}
            </div>

            {/* Departure Time Quick Chips */}
            <div className="space-y-2.5 py-4">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="departure"
                  className="text-[11px] font-semibold uppercase text-[#3e4947]"
                >
                  Departure (IST)
                </label>
                <span className="text-[12px] font-semibold text-[#005c55]">
                  {previewTimeLabel}
                </span>
              </div>

              <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
                {[
                  {
                    id: "10m",
                    label: "In 10 min",
                    fn: () => getISTDateTimeInputOffset(10),
                  },
                  {
                    id: "20m",
                    label: "In 20 min",
                    fn: () => getISTDateTimeInputOffset(20),
                  },
                  {
                    id: "45m",
                    label: "In 45 min",
                    fn: () => getISTDateTimeInputOffset(45),
                  },
                  {
                    id: "tmrw",
                    label: "Tomorrow 8:30 AM",
                    fn: () => getTomorrowMorningISTDateTimeInput(8, 30),
                  },
                ].map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => {
                      setDepartureLocal(chip.fn());
                      setActiveTimePreset(chip.id);
                    }}
                    className={cn(
                      "shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 text-[12px] transition-all",
                      activeTimePreset === chip.id
                        ? "bg-[#191c1d] font-semibold text-white"
                        : "bg-[#f2f4f4] font-medium text-[#3e4947] hover:bg-[#eceeee]"
                    )}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              <input
                id="departure"
                type="datetime-local"
                min={minDepartureLocal || undefined}
                value={departureLocal}
                onChange={(e) => {
                  setDepartureLocal(e.target.value);
                  setActiveTimePreset("custom");
                }}
                required
                className="h-11 w-full rounded-xl border-0 bg-[#f2f4f4] px-3.5 text-[13px] font-medium text-[#191c1d] focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
              />
            </div>

            {/* Vehicle & Fare Split Row */}
            <div className="space-y-3 py-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase text-[#3e4947]">
                  Vehicle &amp; Total Fare
                </span>
                <div className="inline-flex rounded-full bg-[#f2f4f4] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setVehicleType("AUTO_3");
                      if (!fareTouched) setEstimatedFare("240");
                    }}
                    className={cn(
                      "cursor-pointer rounded-full px-3 py-1 text-[12px] transition-all",
                      vehicleType === "AUTO_3"
                        ? "bg-[#0f766e] font-semibold text-white"
                        : "font-medium text-[#3e4947]"
                    )}
                  >
                    Auto (3)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVehicleType("CAB_4");
                      if (!fareTouched) setEstimatedFare("320");
                    }}
                    className={cn(
                      "cursor-pointer rounded-full px-3 py-1 text-[12px] transition-all",
                      vehicleType === "CAB_4"
                        ? "bg-[#0f766e] font-semibold text-white"
                        : "font-medium text-[#3e4947]"
                    )}
                  >
                    Cab (4)
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#f2f4f4] px-3.5 py-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-[18px] font-bold text-[#3e4947]">
                    ₹
                  </span>
                  <input
                    id="fare"
                    aria-label="Estimated total fare"
                    type="number"
                    min={20}
                    max={5000}
                    value={estimatedFare}
                    onChange={(e) => {
                      setEstimatedFare(e.target.value);
                      setFareTouched(true);
                    }}
                    required
                    className="w-20 border-0 bg-transparent p-0 font-display tabular-nums text-[18px] font-bold text-[#191c1d] focus:outline-none focus:ring-0"
                  />
                </div>

                {fareSplits.length > 0 && (
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {fareSplits.slice(1).map((s) => {
                      const isFull = s.count === totalSeats;
                      return (
                        <span
                          key={s.count}
                          className={cn(
                            "rounded-full px-2.5 py-1 tabular-nums text-[11px]",
                            isFull
                              ? "bg-[#a8ece4] font-semibold text-[#266d67]"
                              : "bg-white font-medium text-[#3e4947]"
                          )}
                        >
                          {s.count}p: ₹{s.perPerson}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {FARE_PRESETS[vehicleType].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => {
                      setEstimatedFare(String(amt));
                      setFareTouched(true);
                    }}
                    className={cn(
                      "cursor-pointer rounded-full px-2.5 py-1 tabular-nums text-[11px] font-semibold transition-all",
                      Number(estimatedFare) === amt
                        ? "bg-[#191c1d] text-white"
                        : "bg-[#f2f4f4] text-[#3e4947] hover:bg-[#eceeee]"
                    )}
                  >
                    ₹{amt}
                  </button>
                ))}
              </div>
            </div>

            {/* Optional Note + WhatsApp + Women Only Toggle */}
            <div className="space-y-3 py-4">
              <input
                id="train-note"
                aria-label="Pickup landmark or train note"
                className="h-11 w-full rounded-xl border-0 bg-[#f2f4f4] px-3.5 text-[14px] text-[#191c1d] placeholder:text-[#3e4947] focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
                placeholder="Pickup landmark or train note (e.g. Malabar Exp.)"
                value={trainNote}
                onChange={(e) => setTrainNote(e.target.value)}
                maxLength={200}
              />

              <p className="px-1 text-[11px] text-[#3e4947]">
                Privacy: only your name is visible. Your WhatsApp number stays hidden unless you click Share Number inside an approved ride.
              </p>

              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Sparkles className="h-4 w-4 shrink-0 text-[#ba1a1a]" />
                    <div>
                      <p className="text-[14px] font-semibold text-[#191c1d]">
                        Women Only Ride
                      </p>
                      <p className="text-[12px] text-[#3e4947]">
                        Verified female commuters only
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={womenOnly}
                    aria-label="Women Only Ride"
                    disabled={!canChooseWomenOnly}
                    onClick={() => setWomenOnly((v) => !v)}
                    className={cn(
                      "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                      womenOnly ? "bg-[#0f766e]" : "bg-[#bdc9c6]"
                    )}
                  >
                    <span
                      className={cn(
                        "inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform",
                        womenOnly ? "translate-x-5" : "translate-x-0.5"
                      )}
                    />
                  </button>
                </div>

                {!canChooseWomenOnly && (
                  <div className="flex items-center gap-1.5 pl-6 text-[11px] text-[#93000a]">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Set gender to Female in{" "}
                      <Link href="/profile" className="font-semibold underline">
                        Profile
                      </Link>{" "}
                      to enable Women-Only rides.
                    </span>
                  </div>
                )}
              </div>
            </div>

            {formError && (
              <div className="py-3">
                <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {formError}
                </div>
              </div>
            )}

            {/* Primary CTA */}
            <div className="pt-4 pb-2">
              <button
                type="submit"
                disabled={submitting}
                className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#0f766e] text-[14px] font-semibold text-white shadow-md transition-all hover:bg-[#005c55] active:scale-[0.98] disabled:opacity-60"
              >
                <span>
                  {submitting
                    ? "Publishing Ride..."
                    : "Publish Ride & Check In"}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </form>
        ) : (
          /* TAB 1 & 2: ACTIVE / PAST RIDES TIMELINE */
          <div>
            {/* Role Filter Chips */}
            <div className="flex items-center gap-2 py-3">
              {(
                [
                  { key: "ALL", label: "All" },
                  { key: "HOSTED", label: "Hosted" },
                  { key: "JOINED", label: "Joined" },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setRoleFilter(chip.key)}
                  className={cn(
                    "cursor-pointer rounded-full px-3 py-1 text-[12px] transition-all",
                    roleFilter === chip.key
                      ? "bg-[#191c1d] font-semibold text-white"
                      : "bg-[#f2f4f4] font-medium text-[#3e4947] hover:bg-[#eceeee]"
                  )}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {ridesError && (
              <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                {ridesError}
              </div>
            )}

            {ridesLoading ? (
              <div
                className="divide-y divide-[#bdc9c6]/40"
                aria-busy="true"
                aria-label="Loading your rides"
              >
                {[1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-3.5 py-4 animate-pulse"
                  >
                    <div className="w-16 shrink-0 space-y-1.5 pt-0.5">
                      <div className="h-5 w-11 rounded bg-[#eceeee]" />
                      <div className="h-3 w-12 rounded bg-[#f2f4f4]" />
                    </div>
                    <div className="flex-1 space-y-2.5">
                      <div className="h-4 w-44 rounded bg-[#eceeee]" />
                      <div className="h-3 w-36 rounded bg-[#f2f4f4]" />
                      <div className="flex justify-between pt-1">
                        <div className="h-6 w-24 rounded-full bg-[#eceeee]" />
                        <div className="h-7 w-20 rounded-full bg-[#eceeee]" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredList.length === 0 ? (
              <div className="space-y-3 py-10 text-center">
                <p className="text-[14px] font-semibold text-[#191c1d]">
                  {activeTab === "active"
                    ? roleFilter === "ALL"
                      ? "No active rides right now"
                      : `No active ${roleFilter.toLowerCase()} rides`
                    : roleFilter === "ALL"
                    ? "No past rides yet"
                    : `No past ${roleFilter.toLowerCase()} rides`}
                </p>
                <p className="text-[13px] text-[#3e4947]">
                  {activeTab === "active"
                    ? "Explore open Kozhikode departures or post your own shared auto or cab."
                    : "Completed and cancelled trips will appear here with your final fare split."}
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <Link
                    href="/"
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#a8ece4] px-4 py-1.5 text-[12px] font-semibold text-[#266d67] transition-all hover:brightness-95"
                  >
                    <Compass className="h-3.5 w-3.5" />
                    <span>Explore Rides</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => setActiveTab("post")}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#0f766e] px-4 py-1.5 text-[12px] font-semibold text-white transition-all hover:bg-[#005c55]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Post a Ride</span>
                  </button>
                </div>
              </div>
            ) : (
              <section className="divide-y divide-[#bdc9c6]/40">
                {filteredList.map((ride) =>
                  activeTab === "active" ? (
                    <ActiveRideRow
                      key={ride.id}
                      ride={ride}
                      checkingIn={checkingInId === ride.id}
                      onCheckIn={() => handleCheckIn(ride.id)}
                    />
                  ) : (
                    <PastRideRow
                      key={ride.id}
                      ride={ride}
                      onRepeat={() => handleRepeatRide(ride)}
                    />
                  )
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ActiveRideRow({
  ride,
  checkingIn,
  onCheckIn,
}: {
  ride: Ride;
  checkingIn: boolean;
  onCheckIn: () => void;
}) {
  const isOwner = ride.my_role === "OWNER";
  const isAuto = ride.vehicle_type === "AUTO_3";
  const timeParts = formatTimePartsIST(ride.departure_time);
  const urgency = getUrgencyBadge(ride.departure_time);
  const canCheckIn =
    !isOwner &&
    ride.my_status === "APPROVED" &&
    ACTIVE_RIDE_STATUSES.has(ride.status);

  const sublineParts = [
    isOwner ? "Hosting" : ride.status === "BOOKED" ? "Booked" : "Joined",
    isAuto ? "Auto" : "Cab",
    ride.vehicle_number || `${ride.seats_filled}/${ride.total_seats} seats`,
    ride.pickup_spot_note || ride.origin_hub.landmark_note || null,
  ].filter(Boolean);

  const avatarTone = AVATAR_TONES[ride.creator.id % AVATAR_TONES.length];

  return (
    <article className="-mx-4 flex items-start gap-3 px-4 py-4 transition-colors hover:bg-[#f2f4f4]/50">
      {/* Left Time Rail */}
      <Link
        href={`/rides/${ride.id}`}
        className="flex w-16 shrink-0 flex-col items-start pt-0.5"
      >
        <span className="font-display tabular-nums text-[17px] font-bold leading-none text-[#191c1d]">
          {timeParts.time}
        </span>
        <span className="mt-0.5 text-[11px] font-medium text-[#3e4947]">
          {timeParts.period}
          {timeParts.dayPrefix ? ` · ${timeParts.dayPrefix}` : ""}
        </span>
        {urgency && (
          <span
            className={cn(
              "mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold",
              urgency.soon ? "text-[#734700]" : "text-[#005c55]"
            )}
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                urgency.soon ? "bg-[#ffb95f]" : "bg-[#0f766e]"
              )}
            />
            {urgency.label}
          </span>
        )}
      </Link>

      {/* Right Content */}
      <div className="min-w-0 flex-1 space-y-2">
        <Link
          href={`/rides/${ride.id}`}
          className="flex items-start justify-between gap-2"
        >
          <div className="min-w-0">
            <p className="text-[14px] font-semibold leading-snug text-[#191c1d]">
              {formatShortHubName(ride.origin_hub.name)}
              <span className="mx-1 text-[#005c55]">→</span>
              {formatShortHubName(ride.destination_hub.name)}
            </p>
            <p className="mt-0.5 truncate text-[12px] font-medium text-[#3e4947]">
              {sublineParts.join(" · ")}
            </p>
          </div>

          <div className="shrink-0 text-right">
            <span className="font-display tabular-nums text-[18px] font-bold leading-none text-[#005c55]">
              ₹{ride.per_person_fare}
            </span>
            <span className="mt-0.5 block tabular-nums text-[11px] font-medium text-[#3e4947]">
              {ride.checked_in_count}/{ride.seats_filled} checked in
            </span>
          </div>
        </Link>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {!isOwner && (
              <div className="flex items-center gap-1.5 min-w-0">
                <div
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                    avatarTone
                  )}
                >
                  {getInitials(ride.creator.name)}
                </div>
                <span className="truncate text-[12px] font-medium text-[#191c1d]">
                  {ride.creator.name}
                </span>
                {ride.creator.work_email_verified && (
                  <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#0f766e]" />
                )}
              </div>
            )}

            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                isOwner
                  ? "bg-[#f2f4f4] text-[#191c1d]"
                  : ride.my_status === "REQUESTED"
                  ? "bg-[#ffddb8] text-[#653e00]"
                  : "bg-[#a8ece4] text-[#266d67]"
              )}
            >
              {isOwner
                ? "Host"
                : ride.my_status === "CHECKED_IN"
                ? "Checked In ✓"
                : ride.my_status === "REQUESTED"
                ? "Requested"
                : "Approved"}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {canCheckIn && (
              <button
                type="button"
                disabled={checkingIn}
                onClick={onCheckIn}
                className="cursor-pointer rounded-full bg-[#ffb95f] px-3 py-1.5 text-[12px] font-bold text-[#2a1700] transition-all hover:bg-[#ffddb8] active:scale-95 disabled:opacity-60"
              >
                {checkingIn ? "Checking..." : "Check In"}
              </button>
            )}

            <Link
              href={`/rides/${ride.id}`}
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-semibold transition-all active:scale-95",
                isOwner
                  ? "bg-[#0f766e] text-white hover:bg-[#005c55]"
                  : "bg-[#f2f4f4] text-[#191c1d] hover:bg-[#eceeee]"
              )}
            >
              {!isOwner && <MessageSquare className="h-3 w-3" />}
              <span>{isOwner ? "Manage Ride" : "Chat"}</span>
            </Link>
          </div>
        </div>
      </div>
    </article>
  );
}

function PastRideRow({
  ride,
  onRepeat,
}: {
  ride: Ride;
  onRepeat: () => void;
}) {
  const isOwner = ride.my_role === "OWNER";
  const isAuto = ride.vehicle_type === "AUTO_3";
  const isCancelled = ride.status === "CANCELLED";
  const isCompleted = ride.status === "COMPLETED";
  const timeParts = formatTimePartsIST(ride.departure_time);

  const statusLabel = isCompleted
    ? "Completed ✓"
    : isCancelled
    ? "Cancelled"
    : ride.my_status === "DECLINED"
    ? "Declined"
    : ride.my_status === "NO_SHOW"
    ? "No-Show"
    : "Ended";

  const sublineParts = [
    isAuto ? "Auto" : "Cab",
    ride.vehicle_number || null,
    isCancelled
      ? isOwner
        ? "Cancelled by you"
        : "Cancelled by host"
      : `${ride.seats_filled} ${ride.seats_filled === 1 ? "rider" : "riders"}`,
  ].filter(Boolean);

  return (
    <article className="-mx-4 flex items-start gap-3 px-4 py-4 transition-colors hover:bg-[#f2f4f4]/50">
      {/* Muted Time Rail */}
      <Link
        href={`/rides/${ride.id}`}
        className="flex w-16 shrink-0 flex-col items-start pt-0.5 text-[#3e4947]"
      >
        <span className="font-display tabular-nums text-[16px] font-semibold leading-none text-[#3e4947]">
          {timeParts.time}
        </span>
        <span className="mt-0.5 text-[11px] font-medium text-[#6e7977]">
          {timeParts.period}
        </span>
        <span className="mt-1 text-[11px] font-medium text-[#6e7977]">
          {timeParts.dayPrefix || "Today"}
        </span>
      </Link>

      {/* Right Content */}
      <div className="min-w-0 flex-1 space-y-2">
        <Link
          href={`/rides/${ride.id}`}
          className="flex items-start justify-between gap-2"
        >
          <div className="min-w-0">
            <p className="text-[14px] font-semibold leading-snug text-[#191c1d]">
              {formatShortHubName(ride.origin_hub.name)}
              <span className="mx-1 text-[#6e7977]">→</span>
              {formatShortHubName(ride.destination_hub.name)}
            </p>
            <p className="mt-0.5 truncate text-[12px] font-medium text-[#3e4947]">
              {sublineParts.join(" · ")}
            </p>
          </div>

          <div className="shrink-0 text-right">
            <span
              className={cn(
                "font-display tabular-nums text-[17px] font-bold leading-none",
                isCancelled
                  ? "text-[#6e7977] line-through"
                  : "text-[#191c1d]"
              )}
            >
              ₹{ride.per_person_fare}
            </span>
            <span
              className={cn(
                "mt-0.5 block text-[11px] font-semibold",
                isCancelled
                  ? "text-[#ba1a1a]"
                  : isCompleted
                  ? "text-[#005c55]"
                  : "text-[#3e4947]"
              )}
            >
              {isCompleted ? "Completed" : statusLabel}
            </span>
          </div>
        </Link>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[12px] text-[#3e4947]">
              {isOwner ? "Hosted by you" : `Host: ${ride.creator.name}`}
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                isCancelled || ride.my_status === "NO_SHOW"
                  ? "bg-[#ffdad6]/75 text-[#93000a]"
                  : "bg-[#f2f4f4] text-[#3e4947]"
              )}
            >
              {isCompleted && <CheckCircle2 className="h-3 w-3 text-[#005c55]" />}
              <span>{statusLabel}</span>
            </span>
          </div>

          <button
            type="button"
            onClick={onRepeat}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[#bdc9c6]/80 bg-white px-3 py-1 text-[11px] font-semibold text-[#191c1d] transition-all hover:bg-[#f2f4f4] active:scale-95"
          >
            <RotateCcw className="h-3 w-3 text-[#005c55]" />
            <span>Repeat Ride</span>
          </button>
        </div>
      </div>
    </article>
  );
}
