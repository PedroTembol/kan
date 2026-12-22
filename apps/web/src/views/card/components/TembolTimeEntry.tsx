import { t } from "@lingui/core/macro";
import { format } from "date-fns";
import { useEffect, useState } from "react";

import type { DurationInputError } from "./card-time-ui";
import Avatar from "~/components/Avatar";
import Button from "~/components/Button";
import { api } from "~/utils/api";
import {
  formatDurationInput,
  formatElapsed,
  nextIdempotencyKey,
  offsetDateTime,
  parseDurationInput,
  toDateTimeLocal,
  validInterval,
} from "./card-time-ui";

function durationInputMessage(error: DurationInputError) {
  if (error === "empty") return t`Enter a duration like 1:20.`;
  if (error === "zero") return t`Duration must be greater than zero.`;
  if (error === "too_long") return t`Duration cannot exceed 24 hours.`;
  return t`Use H:MM or H:MM:SS, for example 1:20 or 0:03:01. Minutes and seconds must be 00–59.`;
}

interface TimeEntry {
  publicId: string;
  revision: number;
  personName: string;
  captureMode: "timer" | "duration" | "interval";
  userDate: string;
  beginAt: string | null;
  endAt: string | null;
  durationSeconds: number;
  notes: string;
  billable?: boolean;
  running: boolean;
  snapshot: {
    cardTitle: string;
    projectPublicId: string;
    projectName: string;
    clientName: string;
    workTypePublicId: string;
    workTypeName: string;
  };
  updatedAt: string;
}

