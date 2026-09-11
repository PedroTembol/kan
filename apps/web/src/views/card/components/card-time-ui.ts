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
  durationSeconds: string;
  beginAt: string;
  endAt: string;
} {
  const end = new Date(now.getTime());
  const begin = new Date(now.getTime() - 60 * 60 * 1000);
  return {
    userDate: puertoRicoToday(now),
    durationSeconds: "",
    beginAt: `${puertoRicoToday(begin)}T${puertoRicoClock(begin)}`,
    endAt: `${puertoRicoToday(end)}T${puertoRicoClock(end)}`,
  };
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
