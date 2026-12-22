import { expect, it } from "vitest";

import { datesFor, summarize } from "./period";

it("uses the full Monday through Sunday week across year boundaries", () => {
  expect(datesFor("2027-01-03", true)).toEqual([
    "2026-12-28",
    "2026-12-29",
    "2026-12-30",
    "2026-12-31",
    "2027-01-01",
    "2027-01-02",
    "2027-01-03",
  ]);
  expect(datesFor("2027-01-03", false)).toEqual(["2027-01-03"]);
});
it("keeps closed seconds exact across projects, pending timers and weekends", () => {
  const e = {
    date: "2027-01-03",
    projectPublicId: "p",
    project: "Project",
    title: "Card",
    client: "Client",
    cardPublicId: "c",
    seconds: 181,
    billable: true,
    running: false,
  };
  const result = summarize(
    [
      {
        workspacePublicId: "a",
        entries: [
          e,
          { ...e, seconds: 1, billable: false },
          { ...e, running: true },
          { ...e, date: "2027-01-04" },
        ],
      },
      { workspacePublicId: "b", entries: [{ ...e, date: "2026-12-28" }] },
    ],
    datesFor(e.date, true),
  );
  expect(result.total).toBe(363);
  expect(result.billable).toBe(362);
  expect(result.internal).toBe(1);
  expect(result.rows).toHaveLength(2);
  expect(result.totals).toEqual([181, 0, 0, 0, 0, 0, 182]);
  expect(result.running).toHaveLength(1);
});
