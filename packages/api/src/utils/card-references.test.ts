import { beforeEach, describe, expect, it, vi } from "vitest";

import * as cardRepo from "@kan/db/repository/card.repo";

import { assertCardReferencesAreAccessible } from "./card-references";
import { hasPermission } from "./permissions";

vi.mock("@kan/db/repository/card.repo", () => ({
  getReferenceableCardsByPublicIds: vi.fn(),
}));
vi.mock("./permissions", () => ({ hasPermission: vi.fn() }));

const mockGetReferenceableCards =
  cardRepo.getReferenceableCardsByPublicIds as ReturnType<typeof vi.fn>;
const mockHasPermission = hasPermission as ReturnType<typeof vi.fn>;

const reference = (publicId: string, canonicalPublicId = publicId) =>
  `<a data-type="mention" data-mention-type="card" data-id="${publicId}" data-card-reference="${canonicalPublicId}">@Card</a>`;

describe("assertCardReferencesAreAccessible", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHasPermission.mockResolvedValue(true);
  });

  it("accepts references resolved inside the authorized workspace", async () => {
    mockGetReferenceableCards.mockResolvedValue([{ publicId: "card12345678" }]);

    await expect(
      assertCardReferencesAreAccessible(
        {} as never,
        "user-id",
        42,
        reference("card12345678"),
      ),
    ).resolves.toBeUndefined();

    expect(mockGetReferenceableCards).toHaveBeenCalledWith({}, 42, [
      "card12345678",
    ]);
  });

  it("does not reveal a missing or inaccessible destination", async () => {
    mockGetReferenceableCards.mockResolvedValue([]);

    await expect(
      assertCardReferencesAreAccessible(
        {} as never,
        "user-id",
        42,
        reference("card12345678"),
      ),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "One or more referenced cards are unavailable",
    });
  });

  it("rejects forged markup before querying the database", async () => {
    await expect(
      assertCardReferencesAreAccessible(
        {} as never,
        "user-id",
        42,
        reference("card12345678", "card87654321"),
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    expect(mockGetReferenceableCards).not.toHaveBeenCalled();
  });

  it("requires card view permission before resolving destinations", async () => {
    mockHasPermission.mockResolvedValue(false);

    await expect(
      assertCardReferencesAreAccessible(
        {} as never,
        "user-id",
        42,
        reference("card12345678"),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    expect(mockGetReferenceableCards).not.toHaveBeenCalled();
  });
});
