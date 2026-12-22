import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { env } from "next-runtime-env";
import { z } from "zod";

import * as cardRepo from "@kan/db/repository/card.repo";
import * as permissionRepo from "@kan/db/repository/permission.repo";
import * as workspaceRepo from "@kan/db/repository/workspace.repo";

import type {
  tembolTimeEntrySchema,
  TembolTimerAction,
  TembolTimerPayload,
} from "../utils/tembol-hq";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import { assertUserInWorkspace } from "../utils/auth";
import { assertPermission } from "../utils/permissions";
import {
  requestTembolTimer,
  tembolTimerResponseSchema,
} from "../utils/tembol-hq";

const cardInput = z.object({
  cardPublicId: z.string().min(12),
});

const mutationKey = z.object({
  idempotencyKey: z.string().uuid().optional(),
});

interface CardTimerContext {
  kanUserPublicId: string;
  workspacePublicId: string;
  cardPublicId: string;
  boardPublicId: string;
  cardTitle: string;
  workspaceId: number;
  actorWorkspaceRole: "admin" | "member";
}

const getCardTimerContext = async (args: {
  db: Parameters<typeof cardRepo.getTembolTimerContextByCardPublicId>[0];
  userId: string;
  cardPublicId: string;
  permission: "card:view" | "card:edit";
}): Promise<CardTimerContext> => {
  const card = await cardRepo.getTembolTimerContextByCardPublicId(
    args.db,
    args.cardPublicId,
  );

  if (!card) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: `Card with public ID ${args.cardPublicId} not found`,
    });
  }

  await assertUserInWorkspace(args.db, args.userId, card.workspaceId);
  await assertPermission(
    args.db,
    args.userId,
    card.workspaceId,
    args.permission,
  );

  const member = await permissionRepo.getMemberWithRole(
    args.db,
    args.userId,
    card.workspaceId,
  );
  if (!member) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have access to this workspace.",
    });
  }

  return {
    kanUserPublicId: member.publicId,
    workspacePublicId: card.workspacePublicId,
    cardPublicId: args.cardPublicId,
    boardPublicId: card.boardPublicId,
    cardTitle: card.title,
    workspaceId: card.workspaceId,
    actorWorkspaceRole: member.role === "admin" ? "admin" : "member",
  };
};

const getWorkspaceAdminContext = async (args: {
  db: Parameters<typeof workspaceRepo.getByPublicId>[0];
  userId: string;
  workspacePublicId: string;
}) => {
  if (env("TEMBOL_PROVISION_SECRET"))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Manage time identities in Tembol HQ.",
    });
  const workspace = await workspaceRepo.getByPublicId(
    args.db,
    args.workspacePublicId,
  );
  if (!workspace) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: `Workspace with public ID ${args.workspacePublicId} not found`,
    });
  }
  await assertUserInWorkspace(args.db, args.userId, workspace.id, "admin");
  const member = await permissionRepo.getMemberWithRole(
    args.db,
    args.userId,
    workspace.id,
  );
  if (!member) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have access to this workspace.",
    });
  }
  return {
    kanUserPublicId: member.publicId,
    workspacePublicId: workspace.publicId,
    actorWorkspaceRole: "admin" as const,
  };
};

const getHqConfig = () => {
  const baseUrl = env("TEMBOL_HQ_INTERNAL_URL");
  const sharedSecret = env("TEMBOL_HQ_SHARED_SECRET");

  if (!baseUrl || !sharedSecret) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "The Tembol HQ timer integration is not configured.",
    });
  }

  return {
    baseUrl,
    sharedSecret,
    keyId: env("TEMBOL_HQ_KEY_ID") ?? "kan",
  };
};

const callHq = async (
  action: TembolTimerAction,
  payload: Omit<TembolTimerPayload, "action">,
  idempotencyKey?: string,
) =>
  requestTembolTimer({
    ...getHqConfig(),
    idempotencyKey: idempotencyKey ?? randomUUID(),
    payload: { action, ...payload },
  });

