import { describe, expect, it } from "vitest";

import {
  defaultManualForm,
  elapsedSecondsForOpenCard,
  nextIdempotencyKey,
  offsetDateTime,
  resolveWorkTypeSelection,
  toDateTimeLocal,
} from "./card-time-ui";

describe("card time UI helpers", () => {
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
    expect(form.durationSeconds).toBe("");
    expect(form.endAt).toBe("2026-09-10T15:30:07");
    expect(form.beginAt).toBe("2026-09-10T14:30:07");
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
