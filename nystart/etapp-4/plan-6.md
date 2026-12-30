# Förplan för etapp 4, steg 6: spelbordet

> **[dorrar.md](dorrar.md) gäller före den här planen.** Texten är rättad mot den: databasens och slumpens namn, utkorgens tabeller, `040` (och att `041` utgår), kontraktets typer, två handfält i händelserna och ordningen in i `main`.
>
> **Rättad efter kritiken:** ett fel i en dragen runda försöks igen, ett stängt spel drar inga insatser, ett ändrat förval stoppar inget publicerat spel, det globala låset tas alltid av lagret, kvittot går inte att läsa före behörigheten, och slumpens fel provas mot databasen (N28 till N32).

**Kort**

- Steget ger ett nytt paket, `grund/spelbord` (lagring, kvitton, klocka, revisionskedja), och två nya delar i `@scout/spel-blackjack`: `spelbord/` (koordinator, avräkning, skoavslut) och fyra filer i `kontrakt/`.
- Koordinatorn behåller sina regler, sina kommandonamn och sina felkoder. Det som byts är allt runt den: hela ören, uuid, spelversion i stället för rummets inställning, `avrakna` i stället för kredit plus journaltext, och en rad i `rounds` per runda.
- Fyra gamla prov vänds: ett fel i visningen får aldrig mer rulla tillbaka en runda.
- 177 av 189 gamla fall tas in, och 23 av 26 kontroller som saknade `test()`. Därtill 7 fall från tidigare steg och ungefär 160 nya (skattning).
- Utkorgen, den globala kedjan och de globala låsen är kvar. De tas bort var för sig i steg 8.
- Steget kan inte gå in före steg 1 till 5. Steg 4 behövs på två sätt: publiceringen i steg 5 går inte in före `grund/bolag`, och proven loggar in med `provaktor`.

Läget: koden är läst i facit på `09a3002b`. Inget prov är kört, men antalen fall är räknade ur facits sparade körningar. Förplanerna för steg 3, 4, 5 och 7 fanns och följs. Dörrarna är sedan stämda mot koden i steg 1 och 2, se `dorrar.md`. Förkortningar: `BJ/` = `services/game/games/blackjack/`, `T/` = `test/`, `AL/` = `apps/admin/lib/`, `AT/` = `apps/admin/test/`.

## Avgöranden

| # | Avgörande | Skäl |
|---:|---|---|
| 1 | **Bordets rad skapas av databasen** när ett spel får sin första version, med en trigger på `publish.games`. Id:t är ett vanligt uuid och hämtas med `lasBordForSpel`. | Steg 7 frågar vem som skapar raden. Spelservern kan inte: adressen bär bara bordets id, inte spelet. Webben får inte skriva i `play`. Med triggern finns bordet alltid när spelet går att öppna. Den fjärde funktionen med ägarens rätt måste in i målbildens avsnitt 7. |
| 2 | Ett bord som ingen öppnat har `state` lika med JSON-värdet `null` och fasen `open`. Dagens virtuella läge "unopened" behålls ovanpå det. | Medlemmar, kedja, skor och reservationer får främmande nycklar till bordet. Raden måste alltså finnas före första kommandot. |
| 3 | Speltypen ser aldrig `Tx`. Lagret bär behörighetsprövningen och **vägrar både skriva och läsa kvittot i ett kommando innan den svarat `true`**. Klockan får en egen sort enhet, `Klockenhet`, utan kvitton och utan nycklar av slaget `command`. | Målbilden: databasen nås bara genom portar. Spärren ersätter `kravOmlast()` här, så `grund/spelbord` slipper läsa `grund/konton`. Ett glömt anrop syns i första provet, och en återkallad session får aldrig ett gammalt svar. |
| 4 | `play.rounds` skrivs före första dragningen. Ordningen i ett start blir skohändelser, runda, plånbok, `engine.start`. | `ledger.round_id` pekar på `rounds`. I dag körs plånboken först (`BJ/table/coordinator.mjs`, `engine`). Plånboken skriver inget i kedjan vid start, så kedjans radordning ändras inte. |
| 5 | Utbetalning, avräkningsrad och journalrad sker i samma steg med `avrakna`. Den som förlorade allt får också en rad. | Dagens `settle` krediterar och skriver avräkningen som JSON i kedjan (`coordinator.mjs`, `settle`). Rapporterna läser nu `settlements`. |
| 6 | Spelversionen är ett heltal ur `grund/publicering`. `spelversion.ts` översätter den till kärnans regler. `regler` prövar bara form och rimligt intervall: `betMs` och `actionMs` 1 till 600 000, `leadMs` 0 till 60 000, `cardMs` 1 till 60 000. Dagens förval prövas bara av `provaRegler`, vid publicering. | Rummets inställning med textversion och egen publicering i `BJ/table/postgres-store.mjs` försvinner. I den gamla koden låg kravet på exakta tider också bara i publiceringen. Prövades det vid varje läsning skulle ett ändrat förval i koden stoppa alla spel som redan är ute. |
| 7 | En ogiltig spelversion upptäcks när den binds, alltså efter avräkningen. Bordet blir kvar i `settled` och syns i bordshälsan. | Pengarna är då redan rätt. Alternativet, att fälla avräkningen, bryter mot regel 8. |
| 8 | `spel/*/spelbord` och `grund/spelbord/portar.ts` läggs i `rena`. | Provet på rad 1005 läser källtexten efter klocka och slump. Grinden gör samma sak bättre, genom hela importkedjan. Kräver rena underdörrar, se avsnitt 3. |
| 9 | `readSnapshot`, `withSnapshotRead` och mottagarens `currentSnapshot` tas inte över. | De används bara av film-, tal- och paketåtkomst (`services/game/shared-room/shared-room-presentation-access.mjs` och `shared-room-service.mjs:283-363`), som inte följer med. |
| 10 | `authorizeDealerPlayback`, `prepareDealerPlaybackChoice`, `speechDurations`, `onBudgetFallback`, `prepareTick` och `walletMode: 'demo'` stryks ur körningen. | De finns för film, tal och solobordets låtsasplånbok. |
| 11 | Portarnas namn (`rooms`, `members`, `wallet`, `audit` …), kommandonamnen, händelsetyperna och felkoderna behålls på engelska. Nya funktioner får svenska namn. | Samma regel som i steg 3. Koordinatorn ändras så lite som möjligt medan pengakoden runt den byts. |
| 12 | Medlemmens namn sparas inte i bordets tillstånd. | Läget visar det redan inte i dag, och ett namn i tillståndet måste raderas vid full radering. |
| 13 | Händelserna får `split`, `double`, `insurance` och `peek`, och varje hand ett fast `handNr` 1–4. Numret sparas i bordets tillstånd, inte i kärnan. Koordinatorn sätter det, också efter en delning, innan den anropar `presentationEvents`, som tar en `Bordsvy` och aldrig räknar fram ett nummer. Läget får `me.lastSettlement`. | Etapp 5 behöver dem för att visa en delad hand rätt. I bordets tillstånd ändras inte kärnans facit. |
| 14 | Bordslåset är radlåset `FOR NO KEY UPDATE` på `play.tables`, sorterat på id. Spelarna låses på samma sätt av `taSpelarlas`. | Närvarorader har främmande nycklar till både bordet och spelaren och ska inte vänta på en runda. |
| 15 | **Ett fel i en runda som är dragen är ett driftfel.** I `round.settle`, `turn.autostand` och `insurance.timeout` rullas allt tillbaka och händelsen försöks igen, utom `WalletDenied` i försäkringen, som blir `blocked`. | I den gamla koden skrevs `rejected`, och en avvisad händelse läggs aldrig ut igen. Rundan låste sig då för alltid och ingen fick betalt. |
| 16 | **Ett stängt spel drar inga insatser.** `window.close` på ett pausat eller borttaget spel, eller hos ett bolag som inte är aktivt, släpper insatserna och startar ingen runda. En dragen runda spelas och betalas alltid klart. | Spelaren kan inte själv ta tillbaka insatsen, eftersom tillträdet nekar alla kommandon. Tabellen står i `dorrar.md`, 2.10. |
| 17 | **Lagret tar alltid det globala låset**, i kommando och klocka, till steg 8:s sista PR. Planen ber inte om det. | I den gamla koden togs det av den yttre transaktionen, som steg 7 stryker. Annars hade låset försvunnit redan där, före den nya ordningen. |
| 18 | Påfyllningen är som i dag: beloppet kommer ur spelversionen, och antalet är fritt. | Ett medvetet beslut som provas (N31). Vill ledaren ha en gräns nekas den när saldot räcker till bordets minsta insats. |

## 1. Vad steget levererar

### `grund/spelbord` (`@scout/grund-spelbord`)

