"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpDown,
  CarFront,
  Clock,
  IndianRupee,
  MapPin,
  MessageCircle,
  Sparkles,
  TrainFront,
} from "lucide-react";
import { api } from "@/lib/api";
import type { GenderPreference, Hub, VehicleType } from "@/lib/types";
import { useAuth } from "@/components/auth-provider";
import { SignInCard } from "@/components/dev-login-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { cn, CORRIDOR_PRESETS } from "@/lib/utils";

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultLocalDateTime(offsetMinutes = 20): string {
  return toLocalDateTimeInput(new Date(Date.now() + offsetMinutes * 60 * 1000));
}

function tomorrowMorningLocalDateTime(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(8, 30, 0, 0);
  return toLocalDateTimeInput(d);
}

const FARE_PRESETS: Record<VehicleType, number[]> = {
  AUTO_3: [150, 210, 240, 300],
  CAB_4: [240, 320, 400, 480],
};

export default function PublishRidePage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [hubs, setHubs] = useState<Hub[]>([]);

  const [originHubId, setOriginHubId] = useState<string>("");
  const [destHubId, setDestHubId] = useState<string>("");
  const [departureLocal, setDepartureLocal] = useState<string>(() =>
    defaultLocalDateTime(20)
  );
  const [activeTimePreset, setActiveTimePreset] = useState<string>("20m");
  const [vehicleType, setVehicleType] = useState<VehicleType>("AUTO_3");
  const [estimatedFare, setEstimatedFare] = useState<string>("240");
  const [fareTouched, setFareTouched] = useState(false);
  const [trainNote, setTrainNote] = useState<string>("");
  const [womenOnly, setWomenOnly] = useState<boolean>(false);
  const [phoneWhatsapp, setPhoneWhatsapp] = useState<string>("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getHubs().then((list) => {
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
        setOriginHubId(String(list[0].id));
      }

      if (qDest && list.some((h) => String(h.id) === qDest)) {
        setDestHubId(qDest);
      } else if (
        user?.workplace_hub_id &&
        list.some((h) => h.id === user.workplace_hub_id)
      ) {
        setDestHubId(String(user.workplace_hub_id));
      } else if (list.length >= 8) {
        setDestHubId(String(list[7].id));
      } else if (list.length >= 2) {
        setDestHubId(String(list[1].id));
      }
    });
  }, [user?.workplace_hub_id]);

  useEffect(() => {
    if (user?.phone_whatsapp && !phoneWhatsapp) {
      setPhoneWhatsapp(user.phone_whatsapp);
    }
  }, [user, phoneWhatsapp]);

  const totalSeats = vehicleType === "AUTO_3" ? 3 : 4;
  const numericFare = Math.max(0, Number(estimatedFare) || 0);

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

  const applyPreset = (originMatch: string, destMatch: string) => {
    const o = hubs.find((h) => h.name.includes(originMatch));
    const d = hubs.find((h) => h.name.includes(destMatch));
    if (o && d) {
      setOriginHubId(String(o.id));
      setDestHubId(String(d.id));
      setError(null);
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
      setError("Origin and destination hubs must be different.");
      return;
    }
    if (numericFare < 20 || numericFare > 5000) {
      setError("Please enter an estimated total fare between ₹20 and ₹5,000.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const isoTime = new Date(departureLocal).toISOString();
      const genderPref: GenderPreference = womenOnly ? "WOMEN_ONLY" : "ANY";
      const created = await api.createRide({
        origin_hub_id: Number(originHubId),
        destination_hub_id: Number(destHubId),
        departure_time: isoTime,
        train_or_bus_note: trainNote.trim() || undefined,
        vehicle_type: vehicleType,
        estimated_total_fare: Math.round(numericFare),
        gender_preference: genderPref,
        phone_whatsapp: phoneWhatsapp.trim() || undefined,
      });
      router.push(`/rides/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to publish ride");
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading) {
    return (
      <div className="py-12 text-center text-sm text-slate-500">
        Loading session...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="space-y-4">
        <div className="px-1">
          <h1 className="font-display text-xl font-extrabold text-slate-900">
            Post a Shared Ride
          </h1>
          <p className="text-xs text-slate-500">
            Sign in first so riders can see your reliability badge.
          </p>
        </div>
        <SignInCard />
      </div>
    );
  }

  const canChooseWomenOnly = user.gender === "FEMALE";

  return (
    <div className="space-y-4">
      <div className="px-1">
        <h1 className="font-display text-xl font-extrabold text-slate-900">
          Post a Shared Ride
        </h1>
        <p className="text-xs text-slate-500">
          You will be automatically checked in as the ride owner.
        </p>
      </div>

      {/* 1-Tap Popular Route Presets */}
      {hubs.length > 0 && (
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
          {CORRIDOR_PRESETS.map((p) => {
            const o = hubs.find((h) => h.name.includes(p.originMatch));
            const d = hubs.find((h) => h.name.includes(p.destMatch));
            const active =
              o && d && originHubId === String(o.id) && destHubId === String(d.id);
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
      )}

      <Card>
        <CardContent className="p-4">
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Route Hubs with Swap */}
            <div className="flex items-start gap-2">
              <div className="flex-1 space-y-3">
                <div className="space-y-1">
                  <Label htmlFor="origin">Origin Hub</Label>
                  <div className="relative">
                    <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0F766E]" />
                    <Select
                      id="origin"
                      className="pl-9"
                      value={originHubId}
                      onChange={(e) => setOriginHubId(e.target.value)}
                      required
                    >
                      {hubs.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  {originHub?.landmark_note && (
                    <p className="text-[11px] text-slate-500 pl-1">
                      Pickup: {originHub.landmark_note}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label htmlFor="destination">Destination Hub</Label>
                  <div className="relative">
                    <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#F59E0B]" />
                    <Select
                      id="destination"
                      className="pl-9"
                      value={destHubId}
                      onChange={(e) => setDestHubId(e.target.value)}
                      required
                    >
                      {hubs.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  {destHub?.landmark_note && (
                    <p className="text-[11px] text-slate-500 pl-1">
                      Drop: {destHub.landmark_note}
                    </p>
                  )}
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={swapHubs}
                className="mt-10 h-11 w-11 shrink-0 rounded-full"
                title="Swap origin and destination"
                aria-label="Swap hubs"
              >
                <ArrowUpDown className="h-4 w-4 text-[#0F766E]" />
              </Button>
            </div>

            {/* Departure Time + Quick 1-Tap Chips */}
            <div className="space-y-2">
              <Label htmlFor="departure">Date &amp; Departure Time</Label>
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
                {[
                  { id: "10m", label: "In 10 min", fn: () => defaultLocalDateTime(10) },
                  { id: "20m", label: "In 20 min", fn: () => defaultLocalDateTime(20) },
                  { id: "45m", label: "In 45 min", fn: () => defaultLocalDateTime(45) },
                  {
                    id: "tmrw",
                    label: "Tomorrow 8:30 AM",
                    fn: tomorrowMorningLocalDateTime,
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
                      "shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer",
                      activeTimePreset === chip.id
                        ? "border-[#0F766E] bg-teal-50 text-[#005C55]"
                        : "border-slate-200 bg-[#F6F8F8] text-slate-600 hover:bg-slate-100"
                    )}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Clock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  id="departure"
                  type="datetime-local"
                  className="pl-9"
                  value={departureLocal}
                  onChange={(e) => {
                    setDepartureLocal(e.target.value);
                    setActiveTimePreset("custom");
                  }}
                  required
                />
              </div>
            </div>

            {/* Vehicle Type */}
            <div className="space-y-1.5">
              <Label>Vehicle Type</Label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setVehicleType("AUTO_3");
                    if (!fareTouched) setEstimatedFare("240");
                  }}
                  className={cn(
                    "flex flex-col items-start rounded-2xl border p-3.5 text-left transition cursor-pointer",
                    vehicleType === "AUTO_3"
                      ? "border-[#0F766E] bg-teal-50/60 ring-1 ring-[#0F766E]"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  )}
                >
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-100 text-amber-700 mb-2">
                    <CarFront className="h-4 w-4" />
                  </div>
                  <div className="font-display text-sm font-bold text-slate-900">
                    Auto
                  </div>
                  <div className="text-xs text-slate-500">3 commuter seats</div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setVehicleType("CAB_4");
                    if (!fareTouched) setEstimatedFare("320");
                  }}
                  className={cn(
                    "flex flex-col items-start rounded-2xl border p-3.5 text-left transition cursor-pointer",
                    vehicleType === "CAB_4"
                      ? "border-[#0F766E] bg-teal-50/60 ring-1 ring-[#0F766E]"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  )}
                >
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-100 text-[#0F766E] mb-2">
                    <CarFront className="h-4 w-4" />
                  </div>
                  <div className="font-display text-sm font-bold text-slate-900">
                    Cab
                  </div>
                  <div className="text-xs text-slate-500">4 commuter seats</div>
                </button>
              </div>
            </div>

            {/* Estimated Total Fare + Live Split Preview */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="fare">Estimated Total Fare (INR ₹)</Label>
                <div className="flex gap-1">
                  {FARE_PRESETS[vehicleType].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        setEstimatedFare(String(amt));
                        setFareTouched(true);
                      }}
                      className={cn(
                        "rounded-lg px-2 py-0.5 tabular-nums text-[11px] font-semibold transition cursor-pointer",
                        Number(estimatedFare) === amt
                          ? "bg-slate-800 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      )}
                    >
                      ₹{amt}
                    </button>
                  ))}
                </div>
              </div>
              <div className="relative">
                <IndianRupee className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  id="fare"
                  type="number"
                  min={20}
                  max={5000}
                  className="pl-9 font-display text-base font-bold tabular-nums"
                  value={estimatedFare}
                  onChange={(e) => {
                    setEstimatedFare(e.target.value);
                    setFareTouched(true);
                  }}
                  required
                />
              </div>
              {fareSplits.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {fareSplits.map((s) => {
                    const isFull = s.count === totalSeats;
                    return (
                      <span
                        key={s.count}
                        className={cn(
                          "rounded-full px-2.5 py-1 tabular-nums text-[11px] font-semibold border",
                          isFull
                            ? "border-[#0F766E] bg-[#0F766E] text-white"
                            : "border-slate-200 bg-[#F6F8F8] text-slate-700"
                        )}
                      >
                        {s.count} {s.count === 1 ? "person" : "people"}: ₹
                        {s.perPerson}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-1">
              <Label htmlFor="train-note">
                Train / Bus Arrival Note (Optional)
              </Label>
              <div className="relative">
                <TrainFront className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  id="train-note"
                  className="pl-9"
                  placeholder="e.g. Morning train from Vadakara"
                  value={trainNote}
                  onChange={(e) => setTrainNote(e.target.value)}
                  maxLength={200}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="whatsapp">WhatsApp Number (Optional)</Label>
              <div className="relative">
                <MessageCircle className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  id="whatsapp"
                  type="tel"
                  className="pl-9"
                  placeholder="+919876543210"
                  value={phoneWhatsapp}
                  onChange={(e) => setPhoneWhatsapp(e.target.value)}
                />
              </div>
              <p className="text-[11px] text-slate-500 pl-1">
                Shared only with approved ride-mates after you accept them.
              </p>
            </div>

            {/* Women Only Toggle */}
            <div className="rounded-2xl border border-pink-200 bg-pink-50/60 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-pink-100 text-pink-700">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      Women Only Ride
                    </div>
                    <div className="text-[11px] text-slate-600">
                      Only verified female commuters can request seats
                    </div>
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
                    "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50",
                    womenOnly ? "bg-pink-600" : "bg-slate-300"
                  )}
                >
                  <span
                    className={cn(
                      "inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform",
                      womenOnly ? "translate-x-6" : "translate-x-1"
                    )}
                  />
                </button>
              </div>

              {!canChooseWomenOnly && (
                <div className="flex items-center gap-1.5 text-[11px] text-pink-800">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Set your gender to Female in{" "}
                    <Link href="/profile" className="underline font-semibold">
                      Profile
                    </Link>{" "}
                    to enable Women-Only rides.
                  </span>
                </div>
              )}
            </div>

            {error && (
              <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {error}
              </div>
            )}

            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={submitting}
            >
              {submitting ? "Publishing Ride..." : "Publish Ride & Check In"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

