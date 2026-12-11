"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpDown,
  CarFront,
  MapPin,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Hub, Ride, TimeWindow, VehicleType } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { RideCard } from "@/components/ride-card";
import { useAuth } from "@/components/auth-provider";
import { cn, CORRIDOR_PRESETS } from "@/lib/utils";

const TIME_WINDOWS: { value: TimeWindow; label: string }[] = [
  { value: "all", label: "All Scheduled" },
  { value: "next_2h", label: "Next 2 Hours" },
  { value: "morning_rush", label: "Morning Rush 7–11 AM" },
  { value: "evening_rush", label: "Evening Rush 4–8 PM" },
];

export default function RideDiscoveryPage() {
  const { user } = useAuth();
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [rides, setRides] = useState<Ride[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [originId, setOriginId] = useState<string>("");
  const [destId, setDestId] = useState<string>("");
  const [timeWindow, setTimeWindow] = useState<TimeWindow>("all");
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

  useEffect(() => {
    fetchRides();
  }, [fetchRides]);

  const swapHubs = () => {
    setOriginId(destId);
    setDestId(originId);
  };

  const applyPreset = (originMatch: string, destMatch: string) => {
    const o = hubs.find((h) => h.name.includes(originMatch));
    const d = hubs.find((h) => h.name.includes(destMatch));
    if (o && d) {
      setOriginId(String(o.id));
      setDestId(String(d.id));
    }
  };

  const clearFilters = () => {
    setOriginId("");
    setDestId("");
    setTimeWindow("all");
    setVehicleFilter("ALL");
    setWomenOnlyFilter(false);
    setMineOnly(false);
  };

  const hasActiveFilters = Boolean(
    originId ||
      destId ||
      timeWindow !== "all" ||
      vehicleFilter !== "ALL" ||
      womenOnlyFilter ||
      mineOnly
  );

  const visibleRides = useMemo(() => {
    return rides.filter((ride) => {
      if (vehicleFilter !== "ALL" && ride.vehicle_type !== vehicleFilter) {
        return false;
      }
      if (womenOnlyFilter && ride.gender_preference !== "WOMEN_ONLY") {
        return false;
      }
      return true;
    });
  }, [rides, vehicleFilter, womenOnlyFilter]);

  const newRideHref = useMemo(() => {
    const qs = new URLSearchParams();
    if (originId) qs.set("origin", originId);
    if (destId) qs.set("dest", destId);
    const suffix = qs.toString();
    return suffix ? `/rides/new?${suffix}` : "/rides/new";
  }, [originId, destId]);

  return (
    <div className="space-y-4">
      {/* Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0D5C56] to-[#0F766E] p-4 text-white shadow-sm">
        <div className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-white/10 blur-xl" />
        <div className="relative flex items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
              <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
              Kozhikode Commuter Pool
            </div>
            <h1 className="font-display mt-1.5 text-xl font-extrabold tracking-tight leading-snug">
              Split your daily auto or cab fare
            </h1>
            <p className="mt-0.5 text-xs text-teal-100/95">
              Railway Station, KSRTC &amp; Bypass hubs to Cyberpark &amp; HiLITE.
            </p>
          </div>
          <Link href={newRideHref} className="shrink-0">
            <Button variant="amber" size="sm" className="h-10 px-3.5 font-bold">
              <Plus className="h-4 w-4" />
              Post
            </Button>
          </Link>
        </div>
      </div>

      {/* Filters Card */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#0F766E]" />
            Filter Corridor
          </div>
          <div className="flex items-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                <X className="h-3 w-3" />
                Reset
              </button>
            )}
            {user && (
              <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setMineOnly(false)}
                  className={cn(
                    "rounded-lg px-2.5 py-1 transition cursor-pointer",
                    !mineOnly
                      ? "bg-white text-[#005C55] shadow-xs"
                      : "text-slate-600"
                  )}
                >
                  All Rides
                </button>
                <button
                  type="button"
                  onClick={() => setMineOnly(true)}
                  className={cn(
                    "rounded-lg px-2.5 py-1 transition cursor-pointer",
                    mineOnly
                      ? "bg-white text-[#005C55] shadow-xs"
                      : "text-slate-600"
                  )}
                >
                  My Rides
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 1-Tap Popular Corridor Presets */}
        {hubs.length > 0 && (
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
            {user?.workplace_hub_id && (
              <button
                type="button"
                onClick={() => setDestId(String(user.workplace_hub_id))}
                className={cn(
                  "shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer",
                  destId === String(user.workplace_hub_id) && !originId
                    ? "border-[#0F766E] bg-teal-50 text-[#005C55]"
                    : "border-teal-200 bg-teal-50/50 text-[#0F766E] hover:bg-teal-50"
                )}
              >
                To My Workplace
              </button>
            )}
            {CORRIDOR_PRESETS.map((p) => {
              const o = hubs.find((h) => h.name.includes(p.originMatch));
              const d = hubs.find((h) => h.name.includes(p.destMatch));
              const isSelected =
                o && d && originId === String(o.id) && destId === String(d.id);
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => applyPreset(p.originMatch, p.destMatch)}
                  className={cn(
                    "shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer",
                    isSelected
                      ? "border-[#0F766E] bg-[#0F766E] text-white"
                      : "border-slate-200 bg-[#F6F8F8] text-slate-700 hover:border-teal-300"
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex items-center gap-2">
          <div className="flex-1 space-y-2">
            <div className="relative">
              <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0F766E]" />
              <Select
                aria-label="Origin Hub"
                className="pl-9"
                value={originId}
                onChange={(e) => setOriginId(e.target.value)}
              >
                <option value="">From: All Origin Hubs</option>
                {hubs.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="relative">
              <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#F59E0B]" />
              <Select
                aria-label="Destination Hub"
                className="pl-9"
                value={destId}
                onChange={(e) => setDestId(e.target.value)}
              >
                <option value="">To: All Destination Hubs</option>
                {hubs.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-11 w-11 shrink-0 rounded-full"
            onClick={swapHubs}
            title="Swap origin and destination"
            aria-label="Swap hubs"
          >
            <ArrowUpDown className="h-4 w-4 text-[#0F766E]" />
          </Button>
        </div>

        {/* Time Window & Vehicle / Safety Pills */}
        <div className="space-y-2">
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
            {TIME_WINDOWS.map((tw) => (
              <button
                key={tw.value}
                type="button"
                onClick={() => setTimeWindow(tw.value)}
                className={cn(
                  "shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition cursor-pointer",
                  timeWindow === tw.value
                    ? "border-[#0F766E] bg-[#0F766E] text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                )}
              >
                {tw.label}
              </button>
            ))}
          </div>

          <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
            {(
              [
                { value: "ALL", label: "All Vehicles" },
                { value: "AUTO_3", label: "Auto (3)" },
                { value: "CAB_4", label: "Cab (4)" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setVehicleFilter(opt.value)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer",
                  vehicleFilter === opt.value
                    ? "border-slate-800 bg-slate-800 text-white"
                    : "border-slate-200 bg-[#F6F8F8] text-slate-600 hover:bg-slate-100"
                )}
              >
                {opt.value !== "ALL" && <CarFront className="h-3 w-3" />}
                {opt.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setWomenOnlyFilter((v) => !v)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer",
                womenOnlyFilter
                  ? "border-pink-400 bg-pink-50 text-pink-800"
                  : "border-slate-200 bg-[#F6F8F8] text-slate-600 hover:bg-slate-100"
              )}
            >
              <Sparkles className="h-3 w-3" />
              Women Only
            </button>
          </div>
        </div>
      </div>

      {/* Results Header */}
      <div className="flex items-center justify-between px-1">
        <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
          {loading
            ? "Finding rides..."
            : `${visibleRides.length} ${
                visibleRides.length === 1 ? "ride" : "rides"
              } available`}
        </span>
        <button
          type="button"
          onClick={fetchRides}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:text-[#0D5C56] cursor-pointer"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      {/* Ride List */}
      {loading ? (
        <div className="space-y-3" aria-busy="true">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-3 animate-pulse"
            >
              <div className="flex justify-between">
                <div className="h-5 w-36 rounded-full bg-slate-200" />
                <div className="h-6 w-20 rounded-lg bg-slate-200" />
              </div>
              <div className="h-10 rounded-xl bg-slate-100" />
              <div className="flex justify-between">
                <div className="h-4 w-32 rounded bg-slate-200" />
                <div className="h-4 w-20 rounded bg-slate-200" />
              </div>
            </div>
          ))}
        </div>
      ) : visibleRides.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center space-y-3">
          <div className="font-display text-sm font-bold text-slate-800">
            No rides match this filter right now
          </div>
          <p className="text-xs text-slate-500">
            Be the first commuter to start an auto or cab split, or check the live corridor chat.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            {hasActiveFilters && (
              <Button size="sm" variant="outline" onClick={clearFilters}>
                Clear Filters
              </Button>
            )}
            <Link href={newRideHref}>
              <Button size="sm">Post a Ride</Button>
            </Link>
            <Link href="/community">
              <Button size="sm" variant="outline">
                Corridor Chat
              </Button>
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleRides.map((ride) => (
            <RideCard key={ride.id} ride={ride} />
          ))}
        </div>
      )}
    </div>
  );
}