| Fil | Innehåll | Del |
|---|---|---|
| `package.json`, `LAS-MIG.md` | Dörrarna `.`, `./portar` och `./uppslag`; beroenden på databas, planbok, publicering och slump | 0 |
| `typer.ts` | Portarna: enhet, lager, läsning, koordinator, klockhändelse, och raderna de bär | 0 |
| `fel.ts` | `TableError`, `LockSetExceeded`, `BordskorningsFel` | 0 |
| `nycklar.ts` | `fingerprint`, `tickAnchor`, `tickIdOf`, `TICK_OUTCOMES` | 0 |
| `portar.ts` | Den rena dörren: `typer`, `fel`, `nycklar`, `kedja` | 0 |
| `index.ts` | Serverns dörr. Bara `tjanster/spelserver` får läsa den | 0 |
| `uppslag.ts` | Dörren för ytorna: bara `lasBord` och `lasBordForSpel` | 0 |
| `kedja.ts` | `GENESIS`, `chainRow`, `verifyChain`. Samma fält i samma ordning som i dag. | A |
| `enhet.ts` | En låst enhet: lås i ordning, transaktion, sparpunkter, deltagande i en delad transaktion, stängd klient efteråt | A |
| `skriv.ts` | Portarna inne i enheten: bord, medlemmar, närvaro, kvitton, klockhändelser, paus, kedja, utkorg | A |
| `rundor.ts` | `play.rounds` och `play.shoes` | A |
| `las.ts` | Läsningarna utanför enheten, och schemaläggarens fråga | A |
| `bord.ts` | `lasBord`, `lasBordForSpel` | A |
| `korning.ts` | Klockans varv, väckning, vila per bord, hälsa, stopp | B |
| `felklass.ts` | Skiljer på driftfel, trängsel, bordsfel och utkorgsfel | B |
| `mottagare.ts` | Utkorgens mottagare. Får översättaren som argument. | B |
| `skounderlag.ts` | Skons rader, kedjan och antalet i en enda läsning | F |
| `prov/*` | Se avsnitt 4 | A, B |

### `spel/blackjack` (`@scout/spel-blackjack`, finns från steg 2)

| Fil | Innehåll | Del |
|---|---|---|
| `kontrakt/ateranslutning.ts` | `reconnectPresentation`, 12 rader utan importer | 0 |
| `kontrakt/lage.ts` | Finns från steg 2. Får typerna `Bordslage`, `Bordsvy`, `Bordsrunda` och `HandNr`. | 0 |
| `kontrakt/kommandon.ts` | Typen `Bordskommando`. Resten skrivs i steg 7. | 0 |
| `kontrakt/skoredovisning.ts` | Typen `Skoredovisning`, som ytan läser i etapp 5 | 0 |
| `kontrakt/handelser.ts` | Händelsernas typer, `presentationEvents`, `settlementLine` | C |
| `spelbord/index.ts` | Dörren `./spelbord` | 0 |
| `spelbord/typer.ts` | Bordets tillstånd. Kommandon och läget finns i `kontrakt/`. | 0 |
| `spelbord/koordinator.ts` | Kommandon, klockhändelser, låsplaner, läget | D |
| `spelbord/avrakning.ts` | Rader per spelare ur händerna före `collect` och kärnans utbetalningar | D |
| `spelbord/spelversion.ts` | `regler`: spelversion till kärnans regler. `provaRegler`: bygger ett `Regelprov` ur nivåns tabell. Urvalet av spelare med öppen hand | D |
| `spelbord/oversattare.ts` | Utkorgsrad till presentation | C |
| `spelbord/skoavslut.ts` | `shoeClosingEvidence` | F |
| `spelbord/skobevis.ts` | Prövar en skos bevis och binder rundorna till sina versioner | F |
| `prov/*` | Se avsnitt 4 | C–F |

### Övrigt

| Fil | Innehåll | Del |
|---|---|---|
| `prov/fixtur/bordslager.ts` | Minneslagret med samma portar som PostgreSQL-lagret, i ören | A |
| `prov/fixtur/bordsfacit.json` | Rundor inspelade med den gamla koden, se prov N25 | D |
| `grund/databas/schema/040-bordets-rad.sql` | Se avsnitt 5 | A |
| `grund/databas/roller/…` | Raderna för spelbordets tabeller. Ledaren skriver dem i samma commit som `040` | – |

## 2. Rad för rad ur flyttlistan

| # | Gammal fil | Ny fil | Sätt | Del | Vad koden gör och vad som ändras |
|---:|---|---|---|---|---|
| 1 | `AL/shared-table-proof-readout.mjs` | `grund/spelbord/skounderlag.ts`, `spel/blackjack/spelbord/skobevis.ts` | skriv om | F | En enda SQL-sats ger högst 50 skor, vald sko, högst 10 000 kedjerader och totalantalet i samma ögonblicksbild. `traceRounds` och `project` (rad 15-107) prövar beviset. Versionen i spårningen blir ett positivt heltal. Rutten, rollen och frågans form går till steg 7. |
| 2 | `BJ/presentation/postgres-receiver.mjs` | `grund/spelbord/mottagare.ts` | bind om | B | Lås per bord; högre version skrivs, samma version och innehåll är ofarlig, samma version med annat innehåll är ett fel, lägre är gammal. Översättaren blir argument. `currentSnapshot` stryks. Tas bort i steg 8. |
| 3 | `BJ/table/audit-chain.mjs` | `grund/spelbord/kedja.ts`, `spel/blackjack/spelbord/skoavslut.ts` | bind om | A, F | Kedjan till grund. `shoeClosingEvidence` (rad 32) till speltypen. `digest` läses ur `grund/slump`, policyn ur kärnan. |
| 4 | `BJ/table/ports.mjs` | `grund/spelbord/{typer,fel,nycklar}.ts` | bind om | 0 | `WalletDenied` och `ledgerKey` finns redan i `grund/planbok`. Listan säger flytta, målbilden bind om. Målbilden gäller, eftersom portarna får nya fält. |
| 5 | `BJ/table/postgres-runtime.mjs` | `grund/spelbord/{korning,felklass}.ts` | bind om | B | Koordinatorn som förval (rad 2 och 57) bort; den skickas in. Avgörande 9 och 10. `withTickTransaction` följer med till steg 8. |
| 6 | `BJ/table/postgres-store.mjs` | `grund/spelbord/{enhet,skriv,rundor,las}.ts`, `spel/blackjack/spelbord/spelversion.ts` | bind om | A, D | Urvalet på rad 197 och tidskontrollen på rad 319 till speltypen. Radlåset på spelarna (rad 162-165) blir `taSpelarlas`. Egen publicering av inställningar stryks. Skornas SQL (rad 239-252) stannar. |
| 7 | `T/blackjack/shared-postgres-transaction.mjs` | `grund/spelbord/prov/delad-transaktion.test.ts` | bind om | A | Studios lås (rad 8) byts mot ett påhittat. Rad 73 och 151 skrivs om i steg 8. |
| 8 | `T/fixtures/blackjack/table-memory-store.mjs` | `prov/fixtur/bordslager.ts` | flytta | A | Hela ören, `rundor`, `avrakna`, spelversioner. Provkontrollerna (`failOnce`, `tamperAudit`, `mutateReservations` …) behålls. |
| 9 | `services/game/presentation/partner-presentation.mjs` | `spel/blackjack/kontrakt/handelser.ts` | bind om | C | `withMovingOpening`, `clip` och `speak` bort. `settlementLine` (rad 9-32) kvar. |
| 10 | `AT/rooms/shared-table-proof-readout.test.mjs` | `spel/blackjack/prov/skobevis.test.ts` | bind om | F | Rad 77, 85 och 91 till steg 7. |
| 11 | `T/blackjack/blackjack-presentation.mjs` | `spel/blackjack/prov/{handelser,visning-stoppar-aldrig}.test.ts` | bind om | C | Rad 256, 287, 317 och 397 stryks. |
| 12 | `T/blackjack/blackjack-table.mjs` | `spel/blackjack/prov/{bord,visning-stoppar-aldrig}.test.ts` | bind om | D, C | Rad 306, 321, 333 och 1037 vänds. |
| 13 | `T/blackjack/postgres-shared-table.mjs` | `spel/blackjack/prov/bord-databas.test.ts` | bind om | E | Får `test()`, grundschemat och spelare med bolag. |
| 14 | `T/blackjack/shared-table-client-snapshot.mjs` | `spel/blackjack/prov/lasning.test.ts` | bind om | D | Rad 257 till steg 7. Rad 134-158 prövar nu läsningen av spelversionen. |
| 15 | `T/blackjack/shared-table-command-authority.mjs` | `spel/blackjack/prov/behorighet.test.ts` | bind om | D | Den påhittade databasens frågor (rad 178-183) mot nya tabeller. |
| 16 | `T/blackjack/shared-table-full.mjs` | `spel/blackjack/prov/fullt-bord.test.ts` | bind om | D | Rad 333 till `prov/hand` i etapp 5, steg 2. |
| 17 | `T/blackjack/shared-table-runtime.mjs` | `spel/blackjack/prov/korning.test.ts` | flytta | B | Rad 519 (`prepareTick`) stryks. |
| 18 | `T/blackjack/shared-table-settled.mjs` | `spel/blackjack/prov/avgjort-bord.test.ts` | bind om | D | SQL på rad 61-63 mot grundschemat. |
| 19 | `T/blackjack/table-limit-profiles.mjs` | `spel/blackjack/prov/granser.test.ts` | flytta | D | Beloppen i ören. |
| 20 | `T/blackjack/table-player-actions.mjs` | `spel/blackjack/prov/spelarhandlingar.test.ts` | flytta | D | Namnbytet på rad 127 stryks ur fallet. |
| 21 | `T/blackjack/table-state-recovery.mjs` | `spel/blackjack/prov/aterhamtning.test.ts` | flytta | D | |
| 22 | `T/fixtures/blackjack/presentation-gate.mjs` | `spel/blackjack/prov/visningsgrind.ts` | flytta | C | Hjälpfil. Bort i steg 8. |
| 23 | `T/fixtures/postgres-shared-table-process.mjs` | `spel/blackjack/prov/bordsprocess.ts` | flytta | E | Barnprocessen som dör före commit eller före svaret. |
| 24 | `T/presentation/runtime/postgres-presentation-flow.mjs` | `spel/blackjack/prov/handelser-databas.test.ts` | bind om | E | Rad 99 och 273 och importerna på rad 12-18 och 21 stryks. Får `test()`. |
| 25 | `T/presentation/runtime/postgres-presentation-receiver.mjs` | `spel/blackjack/prov/mottagare-databas.test.ts` | bind om | E | Får `test()`. |
| 26 | `BJ/presentation/outbox-presentation.mjs` | `spel/blackjack/spelbord/oversattare.ts` | bind om | C | Rad 7 och 28-31, repliker och `legacy` bort. Bort i steg 8. |
| 27 | `BJ/table/coordinator.mjs` | `spel/blackjack/spelbord/{koordinator,avrakning,spelversion}.ts` | bind om | D | Klipps: rad 11-13, 147-165, 172-191, 195-200, anropet på 216 och `acknowledgeDealerPlayback` (449-469, 968). Rad 192 blir `cfg.leadMs + draws * cfg.cardMs`. Nytt: `handNr` per hand och `me.lastSettlement`. |

