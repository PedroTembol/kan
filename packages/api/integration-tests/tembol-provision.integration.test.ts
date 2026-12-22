import { hashPassword, verifyPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";

import { getPersonalCards } from "@kan/db/repository/card.repo";
import {
  provision,
  provisionSchema,
} from "@kan/db/repository/tembol-provision.repo";
import {
  account,
  boards,
  cardActivities,
  cardToWorkspaceMembers,
  lists,
  session,
  workspaceMembers,
} from "@kan/db/schema";

import {
  assertCanDelete,
  assertCanEdit,
  hasPermission,
} from "../src/utils/permissions";
import { createTestDb } from "./test-db";

it("provisions isolated projects, credentials, private templates, revocation and reactivation", async () => {
  const db = await createTestDb();
  const send = (input: unknown) =>
    provision(db, provisionSchema.parse(input), hashPassword);
  const createPerson = async (
    email: string,
    password = "testing-pass-1",
    created = true,
  ) => {
    const value = await send({ op: "person", name: "Test", email, password });
    if (!("userId" in value)) throw Error("missing user");
    expect(value).toMatchObject({ created });
    return value.userId;
  };
  const ownerId = await createPerson("owner@example.org");
  const userId = await createPerson("member@example.org");
  expect(
    await createPerson("Member@example.org", "ignored-password", false),
  ).toBe(userId);
  const checkPassword = async (password: string) => {
    const row = await db.query.account.findFirst({
      where: eq(account.userId, userId),
    });
    if (!row?.password) throw Error("missing credential");
    return verifyPassword({ hash: row.password, password });
  };
  expect(await checkPassword("testing-pass-1")).toBe(true);
  const now = new Date();
  await db.insert(session).values({
    createdAt: now,
    updatedAt: now,
    userId,
    token: "session-token",
    expiresAt: new Date(now.getTime() + 60000),
  });
  await send({ op: "reset", userId, password: "new-testing-pass-2" });
  expect(await checkPassword("new-testing-pass-2")).toBe(true);
  expect(await db.select().from(session)).toHaveLength(0);
  const owner = { userId: ownerId, admin: true };
  const studio = {
    op: "project",
    key: "studiotest01",
    ownerId,
    name: "Studio",
    members: [owner, { userId, admin: false }],
    cards: ["Design", "Build"],
    active: true,
  };
  const div = {
    ...studio,
    key: "divproject01",
    name: "Div",
    members: [owner],
    cards: ["Private"],
  };
  const setup = await send(studio);
  if (!("members" in setup)) throw Error("missing scope");
  const memberId = setup.members.find((m) => m.userId === userId)?.memberId;
  const listCards = {
    op: "cards",
    workspaceId: studio.key,
    boardId: studio.key,
  };
  const snapshot = await send(listCards);
  if (!("cards" in snapshot)) throw Error("missing board");
  expect(snapshot.cards.map((c) => c.title)).toEqual(studio.cards);
  expect(snapshot.cards.every((c) => c.list === "Backlog")).toBe(true);
  expect(await db.select().from(lists)).toHaveLength(5);
  expect(await db.select().from(cardActivities)).toHaveLength(2);
  await send({ ...studio, cards: ["Should not duplicate"] });
  expect(await send(listCards)).toEqual(snapshot);
  await send(div);
  const board = await db.query.boards.findFirst({
    where: eq(boards.publicId, studio.key),
  });
  const member = await db.query.workspaceMembers.findFirst({
    where: eq(workspaceMembers.userId, userId),
  });
  const card = await db.query.cards.findFirst();
  if (!board || !member || !card) throw Error("missing data");
  expect(board.visibility).toBe("private");
  const ws = board.workspaceId;
  await db
    .insert(cardToWorkspaceMembers)
    .values({ cardId: card.id, workspaceMemberId: member.id });
  expect(await getPersonalCards(db, ws, member.id)).toHaveLength(1);
  const access = {
    op: "check",
    workspaceId: studio.key,
    userId,
    memberId,
    cardId: card.publicId,
  };
  expect(await send(access)).toEqual({ allowed: true });
  expect(await send({ ...access, workspaceId: div.key })).toEqual({
    allowed: false,
  });
  expect(await send({ ...access, boardId: div.key })).toEqual({
    allowed: false,
  });
  expect(await send({ ...access, userId: ownerId })).toEqual({
    allowed: false,
  });
  await expect(send({ ...listCards, boardId: div.key })).rejects.toThrow();
  expect(await hasPermission(db, userId, ws, "card:edit")).toBe(true);
  expect(await hasPermission(db, ownerId, ws, "member:invite")).toBe(false);
  expect(await hasPermission(db, ownerId, ws, "board:edit")).toBe(false);
  await send({ ...studio, members: [owner] });
  expect(await send(access)).toEqual({ allowed: false });
  for (const p of ["board:view", "card:view", "workspace:view"] as const)
    expect(await hasPermission(db, userId, ws, p)).toBe(false);
  await expect(
    assertCanEdit(db, userId, ws, "card:edit", userId),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(
    assertCanDelete(db, userId, ws, "card:delete", userId),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  await send(studio);
  expect(await send(access)).toEqual({ allowed: true });
  await send({ ...studio, active: false });
  expect(await send(access)).toEqual({ allowed: false });
  await expect(send(listCards)).rejects.toThrow();
  expect(await send(studio)).toEqual(setup);
  expect(await send(listCards)).toEqual(snapshot);
}, 30000);
