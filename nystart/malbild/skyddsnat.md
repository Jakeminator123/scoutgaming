# Skyddsnätet: prov och beteenden som måste överleva

**Slutsats.** Av dagens 739 provfiler bärs 133 över i sak: 63 kan flyttas och 70 måste bindas om. Kraven i ytterligare 37 filer skrivs som nya prov mot den nya modellen. Resten försvinner. Tre saker måste göras innan koden flyttas: ett rent grundschema, en neutral fixtur och en rigg med riktig PostgreSQL som körs på varje PR.

Fyra fynd styr ordningen:
1. Den tunga regressionen, där prov av regler, pengar och riktig databas ligger, körs i dag inte på en vanlig PR och inte vid push till main. Den körs på söndagar eller för hand (`tools/ci-changes.mjs:47-52`, `.github/workflows/croupier.yml:5-18`).
2. Fyra prov kräver att ett presentationsfel rullar tillbaka rundan. Det är motsatsen till det skyddade beteendet. De proven ska vändas, inte flyttas (avsnitt 2.1).
3. Provet med slumpade rundor (fuzz) och provet av delade händer går genom solobordet. De måste bindas om innan solobordet raderas (avsnitt 2.2).
4. Sju av de starkaste databasprovfilerna innehåller inga `test()`. Kör man dem med `node --test` blir de gröna utan att ha provat något (avsnitt 4).

**Så läses dokumentet.** Koden är läst på commit 84e9bc44f, som bara skiljer sig från 09a3002b0 i mappen `nystart/`. Inga prov har körts, så inget prov är bekräftat grönt eller rött. All klassning av prov är **Bedömning**. Den bygger på provens importer, provnamn och lästa delar, inte på att varje fil är läst från början till slut.
- **Flytta**: provet importerar bara kod som blir kvar. Adresser och TypeScript ändras, påståendena behålls.
- **Bind om**: påståendena behålls, men fixtur eller import pekar på kod som raderas.
- **Nytt**: kravet gäller, men provet är skrivet mot en modell som försvinner, eller så saknas prov.
- **Förkortningar i sökvägar**: `BJ/` = `services/game/games/blackjack/`, `ROOM/` = `services/game/shared-room/`, `T/` = `test/`, `AT/` = `apps/admin/test/`.

## 1. Acceptanskrav per del av produkten
### 1.1 Spelregler och sko
Slutsats: reglerna har starka prov som nästan alla kan flyttas. Bara de prov som går genom solobordet måste bindas om.

| Nr | Beteende | Dagens kod | Dagens prov | Åtgärd |
|---|---|---|---|---|
| R1 | Servern ensam avgör kort, sko, utfall och utbetalning; klienten skickar kommandon och ritar svaret. | `BJ/core.mjs`, `BJ/round.mjs` | `T/blackjack/blackjack-core.mjs`, `T/blackjack/shared-table-client-snapshot.mjs` | Flytta |
| R2 | Reglerna är 8 lekar, dealern stannar på mjuk 17, 3:2, försäkring 2:1, högst fyra händer, delade ess får ett kort och sju boxar. | `BJ/core.mjs`, `BJ/round.mjs` | `T/blackjack/blackjack-core.mjs`, `T/blackjack/split-rules.mjs` | Flytta / bind om |
| R3 | Sidoinsatserna Perfect Pairs och 21+3 betalar enligt fasta tabeller. | `BJ/core.mjs` | `T/blackjack/blackjack-sidebets.mjs:59,134` | Flytta |
| R4 | Skon har 416 kort, bränner ett, byts efter kort 312 och blandas aldrig mitt i en runda. | `packages/shared/blackjack-shoe-rules.mjs:1` | `T/blackjack/blackjack-core.mjs:68,246,367,397` | Flytta |
| R5 | Slumpade rundor bryter aldrig regler, saldo eller kortens antal. | `BJ/core.mjs:183` (`step`) | `T/blackjack/fuzz-blackjack.mjs` (3 000 rundor, fast frö) | Bind om |
| R6 | Spelkärnan importerar inte yta, nät, presentation eller egen slump. | `tools/core-boundary.mjs` | `T/games/core-boundary.mjs:13,74,107,140` | Bind om |
| R7 | Insatsgränser och tider valideras på servern och kommer bara från motorns profiler. | `BJ/table/coordinator.mjs` | `T/blackjack/table-limit-profiles.mjs`, `AT/rooms/room-limit-profiles.test.mjs` | Flytta |
### 1.2 Slump och bevis
Slutsats: proven av slumpgeneratorn kan flyttas. Provet som knyter slumpen till spelet drar in solobordet och roulette och måste bindas om.

