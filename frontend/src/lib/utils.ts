import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const IST_TIMEZONE = "Asia/Kolkata";

const NAIVE_ISO_RE =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
const DATETIME_LOCAL_RE =
  /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?$/;

const istPartsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: IST_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Parse an API ISO timestamp safely, treating naive timestamps as UTC. */
export function parseUtcDate(iso: string): Date {
  const trimmed = iso.trim();
  if (!trimmed) return new Date(NaN);
  if (NAIVE_ISO_RE.test(trimmed)) {
    return new Date(`${trimmed.replace(" ", "T")}Z`);
  }
  const normalized = trimmed.includes(" ")
    ? trimmed.replace(" ", "T")
    : trimmed;
  return new Date(normalized);
}

function getISTParts(date: Date): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
} {
  const parts = istPartsFormatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      map[part.type] = part.value;
    }
  }
  return {
    year: map.year ?? "1970",
    month: map.month ?? "01",
    day: map.day ?? "01",
    hour: map.hour === "24" ? "00" : (map.hour ?? "00"),
    minute: map.minute ?? "00",
  };
}

export function getLiveISTHour(date: Date = new Date()): number {
  return Number(getISTParts(date).hour);
}

export function toISTDateTimeInput(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  const p = getISTParts(date);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export function getISTDateTimeInputOffset(offsetMinutes = 20): string {
  return toISTDateTimeInput(new Date(Date.now() + offsetMinutes * 60_000));
}

export function getTomorrowMorningISTDateTimeInput(
  hour = 8,
  minute = 30
): string {
  const tomorrow = new Date(Date.now() + 86_400_000);
  const p = getISTParts(tomorrow);
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  return `${p.year}-${p.month}-${p.day}T${hh}:${mm}`;
}

/** Parse a `datetime-local` value (`YYYY-MM-DDTHH:mm`) as Asia/Kolkata (+05:30). */
export function parseISTDateTimeInput(value: string): Date {
  const trimmed = value.trim();
  const match = DATETIME_LOCAL_RE.exec(trimmed);
  if (!match) return parseUtcDate(trimmed);
  const [, datePart, timePart, secPart = "00"] = match;
  return new Date(`${datePart}T${timePart}:${secPart}+05:30`);
}

function getISTCalendarLabel(date: Date, now: Date = new Date()): string {
  const p = getISTParts(date);
  const nowP = getISTParts(now);
  const tomorrowP = getISTParts(new Date(now.getTime() + 86_400_000));

  const dateKey = `${p.year}-${p.month}-${p.day}`;
  const todayKey = `${nowP.year}-${nowP.month}-${nowP.day}`;
  const tomorrowKey = `${tomorrowP.year}-${tomorrowP.month}-${tomorrowP.day}`;

  if (dateKey === todayKey) return "Today";
  if (dateKey === tomorrowKey) return "Tomorrow";

  return date.toLocaleDateString("en-IN", {
    timeZone: IST_TIMEZONE,
    day: "numeric",
    month: "short",
    ...(p.year !== nowP.year ? { year: "numeric" } : {}),
  });
}

export function formatTimeIST(iso: string): string {
  const date = parseUtcDate(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString("en-IN", {
    timeZone: IST_TIMEZONE,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function formatDateTimeIST(iso: string): string {
  const date = parseUtcDate(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const prefix = getISTCalendarLabel(date);
  return `${prefix}, ${formatTimeIST(iso)}`;
}

export function isValidPhoneNumber(phone: string): boolean {
  const cleaned = phone.trim().replace(/[\s\-().]+/g, "");
  return /^\+?[0-9]{10,15}$/.test(cleaned);
}

export function whatsappLink(phone: string, text?: string): string {
  const digits = phone.replace(/[^\d]/g, "");
  if (digits.length < 10 || digits.length > 15) {
    return "#";
  }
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
  const diffMs = parseUtcDate(iso).getTime() - Date.now();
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
  const date = parseUtcDate(iso);
  if (Number.isNaN(date.getTime())) {
    return { time: iso, period: "", dayPrefix: null };
  }
  const formatted = date.toLocaleTimeString("en-IN", {
    timeZone: IST_TIMEZONE,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const [timePart = formatted, periodPart = ""] = formatted.split(/\s+/);

  const label = getISTCalendarLabel(date);
  const dayPrefix = label === "Today" ? null : label;

  return {
    time: timePart,
    period: periodPart.toUpperCase(),
    dayPrefix,
  };
}


