import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";

import { withRateLimit } from "@kan/api/utils/rateLimit";
import { initAuth } from "@kan/auth/server";
import { createDrizzleClient } from "@kan/db/client";

import { env } from "~/env";

export const config = { api: { bodyParser: { sizeLimit: "4kb" } } };
const auth = initAuth(createDrizzleClient());
const request = z.discriminatedUnion("op", [
  z.object({ op: z.literal("resume") }).strict(),
  z
    .object({
      op: z.literal("login"),
      email: z.string().email().max(254),
      password: z.string().min(1).max(256),
    })
    .strict(),
]);

export default withRateLimit(
  { points: 90, duration: 60 },
  async (req: NextApiRequest, res: NextApiResponse) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Vary", "Origin");
    const origin = env.TEMBOL_HQ_PUBLIC_URL;
    if (
      !origin ||
      !env.TEMBOL_KAN_PUBLIC_URL ||
      !env.TEMBOL_PROVISION_SECRET ||
      !env.TEMBOL_HQ_INTERNAL_URL ||
      req.headers.origin !== origin
    )
      return res.status(403).end();
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "POST");
    if (req.method === "OPTIONS") return res.status(204).end();
    if (
      req.method !== "POST" ||
      req.headers["content-type"]?.split(";")[0] !== "application/json"
    )
      return res.status(403).end();
    const parsed = request.safeParse(req.body);
    if (!parsed.success) return res.status(400).end();
    try {
      let cookie = req.headers.cookie ?? "";
      let issue: string[] = [];
      if (parsed.data.op === "login") {
        // Use the normal Kan endpoint, including its sign-in throttling and account checks.
        const r = await fetch("http://127.0.0.1:3000/api/auth/sign-in/email", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: env.TEMBOL_KAN_PUBLIC_URL,
          },
          body: JSON.stringify({
            email: parsed.data.email,
            password: parsed.data.password,
          }),
          signal: AbortSignal.timeout(10000),
          redirect: "error",
        });
        if (!r.ok)
          return res
            .status(r.status === 429 ? 429 : r.status >= 500 ? 503 : 401)
            .end();
        issue = r.headers.getSetCookie();
        cookie = issue.map((c) => c.split(";")[0]).join("; ");
        if (!cookie) return res.status(503).end();
      }
      const current = await auth.api.getSession({
        headers: new Headers({ cookie }),
      });
      if (!current) return res.status(401).end();
      const grant = await fetch(
        env.TEMBOL_HQ_INTERNAL_URL + "/api/internal/access",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + env.TEMBOL_PROVISION_SECRET,
          },
          body: JSON.stringify({
            user: current.user.id,
            sid: String(current.session.id),
          }),
          redirect: "error",
          signal: AbortSignal.timeout(7000),
        },
      );
      if (!grant.ok) {
        if (issue.length)
          await auth.api.signOut({ headers: new Headers({ cookie }) });
        return res.status(grant.status === 403 ? 403 : 503).end();
      }
      const { code } = z
        .object({ code: z.string().regex(/^[a-f0-9]{64}$/) })
        .parse(await grant.json());
      if (issue.length) res.setHeader("Set-Cookie", issue);
      return res.status(200).json({ code });
    } catch {
      return res.status(503).end();
    }
  },
);