| Nr | Beteende | Dagens kod | Dagens prov | Åtgärd |
|---|---|---|---|---|
| S1 | Slumpen är kryptografisk, dras utan snedvridning och ger kvitto per dragning. | `packages/game-rng/index.mjs` | `T/games/rng/game-rng.mjs:88,111,185`, `T/games/rng/rng-sample.mjs` | Flytta |
| S2 | Frö och återspelning vägras i produktion. | `packages/game-rng/index.mjs` | `T/games/rng/game-rng.mjs:19`, `T/games/rng-integration.mjs:48,250` | Flytta / bind om |
| S3 | Ett fel i slumpkällan rullar tillbaka hela transaktionen, och ett utfall dras aldrig om tyst. | `services/game/games/secure-random.mjs` | `T/games/rng/game-rng.mjs:200` (dragningen stoppas); återrullning genom databasen såg jag inget prov av | Flytta och nytt |
| S4 | Skon har ett åtagande före första draget och ett bevis efteråt; en öppen sko visar bara åtagandet. | `BJ/shoe-proof.mjs` | `T/blackjack/blackjack-core.mjs:68,278`, `T/blackjack/blackjack-table.mjs:1018`, `AT/rooms/shared-table-proof-readout.test.mjs:52,71` | Flytta / bind om |
| S5 | Revisionskedjan går inte att ändra, och en ofullständig kedja skiljs från en bruten. | `BJ/table/audit-chain.mjs` | `T/blackjack/blackjack-table.mjs:948`, `AT/rooms/shared-table-proof-readout.test.mjs:98,105,200` | Bind om / flytta |
| S6 | Dealerns dolda kort och skons ordning lämnar aldrig servern före avslöjandet, inte heller i val av rörelse. | `ROOM/shared-room-channel.mjs`, `ROOM/shared-room-command-contract.mjs` | `T/rooms/shared-room-channel.mjs:196`, `T/rooms/shared-room-command-contract.mjs:119,150`, `T/blackjack/blackjack-presentation.mjs:172` | Flytta / bind om; nytt för 3D-rörelser |
### 1.3 Plånbok och avräkning
Slutsats: skyddet ligger både i koden och i databasen, och båda lagren måste provas mot riktig PostgreSQL.

| Nr | Beteende | Dagens kod | Dagens prov | Åtgärd |
|---|---|---|---|---|
| P1 | Rumsläge, plånbok, kvitto, revision och utkorg sparas i en transaktion eller inte alls. | `BJ/table/postgres-store.mjs` | `T/blackjack/postgres-shared-table.mjs`, `T/blackjack/shared-postgres-transaction.mjs` | Flytta |
| P2 | Varje pengaeffekt har en unik nyckel, och databasen stoppar dubbel in- och utbetalning även om koden har fel. | `ops/neon-game/008-shared-wallet.sql:7`, `BJ/table/postgres-wallet.mjs` | `T/fixtures/shared-wallet-sql-checks.mjs:68,79,94,104` | Flytta |
| P3 | Reservationer räknas av från tillgängligt saldo, även mellan två rum samtidigt. | `BJ/table/postgres-wallet.mjs` | `T/fixtures/shared-wallet-sql-checks.mjs:38,48`, `T/blackjack/blackjack-table.mjs:528,978` | Flytta / bind om |
| P4 | Belopp räknas i hela ören; bråkdelar och osäkra heltal avvisas och avrundas aldrig bort. | `services/game/storage/postgres-store.mjs` | `T/storage/postgres-persistence.mjs:171` | Bind om |
| P5 | Exakt en avräkning sker per runda, även när rundan avbryts eller motorn startas om. | `BJ/table/coordinator.mjs` | `T/blackjack/postgres-shared-table.mjs:258`, `T/blackjack/table-state-recovery.mjs:59`, `T/blackjack/shared-table-settled.mjs` | Flytta |
| P6 | Ett presentationsfel får aldrig stoppa eller rulla tillbaka ett utfall. | Bryts i dag: `BJ/table/coordinator.mjs:147-157` | Fel riktning: `T/blackjack/blackjack-table.mjs:306`; rätt riktning: rad 761 | Vänd och skriv nytt |
| P7 | Spelaren ser bara sin egen historik, och valutor läggs aldrig ihop. | `services/game/storage/async-player-results.mjs`, `apps/admin/components/admin/lib/economy-journal.mjs` | `T/access/player-history.mjs`, `T/access/player-results.mjs`, `apps/admin/components/admin/lib/economy-journal.test.mjs:5,53` | Flytta / bind om |
### 1.4 Delat bord och samtidighet
Slutsats: detta är den dyraste delen att återskapa och ska flyttas med minsta möjliga ändring.

