# Scoutgaming

Live-dealer blackjack (and roulette) for gaming companies. Staff build dealers,
clips and scene templates in Admin and publish them to a company's game tables; players
start from the lobby; the game engine owns cards, shoe, wallet and payouts. This
is a development demo, not a certified RNG/RGS or a real-money system.

Public site: [www.scoutgaming.tech](https://www.scoutgaming.tech/). Swedish
documentation starts in [START-HERE.md](START-HERE.md); current state is in
[docs/NEXT-AGENT.md](docs/NEXT-AGENT.md).

## Surfaces

| Address | For | Served by |
| --- | --- | --- |
| `/admin` | Staff: dealers, clips, templates, companies, game tables, operations | `apps/admin` on Vercel (`/admin-app` is its technical basePath) |
| `/studio` | Staff: Studio, the creation surface: Ny dealer (a dealer from a photo or a description); the manual video studio is removed; `/skapa` and `/snabb` redirect here | `apps/studio` on Vercel (service `studio`) |
| `/partner` | A company's own staff and game tables | `apps/admin` |
| `/lobby`, `/game?game=…`, `/play/{game}` | Players | `apps/admin` (lobby) and `apps/web` (game shell) |
| Game engine, `/api/table` | Rules, cards, wallet | `services/game` on Render `croupier-v3` |

Neon Postgres is the product registry and accounts store; private Vercel Blob
holds media. `/control` and `/lab` only redirect to `/admin`; `/bo` is gone.

## Repository map

Every tracked top-level entry. `apps/` is what Vercel deploys, `services/` is
what Render (and the GPU hosts) run, `packages/` is code both sides import.

| Entry | What it is | Read by |
| --- | --- | --- |
| [`apps/admin/`](apps/admin/README.md) | Admin, partner portal, lobby and their APIs (Next.js, basePath `/admin-app`) | Vercel service `admin` in `vercel.json` |
| [`apps/web/`](apps/web/README.md) | Landing page, game shell `/game` and the ingress middleware to the engine | Vercel service `web` |
| [`apps/studio/`](apps/studio/README.md) | Studio on `/studio`: the Ny dealer page and the library (Runway recipes, V3 manifests, geometry, storage) the snabblage steps in `services/studio-worker` load; the manual video studio is removed | Vercel service `studio` in `vercel.json` |
| `apps/speech/` | Speech/WebSocket ingress (one Node entrypoint) | Vercel service `speech` |
| [`services/game/`](services/game/README.md) | Authoritative game engine; `public/` is the game client source the web build copies | Render `croupier-v3`, built by `ops/cloud/Dockerfile.game` |
| [`services/openclaw/`](services/openclaw/README.md) | Director service and OpenClaw Gateway image (speech chain, paused) | Render `croupier-lab-director`, `croupier-lab-openclaw` |
| [`services/studio-worker/`](services/studio-worker/README.md) | Studio jobs on demand: queue in Neon `studio_jobs`, journal in Blob `croupier/jobs/` | Render `scoutgaming-studio-worker` (`tools/render-services.json`) |
| `services/moving-gpu-worker/`, `services/moving-gpu-prep/` | GPU worker and bank preparation for moving generated speech (paused); the engine imports nothing from them (its speech transport is `services/game/speech/`) | `.github/workflows/*gpu*.yml`, RunPod |
| [`packages/`](packages/presentation/README.md) | Shared code: `presentation`, `storage`, `studio-registry`, `studio-access`, `operators`, `navigation`, `director`, `game-rng`, `player-catalog`, `shared`, `ui`, `server-transport` | Relative imports from `apps/*` and `services/*`; `server-transport` is also a `file:` dependency |
| `ops/neon-game/`, `ops/neon-studio/` | Numbered SQL migrations and their Node runners for the Neon schemas | `tools/check-migration-readiness.mjs`, Jakob's `--apply` |
| [`ops/cloud/`](ops/cloud/README.md) | Render container: Dockerfile, entrypoint, ingress and their tests | Render build, `product-container-check.yml` |
| `tools/` | Repository tooling: hooks' checks, CI classification, merge/push guards, migrations prep, QA runners, Atlas (`system-map/`), media build scripts; policies as JSON | `.githooks/*`, `.github/workflows/croupier.yml`, agents |
| [`test/`](test/README.md) | Cross-package regression suites and shared fixtures; app-local tests live in `apps/*/test` and `ops/cloud/test` | `pre-commit-full`, CI |
| [`docs/`](docs/README.md) | Subject guides, operations, plans and the current handoff `NEXT-AGENT.md` | People and agents; `tools/check-documentation.mjs` |
| `media/` | `layout.json` and `blob-index.json` (media registers), `catalog/` (runtime catalog inputs), the game client's two runtime media files (card back, ambience); deployed bytes come from Blob | `tools/media-layout.mjs`, `tools/build-runtime-media-catalog.mjs`, media tests |
| [`inbox/`](inbox/README.md) | Team registry: `people.json` and `devices.json` for ownership checks; the inbox itself is GitHub Issues | `tools/merge-pr.mjs`, `tools/foreign-branch-guard.mjs`, `tools/inbox.mjs` |
| `.github/`, `.githooks/` | CI workflows, actions, CODEOWNERS, PR template; local pre-commit/pre-push hooks | GitHub Actions, Git |
| `vercel.json` | The one Vercel config: services, routes and branch filter for both projects | Vercel |
| `START-HERE.md`, `AGENTS.md`, `README.md` | Entry for people and agents, the rules, and this overview | Everyone |
| `CLAUDE.md`, `GEMINI.md`, `.cursor/`, `.windsurf/`, `.github/copilot-instructions.md` | Identical IDE entry files that point to START-HERE and AGENTS | Each IDE |
| `.gitignore`, `.ignore`, `.cursorignore`, `.dockerignore`, `.gitattributes`, `.gitguardian.yaml` | Ignore and attribute files; roles in [START-HERE](START-HERE.md#ignoreringsfiler) | Git, ripgrep, Cursor, Docker, ggshield |

Local-only (ignored) entries: `.worktrees/` (agent worktrees), `.cache/`
(regenerable tool output), `.env*` and `.vercel/` (secrets and CLI state),
`apps/admin/data/` (private Studio data), `arkiv/` (retention tool output) and
`open-claw/lab/` (Director's local data root when `LAB_DATA_DIR` is unset).

## Getting started

```sh
node apps/admin/start.mjs --no-open   # prints the published lobby URL; starts no local servers
```

Node 24 via Volta, npm everywhere: run `npm ci` in the package you work on. The
shared version matrix is in [START-HERE.md](START-HERE.md#köra-och-testa). Tests, delivery and merge rules are in
[START-HERE.md](START-HERE.md) and [AGENTS.md](AGENTS.md). Deliver from a
`jakob/*` branch with a pull request to `main`; never force-push.
