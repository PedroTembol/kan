# Tembol Kan fork

This repository is a deliberately small fork of Kan for Tembol's native time
tracking entry point. Kan remains the project and task interface. Tembol HQ
orchestrates the request, and Kimai remains the source of truth for time and
costs.

## Upstream base

- Repository: `https://github.com/kanbn/kan.git`
- Base commit: `0ac5fe1d72a89bf6fd38ea9ab6b2098baf79d954`
- Tembol branch: `tembol/native-timer`

The fork adds no time, budget, invoice, or financial tables to Kan.

## Delta

- `apps/web/src/views/card/components/tembol-timer-button.tsx` renders the
  compact card timer, project/work-type selectors, and Add time form.
- `apps/web/src/views/card/components/TembolTimeEntry.tsx` and `ActivityList.tsx`
  merge HQ time events inline with card activity. The list is server-filtered.
- `apps/web/src/views/settings/TimeSettings.tsx` lets workspace admins map
  Kimai identities, defaults, and project availability.
- `apps/web/src/views/card/index.tsx` mounts the timer on regular cards only.
- `packages/api/src/routers/tembol-timer.ts` authenticates the Kan session,
  verifies workspace/card access, derives `workspaceMembers.publicId`, and
  calls HQ. It never accepts a caller-supplied acting user.
- `packages/api/src/utils/tembol-hq.ts` implements the deterministic JSON body,
  HMAC-SHA256 signature, timeout, and response validation.
- `packages/api/src/root.ts` registers the internal tRPC router.
- Environment documentation and both Compose definitions pass the three
  server-only HQ settings through to Kan.
- Focused API tests cover session identity, card/workspace authorization,
  project assignment, configuration admin, the signature vector, and list
  privacy.

## Kan to HQ contract

Kan sends `POST` requests to:

- `/api/v1/integrations/kan/timer/current`
- `/api/v1/integrations/kan/timer/start`
- `/api/v1/integrations/kan/timer/stop`
- `/api/v1/integrations/kan/timer/context`
- `/api/v1/integrations/kan/timer/list`
- `/api/v1/integrations/kan/timer/create`
- `/api/v1/integrations/kan/timer/update`
- `/api/v1/integrations/kan/timer/delete`
- `/api/v1/integrations/kan/timer/configure`

The JSON body is serialized in a deterministic field order starting with
`action`, `kanUserPublicId` (workspace member public ID, never the Better
Auth UUID), and `workspacePublicId`. Optional card, capture, revision, and
configuration fields follow only when present.

The signature is the lowercase hexadecimal HMAC-SHA256 of:

```text
timestamp.nonce.POST.pathname.sha256Hex(rawBody)
```

Kan sends `x-tembol-key-id`, `x-tembol-timestamp`, `x-tembol-nonce`,
`x-tembol-signature`, and `x-idempotency-key`. The shared secret never reaches
the browser. HQ must validate clock skew, consume each nonce once, and enforce
idempotency for every mutation.

## Configuration and build

Set all three values together:

```dotenv
TEMBOL_HQ_INTERNAL_URL=http://hq:3000
TEMBOL_HQ_KEY_ID=kan
TEMBOL_HQ_SHARED_SECRET=replace-with-at-least-32-random-characters
```

Then validate and build from the repository root:

```bash
pnpm install --frozen-lockfile
pnpm --filter @kan/api test
pnpm --filter @kan/api typecheck
pnpm --filter @kan/web typecheck
pnpm lint
pnpm build
```

## Upstream update strategy

Keep this branch as a single-purpose delta and do not vendor HQ or Kimai code.
For each planned Kan upgrade:

1. Record the currently deployed image digest and take a Kan database backup.
2. Fetch the desired upstream tag or commit and review its release notes.
3. Rebase `tembol/native-timer` onto that exact revision in a temporary branch.
4. Resolve conflicts only in the files listed under **Delta**; unexpected
   conflicts trigger an architecture review instead of expanding the fork.
5. Run the focused tests, full typecheck/lint/build, and the Kan-HQ-Kimai timer
   smoke test in staging.
6. Pin the resulting image by tag and digest. Promote it only after start,
   current, stop, list, create, unauthorized, and HQ-unavailable scenarios
   pass.
7. Keep the prior image digest and database backup until the new version has
   completed its observation window so rollback remains mechanical.