**Tas in tidigare än listan säger:** `packages/presentation/contracts/shared-room-replay.mjs` (står på steg 7) blir `spel/blackjack/kontrakt/ateranslutning.ts` i del 0. `outbox-presentation.mjs:53` och två prov här läser den, och steg 7 räknar med det.

**Fall som väntat från tidigare steg:**

| Gammal plats | Ny plats | Del |
|---|---|---|
| `T/storage/database-roles.mjs:445` | `spel/blackjack/prov/roller-databas.test.ts`: en hel runda som rollen `spelserver` | E |
| `T/games/rng-integration.mjs:148` | `spel/blackjack/prov/bord.test.ts`: kvittot för blandningen finns i `shoe.opened` och `engine.start`, aldrig i utkorgen | D |
| `T/access/player-results.mjs:69` | `spel/blackjack/prov/bocker-databas.test.ts`: historiken visar den spelade rundan med samma tal som ledgern | E |
| `T/storage/postgres-native-table.mjs:147` | samma fil: klockans rader tränger aldrig undan en pengarad | E |
| `T/fixtures/room-game-config-sql-checks.mjs:142-165` och `:177` | `spel/blackjack/prov/spelversion-databas.test.ts` | E |
| `T/fixtures/room-game-config-sql-checks.mjs:251-272` | `spel/blackjack/prov/skobevis-databas.test.ts` | F |

## 3. Dörrarna

### 3.1 `@scout/grund-spelbord/portar` (ren kod, inget `pg`)

```ts
export type Fas = 'open' | 'running' | 'settled';
export type Bordsrad = { tillstand: unknown; fas: Fas; oppenRundaId: string | null; version: number;
  spelversion: number; presentationVer: number };
export type Bordsskrivning = Bordsrad & { iSpel: readonly string[] };   // spelare med dragen insats i öppen hand

export type Lasplan = { rooms: readonly string[]; players: readonly string[] };   // det globala låset tar lagret självt, till steg 8
export type Behorighetsfraga = Readonly<{ spelareId: string; bordId: string; commandId: string;
  authority: unknown; lockedPlayers: readonly string[] }>;

export interface Klockenhet {                          // lever bara under runLocked. Har varken kvitton eller command-nycklar
  rooms: { read(bordId: string): Promise<Bordsrad | null>; write(bordId: string, rad: Bordsskrivning): Promise<void> };
  rundor: {
    oppna(r: { rundaId: string; bordId: string; spelversion: number; skoId: string; vid: number }): Promise<void>;
    avgjord(r: { rundaId: string; vid: number }): Promise<void>;                     // en gång, annars fel
  };
  wallet: Planbok;                                     // ur grund/planbok, bunden till enhetens lås
  versioner: { fryst(bordId: string, version: number): Promise<Spelversion>;
    aktuell(bordId: string): Promise<{ version: Spelversion; oppet: boolean }> };   // oppet: får ett nytt fönster eller en ny runda börja
  members: Medlemsport; presence: Narvaroport; ticks: Klockport; pause: Pausport;
  audit: Kedjeport; outbox: { put(rad: Utkorgsrad): Promise<void> };
  savepoint(): Promise<unknown>; rollbackTo(punkt: unknown): Promise<void>;
}
/** Före svaret true kastar varje skrivning och receipts.get. Plånboken tar bara nycklar av slaget command. */
export interface Kommandoenhet extends Klockenhet {
  behorighet(fraga: Behorighetsfraga): Promise<boolean>;   // före kvittot, också vid omförsök
  receipts: Kvittoport;
}
export interface Bordslager {
  runLocked<T>(plan: Lasplan, slag: 'kommando', gor: (enhet: Kommandoenhet) => Promise<T>): Promise<T>;
  runLocked<T>(plan: Lasplan, slag: 'klocka', gor: (enhet: Klockenhet) => Promise<T>): Promise<T>;
  read: Bordslasning;                                  // room, members, memberRooms, schedulingRooms, tick, funds …
  presence: { touch(bordId: string, spelarId: string, vid: number): Promise<void> };
  outbox: Utkorgslasning;                              // pending, deliveredVer, ack
  audit: { verifyChain(): Promise<Kedjesvar> };
}

export type Klockhandelse = Readonly<{ tickId: string; kind: Klockslag; roomId: string; scheduledAt: number; playerId?: string;
  baseTickId?: string; retry?: number; blockedPlayers?: readonly string[] }>;       // de tre sista vid nytt försök efter blocked
export type Klockslag = 'window.close' | 'insurance.timeout' | 'turn.autostand' | 'round.settle' | 'round.next'
  | 'seat.absent' | 'seat.release' | 'seat.idle';
export type Klockutfall = 'applied' | 'superseded' | 'rejected' | 'blocked';

export interface Koordinator {
  command(ctx: { actorId: string; authority?: unknown; clientSnapshot?: boolean }, input: unknown):
    Promise<{ result: unknown; replay: boolean; snapshot: unknown }>;
  tick(handelse: Klockhandelse, val?: { captureActors?: (spelare: readonly string[]) => unknown }):
    Promise<{ tickId: string; outcome: Klockutfall | 'not_due'; replay?: boolean; result?: unknown }>;   // not_due skrivs aldrig
  dueTicks(vid: number, val: { onRoomError?: (bordId: string, fel: unknown) => void | Promise<void>;
    observeRoom?: (bordId: string, v: { version: number; presentationVer: number }) => void; onIdle?: (alla: boolean) => void }):
    Promise<readonly Klockhandelse[]>;
  snapshot(bordId: string, spelarId: string | null, val?: { client?: boolean }): Promise<unknown>;
  seen(bordId: string, spelarId: string): Promise<void>;
  deliverOutbox(sink: Mottag, val?: { skipRoom?: (bordId: string) => boolean }):
    Promise<{ delivered: number; superseded: number; failed: number }>;               // bort i steg 8
}

// De mindre portarna. Samma fält som i dag, utom name på medlemmen (avgörande 12).
export type Medlem = { actorId: string; memberGen: number; active: boolean; joinedAt: number };
export interface Medlemsport { get(bordId: string, spelarId: string): Promise<Medlem | null>;
  list(bordId: string, val?: { activeOnly?: boolean }): Promise<readonly Medlem[]>;
  put(bordId: string, medlem: Medlem): Promise<void>; roomsOf(spelarId: string): Promise<readonly string[]> }
export interface Narvaroport { get(bordId: string, spelarId: string): Promise<number | null> }
export type Kvittonyckel = { roomId: string; actorId: string; commandId: string };
export type Kvitto = { fingerprint: string; result: unknown };
export interface Kvittoport { get(nyckel: Kvittonyckel): Promise<Kvitto | null>; put(nyckel: Kvittonyckel, kvitto: Kvitto): Promise<void> }
export type Klockrad = { tickId: string; room: string; kind: Klockslag; outcome: Klockutfall; result: unknown;
  blockedOn: unknown; committedAt: number };
export interface Klockport { get(tickId: string): Promise<Klockrad | null>; put(rad: Klockrad): Promise<void> }
export interface Pausport { get(spelarId: string): Promise<number | null>; extend(spelarId: string, till: number): Promise<number> }
export type Kedjerad = { seq: number; room: string; roundId: string | null; at: number; parent: number | null; type: string;
  payload: string; previousHash: string; hash: string };
export type Kedjesvar = { ok: true; head: { seq: number; hash: string } | null } | { ok: false; seq: number; reason: string };
export type Skorad = { shoeId: string; room: string; commitment: string; openedAt: number; closedAt: number | null; proof: unknown };
export interface Kedjeport {
  append(rad: { room: string; roundId: string | null; shoeId: string | null; at: number; parent: number | null; type: string;
    payload: unknown }): Promise<{ seq: number; hash: string }>;   // shoeId blir kolumnen shoe_id och ingår inte i hashen
  openShoe(rad: Pick<Skorad, 'shoeId' | 'room' | 'commitment' | 'openedAt'>): Promise<void>;
  closeShoe(rad: Pick<Skorad, 'shoeId' | 'room' | 'proof'> & { closedAt: number }): Promise<void>;
  shoe(skoId: string): Promise<Skorad | null>; engineDraws(bordId: string, skoId: string): Promise<readonly unknown[]> }
export type Utkorgsrad = { roomId: string; auditSeq: number; talkId: string; ver: number; payload: unknown };
export type Mottag = (rad: Utkorgsrad) => Promise<'applied' | 'stale'>;
export interface Utkorgslasning { pending(): Promise<readonly Utkorgsrad[]>; deliveredVer(bordId: string): Promise<number>;
  ack(rad: Utkorgsrad, status: 'delivered' | 'superseded'): Promise<void> }
export interface Bordslasning extends Planbokslasning {
  room(bordId: string): Promise<Bordsrad | null>; version(bordId: string, version?: number): Promise<Spelversion>;
  oppet(bordId: string): Promise<boolean>;             // läses av dueTicks bara när window.close eller round.next är i tur
  members(bordId: string, val?: { activeOnly?: boolean }): Promise<readonly Medlem[]>;
  memberRooms(spelarId: string): Promise<readonly string[]>; presence(bordId: string, spelarId: string): Promise<number | null>;
  schedulingRooms(): Promise<readonly { bordId: string; stamp: string; occupied: boolean }[]>;
  tick(tickId: string): Promise<Klockrad | null>; pausedUntil(spelarId: string): Promise<number | null> }
export type Skounderlag = { skor: readonly Skorad[]; vald: Skorad | null; kedja: readonly Kedjerad[]; rader: number };

export class TableError extends Error { readonly code: string }
export class LockSetExceeded extends Error { readonly need: { rooms?: string[]; players?: string[] } }
export function fingerprint(varde: unknown): string;
export function tickIdOf(h: { roomId: string; kind: Klockslag; anchor: string; scheduledAt: number }): string;

export const GENESIS: 'genesis';
export function chainRow(fore: string, rad: { room: string; roundId: string | null; at: number;
  parent: number | null; type: string; payload: unknown }): { payload: string; previousHash: string; hash: string };
export function verifyChain(rader: readonly Kedjerad[], fore?: string): Kedjesvar;
```

