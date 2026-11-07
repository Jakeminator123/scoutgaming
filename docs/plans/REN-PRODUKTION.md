# Ren produktion på `main`

Status: plan, 4 november 2026, Jakobs beslut i samtal med orkestratorn; läget kvällen 5 november: fas 0–3
klara (ny databas `scoutgaming_main`, nytt lager `scoutgaming-main-media`, media importerat), fas 4 pågår
(leveranser i produktion), fas 5 är inte påbörjad (gamla `croupier_game` orörd). Gäller före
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
| `main` | Koden, och i dag produktionen. www.scoutgaming.tech byggs automatiskt från `main` i Vercel-projektet `scoutgaming` med fyra tjänster: `web` (startsida, spelarsidor, sidan `/game`), `admin` (Admin `/admin`, partnerportal `/partner`, lobby `/lobby`), `studio` (Studio, skapandeytan `/studio`) och `speech` (tal och delat bord). |
| Spelmotorn | Ett program, `services/game`: blackjackens och roulettens regler, rundor, platser, saldo, dealervideons uppspelning, chatt, och spelklienten bakom `/game` (Vercel-ingressen hämtar den från Render). Körs som `croupier-v3` i produktion, som preview-kopia och lokalt. |
| Lager och databas i dag | Sedan 2026-11-05 (steg 2.5): Blob `scoutgaming-main-media` (kopplat till `scoutgaming` bara för Production), Neon `croupier-production` → databas `scoutgaming_main` med rollerna `scoutgaming_main_migrator`, `_app` och `_readonly`. Miljöstämpeln `production` behålls. |
| Underlag till fas 5 | Blob `croupier-media-private` (1,28 GB, frånkopplat) och databasen `croupier_game` med rollen `croupier_game`, orörda. |

## Faser

Varje steg som rör produktionen kräver Jakobs ja och får ett kvitto i återställningsmappen
(`<förälder-till-repot>/scoutgaming-recovery/<datum>/ren-produktion/`).

### Fas 0: PR:er och byte av konto

