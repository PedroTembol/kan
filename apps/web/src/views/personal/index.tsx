import Link from "next/link";
import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { useState } from "react";
import { HiChevronLeft, HiChevronRight } from "react-icons/hi2";

import { PageHead } from "~/components/PageHead";
import { useWorkspace } from "~/providers/workspace";
import { api } from "~/utils/api";
import {
  formatElapsed,
  puertoRicoToday,
} from "~/views/card/components/card-time-ui";
import { datesFor, shiftDate, summarize } from "./period";

const control =
  "min-h-10 rounded-lg border border-light-500 bg-white px-3 py-2 text-sm font-medium text-light-1000 hover:border-black focus-visible:ring-2 dark:border-dark-500 dark:bg-dark-200 dark:text-white dark:hover:border-white dark:[color-scheme:dark]";
const muted = "text-sm text-neutral-600 dark:text-dark-900";
const cardHref = (id: string, workspace: string) =>
  "/cards/" +
  encodeURIComponent(id) +
  "?cardWorkspaceId=" +
  encodeURIComponent(workspace);
function TaskLink({
  card,
  title,
  workspace,
}: {
  card: string | null;
  title: string | null;
  workspace: string;
}) {
  return card && title ? (
    <Link
      className="font-semibold hover:underline focus-visible:underline"
      href={cardHref(card, workspace)}
    >
      {title}
    </Link>
  ) : (
    <span className={muted}>{t`Unavailable card`}</span>
  );
}
function ErrorState({ retry }: { retry: () => void }) {
  return (
    <div className="space-y-3" role="alert">
      <p>{t`Unable to load your data.`}</p>
      <button className={control} onClick={retry}>{t`Retry`}</button>
    </div>
  );
}