`Planbok` och `Planbokslasning` importeras ur `@scout/grund-planbok/regler`, `Spelversion` som typ ur `@scout/grund-publicering`.

Regler som följer med oförändrade:

- **Låsordningen i steg 6:** det globala låset alltid och först (`globalaLas: ['spel']`), borden sorterade med radlås, spelarna sorterade med `taSpelarlas`, sist kedjans globala lås (`pg_advisory_xact_lock(3, 0)`). Mottagaren tar klass 4 per bord. En enhet som behöver fler lås kastar `LockSetExceeded`, rullas tillbaka och försöks igen, högst fyra gånger.
- **Bordets rad låses innan reservationer och händer skrivs.** Triggern `table_version_guard` läser dem utan eget lås (kvittot från steg 1). `spelserver` kan inte ta `FOR SHARE` på `publish.games` eller `identity.operators`, så inget i steget bygger på ett sådant lås.
- Allt i en enhet sparas eller ingenting. Ett kvitto skrivs i samma transaktion som sin effekt. Närvaro skrivs efter commit och aldrig vid upprepning.
- En port som sparas undan och används efter enhetens slut kastar fel.
- Ett databasfel förgiftar enheten. Det går inte att fånga och fortsätta.
- **I en yttre transaktion** delar `transaktion()` klient och förgiftar redan. `runLocked` tar därför en sparpunkt inne i det nästlade arbetet. Räcker inte låsen rullas enheten tillbaka till sparpunkten, arbetet lämnar ett värde och `LockSetExceeded` kastas först när det nästlade är klart. Alla andra fel kastas inifrån.
- `seen_at`, `until_at` och `opened_at` är tidsstämplar i databasen och hela millisekunder i koden. Omvandlingen görs bara i lagret. `at_ms` i kedjan är heltal.

### 3.2 `@scout/grund-spelbord` (servern)

```ts
/** globaltLas är true om inget sägs, och bort i steg 8. Bara proven stänger av det, så att de finare låsen syns. */
export function skapaBordslager(val: { pool: Databaspool; behorig: Behorig; lockTimeoutMs?: number; statementTimeoutMs?: number;
  globaltLas?: boolean }): Bordslager;
export type Behorig = (tx: Tx, fraga: Behorighetsfraga) => Promise<boolean>;     // bara exakt true släpper igenom

// Kommer också ut ur ./uppslag, den enda dörr ytorna får läsa
export function lasBord(db: Las, bordId: string): Promise<{ bordId: string; spelId: string; bolagId: string } | null>;
export function lasBordForSpel(db: Las, spelId: string, nr?: number): Promise<{ bordId: string } | null>;

export function skapaBordskorning(val: {
  pool: Databaspool; klocka: { nu(): number }; slump: RandomPort; behorig: Behorig;   // RandomPort ur grund/slump/kvitto
  skapaKoordinator: (b: { store: Bordslager; clock: () => number; random: RandomPort }) => Koordinator;
  oversatt: (rad: Utkorgsrad) => unknown;                                        // bort i steg 8
  harLyssnare: (bordId: string) => boolean;
  vidCommit?: (h: { bordId: string; spelare: readonly string[] }) => void;
  vidObservation?: (h: { bordId: string; version: number; presentationVer: number; spelversion: number }) => void;
  vidFel?: (h: { kod: Korningskod; bordId: string | null }) => void;
  intervallMs?: number;                                                          // 250
}): Bordskorning;

export type Bordskorning = {
  starta(): Promise<void>; stoppa(): Promise<void>; pumpa(): Promise<void>; vack(bordId?: string): void;
  halsa(): Korningshalsa;                                                        // läge, senaste lyckade varv, bord och utkorg med fel, trängsel
  bordshalsa(bordId: string): Bordsfelsvy | null;   // null: friskt
  kommando(ctx: { spelareId: string; authority: unknown }, kommando: unknown): Promise<{ result: unknown; replay: boolean; snapshot: unknown }>;
  lage(bordId: string, spelareId: string): Promise<unknown>;
  narvarande(bordId: string, spelareId: string): Promise<void>;
  presentation(bordId: string): Promise<unknown | null>;
};
export type Bordsfelsvy = Readonly<{ bordId: string; fel: number; sedan: number; nastaForsok: number; sparrat: boolean }>;
export type Korningshalsa = Readonly<{ lage: 'stopped' | 'starting' | 'running' | 'stopping'; failed: boolean;
  senastLyckad: number | null; senasteFel: number | null; bord: readonly Bordsfelsvy[]; utkorg: readonly Bordsfelsvy[]; trangsel: number }>;
export type Korningskod = 'shared_table_system_failed' | 'shared_table_room_failed'
  | 'shared_table_room_contention' | 'shared_table_outbox_failed' | 'shared_table_commit_observer_failed';

export function lasSkounderlag(db: Las, bordId: string, skoId?: string): Promise<Skounderlag | null>;
```

- Steg 7 använder samma namn. `behorig` får `commandId`, och `authority` bär `{ bindning, avbryt }` som lagret aldrig tittar i.
- **Klockan i en dragen runda:** felet rullar tillbaka, skriver inget utfall, syns i bordshälsan och larmar genom `vidFel`. Samma vila som andra bordsfel. `rejected` skrivs bara för `window.close` och platsernas händelser.
- **Klockan på ett stängt spel:** `dueTicks` läser `oppet` bara när `window.close` eller `round.next` är i tur. `round.next` läggs då inte ut. `window.close` får ett eget `tickId`, så att en tidigare avvisad händelse inte hindrar att insatserna släpps.
- `kod` i `vidFel` är en rad i loggen, aldrig ett svar till spelaren.
- Ett bord som inte går att läsa stoppar aldrig de andra. Ett fel ger bordet vila som fördubblas, från 250 millisekunder till högst 30 sekunder, och efter tre fel i rad är bordet spärrat för kommandon tills ett varv lyckas. Ett driftfel stoppar hela varvet. Trängsel räknas men är inget fel.
- `lage` och `presentation` är råa. Urvalet av vad spelaren får se är steg 7.
- En läsning som faller efter commit ger ett fel, men rundan står kvar och samma `commandId` ger det sparade svaret.

**Äger:** `play.tables`, `play.rounds`, `play.shoes`, `play.table_members`, `play.table_presence`, `play.table_receipts`, `play.table_ticks`, `play.table_audit` och `play.player_breaks`, och till steg 8 de tre utkorgstabellerna (`play.presentation_outbox`, `play.presentation_delivery` och `play.presentation_receiver`).

### 3.3 `@scout/spel-blackjack/spelbord` (ren kod)

