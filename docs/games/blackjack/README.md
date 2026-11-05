# Blackjack

Produktens spel i drift: Johns Bet med dealern PAOW. Spelmotorn (`services/game`, Render `croupier-v3`) äger sko, kort, saldo och utbetalningar; presentationen påverkar dem aldrig. [Gemensamma källregler](../README.md) och [klipp och format](../KLIPP-OCH-FORMAT.md) gäller. Dealerbankens poser, talfack och koordinater står i [DEALERBANK](DEALERBANK.md).

## Regler

- Åtta kortlekar (416 kort), ett brännkort och cut efter 312 dragna kort. Inför nästa runda blandas en ny sko om cut nåtts eller om den offentliga kortreserven nedan inte räcker. Ingen blandning sker mitt i en runda. Servern behåller kortordning, brännkort och dolt hålkort.
- S17, amerikanskt hålkort med peek, blackjack 3:2, försäkring 2:1, dubblering på två kort och efter split, högst fyra händer per plats. Delade ess får ett kort vardera. Ingen surrender. 21 efter split är vanlig 21.
- Nya huvud- och sidoinsatser använder hela demomarker i både delat bord och native-/partnerflödet. Decimalinsatser nekas utan debitering. Försäkring, vinster och saldo får fortfarande innehålla halva marker: en blackjack på 5 ger 12,50 tillbaka. Befintliga rundor och utbetalningsregler ändras inte.
- Sidoinsatser (nettovinst): Perfect Pairs 25:1 perfekt, 12:1 samma färg, 6:1 blandad färg. 21+3 100:1 suited trips, 40:1 straight flush, 30:1 trips, 10:1 straight, 5:1 flush.
- Sju insatsplatser (box 0–6), som kan ägas av samma eller olika spelare. Efter första platsvalet kan en spelare lägga huvudinsats på varje ledig ruta; servern tar rutan och reserverar insatsen atomiskt. En annan spelares ruta är spärrad. Vald vy/fokus styr vilka kontroller som visas, inte vilka lediga rutor som får spelas. På mobil kan de sju rutorna visas tre åt gången. ”Alla egna” lägger insats på spelarens redan ägda rutor. Det delade bordets insatsgränser kommer från spelbordets frysta spelkonfiguration. Den kvarvarande nativeadaptern har minst 5 och högst 2 000 per insatsfält. Sidoinsats kräver huvudinsats i båda fallen.

## Kortreserv mellan rundor

Policyn `blackjack-shoe-reserve/1` gäller både V3 och native. Efter validerade och finansierade huvudinsatser räknar servern antalet aktiva boxar. Den jämför antalet kvarvarande kort med en konservativ reserv, utan att läsa deras valörer eller ordning. Exakt tillräcklig reserv behåller skon om cut inte nåtts; ett kort mindre ger en ny sko före giv. `shufflePending` visar fortfarande cut; nästa rundas boxantal är ännu inte känt i insatsfönstret.

| Finansierade boxar | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Minsta reserv, kort | 80 | 114 | 141 | 164 | 184 | 202 | 219 |

Beviset räknar ess som ett: varje slutlig spelarhand kan förbruka högst 30 poäng (högst 20 före sista kortet), högst fyra händer per box, och S17-dealern högst 26. Budgeten är `boxar × 4 × 30 + 26`. Åtta lekar innehåller 32 kort per valör 1–9 och 128 tiopoängskort. Det största antal av dessa kort som ryms i budgeten ger reserven. För sju boxar är budgeten 866; de 220 billigaste korten väger 868. 219 är alltså en tillräcklig övre gräns, inte ett påstående om den snävaste uppnåeliga maxhanden. Ändrade handregler, antal lekar eller splitgränser kräver en ny bedömning och policyversion.

Nya V3-skor får bevisversion 2 som binder policyidentiteten i öppningscommitment. `SHOE_RULES` och version 1:s hashmaterial behåller exakt tidigare JSON-form och ordning. En redan öppen v1-sko får avslutas enligt reservpolicyn med sitt ursprungliga commitment; policyn är då redovisad vid avslut, inte retroaktivt bunden vid öppning. Gamla avslutade v1-bevis fortsätter verifieras oförändrade.

