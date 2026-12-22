import { t } from "@lingui/core/macro";
import { useState } from "react";

import Button from "~/components/Button";
import { PageHead } from "~/components/PageHead";
import { usePermissions } from "~/hooks/usePermissions";
import { usePopup } from "~/providers/popup";
import { useWorkspace } from "~/providers/workspace";
import { api } from "~/utils/api";

export default function TimeSettings() {
  const { workspace } = useWorkspace();
  const { canEditWorkspace } = usePermissions();
  const { showPopup } = usePopup();
  const isAdmin = workspace.role === "admin";
  const [drafts, setDrafts] = useState<
    Record<
      string,
      {
        kimaiUserId: string;
        defaultWorkTypePublicId: string;
        active: boolean;
      }
    >
  >({});
  const [selectedProjects, setSelectedProjects] = useState<string[] | null>(
    null,
  );
  const [projectWorkTypes, setProjectWorkTypes] = useState<
    Record<string, string[]>
  >({});

  const members = api.workspace.byId.useQuery(
    { workspacePublicId: workspace.publicId },
    { enabled: !!workspace.publicId && workspace.publicId.length >= 12 },
  );
  const configuration = api.tembolTimer.configuration.useQuery(
    { workspacePublicId: workspace.publicId },
    {
      enabled:
        isAdmin && !!workspace.publicId && workspace.publicId.length >= 12,
    },
  );
  const configure = api.tembolTimer.configure.useMutation({
    onSuccess: async () => {
      await configuration.refetch();
      showPopup({
        header: t`Time settings saved`,
        message: t`Identity mappings were updated.`,
        icon: "success",
      });
    },
    onError: (error) => {
      showPopup({
        header: t`Could not save time settings`,
        message: error.message,
        icon: "error",
      });
    },
  });

  const config =
    configuration.data?.status === "configured" ? configuration.data : null;
  const identities = new Map(
    (config?.identities ?? []).map((identity) => [
      identity.kanUserPublicId,
      identity,
    ]),
  );

  if (configuration.error?.data?.code === "FORBIDDEN")
    return (
      <p className="mt-8 text-sm text-neutral-600 dark:text-dark-900">{t`Manage time settings in Tembol HQ.`}</p>
    );
  if (!isAdmin) {
    return (
      <>
        <PageHead title={t`Settings | Time`} />
        <p className="mt-8 text-sm text-neutral-500 dark:text-dark-900">
          {t`Only workspace admins can manage time identities.`}
        </p>
      </>
    );
  }

  return (
    <>
      <PageHead title={t`Settings | Time`} />
      <div className="mb-8 border-t border-light-300 dark:border-dark-300">
        <h2 className="mb-4 mt-8 text-[14px] font-bold text-neutral-900 dark:text-dark-1000">
          {t`Kimai identities`}
        </h2>
        <p className="mb-6 text-sm text-neutral-500 dark:text-dark-900">
          {t`Map each workspace member to a non-admin Kimai user and assign a default work type. This never happens automatically.`}
        </p>
        <div className="mb-10 space-y-3">
          <h3 className="text-[13px] font-semibold text-neutral-900 dark:text-dark-1000">
            {t`Workspace projects`}
          </h3>
          <p className="text-sm text-neutral-500 dark:text-dark-900">
            {t`Cards can only use active projects authorized for this workspace. Multiple projects may share a board.`}
          </p>
          {(config?.projects ?? []).map((project) => {
            const authorized = new Set(
              selectedProjects ?? config?.authorizedProjectPublicIds ?? [],
            );
            const enabledTypes = new Set(
              projectWorkTypes[project.publicId] ??
                project.workTypes.map((type) => type.publicId),
            );
            return (
              <div
                key={project.publicId}
                className="space-y-2 rounded-md border border-light-200 p-3 dark:border-dark-400"
              >
                <label className="flex items-center gap-2 text-sm text-light-1000 dark:text-dark-1000">
                  <input
                    type="checkbox"
                    checked={authorized.has(project.publicId)}
                    disabled={!canEditWorkspace}
                    onChange={(event) => {
                      const next = new Set(authorized);
                      if (event.target.checked) next.add(project.publicId);
                      else next.delete(project.publicId);
                      setSelectedProjects([...next]);
                    }}
                  />
                  {project.name} · {project.clientName}
                </label>
                <div className="ml-6 space-y-1">
                  <p className="text-xs text-light-700 dark:text-dark-700">
                    {t`Work types enabled for this project`}
                  </p>
                  {(config?.workTypes ?? []).map((type) => (
                    <label
                      key={type.publicId}
                      className="flex items-center gap-2 text-xs text-light-1000 dark:text-dark-1000"
                    >
                      <input
                        type="checkbox"
                        checked={enabledTypes.has(type.publicId)}
                        disabled={!canEditWorkspace}
                        onChange={(event) => {
                          const next = new Set(enabledTypes);
                          if (event.target.checked) next.add(type.publicId);
                          else next.delete(type.publicId);
                          setProjectWorkTypes((current) => ({
                            ...current,
                            [project.publicId]: [...next],
                          }));
                        }}
                      />
                      {type.name}
                    </label>
                  ))}
                  <Button
                    size="sm"
                    disabled={!canEditWorkspace}
                    isLoading={configure.isPending}
                    onClick={() =>
                      configure.mutate({
                        workspacePublicId: workspace.publicId,
                        operation: "set_project_work_types",
                        projectPublicId: project.publicId,
                        workTypePublicIds: [...enabledTypes],
                        idempotencyKey: crypto.randomUUID(),
                      })
                    }
                  >
                    {t`Save work types`}
                  </Button>
                </div>
              </div>
            );
          })}
          <Button
            size="sm"
            disabled={!canEditWorkspace}
            isLoading={configure.isPending}
            onClick={() =>
              configure.mutate({
                workspacePublicId: workspace.publicId,
                operation: "set_workspace_projects",
                projectPublicIds:
                  selectedProjects ?? config?.authorizedProjectPublicIds ?? [],
                idempotencyKey: crypto.randomUUID(),
              })
            }
          >
            {t`Save project availability`}
          </Button>
        </div>
        <div className="space-y-4">
          {(members.data?.members ?? []).map((member) => {
            const identity = identities.get(member.publicId);
            const draft = drafts[member.publicId] ?? {
              kimaiUserId: identity?.kimaiUserId ?? "",
              defaultWorkTypePublicId: identity?.defaultWorkTypePublicId ?? "",
              active: identity?.active ?? true,
            };
            return (
              <div
                key={member.publicId}
                className="rounded-lg border border-light-300 p-4 dark:border-dark-400"
              >
                <p className="mb-2 text-sm font-medium text-light-1000 dark:text-dark-1000">
                  {member.user?.name ?? member.email ?? member.publicId}
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <select
                    className="rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm dark:border-dark-400 dark:bg-dark-200"
                    value={draft.kimaiUserId}
                    disabled={!canEditWorkspace}
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [member.publicId]: {
                          ...draft,
                          kimaiUserId: event.target.value,
                        },
                      }))
                    }
                  >
                    <option value="">{t`Select a Kimai user`}</option>
                    {(config?.kimaiUsers ?? [])
                      .filter((user) => !user.admin)
                      .map((user) => (
                        <option key={user.id} value={user.id}>
                          {user.alias} ({user.username})
                        </option>
                      ))}
                  </select>
                  <select
                    className="rounded-md border-light-400 bg-light-50 px-2 py-1.5 text-sm dark:border-dark-400 dark:bg-dark-200"
                    value={draft.defaultWorkTypePublicId}
                    disabled={!canEditWorkspace}
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [member.publicId]: {
                          ...draft,
                          defaultWorkTypePublicId: event.target.value,
                        },
                      }))
                    }
                  >
                    <option value="">{t`No default work type`}</option>
                    {(config?.workTypes ?? []).map((type) => (
                      <option key={type.publicId} value={type.publicId}>
                        {type.name}
                      </option>
                    ))}
                  </select>
                </div>
                <label className="mt-3 flex items-center gap-2 text-sm text-light-1000 dark:text-dark-1000">
                  <input
                    type="checkbox"
                    checked={draft.active}
                    disabled={!canEditWorkspace}
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [member.publicId]: {
                          ...draft,
                          active: event.target.checked,
                        },
                      }))
                    }
                  />
                  {t`Identity active`}
                </label>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    disabled={!canEditWorkspace || !draft.kimaiUserId}
                    isLoading={configure.isPending}
                    onClick={() =>
                      configure.mutate({
                        workspacePublicId: workspace.publicId,
                        operation: "upsert_identity",
                        targetKanUserPublicId: member.publicId,
                        kimaiUserId: draft.kimaiUserId,
                        displayName:
                          member.user?.name ?? member.email ?? member.publicId,
                        defaultWorkTypePublicId:
                          draft.defaultWorkTypePublicId || null,
                        active: draft.active,
                        idempotencyKey: crypto.randomUUID(),
                      })
                    }
                  >
                    {t`Save mapping`}
                  </Button>
                  {identity && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!canEditWorkspace || !draft.kimaiUserId}
                      isLoading={configure.isPending}
                      onClick={() =>
                        configure.mutate({
                          workspacePublicId: workspace.publicId,
                          operation: "upsert_identity",
                          targetKanUserPublicId: member.publicId,
                          kimaiUserId: draft.kimaiUserId,
                          displayName:
                            member.user?.name ??
                            member.email ??
                            member.publicId,
                          defaultWorkTypePublicId:
                            draft.defaultWorkTypePublicId || null,
                          active: !draft.active,
                          idempotencyKey: crypto.randomUUID(),
                        })
                      }
                    >
                      {draft.active
                        ? t`Deactivate identity`
                        : t`Activate identity`}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
