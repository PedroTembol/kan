import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import type { dbClient } from "@kan/db/client";
import {
  account,
  boards,
  cardActivities,
  cards,
  lists,
  session,
  users,
  verification,
  workspaceInviteLinks,
  workspaceMemberPermissions,
  workspaceMembers,
  workspaceRolePermissions,
  workspaceRoles,
  workspaces,
} from "@kan/db/schema";
import {
  generateUID,
  generateWorkspacePrefix,
  getDefaultPermissions,
} from "@kan/shared";

const publicId = z.string().regex(/^[a-z0-9]{12}$/);
const uuid = z.string().uuid();
const password = z.string().min(12).max(128);
const name = z.string().trim().min(1).max(255);
const project = z
  .object({
    op: z.literal("project"),
    key: publicId,
    name,
    ownerId: uuid,
    members: z
      .array(z.object({ userId: uuid, admin: z.boolean() }).strict())
      .min(1)
      .max(500),
    cards: z.array(z.string().trim().min(1).max(500)).max(100),
    active: z.boolean(),
  })
  .strict();
export const provisionSchema = z.discriminatedUnion("op", [
  z
    .object({
      op: z.literal("person"),
      email: z.string().trim().email().max(255).toLowerCase(),
      name,
      password,
    })
    .strict(),
  z.object({ op: z.literal("reset"), userId: uuid, password }).strict(),
  project,
  z
    .object({
      op: z.literal("cards"),
      workspaceId: publicId,
      boardId: publicId,
    })
    .strict(),
  z
    .object({
      op: z.literal("check"),
      userId: uuid,
      memberId: publicId,
      workspaceId: publicId,
      boardId: publicId.optional(),
      cardId: publicId.optional(),
    })
    .strict(),
]);
type Request = z.infer<typeof provisionSchema>;
type Transaction = Parameters<Parameters<dbClient["transaction"]>[0]>[0];
type Project = z.infer<typeof project>;
const projectSlug = (key: string) => "tembol-hq-" + key;
const columns = [
  "Backlog",
  "Pendiente",
  "En progreso",
  "Revisión",
  "Completado",
];
export class ProvisionConflict extends Error {}

async function createProject(tx: Transaction, input: Project) {
  const [workspace] = await tx
    .insert(workspaces)
    .values({
      publicId: input.key,
      slug: projectSlug(input.key),
      name: input.name,
      createdBy: input.ownerId,
      showEmailsToMembers: false,
      cardPrefix: generateWorkspacePrefix(input.name),
      cardCounter: input.cards.length,
    })
    .returning();
  if (!workspace) throw new ProvisionConflict();
  // HQ owns access, workspace lifecycle and board visibility. The Kan admin
  // role grants team-time access without permission to publish or invite.
  for (const role of ["admin", "member"] as const) {
    const [row] = await tx
      .insert(workspaceRoles)
      .values({
        name: role,
        workspaceId: workspace.id,
        publicId: generateUID(),
        isSystem: true,
        hierarchyLevel: role === "admin" ? 100 : 50,
      })
      .returning();
    if (!row) throw new ProvisionConflict();
    await tx.insert(workspaceRolePermissions).values(
      getDefaultPermissions("member")
        .filter((p) => p !== "board:create")
        .map((permission) => ({ permission, workspaceRoleId: row.id })),
    );
  }
  const [board] = await tx
    .insert(boards)
    .values({
      publicId: input.key,
      workspaceId: workspace.id,
      slug: projectSlug(input.key),
      name: input.name,
      visibility: "private",
      isArchived: !input.active,
      createdBy: null,
    })
    .returning();
  if (!board) throw new ProvisionConflict();
  const created = await tx
    .insert(lists)
    .values(
      columns.map((name, index) => ({
        name,
        index,
        boardId: board.id,
        publicId: generateUID(),
        createdBy: input.ownerId,
      })),
    )
    .returning();
  const backlog = created.find((list) => list.index === 0);
  if (!backlog) throw new ProvisionConflict();
  if (input.cards.length) {
    const seeded = await tx
      .insert(cards)
      .values(
        input.cards.map((title, index) => ({
          publicId: generateUID(),
          title,
          index,
          listId: backlog.id,
          createdBy: input.ownerId,
          cardNumber: index + 1,
        })),
      )
      .returning();
    await tx
      .insert(cardActivities)
      .values(
        seeded.map((card) => ({
          publicId: generateUID(),
          cardId: card.id,
          createdBy: input.ownerId,
          type: "card.created" as const,
        })),
      );
  }
  return workspace;
}

