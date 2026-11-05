# Spelbackend, regelkärna och spelklient

`services/game/` är spelbackendens samlade kod: regelkärna, sessioner, historik, saldo, delat bord, spelklient och talintegration. Render-tjänstens namn `croupier-v3` är en driftidentitet, inte ett påstående att all kod här är spelregler. Entrypunkten är [server.mjs](server.mjs); i drift kör den på Render `croupier-v3` bakom gatewayn i [ops/cloud](../../ops/cloud/README.md). Spelskalet finns i [apps/web](../../apps/web/README.md), talingressen i `apps/speech/` och Admin, partnerportal och lobby i [apps/studio](../../apps/studio/README.md).

| Del | Ansvar |
| --- | --- |
| [public/](public/README.md) | Spelklient, kortprojektion och appägda webbresurser |
| [storage/](storage/README.md) | PostgreSQL-pooler, läsarportar, publicerade presentationspaket och Blob-medieadaptrar |
| `games/roulette/` | Rouletteregler, kommandon, åtkomst och lagring |
| [shared-room/](shared-room/) | Delat bord: åtkomst, kanal, kommandon och kommandokontrakt, HTTP, WebSocket-uppgradering, ursprung, chatt, rummets presentation och rummets uppspelningsvillkor |
| [chat/](chat/) | Dealerchatt via OpenClaw, svarsström, registrerad chattkontext, Director-inställningar och transkribering |
| [speech/](speech/) | Talets transport: biljett-auth, strömrelä, workerbindning, Cartesia-/ElevenLabs-PCM-källor och den rörliga workerkanalen, samt den delade taljournalen (`postgres-speech-journal.mjs`) och `dealer-speech-*`. Genererat tal ligger i `speech/generated/` och rörligt tal och driftväljaren i `speech/moving/`. En av tre `ws`-konsumenter i motorn; `shared-room/shared-room-upgrade.mjs` (delade bordets WebSocket-uppgradering) och `speech/moving/moving-speech-runtime.mjs` laddar också `ws` via `createRequire`, så `ws` får inte tas bort ur motorns manifest när talet pensioneras. Tal är pausat; koden används oförändrad |
| [presentation/](presentation/) | Presentations-API, kapabiliteter, urval, filmad giv, partnerpresentation, komposition, nativeobservationer och den läsande genereringsytan |
| `games/secure-random.mjs`, `games/core-boundary.json` | Spelens slumpport (all spelavgörande slump via `packages/game-rng`, se [RNG](../../docs/games/RNG.md)) och kärnans gräns och `coreSha` (`tools/core-boundary.mjs`) |
| `games/blackjack/round.mjs`, `core.mjs` | Gemensamma handregler och ren regelkärna |
| `games/blackjack/table/` | Platser, kommandon, samtidighet och plånboks-/lagringsadaptrar kring kärnan |
| `games/blackjack/presentation/` | Översätter committade spelhändelser till presentation, stabila replikidentiteter, mottagning och rummets vila |
| `games/blackjack/native/` | Kvarvarande native-/provspelsadaptrar: `shoe-game.mjs`, `postgres-native-table.mjs`, `preview-table.mjs` |
| [access/](access/) | Administratörs-, provspels- och Studio-labbsessioner samt partnernyckel till bolag |
| [operators/](operators/) | Publika bolag, bolagets rum, förhandsvisning och utseende |
| [player/](player/) | Spelarhistorik, profil, spelarytan och inloggningssidans designtokens och temaskript (`player-page-assets.mjs`) |
| [studio/](studio/) | Motorns Admin-ytor: klippanpassning, spelkommandon, lobbymedia och Provspel |
| [http/](http/) | Spelstart, WebSocket-dispatcher och pensionerade publika vägar |
| `graceful-shutdown.mjs`, `moving-drift-diagnostics.mjs` | Ligger kvar i roten eftersom `ops/cloud` laddar dem direkt (avstängningsbudget och barnprocessens diagnostik) |

Blackjack har en gemensam handregelklass men ännu olika kommando- och lagringsadaptrar. Nativeadaptern behövs bland annat av Admins Provspel och sparade rundor; den får inte raderas enbart för att det delade bordet är påslaget. [Blackjackguiden](../../docs/games/blackjack/README.md) beskriver gränsen, testerna och villkoren för fortsatt avveckling.

`games/` är grupperad efter spel; den är inte en testmapp. Direkt under `services/game/` ligger bara `server.mjs`, manifesten och de två filer som `ops/cloud` laddar. Modulerna i funktionsmapparna behåller tills vidare sina tidigare basnamn, eftersom pre-commit (`tools/precommit-checks.mjs`) parar en ändrad fil med prov som har samma basnamn; kortare namn inom mapparna kan införas senare tillsammans med provens namn. En flytt tar med konsumenter, prov och dokumentankare. Se [testguiden](../../test/README.md) för skillnaden mellan samlade beteendeprov och komponentnära testfiler.

Spelarsessioner från den pensionerade BO-överlämningen (`bo:`) godtas inte längre; de kräver en ny inloggning. Aktuella konto-, lokala och partnerinloggningar behåller sina behörighetskontroller. [administrator-session.mjs](access/administrator-session.mjs) läser den aktuella administratörens signerade session för gemensam utloggning; den skapar inga spelarsessioner. Partnerportalens aktiva `lab_sessions` är en separat konsument och påverkas inte av denna avveckling.

