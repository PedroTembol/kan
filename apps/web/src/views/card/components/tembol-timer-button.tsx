import { t } from "@lingui/core/macro";
import { useEffect, useState } from "react";
import { HiOutlineClock, HiPause, HiPlay, HiPlus } from "react-icons/hi2";

import type { DurationInputError } from "./card-time-ui";
import Button from "~/components/Button";
import { api } from "~/utils/api";
import {
  defaultManualForm,
  elapsedSecondsForOpenCard,
  formatElapsed,
  nextIdempotencyKey,
  offsetDateTime,
  parseDurationInput,
  resolveWorkTypeSelection,
  validInterval,
} from "./card-time-ui";

function durationInputMessage(error: DurationInputError) {
  if (error === "empty") return t`Enter a duration like 1:20.`;
  if (error === "zero") return t`Duration must be greater than zero.`;
  if (error === "too_long") return t`Duration cannot exceed 24 hours.`;
  return t`Use H:MM or H:MM:SS, for example 1:20 or 0:03:01. Minutes and seconds must be 00–59.`;
}

interface TembolTimerButtonProps {
  cardPublicId: string;
  canEditProject: boolean;
}

type MutationName = "start" | "stop" | "assign" | "create";

const newKeys = (): Record<MutationName, string> => ({
  start: crypto.randomUUID(),
  stop: crypto.randomUUID(),
  assign: crypto.randomUUID(),
  create: crypto.randomUUID(),
});

