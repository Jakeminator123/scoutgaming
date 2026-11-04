# Ren produktion på `main`

Status: plan, 4 november 2026, Jakobs beslut i samtal med orkestratorn; läget 5 november: fas 0
klar utom 0.2, fas 1 klar utom 1.5. Gäller före
[miljöplanen](MILJOER.md), som parkeras: ingen preprod och ingen dev nu, inga kunder, allt
arbete sker i produktionen på `main` med en nystart av produktdata. Jakob bedömer utseende
och video själv; ingen rad här påstår visuell acceptans. Hemligheter skrivs aldrig i Git, chatt
eller kvitton; kommandon läser nycklar ur gitignorerad `.env.local` och skriver aldrig ut dem.

## Beslut

- **Ingen preprod, ingen dev.** Beslutet skjuts upp. Preview (Vercel-projektet
  `scoutgaming-preview`, databasen `croupier_staging`, lagret `scoutgaming-preview-blob`,
  spelmotorn `scoutgaming-preview-engine`) parkeras: används inte, raderas inte före fas 5.
- **Nystart av produktdata.** Alla bolag är syntetiska. Produktionen får en tom databas och ett
  tomt lager; bolag, spelbord, dealers och material laddas upp från noll via produkten.
- **Gammal data raderas inte.** `croupier_game` och `croupier-media-private` blir underlag tills
  Jakob säger radera (fas 5).
- **Designreglerna är standard att utgå från, inte lås.** Ändringen står i
  [designguiden](../design/README.md) i samma leverans som denna plan.
- **Kevins och Emils arbete** ligger i deras egna brancher (`kevin*`, `codex/kevin-*`,
  `jakob-export`, `roulette-on-kevin-staging`), skyddade i `tools/repository-policy.json`. De tre
  felnamnade `jakob/claude-*` togs bort av Kevin 2026-11-04 och innehållet ligger i
  `kevin-livepatches-20261104`. Inget av det ingår i produkten eller byggs av våra tjänster.
- **Spelmotorn i produktion deployas bara manuellt** (Render `croupier-v3`, autodeploy av) från
  `main`. Kevin och Emil kan inte starta en deploy: det kräver Render-kontot eller en push till
  `main`, som rulesetet nekar utan PR, `CI` och `Foreign branch guard`.

## Vad som är vad

| Ord | Betyder |
| --- | --- |
| `main` | Koden, och i dag produktionen. www.scoutgaming.tech byggs automatiskt från `main` i Vercel-projektet `scoutgaming` med tre tjänster: `web` (startsida, spelarsidor, sidan `/game`), `studio` (Admin `/admin`, partnerportal `/partner`, lobby `/lobby`) och `speech` (tal och delat bord). |
| Spelmotorn | Ett program, `services/game`: blackjackens och roulettens regler, rundor, platser, saldo, dealervideons uppspelning, chatt, och spelklienten bakom `/game` (Vercel-ingressen hämtar den från Render). Körs som `croupier-v3` i produktion, som preview-kopia och lokalt. |
| Lager och databas i dag | Blob `croupier-media-private` (1,28 GB, kopplat till `scoutgaming`), Neon `croupier-production` → databas `croupier_game`, roll `croupier_game`. |
| Efter nystarten | Blob `scoutgaming-main-media`, databas `scoutgaming_main` med rollerna `scoutgaming_main_migrator`, `_app` och `_readonly`. Miljöstämpeln `production` behålls. De gamla ligger kvar. |

## Faser

Varje steg som rör produktionen kräver Jakobs ja och får ett kvitto i återställningsmappen
(`<förälder-till-repot>/scoutgaming-recovery/<datum>/ren-produktion/`).

### Fas 0: PR:er och byte av konto