export function TembolTimeEntry({
  entry,
  cardPublicId,
  canManage,
}: {
  entry: TimeEntry;
  cardPublicId: string;
  canManage: boolean;
}) {
  const utils = api.useUtils();
  const [editing, setEditing] = useState(false);
  const [billable, setBillable] = useState(entry.billable);
  const [notes, setNotes] = useState(entry.notes);
  const [workTypePublicId, setWorkTypePublicId] = useState(
    entry.snapshot.workTypePublicId,
  );
  const [captureMode, setCaptureMode] = useState<"duration" | "interval">(
    entry.captureMode === "interval" ? "interval" : "duration",
  );
  const [userDate, setUserDate] = useState(entry.userDate);
  const [duration, setDuration] = useState(
    formatDurationInput(entry.durationSeconds),
  );
  const [beginAt, setBeginAt] = useState(toDateTimeLocal(entry.beginAt));
  const [endAt, setEndAt] = useState(toDateTimeLocal(entry.endAt));
  const [confirmOverlap, setConfirmOverlap] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updateKey, setUpdateKey] = useState(() => crypto.randomUUID());
  const [deleteKey, setDeleteKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    setNotes(entry.notes);
    setBillable(entry.billable);
    setWorkTypePublicId(entry.snapshot.workTypePublicId);
    setCaptureMode(entry.captureMode === "interval" ? "interval" : "duration");
    setUserDate(entry.userDate);
    setDuration(formatDurationInput(entry.durationSeconds));
    setBeginAt(toDateTimeLocal(entry.beginAt));
    setEndAt(toDateTimeLocal(entry.endAt));
    setConfirmOverlap(false);
    setError(null);
  }, [
    entry.revision,
    entry.notes,
    entry.billable,
    entry.snapshot.workTypePublicId,
    entry.captureMode,
    entry.userDate,
    entry.durationSeconds,
    entry.beginAt,
    entry.endAt,
  ]);

  const contextQuery = api.tembolTimer.context.useQuery(
    { cardPublicId },
    { enabled: editing && cardPublicId.length >= 12 },
  );
  const context =
    contextQuery.data?.status === "context" ? contextQuery.data : null;
  const historicProject =
    context?.availableProjects.find(
      (project) => project.publicId === entry.snapshot.projectPublicId,
    ) ?? context?.cardProject;
  const workTypes = historicProject?.workTypes ?? [];

  const updateEntry = api.tembolTimer.update.useMutation({
    onSuccess: async () => {
      setEditing(false);
      setError(null);
      setConfirmOverlap(false);
      setUpdateKey((current) =>
        nextIdempotencyKey(current, { succeeded: true }),
      );
      await Promise.all([
        utils.tembolTimer.list.invalidate(),
        utils.tembolTimer.myTime.invalidate(),
        utils.tembolTimer.context.invalidate({ cardPublicId }),
      ]);
    },
    onError: (err) => {
      setError(err.message);
      if (/overlap/i.test(err.message)) setConfirmOverlap(true);
    },
  });
  const deleteEntry = api.tembolTimer.delete.useMutation({
    onSuccess: async () => {
      setError(null);
      setDeleteKey((current) =>
        nextIdempotencyKey(current, { succeeded: true }),
      );
      await utils.tembolTimer.list.invalidate();
    },
    onError: (err) => setError(err.message),
  });

  const when =
    entry.captureMode === "interval" && entry.beginAt
      ? format(new Date(entry.beginAt), "d MMM yyyy HH:mm")
      : entry.userDate;

  return (
    <div className="relative flex items-start gap-3 rounded-xl border border-light-500 p-4 dark:border-dark-400">
      <Avatar size="sm" name={entry.personName} email="" icon={null} />
      <div className="min-w-0 flex-1 space-y-2 break-words">
        <p className="text-sm text-light-1000 dark:text-dark-1000">
          <span className="font-bold">{entry.personName}</span>{" "}
          <span className="text-neutral-600 dark:text-dark-900">
            {entry.snapshot.workTypeName} ·{" "}
            <strong className="tabular-nums text-black dark:text-white">
              {formatElapsed(entry.durationSeconds)}
            </strong>{" "}
            · {when}{" "}
            {entry.billable !== undefined && (
              <> · {entry.billable ? t`Billable` : t`Non-billable`}</>
            )}
          </span>
        </p>
        <p className="text-sm text-neutral-600 dark:text-dark-900">
          {entry.snapshot.projectName} · {entry.snapshot.clientName}
          {entry.snapshot.cardTitle ? ` · ${entry.snapshot.cardTitle}` : ""}
          {entry.revision > 1 ? ` · rev. ${entry.revision}` : ""}
        </p>
        {entry.notes && (
          <p className="text-sm text-light-900 dark:text-dark-900">
            {entry.notes}
          </p>
        )}
        {error && (
          <p className="text-sm text-red-700 dark:text-red-400" role="alert">
            {error}
          </p>
        )}
        {canManage && !entry.running && (
          <div className="flex gap-4 font-medium">
            <button
              type="button"
              className="text-sm text-neutral-600 hover:text-light-1000 dark:text-dark-900"
              onClick={() => setEditing((value) => !value)}
            >
              {t`Edit`}
            </button>
            <button
              type="button"
              className="text-sm text-red-700 dark:text-red-400"
              disabled={deleteEntry.isPending || updateEntry.isPending}
              onClick={() =>
                deleteEntry.mutate({
                  cardPublicId,
                  entryPublicId: entry.publicId,
                  expectedRevision: entry.revision,
                  idempotencyKey: deleteKey,
                })
              }
            >
              {t`Delete`}
            </button>
          </div>
        )}
        {editing && (
          <div className="space-y-2 rounded-md border border-light-300 p-2 dark:border-dark-400">
            <label className="flex items-center gap-2 py-1 text-sm font-semibold">
              <input
                type="checkbox"
                checked={billable ?? historicProject?.billable ?? true}
                className="h-5 w-5 rounded accent-black"
                onChange={(event) => {
                  setBillable(event.target.checked);
                  setConfirmOverlap(false);
                  setUpdateKey((current) =>
                    nextIdempotencyKey(current, { materialChange: true }),
                  );
                }}
              />
              {t`Billable`}
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-neutral-600 dark:text-dark-900">
                {t`Work type`}
              </span>
              <select
                className="w-full rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm dark:border-dark-400 dark:bg-dark-200"
                value={workTypePublicId}
                onChange={(event) => {
                  setWorkTypePublicId(event.target.value);
                  setUpdateKey((current) =>
                    nextIdempotencyKey(current, { materialChange: true }),
                  );
                }}
              >
                <option value="">{t`Select a work type`}</option>
                {workTypes.map((type) => (
                  <option key={type.publicId} value={type.publicId}>
                    {type.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-neutral-600 dark:text-dark-900">
                {t`Notes`}
              </span>
              <textarea
                className="w-full rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm dark:border-dark-400 dark:bg-dark-200"
                value={notes}
                onChange={(event) => {
                  setNotes(event.target.value);
                  setUpdateKey((current) =>
                    nextIdempotencyKey(current, { materialChange: true }),
                  );
                }}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-neutral-600 dark:text-dark-900">
                {t`Capture mode`}
              </span>
              <select
                className="w-full rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm dark:border-dark-400 dark:bg-dark-200"
                value={captureMode}
                onChange={(event) => {
                  setCaptureMode(event.target.value as "duration" | "interval");
                  setUpdateKey((current) =>
                    nextIdempotencyKey(current, { materialChange: true }),
                  );
                }}
              >
                <option value="duration">{t`Date and duration`}</option>
                <option value="interval">{t`Begin and end`}</option>
              </select>
            </label>
            {captureMode === "duration" ? (
              <>
                <label className="block">
                  <span className="mb-1 block text-sm text-neutral-600 dark:text-dark-900">
                    {t`Date (America/Puerto_Rico)`}
                  </span>
                  <input
                    type="date"
                    className="w-full rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm dark:border-dark-400 dark:bg-dark-200"
                    value={userDate}
                    onChange={(event) => {
                      setUserDate(event.target.value);
                      setUpdateKey((current) =>
                        nextIdempotencyKey(current, { materialChange: true }),
                      );
                    }}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-sm text-neutral-600 dark:text-dark-900">
                    {t`Duration`}
                  </span>
                  <input
                    type="text"
                    inputMode="text"
                    placeholder={t`1:20`}
                    autoComplete="off"
                    className="w-full rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm dark:border-dark-400 dark:bg-dark-200"
                    value={duration}
                    onChange={(event) => {
                      setDuration(event.target.value);
                      setUpdateKey((current) =>
                        nextIdempotencyKey(current, { materialChange: true }),
                      );
                    }}
                  />
                  <span className="mt-1 block text-sm text-neutral-600 dark:text-dark-900">
                    {t`1:20 = 1 h 20 min. Optional seconds: 0:03:01.`}
                  </span>
                </label>
              </>
            ) : (
              <>
                <label className="block">
                  <span className="mb-1 block text-sm text-neutral-600 dark:text-dark-900">
                    {t`Begin`}
                  </span>
                  <input
                    type="datetime-local"
                    step={1}
                    className="w-full rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm dark:border-dark-400 dark:bg-dark-200"
                    value={beginAt}
                    onChange={(event) => {
                      setBeginAt(event.target.value);
                      setUpdateKey((current) =>
                        nextIdempotencyKey(current, { materialChange: true }),
                      );
                    }}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-sm text-neutral-600 dark:text-dark-900">
                    {t`End`}
                  </span>
                  <input
                    type="datetime-local"
                    step={1}
                    className="w-full rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm dark:border-dark-400 dark:bg-dark-200"
                    value={endAt}
                    onChange={(event) => {
                      setEndAt(event.target.value);
                      setUpdateKey((current) =>
                        nextIdempotencyKey(current, { materialChange: true }),
                      );
                    }}
                  />
                </label>
              </>
            )}
            {confirmOverlap && (
              <p className="text-sm text-amber-700 dark:text-amber-400">
                {t`This overlaps another entry. Submit again to confirm.`}
              </p>
            )}
            <Button
              size="sm"
              isLoading={updateEntry.isPending}
              disabled={updateEntry.isPending || deleteEntry.isPending}
              onClick={() => {
                const parsed =
                  captureMode === "duration"
                    ? parseDurationInput(duration)
                    : null;
                if (parsed && !parsed.ok) {
                  setError(durationInputMessage(parsed.error));
                  return;
                }
                if (
                  captureMode === "interval" &&
                  !validInterval(beginAt, endAt)
                ) {
                  setError(t`Duration must be greater than zero.`);
                  return;
                }
                updateEntry.mutate({
                  cardPublicId,
                  entryPublicId: entry.publicId,
                  expectedRevision: entry.revision,
                  notes,
                  billable,
                  workTypePublicId: workTypePublicId || undefined,
                  captureMode,
                  confirmOverlap: confirmOverlap || undefined,
                  idempotencyKey: updateKey,
                  ...(captureMode === "duration" && parsed?.ok
                    ? {
                        userDate,
                        durationSeconds: parsed.seconds,
                      }
                    : {
                        beginAt: offsetDateTime(beginAt),
                        endAt: offsetDateTime(endAt),
                      }),
                });
              }}
            >
              {t`Save`}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