| Nr | Beteende | Dagens kod | Dagens prov | Åtgärd |
|---|---|---|---|---|
| D1 | Lås tas alltid i ordningen globalt, rum, spelare, och i sorterad ordning. | `BJ/table/coordinator.mjs`, `BJ/table/postgres-store.mjs` | `T/blackjack/shared-postgres-transaction.mjs:73` | Flytta |
| D2 | Samma kommando-id ger samma svar vid omförsök och omstart; ett återanvänt id med annat innehåll nekas. | `BJ/table/coordinator.mjs` | `T/blackjack/postgres-shared-table.mjs:258`, `T/blackjack/postgres-shared-command.mjs:183,201` | Flytta / bind om |
| D3 | Behörighet prövas efter låsen och före kvittot, så en återkallad session får inte ens ett gammalt svar. | `ROOM/shared-room-command.mjs`, `ROOM/shared-room-access.mjs` | `T/rooms/shared-room-command-service.mjs:80,123`, `T/blackjack/shared-table-command-authority.mjs:98,144` | Bind om / flytta |
| D4 | Två motorer kan överlappa vid en driftsättning utan fel på pengar eller platser. | `BJ/table/coordinator.mjs` | `T/rooms/shared-room-overlap.mjs:69,144` | Bind om |
| D5 | Händelser skickas först efter commit och med stigande version per rum. | `BJ/presentation/outbox-presentation.mjs` | `T/presentation/runtime/postgres-presentation-receiver.mjs`, `T/rooms/shared-room-command-service.mjs:110` | Flytta / bind om |
| D6 | En pågående runda behåller regler, gränser och utseende; en ny version gäller från nästa runda. | `BJ/table/coordinator.mjs` | `T/blackjack/blackjack-table.mjs:990`, `T/blackjack/table-limit-profiles.mjs:81`, `T/blackjack/shared-table-settled.mjs:167` | Flytta / bind om; nytt för spelversion |
| D7 | En frånvarande spelare får inga beslut, och bordet väntar inte ut handen. | `BJ/table/coordinator.mjs` | `T/blackjack/table-player-actions.mjs:372,391,417,440` | Flytta |
| D8 | Vid fullt bord får väntande spelare plats enligt fasta regler efter rundan. | `BJ/table/coordinator.mjs` | `T/blackjack/shared-table-full.mjs:106,141,205,333` | Flytta |
| D9 | En återanslutande spelare får exakt sparat läge; ett äldre läge eller en annan spelares läge avvisas. | `services/game/public/shared-room-client.mjs` | `T/rooms/shared-room-client.mjs:171,212`, `T/rooms/shared-room-channel.mjs:184` | Bind om |
| D10 | Klienten hittar aldrig på saldo eller kort, och ett osäkert svar behåller samma kommando-id. | `services/game/public/shared-room-command-client.mjs` | `T/rooms/shared-room-command-client.mjs:86,119` | Flytta |
| D11 | Knappar visas först när servern bekräftat bordet och tillåter handlingen. | `services/game/public/shared-room-app.mjs` | `T/rooms/shared-room-app.mjs:68,101,186` | Bind om (123 prov, nytt gränssnitt) |
| D12 | 24 timmars paus frågar först, fungerar i alla faser och respekteras av servern. | `services/game/public/shared-room-view.mjs` | `T/rooms/shared-room-layout.mjs:432`, `T/rooms/shared-room-command-service.mjs:164,171` | Bind om |
| D13 | Realtidskanalen släpper bara in exakt väg, värd, ursprung och kaka och svarar öppen först när motorn gjort det. | `apps/speech/service.mjs`, `ROOM/shared-room-upgrade.mjs` | `T/rooms/shared-room-upgrade.mjs:46,84,98`, `T/speech/generated/platform-native-websocket.mjs:92,142` | Flytta / bind om |
| D14 | Bryggan har tak för buffert, bevarar första stängningskoden och skickar aldrig om. | `packages/server-transport/socket-core.mjs` | `apps/web/test/platform-websocket.mjs:128,205,253` | Bind om (bara importen på rad 9) |
| D15 | Vid avstängning sparas pågående kommandon innan databasen stängs. | `services/game/graceful-shutdown.mjs` | `T/delivery/server-shutdown.mjs:80,123,148`, `T/rooms/shared-room-command-service.mjs:144` | Bind om (fixturen laddar tal) |
### 1.5 Inloggning och sessioner
Slutsats: proven är breda och går till stor del att flytta. Inloggning med API-nyckel och startlänk faller bort.

| Nr | Beteende | Dagens kod | Dagens prov | Åtgärd |
|---|---|---|---|---|
| I1 | Kontots roll läses om vid varje anrop, och byte av roll, lösenord eller status stänger gamla sessioner direkt. | `packages/studio-access/studio-native-auth.mjs`, `ops/neon-game/product-schema.sql:48-58` | `AT/access/studio-native-auth.test.mjs:124,139,163,190`, `T/access/studio-native-auth-actions.mjs` | Bind om / flytta |
| I2 | Sessionskakor är HttpOnly och Secure och sparas bara som digest; Scouts, bolagets och spelarens kakor godkänner aldrig varandra. | `services/game/storage/async-player-auth.mjs` | `T/access/player-auth.mjs`, `T/access/craig-login.mjs`, `AT/access/partner-session.test.mjs:154,174` | Flytta / bind om |
| I3 | Försök har tak i databasen, och svaret avslöjar inte om kontot finns. | `apps/admin/lib/studio-native-auth-actions.mjs` | `T/access/player-auth-limiter.mjs:28,50`, `T/access/player-registration.mjs:73,90` | Flytta |
| I4 | Ett inloggningsnamn är unikt över alla kontotyper. | `packages/studio-access/server/account-credentials.mjs` | `T/access/account-credentials.mjs:71` | Flytta |
| I5 | Länkar för inbjudan och nytt lösenord gäller en gång och sparas hashade; mejl går först efter commit. | `apps/admin/lib/studio-native-auth-actions.mjs` | `AT/access/partner-set-password.test.mjs:163,195`, `T/access/studio-admin-accounts.mjs:46,63,79` | Flytta |
| I6 | Skrivande anrop kräver eget ursprung och rätt värd. | `apps/admin/lib/studio-native-request.mjs` | `AT/access/studio-native-request.test.mjs:84,153,166` | Bind om |
| I7 | En ny spelare registrerar sig och kommer tillbaka till bordet den kom från, aldrig till en främmande adress. | `packages/navigation/game-entry.mjs` | `T/access/player-registration.mjs:225`, `T/access/game-entry-contract.mjs` | Flytta / bind om |
| I8 | Kommandon från Scout till motorn är signerade med tid och engångsnyckel; omspelning krediterar aldrig två gånger. | `services/game/studio/studio-game-commands.mjs` | `T/rooms/studio-game-commands.mjs:44,51,63,75,88` | Bind om |
### 1.6 Bolag och behörighet
Slutsats: behörighetspolicyn kan flyttas som den är. Rollerna redaktör och läsare i bolaget är dagens; om de blir kvar avgörs i målbilden för roller.

