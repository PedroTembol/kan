export function shiftDate(value: string, days: number) {
  const date = new Date(value + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function datesFor(value: string, weekly: boolean) {
  if (!weekly) return [value];
  const offset = (new Date(value + "T12:00:00Z").getUTCDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => shiftDate(value, i - offset));
}

interface Entry {
  cardPublicId: string | null;
  title: string | null;
  projectPublicId: string;
  project: string;
  client: string;
  date: string;
  seconds: number;
  running: boolean;
  billable?: boolean;
}
interface Group {
  workspacePublicId: string;
  entries: Entry[];
}

export function summarize(groups: Group[], dates: string[]) {
  const rows = new Map<
    string,
    {
      key: string;
      entry: Entry;
      workspace: string;
      cells: number[];
      total: number;
    }
  >();
  const totals = dates.map(() => 0);
  let total = 0,
    billable = 0,
    internal = 0;
  const running: { entry: Entry; workspace: string }[] = [];
  for (const group of groups) {
    for (const entry of group.entries) {
      const day = dates.indexOf(entry.date);
      if (day === -1) continue;
      const workspace = group.workspacePublicId;
      if (entry.running) {
        running.push({ entry, workspace });
        continue;
      }
      const key = JSON.stringify([
        workspace,
        entry.projectPublicId,
        entry.cardPublicId,
      ]);
      const row = rows.get(key) ?? {
        key,
        entry,
        workspace,
        cells: dates.map(() => 0),
        total: 0,
      };
      row.cells[day] = (row.cells[day] ?? 0) + entry.seconds;
      row.total += entry.seconds;
      rows.set(key, row);
      totals[day] = (totals[day] ?? 0) + entry.seconds;
      total += entry.seconds;
      if (entry.billable === true) billable += entry.seconds;
      if (entry.billable === false) internal += entry.seconds;
    }
  }
  return {
    rows: Array.from(rows.values()),
    totals,
    total,
    running,
    billable,
    internal,
  };
}
