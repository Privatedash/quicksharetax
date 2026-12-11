"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  CarFront,
  MapPin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Hub, Ride, TimeWindow, VehicleType } from "@/lib/types";
import { RideCard } from "@/components/ride-card";
import { useAuth } from "@/components/auth-provider";
import {
  cn,
  CORRIDOR_PRESETS,
  formatShortHubName,
  formatTimeIST,
  getInitials,
} from "@/lib/utils";

function getLiveContextLabel(timeWindow: TimeWindow): string {
  if (timeWindow === "morning_rush") return "Morning Rush";
  if (timeWindow === "evening_rush") return "Evening Rush";
  if (timeWindow === "next_2h") return "Next 2 Hours";
  const istHour = Number(
    new Date().toLocaleString("en-US", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      hour12: false,
    })
  );
  if (istHour >= 7 && istHour < 11) return "Morning Rush";
  if (istHour >= 16 && istHour < 20) return "Evening Rush";
  return "Live Corridor";
}

const MAP_NODES = [
  {
    id: "plat1",
    label: "Plat. 1 Stn",
    originMatch: "Platform 1 Exit",
    destMatch: "UL CyberPark",
    posClass: "left-[8%] top-[56%]",
    dotClass: "bg-[#0f766e]",
  },
  {
    id: "ksrtc",
    label: "KSRTC",
    originMatch: "KSRTC Bus Stand",
    destMatch: "Govt. Cyberpark",
    posClass: "left-[33%] top-[66%]",
    dotClass: "bg-[#ffb95f]",
  },
  {
    id: "thondayad",
    label: "Thondayad",
    originMatch: "Thondayad Bypass",
    destMatch: "HiLITE",
    posClass: "left-[52%] top-[33%]",
    dotClass: "bg-[#9cf2e8]",
  },
  {
    id: "cyberpark",
    label: "CyberPark",
    originMatch: "",
    destMatch: "UL CyberPark",
    posClass: "right-[7%] top-[14%]",
    dotClass: "bg-[#ffb95f]",
    isDestinationPin: true,
  },
] as const;