const personalScope = z.object({
  workspacePublicId: z.string().length(12).optional(),
});

const personalWorkspaces = async (
  db: Parameters<typeof workspaceRepo.getAllByUserId>[0],
  userId: string,
  selected?: string,
) => {
  const memberships = await workspaceRepo.getAllByUserId(db, userId);
  const accessible = await Promise.all(
    memberships
      .filter(({ workspace }) => !selected || workspace.publicId === selected)
      .map(async ({ workspace }) => {
        const scope = await workspaceRepo.getByPublicId(db, workspace.publicId);
        if (!scope || scope.deletedAt) return [];
        try {
          await assertUserInWorkspace(db, userId, scope.id);
          await assertPermission(db, userId, scope.id, "board:view");
          await assertPermission(db, userId, scope.id, "card:view");
        } catch (error) {
          if (error instanceof TRPCError && error.code === "FORBIDDEN")
            return [];
          throw error;
        }
        const member = await permissionRepo.getMemberWithRole(
          db,
          userId,
          scope.id,
        );
        return member
          ? [
              {
                workspaceId: scope.id,
                workspacePublicId: scope.publicId,
                name: workspace.name,
                memberId: member.id,
                kanUserPublicId: member.publicId,
              },
            ]
          : [];
      }),
  );
  const scopes = accessible.flat();
  if (selected && !scopes.length) throw new TRPCError({ code: "FORBIDDEN" });
  return scopes;
};