| Steg | Innehåll | Klart när |
| --- | --- | --- |
| 0.1 | #935 (START-HERE: ny dator, byta verktyg eller konto) mergas. | Mergad (#935) |
| 0.2 | Blob-lagren i miljökontrollen och Atlas (egen PR) mergas. | PR öppnas från `jakob/claude-atlas-blob-1104` |
| 0.3 | Denna plan, [NEXT-AGENT](../NEXT-AGENT.md) och designguidens standardregel mergas. Branchen bygger på #935 och mergas efter den. | Mergad (#936) |
| 0.4 | Jakob byter Claude-konto. Nästa session börjar i NEXT-AGENT och denna plan; minne, inställningar och plugins ligger kvar på datorn. | Gjort 2026-11-04. Kopplingarna Render och Neon är inte anslutna på det nya kontot; `.env.local` på stationära har `RENDER_API_KEY`, `VERCEL_TOKEN_SCOUTGAMING` och sedan 2026-11-05 `NEON_API_KEY` (Neons REST-API, verifierad). |

### Fas 1: stäng läckan och bruset

Godkänt av Jakob 2026-11-03 (miljöplanens fas 1). Kommandon, svar och återgång för 1.1 och 1.2 står i
kvittot `fas1-kvitto.md` i återställningsmappen på stationära (`2026-11-04/ren-produktion/`).

| Steg | Innehåll | Kontroll |
| --- | --- | --- |
| 1.1 | Utförd 2026-11-04: branchbyggen av i projektet `scoutgaming-preview` (`previewDeploymentsDisabled: true`). Före det fick varje främmande branchbygge projektets Preview-variabler, bland dem previewlagrets `BLOB_READ_WRITE_TOKEN`. | `GET /v9/projects/$PRJ` visar `true` (verifierat 2026-11-04) |
| 1.2 | Utförd 2026-11-04: det gamla `vercel.app`-aliaset borttaget; preview.scoutgaming.tech är projektets enda domän. | Aliaset svarar 404 (verifierat 2026-11-04) |
| 1.3 | Utgår: `ELEVENLABS_API_KEY` ligger kvar i preview-motorn (Jakobs beslut 2026-11-04; talet är avslaget där, så ingen läsare finns). | |
| 1.4 | Utgår (Jakobs beslut 2026-11-05): preview får vara slaskig men ska vara skild från `main` och mains resurser, och 1.1 och 1.2 är den avskiljningen. Rulesetet `26090808` (radering och force-push) lämnas oförändrat och `preview` får inget PR-krav, så konton med skrivrätt kan fortfarande fast-forwarda `preview`, och previews Vercel-projekt och motor bygger då deras kod. | |
| 1.5 | Läget 2026-11-04: ingen av de 21 främmande byggena i `scoutgaming-preview` (`kevin-staging`, `kevin-livepatches-20261104` och de tre borttagna `jakob/claude-*`) har körts, alla står som `CANCELED`, så previewlagrets token har aldrig funnits i ett körande främmande bygge. Inga PR:er från andra konton har mergats till `main`; deras commits där är K01–K07-samarbetet 21–22 oktober, inmergat av Jakob. Produktionslagret `croupier-media-private` är enligt Vercels Storage-panel kopplat till projektet `scoutgaming` för både Preview och Production, men projektets miljövariabler (lästa via API 2026-11-05) har `BLOB_READ_WRITE_TOKEN` bara i Production; det är `CROUPIER_MEDIA_STORE_ID` (lagrets id, ingen hemlighet) som ligger i både Preview och Production. Dessutom har projektet branchbyggen av (`previewDeploymentsDisabled: true`, läst 2026-11-05) och en Ignored Build Step som bara bygger `main`; den senare kan en branch åsidosätta med `ignoreCommand` i sin egen `vercel.json`, så det är den förra som spärrar. Utanför Vercel finns token i spelmotorn på Render. Det nya lagret kopplas bara till Production (2.5). | `node tools/check-environments.mjs --env-file .env.local`, när 0.2 är mergad |

### Fas 2: nystart av produktdata

