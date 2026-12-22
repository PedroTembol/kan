export function liveDeltaSeconds(startedAt: string, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - Date.parse(startedAt)) / 1000));
}

export function elapsedSecondsForOpenCard(input: {
  cardAccumulatedSeconds: number;
  openCardPublicId: string;
  running: { cardPublicId: string; startedAt: string } | null;
  nowMs: number;
}): number {
  const accumulated = Math.max(0, Math.floor(input.cardAccumulatedSeconds));
  if (input.running?.cardPublicId !== input.openCardPublicId) {
    return accumulated;
  }
  return accumulated + liveDeltaSeconds(input.running.startedAt, input.nowMs);
}

export function resolveWorkTypeSelection(input: {
  defaultWorkTypePublicId: string | null;
  defaultWorkTypeValid: boolean;
}): string {
  return input.defaultWorkTypeValid
    ? (input.defaultWorkTypePublicId ?? "")
    : "";
}

export function nextIdempotencyKey(
  current: string,
  input: { succeeded?: boolean; materialChange?: boolean },
): string {
  if (input.succeeded || input.materialChange || !current) {
    return crypto.randomUUID();
  }
  return current;
}

export function puertoRicoToday(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/Puerto_Rico" });
}

export function puertoRicoClock(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Puerto_Rico",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const hour = parts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  const second = parts.find((part) => part.type === "second")?.value ?? "00";
  return `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}:${second.padStart(2, "0")}`;
}

export function defaultManualForm(now = new Date()): {
  userDate: string;
  duration: string;
  beginAt: string;
  endAt: string;
} {
  const end = new Date(now.getTime());
  const begin = new Date(now.getTime() - 60 * 60 * 1000);
  return {
    userDate: puertoRicoToday(now),
    duration: "",
    beginAt: `${puertoRicoToday(begin)}T${puertoRicoClock(begin)}`,
    endAt: `${puertoRicoToday(end)}T${puertoRicoClock(end)}`,
  };
}

export const MAX_DURATION_SECONDS = 24 * 60 * 60;
const DURATION_H_MM = /^(\d+):([0-5]\d)$/;
const DURATION_H_MM_SS = /^(\d+):([0-5]\d):([0-5]\d)$/;

export type DurationInputError = "empty" | "invalid" | "zero" | "too_long";

export function formatDurationInput(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const remainder = safe % 60;
  const clock = `${hours}:${String(minutes).padStart(2, "0")}`;
  if (remainder === 0) return clock;
  return `${clock}:${String(remainder).padStart(2, "0")}`;
}

export function parseDurationInput(
  raw: string,
): { ok: true; seconds: number } | { ok: false; error: DurationInputError } {
  const value = raw.trim();
  if (!value) return { ok: false, error: "empty" };
  if (value.startsWith("-") || /[.,]/.test(value)) {
    return { ok: false, error: "invalid" };
  }
  const withSeconds = DURATION_H_MM_SS.exec(value);
  const hoursMinutes = withSeconds ?? DURATION_H_MM.exec(value);
  if (!hoursMinutes) return { ok: false, error: "invalid" };
  const hours = Number(hoursMinutes[1]);
  const minutes = Number(hoursMinutes[2]);
  const seconds = withSeconds ? Number(withSeconds[3]) : 0;
  const total = hours * 3600 + minutes * 60 + seconds;
  if (total < 1) return { ok: false, error: "zero" };
  if (total > MAX_DURATION_SECONDS) return { ok: false, error: "too_long" };
  return { ok: true, seconds: total };
}

const DATETIME_LOCAL =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.\d+)?)?$/;

export function offsetDateTime(value: string): string {
  const match = DATETIME_LOCAL.exec(value.trim());
  if (!match) {
    throw new Error("The local datetime must include a date and time");
  }
  return `${match[1]}:${match[2] ?? "00"}.000-04:00`;
}

export function toDateTimeLocal(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${puertoRicoToday(date)}T${puertoRicoClock(date)}`;
}

export function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return [Math.floor(safe / 3600), Math.floor(safe / 60) % 60, safe % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

export function validInterval(begin: string, end: string): boolean {
  if (!DATETIME_LOCAL.test(begin) || !DATETIME_LOCAL.test(end)) return false;
  return Date.parse(offsetDateTime(end)) > Date.parse(offsetDateTime(begin));
}
