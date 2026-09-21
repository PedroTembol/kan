import { beforeEach, describe, expect, it, vi } from "vitest";

import * as cardRepo from "@kan/db/repository/card.repo";

import { assertPermission, hasPermission } from "../utils/permissions";
import { cardRouter } from "./card";

vi.mock("@kan/db/client", () => ({ createDrizzleClient: vi.fn(() => ({})) }));
vi.mock("@kan/auth/server", () => ({ initAuth: vi.fn(() => ({ api: {} })) }));
vi.mock("@kan/db/repository/card.repo", () => ({
  getCardReferenceContextByPublicId: vi.fn(),
  searchReferenceCandidates: vi.fn(),
  getMentionedInCards: vi.fn(),
}));
vi.mock("../utils/permissions", () => ({
  assertPermission: vi.fn(),
  hasPermission: vi.fn(),
  assertCanEdit: vi.fn(),
  assertCanDelete: vi.fn(),
}));
vi.mock("../utils/notifications", () => ({ sendMentionEmails: vi.fn() }));
vi.mock("../utils/webhook", () => ({
  createCardWebhookPayload: vi.fn(),
  sendWebhooksForWorkspace: vi.fn(),
}));

const mockGetContext = cardRepo.getCardReferenceContextByPublicId as ReturnType<
  typeof vi.fn
>;
const mockSearch = cardRepo.searchReferenceCandidates as ReturnType<
  typeof vi.fn
>;
const mockGetMentionedIn = cardRepo.getMentionedInCards as ReturnType<
  typeof vi.fn
>;
const mockAssertPermission = assertPermission as ReturnType<typeof vi.fn>;
const mockHasPermission = hasPermission as ReturnType<typeof vi.fn>;

describe("card references router", () => {
  const db = {} as never;
  const userId = "10000000-0000-4000-8000-000000000000";
  const authenticatedContext = {
    db,
    user: {
      id: userId,
      name: "Ada",
      email: "ada@example.com",
    },
  } as never;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetContext.mockResolvedValue({
      id: 1,
      publicId: "card12345678",
      boardId: 2,
      boardPublicId: "board1234567",
      workspaceId: 3,
      workspaceVisibility: "private",
    });
    mockAssertPermission.mockResolvedValue(undefined);
    mockHasPermission.mockResolvedValue(true);
    mockSearch.mockResolvedValue([]);
    mockGetMentionedIn.mockResolvedValue([]);
  });

  it("authorizes candidate search and scopes it to the source workspace and board", async () => {
    mockSearch.mockResolvedValue([
      {
        id: 999,
        publicId: "card87654321",
        title: "Roadmap",
        boardPublicId: "board1234567",
        boardName: "Product",
        listName: "Now",
        sameBoard: true,
      },
    ]);

    const result = await cardRouter
      .createCaller(authenticatedContext)
      .referenceCandidates({
        sourceCardPublicId: "card12345678",
        query: "road",
      });

    expect(mockAssertPermission).toHaveBeenCalledWith(
      db,
      userId,
      3,
      "card:view",
    );
    expect(mockSearch).toHaveBeenCalledWith(db, {
      workspaceId: 3,
      sourceCardId: 1,
      sourceBoardId: 2,
      query: "road",
      limit: 10,
    });
    expect(result).toEqual([
      {
        publicId: "card87654321",
        title: "Roadmap",
        boardPublicId: "board1234567",
        boardName: "Product",
        listName: "Now",
        sameBoard: true,
      },
    ]);
    expect(result[0]).not.toHaveProperty("id");
  });

  it("does not expose private incoming references to a non-member", async () => {
    mockHasPermission.mockResolvedValue(false);

    await expect(
      cardRouter.createCaller(authenticatedContext).mentionedIn({
        cardPublicId: "card12345678",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    expect(mockGetMentionedIn).not.toHaveBeenCalled();
  });

  it("limits anonymous incoming references to public source cards", async () => {
    mockGetContext.mockResolvedValue({
      id: 1,
      publicId: "card12345678",
      boardId: 2,
      boardPublicId: "board1234567",
      workspaceId: 3,
      workspaceVisibility: "public",
    });

    await cardRouter
      .createCaller({ db, user: null } as never)
      .mentionedIn({ cardPublicId: "card12345678" });

    expect(mockGetMentionedIn).toHaveBeenCalledWith(db, {
      targetCardPublicId: "card12345678",
      targetCardId: 1,
      workspaceId: 3,
      includePrivate: false,
      limit: 10,
    });
  });
});
