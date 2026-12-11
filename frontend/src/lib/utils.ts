import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatTimeIST(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function formatDateTimeIST(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const now = new Date();
  const dateStr = date.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
  });
  const todayStr = now.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
  });
  const tomorrow = new Date(now.getTime() + 86400000);
  const tomorrowStr = tomorrow.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
  });

  const prefix =
    dateStr === todayStr
      ? "Today"
      : dateStr === tomorrowStr
      ? "Tomorrow"
      : dateStr;
  return `${prefix}, ${formatTimeIST(iso)}`;
}

export function whatsappLink(phone: string, text?: string): string {
  const digits = phone.replace(/[^\d]/g, "");
  const normalized =
    digits.length === 10 ? `91${digits}` : digits;
  const query = text ? `?text=${encodeURIComponent(text)}` : "";
  return `https://wa.me/${normalized}${query}`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatCountdown(iso: string): string | null {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(diffMs)) return null;
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < -15 || diffMin > 180) return null;
  if (diffMin <= 0) return "Departing now";
  if (diffMin < 60) return `In ${diffMin}m`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return m > 0 ? `In ${h}h ${m}m` : `In ${h}h`;
}

export const CORRIDOR_PRESETS = [
  {
    label: "Plat. 1 → UL CyberPark",
    originMatch: "Platform 1 Exit",
    destMatch: "UL CyberPark",
  },
  {
    label: "KSRTC → Govt. Cyberpark",
    originMatch: "KSRTC Bus Stand",
    destMatch: "Govt. Cyberpark",
  },
  {
    label: "Thondayad → HiLITE City",
    originMatch: "Thondayad Bypass",
    destMatch: "HiLITE",
  },
] as const;

