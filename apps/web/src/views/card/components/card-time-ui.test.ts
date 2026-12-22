import { describe, expect, it } from "vitest";

import {
  defaultManualForm,
  elapsedSecondsForOpenCard,
  formatDurationInput,
  formatElapsed,
  nextIdempotencyKey,
  offsetDateTime,
  parseDurationInput,
  resolveWorkTypeSelection,
  toDateTimeLocal,
  validInterval,
} from "./card-time-ui";

describe("card time UI helpers", () => {
  it("keeps seconds in individual and team totals", () => {
    expect(formatElapsed(181)).toBe("00:03:01");
    expect(formatElapsed(360061)).toBe("100:01:01");
  });

  it("requires both endpoints and a positive Puerto Rico interval", () => {
    const begin = "2026-09-10T23:59:59";
    expect(validInterval(begin, "")).toBe(false);
    expect(validInterval(begin, begin)).toBe(false);
    expect(validInterval(begin, "2026-09-10T23:59")).toBe(false);
    expect(validInterval(begin, "2026-09-11T00:00")).toBe(true);
  });

  it("adds the live segment only when the timer runs on the open card", () => {
    const startedAt = "2026-09-10T14:00:00.000-04:00";
    const nowMs = Date.parse("2026-09-10T14:00:10.000-04:00");
    expect(
      elapsedSecondsForOpenCard({
        cardAccumulatedSeconds: 20,
        openCardPublicId: "cardA",
        running: { cardPublicId: "cardA", startedAt },
        nowMs,
      }),
    ).toBe(30);
    expect(
      elapsedSecondsForOpenCard({
        cardAccumulatedSeconds: 20,
        openCardPublicId: "cardA",
        running: { cardPublicId: "cardB", startedAt },
        nowMs,
      }),
    ).toBe(20);
  });

  it("does not auto-select a work type when the default is invalid", () => {
    expect(
      resolveWorkTypeSelection({
        defaultWorkTypePublicId: "worktype-des01",
        defaultWorkTypeValid: true,
      }),
    ).toBe("worktype-des01");
    expect(
      resolveWorkTypeSelection({
        defaultWorkTypePublicId: "worktype-des01",
        defaultWorkTypeValid: false,
      }),
    ).toBe("");
  });

  it("keeps the same idempotency key until success or a material change", () => {
    const current = "11111111-1111-4111-8111-111111111111";
    expect(nextIdempotencyKey(current, {})).toBe(current);
    expect(nextIdempotencyKey(current, { succeeded: true })).not.toBe(current);
    expect(nextIdempotencyKey(current, { materialChange: true })).not.toBe(
      current,
    );
  });

  it("builds a Puerto Rico form without hardcoded demo values", () => {
    const form = defaultManualForm(new Date("2026-09-10T15:30:07.000-04:00"));
    expect(form.userDate).toBe("2026-09-10");
    expect(form.duration).toBe("");
    expect(form.endAt).toBe("2026-09-10T15:30:07");
    expect(form.beginAt).toBe("2026-09-10T14:30:07");
  });

  it("parses H:MM and H:MM:SS and formats stored seconds back", () => {
    expect(parseDurationInput("1:20")).toEqual({ ok: true, seconds: 4800 });
    expect(parseDurationInput("0:30")).toEqual({ ok: true, seconds: 1800 });
    expect(parseDurationInput("0:03:01")).toEqual({ ok: true, seconds: 181 });
    expect(parseDurationInput("24:00")).toEqual({ ok: true, seconds: 86400 });
    expect(formatDurationInput(4800)).toBe("1:20");
    expect(formatDurationInput(181)).toBe("0:03:01");
    expect(formatDurationInput(1800)).toBe("0:30");
    expect(parseDurationInput(formatDurationInput(181))).toEqual({
      ok: true,
      seconds: 181,
    });
    expect(parseDurationInput(formatDurationInput(4800))).toEqual({
      ok: true,
      seconds: 4800,
    });
  });

  it("rejects empty, bare, zero, decimal, and malformed durations", () => {
    expect(parseDurationInput("")).toEqual({ ok: false, error: "empty" });
    expect(parseDurationInput("   ")).toEqual({ ok: false, error: "empty" });
    expect(parseDurationInput("181")).toEqual({ ok: false, error: "invalid" });
    expect(parseDurationInput("20")).toEqual({ ok: false, error: "invalid" });
    expect(parseDurationInput("1.20")).toEqual({ ok: false, error: "invalid" });
    expect(parseDurationInput("-1:20")).toEqual({
      ok: false,
      error: "invalid",
    });
    expect(parseDurationInput("1:60")).toEqual({ ok: false, error: "invalid" });
    expect(parseDurationInput("1:20:60")).toEqual({
      ok: false,
      error: "invalid",
    });
    expect(parseDurationInput("0:00")).toEqual({ ok: false, error: "zero" });
    expect(parseDurationInput("0:00:00")).toEqual({ ok: false, error: "zero" });
    expect(parseDurationInput("24:00:01")).toEqual({
      ok: false,
      error: "too_long",
    });
  });

  it("round-trips a 181-second 09:00:00–09:03:01 interval through datetime-local", () => {
    const beginIso = "2026-09-10T09:00:00.000-04:00";
    const endIso = "2026-09-10T09:03:01.000-04:00";
    expect(toDateTimeLocal(beginIso)).toBe("2026-09-10T09:00:00");
    expect(toDateTimeLocal(endIso)).toBe("2026-09-10T09:03:01");
    expect(offsetDateTime(toDateTimeLocal(beginIso))).toBe(beginIso);
    expect(offsetDateTime(toDateTimeLocal(endIso))).toBe(endIso);
    expect(offsetDateTime("2026-09-10T09:03")).toBe(
      "2026-09-10T09:03:00.000-04:00",
    );
  });
});