export default function RideDiscoveryPage() {
  const router = useRouter();
  const { user } = useAuth();

  const [hubs, setHubs] = useState<Hub[]>([]);
  const [rides, setRides] = useState<Ride[]>([]);
  const [myRides, setMyRides] = useState<Ride[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [joiningId, setJoiningId] = useState<number | null>(null);
  const [checkingInId, setCheckingInId] = useState<number | null>(null);

  const [originId, setOriginId] = useState<string>("");
  const [destId, setDestId] = useState<string>("");
  const [timeWindow, setTimeWindow] = useState<TimeWindow>("all");
  const [leavingSoonFilter, setLeavingSoonFilter] = useState(false);
  const [mineOnly, setMineOnly] = useState(false);
  const [vehicleFilter, setVehicleFilter] = useState<"ALL" | VehicleType>("ALL");
  const [womenOnlyFilter, setWomenOnlyFilter] = useState(false);

  useEffect(() => {
    api
      .getHubs()
      .then(setHubs)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Failed to load hubs")
      );
  }, []);

  const fetchRides = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.listRides({
        origin_hub_id: originId ? Number(originId) : undefined,
        destination_hub_id: destId ? Number(destId) : undefined,
        time_window: timeWindow,
        mine: mineOnly && Boolean(user),
      });
      setRides(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load rides");
    } finally {
      setLoading(false);
    }
  }, [originId, destId, timeWindow, mineOnly, user]);

  const fetchMyRides = useCallback(async () => {
    if (!user) {
      setMyRides([]);
      return;
    }
    try {
      const mine = await api.listRides({ mine: true });
      setMyRides(mine);
    } catch {
      // non-fatal for floating boarding dock
    }
  }, [user]);

  useEffect(() => {
    fetchRides();
  }, [fetchRides]);

  useEffect(() => {
    fetchMyRides();
  }, [fetchMyRides]);

  const handleRefresh = () => {
    setActionError(null);
    fetchRides();
    fetchMyRides();
  };

  const swapHubs = () => {
    setOriginId(destId);
    setDestId(originId);
  };

  const applyPreset = (originMatch: string, destMatch: string) => {
    const o = originMatch
      ? hubs.find((h) => h.name.includes(originMatch))
      : undefined;
    const d = destMatch ? hubs.find((h) => h.name.includes(destMatch)) : undefined;
    setOriginId(o ? String(o.id) : "");
    setDestId(d ? String(d.id) : "");
  };

  const clearAllFilters = () => {
    setOriginId("");
    setDestId("");
    setTimeWindow("all");
    setLeavingSoonFilter(false);
    setVehicleFilter("ALL");
    setWomenOnlyFilter(false);
    setMineOnly(false);
    setActionError(null);
  };

  const clearQuickChips = () => {
    setTimeWindow("all");
    setLeavingSoonFilter(false);
    setVehicleFilter("ALL");
    setWomenOnlyFilter(false);
    setMineOnly(false);
  };

  const hasQuickChipActive = Boolean(
    timeWindow !== "all" ||
      leavingSoonFilter ||
      vehicleFilter !== "ALL" ||
      womenOnlyFilter ||
      mineOnly
  );

  const hasActiveFilters = Boolean(originId || destId || hasQuickChipActive);

  const visibleRides = useMemo(() => {
    const nowMs = Date.now();
    return rides.filter((ride) => {
      if (vehicleFilter !== "ALL" && ride.vehicle_type !== vehicleFilter) {
        return false;
      }
      if (womenOnlyFilter && ride.gender_preference !== "WOMEN_ONLY") {
        return false;
      }
      if (leavingSoonFilter) {
        const diffMin =
          (new Date(ride.departure_time).getTime() - nowMs) / 60000;
        if (!Number.isFinite(diffMin) || diffMin < -15 || diffMin > 30) {
          return false;
        }
      }
      return true;
    });
  }, [rides, vehicleFilter, womenOnlyFilter, leavingSoonFilter]);

  const activeBoardingRide = useMemo(() => {
    const nowMs = Date.now();
    const candidates = myRides.filter((r) => {
      if (!["OPEN", "READY_TO_BOOK", "BOOKED"].includes(r.status)) {
        return false;
      }
      if (
        !r.my_status ||
        !["APPROVED", "CHECKED_IN", "REQUESTED"].includes(r.my_status)
      ) {
        return false;
      }
      const depMs = new Date(r.departure_time).getTime();
      return !Number.isFinite(depMs) || depMs >= nowMs - 30 * 60000;
    });
    return candidates[0] ?? null;
  }, [myRides]);

  const newRideHref = useMemo(() => {
    const qs = new URLSearchParams();
    if (originId) qs.set("origin", originId);
    if (destId) qs.set("dest", destId);
    const suffix = qs.toString();
    return suffix ? `/rides/new?${suffix}` : "/rides/new";
  }, [originId, destId]);

  const handleQuickJoin = async (rideId: number) => {
    if (!user) {
      router.push(`/rides/${rideId}`);
      return;
    }
    setJoiningId(rideId);
    setActionError(null);
    try {
      await api.requestSeat(rideId);
      await Promise.all([fetchRides(), fetchMyRides()]);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not request seat"
      );
    } finally {
      setJoiningId(null);
    }
  };

  const handleDockCheckIn = async () => {
    if (!activeBoardingRide) return;
    setCheckingInId(activeBoardingRide.id);
    setActionError(null);
    try {
      await api.checkIn(activeBoardingRide.id);
      await Promise.all([fetchRides(), fetchMyRides()]);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not check in right now"
      );
    } finally {
      setCheckingInId(null);
    }
  };

  const contextLabel = getLiveContextLabel(timeWindow);

  return (
    <div className="bg-white">
      {/* 1. Spatial Live Corridor Canvas */}
      <section className="relative h-[216px] w-full overflow-hidden bg-gradient-to-br from-[#00201d] via-[#005c55] to-[#0f766e] text-white">
        {/* Subtle Transit Grid & Kozhikode Corridor SVG */}
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full opacity-90"
          viewBox="0 0 390 216"
          fill="none"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <path
            d="M-20 155 Q 95 140, 195 112 T 410 72"
            stroke="rgba(163,250,239,0.14)"
            strokeWidth="18"
            strokeLinecap="round"
          />
          <path
            d="M40 220 Q 110 140, 195 112 T 320 18"
            stroke="rgba(163,250,239,0.10)"
            strokeWidth="10"
            strokeLinecap="round"
          />
          <path
            d="M58 148 C 122 142, 148 92, 215 96 C 268 100, 296 70, 336 58"
            stroke="#a3faef"
            strokeWidth="2.5"
            strokeDasharray="5 5"
            strokeLinecap="round"
          />
          <path
            d="M138 164 C 190 150, 250 132, 336 58"
            stroke="#ffb95f"
            strokeWidth="2"
            strokeOpacity="0.7"
            strokeDasharray="4 4"
            strokeLinecap="round"
          />
        </svg>

        {/* Minimal Floating Top Context */}
        <div className="relative z-10 flex items-center justify-between px-4 pt-3.5">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#ffb95f] opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[#ffb95f]" />
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#a3faef]">
              Kozhikode · {contextLabel}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href={newRideHref}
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

        {/* Interactive Map Hub Nodes */}
        <div className="relative z-10 mx-auto h-[145px] w-full">
          {MAP_NODES.map((node) => {
            const o = node.originMatch
              ? hubs.find((h) => h.name.includes(node.originMatch))
              : undefined;
            const d = node.destMatch
              ? hubs.find((h) => h.name.includes(node.destMatch))
              : undefined;
            const isSelected = Boolean(
              (o ? originId === String(o.id) : !originId) &&
                (d ? destId === String(d.id) : !destId)
            );
            const isDestinationPin =
              "isDestinationPin" in node && node.isDestinationPin;

            return (
              <button
                key={node.id}
                type="button"
                onClick={() => applyPreset(node.originMatch, node.destMatch)}
                className={cn(
                  "absolute flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] transition-all active:scale-95",
                  node.posClass,
                  isDestinationPin
                    ? isSelected
                      ? "bg-[#ffb95f] font-bold text-[#2a1700] shadow-md ring-2 ring-white/80"
                      : "bg-[#ffb95f] font-bold text-[#2a1700] shadow-md hover:brightness-105"
                    : isSelected
                    ? "bg-white font-semibold text-[#191c1d] shadow-md"
                    : "border border-white/25 bg-[#00201d]/80 font-medium text-white backdrop-blur-md hover:bg-[#00201d]"
                )}
              >
                {isDestinationPin ? (
                  <MapPin className="h-3 w-3 shrink-0" strokeWidth={2.4} />
                ) : (
                  <span
                    className={cn("h-2 w-2 shrink-0 rounded-full", node.dotClass)}
                  />
                )}
                <span>{node.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Seamless Sheet Surface */}
      <div className="relative z-20 -mt-5 rounded-t-3xl bg-white px-4 pt-4">
        <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-[#bdc9c6]/60" />

        {/* Sleek Inline From -> To Selectable Route Bar */}
        <div className="flex items-center gap-2 pb-3">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-full bg-[#f2f4f4] px-3 py-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#0f766e]" />
            <select
              aria-label="Origin Hub"
              value={originId}
              onChange={(e) => setOriginId(e.target.value)}
              className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-[12px] font-semibold text-[#191c1d] focus:outline-none focus:ring-0"
            >
              <option value="">From: Any Hub</option>
              {hubs.map((h) => (
                <option key={h.id} value={h.id}>
                  {formatShortHubName(h.name)}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={swapHubs}
              aria-label="Swap From and To"
              title="Swap origin and destination"
              className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#005c55] transition-all hover:bg-[#eceeee] active:scale-90"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
            </button>

            <span className="h-2 w-2 shrink-0 rounded-full bg-[#945d00]" />
            <select
              aria-label="Destination Hub"
              value={destId}
              onChange={(e) => setDestId(e.target.value)}
              className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-[12px] font-semibold text-[#191c1d] focus:outline-none focus:ring-0"
            >
              <option value="">To: Any Drop</option>
              {hubs.map((h) => (
                <option key={h.id} value={h.id}>
                  {formatShortHubName(h.name)}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            aria-label="Refresh departures"
            title="Refresh departures"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#f2f4f4] text-[#005c55] transition-all hover:bg-[#a8ece4]/50 active:scale-95"
          >
            <RefreshCw
              className={cn("h-4 w-4", loading && "animate-spin")}
            />
          </button>
        </div>

        {/* Underline Corridor Tabs */}
        <div className="no-scrollbar flex items-center gap-5 overflow-x-auto border-b border-[#bdc9c6]/40">
          <button
            type="button"
            onClick={() => {
              setOriginId("");
              setDestId("");
            }}
            className={cn(
              "shrink-0 cursor-pointer border-b-2 pb-2.5 text-[12px] transition-all",
              !originId && !destId
                ? "border-[#005c55] font-bold text-[#005c55]"
                : "border-transparent font-medium text-[#3e4947] hover:text-[#191c1d]"
            )}
          >
            All ({loading ? "…" : visibleRides.length})
          </button>

          {user?.workplace_hub_id && (
            <button
              type="button"
              onClick={() => {
                setOriginId("");
                setDestId(String(user.workplace_hub_id));
              }}
              className={cn(
                "shrink-0 cursor-pointer border-b-2 pb-2.5 text-[12px] transition-all",
                !originId && destId === String(user.workplace_hub_id)
                  ? "border-[#005c55] font-bold text-[#005c55]"
                  : "border-transparent font-medium text-[#3e4947] hover:text-[#191c1d]"
              )}
            >
              To Workplace
            </button>
          )}

          {hubs.length > 0 &&
            CORRIDOR_PRESETS.map((preset) => {
              const o = hubs.find((h) => h.name.includes(preset.originMatch));
              const d = hubs.find((h) => h.name.includes(preset.destMatch));
              const isSelected = Boolean(
                o && d && originId === String(o.id) && destId === String(d.id)
              );
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyPreset(preset.originMatch, preset.destMatch)}
                  className={cn(
                    "shrink-0 cursor-pointer border-b-2 pb-2.5 text-[12px] transition-all",
                    isSelected
                      ? "border-[#005c55] font-bold text-[#005c55]"
                      : "border-transparent font-medium text-[#3e4947] hover:text-[#191c1d]"
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
        </div>

        {/* Lightweight Inline Filter Strip */}
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto py-3">
          <button
            type="button"
            onClick={clearQuickChips}
            className={cn(
              "shrink-0 cursor-pointer rounded-full px-3 py-1 text-[12px] transition-all",
              !hasQuickChipActive
                ? "bg-[#191c1d] font-semibold text-white"
                : "bg-[#f2f4f4] font-medium text-[#3e4947] hover:bg-[#eceeee]"
            )}
          >
            All
          </button>

          <button
            type="button"
            onClick={() => setLeavingSoonFilter((v) => !v)}
            className={cn(
              "shrink-0 cursor-pointer rounded-full px-3 py-1 text-[12px] transition-all",
              leavingSoonFilter
                ? "bg-[#191c1d] font-semibold text-white"
                : "bg-[#f2f4f4] font-medium text-[#3e4947] hover:bg-[#eceeee]"
            )}
          >
            Leaving &lt; 30m
          </button>

          <button
            type="button"
            onClick={() =>
              setTimeWindow((tw) => (tw === "next_2h" ? "all" : "next_2h"))
            }
            className={cn(
              "shrink-0 cursor-pointer rounded-full px-3 py-1 text-[12px] transition-all",
              timeWindow === "next_2h"
                ? "bg-[#191c1d] font-semibold text-white"
                : "bg-[#f2f4f4] font-medium text-[#3e4947] hover:bg-[#eceeee]"
            )}
          >
            Next 2h
          </button>

          <button
            type="button"
            onClick={() => setWomenOnlyFilter((v) => !v)}
            className={cn(
              "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-[12px] transition-all",
              womenOnlyFilter
                ? "bg-[#ffdad6] font-semibold text-[#93000a]"
                : "bg-[#f2f4f4] font-medium text-[#3e4947] hover:bg-[#eceeee]"
            )}
          >
            <Sparkles
              className={cn(
                "h-3 w-3",
                womenOnlyFilter ? "text-[#93000a]" : "text-[#ba1a1a]"
              )}
            />
            <span>Women Only</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setVehicleFilter((v) => (v === "AUTO_3" ? "ALL" : "AUTO_3"))
            }
            className={cn(
              "shrink-0 cursor-pointer rounded-full px-3 py-1 text-[12px] transition-all",
              vehicleFilter === "AUTO_3"
                ? "bg-[#191c1d] font-semibold text-white"
                : "bg-[#f2f4f4] font-medium text-[#3e4947] hover:bg-[#eceeee]"
            )}
          >
            Auto
          </button>

          <button
            type="button"
            onClick={() =>
              setVehicleFilter((v) => (v === "CAB_4" ? "ALL" : "CAB_4"))
            }
            className={cn(
              "shrink-0 cursor-pointer rounded-full px-3 py-1 text-[12px] transition-all",
              vehicleFilter === "CAB_4"
                ? "bg-[#191c1d] font-semibold text-white"
                : "bg-[#f2f4f4] font-medium text-[#3e4947] hover:bg-[#eceeee]"
            )}
          >
            Cab
          </button>

          <button
            type="button"
            onClick={() =>
              setTimeWindow((tw) =>
                tw === "morning_rush" ? "all" : "morning_rush"
              )
            }
            className={cn(
              "shrink-0 cursor-pointer rounded-full px-3 py-1 text-[12px] transition-all",
              timeWindow === "morning_rush"
                ? "bg-[#191c1d] font-semibold text-white"
                : "bg-[#f2f4f4] font-medium text-[#3e4947] hover:bg-[#eceeee]"
            )}
          >
            Morning
          </button>

          <button
            type="button"
            onClick={() =>
              setTimeWindow((tw) =>
                tw === "evening_rush" ? "all" : "evening_rush"
              )
            }
            className={cn(
              "shrink-0 cursor-pointer rounded-full px-3 py-1 text-[12px] transition-all",
              timeWindow === "evening_rush"
                ? "bg-[#191c1d] font-semibold text-white"
                : "bg-[#f2f4f4] font-medium text-[#3e4947] hover:bg-[#eceeee]"
            )}
          >
            Evening
          </button>

          {user && (
            <button
              type="button"
              onClick={() => setMineOnly((v) => !v)}
              className={cn(
                "shrink-0 cursor-pointer rounded-full px-3 py-1 text-[12px] transition-all",
                mineOnly
                  ? "bg-[#005c55] font-semibold text-white"
                  : "bg-[#f2f4f4] font-medium text-[#3e4947] hover:bg-[#eceeee]"
              )}
            >
              My Rides
            </button>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[#eceeee] px-2.5 py-1 text-[12px] font-semibold text-[#191c1d] hover:bg-[#e1e3e3]"
            >
              <X className="h-3 w-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {(error || actionError) && (
          <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
            <span>{actionError || error}</span>
            {actionError && (
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="shrink-0 text-rose-600 hover:text-rose-900"
                aria-label="Dismiss error"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {/* 3. Continuous Vertical Departure Timeline */}
        {loading ? (
          <div
            className="divide-y divide-[#bdc9c6]/40"
            aria-busy="true"
            aria-label="Loading departures"
          >
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="flex items-start gap-3.5 py-4 animate-pulse">
                <div className="w-14 shrink-0 space-y-1.5 pt-0.5">
                  <div className="h-5 w-11 rounded bg-[#eceeee]" />
                  <div className="h-3 w-7 rounded bg-[#f2f4f4]" />
                  <div className="h-3 w-9 rounded bg-[#f2f4f4]" />
                </div>
                <div className="flex-1 space-y-2.5">
                  <div className="flex justify-between gap-2">
                    <div className="space-y-1.5">
                      <div className="h-4 w-44 rounded bg-[#eceeee]" />
                      <div className="h-3 w-32 rounded bg-[#f2f4f4]" />
                    </div>
                    <div className="space-y-1 text-right">
                      <div className="ml-auto h-5 w-10 rounded bg-[#eceeee]" />
                      <div className="ml-auto h-3 w-14 rounded bg-[#f2f4f4]" />
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-0.5">
                    <div className="flex items-center gap-2">
                      <div className="h-6 w-6 rounded-full bg-[#eceeee]" />
                      <div className="h-3 w-24 rounded bg-[#f2f4f4]" />
                    </div>
                    <div className="h-7 w-20 rounded-full bg-[#eceeee]" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : visibleRides.length === 0 ? (
          <div className="space-y-3 py-10 text-center">
            <p className="text-[14px] font-semibold text-[#191c1d]">
              No departures match this filter
            </p>
            <p className="text-[13px] text-[#3e4947]">
              Try another hub on the map, post a new shared ride, or check live
              corridor chat.
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="cursor-pointer rounded-full bg-[#a8ece4] px-4 py-1.5 text-[12px] font-semibold text-[#266d67] transition-all hover:brightness-95"
                >
                  Show All Departures
                </button>
              )}
              <Link
                href={newRideHref}
                className="rounded-full bg-[#0f766e] px-4 py-1.5 text-[12px] font-semibold text-white transition-all hover:bg-[#005c55]"
              >
                Post a Ride
              </Link>
              <Link
                href="/community"
                className="rounded-full bg-[#f2f4f4] px-4 py-1.5 text-[12px] font-semibold text-[#191c1d] transition-all hover:bg-[#eceeee]"
              >
                Corridor Chat
              </Link>
            </div>
          </div>
        ) : (
          <section className="divide-y divide-[#bdc9c6]/40">
            {visibleRides.map((ride) => (
              <RideCard
                key={ride.id}
                ride={ride}
                onQuickJoin={handleQuickJoin}
                joining={joiningId === ride.id}
              />
            ))}
          </section>
        )}
      </div>

      {/* 4. Floating Active Ride Boarding Pill */}
      {activeBoardingRide && (
        <div className="fixed bottom-[68px] left-1/2 z-40 w-[calc(100%-24px)] max-w-[424px] -translate-x-1/2">
          <div className="flex items-center justify-between gap-3 rounded-full bg-[#2e3131] px-3.5 py-2 text-[#eff1f1] shadow-xl">
            <Link
              href={`/rides/${activeBoardingRide.id}`}
              className="flex min-w-0 flex-1 items-center gap-2.5"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0f766e] text-white">
                <CarFront className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-[12px] font-semibold text-[#eff1f1]">
                  {formatTimeIST(activeBoardingRide.departure_time)} ·{" "}
                  {formatShortHubName(activeBoardingRide.origin_hub.name)} →{" "}
                  {formatShortHubName(activeBoardingRide.destination_hub.name)}
                </p>
                <p className="truncate text-[11px] font-medium text-[#80d5cb]">
                  {activeBoardingRide.vehicle_number
                    ? `${activeBoardingRide.vehicle_number} · `
                    : ""}
                  {activeBoardingRide.checked_in_count}/
                  {activeBoardingRide.seats_filled} checked in
                </p>
              </div>
            </Link>

            {activeBoardingRide.my_status === "APPROVED" ? (
              <button
                type="button"
                disabled={checkingInId === activeBoardingRide.id}
                onClick={handleDockCheckIn}
                className="shrink-0 cursor-pointer rounded-full bg-[#ffb95f] px-3 py-1.5 text-[12px] font-bold text-[#2a1700] transition-all active:scale-95 disabled:opacity-60"
              >
                {checkingInId === activeBoardingRide.id
                  ? "Checking..."
                  : "Check In"}
              </button>
            ) : (
              <Link
                href={`/rides/${activeBoardingRide.id}`}
                className={cn(
                  "shrink-0 rounded-full px-3 py-1.5 text-[12px] font-bold transition-all active:scale-95",
                  activeBoardingRide.my_status === "CHECKED_IN"
                    ? "bg-[#a8ece4] text-[#266d67]"
                    : "bg-white/15 text-white"
                )}
              >
                {activeBoardingRide.my_status === "CHECKED_IN"
                  ? "Checked In ✓"
                  : "Requested"}
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
