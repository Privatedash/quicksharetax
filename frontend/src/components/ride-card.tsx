"use client";

import React from "react";
import Link from "next/link";
import { BadgeCheck } from "lucide-react";
import {
  cn,
  formatCountdown,
  formatShortHubName,
  formatTimePartsIST,
  getInitials,
  parseUtcDate,
} from "@/lib/utils";
import type { Ride } from "@/lib/types";

const AVATAR_TONES = [
  "bg-[#a8ece4] text-[#266d67]",
  "bg-[#e6e8e8] text-[#191c1d]",
  "bg-[#ffddb8] text-[#2a1700]",
  "bg-[#9cf2e8] text-[#00201d]",
];

function getCompactCountdown(iso: string): {
  label: string;
  urgency: "soon" | "upcoming" | "later";
} | null {
  const diffMs = parseUtcDate(iso).getTime() - Date.now();
  if (!Number.isFinite(diffMs)) return null;
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < -15 || diffMin > 180) return null;
  if (diffMin <= 0) return { label: "Now", urgency: "soon" };
  if (diffMin <= 25) return { label: `${diffMin}m`, urgency: "soon" };
  if (diffMin < 60) return { label: `${diffMin}m`, urgency: "upcoming" };
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return {
    label: m > 0 ? `${h}h ${m}m` : `${h}h`,
    urgency: "later",
  };
}

