# Render `croupier-v3`: spelmotorn

Spelmotorn är Render `croupier-v3`, tjänst `srv-dbd6nfon74is73aiblf0` i workspace `tea-d19jsa63jp1c73ch0sc0`. Den kör `services/game/server.mjs` bakom gatewayn i `ops/cloud` och äger kort, sko, saldo, utbetalningar och delat bord. Admin, lobby och spelskal ligger på Vercel. Ingen Studio-process och ingen disk ingår. Läget och senaste deploy står i [NEXT-AGENT](../../docs/NEXT-AGENT.md).

## Tjänsten

| Fält | Värde |
| --- | --- |
| Typ, region, plan | Web Service, Docker, Frankfurt, `1c-2g`, en instans |
| Repo och branch | `Jakeminator123/scoutgaming`, `main` |
| Docker context och Dockerfile | `.` (reporoten), `ops/cloud/Dockerfile.game` |
| Health check | `/__cloud/health` |
| Port | 10000 (`PORT` sätts av Render) |
| Disk | Ingen |
| Auto-deploy | Av; deploy sker manuellt efter grön merge |

Imagen installerar bara `services/game` (talets transport ligger i `services/game/speech/`) och kopierar en uttrycklig fillista, se [CONTAINER-CONTEXT](CONTAINER-CONTEXT.md). Build-filter om Render bara ska bygga vid relevanta ändringar: `ops/cloud/**`, `ops/neon-game/**`, `ops/neon-studio/**`, `packages/**`, `services/game/**`, `tools/media-layout.mjs`, `.dockerignore`. `ops/cloud/test/game-image.test.mjs` håller listan i takt med spelserverns importer.

