# Cloud runtime: one game process

Vercel's `scoutgaming` project runs the public web, Admin (Studio) and speech services. Render `croupier-v3` runs the game engine (spelmotorn), `services/game/server.mjs`, behind the gateway in this directory.

```text
Browser → Vercel web / Admin / speech
                    │ signed backend requests
                    ▼
          Render gateway → one game process
                    │
          scoped Neon data + private Blob bytes
```

The service, deploy and checks are in [RENDER-V3.md](RENDER-V3.md), the build boundary in [CONTAINER-CONTEXT.md](CONTAINER-CONTEXT.md), the deployment map in [CLOUD-DELIVERY](../../docs/operations/CLOUD-DELIVERY.md#ytor-och-datalagring), variables in [ENVIRONMENT-VARIABLES](../../docs/operations/ENVIRONMENT-VARIABLES.md) and backup and rollback in [ENVIRONMENT-RESTORATION](../../docs/operations/ENVIRONMENT-RESTORATION.md).

## Files

| File | Role |
| --- | --- |
| `Dockerfile.game` | The only image: game engine and gateway, explicit COPY list, no Studio or Next build |
| `start.mjs` | `--check` validates configuration; `--start` (requires `CROUPIER_CLOUD_LAUNCH=pilot`) starts one loopback game process, runs local access checks and binds `PORT` |
| `config.mjs` | Validates the one production shape (signed Vercel ingress, Neon, private Blob, no disk) and refuses retired storage keys |
| `gateway.mjs`, `vercel-ingress.mjs` | Public listener, signed Vercel ingress, `/__cloud/health` and `/__cloud/version` |
| `container-entry.mjs` | Entrypoint: checks Neon over TLS, private Blob and no disk configuration, then drops root |
| `retired-storage.mjs` | The one list of retired disk and maintenance keys that stop the container and the launcher |
| `process-group.mjs`, `child-diagnostics.mjs` | Child process supervision and the allowlist of finite diagnostics that reach the log |
| `access-check.mjs` | Read-only local access probes before the public port opens |
| `lab-session-check.mjs` | Loopback session check the gateway asks the game process for staff requests |
| `test/` | Image, startup, ingress/session, stream/range and shutdown tests |

## Runtime rules

- Startup requires PostgreSQL, the scoped Neon Studio policy and private Blob. Catalogue metadata comes from Neon, never from a disk index or files in the image.
- The service has no disk and no maintenance mode. `CROUPIER_CLOUD_DATA_ROOT`, `LAB_VIDEO_ARCHIVE`, `CROUPIER_STORAGE_MAINTENANCE` and the retired data directories stop startup when set.
- Signed Vercel ingress is required: `PUBLIC_URL` and `CROUPIER_PUBLIC_ORIGIN` are the same public origin, and `CROUPIER_VERCEL_TRANSPORT_ORIGIN` with `CROUPIER_VERCEL_INGRESS_SECRET` admit Vercel's calls. There is no unsigned direct mode and no separate BO or Lab host; the gateway refuses to start without ingress.
- There is no Admin child and the gateway never proxies `/admin-app` (or Admin's former mount `/studio`, which on www is Studio since 2026-11-07) to a local Next server; old document links redirect to Vercel.
- An empty authentication database needs strong `CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER/PASSWORD` once; remove them after the first administrator exists. Startup never creates a default administrator or prints a password.
- The speech relay pair `OPENCLAW_PRODUCT_SPEECH_URL/TOKEN` may be absent only while generated speech and moving speech are off; half a pair is rejected. Without it, chat answers as unconfigured.

## Routing

The Vercel transport verifies exact transport and public origins and the signed ingress headers. Every other host is refused with 421. Web owns player and staff sessions; no browser header or query parameter replaces those checks. The launcher gives the game `LAB_PUBLIC_URL` equal to the public origin; it is not a Studio address. `BO_URL` is neither read nor forwarded. Game launch stays server-authenticated and keeps its company (bolag), game table (spelbord) and frozen publication (publicering).

Retired BO and Lab document bookmarks on the Render address go directly to their Admin destinations; the Astrid and Lissabon Studio names are no longer bookmarks. Login redirects keep only allowed document returns; password setup keeps only a validated token. There is no public `/api/bo/config` exception on a separate game host. The game process rejects every `/api/bo/*` POST with 410 and other methods with 404 before player authentication. Encoded and normalized generation-file paths retain their staff-authentication and retirement guards; the active staff cookie and database are unchanged.

`GET /__cloud/health` returns plain `ok` and `GET /__cloud/version` the deployment's validated commit SHA and the game core's `coreSha` (hashed at start by `tools/core-boundary.mjs`; `null` if it could not be computed), only on those exact paths. Health alone proves neither database readiness nor a working game. SSE, media ranges, authenticated WebSockets, moving-speech callbacks and the shared-table (delat bord) socket keep the gateway's validation; feature flags decide availability.

On shutdown the launcher signals the game child and drains the gateway within the shutdown budget. Only allowlisted finite diagnostics pass through `child-diagnostics.mjs`, including `shared_room_runtime_unavailable` when the shared table cannot start.