export function RideCard({
  ride,
  onQuickJoin,
  joining = false,
}: {
  ride: Ride;
  onQuickJoin?: (rideId: number) => void;
  joining?: boolean;
}) {
  const isAuto = ride.vehicle_type === "AUTO_3";
  const timeParts = formatTimePartsIST(ride.departure_time);
  const compactCountdown =
    ride.status !== "COMPLETED" && ride.status !== "CANCELLED"
      ? getCompactCountdown(ride.departure_time)
      : null;
  const fallbackCountdown =
    !compactCountdown &&
    ride.status !== "COMPLETED" &&
    ride.status !== "CANCELLED"
      ? formatCountdown(ride.departure_time)
      : null;

  const seatsLeft = Math.max(0, ride.total_seats - ride.seats_filled);
  const canJoin =
    !ride.my_status &&
    ["OPEN", "READY_TO_BOOK"].includes(ride.status) &&
    seatsLeft > 0;

  const avatarTone = AVATAR_TONES[ride.creator.id % AVATAR_TONES.length];
  const sublineParts = [
    ride.origin_hub.landmark_note || null,
    isAuto ? "Auto" : "Cab",
    ride.train_or_bus_note || `${ride.total_seats}-seater`,
  ].filter(Boolean);

  return (
    <article className="group -mx-4 flex items-start gap-3.5 px-4 py-4 transition-colors hover:bg-[#f2f4f4]/50">
      {/* Left Time Rail */}
      <Link
        href={`/rides/${ride.id}`}
        className="flex w-14 shrink-0 flex-col items-start pt-0.5"
      >
        <span className="font-display tabular-nums text-[18px] font-bold leading-none text-[#191c1d]">
          {timeParts.time}
        </span>
        <span className="mt-0.5 text-[11px] font-medium text-[#3e4947]">
          {timeParts.period}
          {timeParts.dayPrefix ? ` · ${timeParts.dayPrefix}` : ""}
        </span>
        {compactCountdown ? (
          <span
            className={cn(
              "mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold",
              compactCountdown.urgency === "soon"
                ? "text-[#734700]"
                : compactCountdown.urgency === "upcoming"
                ? "text-[#005c55]"
                : "text-[#3e4947]"
            )}
          >
            {compactCountdown.urgency !== "later" && (
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  compactCountdown.urgency === "soon"
                    ? "bg-[#945d00]"
                    : "bg-[#0f766e]"
                )}
              />
            )}
            {compactCountdown.label}
          </span>
        ) : fallbackCountdown ? (
          <span className="mt-1.5 text-[11px] font-medium text-[#3e4947]">
            {fallbackCountdown}
          </span>
        ) : null}
      </Link>

      {/* Right Open Content */}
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
            <span
              className={cn(
                "mt-0.5 block tabular-nums text-[11px]",
                ride.status === "COMPLETED" || ride.status === "CANCELLED"
                  ? "font-medium text-[#3e4947]"
                  : seatsLeft === 1
                  ? "font-semibold text-[#734700]"
                  : "font-medium text-[#3e4947]"
              )}
            >
              {ride.status === "COMPLETED"
                ? "Completed"
                : ride.status === "CANCELLED"
                ? "Cancelled"
                : ride.status === "BOOKED"
                ? "Booked"
                : seatsLeft === 0
                ? "Full"
                : seatsLeft === 1
                ? "1 seat left"
                : `${seatsLeft} seats left`}
            </span>
          </div>
        </Link>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <Link
            href={`/rides/${ride.id}`}
            className="flex min-w-0 flex-1 items-center gap-1.5"
          >
            <div
              className={cn(
                "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
                avatarTone
              )}
            >
              {getInitials(ride.creator.name)}
            </div>
            <span className="truncate text-[12px] font-medium text-[#191c1d]">
              {ride.creator.name}
            </span>
            {ride.creator.work_email_verified && (
              <BadgeCheck
                className="h-3.5 w-3.5 shrink-0 text-[#0f766e]"
                aria-label="Verified work email"
              />
            )}
            {ride.gender_preference === "WOMEN_ONLY" ? (
              <span className="inline-flex shrink-0 items-center rounded bg-[#ffdad6]/85 px-1.5 py-0.5 text-[11px] font-semibold text-[#93000a]">
                Women
              </span>
            ) : (
              <span className="shrink-0 text-[12px] font-medium text-[#3e4947]">
                · {ride.creator.completed_rides}{" "}
                {ride.creator.completed_rides === 1 ? "ride" : "rides"}
              </span>
            )}
          </Link>

          {ride.my_status ? (
            <Link
              href={`/rides/${ride.id}`}
              className={cn(
                "shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold transition-all active:scale-95",
                ride.my_status === "DECLINED" || ride.my_status === "NO_SHOW"
                  ? "bg-[#e6e8e8] text-[#3e4947]"
                  : "bg-[#a8ece4] text-[#266d67]"
              )}
            >
              {ride.my_role === "OWNER"
                ? "Your Ride"
                : ride.my_status === "REQUESTED"
                ? "Requested ✓"
                : ride.my_status === "CHECKED_IN"
                ? "Checked In ✓"
                : ride.my_status === "APPROVED"
                ? "Approved"
                : ride.my_status.replace("_", " ")}
            </Link>
          ) : canJoin ? (
            onQuickJoin ? (
              <button
                type="button"
                disabled={joining}
                onClick={() => onQuickJoin(ride.id)}
                className="shrink-0 cursor-pointer rounded-full bg-[#0f766e] px-3.5 py-1.5 text-[12px] font-semibold text-white transition-all hover:bg-[#005c55] active:scale-95 disabled:opacity-60"
              >
                {joining ? "Joining..." : `Join · ₹${ride.per_person_fare}`}
              </button>
            ) : (
              <Link
                href={`/rides/${ride.id}`}
                className="shrink-0 rounded-full bg-[#0f766e] px-3.5 py-1.5 text-[12px] font-semibold text-white transition-all hover:bg-[#005c55] active:scale-95"
              >
                Join · ₹{ride.per_person_fare}
              </Link>
            )
          ) : (
            <Link
              href={`/rides/${ride.id}`}
              className="shrink-0 rounded-full bg-[#f2f4f4] px-3 py-1.5 text-[12px] font-semibold text-[#3e4947] transition-all hover:bg-[#eceeee]"
            >
              Details
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}
