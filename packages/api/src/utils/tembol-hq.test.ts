import { describe, expect, it, vi } from "vitest";

import {
  createTembolHqSignature,
  requestTembolTimer,
  serializeTembolTimerPayload,
} from "./tembol-hq";

const payload = {
  action: "start" as const,
  kanUserPublicId: "member123456",
  workspacePublicId: "workspace001",
  cardPublicId: "card12345678",
  boardPublicId: "board1234567",
  cardTitle: "Diseñar página",
  actorWorkspaceRole: "member" as const,
};

describe("Tembol HQ timer client", () => {
  it("serializes the timer contract in a stable field order", () => {
    expect(serializeTembolTimerPayload(payload)).toBe(
      '{"action":"start","kanUserPublicId":"member123456","workspacePublicId":"workspace001","cardPublicId":"card12345678","boardPublicId":"board1234567","cardTitle":"Diseñar página","actorWorkspaceRole":"member"}',
    );
    expect(
      serializeTembolTimerPayload({
        ...payload,
        action: "list",
        listScope: "team",
      }),
    ).toContain('"listScope":"team"');
  });

  it("creates the expected HMAC-SHA256 signature", () => {
    const signature = createTembolHqSignature({
      sharedSecret: "test-secret",
      timestamp: "1720000000",
      nonce: "11111111-1111-4111-8111-111111111111",
      method: "POST",
      pathname: "/api/v1/integrations/kan/timer/start",
      rawBody: serializeTembolTimerPayload(payload),
    });

    expect(signature).toBe(
      createTembolHqSignature({
        sharedSecret: "test-secret",
        timestamp: "1720000000",
        nonce: "11111111-1111-4111-8111-111111111111",
        method: "POST",
        pathname: "/api/v1/integrations/kan/timer/start",
        rawBody: serializeTembolTimerPayload(payload),
      }),
    );
    expect(signature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("sends only the signed server-to-server contract", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "running",
          timer: {
            publicId: "timer1234567",
            cardPublicId: payload.cardPublicId,
            startedAt: "2026-09-04T12:00:00.000Z",
            workTypeName: "Diseño",
            elapsedSeconds: 120,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    await expect(
      requestTembolTimer({
        baseUrl: "http://hq:3000/",
        sharedSecret: "test-secret",
        keyId: "kan-primary",
        idempotencyKey: "22222222-2222-4222-8222-222222222222",
        payload,
        fetchFn,
        now: () => 1_720_000_000_000,
        createNonce: () => "11111111-1111-4111-8111-111111111111",
      }),
    ).resolves.toMatchObject({ status: "running" });

    expect(fetchFn).toHaveBeenCalledOnce();
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://hq:3000/api/v1/integrations/kan/timer/start");
    expect(init.method).toBe("POST");
    expect(init.body).toBe(serializeTembolTimerPayload(payload));
    expect(init.headers).toEqual({
      "content-type": "application/json",
      "x-tembol-key-id": "kan-primary",
      "x-tembol-timestamp": "1720000000",
      "x-tembol-nonce": "11111111-1111-4111-8111-111111111111",
      "x-tembol-signature": createTembolHqSignature({
        sharedSecret: "test-secret",
        timestamp: "1720000000",
        nonce: "11111111-1111-4111-8111-111111111111",
        method: "POST",
        pathname: "/api/v1/integrations/kan/timer/start",
        rawBody: serializeTembolTimerPayload(payload),
      }),
      "x-idempotency-key": "22222222-2222-4222-8222-222222222222",
    });
  });

  it("rejects a response that does not match the timer contract", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ status: "running" })));

    await expect(
      requestTembolTimer({
        baseUrl: "http://hq:3000",
        sharedSecret: "test-secret",
        keyId: "kan",
        idempotencyKey: "22222222-2222-4222-8222-222222222222",
        payload,
        fetchFn,
      }),
    ).rejects.toMatchObject({ code: "BAD_GATEWAY" });
  });

  it("surfaces a safe mapping error returned by HQ", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        Response.json(
          { detail: "This Kan member is not mapped to a Kimai user" },
          { status: 403 },
        ),
      );

    await expect(
      requestTembolTimer({
        baseUrl: "http://hq:3000",
        sharedSecret: "test-secret",
        keyId: "kan",
        idempotencyKey: "22222222-2222-4222-8222-222222222222",
        payload,
        fetchFn,
      }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "This Kan member is not mapped to a Kimai user",
    });
  });
});