```ts
export function skapaKoordinator(b: { store: Bordslager; clock: () => number; random: RandomPort;
  absentMs?: number; onlineMs?: number; maxLockAttempts?: number }): Koordinator;
export const TABLE_CONTRACT: 'blackjack-table/1';
export const FULL_TABLE: { keepBoxes: 3; waitingMs: 30_000; idleSeatMs: 90_000 };

export type Bordsregler = { configVersion: number; language: 'en' | 'sv';
  limits: { min: number; max: number; sideMax: number }; chips: readonly number[]; refill: number;
  betMs: number; actionMs: number; leadMs: number; cardMs: number };             // belopp i ören
/** Prövar form och samma intervall som databasens spärr, aldrig mot dagens förval. Kastar SpelversionFel. */
export function regler(version: Spelversion): Bordsregler;
/** Vid publicering. Hämtar själv talen ur spelgranser(forval) och speltider(), så att inget tal kommer utifrån. Okänd nivå kastar. */
export function provaRegler(u: { sprak: Sprak; forval: string }): Regelprov;
export class SpelversionFel extends Error { readonly kod: 'granser_ogiltiga' | 'tider_ogiltiga' | 'sprak_ogiltigt' }

export function avrakningsrader(i: { hander: readonly Hand[]; agare: readonly (string | null)[];
  utbetalningar: readonly { box: number; amount: number }[] }):
  readonly { spelarId: string; insats: number; ater: number; hander: readonly Hand[] }[];

export function oversattPresentation(rad: Utkorgsrad): Presentation | null;      // bort i steg 8

export function shoeClosingEvidence(rader: readonly Kedjerad[], bordId: string, skoId: string, val: { complete: boolean }): Stangningsbevis;   // kärnans typ
export function provaSkobevis(underlag: Skounderlag, bordId: string): Skoredovisning;

// kontrakt/skoredovisning.ts. Kärnan har redan en typ som heter Skobevis.
export type Skoredovisning = { status: 'open' | 'verified' | 'incomplete' | 'failed'; skoId: string; commitment: string;
  oppnad: number; stangd: number | null; proof?: unknown;                         // proof bara när status är verified
  sparning: { status: 'verified'; references: readonly { roomId: string; shoeId: string; roundId: string; configVersion: number }[] }
    | { status: 'unavailable' | 'failed'; reason: string } };
```

- Kommandona är de femton i dag: `join`, `leave`, `bet`, `undo`, `clear`, `doubleBets`, `allSeats`, `repeat`, `ready`, `act`, `insurance`, `next`, `pause`, `refill`, `wait`.
- Felen är `TableError` med dagens 28 koder. I ett kommando översätts plånbokens `WalletDenied` och `PlanbokFel` och kärnans `BlackjackCoreError` på samma ställen som i dag (`coordinator.mjs:881-882`). I klockan gäller avgörande 15. Allt annat är driftfel och rullar tillbaka.
- Bordets id och `commandId` ska vara uuid. Annat ger `INVALID_ROOM` och `REQUEST_ID_REQUIRED` innan databasen nås.
- Tidskontrollen i den gamla koden (`postgres-store.mjs:319`) krävde exakt insats- och beslutstiden, men bara vid publicering. Den blir `provaRegler`, som själv hämtar talen ur `speltider()` och `spelgranser(forval)`. Ytan anropar den före publiceringen i etapp 5 och kan inte skicka in egna tal.
- Kärnans funktioner nås med relativa importer inne i paketet. Kärnans typ `Handelse` importeras som `Karnhandelse`, eftersom kontraktet har en egen `Handelse`.
- Koordinatorn skickar alltid med gränser till kärnan. Utan gränser gäller kärnans egna förval.
- `me.lastSettlement` är `{ roundId, insats, ater } | null` i hela ören, sidoinsatser och försäkring inräknade.

### 3.4 `@scout/spel-blackjack/kontrakt/handelser` (ren kod)

```ts
import type { Atgard, Bordsrunda, Bordsvy, HandNr, Kort } from './lage.ts';       // HandNr är 1 till 4. Den och Bordsvy läggs till i steget

export type Handelse =
  | { type: 'deal'; to: 'player' | 'dealer'; box: number | null; handIndex: number | null; handNr: HandNr | null; card: Kort | null; faceDown: boolean; shoeDraw: number }
  | { type: 'reveal'; to: 'dealer'; card: Kort; shoeDraw: number }
  | { type: 'settle'; dealerTotal: number; dealerBlackjack: boolean;
      hands: readonly { box: number; handIndex: number; handNr: HandNr; stake: number; returned: number; outcome: string }[] }
  | { type: 'turn'; box: number; handIndex: number; handNr: HandNr; legalActions: readonly Atgard[] }
  | { type: 'split'; box: number; handNr: HandNr; nyttHandNr: HandNr; insats: number }
  | { type: 'double'; box: number; handNr: HandNr; insats: number }
  | { type: 'insurance'; steg: 'erbjuden' | 'svar' | 'avgjord'; box: number | null; tagen: boolean | null; insats: number | null; ater: number | null }
  | { type: 'peek'; dealerBlackjack: boolean }
  | { type: 'idle' };
export type Presentation = { roomId: string; ver: number; kind: 'plan' | 'collect' | 'window'; windowId: string;
  configVersion: number; startAt: number; endAt: number; events: readonly Handelse[] };

/** Tar hela vyn med handNr satt, inte bara rundan. Ett fönster räknas ur null och null. Räknar aldrig fram ett handNr. */
export function presentationEvents(fore: Bordsvy | null, efter: Bordsvy | null, op: string, extra?: { action?: Atgard }): readonly Handelse[];
export function settlementLine(runda: Bordsrunda | null): 'lose' | 'dealerblackjack' | 'dealerbust' | 'blackjack' | 'win' | 'push' | null;
```

- `card` är `null` när kortet ligger med baksidan upp. `reveal` kommer exakt en gång, efter kortet som utlöste den och före dealerns extrakort.
- `Rundvy`, `Spelvy` och `Atgard` finns redan i `kontrakt/lage.ts`. Del 0 lägger till `Bordsrunda` och `Bordsvy`, som är samma vy med `handNr` på varje hand. Utan dem går händelserna inte att skriva. Inget definieras om här.
- `handNr` är fast för handen hela rundan. `handIndex` är platsen i listan och kan flytta sig.
- `peek` säger bara om dealern har blackjack, aldrig vilket kort. Den kommer aldrig före det som regeln ändå avslöjar.
- `insurance` med `steg: 'erbjuden'` har `box: null`. `svar` och `avgjord` har en box var.
- `settlementLine` ger `null` hellre än ett ord som är falskt för de flesta händerna.
- Steg 7 lägger till sitt urval för spelaren i samma fil: `synligPresentation`.

### 3.5 Vad steget behöver av andra

| Från | Signatur jag räknar med | Används av |
|---|---|---|
| `grund/databas` (steg 1) | `Databaspool`, `Tx`, `Las`; `transaktion(pool, arbete, { lage?, granser?, globalaLas? })`; `saktDatabasfel(fel)`; `bigint` som säkert heltal | A, B, F |
| `grund/databas` | Nästlat arbete på samma pool delar redan klient och förgiftar. Ingen egen dörr för det behövs, se 3.1. | A |
| `grund/databas` | `kravSchema(pool, versioner)` vid start. Ersätter `assertInstalled` i lagret och mottagaren. | B, steg 7 |
| `grund/slump/kvitto` (steg 2, ren) | `RandomPort` med `rng(settings?)`, `nonce()` och `uuid()`; `digest` och kvittots prövning. I drift `secureRandom()` ur `/kalla`, i prov `seededRandom` ur `@scout/prov-fixtur/slump`. | A, B, D, F |
| `spel/blackjack/karna` (steg 2) | `newGame({ random })`, `step(state, kommando, { limits }, { random, funding })`, `publicView(state)`, `BlackjackCoreError`, `verifyShoe(proof, commitment, avslut)`, `SHOE_RESERVE_POLICY`. Rundans och skons id är uuid ur `slump.uuid()`. Alla belopp i ören. | D, F |
| `spel/blackjack/kontrakt` (steg 2) | `lage.ts` (`Atgard`, `Rundvy`, `Spelvy`), `tider.ts`, `granser.ts` och `gransnivaer.ts`. `handlingar.ts` finns först i etapp 5. | C, D |
| `grund/planbok` (steg 3) | `oppnaPlanbok(tx, { assertPlayer, assertRoom, namnrymd })`, `lasPlanbok(las)`, `taSpelarlas(tx, ids)`, `avrakna`, `WalletDenied`, `PlanbokFel`, `ledgerKey`, och `kontrolleraBocker` i proven | A, D, E |
| `grund/planbok/regler` (steg 3, ren) | `WalletDenied`, `PlanbokFel`, `ledgerKey` och typerna. Speltypen läser bara den här dörren. | 0, D |
| `grund/publicering` (steg 5) | `Spelversion` och `lasSpelversion(db, gameId, version)`, också för pausat spel | A, D |
| `grund/publicering` | `lasAktuellVersion(db, gameId): Promise<{ version: Spelversion; lage; oppet } \| null>`, också när spelet är pausat. `versioner.aktuell` ger `version` och `oppet` ur svaret. `lasSpelstart` används inte här. Typen `Regelprov`. | A, D |
| `prov/databas` (steg 1) | `nyProvdatabas(t).som('spelserver')`, `egetKluster(t).startaOm('snallt' \| 'hart')`, `startaBarn(t, fil)` | A, E |
| `prov/fixtur` (steg 1) | Scout och två bolag med spelare i två valutor, ett spel i två versioner, fast klocka | A–F |
| `prov/fixtur/aktor` (steg 4) | `provaktor`: proven som publicerar behöver en inloggad aktör | A, E |
| `grund/konton`, `grund/bolag` (steg 4) | Koden behöver dem inte. `behorig` kommer utifrån i steg 7. | – |

## 4. Proven

### Gamla prov