async function syncProject(tx: Transaction, input: Project) {
  const ids = input.members.map((person) => person.userId);
  if (
    new Set(ids).size !== ids.length ||
    !input.members.some((m) => m.userId === input.ownerId && m.admin)
  )
    throw new ProvisionConflict();
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${projectSlug(input.key)}))`,
  );
  const people = await tx
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(inArray(users.id, ids));
  if (people.length !== ids.length) throw new ProvisionConflict();
  const [existing] = await tx
    .select()
    .from(workspaces)
    .where(eq(workspaces.publicId, input.key))
    .for("update");
  const workspace = existing ?? (await createProject(tx, input));
  if (workspace.slug !== projectSlug(input.key) || workspace.deletedAt)
    throw new ProvisionConflict();
  if (existing) {
    const matched = await tx
      .update(boards)
      .set({
        name: input.name,
        visibility: "private",
        isArchived: !input.active,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(boards.publicId, input.key),
          eq(boards.workspaceId, workspace.id),
          eq(boards.slug, projectSlug(input.key)),
          isNull(boards.deletedAt),
          eq(boards.type, "regular"),
        ),
      )
      .returning({ id: boards.id });
    if (matched.length !== 1) throw new ProvisionConflict();
    await tx
      .update(workspaces)
      .set({
        name: input.name,
        createdBy: input.ownerId,
        updatedAt: new Date(),
      })
      .where(eq(workspaces.id, workspace.id));
  }
  const roles = await tx
    .select()
    .from(workspaceRoles)
    .where(
      and(
        eq(workspaceRoles.workspaceId, workspace.id),
        eq(workspaceRoles.isSystem, true),
      ),
    );
  const previous = await tx
    .select()
    .from(workspaceMembers)
    .where(eq(workspaceMembers.workspaceId, workspace.id))
    .for("update");
  const now = new Date();
  if (previous.length) {
    await tx.delete(workspaceMemberPermissions).where(
      inArray(
        workspaceMemberPermissions.workspaceMemberId,
        previous.map((m) => m.id),
      ),
    );
    await tx
      .update(workspaceMembers)
      .set({
        status: "removed",
        deletedAt: now,
        deletedBy: input.ownerId,
        updatedAt: now,
      })
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspace.id),
          isNull(workspaceMembers.deletedAt),
        ),
      );
  }
  await tx
    .update(workspaceInviteLinks)
    .set({ status: "inactive", updatedAt: now, updatedBy: input.ownerId })
    .where(
      and(
        eq(workspaceInviteLinks.workspaceId, workspace.id),
        eq(workspaceInviteLinks.status, "active"),
      ),
    );
  const members = [];
  for (const { userId, admin } of input.members) {
    const role = admin ? ("admin" as const) : ("member" as const);
    const roleId = roles.find((r) => r.name === role)?.id;
    const email = people.find((p) => p.id === userId)?.email;
    if (!roleId || !email) throw new ProvisionConflict();
    const old = previous.find((p) => p.userId === userId);
    const memberId = old?.publicId ?? generateUID();
    const fields = {
      email,
      userId,
      role,
      roleId,
      updatedAt: now,
      deletedAt: input.active ? null : now,
      deletedBy: input.active ? null : input.ownerId,
      status: input.active ? ("active" as const) : ("removed" as const),
    };
    if (old)
      await tx
        .update(workspaceMembers)
        .set(fields)
        .where(eq(workspaceMembers.id, old.id));
    else
      await tx
        .insert(workspaceMembers)
        .values({
          ...fields,
          publicId: memberId,
          workspaceId: workspace.id,
          createdBy: input.ownerId,
        });
    members.push({ userId, memberId });
  }
  return { workspaceId: input.key, boardId: input.key, members };
}

async function readScope(
  tx: Transaction,
  input: Extract<Request, { op: "cards" | "check" }>,
) {
  const pilot = Boolean(
    process.env.HQ_KAN_WORKSPACE_ID &&
      process.env.HQ_KAN_BOARD_ID &&
      input.workspaceId === process.env.HQ_KAN_WORKSPACE_ID,
  );
  const boardId =
    input.boardId ?? (pilot ? process.env.HQ_KAN_BOARD_ID : input.workspaceId);
  const [scope] = await tx
    .select({ workspaceId: workspaces.id, boardId: boards.id })
    .from(workspaces)
    .innerJoin(boards, eq(boards.workspaceId, workspaces.id))
    .where(
      and(
        eq(workspaces.publicId, input.workspaceId),
        eq(boards.publicId, boardId ?? ""),
        isNull(workspaces.deletedAt),
        isNull(boards.deletedAt),
        eq(boards.isArchived, false),
        eq(boards.type, "regular"),
        pilot
          ? eq(boards.publicId, process.env.HQ_KAN_BOARD_ID ?? "")
          : and(
              eq(boards.publicId, input.workspaceId),
              eq(workspaces.slug, projectSlug(input.workspaceId)),
              eq(boards.slug, projectSlug(input.workspaceId)),
            ),
      ),
    );
  if (!scope) {
    if (input.op === "check") return { allowed: false };
    throw new ProvisionConflict();
  }
  const active = and(
    eq(lists.boardId, scope.boardId),
    isNull(cards.deletedAt),
    isNull(lists.deletedAt),
  );
  if (input.op === "cards")
    return {
      cards: await tx
        .select({ id: cards.publicId, title: cards.title, list: lists.name })
        .from(cards)
        .innerJoin(lists, eq(cards.listId, lists.id))
        .where(active)
        .orderBy(asc(lists.index), asc(cards.index)),
    };
  const [member] = await tx
    .select({ id: workspaceMembers.id })
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, scope.workspaceId),
        eq(workspaceMembers.userId, input.userId),
        eq(workspaceMembers.publicId, input.memberId),
        eq(workspaceMembers.status, "active"),
        isNull(workspaceMembers.deletedAt),
      ),
    );
  if (!member || !input.cardId) return { allowed: Boolean(member) };
  const [card] = await tx
    .select({ id: cards.id })
    .from(cards)
    .innerJoin(lists, eq(cards.listId, lists.id))
    .where(and(active, eq(cards.publicId, input.cardId)));
  return { allowed: Boolean(card) };
}

export async function provision(
  db: dbClient,
  input: Request,
  hashPassword: (password: string) => Promise<string>,
) {
  return db.transaction(async (tx) => {
    if (input.op === "project") return syncProject(tx, input);
    if (input.op === "cards" || input.op === "check")
      return readScope(tx, input);
    const now = new Date();
    if (input.op === "person") {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${input.email}))`,
      );
      const existing = await tx
        .select({ userId: users.id })
        .from(users)
        .where(sql`lower(${users.email})=${input.email}`);
      if (existing.length > 1) throw new ProvisionConflict();
      if (existing[0]) return { ...existing[0], created: false };
      const [person] = await tx
        .insert(users)
        .values({ email: input.email, name: input.name, emailVerified: false })
        .returning({ userId: users.id });
      if (!person) throw new ProvisionConflict();
      await tx
        .insert(account)
        .values({
          providerId: "credential",
          accountId: person.userId,
          userId: person.userId,
          password: await hashPassword(input.password),
          createdAt: now,
          updatedAt: now,
        });
      return { ...person, created: true };
    }
    const changed = await tx
      .update(account)
      .set({ password: await hashPassword(input.password), updatedAt: now })
      .where(
        and(
          eq(account.userId, input.userId),
          eq(account.providerId, "credential"),
        ),
      )
      .returning({ userId: account.userId });
    if (changed.length !== 1) throw new ProvisionConflict();
    await tx.delete(session).where(eq(session.userId, input.userId));
    await tx
      .delete(verification)
      .where(
        and(
          eq(verification.value, input.userId),
          sql`${verification.identifier} like 'reset-password:%'`,
        ),
      );
    return { userId: input.userId };
  });
}