| Nr | Beteende | Dagens kod | Dagens prov | Åtgärd |
|---|---|---|---|---|
| B1 | Bolagets roller prövas på servern vid varje anrop; menyn är inget skydd. | `packages/studio-access/server/partner-access-policy.mjs` | `T/access/partner-access-policy.mjs:42,76,119,152`, `AT/access/partner-permission-matrix.test.mjs:200,230` | Flytta / bind om |
| B2 | Sista administratören kan inte tas bort, och ingen kan ändra sig själv. | `packages/operators/server/operator-store.mjs` | `T/operators/partner-team-postgres.mjs`, `T/access/partner-access-policy.mjs:152,240`, `AT/operators/partner-team-api.test.mjs` | Bind om / flytta |
| B3 | Varje ändring kräver läst revision; två samtidiga ändringar ger en vinnare och en konflikt. | `packages/studio-registry/server/storage-contract.mjs` | `T/operators/operator-store.mjs`, `AT/rooms/room-release.test.mjs:317` | Nytt |
| B4 | Journalraden skrivs i samma transaktion som ändringen och med serverns aktör. | `packages/operators/server/operator-store.mjs` | `AT/operators/operator-audit.test.mjs:15,33,47`, `T/operators/operator-portal-postgres.mjs:172` | Flytta / bind om |
| B5 | Chef och utvecklare är ett konto med två vyer; båda når alla bolag, och en ny roll får ingenting som förval. | `packages/studio-access/studio-access-policy.mjs` | `AT/access/studio-access-policy.test.mjs` (dagens roller) | Flytta och utöka |
| B6 | En stängd spelare kan inte öppnas igen, och saldo, historik och bevis raderas aldrig med kontot. | `packages/storage/server/player-administration.mjs:26` | `T/storage/postgres-persistence.mjs:318,393-395` (hoppas över utan inställning) | Nytt |
### 1.7 Bolagsisolering
Slutsats: isoleringen ska provas i tre lager: policy, SQL-frågor och databasens egna regler. Det tredje lagret är delvis nytt.

| Nr | Beteende | Dagens kod | Dagens prov | Åtgärd |
|---|---|---|---|---|
| O1 | Varje läsning och skrivning är avgränsad till bolaget, och fel bolag får nej utan ledtråd. | `packages/operators/server/operator-store.mjs` | `T/access/partner-access-policy.mjs:31`, `T/operators/operator-store.mjs:263,295`, `T/operators/operator-portal-postgres.mjs:154` | Flytta / nytt / bind om |
| O2 | En spelare släpps bara in i ett spel hos sitt eget bolag. Scouts spelare släpps in hos alla aktiva bolag. Ett annat bolags spelare får nej, även vid återanslutning och under lås. (Ändrat av ledaren efter ägarens beslut 29 december. Underlaget sa bara eget bolag.) | `services/game/access/partner-operator.mjs`, `ROOM/shared-room-access.mjs` | `T/rooms/shared-room-access.mjs:574,586,612,624` | Bind om |
| O3 | En spelare tillhör exakt ett bolag, Scout inräknat, och ett felaktigt värde godtas aldrig. | `packages/storage/server/player-operator.mjs` | `T/storage/player-operator-migration.mjs:247` | Nytt som databasregel |
| O4 | Lobbyn visar bara aktiva bolags öppna spel, och trasig data ger tom lista. | `services/game/operators/public-operators.mjs`, `packages/operators/server/public-rooms.mjs` | `T/operators/public-operators.mjs:11,83,110,137` | Bind om |
| O5 | Okänt bolag, okänt spel och lagringsfel ger samma svar till en utomstående. | `services/game/operators/table-address-api.mjs` | `T/operators/table-address-api.mjs:93,136` | Bind om |
| O6 | Bolagets rapport räknar bara egna spel och säger när perioden är avkortad. | `apps/admin/lib/partner-game-readout.mjs` | `AT/operators/partner-game-readout.test.mjs:72,86,127,188` | Flytta |
| O7 | Appens databasroll kan inte ändra schema, plånboksjournal, revision eller publicerade versioner. | `ops/neon-game/roles/matrix.mjs` | `T/storage/database-roles.mjs:345,445,766` | Bind om |
### 1.8 Publicering av spel
Slutsats: här bärs kraven över men nästan inga filer. Dagens prov är skrivna mot frysta paket, och paketkedjan raderas.

| Nr | Beteende | Dagens kod | Dagens prov | Åtgärd |
|---|---|---|---|---|
| U1 | Scenversion och spelversion ändras aldrig efter publicering; databasen vägrar också. | `packages/operators/server/operator-store.mjs` | `T/operators/operator-store.mjs:885,898` | Nytt |
| U2 | Ny version, pekare och journal skrivs i samma transaktion, och ett fel i sista steget rullar tillbaka allt. | `packages/operators/server/operator-store.mjs` | `AT/rooms/room-release.test.mjs:718,888`, `T/fixtures/room-game-config-sql-checks.mjs:93,105,123` | Nytt; SQL-kontrollerna binds om |
| U3 | Skapa och publicera har en idempotensnyckel, så dubbla klick ger ett spel. | `apps/admin/lib/rooms/presentation-room-api.mjs` | `AT/rooms/presentation-room-api.test.mjs:449,459` | Nytt |
| U4 | Bolaget kan bara välja scener det har fått, och servern prövar valet igen vid publicering. | `apps/admin/lib/partner-assignment.mjs` | `AT/operators/company-allowed-publication.test.mjs:117`, `AT/rooms/partner-room-selection.test.mjs:21` | Nytt / bind om |
| U5 | Bolaget publicerar utan Scouts godkännande, och en läsare i bolaget får inte publicera. | `apps/admin/lib/partner-table-api.mjs` | `AT/operators/partner-table-actions.test.mjs:28,153,186` | Bind om |
| U6 | Chefen kan öppna, pausa och ta bort ett spel men inte ändra bolagets val. | `apps/admin/lib/resource-lifecycle-api.mjs` | `AT/rooms/room-lifecycle.test.mjs:87,106,121,127` (öppna och pausa) | Bind om; förbudet är nytt |
| U7 | Borttagning kräver förkontroll med kvitto och visar följden först. | `apps/admin/lib/permanent-deletion-api.mjs` | `AT/media/lifecycle/permanent-deletion.test.mjs`, `AT/dealers/dealer-archive-impact.test.mjs` | Nytt |
| U8 | En privat fil lämnas ut först efter behörighetskontroll och när innehållet stämmer med sparad sha256. | `packages/studio-registry/server/private-media-contract.mjs` | `T/media/private-media-revalidation.mjs:12,23,35`, `AT/media/registry/admin-media-response.test.mjs:63,75` | Flytta / nytt |