Egen registrering (`POST /api/auth/player/register`, formuläret på `/player-login`) följer reglerna i [player-account-rules.mjs](public/player-account-rules.mjs) och har en timbudget per klientnät i [async-player-auth.mjs](storage/async-player-auth.mjs): 20 nya konton och 60 anrop per IPv4-adress eller IPv6-/64; i molnet läses adressen ur Vercels `x-vercel-forwarded-for` bakom signerad ingress, och en okänd adress delar en tiofaldig budget. Inloggning och spel räknas aldrig.

## Vad som får ändras

Spelkärnan bestämmer regler, slump, sko, kort och utfall. Presentation, navigation, sittperspektiv, insatsrutornas UI, rumspublicering och tal är andra ansvar och får förbättras eller ersättas. En befintlig adapter får också avvecklas när dess aktiva anrop har ersatts. Mappnamnet är inget ändringsförbud. Behörighet, atomisk bokföring och serverägda utfall ska fortfarande fungera efter ändringen.

TTS och GPU-arbete utförs utanför regelkärnan. Vissa taladaptrar delar fortfarande Render-process med spelet; en framtida tjänsteuppdelning kan isolera start- och driftfel utan att ändra blackjackreglerna. Jakob-2:s läppsynk är pausad enligt senaste beslut, oberoende av denna kodgräns.

## Delade paket

- `packages/studio-access`: auth- och rollpolicy.
- `packages/studio-registry`: register-, medie- och dokumentkontrakt; `packages/storage`: transaktionskärnor; `packages/operators`: regler för bolag (operatörer).
- `packages/presentation`: presentationskontrakt, uppspelning, urval och genererat tals serverkärnor.
- `packages/navigation`: navigationskontrakt; `packages/shared`: bland annat kommandosignering och den rena sko-regeln.
- `packages/director`: Director-kontrakt; game-adaptern `chat/director-settings.mjs` väljer miljöfiler och datarot.

Motorn importerar ingenting från `services/astrid-gpu-worker`; talreläets providerkällor, workerbindning och strömtransport ligger i [speech/](speech/) och `ws` är motorns eget låsta beroende. Astrid-mappen avvecklas separat.

Spelmotorn behåller sina pooler, miljöval och läsarportar. Blandning, kort, plånbok och utbetalningar ägs alltid här. Publika vägar (`/admin`, `/partner`, `/lobby`, `/play/blackjack`, `/play/roulette`, `/studio`), protokollvärdet `owner:web` och medie-ID:n med proveniens `web/public/` är stabila kontrakt.

## Drift och data

- Neon äger spel-, konto-, Admin- och publiceringsdata; Blob äger mediebytes. Motorn kör bara PostgreSQL (ingen variabel väljer databas), kör alltid med Neon som Studio-register och privat Blob (fast i koden, ingen variabel väljer dem) och har ingen SQLite- eller diskreserv; satt `CROUPIER_DATA_DIR` stoppar starten.
- Genererat tal kräver Neon-journal för GPU-sessioner, strömförfrågningar och fullfilsjobb; fullfilernas ljud och video går via den privata Blob-adaptern. Det finns ingen valbar diskjournal eller separat operatörs-QA-reservation. Isolerade prov använder samma journal med syntetiska SQL-/providerportar.
- `CROUPIER_STREAM_LANE=lissabon-stream-lane` är ett anslutnings-ID som `ops/cloud/config.mjs` sätter för spelprocessen; det är ingen panelpost. Lissabon-gästprofilerna är borttagna.
- Miljövariabler: [ENVIRONMENT-VARIABLES](../../docs/operations/ENVIRONMENT-VARIABLES.md#render-croupier-v3-spelmotorn). Deploy och kontroller: [RENDER-V3](../../ops/cloud/RENDER-V3.md). Driftkarta och schemaordning: [CLOUD-DELIVERY](../../docs/operations/CLOUD-DELIVERY.md). Backup och återgång: [ENVIRONMENT-RESTORATION](../../docs/operations/ENVIRONMENT-RESTORATION.md). Tekniska format: [PRESENTATION-RUNTIME](../../docs/media/PRESENTATION-RUNTIME.md).

## Köra och testa

- `services/game/package.json` och containern (`ops/cloud/Dockerfile.game`) pinnar samma Node enligt [versionsmatrisen](../../START-HERE.md#köra-och-testa). Installera med `npm ci` i `services/game`.
- Enda devDependency är `@electric-sql/pglite` (PostgreSQL i WASM) för modultester via `test/fixtures/pglite-pool.mjs`, som installerar schemat från `ops/neon-game/`. PGlite har en session och bevisar inte låsning mellan anslutningar; det gör CI:s PostgreSQL. Containern installerar med `--omit=dev`.
- Motorn över HTTP mot riktig PostgreSQL: `node tools/run-engine-qa.mjs --postgres-bin <bin>`; sviten `sh .githooks/pre-commit-full engine`.
- Produkten öppnas via den publicerade lobbyn (`node apps/studio/start.mjs --no-open` skriver adressen). Det finns ingen lokal serverstart av produkten.
