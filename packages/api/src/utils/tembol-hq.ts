import { createHash, createHmac, randomBytes } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { createLogger } from "@kan/logger";

const log = createLogger("tembol-hq");

export const tembolTimerActionSchema = z.enum([
  "current",
  "start",
  "stop",
  "context",
  "list",
  "create",
  "update",
  "delete",
  "configure",
]);
export type TembolTimerAction = z.infer<typeof tembolTimerActionSchema>;

export const tembolWorkTypeSchema = z.object({
  publicId: z.string(),
  name: z.string(),
});

export const tembolProjectSchema = z.object({
  publicId: z.string(),
  name: z.string(),
  clientName: z.string(),
  billable: z.boolean().optional(),
  workTypes: z.array(tembolWorkTypeSchema),
});

export const tembolTimeEntrySchema = z.object({
  publicId: z.string(),
  revision: z.number().int().positive(),
  kanUserPublicId: z.string(),
  personName: z.string(),
  cardPublicId: z.string(),
  captureMode: z.enum(["timer", "duration", "interval"]),
  userDate: z.string(),
  beginAt: z.string().datetime({ offset: true }).nullable(),
  endAt: z.string().datetime({ offset: true }).nullable(),
  durationSeconds: z.number().int().nonnegative(),
  notes: z.string(),
  billable: z.boolean().optional(),
  running: z.boolean(),
  snapshot: z.object({
    cardTitle: z.string(),
    projectPublicId: z.string(),
    projectName: z.string(),
    clientName: z.string(),
    workTypePublicId: z.string(),
    workTypeName: z.string(),
  }),
  updatedAt: z.string().datetime({ offset: true }),
});

export const tembolTimerResponseSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("idle"),
    elapsedSeconds: z.number().int().nonnegative(),
  }),
  z.object({
    status: z.literal("running"),
    timer: z.object({
      publicId: z.string(),
      cardPublicId: z.string(),
      startedAt: z.string().datetime({ offset: true }),
      workTypeName: z.string().optional(),
      serviceCategory: z.string().optional(),
      projectName: z.string().optional(),
      elapsedSeconds: z.number().int().nonnegative(),
    }),
  }),
  z.object({
    status: z.literal("context"),
    mapped: z.boolean(),
    identity: z
      .object({
        kanUserPublicId: z.string(),
        displayName: z.string(),
        kimaiUserId: z.string(),
        defaultWorkTypePublicId: z.string().nullable(),
        active: z.boolean(),
      })
      .nullable(),
    cardProject: tembolProjectSchema.nullable(),
    availableProjects: z.array(tembolProjectSchema),
    defaultWorkTypePublicId: z.string().nullable(),
    defaultWorkTypeValid: z.boolean(),
    running: z
      .object({
        publicId: z.string(),
        cardPublicId: z.string(),
        startedAt: z.string().datetime({ offset: true }),
        workTypeName: z.string().optional(),
        elapsedSeconds: z.number().int().nonnegative(),
      })
      .nullable(),
    elapsedSeconds: z.number().int().nonnegative(),
    viewerIsAdmin: z.boolean(),
  }),
  z.object({
    status: z.literal("list"),
    entries: z.array(tembolTimeEntrySchema),
    nextCursor: z.string().nullable(),
    totalSeconds: z.number().int().nonnegative(),
    visibleCount: z.number().int().nonnegative(),
    viewerIsAdmin: z.boolean(),
    listScope: z.enum(["own", "team"]),
    totalsByUser: z.array(
      z.object({
        kanUserPublicId: z.string(),
        personName: z.string(),
        totalSeconds: z.number().int().nonnegative(),
        entryCount: z.number().int().nonnegative(),
      }),
    ),
  }),
  z.object({
    status: z.literal("entry"),
    entry: tembolTimeEntrySchema,
    elapsedSeconds: z.number().int().nonnegative(),
  }),
  z.object({
    status: z.literal("deleted"),
    entryPublicId: z.string(),
    elapsedSeconds: z.number().int().nonnegative(),
  }),
  z.object({
    status: z.literal("configured"),
    identities: z.array(
      z.object({
        kanUserPublicId: z.string(),
        displayName: z.string(),
        kimaiUserId: z.string(),
        defaultWorkTypePublicId: z.string().nullable(),
        active: z.boolean(),
      }),
    ),
    projects: z.array(tembolProjectSchema),
    workTypes: z.array(tembolWorkTypeSchema),
    kimaiUsers: z.array(
      z.object({
        id: z.string(),
        alias: z.string(),
        username: z.string(),
        admin: z.boolean(),
      }),
    ),
    authorizedProjectPublicIds: z.array(z.string()),
  }),
]);