## 2. Prov som går genom kod som raderas
Slutsats: fem bindningar måste lösas innan den gamla koden tas bort. Annars tystnar proven samtidigt som koden de skyddar flyttas.
### 2.1 Presentationsfel som rullar tillbaka en runda (vänds)
- Koden är `BJ/table/coordinator.mjs:147-157`. Kommentaren på rad 148 säger att ett fel rullar tillbaka motor, plånbok och revision. Anropen ligger på rad 172 och 216, och filen importerar `native-room-game-budget.mjs` på rad 12.
- Proven som kräver detta är `T/blackjack/blackjack-table.mjs:306`, `:321`, `:333` och `:1037`.
- Krav på det nya: motorn räknar ut utfallet, sparar det och lägger fakta i utkorgen. Tiderna kommer från spelversionen, inte från en films längd. Fel i rörelser eller 3D-scen syns bara i loggen och på skärmen.
- Nytt prov: låt rörelsevalet kasta fel vid insats, beslut och avräkning. Kortlek, saldo, journal och kvitto ska bli identiska med en körning utan fel. Utgå från `T/blackjack/blackjack-table.mjs:761` och `T/blackjack/blackjack-presentation.mjs:347`, som redan har rätt riktning.
### 2.2 Solobordet
| Prov | Rad | Vad som krävs |
|---|---|---|
| `T/blackjack/fuzz-blackjack.mjs` | 17 | Byt `command` och `newGame` mot `newGame`, `step` och `publicView` i `BJ/core.mjs:174,183,108`. Kärnan kräver uttryckliga gränser, reservationer och slumpport, så provet behöver en liten plånboksmodell. Behåll frö och antal rundor. |
| `T/blackjack/split-rules.mjs` | 37 | Byt `NativeRound` mot `Round` i `BJ/round.mjs:60`. Soloklassen ärver `Round` och skiljer bara i sidoresultaten (`BJ/native/shoe-game.mjs:13-18`). Filen saknar `test()` och ska få det. |
| `T/games/rng-integration.mjs` | 12-14 | Ta bort solobord och roulette. Fallen på rad 88, 169, 180 och 236 skrivs mot det delade bordet eller stryks. |
| `T/storage/postgres-persistence.mjs` | 11, 22 | Behåll öresregler och transaktioner. Stryk solobord, chattminne och partner-API. |
| `T/storage/database-roles.mjs` | 27, 35 | Provet av approllens rättigheter ska spela en runda på det delade bordet i stället. |
| `T/blackjack/table-http.mjs` | hela | Provet går bara mot `/api/table`, alltså solobordet, trots att granskningen satte det som kvar. Skriv ett nytt prov över HTTP och WebSocket mot det delade bordet: insats, omförsök, omstart, avräkning och skobyte. |
| `T/storage/postgres-native-table.mjs` | 147 | Filen raderas, men fallet prövar att utfallsloggen aldrig tränger ut pengaraderna ur adminjournalen. Skriv in det i det delade bordets prov. |
### 2.3 Paketkedjan och namngivna dealrar
Slutsats: tre fixturer bär nästan all bindning. Ersätts de av den neutrala fixturen i avsnitt 3 kan de flesta prov behålla sina påståenden.

| Fixtur | Vad den drar in | Läsare som ska överleva |
|---|---|---|
| `T/fixtures/native-room-game-material.mjs:63` | Paketbudget och förvald dealer `dragan` | `T/blackjack/blackjack-table.mjs:14-20`, `T/rooms/shared-room-access.mjs:8-21`, `T/rooms/shared-room-command-service.mjs:11-14`, `T/presentation/runtime/postgres-presentation-flow.mjs:12-21` |
| `AT/fixtures/cloud-presentation.mjs:1-3` | Dagens projekt- och scenmodell | `AT/access/partner-session.test.mjs:3`, `AT/access/partner-permission-matrix.test.mjs:12-15`, `AT/access/partner-view-access.test.mjs:11-14`, `AT/operators/partner-admin-workspace.test.mjs:10-14`, `AT/rooms/room-lifecycle.test.mjs:4-14`, `T/rooms/shared-room-service.mjs:5-10` |
| `T/fixtures/portrait-room-entry.mjs` | Dealrarna linnea, amira och astrid | `T/operators/public-operators.mjs` |

