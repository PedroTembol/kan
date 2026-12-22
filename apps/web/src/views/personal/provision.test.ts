import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, expect, it, vi } from "vitest";

import handler from "../../pages/api/tembol/provision";

const mocks = vi.hoisted(() => ({
  env: { TEMBOL_PROVISION_SECRET: "t".repeat(32) },
  db: vi.fn(),
}));
vi.mock("~/env", () => ({ env: mocks.env }));
vi.mock("@kan/db/client", () => ({ createDrizzleClient: mocks.db }));
vi.mock("@kan/db/repository/tembol-provision.repo", () => ({
  provisionSchema: { safeParse: () => ({ success: false }) },
}));
afterEach(() => {
  mocks.env.TEMBOL_PROVISION_SECRET = "t".repeat(32);
});
it("requires a dedicated strong secret and denies browser-originated requests before opening a DB", async () => {
  const status = vi.fn().mockReturnThis();
  const response = {
    status,
    end: vi.fn(),
    setHeader: vi.fn(),
    json: vi.fn(),
  } as unknown as NextApiResponse;
  async function request(authorization: string, origin?: string) {
    await handler(
      { method: "POST", headers: { authorization, origin } } as NextApiRequest,
      response,
    );
  }
  await request("Bearer " + "t".repeat(32), "https://kan.example.com");
  expect(status).toHaveBeenLastCalledWith(403);
  await request("Bearer " + "f".repeat(32));
  expect(status).toHaveBeenLastCalledWith(403);
  await request("Bearer " + "t".repeat(32));
  expect(status).toHaveBeenLastCalledWith(400);
  mocks.env.TEMBOL_PROVISION_SECRET = "short";
  await request("Bearer short");
  expect(status).toHaveBeenLastCalledWith(403);
  expect(mocks.db).not.toHaveBeenCalled();
});