| Gammal provfil | Fall i dag | Tas in | Ny plats | Resten |
|---|---:|---:|---|---|
| `T/blackjack/blackjack-table.mjs` | 43 | 42 | `bord` (38), `visning-stoppar-aldrig` (4) | Rad 153 och 220 mätte filmers längd och blir ett fall: tiden beror bara på antalet kort och versionens två tal |
| `T/blackjack/shared-table-client-snapshot.mjs` | 24 | 22 | `lasning` | Rad 257, två fall, till steg 7 |
| `T/blackjack/shared-table-runtime.mjs` | 24 | 23 | `korning` | Rad 519 stryks |
| `T/blackjack/table-player-actions.mjs` | 19 | 19 | `spelarhandlingar` | – |
| `AT/rooms/shared-table-proof-readout.test.mjs` | 15 | 12 | `skobevis` | Rad 77, 85 och 91 till steg 7 |
| `T/blackjack/blackjack-presentation.mjs` | 14 | 10 | `handelser` (9), `visning-stoppar-aldrig` (1) | Fyra filmfall stryks |
| `T/blackjack/shared-postgres-transaction.mjs` | 14 | 14 | `grund/spelbord/prov/delad-transaktion` | – |
| `T/blackjack/shared-table-full.mjs` | 11 | 10 | `fullt-bord` | Rad 333 till etapp 5 |
| `T/blackjack/shared-table-settled.mjs` | 11 | 11 | `avgjort-bord` | – |
| `T/blackjack/shared-table-command-authority.mjs` | 8 | 8 | `behorighet` | – |
| `T/blackjack/table-limit-profiles.mjs` | 5 | 5 | `granser` | – |
| `T/blackjack/table-state-recovery.mjs` | 1 | 1 | `aterhamtning` | – |
| **Summa med `test()`** | **189** | **177** | | |
| `T/blackjack/postgres-shared-table.mjs` | 11 + 1 vakt | 11 + 1 | `bord-databas` | Vakten: fel schema nekar start |
| `T/presentation/runtime/postgres-presentation-flow.mjs` | 8 | 6 | `handelser-databas` | Rad 99 och 273 stryks |
| `T/presentation/runtime/postgres-presentation-receiver.mjs` | 5 + 1 vakt | 5 | `mottagare-databas` | Samma vakt som ovan |
| **Summa kontroller som får `test()`** | **26** | **23** | | |

Där inget annat står är den nya platsen `spel/blackjack/prov/<namn>.test.ts`. Personnamn i gamla provrubriker följer inte med.

**Fem filer delas mellan D och E.** De gamla proven kör PostgreSQL-lagret, också när fallet bara gäller koordinatorn. D skriver om hjälparna så att de läser genom lagrets portar, och kör fallen mot minneslagret. Det här väntar på E:

| Fil | Till E | Ny plats |
|---|---|---|
| `avgjort-bord` | Rad 167, 240, 276 och 293: en ny version publiceras | `spelversion-databas` |
| `fullt-bord` | Rad 245, 255 och 282: bordets rad skrivs direkt i databasen | `bord-databas` |
| `lasning` | Rad 134, 144, 158 och 177, och SQL-varianten av rad 303, 337, 354 och 369 | `lasning-databas` |
| `behorighet` | Rad 164: frågornas ordning på en riktig anslutning | `bord-databas` |
| `skobevis-databas` | Hela filen, som F skriver men kör först i E:s omgång | – |

Del D och F är alltså inte klara förrän steg 3 och publiceringen är inne.

**De fyra som vänds.** Rad 306, 321, 333 och 1037 kräver i dag att fel filmbudget, saknad film eller en avvikelse mellan kortdragning och visning rullar tillbaka `ready`, `window.close` eller nästa fönster. Nytt krav i alla fyra: rundan går igenom, saldo, ledger, kedja, kvitto och utkorg finns, och tiden är `leadMs + kort * cardMs`. De ska ha setts falla mot koordinatorn med budgeten kvar.

**Skrivs om i steg 8, inte nu:** `delad-transaktion` rad 73 och 151, `bord` rad 371 och 948 (global kedja), 761 och 789 (utkorgen), och leveransdelen i `handelser-databas`.

### Nya prov

**S** betyder att provet ska ses falla en gång när skyddet tas bort. Antalen fall är skattningar.

| # | Prov | Fil | Del | S | Fall |
|---:|---|---|---|---|---:|
| N1 | Första versionen på ett spel ger bord 1. Version 2, upprepning och avbruten publicering ger inget nytt bord. | `grund/spelbord/prov/bord` | A | S | 4 |
| N2 | Kedjans hash är exakt den gamla kodens för sparade rader. Ändrad rad, hopp i numret och fel föregångare upptäcks. | `grund/spelbord/prov/kedja` | A | S | 5 |
| N3 | **Samma kontraktsprov mot minneslagret och PostgreSQL-lagret:** återrullning, sparpunkt, kvitto, låsplan, stängd port, belopp, tomt bord, och att skons id hamnar på kedjans rad så att `engineDraws` hittar den. | `grund/spelbord/prov/lagerkontrakt` | A | | 13 × 2 |
| N4 | Lagret vägrar varje skrivning i ett kommando innan behörigheten svarat `true`, och `receipts.get` likaså. Klockans enhet har inga kvitton, och en nyckel av slaget `command` nekas där. | samma | A | S | 4 |
| N5 | Fasta rader: `UPDATE` och `DELETE` på kvitto, klockhändelse och kedja nekas. `rounds` tar bara `settled_at`, en gång. `commitment` ändras aldrig. | `grund/spelbord/prov/sparrar` | A | S | 7 |
| N6 | Spelversionen går inte att byta under en runda eller med en reservation kvar, inte ens med direkt SQL. | samma | A | S | 3 |
| N7 | Två enheter utan kedjans lås kan inte få samma nummer. | samma | A | S | 1 |
| N8 | Rollen `webb` läser bordets öppna kolumner men nekas `state`, skor, kedja och kvitton. `studio`, `dealerworker` och `lasning` nekas allt. | `grund/spelbord/prov/roller` | A | | 6 |
| N9 | Körningen med en påhittad koordinator: de fyra felklasserna, vila, väckning, stopp mitt i ett varv. | `grund/spelbord/prov/korning` | B | | 6 |
| N10 | **Visningen stoppar aldrig ett utfall.** Översättaren, mottagaren och händelseräkningen kastar fel vid insats, beslut och avräkning. Kortlek, saldo, ledger, kedja, kvitto och avräkning är identiska med körningen utan fel. | `visning-stoppar-aldrig` | C | S | 9 |
| N11 | En runda där dealern får tolv kort ger en händelse per kort, ett `reveal` och `settle` sist (krav 12 i `KRAV.md`). | `handelser` | C | | 1 |
| N12 | 300 slumpade rundor: dealerns dolda kort och skons kommande kort finns inte i någon utkorgsrad, något läge eller något svar före `reveal`. | `handelser` | C | S | 1 |
| N13 | Inget resultat före avräkningen: inget `settle`, ingen utbetalning och inget utfall i läget innan `round.settle` har sparats. | `handelser` | C | S | 2 |
| N14 | Ett prov per felkod. Hela lagret jämförs före och efter. | `nekat` | D | | 28 |
| N15 | Plånbokens och kärnans fel på rätt väg. Kommando: `WalletDenied` och `PlanbokFel` nekar. `window.close`: `WalletDenied` blockerar, `PlanbokFel` avvisar. Försäkringen: `WalletDenied` blockerar. **Avräkningen, den automatiska handen och försäkringen: ett `PlanbokFel` eller ett kärnfel kommer en gång, inget sparas, bordet syns i hälsan, och nästa försök betalar ut exakt en gång.** | `nekat` | D | S | 7 |
| N16 | En plats som delas till fyra händer, genom koordinatorn: en debitering per delning och en avräkningsrad med rätt summa. | `bord` | D | | 2 |
| N17 | En insats som inte är delbar med 100 ören nekas av koordinatorn, innan kärnan anropas. Kärnan nekar den inte: bordet och kärnan räknar i hela ören, och ingen räknar om (kvittot från steg 2). Utan neket blir försäkringen och 3:2 halva ören. `provaRegler` ger exakt nivåns tal och de fasta tiderna, okänd nivå och okänt språk kastar, och det finns inget argument för ett eget belopp. | `granser` | D | | 6 |
| N18 | Ogiltig spelversion vid bindning: rundan är avräknad, bordet syns i bordshälsan, de andra borden fortsätter, och en rättad version öppnar fönstret. | `spelversion-databas` | E | | 2 |
| N19 | Läsfel efter commit: anropet faller, pengarna står kvar, samma `commandId` ger samma svar. | `lasning` | D | | 1 |
| N20 | Version 2 publiceras mitt i en runda. Rundan slutar enligt version 1, också efter omstart. Nästa följer version 2. `rounds` och `round.started` säger samma version. Spelet pausas mitt i: rundan avräknas, och nästa fönster öppnas först när spelet öppnas igen. | `spelversion-databas` | E | S | 3 |
| N21 | `kontrolleraBocker` är tom efter varje databasprov i steget. En egen fråga visar att ingen avgjord runda har dragna insatser utan avräkning. | `bocker-databas` | E | S | 2 |
| N22 | Scouts spelare vid ett annat bolags bord: plats, runda och avräkning med båda bolagen och spelarens valuta. | `bocker-databas` | E | | 1 |
| N23 | Riktiga anslutningar samtidigt: samma pengar från två bord, samma kommando två gånger, samma klockhändelse från två processer. | `bord-databas` | E | S | 3 |
| N24 | Processen dör efter debitering, mitt i avräkningen och efter commit men före svaret. | `bord-databas` | E | | 3 |
| N25 | **Samma rundor som den gamla koden.** 200 rundor inspelade ur facit med fast slump och klocka spelas om: samma kort, utfall, händelser och tider, och belopp gånger hundra. De fyra nya händelsetyperna och `handNr` räknas inte med. | `bordsfacit` | D | | 1 |
| N28 | **Slumpen kastar mot riktig databas** (S3): vid start av en runda, vid ett drag och vid skobyte, i kommando och i klocka. Saldo, reservation, ledger, kedja, kvitto och sko är orörda. Samma kommando eller klockhändelse går sedan igenom exakt en gång. Mottaget från steg 2. | `slump-databas` | E | S | 6 |
| N29 | **Stängt spel med öppet fönster och lagd insats:** paus, borttagning, avstängt bolag och borttaget bolag. Insatsen släpps, inget dras, ingen runda börjar, en rad i kedjan. Öppnas spelet igen kommer nästa fönster. | `stangt-spel-databas` | E | S | 5 |
| N30 | **Ett ändrat förval i koden stoppar inget.** En version med andra tider och gränser än dagens förval spelas, avräknas och får sitt nästa fönster. | `spelversion-databas` | E | S | 2 |
| N31 | Påfyllningen: beloppet är versionens, ett belopp i kommandot tas aldrig emot, spärrad och pausad spelare nekas, samma `commandId` ger en påfyllning, ett nytt ger en till. | `spelarhandlingar` | D | | 4 |
| N32 | Det globala låset syns i databasen under både kommando och klocka. Proven av bordets, spelarens och kedjans lås körs med och utan det (`globaltLas: false`), så att det inte döljer ett lås som saknas. | `grund/spelbord/prov/lagerkontrakt` | A | S | 3 |