- 86 av de 176 kvarvarande provfilerna innehåller minst ett av de dealer- eller personnamn jag sökte på. En del träffar är vanliga personnamn på testspelare. **Bedömning:** i de flesta filer räcker ett namnbyte.
- `T/rooms/shared-room-app.mjs:15` läser en filmad profil. `T/rooms/shared-room-overlap.mjs` importerar `tools/shared-room-f11-observer.mjs`, som raderas; mätningen kan strykas utan att beteendet försvagas.
### 2.4 Film, tal och chatt i prov som ska vara kvar
| Prov | Rad | Vad som krävs |
|---|---|---|
| `T/blackjack/blackjack-presentation.mjs` | 10, 13-15 | Stryk fallen på rad 256, 287, 317 och 397. Behåll dolda kort och återuppspelning. |
| `T/access/game-entry-auth-http.mjs` och `T/blackjack/blackjack-entry-http.mjs` | 20 och 108 | Ta bort talfixturen ur starten av motorn. |
| `T/speech/generated/platform-native-websocket.mjs` | 18, 114-115, 309-310 | Behåll dörrvakten och stängningskoderna. Stryk talrelät på rad 300. |
| `T/access/player-results.mjs` | 4-5 | Stryk fallen på rad 139 och 155. |
| `T/rooms/shared-room-channel.mjs` | 44, 57, 459, 482, 497, 523 | Stryk reaktioner, inspelade repliker, chatt och tal. Övriga fall behålls. |
| `T/delivery/cloud-config.mjs` | 9, 57 | Stryk talets miljövariabler. Behåll regeln att en ofullständig start stoppas. |
### 2.5 Engångsskript och skydd med fel adress
- `T/fixtures/pglite-pool.mjs:7` importerar `tools/prepare-api-key-operator.mjs` för att bygga schemat. Jag räknade 67 filer som använder fixturen; granskningen säger 68. Raderas skriptet först faller alla på en gång.
- `T/storage/database-roles.mjs:24-25,108` och `T/storage/migration-ledgers.mjs:15-16,156` använder flera sådana skript. Grundschemat i avsnitt 3 ersätter dem.
- `AT/access/http-guard.test.mjs`, `AT/access/http-guard-cloud.test.mjs` och `AT/access/cloud-proxy-request.test.mjs` provar `apps/admin/lib/http-guard.mjs`, som raderas. Kravet lever i `apps/admin/lib/studio-native-request.mjs`. Jämför fallen och flytta bara dem som saknas där.

## 3. Provens grund
Slutsats: ett enda grundschema och en enda neutral fixtur ska finnas innan det första provet flyttas.
### 3.1 Schemat
I dag finns schemat som flera listor som kan glida isär: `T/fixtures/pglite-pool.mjs:34-35,56-70`, `T/fixtures/engine-qa.mjs:29-30`, `tools/run-shared-table-qa.mjs` och `tools/run-room-game-config-qa.mjs:18-23`.

**Bedömning**, förslag:
1. Grundschemat är en fil. Produktion, PGlite och riktig PostgreSQL läser samma fil genom samma installationsfunktion. Inget prov får en egen lista.
2. Grundschemat tar med skydden som finns i databasen: unik källnyckel och triggers (`ops/neon-game/008-shared-wallet.sql:7,27-108`) och triggers som höjer kontots epok (`ops/neon-game/product-schema.sql:48-58`).
3. Det tar inte med solobord, chattminne, partner-API, överlämningar eller Lissabon (`ops/neon-game/product-schema.sql:16-17,22-39,47`).
4. Nya databasregler: spelaren måste ha ett bolag, spelet måste ha ett bolag, och publicerade versioner, journal och revision saknar rätt till ändring och radering för approllen.
5. Senare ändringar är numrerade migreringar med kontrollsumma, plan utan skrivning och bekräftad körning. Ett prov jämför «grundschema plus alla migreringar» med en ny installation.
6. Motorn installerar aldrig schema. Den vägrar starta om schemat saknas; det provas redan i `T/blackjack/postgres-shared-table.mjs:59-65`.
7. Mönstret i `T/fixtures/pglite-pool.mjs` behålls: en mall byggs en gång per process och kopieras till varje prov. Det är snabbt och ger varje prov en tom databas.
### 3.2 Den neutrala fixturen
| Del | Innehåll |
|---|---|
| Bolag | Scout, Bolag A och Bolag B, plus ett avstängt bolag |
| Konton | Ett internt konto med chefs- och utvecklarvy, bolagsadministratör och läsare i A och B, ett avstängt medlemskap |
| Spelare | Två per bolag med eget saldo, och minst två valutor |
| Scener | `scen-1` och `scen-2` med två versioner var; påhittad sha256 och inga mediefiler |
| Tilldelning | `scen-1` till A och `scen-2` till B, så att fel val alltid går att prova |
| Spel | Ett öppet spel med version 1 och 2, ett pausat och ett borttaget |
| Miljö | Fast klocka, förutsägbar slump och spärr mot nätanrop |

- Inga namn på dealrar, personer eller riktiga bolag får finnas i fixturen.
- Ta över: `T/fixtures/blackjack/deterministic-random.mjs`, `T/fixtures/game-random.mjs`, `T/fixtures/postgres-shared-table-process.mjs` och hjälparna i `T/fixtures/engine-qa.mjs`.
- Minneslagret `T/fixtures/blackjack/table-memory-store.mjs` får vara kvar för snabba regelprov. **Bedömning:** samma kontraktsprov ska köras mot minneslagret och PostgreSQL-lagret, annars kan de skilja sig åt utan att någon märker det.
- Fixturer som svarar på påhittad SQL (`AT/fixtures/lifecycle-pool.mjs`, `AT/fixtures/operator-memory-pool.mjs`) ersätts av PGlite. De kan inte upptäcka en felaktig fråga.

## 4. Riggarna som kör de starkaste proven
Slutsats: fyra riggar gör saker som `node --test` inte gör. De bör bli en rigg i TypeScript som körs på varje PR.