export type TembolTimerResponse = z.infer<typeof tembolTimerResponseSchema>;

export interface TembolTimerPayload {
  action: TembolTimerAction;
  kanUserPublicId: string;
  workspacePublicId: string;
  cardPublicId?: string;
  boardPublicId?: string;
  cardTitle?: string;
  projectPublicId?: string;
  workTypePublicId?: string;
  notes?: string;
  billable?: boolean;
  captureMode?: "duration" | "interval";
  userDate?: string;
  beginAt?: string;
  endAt?: string;
  durationSeconds?: number;
  confirmOverlap?: boolean;
  entryPublicId?: string;
  expectedRevision?: number;
  cursor?: string;
  limit?: number;
  listScope?: "own" | "team";
  actorWorkspaceRole?: "owner" | "admin" | "member";
  configuration?: Record<string, unknown>;
}

interface TembolHqRequestOptions {
  baseUrl: string;
  sharedSecret: string;
  keyId: string;
  idempotencyKey: string;
  payload: TembolTimerPayload;
  fetchFn?: typeof fetch;
  now?: () => number;
  createNonce?: () => string;
}

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Serialize only the integration contract fields in a deterministic order.
 * The exact returned bytes are hashed and sent to HQ.
 */
export const serializeTembolTimerPayload = (
  payload: TembolTimerPayload,
): string =>
  JSON.stringify({
    action: payload.action,
    kanUserPublicId: payload.kanUserPublicId,
    workspacePublicId: payload.workspacePublicId,
    ...(payload.cardPublicId !== undefined && {
      cardPublicId: payload.cardPublicId,
    }),
    ...(payload.boardPublicId !== undefined && {
      boardPublicId: payload.boardPublicId,
    }),
    ...(payload.cardTitle !== undefined && { cardTitle: payload.cardTitle }),
    ...(payload.projectPublicId !== undefined && {
      projectPublicId: payload.projectPublicId,
    }),
    ...(payload.workTypePublicId !== undefined && {
      workTypePublicId: payload.workTypePublicId,
    }),
    ...(payload.billable !== undefined && { billable: payload.billable }),
    ...(payload.notes !== undefined && { notes: payload.notes }),
    ...(payload.captureMode !== undefined && {
      captureMode: payload.captureMode,
    }),
    ...(payload.userDate !== undefined && { userDate: payload.userDate }),
    ...(payload.beginAt !== undefined && { beginAt: payload.beginAt }),
    ...(payload.endAt !== undefined && { endAt: payload.endAt }),
    ...(payload.durationSeconds !== undefined && {
      durationSeconds: payload.durationSeconds,
    }),
    ...(payload.confirmOverlap !== undefined && {
      confirmOverlap: payload.confirmOverlap,
    }),
    ...(payload.entryPublicId !== undefined && {
      entryPublicId: payload.entryPublicId,
    }),
    ...(payload.expectedRevision !== undefined && {
      expectedRevision: payload.expectedRevision,
    }),
    ...(payload.cursor !== undefined && { cursor: payload.cursor }),
    ...(payload.limit !== undefined && { limit: payload.limit }),
    ...(payload.listScope !== undefined && { listScope: payload.listScope }),
    ...(payload.actorWorkspaceRole !== undefined && {
      actorWorkspaceRole: payload.actorWorkspaceRole,
    }),
    ...(payload.configuration !== undefined && {
      configuration: payload.configuration,
    }),
  });

