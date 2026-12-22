import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as cardRepo from "@kan/db/repository/card.repo";
import * as permissionRepo from "@kan/db/repository/permission.repo";
import * as workspaceRepo from "@kan/db/repository/workspace.repo";

import type * as TembolHqModule from "../utils/tembol-hq";
import { assertUserInWorkspace } from "../utils/auth";
import { assertPermission } from "../utils/permissions";
import { tembolTimerRouter } from "./tembol-timer";

const mocks = vi.hoisted(() => ({
  env: vi.fn(),
  requestTembolTimer: vi.fn(),
}));

vi.mock("next-runtime-env", () => ({ env: mocks.env }));
vi.mock("@kan/db/client", () => ({ createDrizzleClient: vi.fn(() => ({})) }));
vi.mock("@kan/auth/server", () => ({ initAuth: vi.fn(() => ({ api: {} })) }));
vi.mock("@kan/db/repository/card.repo", () => ({
  getPersonalCards: vi.fn(),
  getTembolTimerContextByCardPublicId: vi.fn(),
}));
vi.mock("@kan/db/repository/permission.repo", () => ({
  getMemberWithRole: vi.fn(),
}));
vi.mock("@kan/db/repository/workspace.repo", () => ({
  getAllByUserId: vi.fn(),
  getByPublicId: vi.fn(),
}));
vi.mock("../utils/auth", () => ({ assertUserInWorkspace: vi.fn() }));
vi.mock("../utils/permissions", () => ({ assertPermission: vi.fn() }));
vi.mock("../utils/tembol-hq", async (importOriginal) => {
  const original = await importOriginal<typeof TembolHqModule>();
  return { ...original, requestTembolTimer: mocks.requestTembolTimer };
});

const mockGetCard = cardRepo.getTembolTimerContextByCardPublicId as ReturnType<
  typeof vi.fn
>;
const mockGetMember = permissionRepo.getMemberWithRole as ReturnType<
  typeof vi.fn
>;
const mockGetWorkspace = workspaceRepo.getByPublicId as ReturnType<
  typeof vi.fn
>;
const mockAssertUserInWorkspace = assertUserInWorkspace as ReturnType<
  typeof vi.fn
>;
const mockAssertPermission = assertPermission as ReturnType<typeof vi.fn>;