| Rigg | Vad den gör utöver `node --test` | Vad som körs |
|---|---|---|
| `tools/run-engine-qa.mjs` | Startar ett eget PostgreSQL 16 med TLS och kontrollerat certifikat, riktiga roller med lösenord och egen databas per prov. Startar den riktiga motorn som process. Rensar miljövariabler. Räknar ett överhoppat prov som fel (rad 60-66). | Åtta filer ur sviten `engine` (`.githooks/pre-commit-full:166`) |
| `tools/run-shared-table-qa.mjs` | Startar om PostgreSQL på riktigt, dödar motorprocessen mitt i ett svar och låter flera anslutningar slåss om lås. Kör som superanvändare och provar därför inte roller. Bara Linux. | Plånbok, delat bord, mottagare, presentationsflöde och delade kommandon |
| `tools/run-room-game-config-qa.mjs` | Samma kluster; provar samtidig publicering, återrullning och omstart. | `T/fixtures/room-game-config-sql-checks.mjs` |
| `tools/studio-isolated-qa.mjs` | Enda körningen av bolagsteamet mot riktig databas. Resten är sådant som raderas. | `T/operators/partner-team-postgres.mjs` med flera |

- **Varför PGlite inte räcker.** PGlite har en enda session (`T/fixtures/pglite-pool.mjs:20-28`). Den kan därför inte prova radlås mellan två klienter, låstid, dödlägen, TLS eller anslutningstak. Allt i 1.4 om två motorer och allt i 1.3 om två rum kräver riktig PostgreSQL.
- **Filer som ser gröna ut utan rigg.** Dessa sju exporterar funktioner och saknar `test()`: `T/blackjack/postgres-shared-table.mjs`, `T/blackjack/postgres-shared-command.mjs`, `T/presentation/runtime/postgres-presentation-receiver.mjs`, `T/presentation/runtime/postgres-presentation-flow.mjs`, `T/operators/partner-team-postgres.mjs`, `T/fixtures/shared-wallet-sql-checks.mjs` och `T/fixtures/room-game-config-sql-checks.mjs`.

**Ersättning (Bedömning):**
1. En rigg startar ett kluster med TLS och riktiga roller. GitHubs maskin har PostgreSQL 16 (`.github/workflows/croupier.yml:266`).
2. Kontrollerna skrivs som vanliga `test()` i två mappar, en för databas och en för motor. Riggen kör `node --test` på dem.
3. Provet faller om riggens inställningar saknas. Det finns inget läge där det hoppas över tyst.
4. Riggen behåller omstart av databasen, dödad process före och efter commit, två motorer samtidigt och rensad miljö.
5. Automatisk omkörning tas bort. I dag körs databasgrupperna en gång till vid fel (`.github/workflows/croupier.yml:276-287`), och det kan dölja äkta samtidighetsfel.

- **CI på varje PR (Bedömning):** typkontroll, snabba prov, riggens två mappar, ett webbläsarprov från entré via lobby till en spelad runda, och slutjobbet `CI`. Ett överhoppat eller avbrutet jobb räknas som fel i slutjobbet. Tidsåtgången är okänd, eftersom inget har körts.
- **Foreign branch guard** läser `tools/foreign-branch-guard.mjs`, `tools/repository-policy.json` och `inbox/people.json` från main (`.github/workflows/foreign-branch-guard.yml:33-45`). Raderas någon av dem utan ersättning i samma PR stannar alla merges.

## 5. Antal
Slutsats: 133 av 739 filer (18 procent) bärs över i sak, och 606 försvinner som filer. Av de 606 lämnar 56 ett krav som ska finnas i ett nytt prov.
Räknat är filer med namnet `*.test.*`, provfiler under `test/` utom fixturer, och `apps/web/test/`. Python-proven är inte med. Granskningen gav 176 kvar, 272 raderas och 291 osäkra. Kolumnerna nedan delar upp de 176.

| Område bland de 176 | Filer | Flytta | Bind om | Kravet skrivs nytt | Försvinner |
|---|--:|--:|--:|--:|--:|
| Regler, sko, slump och bord (`T/blackjack`, `T/games`) | 23 | 14 | 8 | 1 | 0 |
| Rum och realtid (`T/rooms`, `T/speech`, `T/presentation`, `T/media`) | 29 | 12 | 16 | 0 | 1 |
| Konto, inloggning och behörighet (`T/access`, `AT/access`) | 35 | 18 | 15 | 2 | 0 |
| Bolag (`T/operators`, `AT/operators`) | 21 | 8 | 7 | 5 | 1 |
| Övrig Admin och lobbyns komponenter | 39 | 8 | 10 | 19 | 2 |
| Spelarens webb (`apps/web/test`) | 8 | 0 | 5 | 3 | 0 |
| Drift och leverans (`ops/cloud/test`, `T/delivery`) | 11 | 1 | 6 | 2 | 2 |
| Databas (`T/storage`) | 9 | 2 | 3 | 4 | 0 |
| Jobbworker | 1 | 0 | 0 | 1 | 0 |
| **Summa** | **176** | **63** | **70** | **37** | **6** |

De övriga 563 filerna försvinner alla. Så fördelas de:

| Område | Raderas | Osäkra | Varför de osäkra faller |
|---|--:|--:|---|
| Prov av regler, konto, bolag, rum | 62 | 43 | Solobord, paket, API-nycklar, chatt, roulette |
| Prov av media, presentation, tal, lagring | 113 | 38 | Film, tal och frysta paket |
| Admin (prov, komponenter, app) | 53 | 165 | Dealerkedja, bolagets utseende, AI-bilder, paket |
| Tal, OpenClaw och worker | 33 | 43 | Beslut 6 och 7 |
| Webb, drift och verktyg | 11 | 2 | Gamla adresser och regler för dagens repo |
| **Summa** | **272** | **291** | |