Avslutsorsaken är `cut-card` när cut nåtts, annars `round-reserve` med `{policy, boxes, minimum}`. Verifieraren kontrollerar tröskeln, avslutsorsaken, full kortredovisning, RNG-transkript, ordning och kommandonas drag. Reservavslut före cut är inte ett påstående att cut nåtts. Native sparar policyidentiteten, game-rng-kvittot och de dragna orden på nya skor men har inte V3:s commit/reveal-kontrakt. Varje avgjord nativerunda och varje ersatt sko skrivs i stället i ledgern som utfallslogg ([RNG](../RNG.md#spelvägarna)). Befintliga pågående rundor byter aldrig sko eller återbetalas av denna policy.

För v2 och alla reservavslut krävs dessutom separat betrodd avslutskontext. Koordinatorn binder de exakta bevisbytenas hash, orsak, policy, boxantal och nästa sko/runda till `shoe.closed` i samma transaktion som de faktiska insatsreservationerna förbrukas. Admin verifierar hela auditkedjan och kopplar avslutet till rätt trigger, nästa `shoe.opened`, `engine.start` och `round.started`; deras insatser, ägare och ledgerreferenser måste stämma. Antalet boxar hämtas från den finansierade starten. Att byta både 7/219 till 6/202 i ett bevis med 107 kort kvar får därför inte verifieras bara för att båda trösklarna är matematiskt möjliga. Saknad avslutsbinding ger `incomplete`, motstridiga uppgifter `failed`. Historiska v1-cut-bevis behåller sitt äldre verifieringskontrakt och sina exakta bytes. En fristående reserv-/v2-proof utan den separata kontexten är inte fullständigt verifierad.

Regressionsfixturen `regression.json` behåller historiska v1-bytehashar. `reserve-policy.json` är separat: dess frysta bas återger först de gamla kort-, penga- och bevishasharna exakt; därefter ändras bara mellanrundepredikatet till reservgränsen 114 för testets två boxar. Samma handregler, effekter och slumptranskript används. Proveniens och seed står i fixturen; inga produktionsdata ingår.

## Kodkarta

| Ansvar | Källa |
| --- | --- |
| Gemensamma handregler, split, försäkring och utbetalningar | [games/blackjack/round.mjs](../../../services/game/games/blackjack/round.mjs) |
| V3:s rena regelkärna, explicit slump, skobevis och ekonomiska effekter | [games/blackjack/core.mjs](../../../services/game/games/blackjack/core.mjs) |
| Delat bord: koordinator, portar, PostgreSQL | [games/blackjack/table/](../../../services/game/games/blackjack/table/) |
| Delade bordets kommandon över HTTP | [shared-room-http.mjs](../../../services/game/shared-room/shared-room-http.mjs), [shared-room-command.mjs](../../../services/game/shared-room/shared-room-command.mjs) |
| Klientens visning: bara `handValue`, ingen slump | [public/blackjack.mjs](../../../services/game/public/blackjack.mjs) |
| Spelens slumpport: game-rng i `secure`-läge, kvitton per dragning | [games/secure-random.mjs](../../../services/game/games/secure-random.mjs) |
| Nativesko, nativeformens runda (`NativeRound`), versionskontroll och senaste kommandokvitto | [shoe-game.mjs](../../../services/game/games/blackjack/native/shoe-game.mjs) |
| Native: PostgreSQL-transaktion för sko, saldo, utfallslogg och presentationskvitto | [postgres-native-table.mjs](../../../services/game/games/blackjack/native/postgres-native-table.mjs) |
| Admins isolerade provspel, utan produktens saldo | [preview-table.mjs](../../../services/game/games/blackjack/native/preview-table.mjs) |
| Val av exakt en spelklient | [shared-room-entry.mjs](../../../services/game/shared-room/shared-room-entry.mjs) |
| Spelhändelser till presentation | [partner-presentation.mjs](../../../services/game/presentation/partner-presentation.mjs) |
| Fryst spelbord, speltyp och bolag | [presentation-room.mjs](../../../packages/presentation/contracts/presentation-room.mjs) |
| Klippurval, vila och skobyten | [packages/presentation/runtime](../../../packages/presentation/runtime/) |
| Kortlagrets layout | [card-presentation](../../../services/game/public/card-presentation/README.md) |
| Forge-mål och geometriprofil | [dealer-forge-catalog.mjs](../../../apps/studio/lib/dealers/dealer-forge-catalog.mjs) |

## Kommandon och spelbord

Spelingången är `/play/blackjack` (eller `/game?game=blackjack`) med bolag, spelbord och vid behov dealer. Ett spelbord utan uttryckligt `game` läses som blackjack. Spelbordet kopplar bolag, `presentationLaneId` och `gameLaneId`; dealer, bord och bakgrund kommer från bolagets publicerade version.

**Delat bord:** `POST /api/shared-room/<roomId>/command` använder det delade bordets kommando- och kvittokontrakt, med bland annat `join`, `bet`, `ready`, `act`, `insurance`, `next` och `wait`. Auktoritativa ögonblicksbilder kommer genom rumskanalen. Detta är inte nativeprotokollets `start`/`collect`. [shared-room-command-contract.mjs](../../../services/game/shared-room/shared-room-command-contract.mjs) är kontraktskällan.

Ett aktivt medlemskap kan finnas kvar utan insatsplats efter att någon tagit över en obetad ruta. Klientens `players` innehåller aktiva platsägare och den egna aktiva spelaren, högst åtta poster för sju ägare plus platslös själv. Egna `ready`, `leaving` och `online` följer med även utan plats. Serverns fullständiga medlemslista och frånvarohantering påverkas inte av denna projektion.

**Kvarvarande nativeadapter:** `POST /api/table` har `state`, `start`, `act`, `insurance` och `collect`. Skrivkommandon kräver aktuell `version` och `requestId`. Exakt återförsök av senaste kommando ger det sparade svaret; samma `requestId` med annan indata avvisas. Det är ingen obegränsad historisk idempotens. Sko, saldo, bokföring och utfallslogg skrivs atomärt, och presentationshändelser kan inte skapa nya drag efter commit.

`withSharedRoomEntry` väljer exakt en klient utifrån serverns flagga och sparade spelbord. Att båda adaptrarna finns betyder inte att två motorer samtidigt avgör samma delade runda.

## Regelkärna och delat bord

`core.mjs` (`newGame`, `step`) returnerar `{state, events, publicEvents, effects, view}` utan SQL, nätverk, klocka eller lagrat saldo. Slump kommer bara från den injicerade `random`, vars blandning är en journalförd dragning i [game-rng](../RNG.md); produktionsadaptern är [secure-random.mjs](../../../services/game/games/secure-random.mjs). Skobeviset bär dragningens kvitto (`proof.rng`), och `engine.start` bär samma kvitto med rundans id. Insats, försäkring, dubblering, split och utbetalning returneras som `effects` per box. Finansieringen är serverns `funding = {available, reserved}`: rundstart och försäkring prövas mot reservationer, dubblering och split mot `available` (saldo minus öppna reservationer).

Delat bord (`table/coordinator.mjs`) samordnar platser, insatsfönster, turer, deadlines, återanslutning och kommandokvitton kring `step`. En avslutad runda väntar inte på en viss spelare: alla vid bordet, även en spelare utan plats, kan öppna nästa insatsfönster (`next`) när planen är slut, och fönstret binder den senast publicerade konfigurationen. En spelare som lämnar mitt i rundan (`leave` eller frånvaro, `leaving`) får bara skicka `leave`, `pause` och `wait` (de två senare besvaras före kontrollen; annat nekas med `LEAVING`) och väntas inte ut: när turen når hens hand står den direkt genom tick `turn.autostand`, och en försäkring som bara lämnande spelare är skyldiga avböjs direkt genom `insurance.timeout`. Närvarande spelare behåller hela beslutstiden. Lagring går via SQL-fria portar i `table/ports.mjs` och en arbetsenhet `runLocked`; tidsövergångar är ticks som en scheduler kör. Presentationen skrivs till en outbox i samma transaktion och levereras efter commit; [PostgreSQL-mottagaren](../../../services/game/games/blackjack/presentation/postgres-receiver.mjs) avvisar äldre versioner med en atomisk versionskontroll per spelbord. I drift kopplas koordinatorn till PostgreSQL genom `table/postgres-runtime.mjs`, `postgres-store.mjs` och `postgres-wallet.mjs`. Flaggan `CROUPIER_SHARED_TABLE_ENABLED` styr delat bord. Den är på i både produktion och preview efter O03; driftstatus och återgång följs i [NEXT-AGENT](../../NEXT-AGENT.md) och [ENVIRONMENT-VARIABLES](../../operations/ENVIRONMENT-VARIABLES.md#delade-blackjackrum--avgränsad-inkoppling).

## Varför nativeadaptern inte raderas ännu

Admins Provspel använder `preview-table.mjs`; partnerintegration, nativa presentations-/talkonsumenter och sparade `blackjack_tables` har andra kontrakt än delade bord. Kontrollera aktuellt läge före avveckling; en tom tabell eller genomförd Neon-migrering räcker inte som bevis.

Native och V3 delar handregler genom `round.mjs`. `NativeRound` i `shoe-game.mjs` utelämnar V3:s `sideResults` ur nativehänder och kräver alltid en sko; klientens `public/blackjack.mjs` exporterar bara `handValue`. Båda skorna blandas av game-rng genom samma port. Slumpalgoritm, handregler, API-svar och plånboksadaptrar är gemensamt skyddade beteenden. Reservpolicyn ovan ändrar när en ny sko öppnas och versionsmärker nya bevis. Reglerna för split och utbetalning ska inte återinföras i kompatibilitetsmodulen.

Nästa avveckling kräver att provspel och partnerflöden har ersättningar, att sparade rundor och saldon är hanterade samt att talkonsumenter och återgång är verifierade. Den kräver separat granskning; denna samordning av handregler migrerar eller raderar inga produktionsdata.

## Verifiering och gränser

| Prov | Vad det faktiskt verifierar |
| --- | --- |
| [shoe-game](../../../test/blackjack/shoe-game.mjs) | Nativekommandon, JSON-återläsning, handregelkompatibilitet, oförändrad svarform och skydd mot dubbel utbetalning. Registrerat i gameplay-sviten. |
| [split-rules](../../../test/blackjack/split-rules.mjs) | Fasta splitfall och seedad simulering genom `NativeRound` och därmed samma handregler; simuleringens sko blandas av game-rng i `seeded`-läge. Körs uttryckligen av `Game rules split check` i CI. |
| [fuzz-blackjack](../../../test/blackjack/fuzz-blackjack.mjs) | Den kvarvarande nativekommandovägen (`shoe-game.mjs`), inte V3:s funding-, outbox- eller låskontrakt. Inte ett statistiskt certifieringstest. |
| [blackjack-core](../../../test/blackjack/blackjack-core.mjs), [blackjack-sidebets](../../../test/blackjack/blackjack-sidebets.mjs) | V3:s effekter, finansiering, dolda kort, skobevis och utbetalningstabell. Regressionsdata och beteendeorakel hör till `test/fixtures/blackjack/`; de är testunderlag, inte ytterligare en produktväg. |
| [blackjack-table](../../../test/blackjack/blackjack-table.mjs), [postgres-shared-table](../../../test/blackjack/postgres-shared-table.mjs) | Delade bord, samtidighet och lagringskontrakt; riktig PostgreSQL körs via den isolerade CI-harnessen. |
| [table-http](../../../test/blackjack/table-http.mjs), [postgres-native-table](../../../test/storage/postgres-native-table.mjs), [preview-table](../../../test/presentation/preview/preview-table.mjs) | Fortfarande använda native- och provspelsadaptrar; behåll tills konsumenterna avvecklats. |

Databas- och webbläsaracceptans körs i CI eller isolerad preview, aldrig mot riktiga spelare. Att en testfil heter `native`, `local`, `Astrid` eller `lissabon` räcker inte för att radera den: följ aktiv konsument och beteende. Inga real-money- eller certifieringspåståenden följer av denna guide. Kortmått följer vald filmprofil; ändra dem inte globalt.
