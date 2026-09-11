import { t } from "@lingui/core/macro";
import { useEffect, useState } from "react";

import type { DurationInputError } from "./card-time-ui";
import Button from "~/components/Button";
import { api } from "~/utils/api";
import {
  defaultManualForm,
  elapsedSecondsForOpenCard,
  nextIdempotencyKey,
  offsetDateTime,
  parseDurationInput,
  resolveWorkTypeSelection,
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

const formatElapsed = (seconds: number) => {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const remainder = safeSeconds % 60;
  return [hours, minutes, remainder]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
};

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
    ]);
  };

  const startTimer = api.tembolTimer.start.useMutation({
    onSuccess: async () => {
      setMutationError(null);
      setNotes("");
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
    onError: (error) => setMutationError(error.message),
  });
  const createEntry = api.tembolTimer.create.useMutation({
    onSuccess: async () => {
      setMutationError(null);
      setAdding(false);
      setConfirmOverlap(false);
      setNotes("");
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
  const requiresWorkType = !context?.defaultWorkTypeValid;
  const cardProjectId = context?.cardProject?.publicId ?? "";
  const resolvedDefault = resolveWorkTypeSelection({
    defaultWorkTypePublicId: context?.defaultWorkTypePublicId ?? null,
    defaultWorkTypeValid: Boolean(context?.defaultWorkTypeValid),
  });

  useEffect(() => {
    setProjectPublicId(cardProjectId);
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
    !(requiresWorkType && !workTypePublicId);

  if (contextQuery.isLoading && !context) {
    return (
      <Button size="sm" variant="secondary" isLoading disabled fullWidth>
        {t`Loading timer`}
      </Button>
    );
  }

  return (
    <div className="w-full space-y-2">
      {errorMessage && (
        <p className="text-xs text-red-700 dark:text-red-400" role="alert">
          {errorMessage}
        </p>
      )}
      <label className="block">
        <span className="mb-1 block text-xs text-light-800 dark:text-dark-800">
          {t`Project`}
        </span>
        <select
          className="block w-full rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm text-light-1000 dark:border-dark-400 dark:bg-dark-200 dark:text-dark-1000"
          value={projectPublicId}
          disabled={!canEditProject || assignProject.isPending}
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
          <option value="">{t`Select a project`}</option>
          {(context?.availableProjects ?? []).map((project) => (
            <option key={project.publicId} value={project.publicId}>
              {project.name} · {project.clientName}
            </option>
          ))}
        </select>
      </label>
      {selectedProject && (
        <p className="text-xs text-light-700 dark:text-dark-700">
          {selectedProject.clientName}
        </p>
      )}
      <label className="block">
        <span className="mb-1 block text-xs text-light-800 dark:text-dark-800">
          {t`Work type`}
        </span>
        <select
          className="block w-full rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm text-light-1000 dark:border-dark-400 dark:bg-dark-200 dark:text-dark-1000"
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
      {!context?.mapped && (
        <p className="text-xs text-red-700 dark:text-red-400" role="alert">
          {t`Ask an admin to map your time identity before capturing time.`}
        </p>
      )}
      {timer && isRunningOnThisCard ? (
        <>
          <Button
            size="sm"
            variant="danger"
            fullWidth
            isLoading={stopTimer.isPending}
            disabled={isMutating}
            onClick={() =>
              stopTimer.mutate({
                cardPublicId,
                idempotencyKey: keys.stop,
              })
            }
          >
            {t`Pause timer`}
          </Button>
          <p className="font-mono text-lg font-semibold tabular-nums text-light-1000 dark:text-dark-1000">
            {formatElapsed(elapsedSeconds)}
          </p>
          <p className="text-xs text-light-700 dark:text-dark-700">
            {t`Running`}
            {timer.workTypeName ? ` · ${timer.workTypeName}` : ""}
          </p>
        </>
      ) : (
        <Button
          size="sm"
          fullWidth
          isLoading={startTimer.isPending}
          disabled={!canStart || isMutating}
          onClick={() =>
            startTimer.mutate({
              cardPublicId,
              idempotencyKey: keys.start,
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
      {elapsedSeconds > 0 && !isRunningOnThisCard && (
        <p className="text-xs font-medium text-light-900 dark:text-dark-900">
          {t`Paused`} · {formatElapsed(elapsedSeconds)} {t`accumulated`}
        </p>
      )}
      <label className="block">
        <span className="sr-only">{t`Notes`}</span>
        <input
          className="block w-full rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm dark:border-dark-400 dark:bg-dark-200"
          value={notes}
          onChange={(event) => {
            setNotes(event.target.value);
            rotateKey("start", { materialChange: true });
            rotateKey("create", { materialChange: true });
          }}
          placeholder={t`Optional notes`}
        />
      </label>
      <Button
        size="sm"
        variant="secondary"
        fullWidth
        disabled={!context?.mapped || !context.cardProject}
        onClick={() => {
          setAdding((value) => {
            const next = !value;
            if (next) setManual(defaultManualForm());
            return next;
          });
        }}
      >
        {t`Add time`}
      </Button>
      {adding && (
        <div className="space-y-2 rounded-md border border-light-300 p-2 dark:border-dark-400">
          <label className="block">
            <span className="mb-1 block text-xs text-light-800 dark:text-dark-800">
              {t`Capture mode`}
            </span>
            <select
              className="block w-full rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm dark:border-dark-400 dark:bg-dark-200"
              value={captureMode}
              onChange={(event) => {
                setCaptureMode(event.target.value as "duration" | "interval");
                rotateKey("create", { materialChange: true });
              }}
            >
              <option value="duration">{t`Date and duration`}</option>
              <option value="interval">{t`Begin and end`}</option>
            </select>
          </label>
          {captureMode === "duration" ? (
            <>
              <label className="block">
                <span className="mb-1 block text-xs text-light-800 dark:text-dark-800">
                  {t`Date (America/Puerto_Rico)`}
                </span>
                <input
                  type="date"
                  className="block w-full rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm dark:border-dark-400 dark:bg-dark-200"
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
                <span className="mb-1 block text-xs text-light-800 dark:text-dark-800">
                  {t`Duration`}
                </span>
                <input
                  type="text"
                  inputMode="text"
                  placeholder={t`1:20`}
                  autoComplete="off"
                  className="block w-full rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm dark:border-dark-400 dark:bg-dark-200"
                  value={manual.duration}
                  onChange={(event) => {
                    setManual((current) => ({
                      ...current,
                      duration: event.target.value,
                    }));
                    rotateKey("create", { materialChange: true });
                  }}
                />
                <span className="mt-1 block text-xs text-light-700 dark:text-dark-700">
                  {t`1:20 = 1 h 20 min. Optional seconds: 0:03:01.`}
                </span>
              </label>
            </>
          ) : (
            <>
              <label className="block">
                <span className="mb-1 block text-xs text-light-800 dark:text-dark-800">
                  {t`Begin`}
                </span>
                <input
                  type="datetime-local"
                  step={1}
                  className="block w-full rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm dark:border-dark-400 dark:bg-dark-200"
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
                <span className="mb-1 block text-xs text-light-800 dark:text-dark-800">
                  {t`End`}
                </span>
                <input
                  type="datetime-local"
                  step={1}
                  className="block w-full rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm dark:border-dark-400 dark:bg-dark-200"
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
            </>
          )}
          {confirmOverlap && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              {t`This overlaps another entry. Submit again to confirm.`}
            </p>
          )}
          <Button
            size="sm"
            fullWidth
            isLoading={createEntry.isPending}
            disabled={isMutating || !canStart}
            onClick={() => {
              const parsed =
                captureMode === "duration"
                  ? parseDurationInput(manual.duration)
                  : null;
              if (parsed && !parsed.ok) {
                setMutationError(durationInputMessage(parsed.error));
                return;
              }
              createEntry.mutate({
                cardPublicId,
                idempotencyKey: keys.create,
                captureMode,
                ...(workTypePublicId && { workTypePublicId }),
                ...(notes.trim() && { notes: notes.trim() }),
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
    </div>
  );
}
