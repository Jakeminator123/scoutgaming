# Var ligger .env och vem läser vad

Kartan över var nycklar och inställningar ligger, i samma steg som Atlas visar molnvägen: lokalt → GitHub Actions → Render → Vercel. Här står platser, läsare och namn, aldrig värden. Vad varje variabel betyder står i [miljövariablerna](ENVIRONMENT-VARIABLES.md), och den maskinkontrollerade listan är [registret](../environment-variables.json).

Prova att nycklarna fungerar och pekar dit dokumenten säger med `node tools/env-ping.mjs` ([nedan](#prova-nycklarna-med-env-ping)).

## Steg 1: lokalt på Jakobs dator

Alla `.env*`-filer är gitignorerade (`.gitignore`: `.env*` utom `.env.example`), och pre-commit nekar en sådan fil (`tools/precommit-checks.mjs`). Platserna räknas från huvudcheckouten. Verktyg som körs i en worktree läser huvudcheckoutens `.env.local` när worktreen saknar en egen (förälder till `git rev-parse --git-common-dir`).

| Fil | Läsare | Gitignorerad | Syfte |
| --- | --- | --- | --- |
| `.env.local` | Lokala verktyg: [render-deploy](../../tools/render-deploy.mjs), [tal-logg](../../tools/tal-logg.mjs), [tal-status](../../tools/tal-status.mjs), [saldo](../../tools/saldo.mjs), [merge-train](../../tools/merge-train.mjs), [moving-budget-settle](../../tools/moving-budget-settle.mjs), [talköraren](../../services/studio-worker/tools/tal-korare.mjs), [talupladdningen](../../services/studio-worker/tools/tal-upload.mjs), [robotimporten](../../services/studio-worker/pipelines/snabblage/skript/robot-import.mjs), [miljo-v6](../../tools/miljo-v6/lib/verktyg.mjs); med `--env-file` även [check-environments](../../tools/check-environments.mjs), [blob-mirror](../../tools/blob-mirror.mjs), [seed-studio-registry](../../tools/seed-studio-registry.mjs), [lobby-media-auto](../../tools/lobby-media-auto.mjs) och Dealer Factorys `--blob-env-file`; Studios Runway-nyckel ([env.mjs](../../apps/studio/lib/env.mjs)) och [env-ping](../../tools/env-ping.mjs) | ja | Plattformsnycklar (Render, Vercel, Neon, RunPod, Runway), databasadresser per roll, Blob-tokens och agenternas inloggningar. Den enda filen som behövs på en ny dator ([START-HERE](../../START-HERE.md#ny-dator)) |
| `.env` | Director-inställningarna lokalt ([settings-reader](../../packages/director/node/settings-reader.mjs) via [lab/src/settings.mjs](../../services/openclaw/lab/src/settings.mjs) och [Admins director-settings](../../apps/admin/lib/director-settings.mjs)) | ja | OpenClaw/Director lokalt; saknas normalt |
| `.env.development.local` | Ingen spårad kod; Vercel CLI skriver den med `vercel env pull` | ja | Utdrag ur Vercels Development-scope. Skriv aldrig `vercel env pull` över `.env.local`: plattformsnycklarna finns inte i Vercel |
| `apps/admin/.env.local` | Next.js i `apps/admin` vid lokal start; Admins Director-inställningar ([studio-server](../../apps/admin/lib/studio-server.mjs), [openclaw-admin](../../apps/admin/lib/openclaw-admin.mjs), [idle-advice-server](../../apps/admin/lib/idle-advice-server.mjs)) | ja | Admin lokalt; saknas normalt |
| `apps/studio/.env.local` | Next.js i `apps/studio`; [env.mjs](../../apps/studio/lib/env.mjs) läser bara `RUNWAY_API_KEY` | ja | Studio lokalt; utan filen läses huvudcheckoutens `.env.local` |
| `apps/web/.env.local` | Next.js i `apps/web` | ja | Startsidan lokalt; saknas normalt |
| `services/studio-worker/dealer-factory/.env` och föräldramappens `services/studio-worker/.env` | Dealer Factory ([utils.py](../../services/studio-worker/dealer-factory/dealer_factory/utils.py) `load_env_files`) | ja | Talkommandonas `ELEVENLABS_API_KEY` och röst-id |
| `open-claw/lab/.env` | Directorns datamapp lokalt ([settings-reader](../../packages/director/node/settings-reader.mjs)) | ja | Lokal Director; saknas normalt |
| `services/openclaw/lab/.env.example` | Människor; registerposten `local-lab-openclaw` kontrollerar namnen | nej, spårad mall | Namn utan värden för en lokal Director/Gateway |

Utanför repot:

| Plats | Läsare | Syfte |
| --- | --- | --- |
| `<förälder>/scoutgaming-recovery/<datum>/` | Människor | Återställningsmappen ([lokala mappar](../../START-HERE.md#lokala-mappar)); inga nycklar. Den 10 november låg där bara en kopierad `.env.example` (namnet `RUNWAY_API_KEY_DESKTOP`) i ett överfört arbetsträd |
| `~/.render/cli.yaml` | Render CLI | CLI:ns egen inloggning; inget verktyg i repot läser den |
| Vercel CLI:s inloggning, `gh auth` | Vercel CLI, GitHub CLI | Verktygens egna inloggningar; repots verktyg anropar `gh` men läser ingen nyckelfil |

## Steg 2: GitHub Actions

Repot är publikt med externa kollaboratörer, så inga plattformsnycklar läggs som repository secrets ([AGENTS](../../AGENTS.md#molnverktyg)).

| Plats | Namn | Läsare |
| --- | --- | --- |
| Repository secrets | `CROUPIER_GAME_DATABASE_URL`, `CROUPIER_PREVIEW_DATABASE_URL` (läsrollerna) | `migration-readiness` i `.github/workflows/croupier.yml`; registerposten `github-actions-tooling` |
| GitHub Environment `kretslopp-moln` | `VERCEL_TOKEN` | Jobbet `cloud` i `.github/workflows/environments.yml`, bara manuellt och efter Jakobs godkännande |
| Automatisk token | `GITHUB_TOKEN` | GPU-imagearnas publicering till GHCR (`.github/workflows/moving-gpu-*.yml`) |

`RENDER_API_KEY` läggs aldrig i GitHub.

## Steg 3: Render

| Tjänst | Registerpost | Var värdena sätts |
| --- | --- | --- |
| `croupier-v3` (spelmotorn) och `scoutgaming-preview-engine` | `render-game` | Tjänstens Environment i Render; läses med Render REST-API och `RENDER_API_KEY` ur `.env.local` |
| `scoutgaming-studio-worker` | `render-studio-worker` | Tjänstens Environment |
| `croupier-lab-director`, `croupier-lab-openclaw` | `render-openclaw-director`, `render-openclaw-gateway` | Blueprinten [render.yaml](../../services/openclaw/lab/render.yaml) för icke-hemliga värden, panelen för hemligheter (`sync: false`) |
| RunPod-mallen för GPU-workern | `runpod-gpu-worker` | I RunPod, per miljö; läses inte härifrån |

## Steg 4: Vercel

| Projekt | Registerposter | Var värdena sätts |
| --- | --- | --- |
| `scoutgaming` (Production) | `vercel-frontend-production`, `vercel-lab-ui`, `vercel-studio`, `vercel-entry` | Vercels panel eller CLI; Sensitive-värden kan inte läsas tillbaka |
| `scoutgaming-preview` | Samma poster | Eget projekt med eget Production-scope ([skillnader mot produktionen](ENVIRONMENT-VARIABLES.md#preview-skillnader-mot-produktionen)) |

## Kedjan per tjänst

En nyckel kopieras aldrig automatiskt mellan stegen. Samma värde på två ställen sätts för hand på båda.

| Tjänst | Lokalt | GitHub Actions | Render | Vercel |
| --- | --- | --- | --- | --- |
| Spelmotorn | `.env.local` för verktyg mot motorn (`render-deploy`, databasadresser per roll) | Readiness med läsrollen | `croupier-v3`: databasen (approllen), Blob, ingress-hemligheten, tal | `CROUPIER_BACKEND_ORIGIN` och samma ingress-hemlighet |
| Admin, Lobbyn, Partnerportalen | `apps/admin/.env.local` eller ingenting | Inget | Inget | `scoutgaming`: databasen (approllen), Blob, mejl, AI-bilder |
| Studio | `apps/studio/.env.local` eller huvudcheckoutens `RUNWAY_API_KEY` | Inget | Inget | `scoutgaming`, tjänsten `studio` |
| Jobbmotorn | `.env.local` för talköraren (`SCOUTGAMING_MAIN_WORKER_URL`, Blob, Admin-inloggning) | GHCR-publicering med automatisk token | `scoutgaming-studio-worker`: workerns databasroll, Blob, Runway | Inget |
| Director och Gateway | `.env`, `open-claw/lab/.env` vid lokal körning | Inget | `croupier-lab-director`, `croupier-lab-openclaw` | `OPENCLAW_API_KEY` till Admins OpenClaw-flik |
| Miljökontrollen och Atlas | `.env.local` (`VERCEL_TOKEN_SCOUTGAMING`, `RENDER_API_KEY`, Blob-tokens) | `kretslopp-moln` med `VERCEL_TOKEN` | Läses | Läses |

## Prova nycklarna med env-ping

```text
node tools/env-ping.mjs                    alla kända platser ovan som finns
node tools/env-ping.mjs --env-file <fil>   bara den filen (flaggan får upprepas)
node tools/env-ping.mjs --names            bara filer och namn mot registret, inga anrop
node tools/env-ping.mjs --json             samma sak maskinläsbart
```

Verktyget läser filerna självt, aldrig processmiljön, och skriver ingenting. För varje värde med känd leverantör görs ett ofarligt autentiserat läsanrop med 10 sekunders tidsgräns: identitet, en lista med en rad eller ett saldo, aldrig något som skriver eller kostar. Samma värde i flera filer provas en gång.

| Leverantör | Anrop | Identitet som visas |
| --- | --- | --- |
| RunPod | GraphQL `{ myself { id email } }` | E-postens domän och 6 tecken sha256 av konto-id |
| Render | `GET /v1/owners` | Antal ägare och e-postens domän |
| Vercel | `GET /v2/user` | E-postens domän |
| Vercel OIDC | Inget anrop; tokenens utgångstid | Utgångstiden |
| Neon API | `GET /api/v2/users/me` | E-postens domän |
| Postgres-adresser | `SELECT current_user, current_database()` med TLS | Roll, databas, endpoint, pooler eller direkt, miljö |
| Vercel Blob | Samma listning som `list({ limit: 1 })` | Lagret och dess miljö |
| ElevenLabs, Cartesia, OpenAI, Anthropic, Gemini, Runway, D-ID, Resend, GitHub, GHCR | Användare, röst- eller modellista, saldo eller domänlista | Ingen, saldo eller 6 tecken sha256 |

`ok` betyder att leverantören godtog nyckeln, `fel` att den nekade eller inte svarade (HTTP-status, SQLSTATE eller tidsgräns, aldrig leverantörens text), `ej provad` att namnet saknar känd leverantör eller är en inloggning (en inloggning skapar en session och provas inte). En **avvikelse** betyder att nyckeln fungerar men inte pekar dit [tools/environments.json](../../tools/environments.json) säger: en Blob-token för fel lager, en databasadress med fel roll eller databas, eller migratorns adress via pooler i stället för direkt värd. Namn som inte finns i registret listas per fil.

Verktyget är också kretsloppets lokala kontroll `env-ping` ([kretslopp-policy.json](../../tools/kretslopp-policy.json)): `python tools/atlas.py --check` kör det och visar fel och avvikelser i Atlas. I CI hoppas det över, eftersom nycklarna aldrig finns där.

Saldo och konton: `node tools/saldo.mjs [--json] [--env-file <fil>]`. Samma nycklar som `env-ping` känner, men i stället för ok/fel visar verktyget vilket konto varje nyckel tillhör (maskerad e-post som `ja***@gm***.com`, id:n till 8 tecken), saldo eller kvot, förbrukningstakt och vad kontot används till: RunPod (båda nycklarna, saldo, kostnad per timme, endpoints med `workersMin` över 0), ElevenLabs (nivå, egna röster, tecken kvar och när kvoten nollställs), OpenAI (organisation; inget saldo-API för vanliga nycklar), Runway och D-ID (krediter), Vercel, Render, Neon och Blob (konto, team, projekt eller lager). En leverantör som inte går att läsa står som `OLÄST` med skälet (avslutskod 2). Lågt saldo varnas: RunPod under 10 USD på kontot som bär produktionen, ElevenLabs under 10 % av kvoten. Kretsloppets lokala kontroll `saldo` kör samma sak.

## Läget på stationära, 10 november 2026

Namninventering, inga värden. `.env.local` hade 34 namn och `services/studio-worker/dealer-factory/.env` ett (`ELEVENLABS_API_KEY`, ett annat värde än rotens). Inga andra `.env*`-filer fanns i huvudcheckouten eller worktreesna utöver den spårade mallen. Alla namn utom `Username` och `Password` finns i registret; de två är inga giltiga nyckelnamn och bör döpas om eller tas bort. Namnen som bara finns i `.env.local` och som ingen spårad kod läser står i registerposten `local-env-local-only`.