describe("Tembol native timer router", () => {
  const mockDb = {} as never;
  const ctx = {
    db: mockDb,
    user: {
      id: "10000000-0000-4000-8000-000000000000",
      name: "Test User",
      email: "test@example.com",
    },
  } as never;
  const cardPublicId = "card12345678";

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.env.mockImplementation((name: string) => {
      const values: Record<string, string> = {
        TEMBOL_HQ_INTERNAL_URL: "http://hq:3000",
        TEMBOL_HQ_SHARED_SECRET: "server-only-secret",
        TEMBOL_HQ_KEY_ID: "kan-primary",
      };
      return values[name];
    });
    mockGetCard.mockResolvedValue({
      id: 1,
      title: "Diseñar página",
      workspaceId: 2,
      workspacePublicId: "workspace001",
      boardPublicId: "board1234567",
    });
    mockGetMember.mockResolvedValue({
      id: 3,
      publicId: "member123456",
      role: "member",
      roleId: null,
    });
    mockGetWorkspace.mockResolvedValue({
      id: 2,
      publicId: "workspace001",
    });
    mockAssertUserInWorkspace.mockResolvedValue(undefined);
    mockAssertPermission.mockResolvedValue(undefined);
    mocks.requestTembolTimer.mockResolvedValue({
      status: "idle",
      elapsedSeconds: 0,
    });
  });

  it("limits task and time queries to authenticated and permitted memberships", async () => {
    const caller = tembolTimerRouter.createCaller(ctx);
    vi.mocked(workspaceRepo.getAllByUserId).mockResolvedValue([
      { workspace: { publicId: "workspace001", name: "Studio" } },
    ] as never);
    await expect(
      caller.myTasks({ workspacePublicId: "workspace002" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    mockAssertPermission.mockRejectedValueOnce(
      new TRPCError({ code: "FORBIDDEN" }),
    );
    await expect(caller.myTime({ date: "2026-12-21" })).resolves.toEqual([]);
    expect(mocks.requestTembolTimer).not.toHaveBeenCalled();
    vi.mocked(cardRepo.getPersonalCards).mockResolvedValue([]);
    await caller.myTasks({});
    expect(cardRepo.getPersonalCards).toHaveBeenCalledWith(mockDb, 2, 3);
  });
  it("pages only the caller's weekly entries and redacts removed cards", async () => {
    const caller = tembolTimerRouter.createCaller(ctx);
    vi.mocked(workspaceRepo.getAllByUserId).mockResolvedValue([
      { workspace: { publicId: "workspace001", name: "Studio" } },
    ] as never);
    vi.mocked(cardRepo.getPersonalCards).mockResolvedValue([]);
    const entry = {
      kanUserPublicId: "member123456",
      userDate: "2026-12-22",
      cardPublicId,
      publicId: "entry",
      snapshot: { cardTitle: "secret" },
      durationSeconds: 181,
    };
    const page = {
      status: "list",
      listScope: "own",
      entries: [entry],
      nextCursor: "entry",
    };
    mocks.requestTembolTimer.mockResolvedValueOnce(page).mockResolvedValueOnce({
      ...page,
      nextCursor: null,
      entries: [{ ...entry, userDate: "2026-12-28", publicId: "older" }],
    });
    const result = await caller.myTime({ date: "2026-12-21" });
    expect(mocks.requestTembolTimer.mock.calls[1]?.[0]).toMatchObject({
      payload: {
        listScope: "own",
        kanUserPublicId: "member123456",
        cursor: "entry",
        userDate: "2026-12-21",
      },
    });
    expect(result[0]?.entries).toMatchObject([
      { cardPublicId: null, title: null, seconds: 181 },
    ]);
    mocks.requestTembolTimer.mockResolvedValueOnce({
      ...page,
      entries: [{ ...entry, kanUserPublicId: "other" }],
    });
    await expect(caller.myTime({ date: "2026-12-21" })).rejects.toMatchObject({
      code: "BAD_GATEWAY",
    });
  });
  it("forwards non-billable time on each mutation", async () => {
    const caller = tembolTimerRouter.createCaller(ctx);
    await caller.start({ cardPublicId, billable: false });
    await caller.create({
      cardPublicId,
      billable: false,
      captureMode: "duration",
      durationSeconds: 181,
      userDate: "2026-12-22",
    });
    await caller.update({
      cardPublicId,
      billable: false,
      entryPublicId: "entry",
      expectedRevision: 2,
    });
    for (const [options] of mocks.requestTembolTimer.mock.calls)
      expect(options).toMatchObject({ payload: { billable: false } });
  });

  it("requires an authenticated Kan session", async () => {
    await expect(
      tembolTimerRouter
        .createCaller({ db: mockDb, user: null } as never)
        .current({
          cardPublicId,
        }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });

    expect(mocks.requestTembolTimer).not.toHaveBeenCalled();
  });

  it("rejects cards outside an active regular board", async () => {
    mockGetCard.mockResolvedValueOnce(null);

    await expect(
      tembolTimerRouter.createCaller(ctx).current({ cardPublicId }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mocks.requestTembolTimer).not.toHaveBeenCalled();
  });

  it("derives the actor from the session member and never accepts an acting user", async () => {
    await tembolTimerRouter.createCaller(ctx).start({
      cardPublicId,
      idempotencyKey: "22222222-2222-4222-8222-222222222222",
      workTypePublicId: "worktype-des01",
    });

    expect(mockAssertPermission).toHaveBeenCalledWith(
      mockDb,
      "10000000-0000-4000-8000-000000000000",
      2,
      "card:view",
    );
    expect(mocks.requestTembolTimer.mock.calls[0]?.[0]).toMatchObject({
      baseUrl: "http://hq:3000",
      sharedSecret: "server-only-secret",
      keyId: "kan-primary",
      idempotencyKey: "22222222-2222-4222-8222-222222222222",
      payload: {
        action: "start",
        kanUserPublicId: "member123456",
        workspacePublicId: "workspace001",
        cardPublicId,
        boardPublicId: "board1234567",
        cardTitle: "Diseñar página",
        workTypePublicId: "worktype-des01",
      },
    });
  });

  it("requires card edit permission to assign a project", async () => {
    await tembolTimerRouter.createCaller(ctx).assignProject({
      cardPublicId,
      projectPublicId: "project-portal01",
      idempotencyKey: "22222222-2222-4222-8222-222222222222",
    });
    expect(mockAssertPermission).toHaveBeenCalledWith(
      mockDb,
      "10000000-0000-4000-8000-000000000000",
      2,
      "card:edit",
    );
  });

  it("keeps global identity management in HQ when provisioning is active", async () => {
    mocks.env.mockReturnValueOnce("configured");
    await expect(
      tembolTimerRouter
        .createCaller(ctx)
        .configuration({ workspacePublicId: "workspace001" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.requestTembolTimer).not.toHaveBeenCalled();
  });
  it("does not expose the HQ catalog on project assignment", async () => {
    mocks.requestTembolTimer.mockResolvedValueOnce({
      status: "configured",
      identities: [{ displayName: "Sensitive" }],
      kimaiUsers: [{ username: "Hidden" }],
    });
    const result = await tembolTimerRouter
      .createCaller(ctx)
      .assignProject({ cardPublicId, projectPublicId: "project-pilot01" });
    expect(result).toMatchObject({
      status: "configured",
      identities: [],
      kimaiUsers: [],
      projects: [],
    });
  });
  it("denies configuration to non-admins", async () => {
    mockAssertUserInWorkspace.mockRejectedValueOnce(
      new TRPCError({
        code: "FORBIDDEN",
        message: "You do not have access to this workspace",
      }),
    );
    await expect(
      tembolTimerRouter.createCaller(ctx).configure({
        workspacePublicId: "workspace001",
        operation: "upsert_identity",
        targetKanUserPublicId: "member999999",
        kimaiUserId: "11",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.requestTembolTimer).not.toHaveBeenCalled();
  });

  it("does not publish private time as comments and lists through HQ", async () => {
    mocks.requestTembolTimer.mockResolvedValueOnce({
      status: "list",
      entries: [],
      nextCursor: null,
      totalSeconds: 0,
      visibleCount: 0,
      viewerIsAdmin: false,
      listScope: "own",
      totalsByUser: [],
    });
    await tembolTimerRouter.createCaller(ctx).list({ cardPublicId });
    expect(mocks.requestTembolTimer.mock.calls[0]?.[0]).toMatchObject({
      payload: {
        action: "list",
        kanUserPublicId: "member123456",
      },
    });
  });

  it("forwards listScope and project work-type configuration to HQ", async () => {
    mocks.requestTembolTimer.mockResolvedValueOnce({
      status: "list",
      entries: [],
      nextCursor: null,
      totalSeconds: 0,
      visibleCount: 0,
      viewerIsAdmin: true,
      listScope: "team",
      totalsByUser: [],
    });
    await tembolTimerRouter.createCaller(ctx).list({
      cardPublicId,
      listScope: "team",
    });
    expect(mocks.requestTembolTimer.mock.calls[0]?.[0]).toMatchObject({
      payload: { action: "list", listScope: "team" },
    });

    mocks.requestTembolTimer.mockResolvedValueOnce({
      status: "configured",
      identities: [],
      projects: [],
      workTypes: [],
      kimaiUsers: [],
      authorizedProjectPublicIds: [],
    });
    await tembolTimerRouter.createCaller(ctx).configure({
      workspacePublicId: "workspace001",
      operation: "set_project_work_types",
      projectPublicId: "project-portal01",
      workTypePublicIds: ["worktype-des01"],
      idempotencyKey: "22222222-2222-4222-8222-222222222222",
    });
    expect(mocks.requestTembolTimer.mock.calls[1]?.[0]).toMatchObject({
      payload: {
        action: "configure",
        configuration: {
          operation: "set_project_work_types",
          projectPublicId: "project-portal01",
          workTypePublicIds: ["worktype-des01"],
        },
      },
    });
  });
});