- Till listan kommer N26 i `handelser` (del C, S, 6 fall): `handNr` är detsamma genom två delningar, och `split`, `double`, `insurance` och `peek` kommer i rätt ordning, `peek` aldrig med ett kort. N27 i `lasning` (del D, 2 fall): `lastSettlement` stämmer med avräkningens rad.
- N20 bär också regel 4 för scen och bolag (avgjord 30 december): en ändrad scen når spelet som en ny spelversion, och bordet byter vid nästa runda som för varje annan ny version. Steget behöver inget eget prov för det. Koden som skriver versionen byggs i etapp 6.
- Varje databasprov körs som rollen `spelserver`, aldrig som ägaren. Annars döljs saknade rättigheter.
- S-proven som tar bort ett databasskydd gör det i sin egen databas. Kodens skydd tas bort för hand en gång, och det redovisas i PR:en. För hand gäller N4, N10, N12, N13, N15, N29 och N30, och dessutom: spelarlåset, kvittot, klockhändelsens id, sparpunkten, låsplanen och ordningen behörighet före kvitto.
- Proven med databas faller om databasen saknas. De hoppas aldrig över.
- **Skyddsnätets nummer här:** R7, S3 (databasens halva), S4, S5, S6, P1, P5, P6, D1, D2, D3, D5, D6, D7 och D8. Vilket prov som bär vilket nummer står i `dorrar.md`, avsnitt 7. Ledaren stämmer av listan före merge.

## 5. Databasfunktioner och filnummer

| Nummer | Innehåll | Körs av |
|---|---|---|
| `040-bordets-rad.sql` | Trigger på `publish.games`, bara `AFTER UPDATE OF current_version`: när numret går från tomt till ett tal skapas bord 1 med spelets bolag, versionen, fasen `open` och `state` lika med JSON-värdet `null`. Finns bordet händer inget. Ägs av migratorn, `SECURITY DEFINER`, låst `search_path`, ingen egen körrätt till någon roll. Fixturen lägger in spel med `INSERT` och berörs inte. | triggern |
| `041` | Utgår. Allt i listan nedan finns i baslinjen. | – |
| `041`–`049` | Lediga. Utkorgens borttagning och kedjans byte i steg 8 tar nästa nummer. | – |

Funktionen bakom triggern i `040` skrivs i `MED_AGARENS_RATT` i `schema-baslinje.test.ts`, i samma ändring som SQL-filen. Annars fäller steg 1:s prov den.

Det här bygger steget på, och allt finns i baslinjen (läst i grundschemat). Del A skriver bara proven som visar det:

- Utkorgens tre tabeller.
- Unikt index på `play.table_audit(seq)`. Kedjan är global till steg 8, men primärnyckeln är bord och nummer. Utan indexet kan två rader få samma nummer, och läsningen av kedjans huvud blir en full genomsökning.
- Triggern som nekar byte av `game_version` under en runda eller med reservationer (datamodellen, avsnitt 3, rad 8).
- `rounds` fast utom `settled_at`, `shoes` fast utom `closed_at` och `proof`, och de fasta tabellerna.
- `player_breaks.until_at` kan bara förlängas.
- `table_members` har spelarens och spelets bolag i var sin kolumn (tillägget överst i datamodellen).

**Rättigheter som rollmatrisen måste ge.** Allt finns i steg 1. Rätten till `INSERT` på `tables` är borttagen för `spelserver` i steg 1:s bygge, för raden skapas av triggern. Ett nytt undantag från de hårda gränserna i `roller-matris.test.ts` är ett beslut för ledaren, inte en rättning av provet.

`spelserver` har ingen rätt på `publish.game_addresses`, och steget läser inte adressen: bordet nås genom `lasBordForSpel`, och versionen genom `lasSpelversion` och `lasAktuellVersion`. Läser en del ändå adressen läggs rätten till, med skälet i matrisen (ledarens avgörande 30 december).

| Tabell | `spelserver` | `webb` |
|---|---|---|
| `tables` | SELECT, UPDATE. Ingen INSERT. | SELECT på `id`, `operator_id`, `game_id`, `table_no`, `game_version`, `phase`, `updated_at` |
| `rounds` | SELECT, INSERT, UPDATE på `settled_at` | – |
| `shoes` | SELECT, INSERT, UPDATE på `closed_at` och `proof` | – |
| `table_members`, `table_presence`, `player_breaks` | SELECT, INSERT, UPDATE | – |
| `table_receipts`, `table_ticks`, `table_audit` | SELECT, INSERT | – |
| Utkorgens tre | SELECT, INSERT, UPDATE | – |

Övriga roller får inget.

## 6. Ändringar i `granser.json`

```json
"rena": ["spel/*/karna", "spel/*/kontrakt", "spel/*/spelbord", "grund/spelbord/portar.ts"],
"tabeller": {
  "play.tables": { "agare": "grund/spelbord", "lasare": [] },
  "play.rounds": { "agare": "grund/spelbord", "lasare": [] },
  "play.shoes": { "agare": "grund/spelbord", "lasare": [] },
  "play.table_members": { "agare": "grund/spelbord", "lasare": [] },
  "play.table_presence": { "agare": "grund/spelbord", "lasare": [] },
  "play.table_receipts": { "agare": "grund/spelbord", "lasare": [] },
  "play.table_ticks": { "agare": "grund/spelbord", "lasare": [] },
  "play.table_audit": { "agare": "grund/spelbord", "lasare": [] },
  "play.player_breaks": { "agare": "grund/spelbord", "lasare": [] },
  "play.presentation_outbox": { "agare": "grund/spelbord", "lasare": [] },
  "play.presentation_delivery": { "agare": "grund/spelbord", "lasare": [] },
  "play.presentation_receiver": { "agare": "grund/spelbord", "lasare": [] }
}
```

- Raderna under `tabeller` finns redan från steg 1. Steget ändrar bara `rena` och `vantar`.
- `vantar`: raden `spel/blackjack/spelbord` stryks. Steg 2 lade in den.
- Raden `"grund/spelbord": { "laser": [planbok, publicering, slump] }` finns redan. Den kräver att alla tre står i paketets `package.json`, och det gör de.
- `aldrig_i_webblasaren` har redan `grund/spelbord` och `spel/*/spelbord`.
- Raden i `dorrar` för `grund/spelbord/index.ts` läggs in i steg 3:s öppning: bara `tjanster/spelserver` får läsa den. Ytorna får `./uppslag`.
- `spel/blackjack/package.json` får `@scout/grund-spelbord`, `@scout/grund-planbok` och `@scout/grund-publicering` (den sista bara för typer), och dörrarna `./spelbord`, `./kontrakt/handelser`, `./kontrakt/kommandon`, `./kontrakt/skoredovisning` och `./kontrakt/ateranslutning`. Steg 2:s `prov/dorr.test.ts` låser listan över dörrar och utökas i samma commit. Provens beroenden är utvecklingsberoenden.
- **Reserv för `rena`:** `import type` följs inte av grinden, bara värden. Går det ändå inte att hålla plånbokens eller slumpens dörr ren stryks raden, och provet på rad 1005 blir kvar som skydd. Grindens regel luckras inte upp.

## 7. Delarna

**Del 0 görs av ledaren i en commit först:** båda paketens `package.json`, `LAS-MIG.md`, `typer.ts`, `fel.ts`, `nycklar.ts`, `portar.ts`, `uppslag.ts`, båda `index.ts` med signaturer, kontraktets typer (`ateranslutning`, `kommandon`, `skoredovisning`, och `Bordslage`, `Bordsvy`, `Bordsrunda` och `HandNr` i `lage`), `spel/blackjack/prov/dorr.test.ts`, `prov/fixtur/package.json` (dörren `./bordslager`, beroendena `@scout/grund-planbok` och `@scout/grund-spelbord`), `granser.json` och `package-lock.json`. Därefter kan sex delar byggas samtidigt.

