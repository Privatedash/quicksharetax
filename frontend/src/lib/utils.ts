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
    label: "Plat. 1 → CyberPark",
    originMatch: "Platform 1 Exit",
    destMatch: "UL CyberPark",
  },
  {
    label: "KSRTC → Cyberpark",
    originMatch: "KSRTC Bus Stand",
    destMatch: "Govt. Cyberpark",
  },
  {
    label: "Thondayad → HiLITE",
    originMatch: "Thondayad Bypass",
    destMatch: "HiLITE",
  },
] as const;

const SHORT_HUB_RULES: [string, string][] = [
  ["Platform 1 Exit", "Plat. 1 Stn"],
  ["Platform 4 Exit", "Plat. 4 Stn"],
  ["KSRTC Bus Stand", "KSRTC Stand"],
  ["Mananchira", "Mananchira"],
  ["Medical College", "Med. College"],
  ["Thondayad Bypass", "Thondayad"],
  ["Palazhi Junction", "Palazhi"],
  ["UL CyberPark", "UL CyberPark"],
  ["Govt. Cyberpark", "Govt. Cyberpark"],
  ["HiLITE", "HiLITE Park"],
];

export function formatShortHubName(name: string): string {
  for (const [match, short] of SHORT_HUB_RULES) {
    if (name.includes(match)) return short;
  }
  return name;
}

export function formatTimePartsIST(iso: string): {
  time: string;
  period: string;
  dayPrefix: string | null;
} {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return { time: iso, period: "", dayPrefix: null };
  }
  const formatted = date.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const [timePart = formatted, periodPart = ""] = formatted.split(/\s+/);

  const now = new Date();
  const opts: Intl.DateTimeFormatOptions = {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
  };
  const dateStr = date.toLocaleDateString("en-IN", opts);
  const todayStr = now.toLocaleDateString("en-IN", opts);
  const tomorrowStr = new Date(now.getTime() + 86400000).toLocaleDateString(
    "en-IN",
    opts
  );
  const dayPrefix =
    dateStr === todayStr
      ? null
      : dateStr === tomorrowStr
      ? "Tomorrow"
      : dateStr;

  return {
    time: timePart,
    period: periodPart.toUpperCase(),
    dayPrefix,
  };
}


