"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  Sparkles,
} from "lucide-react";
import { api } from "@/lib/api";
import type { GenderPreference, Hub, VehicleType } from "@/lib/types";
import { useAuth } from "@/components/auth-provider";
import { SignInCard } from "@/components/dev-login-card";
import {
  cn,
  CORRIDOR_PRESETS,
  formatDateTimeIST,
  formatShortHubName,
} from "@/lib/utils";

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
  const [minDepartureLocal, setMinDepartureLocal] = useState<string>("");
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
    setMinDepartureLocal(toLocalDateTimeInput(new Date()));
  }, []);

  useEffect(() => {
    if (user?.phone_whatsapp && !phoneWhatsapp) {
      setPhoneWhatsapp(user.phone_whatsapp);
    }
  }, [user, phoneWhatsapp]);

  const totalSeats = vehicleType === "AUTO_3" ? 3 : 4;
  const numericFare = Math.max(0, Number(estimatedFare) || 0);
  const perSeatFull = Math.ceil(numericFare / totalSeats);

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
    const parsed = new Date(departureLocal);
    if (Number.isNaN(parsed.getTime())) return "Select time";
    return formatDateTimeIST(parsed.toISOString());
  }, [departureLocal]);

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
    const parsedDeparture = new Date(departureLocal);
    if (Number.isNaN(parsedDeparture.getTime())) {
      setError("Please enter a valid departure date and time.");
      return;
    }
    if (parsedDeparture.getTime() < Date.now() - 60_000) {
      setError("Departure time must be in the future.");
      return;
    }

    setSubmitting(true);
    setError(null);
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
        phone_whatsapp: phoneWhatsapp.trim() || undefined,
      });
      router.push(`/rides/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to publish ride");
    } finally {
      setSubmitting(false);
    }
  };

  const canChooseWomenOnly = user?.gender === "FEMALE";

  return (
    <div className="bg-white">
      {/* 1. Spatial Live Fare & Route Preview Canvas */}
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

        <div className="relative z-10 mb-3 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#a3faef]">
            Post a Shared Ride
          </span>
          <span className="rounded-full border border-white/20 bg-[#00201d]/60 px-2.5 py-0.5 text-[11px] font-medium text-white">
            Auto-checked in
          </span>
        </div>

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
      </section>

      {/* 2. Borderless Creation Sheet */}
      <div className="relative z-20 -mt-5 rounded-t-3xl bg-white px-4 pt-3.5">
        <div className="mx-auto mb-3.5 h-1 w-9 rounded-full bg-[#bdc9c6]/60" />

        {authLoading ? (
          <div className="space-y-4 py-4 animate-pulse" aria-busy="true">
            <div className="h-12 rounded-2xl bg-[#f2f4f4]" />
            <div className="h-12 rounded-2xl bg-[#f2f4f4]" />
            <div className="h-12 rounded-2xl bg-[#f2f4f4]" />
          </div>
        ) : !user ? (
          <div className="space-y-3 pb-4">
            <p className="text-[12px] text-[#3e4947]">
              Sign in first so riders can see your reliability badge.
            </p>
            <SignInCard />
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="divide-y divide-[#bdc9c6]/40"
          >
            {/* Route Selector Row */}
            <div className="space-y-2.5 pb-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase text-[#3e4947]">
                  Corridor
                </span>
              </div>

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
                  Departure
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
                    fn: () => defaultLocalDateTime(10),
                  },
                  {
                    id: "20m",
                    label: "In 20 min",
                    fn: () => defaultLocalDateTime(20),
                  },
                  {
                    id: "45m",
                    label: "In 45 min",
                    fn: () => defaultLocalDateTime(45),
                  },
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
                  <span className="text-[18px] font-bold text-[#3e4947]">₹</span>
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

              <div className="space-y-1">
                <input
                  id="whatsapp"
                  aria-label="WhatsApp number"
                  type="tel"
                  className="h-11 w-full rounded-xl border-0 bg-[#f2f4f4] px-3.5 text-[14px] tabular-nums text-[#191c1d] placeholder:text-[#3e4947] focus:outline-none focus:ring-2 focus:ring-[#0f766e]"
                  placeholder="WhatsApp number (optional, e.g. +919876543210)"
                  value={phoneWhatsapp}
                  onChange={(e) => setPhoneWhatsapp(e.target.value)}
                />
                <p className="px-1 text-[11px] text-[#3e4947]">
                  Shared only with approved ride-mates after you accept them.
                </p>
              </div>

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

            {error && (
              <div className="py-3">
                <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {error}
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
        )}
      </div>
    </div>
  );
}