function Tasks({ scope }: { scope: string }) {
  const { i18n } = useLingui();
  const [filter, setFilter] = useState("");
  const query = api.tembolTimer.myTasks.useQuery(
    { workspacePublicId: scope || undefined },
    { refetchInterval: 60000, retry: 1 },
  );
  if (query.isError) return <ErrorState retry={() => void query.refetch()} />;
  if (!query.data) return <p role="status">{t`Loading…`}</p>;
  const tasks = query.data.filter((item) =>
    [item.title, item.board, item.list, item.workspace]
      .join(" ")
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={muted}>
          {t`Assigned to me`} · {tasks.length}
        </p>
        <input
          type="search"
          placeholder={t`Find a task or board`}
          aria-label={t`Find a task or board`}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className={control + " w-full sm:w-64"}
        />
      </div>
      {!tasks.length ? (
        <p>{t`No matching tasks.`}</p>
      ) : (
        <ul className="divide-y divide-light-400 dark:divide-dark-400">
          {tasks.map((task) => (
            <li key={task.publicId}>
              <Link
                href={cardHref(task.publicId, task.workspacePublicId)}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg px-3 py-5 hover:bg-light-100 dark:hover:bg-dark-200"
              >
                <span className="min-w-0 flex-1 basis-56 break-words">
                  <strong className="block">{task.title}</strong>
                  <span className={muted}>
                    {task.workspace} · {task.board}
                  </span>
                </span>
                <span className="rounded-full bg-light-200 px-3 py-1 text-sm dark:bg-dark-400">
                  {task.list}
                </span>
                <span className={muted + " min-w-28 sm:text-right"}>
                  {task.dueDate ? (
                    <time dateTime={task.dueDate.toISOString()}>
                      {task.dueDate.toLocaleDateString(i18n.locale, {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                        timeZone: "America/Puerto_Rico",
                      })}
                    </time>
                  ) : (
                    t`No due date`
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Time({ scope }: { scope: string }) {
  const { i18n } = useLingui();
  const [weekly, setWeekly] = useState(true);
  const [date, setDate] = useState(() => puertoRicoToday());
  const dates = datesFor(date, weekly);
  const query = api.tembolTimer.myTime.useQuery(
    { workspacePublicId: scope || undefined, date: dates[0] ?? date },
    { refetchInterval: 30000, retry: 1 },
  );
  const report = summarize(query.data ?? [], dates);
  const unavailable = query.data
    ?.filter((group) => group.unavailable)
    .map((group) => group.workspace);
  const day = (value: string) =>
    new Date(value + "T12:00:00Z").toLocaleDateString(i18n.locale, {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  const navigate = (delta: number) =>
    setDate(shiftDate(date, delta * dates.length));
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1">
          <button
            className={control}
            aria-label={t`Previous period`}
            onClick={() => navigate(-1)}
          >
            <HiChevronLeft />
          </button>
          <input
            aria-label={t`Date`}
            type="date"
            className={control + " min-w-0"}
            min="1900-01-01"
            max="9998-12-31"
            value={date}
            onChange={(e) => {
              if (e.target.value && e.target.validity.valid)
                setDate(e.target.value);
            }}
          />
          <button
            className={control}
            aria-label={t`Next period`}
            onClick={() => navigate(1)}
          >
            <HiChevronRight />
          </button>
          <button
            className={control}
            onClick={() => setDate(puertoRicoToday())}
          >{t`Today`}</button>
        </div>
        <div className="flex gap-1">
          {[false, true].map((mode) => (
            <button
              key={String(mode)}
              aria-pressed={weekly === mode}
              className={
                control +
                " aria-pressed:bg-black aria-pressed:text-white dark:aria-pressed:bg-white dark:aria-pressed:text-black"
              }
              onClick={() => setWeekly(mode)}
            >
              {mode ? t`Week` : t`Day`}
            </button>
          ))}
        </div>
      </div>
      {query.isError ? (
        <ErrorState retry={() => void query.refetch()} />
      ) : !query.data ? (
        <p role="status">{t`Loading…`}</p>
      ) : (
        <>
          {!!unavailable?.length && (
            <p
              className="rounded-lg bg-amber-100 p-3 text-sm text-amber-950"
              role="alert"
            >
              {t`Time unavailable for`} {unavailable.join(", ")}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-5 rounded-xl bg-neutral-950 p-6 text-white dark:bg-dark-200">
            <div>
              <p className="mb-1 text-sm text-neutral-300">
                {unavailable?.length ? t`Partial total` : t`Recorded time`}
              </p>
              <strong className="text-4xl tabular-nums tracking-tight">
                {formatElapsed(report.total)}
              </strong>
            </div>
            <div className="space-y-1 text-sm tabular-nums">
              {[
                [t`Billable`, report.billable],
                [t`Non-billable`, report.internal],
                [
                  t`Unclassified`,
                  report.total - report.billable - report.internal,
                ],
              ].map(([name, seconds]) =>
                typeof seconds === "number" && seconds > 0 ? (
                  <div key={name} className="flex justify-between gap-8">
                    <span className="text-neutral-300">{name}</span>
                    <strong>{formatElapsed(seconds)}</strong>
                  </div>
                ) : null,
              )}
            </div>
          </div>
          {report.running.map(({ entry, workspace }) => (
            <p key={workspace + entry.cardPublicId}>
              {t`Running · excluded from totals`} ·{" "}
              <TaskLink
                workspace={workspace}
                card={entry.cardPublicId}
                title={entry.title}
              />
            </p>
          ))}
          {!report.rows.length ? (
            <p>{t`No completed entries for this period.`}</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-light-400 dark:border-dark-400">
              <table className="w-full text-right text-sm tabular-nums">
                <thead>
                  <tr className="bg-light-100 dark:bg-dark-200">
                    <th
                      scope="col"
                      className="min-w-48 p-4 text-left"
                    >{t`Project / card`}</th>
                    {weekly &&
                      dates.map((d) => (
                        <th scope="col" key={d}>
                          <button
                            className="p-3 hover:underline"
                            onClick={() => {
                              setDate(d);
                              setWeekly(false);
                            }}
                          >
                            {day(d)}
                          </button>
                        </th>
                      ))}
                    <th scope="col" className="p-4">{t`Total`}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map(
                    ({ key, entry, workspace, cells, total }) => (
                      <tr
                        key={key}
                        className="border-b border-light-400 dark:border-dark-400"
                      >
                        <th scope="row" className="p-4 text-left font-normal">
                          <TaskLink
                            workspace={workspace}
                            card={entry.cardPublicId}
                            title={entry.title}
                          />
                          <span className={muted + " block"}>
                            {entry.client} · {entry.project}
                          </span>
                        </th>
                        {weekly &&
                          cells.map((seconds, i) => (
                            <td className="p-2" key={dates[i]}>
                              {seconds ? formatElapsed(seconds) : "—"}
                            </td>
                          ))}
                        <td className="p-4 font-bold">
                          {formatElapsed(total)}
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
                <tfoot>
                  <tr className="font-bold">
                    <th className="p-4 text-left" scope="row">{t`Total`}</th>
                    {weekly &&
                      report.totals.map((seconds, i) => (
                        <td key={dates[i]} className="p-2">
                          {seconds ? formatElapsed(seconds) : "—"}
                        </td>
                      ))}
                    <td className="p-4">{formatElapsed(report.total)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          <p
            className={muted}
          >{t`Puerto Rico time. Open a card to add or edit time.`}</p>
        </>
      )}
    </section>
  );
}

export default function Personal({ time = false }: { time?: boolean }) {
  useLingui();
  const { availableWorkspaces } = useWorkspace();
  const [scope, setScope] = useState("");
  const title = time ? t`My time` : t`My tasks`;
  return (
    <div className="mx-auto max-w-[1240px] p-5 text-light-1000 dark:text-dark-1000 md:p-12">
      <PageHead title={title + " | Tembol"} />
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-light-500 pb-6 dark:border-dark-500">
        <h1 className="text-3xl font-bold tracking-[-0.045em] text-black dark:text-white sm:text-4xl">
          {title}
        </h1>
        <select
          className={control + " max-w-full"}
          aria-label={t`Workspace`}
          value={scope}
          onChange={(event) => setScope(event.target.value)}
        >
          <option value="">{t`All workspaces`}</option>
          {availableWorkspaces.map((w) => (
            <option value={w.publicId} key={w.publicId}>
              {w.name}
            </option>
          ))}
        </select>
      </header>
      {time ? <Time scope={scope} /> : <Tasks scope={scope} />}
    </div>
  );
}