export const tembolTimerRouter = createTRPCRouter({
  myTasks: protectedProcedure
    .meta({
      enabled: false,
      openapi: { enabled: false, method: "GET", path: "/tembol/my-tasks" },
    })
    .input(personalScope)
    .query(async ({ ctx, input }) => {
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      const workspaces = await personalWorkspaces(
        ctx.db,
        ctx.user.id,
        input.workspacePublicId,
      );
      const groups = await Promise.all(
        workspaces.map(async (scope) => {
          const cards = await cardRepo.getPersonalCards(
            ctx.db,
            scope.workspaceId,
            scope.memberId,
          );
          return cards.map((card) => ({
            ...card,
            workspace: scope.name,
            workspacePublicId: scope.workspacePublicId,
          }));
        }),
      );
      return groups
        .flat()
        .sort(
          (a, b) =>
            (a.dueDate?.getTime() ?? Infinity) -
              (b.dueDate?.getTime() ?? Infinity) ||
            a.title.localeCompare(b.title),
        );
    }),
  myTime: protectedProcedure
    .meta({
      enabled: false,
      openapi: { enabled: false, method: "GET", path: "/tembol/my-time" },
    })
    .input(personalScope.extend({ date: z.string().date() }))
    .query(async ({ ctx, input }) => {
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      const workspaces = await personalWorkspaces(
        ctx.db,
        ctx.user.id,
        input.workspacePublicId,
      );
      const end = new Date(input.date + "T00:00:00Z");
      end.setUTCDate(end.getUTCDate() + 7);
      const until = end.toISOString().slice(0, 10);
      return Promise.all(
        workspaces.map(async (scope) => {
          const summary = {
            workspacePublicId: scope.workspacePublicId,
            workspace: scope.name,
          };
          const entries = new Map<
            string,
            z.infer<typeof tembolTimeEntrySchema>
          >();
          const cursors = new Set<string>();
          let cursor: string | undefined;
          do {
            const result = await callHq("list", {
              workspacePublicId: scope.workspacePublicId,
              kanUserPublicId: scope.kanUserPublicId,
              actorWorkspaceRole: "member",
              listScope: "own",
              limit: 100,
              userDate: input.date,
              cursor,
            }).catch((err: unknown) => {
              if (err instanceof TRPCError && err.code === "FORBIDDEN")
                return null;
              throw err;
            });
            if (!result) return { ...summary, unavailable: true, entries: [] };
            if (result.status !== "list" || result.listScope !== "own")
              throw new TRPCError({ code: "BAD_GATEWAY" });
            for (const entry of result.entries) {
              if (entry.kanUserPublicId !== scope.kanUserPublicId)
                throw new TRPCError({ code: "BAD_GATEWAY" });
              if (entry.userDate >= input.date && entry.userDate < until)
                entries.set(entry.publicId, entry);
            }
            cursor = result.nextCursor ?? undefined;
            if (cursor && cursors.has(cursor))
              throw new TRPCError({ code: "BAD_GATEWAY" });
            if (cursor) cursors.add(cursor);
          } while (cursor);
          const cards = entries.size
            ? await cardRepo.getPersonalCards(
                ctx.db,
                scope.workspaceId,
                scope.memberId,
                [...new Set([...entries.values()].map((e) => e.cardPublicId))],
              )
            : [];
          const visible = new Set(cards.map((c) => c.publicId));
          return {
            ...summary,
            unavailable: false,
            entries: [...entries.values()].map((e) => ({
              cardPublicId: visible.has(e.cardPublicId) ? e.cardPublicId : null,
              title: visible.has(e.cardPublicId) ? e.snapshot.cardTitle : null,
              project: e.snapshot.projectName,
              projectPublicId: e.snapshot.projectPublicId,
              client: e.snapshot.clientName,
              date: e.userDate,
              seconds: e.durationSeconds,
              running: e.running,
              beginAt: e.beginAt,
              billable: e.billable,
            })),
          };
        }),
      );
    }),

  current: protectedProcedure
    .meta({
      enabled: false,
      openapi: { enabled: false, method: "GET", path: "/tembol/timer/current" },
    })
    .input(cardInput)
    .output(tembolTimerResponseSchema)
    .query(async ({ ctx, input }) => {
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      const timerContext = await getCardTimerContext({
        db: ctx.db,
        userId: ctx.user.id,
        cardPublicId: input.cardPublicId,
        permission: "card:view",
      });
      return callHq("current", timerContext);
    }),
  context: protectedProcedure
    .meta({
      enabled: false,
      openapi: { enabled: false, method: "GET", path: "/tembol/timer/context" },
    })
    .input(cardInput)
    .output(tembolTimerResponseSchema)
    .query(async ({ ctx, input }) => {
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      const timerContext = await getCardTimerContext({
        db: ctx.db,
        userId: ctx.user.id,
        cardPublicId: input.cardPublicId,
        permission: "card:view",
      });
      return callHq("context", timerContext);
    }),
  list: protectedProcedure
    .meta({
      enabled: false,
      openapi: { enabled: false, method: "GET", path: "/tembol/timer/list" },
    })
    .input(
      cardInput.extend({
        cursor: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
        listScope: z.enum(["own", "team"]).optional(),
      }),
    )
    .output(tembolTimerResponseSchema)
    .query(async ({ ctx, input }) => {
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      const timerContext = await getCardTimerContext({
        db: ctx.db,
        userId: ctx.user.id,
        cardPublicId: input.cardPublicId,
        permission: "card:view",
      });
      return callHq("list", {
        ...timerContext,
        cursor: input.cursor,
        limit: input.limit ?? 50,
        ...(input.listScope !== undefined && { listScope: input.listScope }),
      });
    }),
  start: protectedProcedure
    .meta({
      enabled: false,
      openapi: { enabled: false, method: "POST", path: "/tembol/timer/start" },
    })
    .input(
      cardInput.merge(mutationKey).extend({
        workTypePublicId: z.string().min(12).optional(),
        notes: z.string().max(2000).optional(),
        billable: z.boolean().optional(),
      }),
    )
    .output(tembolTimerResponseSchema)
    .mutation(async ({ ctx, input }) => {
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      const timerContext = await getCardTimerContext({
        db: ctx.db,
        userId: ctx.user.id,
        cardPublicId: input.cardPublicId,
        permission: "card:view",
      });
      return callHq(
        "start",
        {
          ...timerContext,
          workTypePublicId: input.workTypePublicId,
          notes: input.notes,
          billable: input.billable,
        },
        input.idempotencyKey,
      );
    }),
  stop: protectedProcedure
    .meta({
      enabled: false,
      openapi: { enabled: false, method: "POST", path: "/tembol/timer/stop" },
    })
    .input(cardInput.merge(mutationKey))
    .output(tembolTimerResponseSchema)
    .mutation(async ({ ctx, input }) => {
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      const timerContext = await getCardTimerContext({
        db: ctx.db,
        userId: ctx.user.id,
        cardPublicId: input.cardPublicId,
        permission: "card:view",
      });
      return callHq("stop", timerContext, input.idempotencyKey);
    }),
  assignProject: protectedProcedure
    .meta({
      enabled: false,
      openapi: {
        enabled: false,
        method: "POST",
        path: "/tembol/timer/assign-project",
      },
    })
    .input(
      cardInput.merge(mutationKey).extend({
        projectPublicId: z.string().min(12),
      }),
    )
    .output(tembolTimerResponseSchema)
    .mutation(async ({ ctx, input }) => {
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      const timerContext = await getCardTimerContext({
        db: ctx.db,
        userId: ctx.user.id,
        cardPublicId: input.cardPublicId,
        permission: "card:edit",
      });
      const result = await callHq(
        "configure",
        {
          ...timerContext,
          projectPublicId: input.projectPublicId,
          configuration: {
            operation: "assign_card_project",
            projectPublicId: input.projectPublicId,
          },
        },
        input.idempotencyKey,
      );
      // Never send the global Kimai identity or project catalog to a card editor.
      if (result.status === "configured")
        return {
          status: "configured" as const,
          identities: [],
          projects: [],
          workTypes: [],
          kimaiUsers: [],
          authorizedProjectPublicIds: [],
        };
      return result;
    }),
  create: protectedProcedure
    .meta({
      enabled: false,
      openapi: { enabled: false, method: "POST", path: "/tembol/timer/create" },
    })
    .input(
      cardInput.merge(mutationKey).extend({
        workTypePublicId: z.string().min(12).optional(),
        notes: z.string().max(2000).optional(),
        billable: z.boolean().optional(),
        captureMode: z.enum(["duration", "interval"]),
        userDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        beginAt: z.string().datetime({ offset: true }).optional(),
        endAt: z.string().datetime({ offset: true }).optional(),
        durationSeconds: z.number().int().positive().max(86400).optional(),
        confirmOverlap: z.boolean().optional(),
      }),
    )
    .output(tembolTimerResponseSchema)
    .mutation(async ({ ctx, input }) => {
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      const timerContext = await getCardTimerContext({
        db: ctx.db,
        userId: ctx.user.id,
        cardPublicId: input.cardPublicId,
        permission: "card:view",
      });
      return callHq(
        "create",
        {
          ...timerContext,
          workTypePublicId: input.workTypePublicId,
          notes: input.notes,
          billable: input.billable,
          captureMode: input.captureMode,
          userDate: input.userDate,
          beginAt: input.beginAt,
          endAt: input.endAt,
          durationSeconds: input.durationSeconds,
          confirmOverlap: input.confirmOverlap,
        },
        input.idempotencyKey,
      );
    }),
  update: protectedProcedure
    .meta({
      enabled: false,
      openapi: { enabled: false, method: "POST", path: "/tembol/timer/update" },
    })
    .input(
      cardInput.merge(mutationKey).extend({
        entryPublicId: z.string().min(1),
        expectedRevision: z.number().int().positive(),
        workTypePublicId: z.string().min(12).optional(),
        notes: z.string().max(2000).optional(),
        billable: z.boolean().optional(),
        captureMode: z.enum(["duration", "interval"]).optional(),
        userDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        beginAt: z.string().datetime({ offset: true }).optional(),
        endAt: z.string().datetime({ offset: true }).optional(),
        durationSeconds: z.number().int().positive().max(86400).optional(),
        confirmOverlap: z.boolean().optional(),
      }),
    )
    .output(tembolTimerResponseSchema)
    .mutation(async ({ ctx, input }) => {
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      const timerContext = await getCardTimerContext({
        db: ctx.db,
        userId: ctx.user.id,
        cardPublicId: input.cardPublicId,
        permission: "card:view",
      });
      return callHq(
        "update",
        {
          ...timerContext,
          entryPublicId: input.entryPublicId,
          expectedRevision: input.expectedRevision,
          workTypePublicId: input.workTypePublicId,
          notes: input.notes,
          billable: input.billable,
          captureMode: input.captureMode,
          userDate: input.userDate,
          beginAt: input.beginAt,
          endAt: input.endAt,
          durationSeconds: input.durationSeconds,
          confirmOverlap: input.confirmOverlap,
        },
        input.idempotencyKey,
      );
    }),
  delete: protectedProcedure
    .meta({
      enabled: false,
      openapi: { enabled: false, method: "POST", path: "/tembol/timer/delete" },
    })
    .input(
      cardInput.merge(mutationKey).extend({
        entryPublicId: z.string().min(1),
        expectedRevision: z.number().int().positive(),
      }),
    )
    .output(tembolTimerResponseSchema)
    .mutation(async ({ ctx, input }) => {
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      const timerContext = await getCardTimerContext({
        db: ctx.db,
        userId: ctx.user.id,
        cardPublicId: input.cardPublicId,
        permission: "card:view",
      });
      return callHq(
        "delete",
        {
          ...timerContext,
          entryPublicId: input.entryPublicId,
          expectedRevision: input.expectedRevision,
        },
        input.idempotencyKey,
      );
    }),
  configuration: protectedProcedure
    .meta({
      enabled: false,
      openapi: {
        enabled: false,
        method: "GET",
        path: "/tembol/timer/configuration",
      },
    })
    .input(z.object({ workspacePublicId: z.string().min(12) }))
    .output(tembolTimerResponseSchema)
    .query(async ({ ctx, input }) => {
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      const admin = await getWorkspaceAdminContext({
        db: ctx.db,
        userId: ctx.user.id,
        workspacePublicId: input.workspacePublicId,
      });
      return callHq("configure", {
        ...admin,
        configuration: { operation: "list" },
      });
    }),
  configure: protectedProcedure
    .meta({
      enabled: false,
      openapi: {
        enabled: false,
        method: "POST",
        path: "/tembol/timer/configure",
      },
    })
    .input(
      z.object({
        workspacePublicId: z.string().min(12),
        idempotencyKey: z.string().uuid().optional(),
        operation: z.enum([
          "upsert_identity",
          "set_default_work_type",
          "set_workspace_projects",
          "set_project_work_types",
        ]),
        targetKanUserPublicId: z.string().min(12).optional(),
        kimaiUserId: z.string().min(1).optional(),
        displayName: z.string().min(1).max(255).optional(),
        defaultWorkTypePublicId: z.string().min(12).nullable().optional(),
        projectPublicIds: z.array(z.string().min(12)).optional(),
        projectPublicId: z.string().min(12).optional(),
        workTypePublicIds: z.array(z.string().min(12)).optional(),
        active: z.boolean().optional(),
      }),
    )
    .output(tembolTimerResponseSchema)
    .mutation(async ({ ctx, input }) => {
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      const admin = await getWorkspaceAdminContext({
        db: ctx.db,
        userId: ctx.user.id,
        workspacePublicId: input.workspacePublicId,
      });
      return callHq(
        "configure",
        {
          ...admin,
          configuration: {
            operation: input.operation,
            targetKanUserPublicId: input.targetKanUserPublicId,
            kimaiUserId: input.kimaiUserId,
            displayName: input.displayName,
            defaultWorkTypePublicId: input.defaultWorkTypePublicId,
            projectPublicIds: input.projectPublicIds,
            projectPublicId: input.projectPublicId,
            workTypePublicIds: input.workTypePublicIds,
            active: input.active,
          },
        },
        input.idempotencyKey,
      );
    }),
});
