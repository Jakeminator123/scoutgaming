# Ren produktion på `main`

Status: plan, 4 november 2026, Jakobs beslut i samtal med orkestratorn. Gäller före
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
| 0.1 | #935 (START-HERE: ny dator, byta verktyg eller konto) mergas. | Mergad |
| 0.2 | Blob-lagren i miljökontrollen och Atlas (egen PR) mergas. | Mergad |
| 0.3 | Denna plan, [NEXT-AGENT](../NEXT-AGENT.md) och designguidens standardregel mergas. | Mergad |
| 0.4 | Jakob byter Claude-konto. Nästa session börjar i NEXT-AGENT och denna plan; minne, inställningar och plugins ligger kvar på datorn. | |

### Fas 1: stäng läckan och bruset

Godkänt av Jakob 2026-11-03 (miljöplanens fas 1); kommandona står där. Kräver Vercel-token och
`RENDER_API_KEY` ur `.env.local`.

| Steg | Innehåll | Kontroll |
| --- | --- | --- |
| 1.1 | Branchbyggen av i projektet `scoutgaming-preview` (`previewDeploymentsDisabled: true`). Till dess får varje främmande branchbygge projektets Preview-variabler, bland dem previewlagrets `BLOB_READ_WRITE_TOKEN`. | `GET /v9/projects/$PRJ` visar `true`; inga nya byggen från `kevin*` |
| 1.2 | Aliaset `croupier-k06-k07-staging.vercel.app` bort. | `curl -sI` ger Vercels 404 |
| 1.3 | `ELEVENLABS_API_KEY` bort ur preview-motorn. | Namnlistan saknar nyckeln |
| 1.4 | Previewlagrets token räknas som röjd. Preview parkeras, så den roteras inte, men lagret kopplas aldrig till något nytt. Produktionslagrets token har bara funnits i Production-scope och i spelmotorn på Render. | `node tools/check-environments.mjs --env-file .env.local` |

### Fas 2: nystart av produktdata

| Steg | Innehåll | Kontroll | Återgång |
| --- | --- | --- | --- |
| 2.1 Backup | Neon-snapshot av `croupier_game` (raderar inget). Hela `croupier-media-private` tankas hem till återställningsmappen med SHA-256-kvitto per objekt; lagrets token hämtas ur spelmotorns Render-miljö via API och skrivs bara till `.env.local`. | Kvittot utan avvikelser; antal objekt = lagrets | Ingen behövs |
| 2.2 Databas | Ny databas `scoutgaming_main` i projektet `croupier-production` med rollerna enligt [DATABASE-ROLES](../operations/DATABASE-ROLES.md); schema med `product-schema.sql`, spelmigreringarna och `node tools/check-migration-readiness.mjs --apply` som migratorn; bootstrap-Admin (`CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER/PASSWORD` vid första start, tas bort efteråt). | Readiness `ready: true`, `database: scoutgaming_main` | `DROP DATABASE` så länge inget pekar dit |
| 2.3 Lager | Nytt privat lager `scoutgaming-main-media` (`vercel blob store add --region arn1 --scope scoutgaming`). Registrets två publika objekt (`media/blob-index.json`: `cardback.png`, `ambience.mp3`) kopieras dit från det gamla lagret med hash-kontroll. | `blob-paths` i miljökontrollen grön mot nya lagret | Lagret tas bort så länge det är tomt |
| 2.4 Omkoppling | Kort fönster. Vercel Production: `CROUPIER_GAME_DATABASE_URL` (pooler, `_app`) och `BLOB_READ_WRITE_TOKEN`; Render `croupier-v3`: samma två, sedan deploy från `main`-head (tar också in #934). Johns demo och Jakobs speglade inloggningar försvinner tills de laddats upp eller skapats igen; Jakob har sagt ja. De gamla resurserna kopplas loss från projektet (Vercel Storage → Connected Projects) men raderas inte. | `/__cloud/version` = `main`-head, `/__cloud/health` ok, Admin-login via bootstrap, tom Admin, `node tools/check-environments.mjs --environment main` utan avvikelser (manifestet `tools/environments.json` och `docs/environment-variables.json` uppdateras i samma leverans), Atlas visar lagren | Byt tillbaka de fyra variablerna och deploya samma SHA; gammal data är orörd |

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
| 4.1 | PR 8, raderingsmodellen enligt [UI/UX-planen](UI-UX.md#33-raderingsmodell-pr-8-väntar-på-q7): Ta bort → konsekvensen visas → Ångra i 24 h → orefererat material raderas automatiskt efter fönstret. Kräver Q7; förval (b) om Jakob inte säger annat. |
| 4.2 | PR 3, 4a och 4c enligt [UI/UX-planen](UI-UX.md#4-pr-ordning). |
| 4.3 | Ordtvätt i tre lager: dokumenten i en mekanisk PR (cirka 500 av de 693 gamla orden ligger i `docs/`, mest `paket`, `rum`, `scen`, `mall`), Admin-UI via PR 3 och följande (regel R7), kodens identifierare (`lane`, `package`, `room`, `operator`) bara när modulen ändå rörs, med [ordlistan](../TERMINOLOGI.md) som karta. Ordlistans avsnitt om driftnamn krymper när de gamla namnen försvinner i fas 2 och 5. |

### Fas 5: säkerhet och avveckling

| Steg | Innehåll |
| --- | --- |
| 5.1 | CI:s `CROUPIER_GAME_DATABASE_URL` byts till läsrollen `scoutgaming_main_readonly` (finns från 2.2). Repot är publikt; inga plattformsnycklar som repository secrets ([AGENTS](../../AGENTS.md#molnverktyg)). |
| 5.2 | Beslut om privat repo enligt [övergångsplanen](../incidents/2026-10-31-clean-repository-plan.md). |
| 5.3 | Tidigast en vecka efter 2.4 utan återgång, med Jakobs ja per resurs: gamla previewprojektet, `croupier_staging`, `scoutgaming-preview-blob` och preview-motorn; `croupier_game` och `croupier-media-private` sist, efter att backupen i 2.1 verifierats. Ordlistans driftnamn och alla dokumentrader om de gamla namnen tas bort i samma leverans (`node tools/check-documentation.mjs`). |

## Jakob gör

- Svarar på Q7 (a eller b).
- Säger ja per steg i fas 2 och fas 5.
- Laddar upp själv i Admin, eller låter en agent göra det med recepten.
- Bedömer bild och video.
- Byter konto efter fas 0.

## Parkerat

- Preprod, dev och tre miljöer: [MILJOER](MILJOER.md). Återupptas när produktionen är ren och
  det finns skäl för en testyta utanför produktionen.
- Omdöpning av kodens identifierare som eget uppdrag.
- Kevins erbjudande att döpa om `jakob-export` eller städa `codex/kevin-*`: ingen åtgärd;
  brancherna är skyddade i policyn och rörs inte.
