"use client";

import React, { useId } from "react";
import { cn } from "@/lib/utils";

interface BrandMarkProps {
  size?: number;
  className?: string;
  variant?: "default" | "light-ring";
}

/**
 * Geometric QST (QuickShare) app mark exported from the Stitch Brand Identity spec.
 * Combines a circular "Q" route loop with pickup/drop fare-split nodes.
 */
export function BrandMark({
  size = 28,
  className,
  variant = "default",
}: BrandMarkProps) {
  const gradId = useId();
  const strokeWidth = size <= 28 ? 11 : 10;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("shrink-0", className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={gradId}
          x1="0"
          y1="0"
          x2="128"
          y2="128"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#005c55" />
          <stop offset="100%" stopColor="#0f766e" />
        </linearGradient>
      </defs>
      <rect width="128" height="128" rx="28" fill={`url(#${gradId})`} />
      <rect
        x="2"
        y="2"
        width="124"
        height="124"
        rx="26"
        stroke="#a3faef"
        strokeOpacity={variant === "light-ring" ? 0.42 : 0.25}
        strokeWidth="2.5"
      />
      <path
        d="M64 26C43.013 26 26 43.013 26 64C26 84.987 43.013 102 64 102C73.1 102 81.45 98.8 88 93.46"
        stroke="#ffffff"
        strokeLinecap="round"
        strokeWidth={strokeWidth}
      />
      <path
        d="M64 26C84.987 26 102 43.013 102 64C102 72.1 99.46 79.6 95.14 85.76"
        stroke="#a3faef"
        strokeLinecap="round"
        strokeWidth={strokeWidth}
      />
      <path
        d="M72 74L98 100"
        stroke="#ffb95f"
        strokeLinecap="round"
        strokeWidth={strokeWidth}
      />
      <path
        d="M50 64H78"
        stroke="#a3faef"
        strokeLinecap="round"
        strokeWidth={size <= 28 ? 8 : 7}
      />
      <circle cx="50" cy="64" r="5" fill="#ffffff" />
      <circle cx="78" cy="64" r="5" fill="#ffb95f" />
    </svg>
  );
}

interface BrandLockupProps {
  tone?: "dark" | "light";
  size?: "sm" | "md" | "lg";
  subtitle?: string;
  showBadge?: boolean;
  className?: string;
}

/**
 * Horizontal QuickShare (QST) wordmark lockup for spatial headers, sign-in cards, and banners.
 */
export function BrandLockup({
  tone = "dark",
  size = "sm",
  subtitle,
  showBadge = true,
  className,
}: BrandLockupProps) {
  const iconSize = size === "lg" ? 44 : size === "md" ? 34 : 28;
  const isDarkSurface = tone === "dark";

  return (
    <div className={cn("inline-flex min-w-0 items-center gap-2", className)}>
      <BrandMark
        size={iconSize}
        variant={isDarkSurface ? "light-ring" : "default"}
        className="shadow-sm"
      />
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              "font-display truncate font-bold tracking-tight",
              size === "lg"
                ? "text-[20px] leading-tight"
                : size === "md"
                ? "text-[17px] leading-tight"
                : "text-[15px] leading-none",
              isDarkSurface ? "text-white" : "text-[#191c1d]"
            )}
          >
            QuickShare
          </span>
          {showBadge && (
            <span
              className={cn(
                "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tracking-wide",
                isDarkSurface
                  ? "border border-[#a3faef]/30 bg-[#00201d]/60 text-[#a3faef]"
                  : "bg-[#a8ece4] text-[#00504a]"
              )}
            >
              QST
            </span>
          )}
        </div>
        {subtitle && (
          <p
            className={cn(
              "mt-0.5 truncate text-[11px] font-medium leading-none",
              isDarkSurface ? "text-[#a3faef]" : "text-[#3e4947]"
            )}
          >
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}