Nitton av de 563 bär ett krav som ska skrivas in i ett nytt prov:
- **Publicering och isolering:** `AT/rooms/presentation-room-api.test.mjs`, `AT/rooms/room-release.test.mjs`, `AT/admin/table-publish.test.mjs`, `AT/operators/operator-package-api.test.mjs`, `AT/operators/company-allowed-publication.test.mjs`, `T/operators/package-room-authority.mjs`, `T/operators/public-operator-rooms.mjs`.
- **Start och adresser:** `T/access/partner-launch-http.mjs:129`, `T/access/game-entry-partner.mjs:71,82`, `T/access/engine-public-routes-http.mjs:13`, `T/delivery/check-push-target.mjs`, `T/media/generation-media.mjs`.
- **Filer och lagring:** `AT/media/registry/admin-media-response.test.mjs`, `T/media/runtime-object-retirement.mjs`, `T/storage/studio-repository.mjs`, `T/storage/postgres-native-table.mjs:147`.
- **Bord:** `T/blackjack/blackjack-feedback.mjs:20,32`, `T/presentation/layout/game-overlay-layout.mjs`, `T/presentation/layout/action-placement.mjs`.
- **Skattning:** det nya provnätet landar på 160 till 200 filer när även avsnitt 6 är skrivet.

## 6. Skyddade beteenden som saknar användbart prov
Slutsats: 19 beteenden behöver nya prov. De första tre rör pengar och utfall och ska skrivas först.
### 6.1 Finns i dag men saknar skydd när de gamla proven är borta
| Beteende | Läget i dag |
|---|---|
| Presentationen stoppar aldrig ett utfall | Fyra prov kräver motsatsen (avsnitt 2.1). |
| Pengar och regler provas före merge | Den tunga regressionen körs inte på PR (`tools/ci-changes.mjs:47-52`). |
| En stängd spelare kan inte öppnas igen | Det enda serverprov jag såg hoppas över utan `CROUPIER_POSTGRES_QA_CONFIG`, och variabeln nämns inte i CI-filen. |
| En nettoförlust firas aldrig som vinst | Bara `T/blackjack/blackjack-feedback.mjs:20,32`, som raderas. |
| Statiska filer kan inte läsas utanför sin mapp | Koden är `services/game/http/retired-public-routes.mjs`; provet är `T/media/generation-media.mjs`, som raderas. |
| Tryckytor på minst 44 px, och inget täcker kort eller insatser | Bara prov av dagens layout, `T/presentation/layout/game-overlay-layout.mjs:39,226`, som raderas. |
| Reducerad rörelse och skärmläsare vid bordet | Snabbtangenter har prov som blir kvar (`T/rooms/shared-room-shortcuts.mjs`). Resten har det inte. |
| Loggar innehåller aldrig hemligheter eller fri text | `ops/cloud/child-diagnostics.mjs` blir kvar, men dess prov `ops/cloud/test/child-diagnostics.test.mjs` raderas. Delar täcks i `ops/cloud/test/runtime.test.mjs:493,706`. |
| En fil raderas först när inget pekar på den | Bara `T/media/runtime-object-retirement.mjs` och `T/storage/studio-repository.mjs`, båda osäkra. |
| Inga nycklar eller medier hamnar i det publika repot, och typsnittens licens följer med | Jag hittade inget prov av repots egen `.gitignore` och inget av licensen. |
### 6.2 Nytt i målprodukten
| Beteende | Prov som behövs |
|---|---|
| Rundan är bunden till sin spelversion | Publicera version 2 mitt i en runda. Rundan slutar enligt version 1 och nästa runda följer version 2. |
| Bolaget når bara tilldelade scener | Bolag A försöker publicera B:s scen, och en scen vars tilldelning togs bort efter att sidan öppnades. |
| Chefen kan pausa men inte ändra | Varje skrivväg för bolagets val nekas för chefen på servern. |
| Spelaren tillhör exakt ett bolag | Databasen vägrar en spelare utan bolag. Scouts spelare nekas i Bolag A:s spel, och tvärtom. |
| Chefens översikt blandar aldrig valutor | Två bolag med två valutor ger fyra rader och ingen totalsumma. |
| Spelet fungerar utan dockan | Blockera 3D-filen. Insats, beslut och avräkning går ändå att göra. |
| Skannad person har gett samtycke och kan raderas helt | Bygget vägras utan samtycke. Efter radering finns inga filer, rader eller arbetskopior kvar för personen. |
| Workern når bara sina egna jobb | Workern kan inte läsa spelare, plånbok eller andra bolags data, och ett jobb tas av högst en worker. |
| En version av docka och rigg är låst | Ändrad byte ger fel sha256, och versionen vägras både i studion och i spelet. |

Games har egna prov av rigg och rörelser i `tester/`. Prov av köpskyddet i `motor/forlagor/budget.py` har jag inte sett. Proven ska följa med riggkedjan in i workern.

## 7. Ordning
Slutsats: skyddet byggs först, sedan flyttas koden, och raderingen kommer sist.
1. Skriv grundschemat, den neutrala fixturen och riggen. Kör riggen på varje PR.
2. Bind om fuzz, delade händer och slumpintegrationen medan solobordet finns kvar. Kör gammal och ny version med samma frö och jämför utfallen.
3. Vänd de fyra presentationsproven och ändra `BJ/table/coordinator.mjs` i samma PR.
4. Flytta de 63 filerna tillsammans med sin kod, område för område. Bind om de 70 när deras område flyttas.
5. Skriv publiceringens prov innan den nya modellen för scen- och spelversion byggs.
6. Radera gammal kod och gamla prov först när varje rad i avsnitt 1 har ett grönt prov.
7. Kontrollera att proven biter (**Bedömning**): för raderna i 1.3, 1.4 och 1.7 ska varje flyttat prov ses falla en gång, genom att skyddet tillfälligt tas bort. Ett prov som aldrig setts falla räknas inte som skydd.