| Steg | Innehåll | Kontroll | Återgång |
| --- | --- | --- | --- |
| 2.1 Backup | Neon-snapshot av `croupier_game` (raderar inget). Hela `croupier-media-private` tankas hem till återställningsmappen med SHA-256-kvitto per objekt; lagrets token hämtas ur spelmotorns Render-miljö via API och skrivs bara till `.env.local`. | Kvittot utan avvikelser; antal objekt = lagrets | Ingen behövs |
| 2.2 Rollfiler (PR) | `ops/neon-game/roles/01-roles.sql`, `03-grants.sql`, Studios `01-grants.sql`, deras prov och [DATABASE-ROLES](../operations/DATABASE-ROLES.md) känner i dag bara `croupier_game` och `croupier_staging` och avbryter med `roles_unknown_database` för andra databaser. En PR lägger till raden `scoutgaming_main` → `scoutgaming_main_migrator`, `_app`, `_readonly` och samma i readinessens rolltabell. | Mergad PR; proven gröna | Revert |
| 2.3 Databas | Ny databas `scoutgaming_main` i projektet `croupier-production`, ägd av migratorn; rollerna med filerna från 2.2; schema med `product-schema.sql`, spelmigreringarna och `node tools/check-migration-readiness.mjs --apply` som migratorn; bootstrap-Admin (`CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER/PASSWORD` vid första start, tas bort efteråt). | Readiness som läsrollen: `ready: true`, `database: scoutgaming_main`, `role: scoutgaming_main_readonly` | `DROP DATABASE` och rollerna så länge inget pekar dit |
| 2.4 Lager och runtimekatalog | Nytt lager `scoutgaming-main-media` (`vercel blob store add --region arn1 --scope scoutgaming`) med samma åtkomstläge som `croupier-media-private` (läs det i panelen; publika spelobjekt serveras via produktens public-allowlist, se [BLOB-NEON](../storage/BLOB-NEON.md#sökvägar-i-blob)). Registrets två objekt (`media/blob-index.json`: `cardback.png`, `ambience.mp3`) kopieras dit med bevarad `storage.pathname` och hash-kontroll. Därefter runtimekatalogen i den nya databasen med `ops/neon-studio/runtime-media-import-run.mjs` (variablerna i [ENVIRONMENT-VARIABLES](../operations/ENVIRONMENT-VARIABLES.md), `local-runtime-media-import`), eftersom runtime aldrig faller tillbaka till lokala filer. | `blob-paths` i miljökontrollen grön mot nya lagret; `runtime_media_catalogs` har en rad för `production`/`croupier` | Lagret tas bort så länge det är tomt; katalograden raderas med databasen |
| 2.5 Omkoppling | Kort fönster. **Vercel:** koppla loss `croupier-media-private` från projektet `scoutgaming` (Storage → Connected Projects; den integrationsstyrda `BLOB_READ_WRITE_TOKEN` och `CROUPIER_MEDIA_STORE_ID` försvinner med kopplingen), koppla `scoutgaming-main-media` till projektet bara för Production, inte Preview som dagens koppling (Vercel skapar posterna på nytt; kontrollera namn och scope i panelen), byt `CROUPIER_GAME_DATABASE_URL` (pooler, `_app`) och gör en redeploy av aktuell produktionsdeploy, eftersom variabler bara gäller nya deployer. **Render `croupier-v3`:** samma två värden (lagrets token kopieras ur panelen, skrivs aldrig ut), sedan deploy av `main`-head (tar också in #934). **CI:** `gh secret set CROUPIER_GAME_DATABASE_URL` med `scoutgaming_main` och läsrollen, värdet från stdin, så att readiness på PR:er läser den nya databasen. Johns demo och Jakobs speglade inloggningar försvinner tills de laddats upp eller skapats igen; Jakob har sagt ja. Gamla `croupier_game` och `croupier-media-private` raderas inte. | Render `/__cloud/version` = `main`-head och `/__cloud/health` ok; Vercels nya deploy READY; Storage-panelen visar `scoutgaming-main-media` kopplat till `scoutgaming` bara för Production; Admin-login via bootstrap visar tom Admin; `node tools/check-environments.mjs --environment main --env-file .env.local` utan avvikelser (manifestet `tools/environments.json` och `docs/environment-variables.json` uppdateras i samma leverans); readiness-jobbet på nästa PR loggar `database: scoutgaming_main`; Atlas visar lagren | I omvänd ordning: koppla tillbaka det gamla lagret, återställ databasadressen och CI-secreten, redeploy i Vercel och deploy av samma SHA i Render; gammal data är orörd |

### Fas 3: uppladdning från noll

Allt via produkten (Admin eller dess API), aldrig direkt i databasen eller lagret.

| Steg | Innehåll |
| --- | --- |
| 3.1 | Material: loungen, Palma-vyn, bordsgrafik och stol ur återställningskopian `2026-11-04/video4-environment/working-copy/`. Bara den mappen och `2026-11-03/kevin-blue-upload-1103/` (receptet prepare → Blob → commit) behöver finnas på den dator som laddar upp. |
| 3.2 | Dealers Kevin V3 och mannen i blått; klassificeringen av klippen körs om automatiskt vid intaget. |
| 3.3 | Ett bolag, ett spelbord per dealer, Miljö, publicerad version, en spelad hand. |
| 3.4 | Videon till John spelas in i produktionen (Playwright, mp4, ingen text, inga kontouppgifter) och sparas i återställningsmappen; Jakob tittar innan den skickas. |
| 3.5 | Paow, Dragan, Astrid och talbankerna laddas inte upp. Talet är fortsatt pausat. |

### Fas 4: UI/UX och ord

| Steg | Innehåll |
| --- | --- |
| 4.1 | PR 8, radering enligt Jakobs svar på Q7 ([UI/UX-planen](UI-UX.md#5-beslut)): ingen papperskorg, inget Ångra-fönster, ingen spärr. **Ta bort** → dialog med konsekvensen → **Bekräfta** → borta, bytes raderas när inget annat refererar dem. Ledger, journal och publiceringshistorik raderas aldrig. Görs tidigt i fas 4, eftersom uppladdningen i fas 3 annars bygger på dagens papperskorgar. |
| 4.2 | PR 3, 4a och 4c enligt [UI/UX-planen](UI-UX.md#4-pr-ordning). |
| 4.3 | Ordtvätt i tre lager: dokumenten i en mekanisk PR (cirka 500 av de 693 gamla orden ligger i `docs/`, mest `paket`, `rum`, `scen`, `mall`), Admin-UI via PR 3 och följande (regel R7), kodens identifierare (`lane`, `package`, `room`, `operator`) bara när modulen ändå rörs, med [ordlistan](../TERMINOLOGI.md) som karta. Ordlistans avsnitt om driftnamn krymper när de gamla namnen försvinner i fas 2 och 5. |

### Fas 5: säkerhet och avveckling

| Steg | Innehåll |
| --- | --- |
| 5.1 | CI:s `CROUPIER_GAME_DATABASE_URL` pekar på läsrollen från 2.5. Kontrollera att ingen annan secret eller workflow läser en skrivande roll. Repot är publikt; inga plattformsnycklar som repository secrets ([AGENTS](../../AGENTS.md#molnverktyg)). |
| 5.2 | Beslut om privat repo enligt [övergångsplanen](../incidents/2026-10-31-clean-repository-plan.md). |
| 5.3 | Tidigast en vecka efter 2.5 utan återgång, med Jakobs ja per resurs: gamla previewprojektet, `croupier_staging`, `scoutgaming-preview-blob` och preview-motorn; `croupier_game` och `croupier-media-private` sist, efter att backupen i 2.1 verifierats. Ordlistans driftnamn och alla dokumentrader om de gamla namnen tas bort i samma leverans (`node tools/check-documentation.mjs`). |

## Jakob gör

- Q7 är besvarad (2026-11-04): ingen spärr, ingen papperskorg, dialog före radering.
- Säger ja per steg i fas 2 och fas 5, först till 2.1 (backup) och 2.3 (ny databas).
- Kopplar Render och Neon till Claude-kontot (claude.ai → Inställningar → Connectors) om agenten ska använda MCP; till dess läser agenten `RENDER_API_KEY`, `VERCEL_TOKEN_SCOUTGAMING` och `NEON_API_KEY` ur `.env.local`, och databasadresserna ur tjänsternas miljö.
- Laddar upp själv i Admin, eller låter en agent göra det med recepten.
- Bedömer bild och video.

## Parkerat

- Preprod, dev och tre miljöer: [MILJOER](MILJOER.md). Återupptas när produktionen är ren och
  det finns skäl för en testyta utanför produktionen.
- Omdöpning av kodens identifierare som eget uppdrag.
- Kevins erbjudande att döpa om `jakob-export` eller städa `codex/kevin-*`: ingen åtgärd;
  brancherna är skyddade i policyn och rörs inte.