| Del | Filer som bara den skriver | Beror på | Storlek (skattning) |
|---|---|---|---:|
| **A. Lagret** | `grund/spelbord/{kedja,enhet,skriv,rundor,las,bord}.ts` och deras prov, `prov/fixtur/bordslager.ts`, `040`. Raderna till rollfilen skrivs i rapporten | 0, steg 1, steg 3 (plånbokens dörr), steg 5 (`lasSpelversion`, `lasAktuellVersion`), steg 4 (`provaktor`, bara i N1) | 27 % |
| **B. Körningen** | `grund/spelbord/{korning,felklass,mottagare}.ts`, `grund/spelbord/prov/korning.test.ts`, `spel/blackjack/prov/korning.test.ts` | 0. De fall som kör den riktiga koordinatorn väntar på D. | 13 % |
| **C. Händelserna** | `kontrakt/handelser.ts`, `spelbord/oversattare.ts`, `prov/{handelser,visning-stoppar-aldrig}.test.ts`, `prov/visningsgrind.ts` | 0, steg 2. Proven genom koordinatorn väntar på D. | 10 % |
| **D. Koordinatorn** | `spelbord/{koordinator,avrakning,spelversion}.ts`, `prov/{bord,lasning,spelarhandlingar,fullt-bord,avgjort-bord,granser,aterhamtning,behorighet,nekat,bordsfacit}.test.ts`, `prov/fixtur/bordsfacit.json` | 0, steg 2, minneslagret ur A | 26 % |
| **E. PostgreSQL-proven** | `prov/{bord,lasning,handelser,mottagare,spelversion,stangt-spel,slump,bocker,roller}-databas.test.ts`, `prov/bordsprocess.ts` | A, B, C, D, steg 3, 4 (`provaktor`) och 5 | 15 % |
| **F. Skobeviset** | `spelbord/{skoavslut,skobevis}.ts`, `grund/spelbord/skounderlag.ts`, `prov/{skobevis,skobevis-databas}.test.ts` | 0, steg 2. `skobevis-databas` väntar på A mot PostgreSQL och på steg 5 | 9 % |

- Del A lämnar minneslagret först, eftersom C, D och F kör mot det.
- A och D rör pengar och ska granskas av någon annan än den som skrev dem.
- D är en del med flit: koordinatorns kommandon och klockhändelser delar samma tillstånd och går inte att bygga var för sig. `koordinator.ts` blir ungefär 750 rader (skattning).
- E skriver ingen produktkod. Hittar den ett fel går det till den del som äger filen.
- Allt går in i en PR. En halv koordinator har inget värde, och de vända proven måste komma i samma PR som koden.

## 8. Vad som kan byggas före stegen innan är klara

| Kan byggas nu | Mot vad |
|---|---|
| `nycklar.ts`, `fel.ts`, `typer.ts`, `ateranslutning.ts` med prov | Inget |
| `kedja.ts` med vektorer ur den gamla koden | `digest`: sha256 av JSON, tre rader |
| `handelser.ts` och tabellen för `settlementLine` | `Rundvy` och `Spelvy` i `kontrakt/lage.ts` |
| Minneslagret i ören | Portarna i del 0 |
| `korning.ts`, `felklass.ts` och N9 | En påhittad koordinator och ett påhittat lager |
| `avrakning.ts`, `spelversion.ts` | Förplanens typ `Spelversion` |
| `koordinator.ts` skriven och typkontrollerad | Kärnans dörr som typer |
| Inspelningen av `bordsfacit.json` | Facit, en gång, utanför repot |

| Måste vänta | På |
|---|---|
| Att köra något prov genom koordinatorn | Steg 2: kärnan i ören |
| `skriv.ts`, `rundor.ts`, `las.ts` mot riktiga tabeller, `040`, rollerna | Steg 1: baslinjen, `prov/databas` och `transaktion` |
| Plånboken inne i enheten | Steg 3, del A |
| `versioner` i enheten och N20 | Steg 5: de tre läsningarna och publiceringen |
| Del E, och `skobevis-databas` i del F | A till D och steg 1, 3, 4 och 5 |

Tills de riktiga typerna finns kan del 0 ha dem som lokala typer. De byts mot importer före PR och får inte bli kvar. Ordningen in i `main` är 1, 2, 3, 4 konton, 5 filer, 4 bolag, 5 publicering, 6, 7, 8. Steg 7 kan börja mot dörrarna i avsnitt 3.

## 9. Risker, och det som lämnas

Sannolikhet och påverkan är skattningar, 1–5.

| # | Risk | Sannolikhet | Påverkan | Motmedel |
|---:|---|---:|---:|---|
| 1 | **Pengakoden byter allt på en gång:** ören, uuid, tabeller, `avrakna` och portar. Ett ställe som räknar i kronor ger fel med faktor hundra, och ett ställe som skriver i fel ordning fälls av en främmande nyckel mitt i en runda. | 3 | 5 | N25 mot den gamla kodens rundor, N21 efter varje databasprov, N3 mot båda lagren. |
| 2 | **Antagna dörrar stämmer inte.** Steg 3 och 5 är inte byggda än. | 2 | 4 | Dörrarna är avstämda i `dorrar.md`, och baslinjen är läst. Del 0 börjar med att jämföra typerna med koden. |
| 3 | **Lås och trängsel.** Kedjans globala lås gör att alla bord väntar på varandra, och `behorig` tar konto och session medan det hålls. Ett globalt lås döljer också att ett finare lås saknas. | 3 | 4 | Tidsgränser som i dag (5 och 15 sekunder), trängsel räknas per bord, N7 och N23 ses falla. Ordningen byts i steg 8. |
| 4 | Prov som ser gröna ut men inte prövar något, eftersom minneslagret är snällare än PostgreSQL. | 3 | 4 | N3 körs mot båda. Databasproven körs som `spelserver`. S-proven redovisas i PR:en. |
| 5 | Koordinatorn känner inte igen plånbokens fel. Ett nekat köp blir då ett driftfel som försöks om och om igen. | 3 | 4 | En enda klass var, ur `grund/planbok/regler`. N15 har ett fall per väg. |
| 5b | Ett fel i avräkningen som aldrig går över: bordet försöker igen för evigt och rundan står öppen. | 2 | 4 | Pengarna är orörda och bordet syns i hälsan och larmar. Andra bord fortsätter. Rättelsen är en ny utrullning, sedan betalas rundan ut av sig själv. |
| 6 | Något ur filmdelen blir kvar eller för mycket klipps. Rad 172-200 blandar tidsregeln, som ska vara kvar, med filmbudgeten. | 2 | 3 | De fyra vända proven, tidsfallet i `bord` och N25 som jämför tiderna. |
| 7 | Triggern som skapar bordet fäller en publicering om den har fel. | 2 | 4 | N1, och publiceringens egna prov i steg 5 körs igen med `040` på plats. |
| 8 | Grinden fäller `spel/blackjack/spelbord` som oren på grund av en dörr i `grund`. | 3 | 2 | Rena underdörrar, annars reserven i avsnitt 6. |

**Det andra steg måste veta**

| Steg | Vad |
|---|---|
| 1 | `INSERT` på `play.tables` bort för `spelserver`. Fixturens bord ska ha `state` lika med JSON-värdet `null`. Båda är gjorda i steg 1:s bygge. |
| 2 | `prov/dorr.test.ts` ska gå att utöka med fler dörrar. Databasens halva av S3 är mottagen här (N28). |
| 3 | `WalletDenied` måste bära `walletGen`: ett blockerat uttag försöks igen först när den ändrats. |
| 5 | Första publiceringen skapar bordets rad genom `040`. |
| 7 | Bordets id kommer ur `lasBordForSpel`, inte ur en uträkning. `behorig` körs efter låsen och får inte ta bordslås. En pausad spelares runda avräknas av klockan. `readSnapshot` finns inte. Ingen yttre transaktion behövs. |

**Lämnas vidare**

| Vad | Vart |
|---|---|
| Utkorgen, mottagaren, översättaren och visningsgrinden bort; `presentation` och `presentation_ver` skrivs i bordets egen transaktion | Steg 8, egen PR |
| En kedja per bord, och det unika indexet på numret bort | Steg 8, egen PR |
| Ny låsordning: bolagen delat, bordets rad, spelare, konto och session. Då stryks de globala låsen, deltagandet i en yttre transaktion och `withTickTransaction`, som ingen anropar efter steg 7. | Steg 8, egen PR |
| `due_at`: schemaläggaren frågar bara efter bord som har något att göra | Steg 8 eller senare. Till dess frågar varje varv efter alla bord, som i dag. |
| Rutten för skobeviset, urvalet av läget, kanalen, tillträdet | Steg 7 |
| Uppmätta tider för `lead_ms` och `card_ms` | Etapp 5, när dealern rör sig |
| Regeln att en nettoförlust aldrig firas som vinst. Avräkningens rad bär insats och återbetalning med sidoinsatser och försäkring, så klienten har talen. | Etapp 5, `spel/blackjack/klient` |
| Fallet genom kanal och klient (`shared-table-full.mjs:333`) | Etapp 5, steg 2 |
| Ytans anrop av `provaRegler` före publicering | Etapp 5 |
| En ändrad scen ger en ny spelversion per spel, skriven i samma transaktion som *Lägg ut* (regel 4, avgjord 30 december, se `dorrar.md`, 2.9). Bolaget publicerar inte om. Bordet byter version först vid rundgränsen (N20), så steg 6 ändras inte. | Etapp 6 |
| Visningen av ören som kronor är också delat med 100. Den läggs i en enda funktion, eftersom provet av omräkningen bara läser `kontrakt`, `karna` och `spelbord`. | Etapp 5 |
| Fler bord per spel än ett | Senare; `table_no` finns redan |
