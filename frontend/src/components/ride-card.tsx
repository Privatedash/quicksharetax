"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Clock,
  Route,
  ShieldCheck,
  TrainFront,
  CarFront,
  Sparkles,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn, formatCountdown, formatDateTimeIST, getInitials } from "@/lib/utils";
import type { Ride } from "@/lib/types";

const STATUS_STYLE: Record<
  Ride["status"],
  { label: string; variant: "default" | "amber" | "emerald" | "slate" | "rose" }
> = {
  OPEN: { label: "Open", variant: "default" },
  READY_TO_BOOK: { label: "Ready to Book", variant: "amber" },
  BOOKED: { label: "Booked", variant: "emerald" },
  COMPLETED: { label: "Completed", variant: "slate" },
  CANCELLED: { label: "Cancelled", variant: "rose" },
};

export function RideCard({ ride }: { ride: Ride }) {
  const statusInfo = STATUS_STYLE[ride.status];
  const isAuto = ride.vehicle_type === "AUTO_3";
  const countdown =
    ride.status !== "COMPLETED" && ride.status !== "CANCELLED"
      ? formatCountdown(ride.departure_time)
      : null;
  const canJoin =
    !ride.my_status &&
    ["OPEN", "READY_TO_BOOK"].includes(ride.status) &&
    ride.seats_filled < ride.total_seats;

  return (
    <Link href={`/rides/${ride.id}`} className="block group">
      <Card className="transition-all group-hover:border-[#0F766E]/60 group-hover:shadow-sm">
        <CardContent className="p-4 space-y-3">
          {/* Top row: Badges & Per-Person Fare */}
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
              <Badge variant={isAuto ? "amber" : "slate"}>
                <CarFront className="h-3 w-3" />
                {isAuto ? "Auto · 3 seats" : "Cab · 4 seats"}
              </Badge>
              {ride.gender_preference === "WOMEN_ONLY" && (
                <Badge variant="pink">
                  <Sparkles className="h-3 w-3" />
                  Women Only
                </Badge>
              )}
            </div>

            <div className="text-right shrink-0">
              <div className="font-display tabular-nums text-xl font-extrabold leading-none text-[#005C55]">
                ₹{ride.per_person_fare}
                <span className="ml-0.5 font-sans text-[11px] font-semibold text-slate-500">
                  /person
                </span>
              </div>
              <div className="mt-0.5 tabular-nums text-[10px] font-medium text-slate-400">
                Est. ₹{ride.estimated_total_fare} total
              </div>
            </div>
          </div>

          {/* Route Strip */}
          <div className="rounded-xl border border-slate-200/70 bg-[#F6F8F8] px-3 py-2.5">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Route className="h-4 w-4 shrink-0 text-[#0F766E]" />
              <span className="line-clamp-1 flex-1">{ride.origin_hub.name}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="line-clamp-1 flex-1 text-right">
                {ride.destination_hub.name}
              </span>
            </div>
          </div>

          {/* Departure & Visual Seat Dots */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <Clock className="h-3.5 w-3.5 text-[#0F766E]" />
              <span>{formatDateTimeIST(ride.departure_time)}</span>
              {countdown && (
                <span className="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F766E]">
                  {countdown}
                </span>
              )}
            </div>

            <div
              className="flex items-center gap-1.5 font-semibold text-slate-700"
              aria-label={`${ride.seats_filled} of ${ride.total_seats} seats filled`}
            >
              <span className="flex items-center gap-1">
                {Array.from({ length: ride.total_seats }).map((_, i) => (
                  <span
                    key={i}
                    className={cn(
                      "h-2.5 w-2.5 rounded-full transition-colors",
                      i < ride.seats_filled ? "bg-[#0F766E]" : "bg-slate-200"
                    )}
                  />
                ))}
              </span>
              <span className="tabular-nums text-[11px] text-slate-600">
                {ride.seats_filled}/{ride.total_seats} seats
              </span>
            </div>
          </div>

          {ride.train_or_bus_note && (
            <div className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 border border-amber-200/70">
              <TrainFront className="h-3.5 w-3.5 shrink-0 text-amber-700" />
              <span className="truncate">{ride.train_or_bus_note}</span>
            </div>
          )}

          {/* Footer: Owner reliability + Action / My status */}
          <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs">
            <div className="flex items-center gap-2 text-slate-600 min-w-0">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#A8ECE4]/60 text-[11px] font-extrabold text-[#005C55]">
                {getInitials(ride.creator.name)}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1 font-semibold text-slate-900 truncate">
                  <span className="truncate">{ride.creator.name}</span>
                  {ride.creator.work_email_verified && (
                    <ShieldCheck
                      className="h-3.5 w-3.5 shrink-0 text-[#0F766E]"
                      aria-label="Verified work email"
                    />
                  )}
                </div>
                <div className="text-[11px] text-slate-500">
                  {ride.creator.completed_rides} rides completed
                </div>
              </div>
            </div>

            {ride.my_status ? (
              <Badge
                variant={
                  ride.my_status === "CHECKED_IN" ||
                  ride.my_status === "APPROVED"
                    ? "emerald"
                    : ride.my_status === "REQUESTED"
                    ? "amber"
                    : "slate"
                }
              >
                {ride.my_role === "OWNER"
                  ? "Your Ride"
                  : ride.my_status.replace("_", " ")}
              </Badge>
            ) : canJoin ? (
              <span className="inline-flex items-center gap-1 rounded-xl bg-[#0F766E] px-3 py-1.5 text-xs font-semibold text-white transition-colors group-hover:bg-[#0D5C56]">
                Join Ride
              </span>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