| Steg | Innehåll | Klart när |
| --- | --- | --- |
| 0.1 | #935 (START-HERE: ny dator, byta verktyg eller konto) mergas. | Mergad (#935) |
| 0.2 | Blob-lagren i miljökontrollen och Atlas (egen PR) mergas. | Mergad (#937) |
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
| 1.5 | Läget 2026-11-04: ingen av de 21 främmande byggena i `scoutgaming-preview` (`kevin-staging`, `kevin-livepatches-20261104` och de tre borttagna `jakob/claude-*`) har körts, alla står som `CANCELED`, så previewlagrets token har aldrig funnits i ett körande främmande bygge. Inga PR:er från andra konton har mergats till `main`; deras commits där är K01–K07-samarbetet 21–22 oktober, inmergat av Jakob. Produktionslagret `croupier-media-private` är enligt Vercels Storage-panel kopplat till projektet `scoutgaming` för både Preview och Production, men projektets miljövariabler (lästa via API 2026-11-05) har `BLOB_READ_WRITE_TOKEN` bara i Production; det är `CROUPIER_MEDIA_STORE_ID` (lagrets id, ingen hemlighet) som ligger i både Preview och Production. Dessutom har projektet branchbyggen av (`previewDeploymentsDisabled: true`, läst 2026-11-05) och en Ignored Build Step som bara bygger `main`; den senare kan en branch åsidosätta med `ignoreCommand` i sin egen `vercel.json`, så det är den förra som spärrar. Utanför Vercel finns token i spelmotorn på Render. Det nya lagret kopplas bara till Production (2.5). | `node tools/check-environments.mjs --env-file .env.local`: körd 2026-11-05 på `515ca3bc6` (kvitto `fas1-5-check-environments.txt`), 27 ok, 5 varningar, 4 hoppade |

### Fas 2: nystart av produktdata

Godkänt av Jakob 2026-11-05 (2.1, 2.3, 2.4 och 2.5; backup först, omkoppling sist). Kommandon, svar och
återgång står i kvittot `fas2-kvitto.md` i `<återställningsmappen>/2026-11-04/ren-produktion/` på
stationära; där ligger också speglingen av det gamla lagret.

| Steg | Innehåll | Kontroll | Återgång |
| --- | --- | --- | --- |
| 2.1 Backup | Utförd 2026-11-05: Neon-snapshot `snap-still-fire-b125oaxa` av `croupier_game` (raderar inget) och hela `croupier-media-private` speglat till återställningsmappen med `tools/blob-mirror.mjs` (#940), SHA-256-kvitto per objekt. Lagrets token ligger bara i `.env.local` (`BLOB_READ_WRITE_TOKEN_CROUPIER_MEDIA_PRIVATE`). | 1129 av 1129 objekt, 0 avvikelser, omlistning lika; `--verify` 0 avvikelser | Ingen behövs |
| 2.2 Rollfiler (PR) | Utförd 2026-11-05: #939 lade till `scoutgaming_main` → `scoutgaming_main_migrator`, `_app`, `_readonly` i rollfilerna, readinessens rolltabell, proven och [DATABASE-ROLES](../operations/DATABASE-ROLES.md#4-ny-databas-scoutgaming_main). | Mergad (#939); proven gröna | Revert |
| 2.3 Databas | Utförd 2026-11-05: databasen `scoutgaming_main` i `croupier-production` på samma gren som `croupier_game`, ägd av migratorn; rollerna med 2.2:s filer, lösenord enligt Neons väg ([Lösenord](../operations/DATABASE-ROLES.md#lösenord), punkt 3) och `CONNECT` borttaget från `PUBLIC`. Schema som migratorn: product-v1, game-006…013 (014 valfri, inte körd) och Studio 001–023. | Readiness som läsrollen: `ready: true`, `database: scoutgaming_main`, `role: scoutgaming_main_readonly`; `verify.sql` som förväntat | `DROP DATABASE` och rollerna så länge inget pekar dit |
| 2.4 Lager och runtimekatalog | Utförd 2026-11-05: lagret `scoutgaming-main-media` `store_2JzgrF9f6fNlHVTZ` (arn1, privat som `croupier-media-private`); registrets två objekt (`cardback.png`, `ambience.mp3`) uppladdade med bevarad `storage.pathname` och hashkontroll; runtimekatalogen importerad med `ops/neon-studio/runtime-media-import-run.mjs` som approllen (läsrollen räcker inte för `plan`: `studio_storage_unavailable`). | Storlek via `head` efter uppladdningen; `runtime_media_catalogs` har en rad för `production`/`croupier`; `blob-paths` i miljökontrollen mot nya lagret | Lagret tas bort så länge det är tomt; katalograden raderas med databasen |
| 2.5 Omkoppling | Utförd 2026-11-05. **Vercel `scoutgaming`:** `croupier-media-private` frånkopplat, `scoutgaming-main-media` kopplat bara för Production, `CROUPIER_GAME_DATABASE_URL` (Production, Sensitive) = approllens pooler-URL, redeploy. **Render `croupier-v3`:** `CROUPIER_GAME_DATABASE_URL` = approllens pooler-URL och `BLOB_READ_WRITE_TOKEN` = nya lagrets token, deploy av `main`-head; bootstrap-Admin (`CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER/PASSWORD`) bara till första inloggningen. Motorn stoppade först med `studio_game_policy_missing`: den nya databasen saknade registrets grunddokument `project` och `administration`, som såddes för hand som approllen 2026-11-05; nu gör `tools/seed-studio-registry.mjs` det ([ny databas utan dump](../operations/ENVIRONMENT-RESTORATION.md#ny-databas-utan-dump)). **CI:** repository-secreten `CROUPIER_GAME_DATABASE_URL` = läsrollens URL. Produktionen är tom: Johns demo och Jakobs speglade inloggningar finns inte i den nya databasen. Gamla `croupier_game` och `croupier-media-private` ligger kvar orörda till fas 5. Manifestet `tools/environments.json`, [START-HERE](../../START-HERE.md#identiteter) och miljövariabelregistret följer i samma leverans. | Render `/__cloud/version` = `main`-head och `/__cloud/health` ok; Vercels nya deploy READY; Storage-panelen visar `scoutgaming-main-media` kopplat till `scoutgaming` bara för Production; Admin-login via bootstrap visar tom Admin; `node tools/check-environments.mjs --environment main --env-file .env.local` utan avvikelser; readiness-jobbet på nästa PR loggar `database: scoutgaming_main`; Atlas visar lagren | I omvänd ordning: koppla tillbaka det gamla lagret, återställ databasadressen och CI-secreten, redeploy i Vercel och deploy av samma SHA i Render; gammal data är orörd |

### Fas 3: uppladdning från noll

Status 2026-11-05: klar.

Allt via produkten (Admin eller dess API), aldrig direkt i databasen eller lagret.

| Steg | Innehåll |
| --- | --- |
| 3.1 | Material: loungen, Palma-vyn, bordsgrafik och stol ur återställningskopian `2026-11-04/video4-environment/working-copy/`. Bara den mappen och `2026-11-03/kevin-blue-upload-1103/` (receptet prepare → Blob → commit) behöver finnas på den dator som laddar upp. |
| 3.2 | Dealers Kevin V3 och mannen i blått; klassificeringen av klippen körs om automatiskt vid intaget. |
| 3.3 | Ett bolag, ett spelbord per dealer, Miljö, publicerad version, en spelad hand. |
| 3.4 | Videon till John spelas in i produktionen (Playwright, mp4, ingen text, inga kontouppgifter) och sparas i återställningsmappen; Jakob tittar innan den skickas. |
| 3.5 | Paow, Dragan, Astrid och talbankerna laddas inte upp. Talet är fortsatt pausat. |

### Fas 4: UI/UX och ord

Status 2026-11-05: pågår.

| Steg | Innehåll |
| --- | --- |
| 4.1 | PR 8, radering enligt Jakobs svar på Q7 ([UI/UX-planen](UI-UX.md#5-beslut)): ingen papperskorg, inget Ångra-fönster, ingen spärr. **Ta bort** → dialog med konsekvensen → **Bekräfta** → borta, bytes raderas när inget annat refererar dem. Ledger, journal och publiceringshistorik raderas aldrig. Görs tidigt i fas 4, eftersom uppladdningen i fas 3 annars bygger på dagens papperskorgar. |
| 4.2 | PR 3, 4a och 4c enligt [UI/UX-planen](UI-UX.md#4-pr-ordning). |
| 4.3 | Ordtvätt i tre lager: dokumenten i en mekanisk PR (cirka 500 av de 693 gamla orden ligger i `docs/`, mest `paket`, `rum`, `scen`, `mall`), Admin-UI via PR 3 och följande (regel R7), kodens identifierare (`lane`, `package`, `room`, `operator`) bara när modulen ändå rörs, med [ordlistan](../TERMINOLOGI.md) som karta. Ordlistans avsnitt om driftnamn krymper när de gamla namnen försvinner i fas 2 och 5. |

### Fas 5: säkerhet och avveckling

Status 2026-11-05: inte påbörjad.

| Steg | Innehåll |
| --- | --- |
| 5.1 | CI:s `CROUPIER_GAME_DATABASE_URL` pekar på läsrollen från 2.5. Kontrollera att ingen annan secret eller workflow läser en skrivande roll. Repot är publikt; inga plattformsnycklar som repository secrets ([AGENTS](../../AGENTS.md#molnverktyg)). |
| 5.2 | Beslut om privat repo enligt [övergångsplanen](../incidents/2026-10-31-clean-repository-plan.md). |
| 5.3 | Tidigast en vecka efter 2.5 utan återgång, med Jakobs ja per resurs: gamla previewprojektet, `croupier_staging`, `scoutgaming-preview-blob` och preview-motorn; `croupier_game` och `croupier-media-private` sist, efter att backupen i 2.1 verifierats. Ordlistans driftnamn och alla dokumentrader om de gamla namnen tas bort i samma leverans (`node tools/check-documentation.mjs`). |

## Jakob gör

- Q7 är besvarad (2026-11-04): ingen spärr, ingen papperskorg, dialog före radering.
- Säger ja per resurs i fas 5 (fas 2 godkänd och utförd 2026-11-05).
- Kopplar Render och Neon till Claude-kontot (claude.ai → Inställningar → Connectors) om agenten ska använda MCP; till dess läser agenten `RENDER_API_KEY`, `VERCEL_TOKEN_SCOUTGAMING` och `NEON_API_KEY` ur `.env.local`, och databasadresserna ur tjänsternas miljö.
- Laddar upp själv i Admin, eller låter en agent göra det med recepten.
- Bedömer bild och video.

## Parkerat

- Preprod, dev och tre miljöer: [MILJOER](MILJOER.md). Återupptas när produktionen är ren och
  det finns skäl för en testyta utanför produktionen.
- Omdöpning av kodens identifierare som eget uppdrag.
- Kevins erbjudande att döpa om `jakob-export` eller städa `codex/kevin-*`: ingen åtgärd;
  brancherna är skyddade i policyn och rörs inte.
