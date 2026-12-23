import { timingSafeEqual } from "node:crypto";
import type { NextApiRequest, NextApiResponse } from "next";
import { hashPassword } from "better-auth/crypto";
import { z } from "zod";

import { createDrizzleClient } from "@kan/db/client";
import {
  provision,
  ProvisionConflict,
  provisionSchema,
} from "@kan/db/repository/tembol-provision.repo";

import { env } from "~/env";

export const config = { api: { bodyParser: { sizeLimit: "256kb" } } };
let db: ReturnType<typeof createDrizzleClient> | undefined;

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") return res.status(405).end();
  const secret = env.TEMBOL_PROVISION_SECRET;
  const actual = Buffer.from(req.headers.authorization ?? "");
  const expected = Buffer.from("Bearer " + secret);
  if (
    !secret ||
    secret.trim().length < 32 ||
    req.headers.origin ||
    actual.length !== expected.length ||
    !timingSafeEqual(actual, expected)
  )
    return res.status(403).end();
  const check = z
    .object({
      op: z.enum(["checkLogin", "endLogin"]),
      user: z.string().uuid(),
      sid: z.string().regex(/^[1-9][0-9]{0,17}$/),
    })
    .strict()
    .safeParse(req.body);
  if (check.success) {
    try {
      db ??= createDrizzleClient();
      const { op, user, sid } = check.data;
      const result = await db.$client.query(
        op === "checkLogin"
          ? 'select 1 from "session" where id=$1 and "userId"=$2 and "expiresAt">now()'
          : 'delete from "session" where id=$1 and "userId"=$2 returning 1',
        [sid, user],
      );
      return res.status(200).json({ active: result.rowCount === 1 });
    } catch {
      return res.status(503).end();
    }
  }
  const input = provisionSchema.safeParse(req.body);
  if (!input.success)
    return res.status(400).json({ error: "Invalid provision request" });
  try {
    db ??= createDrizzleClient();
    return res.status(200).json(await provision(db, input.data, hashPassword));
  } catch (error) {
    // No DB errors or request bodies: they can contain user data.
    return res
      .status(error instanceof ProvisionConflict ? 409 : 503)
      .json({ error: "Kan provisioning failed" });
  }
}