export function TembolTimerButton({
  cardPublicId,
  canEditProject,
}: TembolTimerButtonProps) {
  const utils = api.useUtils();
  const [workTypePublicId, setWorkTypePublicId] = useState("");
  const [projectPublicId, setProjectPublicId] = useState("");
  const [notes, setNotes] = useState("");
  const [timerBillable, setTimerBillable] = useState<boolean>();
  const [manualBillable, setManualBillable] = useState<boolean>();
  const [manualNotes, setManualNotes] = useState("");
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [adding, setAdding] = useState(false);
  const [captureMode, setCaptureMode] = useState<"duration" | "interval">(
    "duration",
  );
  const [manual, setManual] = useState(() => defaultManualForm());
  const [confirmOverlap, setConfirmOverlap] = useState(false);
  const [keys, setKeys] = useState(newKeys);

  const rotateKey = (
    name: MutationName,
    reason: { succeeded?: boolean; materialChange?: boolean },
  ) => {
    if (reason.materialChange) {
      setMutationError(null);
      if (name === "create") setConfirmOverlap(false);
    }
    setKeys((current) => ({
      ...current,
      [name]: nextIdempotencyKey(current[name], reason),
    }));
  };

  const contextQuery = api.tembolTimer.context.useQuery(
    { cardPublicId },
    { enabled: cardPublicId.length >= 12, refetchInterval: 30_000, retry: 1 },
  );

  const invalidate = async () => {
    await Promise.all([
      utils.tembolTimer.context.invalidate({ cardPublicId }),
      utils.tembolTimer.current.invalidate({ cardPublicId }),
      utils.tembolTimer.list.invalidate(),
      utils.tembolTimer.myTime.invalidate(),
    ]);
  };

  const startTimer = api.tembolTimer.start.useMutation({
    onSuccess: async () => {
      setMutationError(null);
      setNotes("");
      setTimerBillable(undefined);
      rotateKey("start", { succeeded: true });
      await invalidate();
    },
    onError: (error) => setMutationError(error.message),
  });
  const stopTimer = api.tembolTimer.stop.useMutation({
    onSuccess: async () => {
      setMutationError(null);
      rotateKey("stop", { succeeded: true });
      await invalidate();
    },
    onError: (error) => setMutationError(error.message),
  });
  const assignProject = api.tembolTimer.assignProject.useMutation({
    onSuccess: async () => {
      setMutationError(null);
      rotateKey("assign", { succeeded: true });
      await invalidate();
    },
    onError: (error) => {
      setProjectPublicId(cardProjectId);
      setMutationError(error.message);
    },
  });
  const createEntry = api.tembolTimer.create.useMutation({
    onSuccess: async () => {
      setMutationError(null);
      setAdding(false);
      setConfirmOverlap(false);
      setManualNotes("");
      setManualBillable(undefined);
      setManual(defaultManualForm());
      rotateKey("create", { succeeded: true });
      await invalidate();
    },
    onError: (error) => {
      setMutationError(error.message);
      if (/overlap/i.test(error.message)) setConfirmOverlap(true);
    },
  });

  const context =
    contextQuery.data?.status === "context" ? contextQuery.data : null;
  const timer =
    context?.running ??
    (contextQuery.data?.status === "running" ? contextQuery.data.timer : null);
  const isRunningOnThisCard = timer?.cardPublicId === cardPublicId;
  const selectedProject =
    context?.availableProjects.find(
      (project) => project.publicId === projectPublicId,
    ) ?? context?.cardProject;
  const workTypes = selectedProject?.workTypes ?? [];

  const cardProjectId = context?.cardProject?.publicId ?? "";
  const resolvedDefault = resolveWorkTypeSelection({
    defaultWorkTypePublicId: context?.defaultWorkTypePublicId ?? null,
    defaultWorkTypeValid: Boolean(context?.defaultWorkTypeValid),
  });

  useEffect(() => {
    setProjectPublicId(cardProjectId);
    setManualBillable(undefined);
    setTimerBillable(undefined);
    setWorkTypePublicId(resolvedDefault);
  }, [cardPublicId, cardProjectId, resolvedDefault]);

  useEffect(() => {
    if (!timer) return;
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [timer]);

  const elapsedSeconds = elapsedSecondsForOpenCard({
    cardAccumulatedSeconds: context?.elapsedSeconds ?? 0,
    openCardPublicId: cardPublicId,
    running: timer
      ? { cardPublicId: timer.cardPublicId, startedAt: timer.startedAt }
      : null,
    nowMs: now,
  });

  const isMutating =
    startTimer.isPending ||
    stopTimer.isPending ||
    assignProject.isPending ||
    createEntry.isPending;
  const errorMessage = contextQuery.error?.message ?? mutationError;
  const canStart =
    Boolean(context?.mapped) &&
    Boolean(context?.cardProject) &&
    !assignProject.isPending &&
    projectPublicId === cardProjectId &&
    workTypes.some((type) => type.publicId === workTypePublicId);

  if (contextQuery.isLoading && !context) {
    return (
      <Button size="sm" variant="secondary" isLoading disabled fullWidth>
        {t`Loading timer`}
      </Button>
    );
  }

  const billable =
    (adding ? manualBillable : timerBillable) ??
    selectedProject?.billable ??
    true;
  const notesField = (
    <>
      <label className="flex items-center gap-2 py-1 text-sm font-semibold">
        <input
          type="checkbox"
          checked={billable}
          className="h-5 w-5 rounded accent-black"
          disabled={!selectedProject || isMutating}
          onChange={(event) => {
            if (adding) setManualBillable(event.target.checked);
            else setTimerBillable(event.target.checked);
            rotateKey(adding ? "create" : "start", { materialChange: true });
          }}
        />
        {t`Billable`}
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold">{t`Notes`}</span>
        <textarea
          className="block w-full resize-y rounded-lg border-neutral-300 bg-white px-3 py-2 text-[16px] placeholder:text-neutral-500 dark:border-dark-500 dark:bg-dark-200 dark:placeholder:text-dark-900"
          rows={2}
          value={adding ? manualNotes : notes}
          onChange={(event) => {
            if (adding) setManualNotes(event.target.value);
            else setNotes(event.target.value);
            rotateKey(adding ? "create" : "start", { materialChange: true });
          }}
          placeholder={t`Optional notes`}
        />
      </label>
    </>
  );
  const feedback = errorMessage && (!adding || !confirmOverlap) && (
    <p
      className="break-words text-sm text-red-700 dark:text-red-400"
      role="alert"
    >
      {errorMessage}
    </p>
  );

  return (
    <section
      className="space-y-5 border-b border-light-500 pb-6 text-black dark:border-dark-500 dark:text-white"
      aria-label={t`My time`}
    >
      <div className="space-y-3 rounded-xl bg-neutral-950 p-5 text-white dark:bg-dark-200">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight">{t`My time`}</h2>
          {isRunningOnThisCard ? (
            <span className="flex items-center gap-2 text-sm font-medium">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
              {t`Running`}
            </span>
          ) : (
            elapsedSeconds > 0 && (
              <span className="text-sm text-neutral-300">{t`Paused`}</span>
            )
          )}
        </div>
        <p
          role="timer"
          className="text-[clamp(36px,3.4vw,48px)] font-bold tabular-nums leading-none tracking-normal"
        >
          {context?.mapped ? formatElapsed(elapsedSeconds) : "—"}
        </p>
        {isRunningOnThisCard && (
          <>
            {timer.workTypeName && (
              <p className="text-sm text-neutral-300">{timer.workTypeName}</p>
            )}
            <button
              type="button"
              disabled={isMutating}
              onClick={() =>
                stopTimer.mutate({ cardPublicId, idempotencyKey: keys.stop })
              }
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-white px-3 py-2 text-[15px] font-semibold text-black hover:bg-neutral-200 disabled:opacity-60"
            >
              <HiPause size={18} aria-hidden="true" /> {t`Pause timer`}
            </button>
          </>
        )}
      </div>
      <div
        className="grid grid-cols-2 gap-1 rounded-xl bg-light-100 p-1 dark:bg-dark-300"
        role="group"
        aria-label={t`Capture mode`}
      >
        {[false, true].map((manualMode) => (
          <button
            type="button"
            key={String(manualMode)}
            aria-pressed={manualMode === adding}
            disabled={isMutating}
            className={`flex min-h-[42px] items-center justify-center gap-1 rounded-lg px-1 text-sm font-semibold ${manualMode === adding ? "bg-white shadow-sm dark:bg-dark-600" : "text-neutral-600 hover:text-black dark:text-dark-900 dark:hover:text-white"}`}
            onClick={() => {
              setAdding(manualMode);
              setMutationError(null);
            }}
          >
            {manualMode ? (
              <HiPlus size={16} aria-hidden="true" />
            ) : (
              <HiOutlineClock size={17} aria-hidden="true" />
            )}
            {manualMode
              ? t`Add time`
              : t({ id: "tembol.timer", message: "Timer" })}
          </button>
        ))}
      </div>
      <fieldset
        disabled={isMutating}
        className="min-w-0 space-y-4 [&_button]:min-h-[44px] [&_button]:whitespace-normal [&_button]:text-[15px]"
      >
        <label className="block">
          <span className="mb-1.5 block text-[14px] font-semibold text-neutral-700 dark:text-dark-950">
            {t`Project`}
          </span>
          <select
            className="block min-h-[44px] w-full min-w-0 rounded-lg border-neutral-300 bg-white px-3 py-2 text-[16px] text-light-1000 dark:border-dark-400 dark:bg-dark-200 dark:text-dark-1000 dark:[color-scheme:dark]"
            value={projectPublicId}
            disabled={!canEditProject || isMutating}
            onChange={(event) => {
              const next = event.target.value;
              setProjectPublicId(next);
              rotateKey("start", { materialChange: true });
              rotateKey("create", { materialChange: true });
              const assignKey = nextIdempotencyKey(keys.assign, {
                materialChange: true,
              });
              setKeys((current) => ({ ...current, assign: assignKey }));
              if (canEditProject && next) {
                assignProject.mutate({
                  cardPublicId,
                  projectPublicId: next,
                  idempotencyKey: assignKey,
                });
              }
            }}
          >
            <option value="" disabled>{t`Select a project`}</option>
            {(context?.availableProjects ?? []).map((project) => (
              <option key={project.publicId} value={project.publicId}>
                {project.name}
                {project.publicId !== projectPublicId &&
                  ` · ${project.clientName}`}
              </option>
            ))}
          </select>
          {selectedProject && (
            <span className="mt-1.5 block break-words text-sm text-neutral-600 dark:text-dark-900">
              {selectedProject.clientName}
            </span>
          )}
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[14px] font-semibold text-neutral-700 dark:text-dark-950">
            {t`Work type`}
          </span>
          <select
            className="block min-h-[44px] w-full min-w-0 rounded-lg border-neutral-300 bg-white px-3 py-2 text-[16px] text-light-1000 dark:border-dark-400 dark:bg-dark-200 dark:text-dark-1000 dark:[color-scheme:dark]"
            disabled={!selectedProject || isMutating}
            value={workTypePublicId}
            onChange={(event) => {
              setWorkTypePublicId(event.target.value);
              rotateKey("start", { materialChange: true });
              rotateKey("create", { materialChange: true });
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
        {context && !context.mapped && (
          <p className="text-xs text-red-700 dark:text-red-400" role="alert">
            {t`Ask an admin to map your time identity before capturing time.`}
          </p>
        )}

        {!adding && (
          <>
            {!isRunningOnThisCard && notesField}
            {feedback}
            {!isRunningOnThisCard && (
              <Button
                size="lg"
                iconLeft={<HiPlay size={18} aria-hidden="true" />}
                fullWidth
                isLoading={startTimer.isPending}
                disabled={!canStart || isMutating}
                onClick={() =>
                  startTimer.mutate({
                    cardPublicId,
                    idempotencyKey: keys.start,
                    billable,
                    ...(workTypePublicId && { workTypePublicId }),
                    ...(notes.trim() && { notes: notes.trim() }),
                  })
                }
              >
                {timer
                  ? t`Switch timer to this card`
                  : elapsedSeconds > 0
                    ? t`Resume timer`
                    : t`Start timer`}
              </Button>
            )}
          </>
        )}
        {adding && (
          <div className="space-y-4">
            <div
              className="flex flex-wrap gap-4"
              role="group"
              aria-label={t`Capture mode`}
            >
              {(["duration", "interval"] as const).map((mode) => (
                <label
                  key={mode}
                  className="flex cursor-pointer items-center gap-2 py-1 text-[14px] font-medium"
                >
                  <input
                    type="radio"
                    name="time-mode"
                    className="h-4 w-4 text-black focus:ring-neutral-500"
                    checked={captureMode === mode}
                    onChange={() => {
                      setCaptureMode(mode);
                      rotateKey("create", { materialChange: true });
                    }}
                  />
                  {mode === "duration"
                    ? t`Date and duration`
                    : t`Begin and end`}
                </label>
              ))}
            </div>
            {captureMode === "interval" && (
              <p className="text-sm text-neutral-600 dark:text-dark-900">
                America/Puerto_Rico
              </p>
            )}
            {captureMode === "duration" ? (
              <div className="space-y-4">
                <label className="block">
                  <span className="mb-1.5 block text-[14px] font-semibold text-neutral-700 dark:text-dark-950">
                    {t`Date (America/Puerto_Rico)`}
                  </span>
                  <input
                    type="date"
                    className="block min-h-[44px] w-full min-w-0 rounded-lg border-neutral-300 bg-white px-3 py-2 text-[16px] dark:border-dark-400 dark:bg-dark-200 dark:[color-scheme:dark]"
                    value={manual.userDate}
                    onChange={(event) => {
                      setManual((current) => ({
                        ...current,
                        userDate: event.target.value,
                      }));
                      rotateKey("create", { materialChange: true });
                    }}
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[14px] font-semibold text-neutral-700 dark:text-dark-950">
                    {t`Duration`}
                  </span>
                  <input
                    type="text"
                    inputMode="text"
                    placeholder={t`1:20`}
                    autoComplete="off"
                    className="block min-h-[44px] w-full min-w-0 rounded-lg border-neutral-300 bg-white px-3 py-2 text-[16px] dark:border-dark-400 dark:bg-dark-200 dark:[color-scheme:dark]"
                    value={manual.duration}
                    onChange={(event) => {
                      setManual((current) => ({
                        ...current,
                        duration: event.target.value,
                      }));
                      rotateKey("create", { materialChange: true });
                    }}
                  />
                  <span className="mt-1 block text-sm text-neutral-600 dark:text-dark-900">
                    {t`1:20 = 1 h 20 min. Optional seconds: 0:03:01.`}
                  </span>
                </label>
              </div>
            ) : (
              <div className="space-y-4">
                <label className="block">
                  <span className="mb-1.5 block text-[14px] font-semibold text-neutral-700 dark:text-dark-950">
                    {t`Begin`}
                  </span>
                  <input
                    type="datetime-local"
                    step={1}
                    className="block min-h-[44px] w-full min-w-0 rounded-lg border-neutral-300 bg-white px-3 py-2 text-[16px] dark:border-dark-400 dark:bg-dark-200 dark:[color-scheme:dark]"
                    value={manual.beginAt}
                    onChange={(event) => {
                      setManual((current) => ({
                        ...current,
                        beginAt: event.target.value,
                      }));
                      rotateKey("create", { materialChange: true });
                    }}
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[14px] font-semibold text-neutral-700 dark:text-dark-950">
                    {t`End`}
                  </span>
                  <input
                    type="datetime-local"
                    step={1}
                    className="block min-h-[44px] w-full min-w-0 rounded-lg border-neutral-300 bg-white px-3 py-2 text-[16px] dark:border-dark-400 dark:bg-dark-200 dark:[color-scheme:dark]"
                    value={manual.endAt}
                    onChange={(event) => {
                      setManual((current) => ({
                        ...current,
                        endAt: event.target.value,
                      }));
                      rotateKey("create", { materialChange: true });
                    }}
                  />
                </label>
              </div>
            )}
            {notesField}
            {feedback}
            {confirmOverlap && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                {t`This overlaps another entry. Submit again to confirm.`}
              </p>
            )}
            <Button
              size="lg"
              fullWidth
              isLoading={createEntry.isPending}
              disabled={
                isMutating ||
                !canStart ||
                (captureMode === "duration" && !manual.userDate)
              }
              onClick={() => {
                const parsed =
                  captureMode === "duration"
                    ? parseDurationInput(manual.duration)
                    : null;
                if (parsed && !parsed.ok) {
                  setMutationError(durationInputMessage(parsed.error));
                  return;
                }
                if (
                  captureMode === "interval" &&
                  !validInterval(manual.beginAt, manual.endAt)
                ) {
                  setMutationError(t`Duration must be greater than zero.`);
                  return;
                }
                createEntry.mutate({
                  cardPublicId,
                  idempotencyKey: keys.create,
                  billable,
                  captureMode,
                  ...(workTypePublicId && { workTypePublicId }),
                  ...(manualNotes.trim() && { notes: manualNotes.trim() }),
                  ...(confirmOverlap && { confirmOverlap: true }),
                  ...(captureMode === "duration" && parsed?.ok
                    ? {
                        userDate: manual.userDate,
                        durationSeconds: parsed.seconds,
                      }
                    : {
                        beginAt: offsetDateTime(manual.beginAt),
                        endAt: offsetDateTime(manual.endAt),
                      }),
                });
              }}
            >
              {t`Save time`}
            </Button>
          </div>
        )}
      </fieldset>
    </section>
  );
}