export const createTembolHqSignature = (args: {
  sharedSecret: string;
  timestamp: string;
  nonce: string;
  method: "POST";
  pathname: string;
  rawBody: string;
}): string => {
  const bodyHash = createHash("sha256").update(args.rawBody).digest("hex");
  const canonicalRequest = [
    args.timestamp,
    args.nonce,
    args.method,
    args.pathname,
    bodyHash,
  ].join(".");

  return createHmac("sha256", args.sharedSecret)
    .update(canonicalRequest)
    .digest("hex");
};

export const requestTembolTimer = async (
  options: TembolHqRequestOptions,
): Promise<TembolTimerResponse> => {
  const pathname = `/api/v1/integrations/kan/timer/${options.payload.action}`;
  const rawBody = serializeTembolTimerPayload(options.payload);
  const timestamp = Math.floor(
    (options.now?.() ?? Date.now()) / 1000,
  ).toString();
  const nonce =
    options.createNonce?.() ?? randomBytes(18).toString("base64url");
  const signature = createTembolHqSignature({
    sharedSecret: options.sharedSecret,
    timestamp,
    nonce,
    method: "POST",
    pathname,
    rawBody,
  });
  const url = `${options.baseUrl.replace(/\/$/, "")}${pathname}`;

  let response: Response;
  try {
    response = await (options.fetchFn ?? fetch)(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-tembol-key-id": options.keyId,
        "x-tembol-timestamp": timestamp,
        "x-tembol-nonce": nonce,
        "x-tembol-signature": signature,
        "x-idempotency-key": options.idempotencyKey,
      },
      body: rawBody,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    log.error(
      { err: error, action: options.payload.action },
      "HQ request failed",
    );
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message: "Tembol HQ is unavailable. Please try again.",
    });
  }

  if (!response.ok) {
    log.warn(
      { status: response.status, action: options.payload.action },
      "HQ rejected timer request",
    );
    let providerDetail: string | undefined;
    try {
      const problem = (await response.json()) as { detail?: unknown };
      if (typeof problem.detail === "string") {
        providerDetail = problem.detail.slice(0, 300);
      }
    } catch {
      // Error responses may omit JSON; keep the safe fallback below.
    }
    if (response.status === 409) {
      throw new TRPCError({
        code: "CONFLICT",
        message:
          providerDetail ??
          "The timer changed in another session. Refresh and try again.",
      });
    }
    if (response.status === 403 || response.status === 422) {
      throw new TRPCError({
        code: response.status === 403 ? "FORBIDDEN" : "BAD_REQUEST",
        message: providerDetail ?? "This timer is not mapped in Tembol HQ.",
      });
    }
    throw new TRPCError({
      code: response.status >= 500 ? "SERVICE_UNAVAILABLE" : "BAD_GATEWAY",
      message:
        response.status >= 500
          ? (providerDetail ?? "Tembol HQ is unavailable. Please try again.")
          : "Tembol HQ could not process the timer request.",
    });
  }

  let responseBody: unknown;
  try {
    responseBody = await response.json();
  } catch (error) {
    log.error(
      { err: error, action: options.payload.action },
      "HQ returned invalid JSON",
    );
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message: "Tembol HQ returned an invalid timer response.",
    });
  }

  const parsed = tembolTimerResponseSchema.safeParse(responseBody);
  if (!parsed.success) {
    log.error(
      { issues: parsed.error.issues, action: options.payload.action },
      "HQ timer response did not match the contract",
    );
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message: "Tembol HQ returned an invalid timer response.",
    });
  }

  return parsed.data;
};
