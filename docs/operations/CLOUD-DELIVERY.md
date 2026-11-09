# Drift och leverans

Var produkten kör, hur en ändring når produktionen och hur man kontrollerar den. Identiteter och publiceringsordning står i [START-HERE](../../START-HERE.md) och överlämningen i [NEXT-AGENT](../NEXT-AGENT.md).

## Ytor och datalagring

| Ansvar | Kod | Drift |
| --- | --- | --- |
| Admin, partnerportal, lobby | `apps/admin` (basePath `/admin-app`; publika vägar `/admin`, `/partner`, `/lobby`; API `/admin-app/api/…`, se [Admins adresser](#admins-adresser-admin-app-och-den-gamla-studio)) | Vercel, projekt `scoutgaming`, tjänsten `admin` |
| Startsida och spelskal `/game`, `/play/{game}` | `apps/web` | Vercel, tjänsten `web` |
| Talingress | `apps/speech` | Vercel, tjänsten `speech` |
| Spelmotorn: kort, sko, saldo, avräkning, delat bord | `services/game` bakom gatewayn i `ops/cloud` | Render `croupier-v3`, se [RENDER-V3](../../ops/cloud/RENDER-V3.md) |
| Talkedjan (Director och Gateway) | `packages/director`, `services/openclaw/lab` | Render `croupier-lab-director` och `croupier-lab-openclaw`, med diskar `/data/catalog` och `/data/openclaw` |
| Produktregister: konton, spel, dealers, bolag, spelbord, miljöer, publicerade versioner, spelinställningar, mediekatalog, talrepliker | SQL i `ops/neon-game` och `ops/neon-studio` | Neon `croupier-production`, databas `scoutgaming_main` (sedan 2026-11-05) |
| Mediebytes | Sökvägar och regler i [BLOB-NEON](../storage/BLOB-NEON.md) | Privat Vercel Blob `scoutgaming-main-media` (sedan 2026-11-05) |
| Preview (tidigare staging) | Branchen `preview`, som alltid innehåller `main` och tar emot push från `main` och `jakob/*` | Vercel `scoutgaming-preview` (preview.scoutgaming.tech), Render `scoutgaming-preview-engine`, Neon `scoutgaming-preview` och eget Blob-lager, se [START-HERE](../../START-HERE.md#preview). Målbilden med tre miljöer (`dev` tillkommer) står i [miljöplanen](../plans/MILJOER.md) |

Det finns en väg: inga lokala produktregister, ingen SQLite, inga parallella QA-ytor. `node apps/admin/start.mjs --no-open` skriver bara den publicerade lobbyns adress. `/control` och `/lab` svarar med redirect till `/admin`. Variablerna per tjänst står i [ENVIRONMENT-VARIABLES](ENVIRONMENT-VARIABLES.md).

> **Var `/admin` läser.** Bara Neon, schemat `croupier_studio` (dokumenten `project` och `administration`, bolagen, de publicerade versionerna och `media_records`), valt av `CROUPIER_GAME_DATABASE_URL` och scopet `CROUPIER_STUDIO_ENVIRONMENT_ID`/`CROUPIER_STUDIO_WORKSPACE_ID`. Det finns ingen reserv till fil, JSON, SQLite, PGlite eller seed: fel eller saknad databas ger 503 ([ENVIRONMENT-VARIABLES](ENVIRONMENT-VARIABLES.md#vercel-scoutgaming-web-admin-och-speech)). Gammalt innehåll som syns i Admin är rader i Neon, inte kod. Själva sidan är en esbuild-SPA, inte Next-sidor: `apps/admin/client/build.mjs` bygger `apps/admin/design-preview-build/` med hela Admin-SPA:n, den interna lobbyn och den publika lobbyn, som `app/admin/[[...path]]` och `app/lobby/[[...path]]` serverar. `apps/admin/preview-build/` innehåller bara kompositorn (`compositor.js` och `geometry.js`, kopierade av `apps/admin/tools/prepare-preview.mjs`) under `/preview`. Schemana, tabellerna och vem som skriver vad står i [BLOB-NEON](../storage/BLOB-NEON.md#scheman-och-skrivare).

## Admins adresser: `/admin-app` och den gamla `/studio`

Admin (`apps/admin`) är monterad under den tekniska basvägen `/admin-app` (Nexts `basePath`). De publika sidorna är oförändrade: `/admin`, `/partner` och `/lobby` skrivs om i `vercel.json` till `/admin-app/<sida>`. Studio, skapandeytan (`apps/studio`), har adressen `/studio` (sidorna `/studio` och `/studio/snabb`); den gamla adressen `/skapa` och den korta `/snabb` leder dit med omdirigering tills vidare. API:erna nås så här:

| Adress | Vad | Vem anropar den |
| --- | --- | --- |
| `/admin-app/api/<rest>` | Admins API, den enda publika adressen: `/admin-app/api/jobs`, `/admin-app/api/videos/upload`, `/admin-app/api/admin/presentation-room`, `/admin-app/api/auth/login` och så vidare (`<rest>` är det som till 2026-11-07 stod efter `/studio/api/`) | Admins och Studios egna sidor (`labBasePath()`, `JOBS_URL`, `SNABB_URL`), jobbmotorn (`CROUPIER_PUBLIC_ORIGIN` + `/admin-app/api/jobs/<id>/import`), talverktygen och skripten under `tools/` |
| `/studio/api/<rest>` (utom `/studio/api/media/…`) | Admins API-adress till 2026-11-07, nu ett alias: `vercel.json` skickar den till tjänsten `admin` och sätter sökvägen till `/admin-app/api/<rest>` (en omskrivning, ingen omdirigering: metod, body och svar är Admins). Roten `/studio/api` blir Admins `/admin-app/api/health` (JSON) | En jobbmotor (`scoutgaming-studio-worker`) som ännu kör en image från före adressbytet (`POST …/studio/api/jobs/<id>/import` med `redirect: 'error'`), den nya jobbmotorns och talverktygens reserv (nedan) och skripten i återställningsmappen, som inte uppdateras |
| `/studio/<väg>` för Admins gamla vägar | Admins sidor till 2026-11-07, sedan dess under Studios adress | Gamla bokmärken och spelmotorns dokument tills motorn deployats om (`/studio/login`): Studio-appen svarar 307 till `/admin-app/<väg>` bara för Admins kända gamla vägar (`RETIRED_ADMIN_PATHS` i `apps/studio/next.config.mjs`: `admin`, `partner`, `lobby`, `control`, `login`, `administration`, de gamla verktygens dokument med flera). Allt annat under `/studio` är Studios, också nya sidor och Nexts metadatafiler. Det räcker för webbläsare; ett serveranrop med `redirect: 'error'` eller `'manual'` följer inte en 307, därför är API-adressen en omskrivning |

Det finns ingen `/api/admin`-adress. När Next tar bort basvägen ser Admins kod sin egen admin-namnrymd `/admin-app/api/admin/<åtgärd>` som `/api/admin/<åtgärd>` (därför har `studio-admin-contract.mjs` båda stavningarna), så ett publikt alias `/api/admin/<rest>` → `/admin-app/api/<rest>` vore en andra betydelse av samma stavning; en sådan adress hamnar hos webben och svarar 404.

`vercel.json` sätter om sökvägen innan Next ser den (`services.admin.routes`): de publika sidorna och det gamla `/studio/api/<rest>` blir `/admin-app/…`. Omskrivningarna går i ordning: `/studio/api/media/:path*` till `studio`, `/studio/api/:path*` till `admin`, sedan `/studio/:path*` och `/skapa/:path*` till `studio`. Omdirigeringarna för `/skapa` och för Admins gamla vägar ligger i Studios `next.config.mjs` och körs före Studios sessionskrav; lokalt, utan `vercel.json`, leder Studio också `/studio/api/<rest>` till `/admin-app/api/<rest>` med 307. På Render-värden nekar `ops/cloud/gateway.mjs` allt som bara Vercel serverar, `/studio` och `/admin-app` (421, före sessionskontrollen), och dess bokmärkesredirect för `/studio` leder till publika `/studio` (Studio, som på det publika ursprunget). Gamla `returnTo` från `/bo/login.html` (`/studio`, `/studio/administration`, `/control`, `/control/administration`) släpps igenom oförändrade av motorn och ingressen; Admins inloggning (`studioLoginReturnTo`) tolkar dem en gång: Admins gamla dokument (`/studio/administration` med flera) blir `/admin-app/…`, och Studios sidor `/studio` och `/studio/snabb` (med `?kedja=<id>`) leder tillbaka till Studio. `/admin-app` utan sida leder till `/admin` med 307.

### Deployordning för adressbytena

Ordningen är Vercel, spelmotorn, jobbmotorn. Jobbmotorns import tål båda ordningarna, men en deploy av jobbmotorn avbryter ett pågående betalt steg, så den styr när mergen görs.

0. **Före merge.** Läs `croupier_studio.studio_jobs` (köade och körande jobb) med jobbmotorns adress: `scoutgaming-studio-worker` deployar `main` själv när `buildFilter` träffas, och den här leveransen rör `services/studio-worker/**`. Kör en betald kedja, vänta tills den är klar, eller stäng av tjänstens `autoDeployTrigger` och deploya jobbmotorn för hand efter steg 1.
1. **Vercel.** Mergen deployar `main` till Vercel. Klart när `https://www.scoutgaming.tech/admin-app/api/health` och aliaset `https://www.scoutgaming.tech/studio/api/health` båda svarar med Admins JSON (inte webbens HTML-404 och inte 307; hälsovägen kan svara 403 utanför labbet), `https://www.scoutgaming.tech/studio/snabb` är Studio, `https://www.scoutgaming.tech/studio/admin` svarar 307 till `/admin-app/admin` och `https://www.scoutgaming.tech/skapa/snabb` 307 till `/studio/snabb`.
2. **Spelmotorn.** `croupier-v3` deployas låst till merge-SHA:n som vanligt, efter steg 1: motorns dokument laddar inte längre Adminrobotens `assistant-widget.js` (borttagen 7 november 2026); en äldre motor som fortfarande ber om den får 404, utan följd för spelet.
3. **Jobbmotorn.** Den nya imagen anropar `/admin-app/api/jobs/<id>/import`. Är stegets första svar en 404 utan JSON, alltså webbens catch-all före steg 1, går importen över till `/studio/api/jobs/<id>/import` (`snabbLegacyImportUrl` i `services/studio-worker/kinds/snabb.mjs`), som före steg 1 är Admins egen basväg och efter steg 1 aliaset; en senare 404, eller en med JSON, är Admins och ett fel. Den gamla imagen anropar `/studio/api/jobs/<id>/import` med `redirect: 'error'`, som aliaset bär efter steg 1 utan omdirigering. Inget fönster ger alltså ett fel i importsteget, vilken av Vercel och jobbmotorn som än blir klar först. Talverktygen (`tal-upload.mjs`, `tal-korare.mjs`) väljer adress en gång per körning med en sond på `/admin-app/api/health`. Uppdatera tjänstens `buildFilter` i Render (satt via API; `render.yaml` är referensen): `apps/admin/lib/**` för Admins lib, och `apps/studio/lib/**` och `apps/studio/scene/**` för Studios bibliotek (till 2026-11-07 `apps/video-studio/…`), annars utlöser ändringar där ingen omdeploy.
4. **Admin-publicering** som vanligt.

Efter alla steg svarar de gamla adresserna så här: `/studio/api/<rest>` är Admins API (omskrivning, alla metoder), Admins gamla vägar under `/studio` leder till `/admin-app/<väg>` (307), `/skapa` och `/skapa/<rest>` till `/studio/<rest>` (307) och `/snabb` till `/studio/snabb` (307). En webbläsare som tidigare fått Admins permanenta omdirigering `/studio` → `/admin` (308, före 2026-11-07) kan ha sparat den och behöver tömma sin cache för att se Studio på `/studio`. Inga miljövariabler ändras: `CROUPIER_PUBLIC_ORIGIN` är densamma i motorn och jobbmotorn, och ingen variabel väljer basvägarna. Registerposten för Studio heter `vercel-studio` (till 2026-11-07 `vercel-skapa`).

## Från merge till produktion

1. **Schema först.** Kod som kräver ny SQL mergas inte förrän Jakob har applicerat migreringen (`node tools/check-migration-readiness.mjs --apply` med `CROUPIER_MIGRATION_CONFIRM=apply-pending`). CI läser produktionens migreringsledger; vid push till `preview` och PR med bas `preview` läser CI previews ledger (`CROUPIER_PREVIEW_DATABASE_URL`). En `deploymentOptional`-version kräver tolerant kod först, sedan godkänd migrering och sist en PR som gör versionen obligatorisk. Ändra aldrig ett redan applicerat schemas checksumma för att få grön CI.
   Rättigheter följer samma ordning: en PR som vidgar matrisen kräver att grant-filen körts i preview och produktion före merge. `--apply` kör inte `ops/neon-game/roles/03-grants.sql` eller `ops/neon-studio/roles/01-grants.sql`; Jakob kör dem som migratorn. Readiness jämför PR:ens matris med approllens rättigheter och ger exit 1 när en saknas ([releaseordning för rättigheter](DATABASE-ROLES.md#releaseordning-för-rättigheter)).
   En spelmigrering (`ops/neon-game/0NN-*.sql`) registreras i `ops/neon-game/migrations.mjs` och mergas till `main` innan den körs: en ledgerrad som `main` inte känner ger readiness exit 2 (`game_migration_unknown_version`) för alla PR:er.
   `--apply` gäller bara Studio och skriver först `migration_apply_plan <versioner>` (till exempel `studio-020,studio-021`) och kör exakt den listan. `--only` och `--skip` tar Studios nakna nummer. En enskild version: `--apply --only 021` (upprepningsbar eller kommaseparerad). Varje tidigare väntande version måste också anges eller hoppas över med `--skip <version>`; obligatoriska versioner och versioner som delar tabell med en senare vald (019 efter 018) kan inte hoppas över. Vägran namnger versionen, till exempel `migration_check_selection_order studio-016,studio-018`. Bara de överhoppade och de senare valfria versionerna hålls tillbaka. Blir något annat väntande efter planeringen vägrar körningen under låset (`studio_migration_selection_mismatch`). `--only` utan `--apply` visar bara urvalet.
2. **Merge efter obligatoriska kontroller.** Rulesetet för `main` kräver `CI` och `Foreign branch guard` på PR:ens head. Vercel deployar `main` automatiskt. CI bygger inte Admin med webpack, så ett fallerat Vercel-bygge lämnar produktionen på förra versionen utan rött i PR:en: läs Vercels deploylista efter en merge som rör Admin. Den vanligaste orsaken är en modul utanför `apps/admin` som Admin importerar och som själv läser ett paket; Vercel installerar bara `apps/admin/node_modules`, och webpack löser paketnamnet från den importerande filens katalog (9 november 2026: `storage/blob-media.mjs` med `@vercel/blob`). `node tools/check-admin-imports.mjs` följer Admins importgraf och faller på en sådan import; hooken kör den för Admin-, `services/`-, `packages/`- och `ops/`-ändringar.
3. **Spelmotorn deployas manuellt** efter varje grön merge, låst till merge-SHA:n med `node tools/render-deploy.mjs --service croupier-v3 --commit <40 hex> --production --wait` ([START-HERE](../../START-HERE.md#publiceringsordning)); Render MCP `trigger_deploy` eller panelen är reserv. Director och Gateway deployas om när `packages/director` eller `services/openclaw/lab` ändras.
4. **Admin-publicering sist:** bolagets version och spelbordets spelinställningar publiceras när koden är live.

## Kontrollera en deploy

```sh
curl -s https://croupier-v3.onrender.com/__cloud/health    # ok
curl -s https://croupier-v3.onrender.com/__cloud/version   # {schemaVersion:1, provider:"render", commitSha, coreSha}
```

- Jämför `commitSha` med `main` och med det Vercels domän servar. Grön CI eller "live" i Render är inget kvitto på att rätt kod kör. `node tools/check-environments.mjs --env-file .env.local` gör jämförelsen för varje miljö i `tools/environments.json` och skriver avvikelser som varningar; vad den kontrollerar, CI-jobben och stegen för `kretslopp-moln` står i [Miljökontroll](#miljökontroll). `RENDER_API_KEY` läggs aldrig i GitHub, så Render-delen körs bara lokalt med `.env.local`.
- `coreSha` är spelkärnans hash, räknad vid start över kärnfilerna i imagen. Samma commit ger samma värde som `node tools/core-boundary.mjs --sha` i en arbetskopia av den commiten; den ändras bara när en kärnfil, en delad fil eller ett av kärnans undantagna importmål ändras ([versionslås](../games/RNG.md#versionslås)). `null` betyder att hashen inte kunde räknas.
- Kör det ändrade flödet: Admin → spara → publicera → lobby → `/game?game=blackjack` → spelad hand → omladdning. Riktig acceptans görs i preview med syntetiska konton och Jakobs speglade inloggningar, när orkestratorn bedömer att det behövs.
- Efter varje env-ändring på Render: läs `/__cloud/health` igen, eftersom Render MCP startar en deploy direkt.
- Kvitton skrivs sanerade som `docs/<datum>-<aktivitet>-…-ACCEPTANCE.json` med versions-, deploy- och databasidentiteter.

Återgång och backup står i [ENVIRONMENT-RESTORATION](ENVIRONMENT-RESTORATION.md).

## Miljökontroll

[`tools/check-environments.mjs`](../../tools/check-environments.mjs) läser [manifestet](../../tools/environments.json) och jämför varje miljö med plattformarna, bara läsande och utan värden i utskriften. Avvikelser är varningar (exit 0); exit 2 bara för oanvändbart manifest, register eller argument. Per miljö:

- branch-head (`git ls-remote`) mot det domänen servar på Vercel (produktionsmålet, eller domänens alias för en branchdomän; inte senaste bygget) och mot Render: körande commit (`/__cloud/version`, publikt) och senaste deploy (API);
- variabelnamn per tjänst mot [registret](../environment-variables.json); namn som tjänstens Dockerfile sätter med `ENV` (manifestets `render.*.dockerfile`, till exempel `NODE_ENV` i `ops/cloud/Dockerfile.game`) räknas som satta;
- Blob-lagrets projektkoppling, storlek och antal objekt, och varje sökväg i `media/blob-index.json` i miljöns lager med registrets storlek (metadatauppslag med miljöns egen token, `blob.tokenVariable`; en token till ett annat lager används inte); med token räknas dessutom lagrets innehåll per roll under `croupier/media/`, per dealer och utanför sökvägskontraktet (`blob-contents`; bara räkningar och högst tre exempelsökvägar skrivs ut);
- alla lager i Vercel-teamet en gång per körning (`blob-stores`): namn, storlek, antal objekt och kopplat projekt per lager; ett blob-lager som ingen miljö i manifestet äger är varningen "okänt lager", integrationsposter (Neon) och lager av annan typ listas utan bedömning;
- domän → projekt → branch;
- migreringsledgern via `tools/check-migration-readiness.mjs` med miljöns adress (`neon.databaseUrlVariable`). Adressen ska använda läsrollen (`neon.readinessRole`); kör den som approllen (`neon.appRole`) blir det en varning tills läsrollen är skapad enligt [DATABASE-ROLES](DATABASE-ROLES.md).

`--json` skriver, och `--report <fil>` sparar, rapporten `{"schemaVersion":1,"warnings":[…],"environments":[…],"branches":[…],"stores":[…]}` som `tools/check-all.mjs` och Atlas läser; Atlas-vyn för miljöer visar per lager namn, storlek, kopplat projekt, miljö enligt manifestet och roll-räkningarna när de finns. En saknad nyckel hoppar över sina kontroller med en notering. Vercel-token läses som `VERCEL_TOKEN` eller, när den saknas, `VERCEL_TOKEN_SCOUTGAMING` (namnet i Jakobs `.env.local`). Hela kontrollen körs lokalt med `node tools/check-environments.mjs [--environment <id>] --env-file .env.local`.

Repot är publikt och har kollaboratörer med skrivrätt. De kan köra en workflow på egen branch och når då alla repository secrets, så plattformsnycklar är aldrig repository secrets ([Nycklar i CI](../plans/MILJOER.md#nycklar-i-ci)). [Workflowen](../../.github/workflows/environments.yml) har två jobb:

- `keyless` körs nattligen och manuellt utan secrets (`--keyless`): branch-head, Renders publika version och health samt manifestet. Övriga kontroller rapporteras som hoppade; kör `cloud` eller den lokala kontrollen efter en deploy- eller env-ändring.
- `cloud` körs bara manuellt (`workflow_dispatch`) på `main`, aldrig nattligen, och bara i GitHub Environment `kretslopp-moln`, där `VERCEL_TOKEN` är den enda secreten. Varje körning väntar på Jakobs godkännande. Jobbets `if` är en bekvämlighet; gränsen är environmentets branchregel och granskare, eftersom en branch kan ändra workflowen. Ett godkännande kör `main` vid just den SHA:n, så kontrollera senaste commit innan du godkänner.
- `RENDER_API_KEY` läggs aldrig i GitHub, varken som repository- eller environment-secret, eftersom den ger full kontoåtkomst. Under GitHub Actions använder kontrollen inte nyckeln och rapporterar Render-API-kontrollerna som hoppade ("körs lokalt").

Jakob skapar environmentet en gång, i denna ordning:

1. Settings → Environments: öppna `kretslopp-moln` om det finns, annars New environment med det namnet. En workflow på vilken branch som helst kan skapa det oskyddat genom att referera till det, så gör alltid steg 2 och 3 före steg 4.
2. Deployment protection rules: kryssa i Required reviewers, välj `Jakeminator123` och spara. Lämna Prevent self-review avkryssad, eftersom Jakob både startar och godkänner körningen. Kryssa ur Allow administrators to bypass configured protection rules (ikryssad från början), annars kan en administratör köra jobbet utan godkännande.
3. Deployment branches and tags: välj Selected branches and tags och lägg till regeln `main`.
4. Environment secrets: lägg till en enda secret, `VERCEL_TOKEN`, begränsad till teamet och med utgångsdatum. Lägg inte till `RENDER_API_KEY`; finns den redan i environmentet, ta bort den.
5. Settings → Secrets and variables → Actions: kontrollera att varken `VERCEL_TOKEN` eller `RENDER_API_KEY` finns som repository secrets och att `kretslopp-moln` bara har `VERCEL_TOKEN`. Databasadresserna `CROUPIER_GAME_DATABASE_URL` och `CROUPIER_PREVIEW_DATABASE_URL` är fortfarande repository secrets som `croupier.yml` behöver, och jobbet ärver dem. De är alltså läsbara för en kollaboratör med skrivrätt; bara läsrollen begränsar den risken.
6. Actions → Environment check → Run workflow på `main`, och godkänn jobbet `cloud` under Review deployments.

Utan environmentet och dess secret hoppar `cloud` över Vercel-kontrollerna med en notering. Blob-sökvägarna kontrolleras bara lokalt, eftersom Blob-token inte läggs i GitHub.

## Teknisk register-/runtimeflytt: avslutad i produktion

Neon som produktregister och privat Blob som mediekälla är införda och driftsatta sedan 16–18 oktober 2026 (migrering 012 och framåt). Flytten återöppnas inte utan ett konkret runtimefel.

## Separat produktarbete och öppna driftansvar

Aktuellt återstående arbete finns i [körplanen](../plans/organisation/KORPLAN-v2.md#återstående-områden-och-tydliga-gränser)
och [överlämningen](../NEXT-AGENT.md#verkligt-restarbete). Den här driftguiden håller
inte en parallell backlog över gamla Admin-, tal- eller backupstatusar.

Backupmetoder och villkor står i [återställningsguiden](ENVIRONMENT-RESTORATION.md).
Ett existerande backupskript, en PITR-inställning eller ett gammalt driftkvitto är
inte ett genomfört isolerat återställningsprov. Läs aktuellt underlag före en
återställning eller annan dataåtgärd.
