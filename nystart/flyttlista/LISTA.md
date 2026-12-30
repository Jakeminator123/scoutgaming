# Flyttlistan

Var varje fil som bärs över hamnar, och i vilket steg. Skriven av [flyttkoll.mjs](../flyttkoll.mjs) ur listorna i den här mappen; ändra där och kör om. Etapper och steg står i [MALBILD.md](../MALBILD.md) avsnitt 12. Den gamla filen läses med `git show 09a3002b:<sökväg>`.


## Etapp 3

| Dagens fil | Ny plats | Sätt | Not |
|---|---|---|---|
| `.cursorignore` | `.cursorignore` | bind om | Behåll raderna för .env, nycklar och .vercel, och stryk de gamla mapparna open-claw, services/openclaw, inbox och apps/admin/data. |
| `.gitattributes` | `.gitattributes` | bind om | Behåll LF för skript och .githooks/, och stryk raderna för media/. |
| `.github/workflows/foreign-branch-guard.yml` | `.github/workflows/foreign-branch-guard.yml` | skriv om | Checknamnet Foreign branch guard behålls exakt; regeln skrivs direkt i flödet, utan checkout och utan grenen preview. |
| `.gitignore` | `.gitignore` | bind om | Behåll raderna för .env, nycklar, beroenden och byggfiler, och stryk raderna för apps/, inbox/, services/openclaw och services/moving-gpu-worker. |
| `services/game/games/core-boundary.json` | `granser.json` | skriv om | Skrivs om till kärnans rader i granser.json; de fyra undantagen och roulette faller, och spelservern i etapp 4 steg 7 räknar coreSha på samma fillista. |
| `tools/environments.json` | `tjanster/DRIFT.md` | skriv om | Skrivs in i nystart/drift.md i stommens PR och flyttas till tjanster/DRIFT.md i etapp 8; Blob-lagret croupier-media-private saknas här och måste läggas till. |
| `vercel.json` | `vercel.json` | skriv om | Stommen har bara webb och realtidskanal och bygger bara main; /shared-room/* behåller 600 sekunder, och studion läggs till när den finns. |
| `test/games/core-boundary.mjs` | `verktyg/granser.test.ts` | bind om | Fallen med påhittat träd (rad 68-193) ger stommens prov per förbud; de två första, som läser den riktiga kärnan, skrivs mot nya mappen i etapp 4, steg 2. |
| `tools/core-boundary.mjs` | `verktyg/granser.ts`, `tjanster/spelserver` | bind om | Importläsaren (rad 108-206) tas in i stommen och lär sig .ts och import type; coreSha (rad 94-99) läser filer och hamnar i spelservern, i etapp 4 steg 7. |
| `tools/check-documentation.mjs` | `verktyg/repo.test.ts` | skriv om | Bara kravet att en relativ länk i Markdown leder till en fil; nystart/ undantas. |
| `tools/check-repo-limits.mjs` | `verktyg/repo.test.ts` | skriv om | Högst 1 MB per fil och inga medier i hela repot, även .glb, utan undantagslista. |
| `apps/admin/next.config.mjs` | `ytor/webb/next.config.ts` | skriv om | Miljöfiler följer aldrig med i bygget och agentRules är false; basePath, spårningslistor och webpack-inställningen klipps, och typkontrollen fäller ett importfel. |
| `apps/web/next.config.mjs` | `ytor/webb/next.config.ts` | bind om | Stommen tar säkerhetsrubrikerna, agentRules och outputFileTracingRoot; importen av admin-workspace-routes.mjs, omdirigeringarna och spårningen av runtime-ui klipps. |
| `apps/admin/package.json` | `ytor/webb/package.json`, `package.json` | skriv om | Stommen tar bara det den tomma sidan behöver, och övriga beroenden läggs till när koden kommer; Node 24.22.3 låses i roten. |
| `apps/web/package.json` | `ytor/webb/package.json` | skriv om | Skrivs ny i rotens workspace med en gemensam låsfil; bakningen, eslint och file-beroendet till server-transport följer inte med. |
| `apps/web/tsconfig.json` | `ytor/webb/tsconfig.json` | skriv om | Skrivs ny ovanpå rotens tsconfig.bas.json, strikt och utan allowJs. |

## Etapp 4, steg 1

| Dagens fil | Ny plats | Sätt | Not |
|---|---|---|---|
| `packages/storage/server/postgres-store.mjs` | `grund/databas` | skriv om | Kravet på TLS och tidsgränserna behålls; tabellistan och översättningen från SQLite (rad 8-12 och 33) stryks, och det globala låset (rad 112) faller först i steg 8 med de andra globala låsen. |
| `packages/storage/server/postgres-transaction-context.mjs` | `grund/databas` | flytta | Ett nästlat steg som misslyckas rullar tillbaka allt. |
| `packages/studio-registry/server/repository.mjs` | `grund/databas` | skriv om | Bara transaktionen (rad 60-107) är facit; låsen på rad 88-89 är kvar till steg 8. |
| `packages/studio-registry/server/storage-contract.mjs` | `grund/databas` | bind om | Bara säkra databasfel, kanonisk JSON, hash och kontroll av revision blir kvar; importerna på rad 1 och 4-6 och studions dokumentslag stryks. |
| `services/game/storage/pool-pressure.mjs` | `grund/databas` | flytta |  |
| `services/game/storage/postgres-store.mjs` | `grund/databas` | bind om | Rad 12 hämtar pg ur grund/databas eget paket, rad 18 slutar läsa product-schema.sql, och TLS-kontrollen och taket på åtta anslutningar överlever. |
| `ops/neon-game/migrations.mjs` | `grund/databas/installera.ts` | skriv om | Slås ihop med Studios migrations.mjs; planen läser utan att skriva, och en okänd version eller ändrad fil nekas. |
| `ops/neon-studio/migrations.mjs` | `grund/databas/installera.ts` | skriv om | Lås, egen transaktion per fil och version i samma transaktion behålls; importen av operator-audit-actions.mjs faller, eftersom grund/databas inte får läsa grund/bolag. |
| `tools/check-migration-readiness.mjs` | `grund/databas/installera.ts` | skriv om | Planen skriver inget, saknad version och rättighet namnges och körning kräver bekräftelse; utrullningen i steg 7 ska fråga samma kontroll. |
| `docs/operations/DATABASE-ROLES.md` | `grund/databas/LAS-MIG.md`, `grund/databas/roller` | skriv om | Rad 91-99 om lösenord blir text, och SQL för överlämningen till migratorn (rad 144-162) flyttas till rollfilen, där provet kör den. |
| `test/access/cloud-admin-bootstrap.mjs` | `grund/databas/prov` | bind om | Provas mot installera.ts i stället för motorns start: svagt lösenord nekas, hemligheten loggas aldrig och en andra körning ändrar inget konto. |
| `test/storage/database-roles.mjs` | `grund/databas/prov`, `spel/blackjack/prov` | bind om | Matrisen skrivs om till de nya rollerna och fallet på rad 524 vänds så att en okänd tabell är stängd; handen genom koordinatorn (rad 445) går till spel/blackjack/prov i steg 6. |
| `test/storage/pool-pressure.mjs` | `grund/databas/prov` | flytta | Adressen till pg pekas om från services/game/package.json. |
| `test/storage/postgres-persistence.mjs` | `grund/databas/prov`, `grund/planbok/prov` | bind om | Bara fallen på rad 30, 39 och 171 behålls; regeln om hela ören (rad 171) binds till plånboken i steg 3, där kravet på rad 318 om stängd spelare skrivs nytt. |
| `ops/neon-game/roles/01-roles.sql` | `grund/databas/roller` | skriv om | Sex roller i stället för tre, skapade med SQL utan medlemskap; ta med regeln ur 02-password.sql om aldrig klartextlösenord i SQL. |
| `ops/neon-game/roles/03-grants.sql` | `grund/databas/roller` | skriv om | En rad per tabell och roll enligt målbildens avsnitt 7; låsning kan kräva rätt på en enstaka kolumn. |
| `ops/neon-game/roles/matrix.mjs` | `grund/databas/roller` | skriv om | Jämförelsen mellan matrisen och databasens verkliga rättigheter ska överleva, med nya scheman och roller. |
| `ops/neon-game/roles/verify.sql` | `grund/databas/roller` | skriv om | Kontrollen av medlemskap, ägande och rättigheter skrivs om för sex roller och fem scheman. |
| `ops/neon-studio/roles/01-grants.sql` | `grund/databas/roller` | skriv om | Journal och låsta versioner kan bara läggas till (SELECT och INSERT, rad 66). |
| `ops/neon-studio/roles/02-worker-role.sql` | `grund/databas/roller` | skriv om | Blir rollen dealerworker, skapad med SQL utan medlemskap. |
| `ops/neon-studio/roles/03-worker-grants.sql` | `grund/databas/roller` | skriv om | Dealerworkern når aldrig konton, pengar eller spel; provet av nekad åtkomst skrivs nytt. |
| `ops/neon-game/006-player-profile.sql` | `grund/databas/schema` | skriv om | Visningsnamnet flyttar till identity.accounts, och gränserna för namn och språk är kvar i databasen. |
| `ops/neon-game/008-shared-wallet.sql` | `grund/databas/schema` | skriv om | Triggrarna följer med i sak, och en unik källnyckel stoppar dubbel in- och utbetalning; hela ören på saldo och journal väntar till steg 8. |
| `ops/neon-game/009-shared-blackjack.sql` | `grund/databas/schema` | skriv om | Nycklarna som gör omförsök ofarliga behålls; bordets två inställningstabeller ersätts av games och game_versions. |
| `ops/neon-game/010-presentation-receiver.sql` | `grund/databas/schema` | skriv om | Mottagarens tabell finns bara tills utkorgen tas bort i steg 8. |
| `ops/neon-game/014-player-operator.sql` | `grund/databas/schema` | skriv om | Spelarens bolag blir obligatoriskt och kan inte ändras; efterfyllningen faller. |
| `ops/neon-game/product-schema.sql` | `grund/databas/schema` | skriv om | Epoken höjs av databasen när roll eller lösenord ändras; solobord, chattminne, startlänkar och API-nycklar följer inte med. |
| `ops/neon-studio/005-operators.sql` | `grund/databas/schema` | skriv om | Unikt bolagsnamn i adressen och medlemskap med revision; egna roller och paket följer inte med. |
| `ops/neon-studio/025-studio-jobs.sql` | `grund/databas/schema` | skriv om | Statusreglerna och taket för försök går till studio.jobs; köns semantik provas nytt i etapp 6, steg 3. |
| `test/delivery/run-engine-qa.mjs` | `prov/databas` | bind om | Behåll att ett överhoppat prov räknas som fel (rad 42) och att databasprogram aldrig gissas (rad 62); stryk SQLite-kontrollen och rad 51 och 68. |
| `test/fixtures/database-url.mjs` | `prov/databas` | flytta | Provens databasadress får aldrig bära en riktig inloggning. |
| `test/fixtures/engine-qa.mjs` | `prov/databas`, `tjanster/spelserver/prov` | bind om | Steg 1 tar bara databasen per prov (rad 28-111); startEngine och engineBootFailure (rad 169 och 208) går till spelserverns prov i steg 7, Studio-delen (rad 113-167) klipps och ett prov utan databas blir rött. |
| `test/fixtures/pglite-pool.mjs` | `prov/databas` | bind om | Den egna schemalistan (rad 34-40) och tools/prepare-api-key-operator.mjs (rad 7) byts mot grundschemat genom installera.ts. |
| `test/fixtures/pglite-roles.mjs` | `prov/databas` | flytta | PostgreSQL själv prövar varje rolls rättigheter; adressen till pg pekas om från services/game/package.json. |
| `test/storage/pglite-pool.mjs` | `prov/databas` | bind om | Provar provdatabasen själv; spelarna får ett bolag, och account_epoch, shared_table_rooms och roulette_tables byts mot grundschemat. |
| `tools/run-engine-qa.mjs` | `prov/databas` | bind om | Provlistan läses ur mappar i stället för .githooks/pre-commit-full, version 16 blir 18, och noll filer eller ett överhoppat prov är fel. |
| `tools/run-shared-table-qa.mjs` | `prov/databas` | skriv om | Slås ihop med run-engine-qa; riggen får inte importera proven, som kommer i senare steg, och ska klara omstart och flera anslutningar. |
| `services/game/package.json` | `tjanster/spelserver/package.json`, `grund/databas/package.json` | bind om | pg går till grund/databas som öppnar poolen, ws stannar i spelservern, och volta, @vercel/blob och pglite klipps ur spelserverns paket. |

## Etapp 4, steg 2

| Dagens fil | Ny plats | Sätt | Not |
|---|---|---|---|
| `packages/game-rng/index.d.mts` | `grund/slump` | flytta | Typerna skrivs in i kvitto.ts och kalla.ts, och rouletteSpin stryks. |
| `packages/game-rng/index.mjs` | `grund/slump` | flytta | Delas: receiptOf, chainOf och verifyJournal till kvitto.ts och createRng till kalla.ts; rouletteSpin (rad 210) stryks. |
| `tools/rng-sample.mjs` | `grund/slump` | bind om | rouletteSpin stryks ur självtestet (rad 86), och hänvisningen pekas mot mappens LAS-MIG.md. |
| `services/game/games/secure-random.mjs` | `grund/slump/kalla.ts`, `grund/slump/kvitto.ts` | flytta | journaledDraw, RandomPortError och rngReceipt går till kvitto.ts utan process.env, och spärren mot frö i produktion (rad 42) följer kalla.ts. |
| `docs/games/RNG.md` | `grund/slump/LAS-MIG.md` | skriv om | Källa, skalning, kvitto och labbets körning med NIST STS och Dieharder ska överleva; solobord, roulette och partner-API stryks. |
| `test/games/rng/game-rng.mjs` | `grund/slump/prov` | flytta | Läser chiSquare ur tools/rng-sample.mjs (rad 10), som måste komma i samma steg. |
| `test/games/rng/rng-sample.mjs` | `grund/slump/prov` | flytta | Följer tools/rng-sample.mjs; anropet av verktyget pekas mot dess nya plats. |
| `test/fixtures/blackjack/deterministic-random.mjs` | `prov/fixtur`, `spel/blackjack/prov` | flytta | deterministicRandom går till prov/fixtur, men capacityShoeFixture (rad 41) läser Round och delas ut till spel/blackjack/prov, så att fixturen inte drar in spelkärnan. |
| `test/fixtures/game-random.mjs` | `prov/fixtur` | flytta | Läser grund/slump; den förutsägbara slumpen finns bara i prov. |
| `services/game/games/blackjack/core.mjs` | `spel/blackjack/karna/regler.ts` | flytta | Importen av slumpen på rad 10 pekas mot grund/slump/kvitto.ts, och samma frö ska ge samma runda som i facit. |
| `services/game/games/blackjack/round.mjs` | `spel/blackjack/karna/runda.ts` | flytta |  |
| `packages/shared/blackjack-shoe-rules.mjs` | `spel/blackjack/karna/sko.ts` | flytta | JSON-texten av SHOE_RULES måste vara byte för byte densamma, annars går gamla skobevis inte att räkna om. |
| `services/game/games/blackjack/shoe-proof.mjs` | `spel/blackjack/karna/skobevis.ts`, `grund/slump/kvitto.ts` | flytta | digest på rad 9 flyttas till kvitto.ts, eftersom revisionskedjan i grund/spelbord också läser den; nycklarnas ordning får inte ändras. |
| `apps/admin/lib/rooms/room-limit-profiles.d.mts` | `spel/blackjack/kontrakt` | flytta | Går upp i den nya TypeScript-filen. |
| `apps/admin/lib/rooms/room-limit-profiles.mjs` | `spel/blackjack/kontrakt` | flytta | Importen pekas mot granser.ts; nivåerna läses ur motorns gränser och kopieras aldrig. |
| `packages/presentation/contracts/room-game-config.mjs` | `spel/blackjack/kontrakt/granser.ts`, `spel/blackjack/kontrakt/tider.ts` | bind om | Bara rad 1-14 följer med; lead_ms och card_ms saknas i filen. De fick provtal i etapp 4 och räknade tal i 5.1 F8. |
| `test/blackjack/blackjack-core.mjs` | `spel/blackjack/prov` | flytta | Bara importerna ändras. |
| `test/blackjack/blackjack-sidebets.mjs` | `spel/blackjack/prov` | flytta | Läser gränserna ur kontrakt/granser.ts, som kommer i samma steg. |
| `test/blackjack/fuzz-blackjack.mjs` | `spel/blackjack/prov` | bind om | Byt NativeRound (rad 17) mot kärnans funktioner och en liten plånboksmodell; behåll frö och 3 000 rundor. |
| `test/blackjack/split-rules.mjs` | `spel/blackjack/prov` | bind om | Byt NativeRound (rad 37) mot Round och gör kontrollerna till vanliga test(). |
| `test/fixtures/blackjack/behavior.mjs` | `spel/blackjack/prov` | flytta | Ligger bredvid sin enda läsare, provet av spelkärnan. |
| `test/fixtures/blackjack/regression.json` | `spel/blackjack/prov` | flytta | Facit för regler och pengar behålls ordagrant; filen är liten JSON och ligger utanför innehall/. |
| `test/fixtures/blackjack/reserve-policy.json` | `spel/blackjack/prov` | flytta | Facit för skons reserv behålls ordagrant. |
| `test/games/rng-integration.mjs` | `spel/blackjack/prov` | bind om | Stryk solobord och roulette (rad 12-14); fallet på rad 148 läser koordinatorn och revisionskedjan och tas in i steg 6. |

## Etapp 4, steg 3

| Dagens fil | Ny plats | Sätt | Not |
|---|---|---|---|
| `apps/admin/lib/partner-game-readout.mjs` | `grund/planbok` | bind om | Beloppen läses ur settlements per bolag och valuta; readPublishedRoomSettings (rad 142-158) stryks, eftersom planboken inte får läsa publiceringen. |
| `packages/storage/server/player-administration.mjs` | `grund/planbok`, `grund/databas`, `grund/konton` | skriv om | Skapa och spärra blir databasfunktioner och ett stängt konto öppnas aldrig igen (rad 26); lösenordsbytet (rad 41-57) skriver kontots tabell och går till grund/konton i steg 4. |
| `packages/storage/server/player-operator.mjs` | `grund/planbok`, `grund/databas` | skriv om | En spelare hör till exakt ett bolag, nu som obligatorisk främmande nyckel; stödet för rader utan bolag stryks. |
| `services/game/games/blackjack/table/postgres-wallet.mjs` | `grund/planbok` | bind om | Rad 2 byts mot egna feltyper i grund/planbok, och ett prov per nekat fall visar att koordinatorn känner igen dem. |
| `services/game/player/player-history.mjs` | `grund/planbok` | bind om | readGame och currentRound från solobordet (rad 6-9) tas bort eller läses ur det delade bordet utifrån, och interna id:n lämnas aldrig ut. |
| `services/game/storage/async-player-results.mjs` | `grund/planbok` | skriv om | Läser settlements i hela ören, och olika valutor läggs aldrig ihop. |
| `services/game/studio/studio-game-commands.mjs` | `grund/planbok`, `grund/databas` | skriv om | Blir databasfunktionen som spärrar en spelare; en stängd spelare öppnas aldrig igen, och pågående sessioner slutar gälla. |
| `apps/admin/test/operators/partner-game-readout.test.mjs` | `grund/planbok/prov` | bind om | Bara bolagets egna spel räknas och valutor läggs aldrig ihop; källan blir settlements, och fallen om journalens golv (rad 86, 127) skrivs om. |
| `test/access/player-history.mjs` | `grund/planbok/prov` | bind om | Byt solobordets rader (rad 36-40) mot rader i settlements. |
| `test/access/player-results.mjs` | `grund/planbok/prov` | bind om | Fallet på rad 69 spelar genom koordinatorn och byts mot rader i settlements ur fixturen; stryk talet på rad 139 och 155. |
| `test/fixtures/shared-wallet-sql-checks.mjs` | `grund/planbok/prov` | bind om | Görs om till vanliga test() mot players och ledger, valutabytet på rad 101 blir ett nekat byte, och LockSetExceeded (rad 4) får inte hämtas ur grund/spelbord. |
| `test/rooms/studio-game-commands.mjs` | `grund/planbok/prov` | bind om | De signerade kommandona ersätts av databasfunktioner; kvar är att en omspelning aldrig krediterar två gånger och att ett avbrott rullas tillbaka helt. |

## Etapp 4, steg 4

| Dagens fil | Ny plats | Sätt | Not |
|---|---|---|---|
| `apps/admin/lib/deletion-contract.mjs` | `grund/bolag` | flytta | Läses av borttagning av både bolag och spel, och grund/publicering får läsa grund/bolag men inte tvärtom. |
| `apps/admin/lib/operator-accounts.mjs` | `grund/bolag` | bind om | SQL mot users och tokens (rad 27-42 och 139-148) går genom funktioner i grund/konton, som äger tabellerna; provet av spelarkonton (rad 123) och bromsen för inbjudningar läggs i databasen. |
| `apps/admin/lib/operator-admin-api.mjs` | `grund/bolag` | bind om | openWritableOperatorStore (rad 9) och workspaceSurfacePath (rad 10) byts mot bolagslagringen och en adress som argument; den sista administratören kan inte tas bort och mejl går efter commit. |
| `apps/admin/lib/operator-audit-context.mjs` | `grund/bolag` | bind om | Aktörens id ska alltid vara kontots uuid (rad 12), och chef och utvecklare får inte märkas som partner (rad 13-14). |
| `apps/admin/lib/partner-team-api.mjs` | `grund/bolag` | bind om | Stryk operator-journal.mjs (rad 13); behörigheten prövas igen under bolagets lås och den sista administratören skyddas. |
| `apps/admin/lib/partner-workspace-access.mjs` | `grund/bolag` | bind om | Rättigheterna blir de två fasta rollernas och validateStudioScope (rad 5) utgår; ingen kan ändra sin egen roll. |
| `packages/navigation/operator-entry.mjs` | `grund/bolag` | flytta | Fler än ett bolag i adressen, eller ett ogiltigt namn, ger aldrig ett förval. |
| `packages/navigation/operator-slug.mjs` | `grund/bolag` | flytta | Listan över upptagna namn (rad 8-25) görs om för de nya adresserna och prövas mot webbens verkliga sidor i etapp 5. |
| `packages/operators/server/operator-audit-actions.mjs` | `grund/bolag` | skriv om | Den slutna listan över åtgärder behålls men binds till tabellen journal i stället för till migreringarna 006, 022 och 028. |
| `packages/operators/server/operator-store.mjs` | `grund/bolag`, `grund/publicering` | skriv om | Bolag, medlemmar och journal hör hit; spel och spelversion skrivs i grund/publicering i steg 5, och bolag får inte läsa publicering. |
| `packages/studio-access/server/partner-access-policy.mjs` | `grund/bolag` | bind om | Tabellen med egna roller ersätts av admin och member; kartan över vyernas behörighet (rad 35-38) måste gå att läsa utan databas. |
| `apps/admin/test/access/partner-permission-matrix.test.mjs` | `grund/bolag/prov`, `ytor/webb/prov` | bind om | Behörighetskartan och nej till fel bolag tas här; menyn och vyerna (rad 200, 214) väntar till etapp 5 steg 3 och spelens skrivvägar (rad 280) till steg 5. |
| `apps/admin/test/access/partner-session.test.mjs` | `grund/bolag/prov`, `grund/konton/prov`, `grund/publicering/prov` | bind om | Kakorna och utloggningen (rad 154-221) går till grund/konton, och kraven på publicering (rad 639, 665, 696, 702) till steg 5; frysta paket och utseende stryks. |
| `apps/admin/test/access/partner-set-password.test.mjs` | `grund/bolag/prov`, `grund/konton/prov` | bind om | Att länken gäller en gång hör till grund/konton, men provet på rad 163 aktiverar också medlemskap i grund/bolag; sidprovet (rad 272) blir webbläsarprov i etapp 5 steg 2. |
| `apps/admin/test/navigation/workspace-surfaces.test.mjs` | `grund/bolag/prov` | bind om | Varje vy för bolaget har den behörighet servern kontrollerar (rad 25); gamla adresser (rad 33) och /control (rad 88) stryks. |
| `apps/admin/test/operators/operator-admin-api.test.mjs` | `grund/bolag/prov` | bind om | Sista administratören kan inte tas bort och en gammal revision ger 409; körs på provdatabasen med de två fasta rollerna. |
| `apps/admin/test/operators/operator-audit.test.mjs` | `grund/bolag/prov` | bind om | Journalraden skrivs i samma transaktion eller så ändras inget; urvalet av publiceringar (rad 96, 99) väntar till steg 5. |
| `apps/admin/test/operators/partner-admin-workspace.test.mjs` | `grund/bolag/prov`, `grund/publicering/prov`, `ytor/webb/prov` | bind om | Scouts administratör står med sin riktiga identitet i journalen; utkasten (rad 310, 343) väntar till steg 5 och sidans läsning (rad 113, 365) till etapp 5 steg 3. |
| `apps/admin/test/operators/partner-team-api.test.mjs` | `grund/bolag/prov` | bind om | Den sista administratören skyddas och ett journalfel rullar tillbaka allt; publiceringshistoriken (rad 420) väntar till steg 5. |
| `test/access/partner-access-policy.mjs` | `grund/bolag/prov` | flytta | De fall som skapar egna roller byts mot de två fasta rollerna admin och member. |
| `test/operators/partner-team-postgres.mjs` | `grund/bolag/prov` | bind om | Filen har bara ett test() som hoppas över utan rigg (rad 247); körs i den nya provdatabasen med två samtidiga ändringar. |
| `apps/admin/lib/partner-session.mjs` | `grund/konton`, `grund/bolag` | skriv om | Sessionen går till konton och medlemskap med omläsning under lås till bolag; ruttdelen från rad 773, som läser partner-data och partner-table-api, blir rutter i ytor/webb. |
| `apps/admin/lib/studio-admin-accounts.d.mts` | `grund/konton` | bind om | Typfilen utgår när koden blir TypeScript; den följer studio-admin-accounts.mjs. |
| `apps/admin/lib/studio-admin-accounts.mjs` | `grund/konton` | bind om | Klipp API-nycklarna (rad 12-67 och 113-165); en inbjudan krockar aldrig med ett spelarkonto, och länken mejlas efter commit. |
| `apps/admin/lib/studio-admin-api.d.mts` | `grund/konton` | skriv om | Typfilen utgår när koden blir TypeScript; den följer studio-admin-api.mjs. |
| `apps/admin/lib/studio-admin-api.mjs` | `grund/konton` | skriv om | Blir kraven på skyddad(): minsta roll, sessionen omläst i samma transaktion som skrivningen, mejl efter commit och inget inre fel i svaret; ruttabellen skrivs inte igen. |
| `apps/admin/lib/studio-admin-contract.d.mts` | `grund/konton` | skriv om | Typfilen utgår när koden blir TypeScript; den följer studio-admin-contract.mjs. |
| `apps/admin/lib/studio-admin-contract.mjs` | `grund/konton` | skriv om | Listan över vägar ersätts av rutterna själva; kvar blir att varje rutt anger sina tillåtna sökfrågor och att skyddad() avvisar allt annat. |
| `apps/admin/lib/studio-error-log.mjs` | `grund/konton` | flytta | Läggs bredvid skyddad(), som alla rutter går genom; loggen visar aldrig databasadresser, e-post, nycklar eller anropets innehåll. |
| `apps/admin/lib/studio-native-auth-actions.d.mts` | `grund/konton` | bind om | Typfilen utgår när koden blir TypeScript; den följer studio-native-auth-actions.mjs. |
| `apps/admin/lib/studio-native-auth-actions.mjs` | `grund/konton` | bind om | studioLoginReturnTo (rad 8 och 154) stryks, eftersom ytan prövar returadressen; försöken (rad 49-77) blir login_attempts och kakan (rad 166-174) en rad i sessions. |
| `apps/admin/lib/studio-native-mail.mjs` | `grund/konton` | bind om | Rollerna och lösenordsadresserna på rad 58-60 byts, annars får bolagets konton aldrig något mejl. |
| `apps/admin/lib/studio-native-request.d.mts` | `grund/konton` | bind om | Typfilen utgår när koden blir TypeScript; den följer studio-native-request.mjs. |
| `apps/admin/lib/studio-native-request.mjs` | `grund/konton` | bind om | Sidlistorna på rad 3-4 och sökfrågorna på rad 1-2 blir argument, eftersom grund inte får läsa ytor; fel värd och fel ursprung avvisas före sessionen. |
| `apps/admin/lib/studio-native-runtime.d.mts` | `grund/konton`, `grund/databas` | skriv om | Typfilen utgår när koden blir TypeScript; den upplöses med studio-native-runtime.mjs. |
| `apps/admin/lib/studio-native-runtime.mjs` | `grund/konton`, `grund/databas` | skriv om | Upplöses; kvar är att starten är lat och delas, att schemats nummer prövas i databasen före trafik och att fel loggas utan hemligheter. |
| `packages/studio-access/account-role.mjs` | `grund/konton` | skriv om | Rollerna blir de som står i accounts.role, och en okänd roll ger ingenting. |
| `packages/studio-access/display-name.mjs` | `grund/konton` | flytta |  |
| `packages/studio-access/server/account-credentials.mjs` | `grund/konton` | bind om | Ett namn som passar två konton nekas; tabellerna byts mot accounts och account_logins. |
| `packages/studio-access/server/bo-auth-epoch.mjs` | `grund/konton` | skriv om | En höjd epok stänger kontots alla sessioner direkt. |
| `packages/studio-access/server/craig-identity.mjs` | `grund/konton` | skriv om | Lösenord jämförs i konstant tid, och ett konto vars inbjudan inte är klar loggar aldrig in. |
| `packages/studio-access/studio-access-policy.d.mts` | `grund/konton` | skriv om | Går upp i TypeScript-filen för policyn. |
| `packages/studio-access/studio-access-policy.mjs` | `grund/konton` | skriv om | En okänd åtgärd nekas alltid; åtgärder för API-nycklar, material, OpenClaw och room-release stryks. |
| `packages/studio-access/studio-native-auth.d.mts` | `grund/konton` | skriv om | Går upp i TypeScript-filen för sessionen. |
| `packages/studio-access/studio-native-auth.mjs` | `grund/konton` | skriv om | En session är en rad i sessions, och rollen läses ur databasen vid varje anrop. |
| `packages/studio-access/studio-scope.mjs` | `grund/konton`, `grund/databas` | skriv om | Bara felklassen med säkra koder blir kvar, och den behövs i grund/databas redan i steg 1. |
| `services/game/player/player-profile.mjs` | `grund/konton` | bind om | readChatDisplayName klipps; visningsnamnet går till accounts, men språket ligger i play.players, där webben inte får skriva. |
| `services/game/player/player-surface.mjs` | `grund/konton` | bind om | Grenen för gäst (rad 13-16) klipps, och bolagslistan skickas in som i dag, eftersom konton inte får läsa publicering. |
| `services/game/public/player-account-rules.mjs` | `grund/konton` | flytta | Måste gå att nå genom en egen ren dörr i paketet, eftersom inloggningssidan i webbläsaren använder samma regler som servern. |
| `services/game/storage/async-player-auth.mjs` | `grund/konton` | bind om | Partnernyckeln, Scoutkopplingen och importerna av bolag och spelarens bolag (rad 5-6) klipps, och försökstaket (rad 67 och 79) flyttas till databasen. |
| `services/game/storage/shared-command-auth.mjs` | `grund/konton` | skriv om | Låsordningen och omläsningen under lås är facit, och nyckelgrenen (rad 61-76) och importen av bolag (rad 3) skrivs inte igen. |
| `apps/admin/test/access/studio-access-policy.test.mjs` | `grund/konton/prov` | bind om | Behåll rad 34, 53 och 65: en okänd eller ny roll får ingenting; rollistan skrivs efter chef och utvecklare. |
| `apps/admin/test/access/studio-native-auth.test.mjs` | `grund/konton/prov` | bind om | Roll, status, lösenord och epok läses om vid varje anrop och ett databasfel nekar; bo_jwt och signer utgår när en session är en rad. |
| `apps/admin/test/access/studio-native-credentials.test.mjs` | `grund/konton/prov` | bind om | Körs på provdatabasen; den signerade vägen till Render (rad 132) stryks och två samtidiga borttagningar lämnar alltid en administratör (rad 147). |
| `apps/admin/test/access/studio-native-mail.test.mjs` | `grund/konton/prov` | flytta | Ett osäkert utskick skickas aldrig om av sig självt; namnen på nivåerna (rad 52) byts till de nya rollerna. |
| `apps/admin/test/access/studio-native-request.test.mjs` | `grund/konton/prov` | bind om | Behåll eget ursprung, rätt värd och färsk behörighet (rad 84, 153, 166); stryk Forge, versioner och arkiv (rad 187-304, 362). |
| `apps/admin/test/admin/studio-admin-api.test.mjs` | `grund/konton/prov` | bind om | Blir provet av skyddad(): rollen, ursprunget och en session som prövas igen under låset; förmågor och banor (rad 234, 272) stryks. |
| `apps/admin/test/admin/studio-admin-contract.test.mjs` | `grund/konton/prov` | bind om | Provar här att en okänd väg nekas och att varje post har en roll; listan med verkliga adresser fylls på när rutterna kommer i etapp 5. |
| `apps/admin/test/storage/studio-native-runtime.test.mjs` | `grund/konton/prov`, `grund/databas/prov`, `ytor/webb/prov` | bind om | Behåll rad 62, 101, 139 och 174-221: utan inställd databas blir svaret 503; provet av inställningarna går till webbens miljo.ts och schemats nummer till grund/databas. |
| `test/access/account-credentials.mjs` | `grund/konton/prov` | bind om | Behåll fallen på rad 54 och 71 och att ett lösenordsbyte stänger just det kontots sessioner; stryk administrator-session, bo_jwt och överlämningarna. |
| `test/access/craig-login.mjs` | `grund/konton/prov` | skriv om | Skrivs som nya test(): samma svar för fel lösenord och konto utan lösenord, och bytt lösenord eller raderat konto stänger sessionen direkt. |
| `test/access/player-auth-limiter.mjs` | `grund/konton/prov` | bind om | Byt craigIdentity och users mot accounts; namn och e-post för samma konto delar tak och andra konton spärras inte. |
| `test/access/player-auth.mjs` | `grund/konton/prov` | bind om | Filen saknar test() och får det; stryk raderna om partnersessioner. |
| `test/access/player-password.mjs` | `grund/konton/prov` | bind om | Lösenordet hör till kontot; att saldo och runda är orörda läses med SQL i provet, eftersom konton inte får läsa planbok. |
| `test/access/player-profile-api.mjs` | `grund/konton/prov` | bind om | Byt statement-db.mjs mot provdatabasen; 401 utan session, 422 för fel värde och nej för främmande ursprung ska överleva. |
| `test/access/player-registration.mjs` | `grund/konton/prov`, `grund/ingress/prov`, `ytor/webb/prov` | bind om | Delas: rad 140 om den signerade adressen följer ingressen i steg 7, och rad 191-252 om inloggningssidan följer webben i etapp 5, steg 2. |
| `test/access/player-signup.mjs` | `grund/konton/prov` | bind om | Stryk fallet på rad 48 med player-ui-build.mjs och frågan mot craig_player_links på rad 37. |
| `test/access/studio-admin-accounts.mjs` | `grund/konton/prov` | bind om | Behåll inbjudan på rad 46-102 och prova funktionerna direkt; stryk partner- och demonycklarna och delegeringen till Render på rad 243. |
| `test/access/studio-native-auth-actions.mjs` | `grund/konton/prov` | bind om | Kör inte längre genom studio-native-runtime.mjs, som löses upp; stryk överlämningsfallen på rad 188 och 224. |
| `test/rooms/shared-command-auth.mjs` | `grund/konton/prov` | bind om | Stryk partnernycklar och överlämningar på rad 106, 171, 255 och 265; en återkallad session får aldrig ge ett kommando. |
| `apps/admin/lib/studio-admin-data.d.mts` | `grund/planbok`, `grund/konton` | skriv om | Typfilen utgår när koden blir TypeScript; den följer studio-admin-data.mjs. |
| `apps/admin/lib/studio-admin-data.mjs` | `grund/planbok`, `grund/konton` | skriv om | Spelarlista och pengarörelser går till planbok; rollbyte och borttagning av konton (rad 168-191) går till konton, med kravet att ingen tar bort sig själv eller den sista administratören. |
| `apps/admin/test/admin/studio-admin-data.test.mjs` | `grund/planbok/prov`, `grund/konton/prov` | bind om | Spelarlista och pengajournal (rad 146, 220) hör till grund/planbok, egen ändring och ogiltig roll (rad 136) till grund/konton; banor och dealrar stryks. |

## Etapp 4, steg 5

| Dagens fil | Ny plats | Sätt | Not |
|---|---|---|---|
| `packages/shared/studio-error.mjs` | `grund/filer` | flytta | Bara filernas två moduler läser den, och felet bär en status men aldrig lagringens egen text. |
| `packages/studio-registry/server/blob-reader.mjs` | `grund/filer` | bind om | En fil lämnas bara ut om storlek och sha256 stämmer. |
| `packages/studio-registry/server/private-media-contract.mjs` | `grund/filer` | bind om | Nya sökvägar per innehållsslag i Blob, och importen av dealer-identity (rad 2) stryks. |
| `packages/studio-registry/server/private-media-revalidation.mjs` | `grund/filer` | flytta | Den som anropar prövar behörigheten först, och fel sparas aldrig i cache. |
| `apps/admin/test/media/registry/cloud-media-store.test.mjs` | `grund/filer/prov` | bind om | En privat fil lämnas bara ut när sha256 stämmer; importera koden direkt ur grund/filer, stryk den publika medielistan och lägg till GLB. |
| `apps/admin/test/media/registry/private-media-check.test.mjs` | `grund/filer/prov` | flytta | De påhittade mp4-filerna i fixturen byts mot en filtyp som finns kvar. |
| `test/media/private-media-revalidation.mjs` | `grund/filer/prov` | flytta | En privat fil återanvänds bara när innehållet är kontrollerat. |
| `apps/admin/lib/design-preview-catalog.mjs` | `grund/publicering` | skriv om | Bara chefens lista över bolag och spel är facit: samma prövning av om spelet går att spela som vid spelstart, och borttagna bolag syns inte; sidan kommer i etapp 5, steg 3. |
| `apps/admin/lib/partner-assignment.mjs` | `grund/publicering` | skriv om | Bolaget väljer bara scener det har fått och valet prövas igen vid publicering; gränserna (rad 14) skickas in från ytan, eftersom grund inte får läsa spel. |
| `apps/admin/lib/partner-table-api.mjs` | `grund/publicering`, `ytor/webb/app/spelbolag` | skriv om | Bolaget öppnar och pausar egna spel men häver aldrig chefens paus; gränserna (rad 13) skickas in, inställningarna läses ur spelversionen, och ytans del kommer i etapp 5, steg 3. |
| `apps/admin/lib/permanent-deletion-api.mjs` | `grund/publicering`, `grund/bolag` | skriv om | Kravet U7: förkontroll med kvitto, samma läge och namnet inskrivet; borttagning av spel hör till publicering och av bolag till bolag, och planen för scener stryks. |
| `apps/admin/lib/resource-lifecycle-api.mjs` | `grund/publicering` | skriv om | Bara setRoomState (rad 102) och låset per bolag är facit; chefen öppnar, pausar och tar bort men ändrar aldrig bolagets val. |
| `apps/admin/lib/rooms/presentation-room-api.mjs` | `grund/publicering` | skriv om | Bara rad 55-75 och 392-420 är facit: samma nyckel ger ett spel, annat innehåll ger 409, ett borttaget spels nyckel återanvänds inte och bolagslåset tas först. |
| `apps/admin/lib/rooms/room-game-config-api.mjs` | `grund/publicering` | skriv om | Rätt bolag, läst revision och journalrad i samma transaktion; gränserna ur speltypens kontrakt skickas in av ytan, och Admins skrivväg tas bort. |
| `packages/navigation/game-entry.mjs` | `grund/publicering`, `ytor/webb` | bind om | Spellistan och prövningen av adressens värden läggs här som ren kod; omdirigeringen till lobby och inloggning (rad 99-107) går till ytor/webb i etapp 5, steg 2, så att importen av player-lobby försvinner. |
| `packages/navigation/table-address.mjs` | `grund/publicering` | flytta | Bolag, speltyp och bordsnamn läses ordagrant, och en ogiltig del ger inget svar. |
| `packages/operators/server/operator-portal-store.mjs` | `grund/publicering` | skriv om | Bara spelbordets adress blir kvar: unik per bolag, och ett gammalt namn hålls reserverat; logga, accentfärg och inbäddning stryks. |
| `packages/operators/server/public-rooms.mjs` | `grund/publicering` | skriv om | Lobbyn visar bara aktiva bolags öppna spel; alla importer ur packages/presentation byts, också de fem dynamiska (rad 103-104). |
| `packages/presentation/contracts/game-lane-id.mjs` | `grund/publicering` | skriv om | Blir regeln för spelets adress i games.address: fast form, högst 64 tecken och reserverade namn nekas före databasen. |
| `packages/presentation/contracts/operator-rooms-contract.mjs` | `grund/publicering` | skriv om | Lobbyn får aldrig utkast eller privata adresser; formen ska vara ren kod med egen dörr, eftersom webbläsaren läser den. |
| `packages/presentation/contracts/presentation-room.mjs` | `grund/publicering` | skriv om | Fälten blir kolumner i games med lägena draft, live, paused och removed; spelets adress byggs på ett enda ställe. |
| `packages/presentation/server/game-entry-selector.mjs` | `grund/publicering` | skriv om | Bara rad 43-63 är facit: allt okänt, avstängt eller stängt ger samma 404, och ett lagringsfel ger 503. |
| `packages/presentation/server/room-game-publication.mjs` | `grund/publicering` | skriv om | Bara rad 163-169, 181-185 och 226-238 är facit: pekaren flyttas bara från förväntad version, annars 409, och gränserna skickas in av ytan. |
| `packages/shared/table-address-name.mjs` | `grund/publicering` | flytta | Samma form ska gälla i kod och i databasens spärr. |
| `services/game/operators/public-operator-rooms.mjs` | `grund/publicering` | bind om | publicLayers (rad 10-13) klipps, och okänt bolag ger 404 medan lagringsfel ger 503. |
| `services/game/operators/public-operators.mjs` | `grund/publicering` | bind om | Demobolagen (rad 2 och 19) klipps, och utan databas nekas läsningen. |
| `services/game/operators/table-address-api.mjs` | `grund/publicering` | skriv om | Slår upp games.address utan att läsa packages/navigation/game-entry.mjs, och alla sätt att saknas ger samma 404. |
| `apps/admin/test/operators/partner-table-actions.test.mjs` | `grund/publicering/prov` | bind om | Bolaget öppnar aldrig en paus som Scout har satt, och rollen läses om under låset; dealer, utseende och migrering 022 stryks. |
| `apps/admin/test/rooms/room-lifecycle.test.mjs` | `grund/publicering/prov` | bind om | Behåll rad 87, 106, 121, 127 och 142 om paus, fel bolag och återrullning; chefens förbud att ändra bolagets val är ett nytt prov. |
| `test/fixtures/room-game-config-sql-checks.mjs` | `grund/publicering/prov`, `spel/blackjack/prov` | skriv om | Två samtidiga publiceringar ger en vinnare (rad 131-132) skrivs i steg 5; att rundan behåller sin version (rad 148-165) och skobeviset (rad 251-272) skrivs i spel/blackjack/prov i steg 6. |
| `test/operators/operator-portal-postgres.mjs` | `grund/publicering/prov` | bind om | Behåll adressfallen (rad 115-172, 236 och 263) på grundschemat; stryk logga, accentfärg och migrering 028. |
| `test/operators/public-operators.mjs` | `grund/publicering/prov` | bind om | Byt portrait-room-entry.mjs (rad 5) mot den neutrala fixturen. |
| `test/operators/table-address-api.mjs` | `grund/publicering/prov`, `grund/ingress/prov` | bind om | Behåll samma 404 och inga främmande mål; fallen genom motorn och ingressen (rad 186 och 207) hör till steg 7, och rad 144 stryks. |
| `test/operators/table-address-postgres.mjs` | `grund/publicering/prov` | bind om | Adressen läses ur spelets rad; fallet om saknad migrering 028 på rad 122 stryks. |

## Etapp 4, steg 6

| Dagens fil | Ny plats | Sätt | Not |
|---|---|---|---|
| `apps/admin/lib/shared-table-proof-readout.mjs` | `grund/spelbord`, `spel/blackjack/spelbord`, `tjanster/spelserver` | skriv om | Läsningen stannar i grund/spelbord, prövningen (traceRounds och project, rad 15-107) går till speltypen och rutten till spelservern, som finns först i steg 7. |
| `services/game/games/blackjack/presentation/postgres-receiver.mjs` | `grund/spelbord` | bind om | Får översättaren ur outbox-presentation.mjs som argument i stället för import, och tas bort med utkorgen i steg 8. |
| `services/game/games/blackjack/table/audit-chain.mjs` | `grund/spelbord`, `spel/blackjack/spelbord/skoavslut.ts` | bind om | shoeClosingEvidence (rad 32) och SHOE_RESERVE_POLICY (rad 6) går till skoavslut.ts, digest läses ur kvitto.ts, och ett prov visar samma hash som den gamla koden. |
| `services/game/games/blackjack/table/ports.mjs` | `grund/spelbord`, `grund/planbok` | flytta | WalletDenied och ledgerKey tas ut redan i steg 3 till grund/planbok, och resten kommer i steg 6. |
| `services/game/games/blackjack/table/postgres-runtime.mjs` | `grund/spelbord` | bind om | Koordinatorn som förval (rad 2 och 57) tas bort och skickas in av spelservern, eftersom grund inte får läsa spel. |
| `services/game/games/blackjack/table/postgres-store.mjs` | `grund/spelbord`, `spel/blackjack/spelbord` | bind om | Bara urvalet på rad 197 och tidskontrollen på rad 319 går till spel/blackjack/spelbord; skornas SQL (rad 239-252) stannar. |
| `test/blackjack/shared-postgres-transaction.mjs` | `grund/spelbord/prov` | bind om | Byt Studios lås i document-repository.mjs (rad 8); låsfallen på rad 73 och 151 skrivs om i steg 8 när låsordningen byts. |
| `test/fixtures/blackjack/table-memory-store.mjs` | `prov/fixtur` | flytta | Läser revisionskedjan och bordets portar i grund/spelbord och WalletDenied ur grund/planbok, och ska klara samma kontraktsprov som PostgreSQL-lagret. |
| `services/game/presentation/partner-presentation.mjs` | `spel/blackjack/kontrakt/handelser.ts` | bind om | withMovingOpening, klippfälten och speak-händelserna klipps, men regeln i settlementLine (rad 9-32) att ett resultat aldrig visas när det är falskt för de flesta händerna ska överleva. |
| `apps/admin/test/rooms/shared-table-proof-readout.test.mjs` | `spel/blackjack/prov`, `tjanster/spelserver/prov` | bind om | En öppen sko visar bara sitt åtagande; fallen om roll, bolag och fråga (rad 77, 85, 91) följer rutten i steg 7, och fixturens paket byts mot tabeller. |
| `test/blackjack/blackjack-presentation.mjs` | `spel/blackjack/prov` | bind om | Stryk rad 256, 287, 317 och 397; dolda kort (rad 130 och 172) och att visningen aldrig ändrar utfallet (rad 347) ska överleva; läser shared-room-replay.mjs (rad 12), som då behövs redan i steg 6. |
| `test/blackjack/blackjack-table.mjs` | `spel/blackjack/prov` | bind om | Fallen på rad 306, 321, 333 och 1037 vänds i samma PR som koordinatorn, och filmbudgeten stryks; läser shared-room-replay.mjs (rad 19), som då behövs redan i steg 6. |
| `test/blackjack/postgres-shared-table.mjs` | `spel/blackjack/prov` | bind om | Filen saknar test() och får det; SQL skrivs mot grundschemat och varje spelare får bolag och valuta ur fixturen. |
| `test/blackjack/shared-table-client-snapshot.mjs` | `spel/blackjack/prov` | bind om | Fallet på rad 257, som använder projectSharedRoomSnapshot, tas in i steg 7 med kontrakt/lage.ts; byt createStudioRepository mot fixturen. |
| `test/blackjack/shared-table-command-authority.mjs` | `spel/blackjack/prov` | bind om | Den påhittade databasens frågor (rad 178-183) byts mot de nya tabellerna, så att lås före läsning fortfarande prövas. |
| `test/blackjack/shared-table-full.mjs` | `spel/blackjack/prov`, `prov/hand` | bind om | Fallet på rad 333 går genom kanalen och klienten och flyttas till prov/hand i etapp 5, steg 2; varje spelare får bolag. |
| `test/blackjack/shared-table-runtime.mjs` | `spel/blackjack/prov` | flytta | Prövar körningen i grund/spelbord men med den riktiga koordinatorn, som grund inte får läsa. |
| `test/blackjack/shared-table-settled.mjs` | `spel/blackjack/prov` | bind om | SQL på rad 61-63 skrivs mot grundschemat och varje spelare får bolag. |
| `test/blackjack/table-limit-profiles.mjs` | `spel/blackjack/prov` | flytta |  |
| `test/blackjack/table-player-actions.mjs` | `spel/blackjack/prov` | flytta |  |
| `test/blackjack/table-state-recovery.mjs` | `spel/blackjack/prov` | flytta |  |
| `test/fixtures/blackjack/presentation-gate.mjs` | `spel/blackjack/prov` | flytta | Behövs bara så länge utkorgen finns och tas bort med den i etapp 4, steg 8. |
| `test/fixtures/postgres-shared-table-process.mjs` | `spel/blackjack/prov` | flytta | Barnprocessen startas av provet av bordet mot riktig PostgreSQL, och en process som dör före commit lämnar inga pengaspår. |
| `test/presentation/runtime/postgres-presentation-flow.mjs` | `spel/blackjack/prov` | bind om | Filmkontrollerna (rad 99 och 273) och importerna på rad 12-18 och 21 stryks, resten görs om till test(), och leveransdelen skrivs om när utkorgen tas bort i steg 8. |
| `test/presentation/runtime/postgres-presentation-receiver.mjs` | `spel/blackjack/prov` | bind om | Mottagaren bor i grund/spelbord, men provet läser också koordinatorn och översättaren i spel/blackjack/spelbord och kan därför inte ligga i grund/. |
| `services/game/games/blackjack/presentation/outbox-presentation.mjs` | `spel/blackjack/spelbord` | bind om | Filmdelen på rad 7 och 28-31 klipps, ett dolt kort får aldrig följa med, och filen tas bort i steg 8. |
| `services/game/games/blackjack/table/coordinator.mjs` | `spel/blackjack/spelbord/koordinator.ts` | bind om | Film och uppspelning klipps enligt målbildens rad, rad 192 blir cfg.leadMs + draws * cfg.cardMs, och WalletDenied och ledgerKey läses ur grund/planbok. |

## Etapp 4, steg 7

| Dagens fil | Ny plats | Sätt | Not |
|---|---|---|---|
| `.dockerignore` | `.dockerignore` | bind om | Skriv om till de nya mappnamnen; .env, nycklar, prov och ytor/ får aldrig nå bygget av spelserverns container. |
| `.github/workflows/product-container-check.yml` | `.github/workflows/ci.yml` | skriv om | Blir jobbet spelserver i ci.yml, körs på varje PR och räknas i CI; avbilden startas utan nät och underkänns om prov, fixturer eller medier följt med. |
| `services/game/access/partner-operator.mjs` | `grund/bolag` | skriv om | Skrivs om till regeln att spelarens bolag är spelets bolag eller Scout och att båda är aktiva; nyckelfunktionerna försvinner, så prövningen i grund/konton (steg 4) får inte läsa filen. |
| `ops/cloud/vercel-ingress.mjs` | `grund/ingress` | bind om | Klipp talets väg, bokmärken, Lab-sessionen, roulette och HTML-vägen för /blackjack; då faller importerna av operator-slug och game-entry, som grund/ingress inte får läsa. |
| `packages/navigation/server/platform-routing.mjs` | `grund/ingress`, `ytor/webb` | skriv om | Bara backendPlatformPath och platformBackendHeaders hör hit; sidornas omdirigering (platformRoute) går till ytor/webb i etapp 5, steg 2. Spelbordets adressform skickas inte in: bordets adress når aldrig spelservern, och ingressen känner bara bordets id. |
| `packages/server-transport/configuration.mjs` | `grund/ingress` | flytta | Hemligheten är minst 32 tecken och de två adresserna är exakta och olika; namnen på inställningarna tappar prefixet CROUPIER_. |
| `packages/server-transport/paths.mjs` | `grund/ingress` | bind om | Talets och läppsynkens vägar (rad 1-5 och 25-28) och frågetilläggen för tal (rad 19) stryks samtidigt i alla läsare. |
| `ops/cloud/test/vercel-ingress.test.mjs` | `grund/ingress/prov`, `tjanster/spelserver/prov` | bind om | Signaturfallen går till grund/ingress och fallen som startar createCloudGateway till spelservern, eftersom grund inte får läsa tjanster. |
| `test/rooms/platform-room-routing.mjs` | `prov/hand` | flytta | Går genom realtidskanalen, ingressen och spelservern och hör därför inte till en enda mapp. |
| `packages/presentation/contracts/shared-room-replay.mjs` | `spel/blackjack/kontrakt` | flytta | Steg 7 enligt målbildens tabell, men översättaren i steg 6 läser filen (outbox-presentation.mjs:53), så den behöver tas in redan där. |
| `services/game/shared-room/shared-room-command-contract.mjs` | `spel/blackjack/kontrakt/kommandon.ts` | flytta | Svaret får aldrig innehålla journalens id eller andra spelares uppgifter. |
| `test/blackjack/postgres-shared-command.mjs` | `spel/blackjack/prov` | bind om | Filen saknar test() och får det; väntar på shared-room-command-contract.mjs (rad 15), och filmåtkomst och Studios dokument stryks. |
| `test/rooms/shared-room-command-contract.mjs` | `spel/blackjack/prov` | flytta | Följer shared-room-command-contract.mjs till blackjacks kontrakt. |
| `apps/speech/server.mjs` | `tjanster/realtidskanal` | flytta | Ingången måste själv anropa listen(), annars utelämnar Vercel socketvägen; tjänstens namn och sökväg byts i vercel.json i samma PR. |
| `apps/speech/service.mjs` | `tjanster/realtidskanal` | bind om | Talets vägar (rad 2, 8, 10 och 11) klipps; bara /shared-room/<rum> släpps in och allt annat får 404 utan cache. |
| `packages/server-transport/node-server.mjs` | `tjanster/realtidskanal` | bind om | Grenarna för tal och läppsynk (rad 53-58 och 105-106) stryks. |
| `packages/server-transport/socket-core.mjs` | `tjanster/realtidskanal` | bind om | Bryggan (rad 80-172) behålls med tak, livstid och första stängningskod; tal och läppsynk klipps (rad 5, 20-22, 37-67 och 75-77). |
| `apps/speech/package.json` | `tjanster/realtidskanal/package.json` | bind om | Förs ihop med stommens package.json för mappen; nytt namn, och beroendet pekas mot grund/ingress. |
| `packages/server-transport/package.json` | `tjanster/realtidskanal/package.json` | skriv om | Den låsta versionen av ws följer med; exporterna och Volta-raden skrivs om. |
| `apps/web/test/platform-websocket.mjs` | `tjanster/realtidskanal/prov` | bind om | Importen av speech/auth.mjs (rad 9) och fallet om läppsynkens worker (rad 62) byts mot bordskanalen; taket för buffert och den första stängningskoden ska överleva. |
| `test/rooms/platform-room-socket.mjs` | `tjanster/realtidskanal/prov` | bind om | Stryk tillvalen på rad 104, 112 och 118 och talbiljetterna på rad 183; rad 64 läser den nya vercel.json. |
| `test/speech/generated/platform-native-websocket.mjs` | `tjanster/realtidskanal/prov` | bind om | Talfallen (rad 113 och 300) stryks, och fallet på rad 289 läser spelklienten genom createSharedRoomClient och väntar till etapp 5, steg 2. |
| `ops/cloud/access-check.mjs` | `tjanster/spelserver` | bind om | Proberna för Studio, Admin, Lab och solobordets /api/table byts mot en skyddad väg vid det delade bordet; osignerat och oinloggat ska nekas innan porten öppnas. |
| `ops/cloud/child-diagnostics.mjs` | `tjanster/spelserver` | skriv om | Blir ett loggfilter i den enda processen: bara listade händelser med säkra koder, tal och tider, och ett tak per timme. |
| `ops/cloud/config.mjs` | `tjanster/spelserver` | skriv om | Tal, Director, Blob-krav och childSpecifications faller; kvar är att starten stoppas med variabelns namn men aldrig dess värde. |
| `ops/cloud/container-entry.mjs` | `tjanster/spelserver` | bind om | Klipp retired-storage; root släpps och TLS krävs, men kravet på en .neon.tech-adress (rad 12) och på Blob (rad 11) måste prövas mot CI och den nya spelservern. |
| `ops/cloud/gateway.mjs` | `tjanster/spelserver`, `grund/ingress` | bind om | Proxyn till barnprocessen faller; 421 för osignerat, hälsa, version och tömning av bordets socket stannar i spelservern, och tvätten av förfalskade huvuden (proxyHeaders) går till grund/ingress. |
| `ops/cloud/process-group.mjs` | `tjanster/spelserver` | flytta | Bara closeGateway behålls, eftersom spelservern blir en enda process; importen av WEB_PORT och resten faller. |
| `services/game/graceful-shutdown.mjs` | `tjanster/spelserver` | flytta | Tiderna på rad 1-5 är räknade på talet och får inte bli längre än värdens 90 sekunder. |
| `services/game/http/game-upgrade-dispatcher.mjs` | `tjanster/spelserver` | bind om | Vägarna speech och moving på rad 5-6 klipps, och en okänd väg nekas direkt. |
| `ops/cloud/Dockerfile.game` | `tjanster/spelserver/Dockerfile` | skriv om | Låst Node och låsfilen i roten, inget ffmpeg och ingen provkod; det som kopieras in jämförs med vad granser.ts räknar fram. |
| `services/game/shared-room/shared-room-access.mjs` | `tjanster/spelserver/kanal` | skriv om | Läser spel och spelversion i stället för paket, prövar tillträdet igen under lås och kräver samma valuta. |
| `services/game/shared-room/shared-room-channel.mjs` | `tjanster/spelserver/kanal`, `spel/blackjack/kontrakt/lage.ts`, `spel/blackjack/kontrakt/handelser.ts` | bind om | Chatt och tal (rad 1-3) klipps, och projectSharedRoomSnapshot går till kontraktet och nås genom spellista.ts tillsammans med provet av det dolda kortet. |
| `services/game/shared-room/shared-room-command.mjs` | `tjanster/spelserver/kanal` | flytta | Målbilden säger bind om: kravet på blackjack-table/1 på rad 118 måste bort ur kanalen. |
| `services/game/shared-room/shared-room-http.mjs` | `tjanster/spelserver/kanal` | bind om | chat och film-error på rad 2 och hanterarna på rad 48-55 klipps. |
| `services/game/shared-room/shared-room-origins.mjs` | `tjanster/spelserver/kanal` | bind om | Parametern qaOrigin (rad 9-10) klipps, och adressen kommer aldrig ur begäran. |
| `services/game/shared-room/shared-room-service.mjs` | `tjanster/spelserver/kanal` | skriv om | Ett fel i svaret får inte rulla tillbaka rundan (rad 245-246), och koordinatorn skickas in till grund/spelbord härifrån. |
| `services/game/shared-room/shared-room-upgrade.mjs` | `tjanster/spelserver/kanal` | bind om | Frågedelarna för chatt och tal på rad 22 klipps, och ws hämtas ur spelserverns eget paket (rad 17). |
| `ops/cloud/test/child-diagnostics.test.mjs` | `tjanster/spelserver/prov` | bind om | Fallen om tal, GPU och barnprocess stryks; raderna 21, 31, 145, 167, 190 och 391 får exempel från bordets socket. |
| `ops/cloud/test/container-entry.test.mjs` | `tjanster/spelserver/prov` | bind om | Fallet på rad 35 tappar de gamla nycklarna men behåller kravet på TLS; startfel visar aldrig en adress. |
| `ops/cloud/test/launch.test.mjs` | `tjanster/spelserver/prov` | bind om | Fallet på rad 118 stryks; ingen publik port öppnas när åtkomstprovet faller eller avbryts. |
| `ops/cloud/test/runtime.test.mjs` | `tjanster/spelserver/prov` | bind om | Fallen om tal, Director, Cartesia och barnprocessen stryks; osignerat nekas och bordets sockets töms vid avstängning. |
| `ops/cloud/test/shutdown.test.mjs` | `tjanster/spelserver/prov` | bind om | Talets worker byts mot bordets socket och ett pågående kommando; avstängningen ska rymmas i tidsbudgeten. |
| `ops/cloud/test/single-origin.test.mjs` | `tjanster/spelserver/prov` | bind om | Ta med raderna 54–58 ur ops/cloud/test/studio-aliases.test.mjs: ingen start utan signerad ingress. |
| `ops/cloud/test/version.test.mjs` | `tjanster/spelserver/prov` | bind om | Importen av tools/core-boundary.mjs byts när coreSha flyttar; versionssvaret är fryst vid start och kan inte ändras av en besökare. |
| `test/access/game-entry-auth-http.mjs` | `tjanster/spelserver/prov` | bind om | Behåll att allt utom öppna vägar ger 401 och att en chefssession aldrig blir en spelarsession; stryk tal, lager och de gamla överlämningarna. |
| `test/access/vercel-frontend-origin.mjs` | `tjanster/spelserver/prov`, `grund/konton/prov` | bind om | Byt /api/table mot bordets kommando; kravet att kakan är HttpOnly, Secure och bunden till värden följer inloggningen till konton. |
| `test/blackjack/blackjack-entry-http.mjs` | `tjanster/spelserver/prov`, `ytor/webb/prov` | bind om | Behåll att konto och saldo överlever omstart och att ett uppgivet id ignoreras; säker returadress (rad 79) följer inloggningssidan i etapp 5, steg 2. |
| `test/delivery/cloud-config.mjs` | `tjanster/spelserver/prov` | bind om | Behåll att servern vägrar starta utan spel, databas eller ingång (rad 402 och 413); stryk tal och moving-drift. |
| `test/delivery/server-shutdown.mjs` | `tjanster/spelserver/prov` | flytta | Namnet speech:cancel byts mot bordets eget steg. |
| `test/fixtures/shutdown-process.mjs` | `tjanster/spelserver/prov` | skriv om | Skrivs som en liten process med en öppen bordsanslutning och ett pågående kommando: arbetet stoppas först, sedan stängs anslutningarna och sist databasen. |
| `test/rooms/game-upgrade-dispatcher.mjs` | `tjanster/spelserver/prov` | bind om | Stryk talets dörrar (rad 16-19 och 32-33); exakt väg och nej under stängning ska överleva. |
| `test/rooms/shared-room-access.mjs` | `tjanster/spelserver/prov` | bind om | Stryk film, lager, tal och nycklar; lägg till att Scouts spelare släpps in hos andra bolag och att ett annat bolags spelare får nej. |
| `test/rooms/shared-room-channel.mjs` | `tjanster/spelserver/prov`, `spel/blackjack/prov` | bind om | Provet av det dolda kortet (rad 196) följer projectSharedRoomSnapshot till blackjacks kontrakt; stryk reaktioner, chatt och tal. |
| `test/rooms/shared-room-command-service.mjs` | `tjanster/spelserver/prov` | bind om | Byt paket, filmbudget och talklipp mot den neutrala fixturen och stryk rad 344 och 361. |
| `test/rooms/shared-room-command.mjs` | `tjanster/spelserver/prov` | flytta |  |
| `test/rooms/shared-room-http.mjs` | `tjanster/spelserver/prov` | bind om | Stryk filmrapporten på rad 214 och dess import. |
| `test/rooms/shared-room-origins.mjs` | `tjanster/spelserver/prov` | bind om | Stryk importen av shared-room-presentation-http.mjs. |
| `test/rooms/shared-room-overlap.mjs` | `tjanster/spelserver/prov` | bind om | Byt F11_MONEY_SQL ur tools/shared-room-f11-observer.mjs mot en egen fråga; två servrar får aldrig ge dubbla pengar. |
| `test/rooms/shared-room-service.mjs` | `tjanster/spelserver/prov` | bind om | Stryk persona, chatt, uppspelning och tal; ordnad start och stängning och inga interna fel ska överleva. |
| `test/rooms/shared-room-upgrade.mjs` | `tjanster/spelserver/prov` | bind om | Stryk reaktioner och öppningstal (rad 69-82) och byt nyckelkoderna (rad 332-349) mot koden för fel bolag. |
| `ops/cloud/start.mjs` | `tjanster/spelserver/start.ts` | bind om | Slås ihop med services/game/server.mjs; porten öppnas först efter åtkomstprovet, och coreSha får inte läsas ur verktyg/. |
| `services/game/server.mjs` | `tjanster/spelserver/start.ts` | skriv om | En enda process som startar bordet före porten, stänger bordet före databasen, svarar med commit och coreSha, och ger 503 utan detaljer vid fel. |
| `tools/render-services.json` | `verktyg` | skriv om | Den nya spelserverns id, gren och adress som utrullningen kontrollerar mot; de gamla tjänsternas id:n skrivs i nystart/drift.md redan i etapp 3. |
| `test/delivery/render-deploy.mjs` | `verktyg/utrullning.test.ts` | bind om | Följer utrullningen av den nya spelservern; tjänsterna (från rad 56) byts mot de nya och previewfallen stryks. |
| `tools/render-deploy.mjs` | `verktyg/utrullning.ts` | bind om | Bara en exakt commit på main rullas ut och ett osäkert svar skickas aldrig om; grenen preview och de gamla hälsoadresserna byts. |

## Etapp 5, steg 1

| Dagens fil | Ny plats | Sätt | Not |
|---|---|---|---|
| `packages/shared/image-signature.mjs` | `grund/filer` | flytta | Läses av uppladdningen av bilder i stället för av bolagets logga; stillImageStructure nekar JPEG och sidor över 4096 punkter (rad 80-84), så gränserna ses över för foton. |
| `packages/studio-registry/server/runtime-object-lifecycle.mjs` | `grund/filer` | skriv om | Raden i assets låses när en ny pekare sparas och när filen raderas, och en raderad fil nekas; själva raderingen som ett jobb kommer i etapp 6, steg 3. |
| `packages/presentation/contracts/dealer-identity.mjs` | `innehall/dockor/kontroll.ts` | skriv om | Namnlistorna stryks; fast form och reserverade namn prövas här och återanvändning stoppas av UNIQUE på dealers.slug, och läsarna i grund/ släpper importen. |
| `apps/admin/client/lobby/lib/utils.ts` | `visning/utseende/klassnamn.ts` | flytta | Behövs bara om casinos utseende inte redan har samma hjälpare cn. |

## Etapp 5, steg 2

| Dagens fil | Ny plats | Sätt | Not |
|---|---|---|---|
| `test/rooms/shared-room-command-client.mjs` | `prov/hand` | flytta | Kör klienten mot spelserverns riktiga kommandoväg (rad 5-7), och det får inte ett prov i spel/ göra. |
| `packages/presentation/runtime/game-overlay-layout.mjs` | `spel/blackjack/klient` | skriv om | Bara rad 6-22 och 48-60 är facit: sju platser med minst 44 px som inte överlappar; lägena räknas genom kameran i visning/scen3d. |
| `services/game/public/abort-signals.mjs` | `spel/blackjack/klient` | flytta |  |
| `services/game/public/blackjack-entry.mjs` | `spel/blackjack/klient` | bind om | Returadressen och kontoreglerna skickas in av ytor/webb, eftersom klienten varken får läsa ytor eller grund; roulettens returväg klipps. |
| `services/game/public/blackjack-feedback.mjs` | `spel/blackjack/klient` | skriv om | Bara regeln i roundWin (rad 20-29) skrivs om: nettot räknas med sidoinsatser och försäkring, så att en nettoförlust aldrig firas som vinst. |
| `services/game/public/presentation-startup.mjs` | `spel/blackjack/klient` | bind om | Bordet öppnar även när dealern inte kan visas; väntan på klick för film och kravet på dealer-id klipps. |
| `services/game/public/shared-room-app.mjs` | `spel/blackjack/klient` | skriv om | Korten följer serverns klocka och ett bildfel ändrar aldrig spelet; vägen till inloggningen skickas in av ytor/webb, eftersom klienten inte får läsa ytor. |
| `services/game/public/shared-room-command-client.mjs` | `spel/blackjack/klient` | flytta | Ett osäkert svar skickas om med samma kommando-id. |
| `services/game/public/shared-room-controller.mjs` | `spel/blackjack/klient` | bind om | Nekanden från partnerstart (rad 27-31) klipps; knapparna öppnas först när servern bekräftat läget. |
| `services/game/public/shared-room-layout.mjs` | `spel/blackjack/klient` | bind om | Gränserna och antalet rutor läses ur spel/blackjack/kontrakt; importerna av kalibrering, kortvy och komposition klipps. |
| `services/game/public/shared-room-shortcuts.mjs` | `spel/blackjack/klient` | flytta |  |
| `services/game/public/shared-room-waiting.mjs` | `spel/blackjack/klient` | flytta |  |
| `services/game/public/shared-room-client.mjs` | `spel/blackjack/klient/anslutning.ts` | bind om | Rad 2-5 (chatt, öppningstal och repliker) klipps tillsammans med filmens tidsgräns; äldre eller främmande lägen avvisas som i dag. |
| `services/game/public/shared-room-view.mjs` | `spel/blackjack/klient/Spelbord.tsx` | skriv om | Pekytor på 44 px, 24-timmarspausen och skärmläsartext för varje hand och summa ska överleva; utseendet kommer ur visning/utseende. |
| `test/presentation/runtime/abort-signals.mjs` | `spel/blackjack/prov` | flytta | Flyttas med abort-signals till spel/blackjack/klient. |
| `test/rooms/shared-room-app.mjs` | `spel/blackjack/prov` | bind om | Stryk film-, dealer- och chattfallen och bind resten till den nya vyn med 3D-dealern. |
| `test/rooms/shared-room-client.mjs` | `spel/blackjack/prov` | bind om | Stryk film, reaktioner, repliker, chatt och tal på rad 68, 78, 90, 583, 633 och 651. |
| `test/rooms/shared-room-layout.mjs` | `spel/blackjack/prov` | bind om | Paus med bekräftelse, rätt valuta, nedräkning efter serverns tid och synligt avbrott ska överleva; stryk geometri och filmens platser. |
| `test/rooms/shared-room-shortcuts.mjs` | `spel/blackjack/prov` | flytta | Kommentaren på rad 3 om webbläsarprovet stryks. |
| `test/rooms/shared-room-waiting.mjs` | `spel/blackjack/prov` | flytta | Läser FULL_TABLE och WAIT_WRITE_AFTER_MS ur koordinatorn (rad 4). |
| `apps/admin/lib/admin-page-security.mjs` | `ytor/webb` | flytta | Mönstret på rad 4 tappar /admin-app, _data, _assets och lobby; chefens sidor ska få CSP med ny nonce per svar och aldrig delad cache. |
| `apps/admin/lib/design-preview-paths.mjs` | `ytor/webb` | skriv om | Bara designPreviewReturnTo (rad 21-33) är facit; grund/konton får inte läsa sidlistan utan får den som argument. |
| `apps/admin/lib/next-page-navigation.d.mts` | `ytor/webb` | bind om | Typfilen utgår när koden blir TypeScript; den följer next-page-navigation.mjs. |
| `apps/admin/lib/next-page-navigation.mjs` | `ytor/webb` | bind om | Stryk den absoluta adressen (rad 8-11) och grenen för en andra värd (rad 17-29); en utloggad person kommer tillbaka till samma sida. |
| `apps/admin/lib/partner-login-return.d.mts` | `ytor/webb` | flytta | Typfilen utgår när koden blir TypeScript; den följer partner-login-return.mjs. |
| `apps/admin/lib/partner-login-return.mjs` | `ytor/webb` | flytta | Bara en känd bolagssida med högst ett spelval godtas; scope=company på rad 11 stryks. |
| `apps/admin/lib/studio-login-client.d.mts` | `ytor/webb` | bind om | Typfilen utgår när koden blir TypeScript; den följer studio-login-client.mjs. |
| `apps/admin/lib/studio-login-client.mjs` | `ytor/webb` | bind om | Stryk de gamla adresserna (rad 8-23) och publicationReturn (rad 29-44); en okänd returadress ger alltid förvalet, och lösenord sparas aldrig i webbläsaren. |
| `packages/navigation/workspace-surfaces.mjs` | `ytor/webb` | skriv om | Bara bolagets vyer och returadressen efter inloggning blir kvar; bokmärkena under /control (rad 22-34 och 56-65) stryks. |
| `apps/web/app/game/route.ts` | `ytor/webb/app/(spelare)` | skriv om | Blir bordssidan; servern, aldrig adressraden, väljer bord och version, och rutten märks med skyddad() eller oppen(). |
| `apps/web/components/landing/site-nav.tsx` | `ytor/webb/app/(spelare)` | skriv om | Knappen kommer ur visning/utseende; dekoren och länkarna till /snabb och /about följer inte med. |
| `apps/web/components/player/player-area-document.tsx` | `ytor/webb/app/(spelare)` | skriv om | Delas av profil och historik; får casinos utseende ur visning/utseende. |
| `apps/web/lib/player-area.mjs` | `ytor/webb/app/(spelare)` | skriv om | Ett oläsbart belopp får aldrig visas som 0 (rad 69, 81 och 87), och valutor läggs aldrig ihop; html-renderingen, partnerstart och lobbydelen klipps. |
| `apps/web/lib/server-ui.mjs` | `ytor/webb/app/(spelare)`, `ytor/webb/app/logga-in` | skriv om | Krav: säker returadress, okänt bolag ger 404, oläsbar session ger 503 utan cache och bara egen origin får rama in; sessionen prövas av grund/konton. |
| `services/game/public/index.html` | `ytor/webb/app/(spelare)`, `spel/blackjack/klient` | skriv om | Upplysningen om AI-dealer och demo utan riktiga pengar hör till sidan och bordets delar till klienten; solobordet, chatten och kassan med förifyllt personnamn och testkort får inte följa med. |
| `apps/web/app/play/historik/page.tsx` | `ytor/webb/app/(spelare)/historik/page.tsx` | bind om | Läser historiken genom grund/planbok; utan spelarsession går sidan till inloggningen. |
| `packages/navigation/player-lobby.mjs` | `ytor/webb/app/(spelare)/lobby` | flytta | Stryk dealer, tableAsset och background ur listan på rad 9. |
| `packages/player-catalog/index.mjs` | `ytor/webb/app/(spelare)/lobby` | bind om | Ett svar i fel form blir unavailable och aldrig en tom lista; prövningen byts mot lobbylistans nya form i grund/publicering. |
| `apps/admin/client/lobby/components/sections/operators-section.tsx` | `ytor/webb/app/(spelare)/lobby/bolagslista.tsx` | skriv om | Visas bara i Scouts lobby och har egna lägen för laddning, fel och tom lista; länken till /admin/structure klipps. |
| `apps/admin/client/lobby/components/selection-ticket.tsx` | `ytor/webb/app/(spelare)/lobby/ditt-val.tsx` | skriv om | Valt bolag och bord syns hela tiden med en väg till Spela; dealerraden klipps. |
| `apps/admin/client/lobby/components/header.tsx` | `ytor/webb/app/(spelare)/lobby/huvud.tsx` | skriv om | Visar stegen som låst, aktuellt och klart, också i mobilmenyn; steg 3 Dealer, staffLobby och HOME_URL klipps. |
| `apps/admin/client/lobby/lib/catalog.d.mts` | `ytor/webb/app/(spelare)/lobby/katalog.ts` | skriv om | Typerna skrivs in i katalog.ts när den blir TypeScript. |
| `apps/admin/client/lobby/lib/catalog.mjs` | `ytor/webb/app/(spelare)/lobby/katalog.ts` | skriv om | Spellänken finns bara för ett öppet spel hos rätt bolag, och okänd status eller trasig data ger ingen spelstart; dealersteget och /admin/_data/catalog klipps. |
| `apps/admin/client/lobby/lib/lobby-data.ts` | `ytor/webb/app/(spelare)/lobby/katalog.ts` | skriv om | Bara genitivformen och tvåsiffriga nummer följer med. |
| `apps/admin/client/runtime/public-lobby-catalog.mjs` | `ytor/webb/app/(spelare)/lobby/katalog.ts` | skriv om | Slås ihop med catalog.mjs och läser listan ur grund/publicering; kan ett bolag inte läsas visas ett fel i stället för en halv lista. |
| `apps/admin/client/lobby/components/locked-overlay.tsx` | `ytor/webb/app/(spelare)/lobby/last-steg.tsx` | skriv om | Ett låst steg leder till steget före. |
| `apps/admin/client/lobby/components/lobby-provider.tsx` | `ytor/webb/app/(spelare)/lobby/lobbyval.tsx` | skriv om | Valet ligger i adressen, ett ogiltigt val sägs vara otillgängligt och ett avbrutet svar skriver aldrig över ett nyare; Nexts router ersätter studio-history.mjs. |
| `apps/admin/client/lobby/components/ui/dropdown-menu.tsx` | `ytor/webb/app/(spelare)/lobby/meny.tsx` | skriv om | Menyn går att styra med tangentbord; utseendet kommer från visning/utseende. |
| `apps/admin/client/lobby/app/page.tsx` | `ytor/webb/app/(spelare)/lobby/page.tsx` | skriv om | Två steg i Scouts lobby, bolag och spelbord, och ett steg på bolagets egen adress; hjältebild, dealersteg och sidfot klipps. |
| `apps/admin/client/lobby/components/catalogue-artwork.tsx` | `ytor/webb/app/(spelare)/lobby/spelbild.tsx` | skriv om | En bild som inte går att läsa ersätts av nästa och till sist av en färgton; rouletthjulet och reservbilden klipps. |
| `apps/admin/client/lobby/components/sections/rooms-section.tsx` | `ytor/webb/app/(spelare)/lobby/spelbordslista.tsx` | skriv om | Laddning, fel, tom lista och förberett bord har egna lägen; dealerantal och roulette klipps. |
| `apps/web/app/page.tsx` | `ytor/webb/app/(spelare)/page.tsx` | skriv om | Ersätter stommens enda sida; behåll ett huvudval till lobbyn, väg till inloggningen och texten 18+ och demo utan riktiga pengar, men inte länkarna till /snabb och /about. |
| `apps/web/components/player/player-profile-form.tsx` | `ytor/webb/app/(spelare)/profil` | skriv om | Visningsnamn på 2 till 40 tecken och språk sparas genom grund/konton, med besked vid fel, utloggad session och sparat. |
| `apps/web/app/play/profil/page.tsx` | `ytor/webb/app/(spelare)/profil/page.tsx` | bind om | Läser profilen genom grund/konton och saldot genom grund/planbok; en Admin-inloggning ger ingen spelarsession. |
| `apps/admin/app/api/health/route.ts` | `ytor/webb/app/api/halsa/route.ts` | skriv om | Svarar utan inloggning och utan hemligheter; assertLocalRequest och det gamla tjänstenamnet bort. |
| `apps/admin/app/api/auth/[action]/route.ts` | `ytor/webb/app/api/konto/[action]/route.ts` | bind om | Rutten märks oppen(); försökstak, HttpOnly-kaka och samma svar oavsett om kontot finns bor i grund/konton. |
| `apps/admin/app/api/auth/session/route.ts` | `ytor/webb/app/api/konto/session/route.ts` | bind om | Hanteraren läses ur grund/konton i stället för ur studio-native-runtime.mjs. |
| `apps/admin/app/error.tsx` | `ytor/webb/app/error.tsx` | skriv om | Visar om servern svarar och en felreferens; byt texterna om Studio och tjänstenamnet samtidigt som hälsoadressen. |
| `apps/web/app/layout.tsx` | `ytor/webb/app/layout.tsx` | skriv om | Ersätter stommens enkla layout; typsnitt, färger och lägesval läses ur visning/utseende i stället för globals.css och theme-mode.mjs. |
| `apps/admin/components/partner/partner-login.tsx` | `ytor/webb/app/logga-in` | bind om | Byt adresserna; svaret avslöjar inte om ett bolag finns, och Scouts personal får ingen session härifrån. |
| `apps/admin/components/studio-login.module.css` | `ytor/webb/app/logga-in` | bind om | Bilden hero-dealer.webp (rad 249) visar en raderad dealer och måste bort. |
| `apps/admin/components/studio-login.tsx` | `ytor/webb/app/logga-in` | bind om | Byt adresserna under /admin-app och lägg till valet mellan chef och utvecklare; lösenordslänkens token lämnar adressen direkt. |
| `apps/web/app/player-login/route.ts` | `ytor/webb/app/logga-in` | skriv om | Blir den vanliga inloggningssidan med rollval; bara egen origin får rama in den. |
| `services/game/public/blackjack-entry.html` | `ytor/webb/app/logga-in` | skriv om | Synliga etiketter, en statusrad som skärmläsaren hör och registrering bara när servern tillåter den. |
| `apps/admin/app/admin/login/page.tsx` | `ytor/webb/app/logga-in/page.tsx` | bind om | Returadressen hålls inom samma ursprung; rollvalet Chef eller Utvecklare är nytt och omvägen för den tekniska värden faller. |
| `apps/admin/app/admin/set-password/page.tsx` | `ytor/webb/app/logga-in/valj-losenord/page.tsx` | bind om | Lösenordet sätts bara med en giltig token, och sidan skickar ingen referrer. |
| `apps/web/postcss.config.mjs` | `ytor/webb/postcss.config.mjs` | flytta | Tas in när stilfilen i visning/utseende finns; en .mjs-fil kräver undantag i stommens förbud mot ny JavaScript, eller nytt filslut. |
| `apps/admin/components/studio-login.test.mjs` | `ytor/webb/prov` | bind om | Byt den låtsade React-motorn mot vanlig rendering; proven av lösenordslänkens token, omdirigering och tyst svar om konto finns behålls. |
| `apps/admin/test/access/partner-login.test.mjs` | `ytor/webb/prov` | bind om | Provet genom riktig webbläsare (rad 167) läser bolagets data och väntar till steg 3; vyproven från rad 88 görs om och lib/lab-url.mjs stryks. |
| `apps/admin/test/access/studio-login-client.test.mjs` | `ytor/webb/prov` | flytta | Listan med returadresser (rad 14, 55, 94, 104) byts mot de nya sidorna, så filen kan inte ligga helt orörd. |
| `apps/admin/test/access/studio-login-form.test.mjs` | `ytor/webb/prov` | bind om | Lösenordet får aldrig hamna i adressen om formuläret skickas innan sidan laddat klart; proven med Nexts kompilator blir webbläsarprov. |
| `apps/admin/test/access/studio-proxy-ingress.test.mjs` | `ytor/webb/prov` | bind om | Provar webbens ingång: förfalskade interna rubriker tas bort och engångslänken går vidare utan referrer; roulette och gamla adresser stryks. |
| `apps/admin/test/navigation/next-page-navigation.test.mjs` | `ytor/webb/prov` | bind om | Behåll rad 41 och 75: 401 ger inloggning och andra nej står kvar; lägg till 403 för fel roll och 503 utan inställning. |
| `apps/admin/test/navigation/operator-slug-reserved.test.mjs` | `ytor/webb/prov` | bind om | Läser webbens verkliga rutter och jämför med listan i grund/bolag; källorna till adresserna (rad 95-108) byts mot den nya appens. |
| `apps/web/test/game-entry.mjs` | `ytor/webb/prov`, `spel/blackjack/prov` | bind om | Fallen om själva inloggningsmodulen (rad 119 och 148) följer blackjack-entry.mjs; fallen om modalen, startlänkar och bakningen stryks. |
| `apps/web/test/game-framing.mjs` | `ytor/webb/prov` | bind om | Bara egen origin får rama in bordet, inloggningen och spelarens sidor. |
| `apps/web/test/platform-ui.mjs` | `ytor/webb/prov`, `grund/ingress/prov` | bind om | Behåll fallen på rad 292, 393, 510 och 706; motorgränserna på rad 510 hör till grund/ingress och kan tas in redan i etapp 4, steg 7. |
| `apps/web/test/player-area.mjs` | `ytor/webb/prov` | bind om | Fallen som läser page.html binds till den riktiga sidan, och ett fall om oläsbart belopp läggs till. |
| `apps/web/test/player-lobby.mjs` | `ytor/webb/prov` | bind om | Behåll att lobbyn bara visar bolagets publicerade spel och skiljer tomt, okänt och fel; fallen om val av dealer, bord och bakgrund stryks. |
| `apps/web/test/player-profile.mjs` | `ytor/webb/prov` | bind om | Importen av player-choices.mjs (rad 5) och fallet om sparade val (rad 54) stryks. |
| `apps/web/test/table-address.mjs` | `ytor/webb/prov`, `grund/publicering/prov` | bind om | Fallet om adressens form (första provet) hör till grund/publicering och kan tas in i etapp 4, steg 5; resten kör den riktiga proxyn, och roulette, startlänkar och /about stryks. |
| `test/access/game-entry-contract.mjs` | `ytor/webb/prov`, `spel/blackjack/prov` | bind om | Behåll rad 8, 27, 40, 183 och 195; kravet i fallen på rad 131 och 142, att bordet öppnar när dealern inte kan visas, följer presentation-startup.mjs till blackjackklientens prov. |
| `test/operators/public-lobby.mjs` | `ytor/webb/prov`, `grund/ingress/prov` | bind om | Behåll rad 41, 131, 158 och 176; den signerade kommandovägen på rad 435 följer backendPlatformPath till ingressen i etapp 4, steg 7. |
| `apps/admin/client/lobby/lib/catalog.test.mjs` | `ytor/webb/prov/lobbykatalog.test.ts` | bind om | Fallen på rad 17, 110, 126, 137, 148, 219 och 237 bärs över mot den neutrala fixturen, och importen av dealer-portraits.mjs på rad 170 stryks. |
| `apps/admin/proxy.ts` | `ytor/webb/proxy.ts` | skriv om | Fel värd eller väg avvisas, klientens interna rubriker tas bort och chefens sidor får CSP med en nonce per svar; slås ihop med apps/web/proxy.ts. |
| `apps/web/proxy.ts` | `ytor/webb/proxy.ts` | bind om | Signaturen läses ur grund/ingress; grenarna för reklammedia, presentationens moduler, roulette och tal klipps, och ingressnyckeln får aldrig nå webbläsaren eller studion. |

## Etapp 5, steg 3

| Dagens fil | Ny plats | Sätt | Not |
|---|---|---|---|
| `apps/admin/components/admin/lib/economy-journal.d.mts` | `grund/planbok`, `ytor/webb/app/chef` | bind om | Typerna följer med funktionerna när filen delas. |
| `apps/admin/components/admin/lib/economy-journal.mjs` | `grund/planbok`, `ytor/webb/app/chef` | bind om | Läsning och summering per valuta i hela ören till planboken, händelsenamn och beloppsformat till chefens sida; valutor läggs aldrig ihop (P7). |
| `apps/admin/components/admin/lib/economy-journal.test.mjs` | `grund/planbok/prov`, `ytor/webb/prov` | bind om | Fallen byter till slagen i ledger och hela ören; fallen om namn och format följer med till webbens prov (P7). |
| `apps/admin/lib/partner-words.mjs` | `ytor/webb` | bind om | Tre rollord blir två, och orden för material, utseende och integration stryks; delas av bolagets och chefens sidor. |
| `apps/admin/lib/ui-server.ts` | `ytor/webb` | bind om | Stryk studioUiInitialData (rad 39-46); 401 ger inloggning och 403 stannar, och rollkravet på rad 27 gäller chef och utvecklare. |
| `apps/admin/app/api/admin/[...action]/route.ts` | `ytor/webb/app/api/chef` | bind om | Samlingsrutten delas i en rutt per ansvar, och varje rutt är skyddad() och prövar rollen på servern. |
| `apps/admin/app/api/partner/[...action]/route.ts` | `ytor/webb/app/api/spelbolag` | bind om | Rutten skickar bara begäran vidare, så att Nexts andra argument aldrig tas för en konfiguration. |
| `apps/admin/components/admin/admin-menu.mjs` | `ytor/webb/app/chef` | bind om | Klipp sceneHref och gruppen Studio, och byt basadressen till chefens yta. |
| `apps/admin/components/admin/admin-overview.mjs` | `ytor/webb/app/chef` | skriv om | Lägena blir paused och removed, clipGaps och materialraderna faller, och wholeNumber behålls så att ett oläsbart värde aldrig blir noll. |
| `apps/admin/components/admin/admin-shell.tsx` | `ytor/webb/app/chef` | bind om | Klipp CleanupRunner och länken till Partnerportalen, och ge sökpaletten en ny läsväg eftersom /admin/_data/catalog raderas (rad 24). |
| `apps/admin/components/admin/admin-tabs.tsx` | `ytor/webb/app/chef` | flytta | Flikarna är vanliga länkar som visar vilken sida man är på. |
| `apps/admin/components/admin/leave-guard.tsx` | `ytor/webb/app/chef` | skriv om | Slås ihop med use-leave-guard.ts till en vakt; härifrån kommer frisläppningen före en egen sidväxling (rad 16). |
| `apps/admin/components/admin/lib/deletion.d.mts` | `ytor/webb/app/chef` | skriv om | Typerna skrivs i samma TypeScript-fil som raderingsklienten. |
| `apps/admin/components/admin/lib/deletion.mjs` | `ytor/webb/app/chef` | skriv om | Bara spel och bolag blir kvar; radering kräver serverns kvitto från förkontrollen och skickas aldrig om av sig själv (U7). |
| `apps/admin/components/admin/tools/delete-dialog.tsx` | `ytor/webb/app/chef` | bind om | Klipp holdCleanup och valen av ersättningsdealer och standardscen; följden visas först och Bekräfta är stängd vid hinder. |
| `apps/admin/components/admin/use-leave-guard.ts` | `ytor/webb/app/chef` | skriv om | Slås ihop med leave-guard.tsx; härifrån kommer frågan vid klick på en länk (rad 13-18), som next/link kräver. |
| `apps/admin/lib/admin-pages.ts` | `ytor/webb/app/chef` | bind om | Behåll att varje sida prövar behörigheten själv och aldrig litar på layouten; klipp dealrar, video och sparat projekt (rad 3-6 och läsningarna efter dem). |
| `apps/admin/lib/admin-reads.ts` | `ytor/webb/app/chef` | flytta | native.api.handle och apiBase (rad 12-13) finns inte kvar, så läsningen går direkt till funktionerna i grund/; en misslyckad läsning ger null och sägs på sidan. |
| `apps/admin/components/admin/admin-companies.d.mts` | `ytor/webb/app/chef/bolag` | skriv om | Typerna går in i samma TypeScript-fil som admin-companies.mjs, och AdminOperator och AdminRoom byts mot nya kontrakt. |
| `apps/admin/components/admin/admin-companies.mjs` | `ytor/webb/app/chef/bolag` | skriv om | Bolagets status läses ur databasen i stället för fast Aktivt (rad 23), borttagna spel sorteras bort och ett trasigt bolags-id ger att sidan inte finns. |
| `apps/admin/components/admin/company-create-flow.d.mts` | `ytor/webb/app/chef/bolag` | bind om | Typerna går in i samma TypeScript-fil som company-create-flow.mjs. |
| `apps/admin/components/admin/company-create-flow.mjs` | `ytor/webb/app/chef/bolag` | bind om | Läser isOperatorSlug genom en ren dörr i grund/bolag, och kvittot måste gälla exakt det namn och den adress som skickades. |
| `apps/admin/components/admin/company-new-form.tsx` | `ytor/webb/app/chef/bolag` | bind om | Byt adressen efter skapandet (rad 24), eftersom sidan urval raderas, och ta bort importen av admin-companies.css. |
| `apps/admin/components/admin/company-rules.d.mts` | `ytor/webb/app/chef/bolag` | bind om | Typerna går in i samma TypeScript-fil som company-rules.mjs, och OperatorDirectoryEntry hämtas ur grund/bolag. |
| `apps/admin/components/admin/company-rules.mjs` | `ytor/webb/app/chef/bolag` | bind om | Klipp kravet på missingRoles (rad 13) och OLD_WORDS tillsammans med anropen av plainText i company-settings-flow.mjs. |
| `apps/admin/components/admin/company-settings-cards.tsx` | `ytor/webb/app/chef/bolag` | bind om | Klipp StandardCard och admin-companies.css; journalen och borttagningen är kvar. |
| `apps/admin/components/admin/company-settings-flow.d.mts` | `ytor/webb/app/chef/bolag` | bind om | Typerna går in i samma TypeScript-fil som company-settings-flow.mjs, utan createStandardChoice. |
| `apps/admin/components/admin/company-settings-flow.mjs` | `ytor/webb/app/chef/bolag` | bind om | Klipp createStandardChoice och publishWords; borttagning kräver serverns förkontroll med kvitto och visar följden först. |
| `apps/admin/components/admin/company-team-flow.d.mts` | `ytor/webb/app/chef/bolag` | bind om | Typerna går in i samma TypeScript-fil som company-team-flow.mjs, och typerna ur studio-native-runtime.mjs byts. |
| `apps/admin/components/admin/company-team-flow.mjs` | `ytor/webb/app/chef/bolag` | bind om | Rollerna blir admin och member och restoreRoles stryks; efter ett osäkert svar står skrivningarna stilla tills teamet lästs om. |
| `apps/admin/components/admin/company-team-panel.tsx` | `ytor/webb/app/chef/bolag` | bind om | Klipp admin-companies.css och byt typerna ur studio-native-runtime.mjs mot dem i grund/bolag. |
| `apps/admin/components/admin/table-card-controls.tsx` | `ytor/webb/app/chef/bolag` | skriv om | Bara TableState och TableRemove är facit; chefen öppnar, pausar och tar bort ett spel men ändrar inte bolagets val (U6). |
| `apps/admin/components/admin/table-state.mjs` | `ytor/webb/app/chef/bolag` | bind om | labUrl byts, pending blir paused och de två revisionerna blir spelets enda; bolag och spel måste höra ihop och kvittot kontrolleras. |
| `apps/admin/app/admin/companies/[id]/settings/page.tsx` | `ytor/webb/app/chef/bolag/[id]/installningar/page.tsx` | bind om | Klipp standardTables och skriv in companyCrumbs här, eftersom company-pages.mjs raderas; journal och borttagning gäller bara det valda bolaget. |
| `apps/admin/app/admin/companies/[id]/page.tsx` | `ytor/webb/app/chef/bolag/[id]/page.tsx` | skriv om | Chefen kan öppna, pausa och ta bort bolagets spel men inte ändra bolagets val (U6); demolänk, Nytt spelbord och arkiverade bord klipps. |
| `apps/admin/app/admin/companies/[id]/team/page.tsx` | `ytor/webb/app/chef/bolag/[id]/team/page.tsx` | bind om | Ett team som inte går att läsa sägs vara oläst, inte tomt; companyCrumbs skrivs in här. |
| `apps/admin/app/admin/companies/error.tsx` | `ytor/webb/app/chef/bolag/error.tsx` | flytta | Ett läsfel säger att inget har ändrats och laddar om sidan. |
| `apps/admin/app/admin/companies/not-found.tsx` | `ytor/webb/app/chef/bolag/not-found.tsx` | flytta | Länken tillbaka pekas om till chefens bolagslista, och ordet arkiverat stryks. |
| `apps/admin/app/admin/companies/new/page.tsx` | `ytor/webb/app/chef/bolag/nytt/page.tsx` | bind om | Texten om vad bolaget får använda byts, eftersom scener tilldelas i studions steg 5. |
| `apps/admin/app/admin/companies/page.tsx` | `ytor/webb/app/chef/bolag/page.tsx` | bind om | Klipp arkiverade bolag och movedPage; listan läses ur grund/bolag och grund/publicering i stället för ur readAdminCatalog. |
| `apps/admin/components/admin/admin-system.mjs` | `ytor/webb/app/chef/drift` | bind om | Klipp AGENTS, systemTools och movedPage; beviset läses från spelservern, och en öppen sko visar bara sitt åtagande. |
| `apps/admin/components/admin/account-actions.mjs` | `ytor/webb/app/chef/konton` | bind om | labUrl byts mot den nya kontovägen och en ny spelare får ett bolag; ett osäkert svar skickas aldrig två gånger och ett stängt konto får ingen knapp för att öppnas. |
| `apps/admin/components/admin/account-tools.tsx` | `ytor/webb/app/chef/konton` | bind om | Formuläret Ny spelare får val av bolag, och varje spärr och stängning kräver en orsak. |
| `apps/admin/components/admin/admin-accounts.mjs` | `ytor/webb/app/chef/konton` | bind om | Klipp movedPage på rad 68; en lista som inte går att läsa ger null och får aldrig se ut som en tom lista. |
| `apps/admin/components/admin/admin-search.tsx` | `ytor/webb/app/chef/konton` | flytta | Läser searchHref ur admin-accounts.mjs, som tas in i samma steg. |
| `apps/admin/app/admin/accounts/page.tsx` | `ytor/webb/app/chef/konton/page.tsx` | bind om | Klipp movedPage och fliken i adressen; en lista som inte gick att läsa visas som fel, och saldot läses ur grund/planbok. |
| `apps/admin/app/admin/accounts/personal/page.tsx` | `ytor/webb/app/chef/konton/personal/page.tsx` | bind om | Sessionen prövas på servern, och en lista som inte gick att läsa visas som fel, aldrig som tom. |
| `apps/admin/app/admin/layout.tsx` | `ytor/webb/app/chef/layout.tsx` | bind om | Varje chefssida kräver session på servern; undantaget för inloggningen faller, eftersom den ligger utanför mappen chef. |
| `apps/admin/app/admin/page.tsx` | `ytor/webb/app/chef/page.tsx` | skriv om | Varje källa läses för sig, ett oläsbart värde blir aldrig noll och "Inget väntar" sägs bara när allt lästs; insats, resultat, rundor och spelare per bolag och valuta är nytt. |
| `apps/admin/app/admin/system/page.tsx` | `ytor/webb/app/chef/spelintegritet/page.tsx` | bind om | Beviset hämtas från spelservern, eftersom webben inte får läsa skon, och en öppen sko visar bara åtagandet; Verktyg och Intern lobby klipps. |
| `apps/admin/app/partner/login/page.tsx` | `ytor/webb/app/logga-in/page.tsx` | bind om | Går upp i den gemensamma inloggningen: bolagets konto kommer till bolagets yta och bara till en säker returadress, och authBase blir en fast adress. |
| `apps/admin/app/partner/set-password/page.tsx` | `ytor/webb/app/logga-in/valj-losenord/page.tsx` | bind om | Går upp i den gemensamma sidan; token får inte läcka genom referrer, och authBase blir en fast adress. |
| `apps/admin/components/partner/partner-copy.mjs` | `ytor/webb/app/spelbolag`, `ytor/webb/delar` | bind om | Utloggningens och skalets ord går till delar; menyn filtreras av samma behörighetskarta som servern, som måste nås genom en ren dörr i grund/bolag. |
| `apps/admin/components/partner/partner-operator-workspace.jsx` | `ytor/webb/app/spelbolag` | bind om | Klipp vyerna dealers, players, integration och help, utseendekvittot och importen av studio-history.mjs; byte av bolag eller konto ritar om allt. |
| `apps/admin/components/partner/partner-team-loader.mjs` | `ytor/webb/app/spelbolag` | bind om | Byt importen av brandingApiBase mot adressen direkt; bara åtgärder som servern tillåter visas. |
| `apps/admin/components/partner/partner-workspace-context.mjs` | `ytor/webb/app/spelbolag` | bind om | Klipp kontrollen av API-nycklar och paketrevision; rader från fel bolag eller konto avvisas. |
| `apps/admin/components/partner/partner-workspace.tsx` | `ytor/webb/app/spelbolag` | bind om | Byt de fasta adresserna till /admin-app, /admin och /lobby; listan visar bara kontots egna bolag. |
| `apps/admin/components/partner/views/overview.jsx` | `ytor/webb/app/spelbolag`, `ytor/webb/delar` | skriv om | CurrencySwitch går till delar, eftersom rapporten och chefens översikt också behöver den; en valuta i taget och inga påhittade tal. |
| `apps/admin/components/partner/views/partner-views.css` | `ytor/webb/app/spelbolag` | skriv om | Klipp stilarna för dealerkort och filmad förhandsvisning (rad 25-36). |
| `apps/admin/components/partner/views/reports.jsx` | `ytor/webb/app/spelbolag` | bind om | Hämta CurrencySwitch ur delar i stället för overview.jsx. |
| `apps/admin/components/partner/views/rooms.jsx` | `ytor/webb/app/spelbolag` | skriv om | Klipp bolagets standard och förhandsvisningen ur paketet; andra bolags och borttagna spel visas aldrig. |
| `apps/admin/components/partner/views/team.jsx` | `ytor/webb/app/spelbolag` | bind om | Rollerna blir två, admin och member; använd bekräftelsedialogen ur form.tsx, som låses medan åtgärden körs. |
| `apps/admin/components/table-card-flow.d.mts` | `ytor/webb/app/spelbolag` | skriv om | Typerna skrivs i samma TypeScript-fil som spelkortets klient. |
| `apps/admin/components/table-card-flow.mjs` | `ytor/webb/app/spelbolag` | skriv om | Sparandet i två steg blir en publicering; ett okänt svar läses om och skickas inte igen, och bolaget kan inte öppna det Scout har pausat. |
| `apps/admin/components/table-card.css` | `ytor/webb/app/spelbolag` | skriv om | Bara facit; stilarna för lager och film följer inte med. |
| `apps/admin/components/table-card.tsx` | `ytor/webb/app/spelbolag` | skriv om | Bara bolagets kort skrivs; chefen får egna knappar för att öppna, pausa och ta bort, utan att kunna ändra valen (U6). |
| `apps/admin/components/workspace-surface-page.tsx` | `ytor/webb/app/spelbolag` | bind om | Klipp gamla adresser, scope=company och lab-url.mjs; servern nekar vyn innan data skickas, och en utgången Scout-session faller inte till bolagets inloggning. |
| `apps/admin/lib/partner-data.mjs` | `ytor/webb/app/spelbolag` | skriv om | Sidan visar bara det egna bolagets spel och de vyer rollen får se; paket, banor och API-nycklar stryks. |
| `apps/admin/lib/partner-session-actions.mjs` | `ytor/webb/app/spelbolag` | bind om | Servern säger vilken identitet som avslutas, och sidan lämnas aldrig efter en halvgjord utloggning; de två kakorna blir en session. |
| `apps/admin/lib/rooms/partner-room-selection.d.mts` | `ytor/webb/app/spelbolag` | bind om | Går upp i den nya TypeScript-filen. |
| `apps/admin/lib/rooms/partner-room-selection.mjs` | `ytor/webb/app/spelbolag` | bind om | Lägena byts till draft, live, paused och removed, och scope=company tas bort; en ogiltig, dubbel eller främmande länk öppnar aldrig ett annat spel. |
| `apps/admin/lib/rooms/room-game-config-client.d.mts` | `ytor/webb/app/spelbolag` | skriv om | Går upp i den nya TypeScript-filen. |
| `apps/admin/lib/rooms/room-game-config-client.mjs` | `ytor/webb/app/spelbolag` | skriv om | Bara bolagets klient skrivs om; kvittot prövas mot bolag, spel och val, och ett oklart svar räknas aldrig som lyckat. |
| `apps/admin/lib/rooms/table-card.d.mts` | `ytor/webb/app/spelbolag` | skriv om | Går upp i den nya TypeScript-filen. |
| `apps/admin/lib/rooms/table-card.mjs` | `ytor/webb/app/spelbolag` | skriv om | Bara språk, gräns och stoppet före sändning är facit; lagren ersätts av ett val av tilldelad scen, och ett val som inte går visas med orsak. |
| `packages/navigation/partner-navigation.mjs` | `ytor/webb/app/spelbolag` | bind om | Stryk Integration (rad 24) och fliken för materialval; menyn styrs av samma behörighetskarta som servern. |
| `apps/admin/app/partner/[[...path]]/page.tsx` | `ytor/webb/app/spelbolag/[[...path]]/page.tsx` | bind om | Kräver session på servern, och urvalet room heter spel. |
| `apps/admin/components/partner-journal-loader.mjs` | `ytor/webb/delar` | bind om | Läses av både bolagets och chefens sidor; svaret prövas mot bolagets id, och åtgärdsnamnen byts mot den nya journalens. |
| `apps/admin/components/partner/partner-navigation-guard.mjs` | `ytor/webb/delar` | flytta | Läses av både bolagets arbetsyta och chefens vakt mot osparat arbete. |
| `apps/admin/components/partner/partner-session-actions.module.css` | `ytor/webb/delar` | bind om | Byt --sg-färgerna mot visning/utseende. |
| `apps/admin/components/partner/partner-session-actions.tsx` | `ytor/webb/delar` | flytta | Läses också av chefens skal, så orden från partner-copy.mjs måste ligga i delar; en obekräftad utloggning visas som fel. |
| `apps/admin/components/partner/views/overview-visuals.css` | `ytor/webb/delar` | bind om | Byt --sg-färgerna och klipp stilarna för scenens lilla bild (rad 53-67). |
| `apps/admin/components/partner/views/overview-visuals.tsx` | `ytor/webb/delar` | bind om | Diagram som även chefens översikt behöver; byt --sg-färgerna. |
| `apps/admin/components/partner/views/report-figures.mjs` | `ytor/webb/delar` | bind om | Räkna om från kronor med decimaler till hela ören ur settlements, annars visas beloppen hundra gånger för stora. |
| `apps/admin/components/portal/charts.tsx` | `ytor/webb/delar` | bind om | Byt --sg-färgerna som står direkt i koden (rad 13 och 22). |
| `apps/admin/components/portal/command-palette.css` | `ytor/webb/delar` | bind om | Stilen .sg-toaster (rad 67-74) flyttas till portal-toaster.tsx, så att kvittona klarar sig om sökpaletten stryks. |
| `apps/admin/components/portal/command-palette.tsx` | `ytor/webb/delar` | bind om | Byt animationerna ur portal/motion.tsx mot vanlig CSS; sökningen får bara navigera eller kopiera en länk. |
| `apps/admin/components/portal/form.css` | `ytor/webb/delar` | bind om | Byt --sg-färgerna mot visning/utseende. |
| `apps/admin/components/portal/form.tsx` | `ytor/webb/delar` | flytta | Den här bekräftelsedialogen behålls som den enda, eftersom den låses medan en åtgärd körs. |
| `apps/admin/components/portal/palette-items.mjs` | `ytor/webb/delar` | skriv om | Behåll sökfunktionerna och bolagsfiltret; chefens adresser skickas in som argument, så att delar inte läser app/chef. |
| `apps/admin/components/portal/portal-shell.tsx` | `ytor/webb/delar` | bind om | Klipp usePageMotion (rad 11 och 72) och ess-märkets rörelse. |
| `apps/admin/components/portal/portal-toaster.tsx` | `ytor/webb/delar` | bind om | Utseendet ligger i command-palette.css:67-74 och måste följa med. |
| `apps/admin/components/portal/portal.css` | `ytor/webb/delar` | bind om | Byt --sg-färgerna och klipp stilarna för dealerkort och film (rad 252-268); regeln för minskad rörelse (rad 349) följer med. |
| `apps/admin/components/portal/ui.tsx` | `ytor/webb/delar` | flytta | Dess egen ConfirmDialog (rad 139-152) saknar låsning och ersätts av den i form.tsx. |
| `apps/admin/test/access/partner-view-access.test.mjs` | `ytor/webb/prov` | bind om | Direkt adress ger nej för fel roll och fel bolag, och svaret bär bara rollens delar; fallen om API-nycklar (rad 261, 301, 317) stryks. |
| `apps/admin/test/admin/account-actions.test.mjs` | `ytor/webb/prov` | bind om | Chefens kontosida: orsak och bekräftelse krävs och bara ett bekräftat svar räknas; ritade vyer blir webbläsarprov. |
| `apps/admin/test/admin/admin-arkiv-konto.test.mjs` | `ytor/webb/prov` | bind om | Behåll att stänga ett konto (rad 44-91); stryk arkiverade bolag och länken till gamla Admin (rad 108-144). |
| `apps/admin/test/admin/admin-companies.test.mjs` | `ytor/webb/prov` | bind om | Behåll rad 21, 28, 104 och 110: läst revision skickas och bara ett bekräftat läge godtas; stryk publiceringskort och demolänk. |
| `apps/admin/test/admin/admin-company-pages.test.mjs` | `ytor/webb/prov` | bind om | Behåll rad 48-116, 172-209 och 343 om att skapa bolag, bjuda in och ta bort; stryk standard för nya spel och arkivet. |
| `apps/admin/test/admin/admin-ny-sidor.test.mjs` | `ytor/webb/prov` | bind om | Ett värde som inte går att läsa blir aldrig en nolla (rad 62); stryk klippluckor, kortlekar och verktygslistan. |
| `apps/admin/test/admin/admin-pages.test.mjs` | `ytor/webb/prov` | bind om | Behåll nonce och säker retur (rad 12-64, 124); stryk menyn och gamla adresser (rad 72-109). |
| `apps/admin/test/admin/palette-items.test.mjs` | `ytor/webb/prov` | bind om | Bolagets sökning visar bara egna spel och rollens sidor (rad 11, 40, 54); stryk Admins scener och material. |
| `apps/admin/test/navigation/partner-navigation-guard.test.mjs` | `ytor/webb/prov` | flytta | Osparat arbete ger en fråga, en gång. |
| `apps/admin/test/navigation/workspace-surface-pages.test.mjs` | `ytor/webb/prov` | bind om | 401 till inloggning, 403 utan data och 404 för okänt bolag; valet av svar läggs i en ren funktion i stället för Nexts kompilator. |
| `apps/admin/test/operators/partner-journal-loader.test.mjs` | `ytor/webb/prov` | flytta | Klienten avvisar en journal för ett annat bolag. |
| `apps/admin/test/operators/partner-session-actions.test.mjs` | `ytor/webb/prov` | bind om | En halv utloggning går att göra om säkert (rad 81); vyproven på rad 105, 126 och 157 blir webbläsarprov. |
| `apps/admin/test/operators/partner-team-loader.test.mjs` | `ytor/webb/prov` | bind om | Behåll laddarens fall (rad 59-93, 181-200): läst revision skickas och e-post visas aldrig; vyerna blir webbläsarprov. |
| `apps/admin/test/operators/partner-workspace-visual.test.mjs` | `ytor/webb/prov` | bind om | Behåll siffrorna och kontrollen av främmande rader (rad 137, 164, 334); dealerkort, loop och hjälp stryks. |
| `apps/admin/test/rooms/partner-room-selection.test.mjs` | `ytor/webb/prov` | bind om | En länk öppnar bara bolagets eget spel och byts aldrig tyst (rad 21); serverns prövning av valet får ett nytt prov i grund/publicering. |
| `apps/admin/test/rooms/room-limit-profiles.test.mjs` | `ytor/webb/prov` | flytta | Gränssnittets insatsnivåer läses ur spel/blackjack/kontrakt och kopieras aldrig. |

## Etapp 6, steg 3

| Dagens fil | Ny plats | Sätt | Not |
|---|---|---|---|
| `apps/admin/lib/studio-jobs-store.mjs` | `grund/jobb` | skriv om | Facit är enqueue, enqueueMany, get, list och requestCancel; två samtidiga klick ger ett jobb, och snabbkedja, tal och GPU-platser stryks. Strykningen av GPU-platserna väntar på ägarens ord: GPU-kedjan behålls tills han säger annat. |
| `packages/studio-registry/server/studio-jobs-contract.mjs` | `grund/jobb` | skriv om | Ett betalt jobb har ett enda försök; jobbtyperna för film, tal och GPU stryks, och hemligheter måste tas bort ur feltexten. Strykningen av jobbtyperna väntar på ägarens ord: GPU-kedjan behålls tills han säger annat. |
| `services/studio-worker/lib/queue.mjs` | `grund/jobb` | skriv om | Ett jobb hämtas av högst en worker, och en worker som tappat jobbet kan aldrig skriva över det (worker_id och försöksnummer). |
| `test/fixtures/studio-job-queue-sql-checks.mjs` | `grund/jobb/prov` | skriv om | Två workers får aldrig samma jobb, en worker som tappat jobbet kan inte skriva över det och övergivna jobb köas om; skrivs som vanliga test() mot jobs. |
| `services/studio-worker/lib/config.mjs` | `tjanster/dealerworker`, `grund/databas` | skriv om | SHUTDOWN, workerKey och rollkontrollen vid start överlever; rollfrågan (rad 101-106) är SQL och måste ligga i grund/databas. |
| `services/studio-worker/kinds/snabblage.mjs` | `tjanster/dealerworker/jobb` | skriv om | Bara stegstarten (rad 173-233 och 304-359) är facit: Pythonsteget får inga hemligheter, dödas i tid och hålls inom containerns minne. |
| `services/studio-worker/lib/runner.mjs` | `tjanster/dealerworker/jobb` | skriv om | Omköning vid stopp bara när jobbtypen har försök kvar, så att ett betalt anrop aldrig görs två gånger; journalen byts mot jobs.progress och purchases. |

## Etapp 7

| Dagens fil | Ny plats | Sätt | Not |
|---|---|---|---|
| `tools/db-snapshot.mjs` | `grund/databas` | bind om | Schemalistan (rad 29) byts till de fem nya; läsningen är skrivskyddad och ingen rad lämnar databasen. |
| `docs/operations/ENVIRONMENT-RESTORATION.md` | `grund/databas/LAS-MIG.md` | skriv om | Bara backup och återställning i Neon (rad 42-73) skrivs om, som ett avsnitt i filen från etapp 4; namnen i gallringslistan (rad 247-252) måste in i driftregistret redan i etapp 3. |
| `test/storage/db-snapshot.mjs` | `grund/databas/prov` | bind om | Följer tools/db-snapshot.mjs, som bär SQL och därför bör ligga i grund/databas; schemalistan på rad 18 byts till de fem nya. |