Preview (tidigare staging) har en egen Render-tjänst, `scoutgaming-preview-engine` (`srv-dbf61l0m7kps73ft7mk0`, adress `croupier-k06-k07-staging.onrender.com`), med samma recept och egna värden. Den behålls efter O03. Sedan 2026-10-29 är dess branch `preview` (bytt i Render-panelen, MCP kan inte ändra branch): det som pushas till `preview` (bara från `main` eller `jakob/*`, aldrig Kevins arbete; pre-push-hooken nekar också push från en lokal `kevin*`-checkout, se [START-HERE](../../START-HERE.md#preview)) är det som deployas, med `trigger_deploy` eller panelen om auto-deploy är av. Preview är inget obligatoriskt steg före produktion. Jakob startar och stoppar den.

## Miljövariabler

Hela tabellen står i [ENVIRONMENT-VARIABLES](../../docs/operations/ENVIRONMENT-VARIABLES.md#render-croupier-v3-spelmotorn). Minsta uppsättningen för start:

- `CROUPIER_CLOUD_LAUNCH=pilot` (`NODE_ENV=production` sätts av imagen; databasvägen PostgreSQL är fast och anslutnings-ID:t har standardvärdet `lissabon-stream-lane` i `ops/cloud/config.mjs`)
- `CROUPIER_GAME_DATABASE_URL` (Neon med TLS)
- `CROUPIER_STUDIO_ENVIRONMENT_ID`, `CROUPIER_STUDIO_WORKSPACE_ID` (Neon som register är fast i koden)
- `BLOB_READ_WRITE_TOKEN` (privat Blob är fast i koden)
- Signerad ingress från Vercel, alltid: `CROUPIER_VERCEL_TRANSPORT_ORIGIN=https://croupier-v3.onrender.com`, `CROUPIER_PUBLIC_ORIGIN` och `PUBLIC_URL` (båda `https://www.scoutgaming.tech`), `CROUPIER_VERCEL_INGRESS_SECRET`

Saknas någon av ingressposterna, eller skiljer sig `PUBLIC_URL` från `CROUPIER_PUBLIC_ORIGIN`, stoppar starten med variabelns namn. Det finns inget osignerat direktläge, ingen separat BO- eller Lab-host och ingen disk. Startaren läser inte `CROUPIER_CLOUD_LAYOUT`, `BO_URL`, `LAB_PUBLIC_URL` eller `CROUPIER_GAME_ORIGIN`; spelprocessen får `LAB_PUBLIC_URL` lika med den publika originen men ingen `BO_URL` eller `CROUPIER_CLOUD_LAYOUT`. `CROUPIER_CLOUD_DATA_ROOT`, `LAB_VIDEO_ARCHIVE` och `CROUPIER_STORAGE_MAINTENANCE` stoppar starten. `CROUPIER_SHARED_TABLE_ENABLED=1` är satt i produktionen sedan 2026-10-28 13:52Z (deploy `dep-dbgvsc5g1s2s73cdoqkg`, [regeln](../../docs/operations/ENVIRONMENT-VARIABLES.md#delade-blackjackrum--avgränsad-inkoppling)); `CROUPIER_CLOUD_LAB_CHILD` är borttagen ur båda motorerna och läses inte längre.

Render MCP kan skriva env men inte läsa värden; en skrivning sammanfogar nycklar och startar en deploy direkt. Läs värden via REST med `RENDER_API_KEY` från gitignorerad `.env.local` och skriv aldrig ut dem.

## Deploy

1. Merga efter grön CI. Kontrollera att schemat som koden kräver redan är applicerat (`node tools/check-migration-readiness.mjs`).
2. Starta deployen manuellt för exakt den SHA som mergats: `node tools/render-deploy.mjs --service croupier-v3 --commit <40 hex> --production --wait`, som också gör version- och healthkontrollen nedan ([START-HERE](../../START-HERE.md#publiceringsordning)). Render MCP `trigger_deploy` eller panelen är reserv.
3. Kontrollera:
   - loggen visar `Cloud pilot listening after local access checks`;
   - `GET https://croupier-v3.onrender.com/__cloud/health` ger `ok`;
   - `GET /__cloud/version` ger `{schemaVersion:1, provider:"render", commitSha, coreSha}` med rätt SHA;
   - `/studio` ger 307 till `https://www.scoutgaming.tech/admin` (bokmärkesredirect för Admins basväg till 2026-11-07; på www är `/studio` sedan dess Studio, skapandeytan), och `/admin-app/…` ger 421 (ingen Admin på Render);
   - det ändrade flödet fungerar från www.
4. Director (`srv-danhlpjtqb8s73bv530g`) och Gateway (`srv-danhiv3tqb8s73burkq0`) deployas om bara när `packages/director` eller `services/openclaw/lab` ändras.

Vercel och Render får ha olika SHA när bara frontend ändrats, men kompatibiliteten ska vara kontrollerad. Grön CI eller "live" i Render är inget kvitto på att rätt kod kör.

## Återgång

Gå tillbaka till en granskad tidigare SHA enligt [återställningsguiden](../../docs/operations/ENVIRONMENT-RESTORATION.md#återställ-den-samlade-produkten). Återgångskoden måste förstå installerat schema, frysta paket och sparade format, till exempel sparad idle-rotation. `croupier-v2` och `croupier-vercel-preview-qa` är raderade; det finns ingen äldre motor eller kombinerad image att gå tillbaka till.

## Trafik

| Trafik | Mottagare |
| --- | --- |
| Health, version och signerad ingress från Vercel | Gatewayn och `services/game` |
| Spel-, konto- och publiceringskontrakt, rumssocket för delat bord | Spelmotorn |
| Talströmmar och worker-callbacks | Talreläet i gatewayn, när funktionerna är på |
| Admin och Studio-API:er | Vercels `studio`-tjänst |
| Gamla Studio-dokumentlänkar till Render | Redirect till Vercel |

## Prov i repot

- `node --test --test-concurrency=4 ops/cloud/test/*.test.mjs`: produktionsformen (signerad ingress krävs) med en spelprocess och riktig Web-session, media- och sockettransport, avstängning. Linux-signalprov körs i CI. `game-image.test.mjs` kontrollerar COPY-listan och att varje paket (import eller `createRequire`) finns i det installerade manifestet.
- Workflowet `Render v3 container check` (`.github/workflows/product-container-check.yml`, jobb `game-image`) bygger `Dockerfile.game`, kör nätverkslös paketupplösning och `start.mjs --check`. Det körs på PR:er som rör workflowfilen, `.dockerignore`, `Dockerfile.game` eller spelpaketets `services/game/package.json`/låsfil, och via `workflow_dispatch`; inte vid push till `main`. Ingen image publiceras.
