import { TRPCError } from "@trpc/server";

import type { dbClient } from "@kan/db/client";
import * as cardRepo from "@kan/db/repository/card.repo";
import {
  hasMalformedCardReferences,
  parseCardReferencesFromHTML,
} from "@kan/shared/utils";

import { hasPermission } from "./permissions";

export async function assertCardReferencesAreAccessible(
  db: dbClient,
  userId: string,
  workspaceId: number,
  html: string | null | undefined,
): Promise<void> {
  if (!html) return;

  if (hasMalformedCardReferences(html)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Card reference markup is invalid",
    });
  }

  const referencedPublicIds = parseCardReferencesFromHTML(html);
  if (referencedPublicIds.length === 0) return;

  if (!(await hasPermission(db, userId, workspaceId, "card:view"))) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have permission to reference cards",
    });
  }

  const accessibleCards = await cardRepo.getReferenceableCardsByPublicIds(
    db,
    workspaceId,
    referencedPublicIds,
  );
  const accessiblePublicIds = new Set(
    accessibleCards.map((card) => card.publicId),
  );

  if (
    referencedPublicIds.some((publicId) => !accessiblePublicIds.has(publicId))
  ) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "One or more referenced cards are unavailable",
    });
  }
}
