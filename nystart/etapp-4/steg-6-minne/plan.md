# Etapp 4, steg 6: spelbordet, första körningen

Planen säger vad körningen levererar, vem som bygger vad och vilka dörrar senare steg får räkna med. Den bygger på [förplanen](../plan-6.md) och [dörrarna](../dorrar.md). Säger de olika gäller ledarens avgöranden, sedan dörrarna, sedan den här planen och sist förplanen. Varje avsteg från dörrarna står i avsnitt 3.6. Gamla sökvägar gäller arbetskopian `facit-09a3002b`, nya gäller det här repot. Förkortningar: `BJ/` = `services/game/games/blackjack/`, `T/` = `test/`, `AL/` = `apps/admin/lib/`, `AT/` = `apps/admin/test/`.

Läget i korthet:

- Ett nytt paket, `grund/spelbord` (lager, kvitton, klocka, revisionskedja), och två nya delar i `@scout/spel-blackjack`: `spelbord/` och fyra filer i `kontrakt/`. En databasfil, `040`.
- 27 rader ur flyttlistan och en rad som tas in tidigt. Sex delar efter en förberedelse. Inga nya beroenden utifrån.
- 167 av de 177 gamla fallen byggs nu. 10 väntar helt på den andra körningen, och 8 av de 167 får där också en variant mot PostgreSQL. De 23 kontroller som saknade `test()` väntar alla.
- Väntar: hela del E ur förplanen, `skobevis-databas` och bytet av de lokala typerna. Listan står i avsnitt 9.
- Stegets PR öppnas efter den andra körningen.

**Kontrollerat mot koden på `b865fb1c4`:**

| Förplanen säger | Så är det nu | Följd |
|---|---|---|
| Paketets `package.json` får beroendet på `grund/publicering` | Paketet finns inte, och `npm install` fäller ett beroende som saknas | Beroendet läggs in i den andra körningen. Raden i `granser.json` ger inget fel så länge paketet saknas, för regeln `laser` prövar bara paket som finns. **Ingen rad i `vantar` behövs.** |
| `MED_AGARENS_RATT` ligger i `schema-baslinje.test.ts` (ledaren och dorrar.md) | Listan ligger i `grund/databas/roller/matris.ts`, och provet importerar den | Del `lagret` skriver raden där, tillsammans med raden i `FUNKTIONER`. Provet ändras inte. |
| Rollmatrisen måste ge rätterna i förplanens avsnitt 5 | Alla finns i steg 1:s rader, också för `publish.games`, `publish.game_versions` och `identity.operators` | **Ingen ny `GRANT` i `03-rattigheter.sql`.** |
| Kärnans egna förval gäller utan gränser | Kärnan nekar nu med `INVALID_CONFIG` när gränser saknas | Koordinatorn skickar alltid `{ limits }`. Inget prov räknar med ett förval. |
| Gränsprovet heter `granser` | `spel/blackjack/prov/granser.test.ts` finns sedan steg 2 | Det nya heter `bordsgranser.test.ts`. R7 i `dorrar.md`, avsnitt 7, pekar då på `bordsgranser`. |
| `prov/fixtur/bordsfacit.json` | Steg 2 lade sina facit i `spel/blackjack/prov`, och en fil i fixturen kräver en egen dörr | Filen läggs i `spel/blackjack/prov/bordsfacit.json`. |
| `deliverOutbox` ger tre antal | Körningen behöver veta vilket bord som föll, annars går vilan per bord inte att räkna | Ett tillägg: `onRoomError`, samma som i `dueTicks`. |
| `vidObservation` bär `spelversion` | `observeRoom` i samma dörr saknar den | Ett tillägg: `spelversion` i `observeRoom`. |
| `withTickTransaction` följer med till steg 8 | `skapaBordskorning` i `dorrar.md` har den inte | Den stryks nu, se rad 5 i avsnitt 2 och fallet i avsnitt 4. |
| Provets `dorr.test.ts` utökas | Provet har namnet "de fyra kontraktsfilerna" och en lista med fyra | Förberedelsen ändrar listan, namnet och `exports` tillsammans. |
| `tsconfig.ren.json` täcker ren kod | Den täcker `karna` och `kontrakt` med `types: []` | `kontrakt/handelser.ts` och `ateranslutning.ts` får inte använda `structuredClone`. `spelbord` läggs inte in i profilen: grinden `rena` vaktar den. |

**Provkört i en tillfällig mapp och en tillfällig databas, utanför repot:**

| Provkört | Utfall |
|---|---|
| Den gamla koordinatorn, det gamla minneslagret och den gamla fasta slumpen, importerade ur facit-kopian utan att något installeras | En runda startar. Inspelningen av `bordsfacit.json` går att göra så |
| Utkastet till `040` i avsnitt 3.5, installerat som `migrator` i PGlite med fixturen, och en publicering med ren SQL som `webb` | Version 1 ger bord 1 med fasen `open` och `state` lika med JSON-värdet `null`. Version 2 ger inget nytt bord. Ett direkt anrop nekas (42501) |
| Samma publicering med `current_version` satt före raden i `game_versions` | Nekas: 23503 på `tables_game_version`. Se *Till steg 5* i 3.5 |
| Signaturerna i avsnitt 3 och 7 mot dörrarna i arbetskopian, med TypeScript 7.0.2 | Gröna |

Resten bygger på läsning. Inga prov i repot är körda.

## 1. Vad steget levererar

### `grund/spelbord` (`@scout/grund-spelbord`, nytt)

| Fil | Innehåll | Skrivs av |
|---|---|---|
| `package.json` | Dörrarna `.`, `./portar` och `./uppslag` | förberedelsen |
| `LAS-MIG.md` | Dörrarna, tabellerna, låsordningen, felklasserna, vad som tas bort i steg 8 och reglerna i 3.7 | förberedelsen |
| `publicering.ts` | De lokala typerna ur `dorrar.md` 2.9. Kommentaren överst säger att filen byts mot importer ur `@scout/grund-publicering` före PR:en. Den enda filen med sådana typer | förberedelsen |
| `typer.ts` | Portarna: enhet, lager, läsning, koordinator, klockhändelse, och raderna de bär | förberedelsen |
| `fel.ts` | `TableError`, `LockSetExceeded`, `BordskorningsFel` | förberedelsen |
| `nycklar.ts` | `fingerprint`, `tickAnchor`, `tickIdOf`, `TICK_OUTCOMES` | förberedelsen |
| `kedja.ts` | `GENESIS`, `chainRow`, `verifyChain`. Samma fält i samma ordning som i den gamla koden | förberedelsen, sedan `lagret` |
| `portar.ts` | Den rena dörren. Bara vidareexport | förberedelsen |
| `index.ts` | Serverns dörr: allt ur `portar.ts` och serverns funktioner | förberedelsen |
| `uppslag.ts` | Ytornas dörr: bara `lasBord` och `lasBordForSpel` | förberedelsen |
| `enhet.ts` | `skapaBordslager` och `runLocked`: lås i ordning, transaktion, sparpunkter, behörigheten före allt annat, stängda portar efteråt | `lagret` |
| `skriv.ts` | Portarna inne i enheten: bord, medlemmar, närvaro, kvitton, klockhändelser, paus, kedja, utkorg | `lagret` |
| `rundor.ts` | Skrivningen i `play.rounds` och `play.shoes` | `lagret` |
| `las.ts` | Läsningarna utanför enheten, utkorgens läsning och schemaläggarens fråga | `lagret` |
| `bord.ts` | `lasBord`, `lasBordForSpel` | `lagret` |
| `korning.ts` | `skapaBordskorning`: klockans varv, väckning, vila per bord, hälsa, stopp | `korningen` |
| `felklass.ts` | Skiljer driftfel, trängsel, bordsfel och utkorgsfel åt | `korningen` |
| `mottagare.ts` | Utkorgens mottagare. Översättaren är ett argument. Bort i steg 8 | `korningen` |
| `skounderlag.ts` | `lasSkounderlag`: skorna, kedjan och antalet i en enda läsning | `skobeviset` |
| `prov/*` | Se avsnitt 4 | `lagret`, `korningen`, `skobeviset` |

### `spel/blackjack` (`@scout/spel-blackjack`, finns)

**Kontraktets filer.** De går in i `main` före koden som använder dem, så de läser aldrig `spelbord/` eller `grund/spelbord`.

| Fil | Innehåll | Skrivs av |
|---|---|---|
| `kontrakt/lage.ts` | Läggs till: `HandNr`, `Bordshand`, `Bordsrunda`, `Bordsvy`, `Bordslage`. Resten rörs inte | förberedelsen |
| `kontrakt/kommandon.ts` | Typen `Bordskommando`. Resten skrivs i steg 7 | förberedelsen |
| `kontrakt/skoredovisning.ts` | Typen `Skoredovisning` | förberedelsen |
| `kontrakt/ateranslutning.ts` | `reconnectPresentation`, färdig. Bara typimporter | förberedelsen |
| `kontrakt/handelser.ts` | Typerna `Handelse` och `Presentation` (förberedelsen), `presentationEvents` och `settlementLine` | `handelserna` |
| `package.json`, `prov/dorr.test.ts` | Fyra nya kontraktsdörrar och dörren `./spelbord` | förberedelsen |

**Spelbordet:**

| Fil | Innehåll | Skrivs av |
|---|---|---|
| `spelbord/index.ts` | Dörren `./spelbord` | förberedelsen |
| `spelbord/typer.ts` | Bordets tillstånd och utkorgsradens innehåll, se 7 | förberedelsen |
| `spelbord/koordinator.ts` | Kommandon, klockhändelser, låsplaner och läget. Omkring 750 rader med flit | `koordinatorn` |
| `spelbord/avrakning.ts` | `avrakningsrader`: en rad per spelare ur händerna före `collect` och kärnans utbetalningar | `koordinatorn` |
| `spelbord/spelversion.ts` | `regler`, `provaRegler`, `SpelversionFel` och urvalet av spelare med öppen hand (`iSpel`) | `koordinatorn` |
| `spelbord/oversattare.ts` | `oversattPresentation`: utkorgsrad till presentation. Bort i steg 8 | `handelserna` |
| `spelbord/skoavslut.ts` | `shoeClosingEvidence` | `skobeviset` |
| `spelbord/skobevis.ts` | `provaSkobevis`: prövar beviset och binder rundorna till sina versioner | `skobeviset` |
| `prov/*` | Se avsnitt 4 | delarna |
| `LAS-MIG.md` | Spelbordet, de nya kontraktsfilerna och reglerna i 3.7 | förberedelsen |

### Övrigt

| Fil | Innehåll | Skrivs av |
|---|---|---|
| `prov/fixtur/bordslager.ts` | Minneslagret med samma portar som PostgreSQL-lagret, i hela ören | förberedelsen, sedan `lagret` |
| `prov/fixtur/package.json`, `LAS-MIG.md` | Dörren `./bordslager` och två beroenden | förberedelsen |
| `grund/databas/schema/040-bordets-rad.sql` | Bordets rad när ett spel får sin första version, se 3.5 | `lagret` |
| `grund/databas/schemakrav.ts` | En rad i `SUMMOR` | `lagret` |
| `grund/databas/roller/matris.ts` | En rad i `FUNKTIONER` och en i `MED_AGARENS_RATT` | `lagret` |
| `granser.json`, `package-lock.json` | Se avsnitt 6 | förberedelsen |

## 2. Rad för rad ur flyttlistan

En fil som blir flera har en rad per ny fil, så att varje rad har exakt en del.

| # | Gammal fil | Ny fil | Sätt | Del | Vad som ändras, och vad som hör till ett annat steg |
|---:|---|---|---|---|---|
| 1a | `AL/shared-table-proof-readout.mjs` (SQL) | `grund/spelbord/skounderlag.ts` | skriv om | `skobeviset` | En sats ger högst 50 skor, vald sko, högst 10 000 kedjerader och totalantalet. **Steg 7:** rutten, rollen och frågans form, för spelservern finns inte än. |
| 1b | samma, `traceRounds` och `project` (rad 15-107) | `spel/blackjack/spelbord/skobevis.ts` | skriv om | `skobeviset` | Versionen i spårningen blir ett positivt heltal. |
| 2 | `BJ/presentation/postgres-receiver.mjs` | `grund/spelbord/mottagare.ts` | bind om | `korningen` | Översättaren blir argument. `currentSnapshot` och `assertInstalled` stryks. **Steg 8:** filen tas bort. |
| 3a | `BJ/table/audit-chain.mjs` | `grund/spelbord/kedja.ts` | bind om | förberedelsen | `digest` läses ur `@scout/grund-slump/kvitto`. |
| 3b | samma, `shoeClosingEvidence` (rad 32) | `spel/blackjack/spelbord/skoavslut.ts` | bind om | `skobeviset` | `SHOE_RESERVE_POLICY` läses ur kärnan. |
| 4 | `BJ/table/ports.mjs` | `grund/spelbord/{typer,fel,nycklar}.ts` | bind om | förberedelsen | `WalletDenied` och `ledgerKey` finns sedan steg 3 i `grund/planbok`. Listan säger flytta, målbilden bind om. Målbilden gäller: portarna får nya fält. |
| 5 | `BJ/table/postgres-runtime.mjs` | `grund/spelbord/{korning,felklass}.ts` | bind om | `korningen` | Koordinatorn skickas in. `withSnapshotRead`, `prepareTick`, `speechDurations`, `onBudgetFallback`, `authorizeDealerPlayback`, `prepareDealerPlaybackChoice` och `walletMode` stryks. `withTickTransaction` också: dörren saknar den, och lagret tar det globala låset självt. |
| 6a | `BJ/table/postgres-store.mjs` | `grund/spelbord/{enhet,skriv,rundor,las}.ts` | bind om | `lagret` | Radlåset på spelarna (rad 162-165) blir `taSpelarlas`. Egen publicering av inställningar och `readSnapshot` stryks. Skornas SQL (rad 239-252) stannar. |
| 6b | samma, rad 197 och 319 | `spel/blackjack/spelbord/spelversion.ts` | bind om | `koordinatorn` | Urvalet av spelare med öppen hand, och tidskontrollen som blir `provaRegler`. |
| 7 | `T/blackjack/shared-postgres-transaction.mjs` | `grund/spelbord/prov/delad-transaktion.test.ts` | bind om | `lagret` | Studios lås (rad 8) byts mot ett påhittat. **Steg 8:** rad 73 och 151 skrivs om när låsordningen byts. |
| 8 | `T/fixtures/blackjack/table-memory-store.mjs` | `prov/fixtur/bordslager.ts` | flytta | förberedelsen | Hela ören, `rundor`, `avrakna`, spelversioner och `oppet`. Provkontrollerna behålls. |
| 9 | `services/game/presentation/partner-presentation.mjs` | `spel/blackjack/kontrakt/handelser.ts` | bind om | `handelserna` | `withMovingOpening`, `clip` och `speak` stryks. `settlementLine` (rad 9-32) överlever. |
| 10 | `AT/rooms/shared-table-proof-readout.test.mjs` | `spel/blackjack/prov/skobevis.test.ts` | bind om | `skobeviset` | **Steg 7:** rad 77, 85 och 91, som provar roll, bolag och fråga i rutten. |
| 11 | `T/blackjack/blackjack-presentation.mjs` | `spel/blackjack/prov/{handelser,visning-stoppar-aldrig}.test.ts` | bind om | `handelserna` | Rad 256, 287, 317 och 397 stryks: de gäller film. |
| 12a | `T/blackjack/blackjack-table.mjs`, 39 av 43 fall | `spel/blackjack/prov/bord.test.ts` | bind om | `koordinatorn` | Rad 153 och 220 blir ett fall. |
| 12b | samma, rad 306, 321, 333 och 1037 | `spel/blackjack/prov/visning-stoppar-aldrig.test.ts` | bind om | `handelserna` | De fyra vänds, se avsnitt 4. |
| 13 | `T/blackjack/postgres-shared-table.mjs` | `spel/blackjack/prov/bord-databas.test.ts` | bind om | andra körningen | Behöver ett utlagt spel genom publiceringens kod. |
| 14 | `T/blackjack/shared-table-client-snapshot.mjs` | `spel/blackjack/prov/lasning.test.ts` | bind om | `koordinatorn` | **Steg 7:** rad 257, två fall, som provar urvalet för klienten. **Andra körningen:** nio fall mot PostgreSQL. |
| 15 | `T/blackjack/shared-table-command-authority.mjs` | `spel/blackjack/prov/behorighet.test.ts` | bind om | `koordinatorn` | **Andra körningen:** rad 164, frågornas ordning på en riktig anslutning. |
| 16 | `T/blackjack/shared-table-full.mjs` | `spel/blackjack/prov/fullt-bord.test.ts` | bind om | `koordinatorn` | **Etapp 5, steg 2:** rad 333, som går genom kanal och klient. |
| 17 | `T/blackjack/shared-table-runtime.mjs` | `spel/blackjack/prov/korning.test.ts` | flytta | `korningen` | Rad 519 (`prepareTick`) stryks. |
| 18 | `T/blackjack/shared-table-settled.mjs` | `spel/blackjack/prov/avgjort-bord.test.ts` | bind om | `koordinatorn` | SQL på rad 61-63 blir minneslagrets `publish`. |
| 19 | `T/blackjack/table-limit-profiles.mjs` | `spel/blackjack/prov/bordsgranser.test.ts` | flytta | `bordsproven` | Beloppen i ören. |
| 20 | `T/blackjack/table-player-actions.mjs` | `spel/blackjack/prov/spelarhandlingar.test.ts` | flytta | `koordinatorn` | Namnbytet på rad 127 stryks ur fallet: namnet sparas inte i bordet. |
| 21 | `T/blackjack/table-state-recovery.mjs` | `spel/blackjack/prov/aterhamtning.test.ts` | flytta | `koordinatorn` | – |
| 22 | `T/fixtures/blackjack/presentation-gate.mjs` | `spel/blackjack/prov/visningsgrind.ts` | flytta | `handelserna` | **Steg 8:** hjälpfilen tas bort med utkorgen. |
| 23 | `T/fixtures/postgres-shared-table-process.mjs` | `spel/blackjack/prov/bordsprocess.ts` | flytta | andra körningen | Barnprocessen hör till rad 13. |
| 24 | `T/presentation/runtime/postgres-presentation-flow.mjs` | `spel/blackjack/prov/handelser-databas.test.ts` | bind om | andra körningen | Rad 99 och 273 och importerna på rad 12-18 och 21 stryks. |
| 25 | `T/presentation/runtime/postgres-presentation-receiver.mjs` | `spel/blackjack/prov/mottagare-databas.test.ts` | bind om | andra körningen | Provet kör koordinatorn och översättaren. Mottagarens egna regler provas nu i `grund/spelbord/prov/mottagare.test.ts`. |
| 26 | `BJ/presentation/outbox-presentation.mjs` | `spel/blackjack/spelbord/oversattare.ts` | bind om | `handelserna` | Rad 7 och 28-31, repliker och `legacy` stryks. **Steg 8:** filen tas bort. |
| 27 | `BJ/table/coordinator.mjs` | `spel/blackjack/spelbord/{koordinator,avrakning}.ts` | bind om | `koordinatorn` | Klipps: rad 11-13, 147-165, 172-191, 195-200, anropet på 216 och `acknowledgeDealerPlayback` (449-469, 968). Rad 192 blir `cfg.leadMs + draws * cfg.cardMs`. Nytt: reglerna i 3.7. |

**Tas in tidigare än listan säger:** `packages/presentation/contracts/shared-room-replay.mjs` står på steg 7 och blir `spel/blackjack/kontrakt/ateranslutning.ts` i förberedelsen. Översättaren och två prov läser den.

**Fall som väntat från tidigare steg:**

| Gammal plats | Ny plats | Del |
|---|---|---|
| `T/games/rng-integration.mjs:148` | `spel/blackjack/prov/bord.test.ts`: kvittot för blandningen finns i `shoe.opened` och `engine.start`, aldrig i utkorgen | `koordinatorn` |
| `T/storage/database-roles.mjs:445`, `T/access/player-results.mjs:69`, `T/storage/postgres-native-table.mjs:147` och `T/fixtures/room-game-config-sql-checks.mjs` rad 142-165, 177 och 251-272 | `roller-databas`, `bocker-databas`, `spelversion-databas`, `skobevis-databas` | andra körningen |

## 3. Dörrarna

Signaturerna är de ur `dorrar.md`, med tilläggen i 3.6. Förberedelsen skriver dem ordagrant.

### 3.1 `@scout/grund-spelbord/portar` (ren kod, inget `pg` och inga nodtyper)

```ts
// Planbok och Planbokslasning ur @scout/grund-planbok/regler, Spelversion ur ./publicering.ts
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
    observeRoom?: (bordId: string, v: { version: number; presentationVer: number; spelversion: number }) => void; onIdle?: (alla: boolean) => void }):
    Promise<readonly Klockhandelse[]>;
  snapshot(bordId: string, spelarId: string | null, val?: { client?: boolean }): Promise<unknown>;
  seen(bordId: string, spelarId: string): Promise<void>;
  deliverOutbox(sink: Mottag, val?: { skipRoom?: (bordId: string) => boolean; onRoomError?: (bordId: string, fel: unknown) => void }):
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

export class TableError extends Error { readonly code: string; constructor(code: string, message: string) }
export class LockSetExceeded extends Error { readonly need: { rooms?: string[]; players?: string[] };
  constructor(need: { rooms?: string[]; players?: string[] }) }
export function fingerprint(varde: unknown): string;
export const TICK_OUTCOMES: readonly Klockutfall[];
export function tickAnchor(delar: readonly (string | number)[]): string;   // varje del procentkodas, sedan komma
export function tickIdOf(h: { roomId: string; kind: Klockslag; anchor: string; scheduledAt: number }): string;

export const GENESIS: 'genesis';
export function chainRow(fore: string, rad: { room: string; roundId: string | null; at: number;
  parent: number | null; type: string; payload: unknown }): { payload: string; previousHash: string; hash: string };
export function verifyChain(rader: readonly Kedjerad[], fore?: string): Kedjesvar;
```

Typerna ur `publicering.ts` släpps ut genom samma dörr. De är ordagranna ur `dorrar.md` 2.9 och inget annat paket än `grund/spelbord` definierar dem:

```ts
export type Speltyp = 'blackjack';
export type Spellage = 'draft' | 'live' | 'paused' | 'removed';
export type Granser = { forval: string; minMinor: number; maxMinor: number; sidoMaxMinor: number;
  pafyllningMinor: number; markerMinor: readonly number[] };             // hela ören, och varje tal delbart med 100
export type Tider = { insatsMs: number; beslutMs: number; ledMs: number; kortMs: number };
/** Beviset att talen kommer ur speltypens egna tabeller. Byggs bara av provaRegler i spel/<typ>/spelbord. */
declare const regelprov: unique symbol;
export type Regelprov = { readonly [regelprov]: true; readonly spel: Speltyp; readonly sprak: 'en' | 'sv';
  readonly granser: Granser; readonly tider: Tider };
export type Spelversion = { gameId: string; operatorId: string; spel: Speltyp; valuta: string; version: number;
  sprak: 'en' | 'sv'; sceneId: string; sceneVersion: number; granser: Granser; tider: Tider };
export type LasSpelversion = (db: Las, gameId: string, version: number) => Promise<Spelversion>; // en fryst version, även pausat spel
/** Pekarens version oavsett läge. null: spelet finns inte eller saknar version. Bordet och tillträdet läser den.
 *  oppet: spelet är live och bolaget aktivt, samma prövning som lobbyn och spelstarten. */
export type LasAktuellVersion = (db: Las, gameId: string) => Promise<{ version: Spelversion; lage: Spellage; oppet: boolean } | null>;
/** Bara till den andra körningen. */
export type Versionslasning = { lasSpelversion: LasSpelversion; lasAktuellVersion: LasAktuellVersion };
```

- `declare const regelprov` exporteras inte. Bara `provaRegler` bygger ett `Regelprov`, med en typomvandling.
- `portar.ts` och filerna i `spel/blackjack/spelbord` får inte ens som typ importera `pg` eller `node:*`. Grinden `rena` fäller det. `Behorig` bär `Tx` och hör därför till serverns dörr.

### 3.2 `@scout/grund-spelbord` och `./uppslag` (servern)

```ts
/** globaltLas är true om inget sägs, och bort i steg 8. Bara proven stänger av det, så att de finare låsen syns. */
export function skapaBordslager(val: { pool: Databaspool; behorig: Behorig; versioner: Versionslasning; lockTimeoutMs?: number; statementTimeoutMs?: number;
  globaltLas?: boolean }): Bordslager;
export type Behorig = (tx: Tx, fraga: Behorighetsfraga) => Promise<boolean>;     // bara exakt true släpper igenom

// Kommer också ut ur ./uppslag, den enda dörr ytorna får läsa
export function lasBord(db: Las, bordId: string): Promise<{ bordId: string; spelId: string; bolagId: string } | null>;
export function lasBordForSpel(db: Las, spelId: string, nr?: number): Promise<{ bordId: string } | null>;

export function skapaBordskorning(val: {
  pool: Databaspool; versioner: Versionslasning; klocka: { nu(): number }; slump: RandomPort; behorig: Behorig;   // RandomPort ur grund/slump/kvitto
  skapaKoordinator: (b: { store: Bordslager; clock: () => number; random: RandomPort }) => Koordinator;
  oversatt: (rad: Utkorgsrad) => unknown;                                        // bort i steg 8
  harLyssnare: (bordId: string) => boolean;
  vidCommit?: (h: { bordId: string; spelare: readonly string[] }) => void;
  vidObservation?: (h: { bordId: string; version: number; presentationVer: number; spelversion: number }) => void;
  vidFel?: (h: { kod: Korningskod; bordId: string | null }) => void;
  intervallMs?: number;                                                          // 250
}, delar?: Korningsdelar): Bordskorning;
/** Bara prov: ett annat lager, en annan prövning av schemat och egna timrar. */
export type Korningsdelar = { store?: Bordslager; provaSchema?: () => Promise<void>;
  setTimer?: (gor: () => void, ms: number) => unknown; clearTimer?: (timer: unknown) => void };
export class BordskorningsFel extends Error { readonly kod: 'inte_igang' | 'bordet_vilar'; constructor(kod: 'inte_igang' | 'bordet_vilar') }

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

- `kommando` nekar med `BordskorningsFel('bordet_vilar')` när bordet är spärrat, innan koordinatorn anropas. Efter ett nytt kommando, inte en upprepning, väcker `kommando` klockan själv.
- `vidCommit` anropas bara för klockans händelser, som i den gamla koden. Den som skickar ett kommando får svaret direkt.
- `starta` prövar `kravSchema(pool, [1, 40])` och installerar aldrig något.
- `kod` i `vidFel` är en rad i loggen, aldrig ett svar till spelaren. Ett fel i `vidFel`, `vidCommit` eller `vidObservation` ändrar inget utfall.
- `lage` och `presentation` är råa. Urvalet av vad spelaren får se är steg 7.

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
export class SpelversionFel extends Error { readonly kod: 'spel_ogiltigt' | 'granser_ogiltiga' | 'tider_ogiltiga' | 'sprak_ogiltigt' }

export function avrakningsrader(i: { hander: readonly Hand[]; agare: readonly (string | null)[];
  utbetalningar: readonly { box: number; amount: number }[] }):
  readonly { spelarId: string; insats: number; ater: number; hander: readonly Hand[] }[];

export function oversattPresentation(rad: Utkorgsrad): Presentation | null;      // bort i steg 8

export function shoeClosingEvidence(rader: readonly Kedjerad[], bordId: string, skoId: string, val: { complete: boolean }): Stangningsbevis;   // kärnans typ
export function provaSkobevis(underlag: Skounderlag, bordId: string): Skoredovisning;
```

### 3.4 `@scout/spel-blackjack/kontrakt/*` (ren kod)

```ts
// lage.ts (steg 6). Fälten är dagens; beloppen är hela ören och configVersion är versionens nummer.
export type HandNr = 1 | 2 | 3 | 4;
export type Bordshand = Hand & { handNr: HandNr };
export type Bordsrunda = Omit<Rundvy, 'boxes' | 'hands'> & { boxes: readonly Bordshand[]; hands: readonly Bordshand[] };
export type Bordsvy = Omit<Spelvy, 'round'> & { round: Bordsrunda | null };   // kärnans vy där varje hand bär sitt handNr
export type Bordslage = { contract: 'blackjack-table/1'; roomId: string; version: number; configVersion: number; windowId: string;
  phase: 'bets' | 'round' | 'settled'; roundId: string | null; turnSeq: number; unopened: boolean;
  owners: readonly (string | null)[]; seatGen: readonly number[]; bets: readonly Insats[];
  deadline: number | null; actionDeadline: number | null; plan: { id: string; startAt: number; endAt: number; turnAt: number } | null;
  round: Bordsrunda | null; shoe: Skovy | null; presentationVer: number; serverNow: number;
  players: readonly { id: string; seats: readonly number[]; ready: boolean; leaving: boolean; online: boolean }[];
  settings: { configVersion: number; language: Sprak; betMs: number; actionMs: number;
    limits: { min: number; max: number; sideMax: number }; chips: readonly number[]; refill: number };
  me: { id: string; seats: readonly number[]; memberGen: number; active: boolean; available: number; currency: string;
    pausedUntil: number | null; insuranceDue: boolean; lastSettlement: { roundId: string; insats: number; ater: number } | null } };

// kommandon.ts (steg 6). Fälten är dagens; chip är hela ören, commandId är ett uuid.
export type Bordskommando = { readonly roomId: string; readonly commandId: string } & (
  | { op: 'join'; memberGen: number; seats: readonly number[]; seatGens: Readonly<Record<string, number>> }
  | { op: 'leave'; memberGen: number }
  | { op: 'bet'; windowId: string; seat: number; field: 'main' | 'pp' | 'tp'; chip: number }
  | { op: 'allSeats'; windowId: string; chip: number }
  | { op: 'undo' | 'clear' | 'doubleBets' | 'repeat' | 'ready'; windowId: string }
  | { op: 'act'; roundId: string; turnSeq: number; box: number; handIndex: number; action: Atgard }
  | { op: 'insurance'; roundId: string; phase: 'insurance'; take: boolean }
  | { op: 'next'; roundId: string }
  | { op: 'pause' | 'refill' | 'wait' });

// handelser.ts (steg 6)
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

// skoredovisning.ts. Kärnan har redan en typ som heter Skobevis.
export type Skoredovisning = { status: 'open' | 'verified' | 'incomplete' | 'failed'; skoId: string; commitment: string;
  oppnad: number; stangd: number | null; proof?: unknown;                         // proof bara när status är verified
  sparning: { status: 'verified'; references: readonly { roomId: string; shoeId: string; roundId: string; configVersion: number }[] }
    | { status: 'unavailable' | 'failed'; reason: string } };

// ateranslutning.ts
export function reconnectPresentation(lage: Pick<Bordslage, 'roomId' | 'presentationVer'> | null, presentation: Presentation | null,
  val?: { appliedVer?: number }): { apply: true; presentation: Presentation } | { apply: false; reason: string };
```

- `presentationEvents` räknar aldrig fram ett `handNr`. Koordinatorn sätter numren på vyn, också på posterna i `boxes`, som alltid bär 1.
- `card` är `null` när kortet ligger med baksidan upp. `reveal` kommer exakt en gång, efter kortet som utlöste den och före dealerns extrakort.
- `insurance` med `steg: 'erbjuden'` har `box: null`. `svar` och `avgjord` har en box var. `peek` säger bara om dealern har blackjack, aldrig vilket kort, och kommer aldrig före det som regeln ändå avslöjar.
- `settlementLine` ger `null` hellre än ett ord som är falskt för de flesta händerna.

### 3.5 Databasen och minneslagret

**`040-bordets-rad.sql`.** Utkastet är provkört, se tabellen överst:

```sql
CREATE FUNCTION play.create_first_table() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO play.tables (operator_id, game_id, table_no, game_version, state)
  VALUES (NEW.operator_id, NEW.id, 1, NEW.current_version, 'null'::json)
  ON CONFLICT (game_id, table_no) DO NOTHING;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION play.create_first_table() FROM PUBLIC;

CREATE TRIGGER games_first_table AFTER UPDATE OF current_version ON publish.games
  FOR EACH ROW WHEN (OLD.current_version IS NULL AND NEW.current_version IS NOT NULL)
  EXECUTE FUNCTION play.create_first_table();
```

- Ingen `BEGIN` eller `COMMIT` i filen, schema före varje namn, och raden i `SUMMOR` läggs i samma ändring. Provet i `schemakrav.test.ts` säger vilken summa som gäller.
- `FUNKTIONER` i `roller/matris.ts` får `'play.create_first_table': []` under rubriken för steg 6, och `MED_AGARENS_RATT` får raden under en ny rubrik för steg 6. Ingen roll får köra funktionen direkt.
- Fixturen lägger in spel med `INSERT`, så triggern löser inte ut där.
- **Till steg 5:** nyckeln från bordets rad till `publish.game_versions` skjuts inte upp till slutet av transaktionen. `publiceraVersion` måste alltså lägga in raden i `game_versions` innan den sätter `games.current_version`.

**`@scout/prov-fixtur/bordslager`** (bara prov):

```ts
/** En version som går att spela: gränser 500 till 200 000 ören, ledMs 700, kortMs 500, insatsMs 20 000, beslutMs 15 000. */
export function provversion(andrat?: Partial<Spelversion>): Spelversion;
export type Minneslagerval = {
  bord?: readonly { id: string; versioner: readonly Spelversion[]; oppet?: boolean }[];   // den sista versionen är den aktuella
  spelare?: readonly { id: string; saldo: Oren; valuta?: Valuta; status?: Spelarstatus }[];
  behorig?: (fraga: Behorighetsfraga) => Promise<boolean>;                                // förval: alltid true
};
export type Felpunkt = 'rooms.write' | 'receipts.put' | 'ticks.put' | 'wallet.reservation' | 'wallet.credit' | 'wallet.avrakna'
  | 'audit.append' | 'outbox.put' | 'rundor.oppna';
export interface Provkontroll {
  stats: { units: number; lockRetries: number };
  failOnce(namn: Felpunkt, hoppaOver?: number): void;
  publish(bordId: string, andrat?: Partial<Spelversion>): Spelversion; sattOppet(bordId: string, oppet: boolean): void;
  fund(spelarId: string, saldo: Oren): void; sattStatus(spelarId: string, status: Spelarstatus): void;
  otherWriterDebit(spelarId: string, belopp: Oren): void; uncoveredDebit(spelarId: string, belopp: Oren): void;
  mutateRoom(bordId: string, andra: (tillstand: Record<string, unknown>) => void): void;
  mutateReservations(andra: (rader: Map<string, Reservation>) => void): void; tamperAudit(seq: number, andra: (rad: Kedjerad) => void): void;
  balance(spelarId: string): Oren; ledger(): readonly unknown[]; settlements(): readonly unknown[]; rundor(): readonly unknown[];
  skor(): readonly Skorad[]; audit(): readonly Kedjerad[]; ticks(): readonly Klockrad[]; receipts(): readonly unknown[];
  reservations(): readonly Reservation[]; outbox(): readonly Utkorgsrad[];
}
export function skapaMinneslager(val?: Minneslagerval): Bordslager & { provkontroll: Provkontroll };
```

Minneslagret är lika strängt som databasen där koordinatorn kan göra fel: id som inte är ett uuid med små bokstäver nekas, ett bord eller en spelare utanför planen ger `LockSetExceeded`, en rörelse i en runda som inte finns nekas vid enhetens slut, fasen och `oppenRundaId` måste höra ihop, versionen går inte att byta under en runda eller med en reservation, och en port som används efter enhetens slut kastar.

### 3.6 Tillägg och avsteg från `dorrar.md`

Ledaren för in dem i `dorrar.md`, eller säger nej innan den andra körningen börjar.

| # | Vad | Skäl |
|---:|---|---|
| 1 | `skapaBordslager` och `skapaBordskorning` tar `versioner: Versionslasning` | Bara i den här körningen. Den andra körningen stryker argumentet och läser publiceringen direkt i `enhet.ts` och `las.ts`. |
| 2 | `skapaBordskorning` tar ett andra argument, `Korningsdelar` | Provet av körningen ligger i `spel/blackjack/prov` och når bara dörren. Den gamla koden hade samma argument. Ingen tjänst får använda det. |
| 3 | `observeRoom` bär `spelversion` | `vidObservation` lovar den redan. |
| 4 | `deliverOutbox` tar `onRoomError(bordId, fel)` | Vilan per bord kräver att körningen vet vilket bord som föll. |
| 5 | `tickAnchor` och `TICK_OUTCOMES` släpps ut ur `./portar` | Koordinatorn bygger ankaret. `tickIdOf` tar det färdigt. |
| 6 | `BordskorningsFel` med koderna `inte_igang` och `bordet_vilar` | Steg 7 svarar 503 på båda. |
| 7 | En ny kod i `TableError`: `WRONG_CURRENCY` | Tillträdet prövar spelarens valuta. Steg 7 lägger in den bland `FELKODER` med 409. Bordet har alltså 29 koder. |
| 8 | Speltypen får publiceringens typer genom `@scout/grund-spelbord/portar` | `spel/blackjack` behöver då aldrig ett eget beroende på publiceringen, och bytet i den andra körningen rör en enda rad. |
| 9 | Gränsprovet heter `bordsgranser`, och `bordsfacit.json` ligger i `spel/blackjack/prov` | Se tabellen överst. |

### 3.7 Regler som koordinatorn och lagret följer

Allt som inte står här är som i den gamla koden, också kommandonas namn, ordningen på systemets händelser och ordningen på anropen till slumpen. Annars stämmer inte `bordsfacit`.

**Pengar**

1. **Valutan.** `join` är enda vägen till ett medlemskap. Koordinatorn jämför `wallet.currency(spelare)` med spelversionens valuta innan något skrivs, och nekar med `WRONG_CURRENCY`. Ett prov faller utan prövningen.
2. **Ordningen vid start:** skohändelserna, `rundor.oppna`, plånbokens `consume` per spelare i id-ordning, sist `engine.start` i kedjan. Kedjans radordning är densamma som förut, eftersom plånboken inte skriver där.
3. **Avräkningen.** `avrakna` anropas en gång per spelare med hand i rundan, också för den som förlorade allt, och alla i samma transaktion och med samma `vid`. Sedan `rundor.avgjord`. `spelId` och `spelbolagId` kommer ur spelversionen.
4. **Avräkningen binder aldrig en ny version.** Raden i den gamla `settle` som öppnade ett nytt fönster när ingen ägde en plats stryks. `round.next` öppnar det. En ogiltig version ger då ett driftfel i `round.next`, bordet står kvar i `settled`, och pengarna är rätt.
5. **Insatsen** ska vara delbar med 100 ören. `regler` nekar en version där något tal inte är det, och koordinatorn prövar varje ny insats på samma ställe som bordets gränser och nekar med `LIMITS`, innan kärnan anropas. Provet lägger in en udda insats i `lastBets` med `mutateRoom` och skickar `repeat`. Koden får inte innehålla `* 100` eller `/ 100`: provet av omräkningen läser källtexten.

**Bordets rad**

6. `Bordsrad.oppenRundaId` är satt i `running` och `settled` och `null` bara i `open`. Databasen kräver det.
7. `rooms.write` anropar `wallet.syncHands` med `iSpel` innan den ändrar bordets rad.
8. Ett bord som ingen öppnat har `tillstand` lika med `null`. Klockan hoppar över det och räknar det som vilande. Första `join` skapar tillståndet och binder den aktuella versionen.

**Stängt spel**

9. `oppet` läses i samma enhet som händelsen. Klockan läser `read.oppet` bara när `window.close` eller `round.next` är i tur.
10. `window.close` på ett stängt spel har ankaret `[windowId, 'stangt']`, släpper alla reservationer, nollställer insatser, klara, historik och deadline, och skriver en rad i kedjan, `window.released`. Ingenting dras och ingen runda börjar.
11. `round.next` läggs inte ut när spelet är stängt. Kommandot `next` ändrar då ingenting. `ready` ger `started: false`. `join` och `bet` prövar inte `oppet`: det gör tillträdet i steg 7.
12. När den sista ägaren lämnar i `settled` öppnas ett nytt fönster direkt bara om spelet är öppet och versionen går att binda. Annars stannar bordet i `settled`, så att ingen hindras från att lämna.

**Fel**

13. I `round.settle`, `turn.autostand`, `insurance.timeout` och `round.next` kastas varje fel ut ur enheten, utom `WalletDenied` i försäkringen, som blir `blocked`. I `window.close` blir `WalletDenied` `blocked`, och `PlanbokFel` och `TableError` blir `rejected`. Platsernas händelser är som förut. `not_due` skrivs aldrig.
14. I ett kommando översätts `WalletDenied`, `PlanbokFel` och `BlackjackCoreError` på samma ställen som i den gamla koden.

**Lås och behörighet**

15. **Lagret tar det globala låset själv**, först av allt, i kommando och klocka: `globalaLas: ['spel']`. Sedan borden (`FOR NO KEY UPDATE`, sorterade), spelarna med `taSpelarlas`, sist kedjans lås (klass 3). `globaltLas: false` finns bara för proven.
16. **Behörigheten före allt.** I en `Kommandoenhet` kastar varje skrivning, `receipts.get` och `savepoint` tills `behorighet` har svarat exakt `true`. `lasOmAktor` får inte anropas efter en sparpunkt, och så här kan det inte ske.
17. I en yttre transaktion tar `runLocked` en sparpunkt i det nästlade arbetet. Räcker inte låsen rullas enheten tillbaka dit, det nästlade arbetet lämnar ett värde, och `LockSetExceeded` kastas först efteråt. **Steg 7 får därför aldrig köra ett kommando i en yttre transaktion.** Det skrivs i `LAS-MIG.md`.
18. `behorig` är ett argument. Steget bygger ingen egen behörighet och läser inte `grund/konton`.

**Visningen**

19. Koordinatorn anropar aldrig `presentationEvents`. Den skriver utkorgsraden med vyn före och efter, och sätter `handNr`. Därför kan ett fel i visningen inte nå rundan.
20. `handNr` ges när handen skapas. Vid en delning behåller den första handen sitt nummer och den nya får boxens nästa lediga.

## 4. Proven

### Gamla prov

Antalen är räknade i filerna och stämda mot `nystart/facit/resultat.json`, där alla var gröna.

| Gammal provfil | Fall i dag | Tas in | Nu | Väntar | Ny plats | Resten |
|---|---:|---:|---:|---:|---|---|
| `T/blackjack/blackjack-table.mjs` | 43 | 42 | 42 | 0 | `bord` (38), `visning-stoppar-aldrig` (4) | Rad 153 och 220 blir ett fall: tiden beror bara på antalet kort och versionens två tal |
| `T/blackjack/shared-table-client-snapshot.mjs` | 24 | 22 | 13 | 9 | `lasning` | Rad 257, två fall, till steg 7 |
| `T/blackjack/shared-table-runtime.mjs` | 24 | 23 | 23 | 0 | `korning` | Rad 519 stryks |
| `T/blackjack/table-player-actions.mjs` | 19 | 19 | 19 | 0 | `spelarhandlingar` | – |
| `AT/rooms/shared-table-proof-readout.test.mjs` | 15 | 12 | 12 | 0 | `skobevis` | Rad 77, 85 och 91 till steg 7 |
| `T/blackjack/blackjack-presentation.mjs` | 14 | 10 | 10 | 0 | `handelser` (9), `visning-stoppar-aldrig` (1) | Fyra filmfall stryks |
| `T/blackjack/shared-postgres-transaction.mjs` | 14 | 14 | 14 | 0 | `grund/spelbord/prov/delad-transaktion` | – |
| `T/blackjack/shared-table-full.mjs` | 11 | 10 | 10 | 0 | `fullt-bord` | Rad 333 till etapp 5 |
| `T/blackjack/shared-table-settled.mjs` | 11 | 11 | 11 | 0 | `avgjort-bord` | – |
| `T/blackjack/shared-table-command-authority.mjs` | 8 | 8 | 7 | 1 | `behorighet` | Rad 164 väntar |
| `T/blackjack/table-limit-profiles.mjs` | 5 | 5 | 5 | 0 | `bordsgranser` | – |
| `T/blackjack/table-state-recovery.mjs` | 1 | 1 | 1 | 0 | `aterhamtning` | – |
| **Summa med `test()`** | **189** | **177** | **167** | **10** | | |
| `T/blackjack/postgres-shared-table.mjs` | 11 + 1 vakt | 11 + 1 | 0 | 12 | `bord-databas` | – |
| `T/presentation/runtime/postgres-presentation-flow.mjs` | 8 | 6 | 0 | 6 | `handelser-databas` | Rad 99 och 273 stryks |
| `T/presentation/runtime/postgres-presentation-receiver.mjs` | 5 + 1 vakt | 5 | 0 | 5 | `mottagare-databas` | Samma vakt som ovan |
| **Summa kontroller som får `test()`** | **26** | **23** | **0** | **23** | | |

- Där inget annat står är platsen `spel/blackjack/prov/<namn>.test.ts`. Personnamn i gamla rubriker följer inte med.
- `lasning` nu: rad 28, 38, 58, 70, 90, 191, 390 och 403, och minnesvarianten av 303, 337 (två), 354 och 369. Väntar: 134, 144, 158 och 177, och databasvarianten av de fem.
- **Åtta fall körs nu mot minneslagret och en gång till mot PostgreSQL i den andra körningen:** `avgjort-bord` rad 167, 240, 277 (två) och 293, och `fullt-bord` rad 245, 255 och 282. De använder `publish` och `mutateRoom` i stället för SQL.
- **De fyra som vänds:** rad 306, 321, 333 och 1037 kräver i den gamla koden att fel filmbudget, saknad film eller en avvikelse i visningen rullar tillbaka `ready`, `window.close` eller nästa fönster. Nytt krav: rundan går igenom, saldo, ledger, kedja, kvitto och utkorg finns, och tiden är `leadMs + kort * cardMs`. Varje fall ska ha setts falla när koordinatorn för en stund anropar händelseräkningen i transaktionen.
- **Två fall i `korning` skrivs om.** Fallet med en egen transaktion runt varje klockhändelse provar i stället ordningen commit, `vidCommit`, leverans, och att ett misslyckat commit inte ger någon signal. I det första fallet stryks raden om en yttre transaktion, för databasens dörr säger inte om en sådan pågår. Raderna om `walletMode` stryks.
- **Skrivs om i steg 8, inte nu:** `delad-transaktion` rad 73 och 151, och `bord` rad 371, 948, 761 och 789.

### Nya prov i den här körningen

**S** betyder att provet ska ses falla en gång när skyddet tas bort, och att det skrivs i kvittot. Antalen är skattningar.

| # | Prov | Fil | Del | S | Fall |
|---:|---|---|---|---|---:|
| N1 | Första versionen på ett spel ger bord 1. Version 2, upprepning och en avbruten transaktion ger inget nytt bord. Ren SQL som `webb` | `grund/spelbord/prov/bord` | `lagret` | S | 4 |
| N2 | Kedjans hash är den gamla kodens för sparade rader. Ändrad rad, hopp i numret och fel föregångare upptäcks | `grund/spelbord/prov/kedja` | `lagret` | S | 5 |
| N3 | **Samma kontraktsprov mot minneslagret och PostgreSQL-lagret:** återrullning, sparpunkt, kvitto, låsplan, stängd port, belopp, tomt bord, och att skons id hamnar på kedjans rad | `grund/spelbord/prov/lagerkontrakt` | `lagret` | | 13 × 2 |
| N4 | Lagret vägrar varje skrivning, `receipts.get` och `savepoint` innan behörigheten svarat `true`. Klockans enhet har inga kvitton, och en nyckel av slaget `command` nekas där | samma | `lagret` | S | 5 |
| N5 | `UPDATE` och `DELETE` på kvitto, klockhändelse och kedja nekas. `rounds` tar bara `settled_at`, en gång. `commitment` ändras aldrig | `grund/spelbord/prov/sparrar` | `lagret` | S | 7 |
| N6 | Spelversionen går inte att byta under en runda eller med en reservation kvar, inte ens med direkt SQL | samma | `lagret` | S | 3 |
| N7 | Två enheter utan kedjans lås kan inte få samma nummer | samma | `lagret` | S | 1 |
| N8 | `webb` läser bordets öppna kolumner men nekas `state`, skor, kedja och kvitton. `studio`, `dealerworker` och `lasning` nekas allt | `grund/spelbord/prov/roller` | `lagret` | | 6 |
| N32 | Det globala låset syns i databasen under kommando och klocka. Bordets, spelarens och kedjans lås provas med och utan det | `grund/spelbord/prov/lagerkontrakt` | `lagret` | S | 3 |
| N33 | **Samma runda mot båda lagren:** den riktiga koordinatorn spelar tre rundor med fast slump mot minneslagret och mot PostgreSQL som `spelserver`: en vanlig, en med delning och dubbling, en med försäkring. Läge, ledger, avräkning och kedja är lika, och `kontrolleraBocker` är tom | `prov/fixtur/bordslager.test.ts` | `lagret` | | 3 |
| N9 | Körningen med en påhittad koordinator: de fyra felklasserna, vila, väckning, stopp mitt i ett varv, ett spärrat bord nekar kommandon | `grund/spelbord/prov/korning` | `korningen` | | 6 |
| N34 | Mottagaren mot PostgreSQL med en påhittad översättare: högre version skrivs, samma version och innehåll är ofarlig, samma version med annat innehåll är ett fel, lägre är gammal, två samtidiga ger en | `grund/spelbord/prov/mottagare` | `korningen` | S | 5 |
| N10 | **Visningen stoppar aldrig ett utfall.** Översättaren, mottagaren och händelseräkningen kastar vid insats, beslut och avräkning. Kortlek, saldo, ledger, kedja, kvitto och avräkning är som utan fel | `visning-stoppar-aldrig` | `handelserna` | S | 9 |
| N11 | En runda där dealern får tolv kort ger en händelse per kort, ett `reveal`, och `settle` sist (händelsernas del av krav 12 i `KRAV.md`) | `handelser` | `handelserna` | | 1 |
| N12 | 300 slumpade rundor: dealerns dolda kort och skons kommande kort finns inte i någon utkorgsrad, något läge eller något svar före `reveal` | `handelser` | `handelserna` | S | 1 |
| N13 | Inget `settle`, ingen utbetalning och inget utfall i läget innan `round.settle` har sparats | `handelser` | `handelserna` | S | 2 |
| N26 | `handNr` är detsamma genom två delningar. `split`, `double`, `insurance` och `peek` kommer i rätt ordning, `peek` aldrig med ett kort | `handelser` | `handelserna` | S | 6 |
| N16 | En plats som delas till fyra händer genom koordinatorn: en debitering per delning och en avräkningsrad med rätt summa | `bord` | `koordinatorn` | | 2 |
| N19 | Läsfel efter commit: anropet faller, pengarna står kvar, samma `commandId` ger samma svar | `lasning` | `koordinatorn` | | 1 |
| N27 | `me.lastSettlement` stämmer med avräkningens rad, med sidoinsats och försäkring | `lasning` | `koordinatorn` | | 2 |
| N31 | Påfyllningen: beloppet är versionens, ett belopp i kommandot tas aldrig emot, spärrad och pausad spelare nekas, samma `commandId` ger en påfyllning | `spelarhandlingar` | `koordinatorn` | | 4 |
| N14 | Ett prov per felkod, 29 med `WRONG_CURRENCY`. Hela lagret jämförs före och efter | `nekat` | `bordsproven` | S för valutan | 29 |
| N15 | Plånbokens och kärnans fel på rätt väg, se regel 13 och 14. Ett `PlanbokFel` eller kärnfel i avräkningen, den automatiska handen och försäkringen kommer en gång, inget sparas, bordet syns i hälsan, och nästa försök betalar exakt en gång | `nekat` | `bordsproven` | S | 7 |
| N17 | En insats som inte är delbar med 100 nekas före kärnan. `provaRegler` ger exakt nivåns tal och de fasta tiderna, okänd nivå och okänt språk kastar, och det finns inget argument för ett eget belopp | `bordsgranser` | `bordsproven` | S | 6 |
| N18 | Ogiltig version vid bindning: rundan är avräknad, bordet syns i hälsan, andra bord fortsätter, en rättad version öppnar fönstret, och ingen hindras från att lämna. **Minnesvarianten** | `spelversion` | `bordsproven` | S | 3 |
| N30 | En version med andra tider och gränser än dagens förval spelas, avräknas och får sitt nästa fönster. `regler` nekar tal utanför intervallen. **Minnesvarianten** | `spelversion` | `bordsproven` | S | 4 |
| N35 | `avrakningsrader`: sidoinsats, försäkring, dubbling, delning, två boxar för samma spelare, och en spelare som förlorar allt | `avrakning` | `bordsproven` | | 6 |
| N29 | Stängt spel med öppet fönster och lagd insats: insatsen släpps, inget dras, ingen runda börjar, en rad i kedjan. `next` och `ready` startar inget. Öppnas spelet kommer nästa fönster. En dragen runda spelas klart. **Minnesvarianten** | `stangt-spel` | `bordsproven` | S | 5 |
| N25 | **Samma rundor som den gamla koden.** 200 inspelade rundor spelas om: samma kort, utfall, händelser och tider, och belopp gånger hundra. De fyra nya händelsetyperna, `handNr`, repliker, versionens namn och kedjans hash räknas inte med | `bordsfacit` | `bordsproven` | S | 1 |
| N36 | `lasSkounderlag` mot PostgreSQL: vald sko, okänd sko, högst 50 skor, fler kedjerader än taket, och ett annat bords rader följer aldrig med | `grund/spelbord/prov/skounderlag` | `skobeviset` | | 5 |

- Varje databasprov kör det som provas som rollen `spelserver`, aldrig som ägaren. Ägaren ordnar bara data.
- `kontrolleraBocker` körs efter varje databasprov som rör pengar. Slaget `insats_utan_avrakning` syns i bordets senaste runda först när någon annan i rundan är avräknad, när nästa runda drar sin första insats eller efter ett dygn. **Inget prov räknar med att det syns direkt.**
- Prov som tar bort ett skydd i databasen gör det i sin egen databas. Kodens skydd tas bort för hand en gång och redovisas i kvittot. Ligger skyddet i en annan dels fil görs det i hopsättningen.
- Ett prov med databas faller om databasen saknas. Ett prov som bara faller under last körs om en gång, och det skrivs i kvittot.

### Skyddsnätets nummer

| Nr | Prov nu | Väntar på den andra körningen |
|---|---|---|
| R7, P4 | `bordsgranser` | – |
| S3 | – | `slump-databas` |
| S4 | `skobevis`, `skounderlag` | `skobevis-databas` |
| S5 | `kedja`, `sparrar` | – |
| S6 | `handelser` (N12) | – |
| P1 | `lagerkontrakt`, N33 | `bord-databas` |
| P5 | `nekat` (N15), `stangt-spel`, `avgjort-bord` | `bord-databas` (N24), `stangt-spel-databas` |
| P6 | `visning-stoppar-aldrig` | – |
| D1 | `delad-transaktion`, `lagerkontrakt` (N32) | – |
| D2 | `bord`: samma kommando mot minneslagret | `bord-databas`: omstart och två processer |
| D3 | `behorighet`, `lagerkontrakt` (N4) | `behorighet` rad 164 |
| D5 | `mottagare` (N34) | `mottagare-databas` |
| D6 | `avgjort-bord`, `spelversion` | `spelversion-databas` (N20, N30) |
| D7, D8 | `spelarhandlingar`, `fullt-bord` | – |
| P3, O2, U7 | – | N23, N22 och N29 mot PostgreSQL |

## 5. Beroenden

Inga nya beroenden utifrån, så det finns ingen version att slå upp. Bara paket i repot:

| Paket | Beroenden | Utvecklingsberoenden |
|---|---|---|
| `@scout/grund-spelbord` | `@scout/grund-databas`, `@scout/grund-planbok`, `@scout/grund-slump`, alla `0.0.0` | `@scout/prov-databas`, `@scout/prov-fixtur`, båda `0.0.0` |
| `@scout/spel-blackjack` | Läggs till: `@scout/grund-planbok`, `@scout/grund-spelbord`, båda `*` som paketets andra rader | Oförändrat. **Inte `@scout/prov-databas` i den här körningen** |
| `@scout/prov-fixtur` | Läggs till: `@scout/grund-planbok`, `@scout/grund-spelbord`, båda `0.0.0` | Läggs till: `@scout/spel-blackjack` `0.0.0`, för N33 |

- `pg` behövs inte: lagret tar emot en `Databaspool` ur `grund/databas`.
- Ett paket med `@scout/prov-databas` får alla sina prov körda av `prov/databas/kor.ts`, som i CI har 9 minuter på sig. Läggs det in i `spel/blackjack` flyttar kärnans tunga facitprov dit. Den andra körningen måste därför mäta tiden, se avsnitt 9.

## 6. Ändringar i `granser.json`

Bara förberedelsen ändrar filen. Två rader:

```json
"rena": ["spel/*/karna", "spel/*/kontrakt", "spel/*/spelbord", "grund/spelbord/portar.ts", "grund/planbok/regler.ts", "grund/filer/format.ts", "grund/konton/regler.ts", "grund/bolag/slug.ts", "grund/bolag/behorighet.ts"]
```

- I `vantar` stryks `"spel/blackjack/spelbord"`, som är sist i listan. `"spel/blackjack/klient"` står kvar.
- Tabellernas ägare, raderna i `mappar`, `dorrar`, `utan_egen_slump` och `aldrig_i_webblasaren` finns redan. `grund/spelbord` äger de tolv tabellerna under `play` som inte är plånbokens.
- `grund/planbok/index.ts` får läsas av `grund/spelbord`, men inte av speltypen. Speltypen läser bara `@scout/grund-planbok/regler`, `@scout/grund-spelbord/portar` och `@scout/grund-slump/kvitto`.
- `grund/spelbord/prov` får aldrig läsa `spel`. Prov som behöver den riktiga koordinatorn ligger i `spel/blackjack/prov` eller `prov/fixtur`.
- Raden `"grund/spelbord": { "laser": [ … "grund/publicering" … ] }` rörs inte.

## 7. Förberedelsen

En person gör den färdig innan delarna börjar. Den slutar med gröna `npm run typer`, `npm run lint`, `npm run granser` och `npm run form`, och med proven i `prov/dorr.test.ts`.

1. **Paketen:** `grund/spelbord/package.json` och `LAS-MIG.md`, ändringarna i `spel/blackjack/package.json` och `prov/fixtur/package.json`, `granser.json`, och `npm install` för `package-lock.json`.
2. **Kontraktet:** typerna i `lage`, `kommandon`, `handelser` och `skoredovisning`, `ateranslutning.ts` färdig, och `dorr.test.ts` med åtta kontraktsfiler och `./spelbord`. Kärnan får aldrig en rad.
3. **`grund/spelbord`:** `publicering.ts`, `typer.ts`, `fel.ts`, `nycklar.ts`, `kedja.ts`, `portar.ts`, `index.ts` och `uppslag.ts`, färdiga.
4. **`spelbord/typer.ts`:** bordets tillstånd och utkorgsraden, så att `handelserna` och `koordinatorn` möts i en typ:

```ts
/** Det som sparas i play.tables.state. version, presentationVer och spelversionen står bara i kolumnerna. */
export type Bordstillstand = { contract: 'blackjack-table/1'; roomId: string; windowId: string; windowAt: { windowId: string; at: number } | null;
  phase: 'bets' | 'round' | 'settled'; roundPhase: Fas | 'collected' | null; roundId: string | null;
  owners: (string | null)[]; seatGen: number[]; bets: Insats[]; ready: string[]; history: Record<string, Insats[][]>;
  deadline: number | null; actionDeadline: number | null; settledAt: number | null;
  plan: { id: string; startAt: number; endAt: number; turnAt: number } | null;
  insurance: Record<string, boolean>; leaving: string[]; boxesAfterRound: Record<string, number[]>; unplayed: Record<string, number[]>;
  lastBets: Record<string, Record<string, Insats>>; waiting: Record<string, number>;
  lastAct: Record<string, { windowId: string; at: number }>;
  lastSettlement: Record<string, { roundId: string; insats: number; ater: number; hander: readonly Bordshand[] }>;
  handNr: HandNr[];                      // samma ordning som kärnans hands
  game: Karnlage };
/** Det koordinatorn arbetar med inne i en enhet. */
export type Bord = Bordstillstand & { version: number; configVersion: number; presentationVer: number };
/** payload i play.presentation_outbox. */
export type Utkorgsinnehall = { roundId: string | null; planId: string | null; language: Sprak; startAt: number; endAt: number;
  events: readonly OppenHandelse[];
  presentation: { contract: 'blackjack-presentation/1'; kind: 'plan' | 'collect' | 'window'; op: string | null; action: Atgard | null;
    windowId: string; configVersion: number; before: Bordsvy | null; after: Bordsvy | null } };
```

5. **Minneslagret**, `prov/fixtur/bordslager.ts`, färdigt, eftersom fyra delar kör mot det.
6. **`spel/blackjack/prov/bordshjalp.ts`:** ett bord med klocka och fast slump, och `skicka`, `anslut`, `satsa`, `klar`, `gor`, `forsakra`, `tomKlockan`, `spelaKlart`, `laggSko`, `kedjetyper` och `helaLagret`. **`grund/spelbord/prov/hjalp.ts`:** fixturen i PGlite och i riktig PostgreSQL, `som('spelserver')`, en versionsläsning med SQL mot fixturens rader i `publish`, och `kontrolleraBocker` efteråt. Efter förberedelsen ändrar bara `lagret` filerna `bordslager.ts` och `hjalp.ts`, och bara `koordinatorn` filen `bordshjalp.ts`.
7. **Skal för resten.** Varje funktion i avsnitt 3 finns med rätt signatur och en kropp som kastar: `throw new Error('Inte byggt: namn')`. Hopsättningen letar efter den texten.

**Hopsättningen**, en person efter delarna:

- Kör varje dels prov, sedan `npm run bygg` och hela `npm run kontroll`. Inget `Inte byggt` får finnas kvar.
- Kör `node prov/databas/kor.ts grund/databas grund/planbok grund/konton grund/spelbord prov/fixtur`, eftersom `040` ligger under alla.
- Kör N33. Där möts koordinatorn och PostgreSQL-lagret för första gången. Ett fel går till den del som äger filen.
- Jämför `kontrakt/` mot avsnitt 3.4 och kontrollera att ingen fil där läser `spelbord/`.
- Skriv i kvittot det som väntar och raderna till ledaren, ordagrant ur avsnitt 9.

## 8. Delarna

Sex delar. Ingen fil har två ägare. Produktkod som en annan del äger ändras aldrig: felet skrivs i kvittot och delen som äger filen rättar det.

| Del | Äger | Beror på | Storlek (skattning) |
|---|---|---|---:|
| `lagret` | `grund/spelbord/{enhet,skriv,rundor,las,bord,kedja}.ts`, `grund/spelbord/prov/{hjalp,lagerkontrakt.test,bord.test,kedja.test,sparrar.test,roller.test,delad-transaktion.test}.ts`, `prov/fixtur/bordslager.ts`, `prov/fixtur/bordslager.test.ts`, `grund/databas/schema/040-bordets-rad.sql`, en rad i `grund/databas/schemakrav.ts`, två rader i `grund/databas/roller/matris.ts` | förberedelsen. N33 väntar på `koordinatorn` | 26 % |
| `korningen` | `grund/spelbord/{korning,felklass,mottagare}.ts`, `grund/spelbord/prov/{korning,mottagare}.test.ts`, `spel/blackjack/prov/korning.test.ts` | förberedelsen. Två fall väntar på `koordinatorn` | 12 % |
| `handelserna` | `spel/blackjack/kontrakt/handelser.ts`, `spel/blackjack/spelbord/oversattare.ts`, `spel/blackjack/prov/{handelser,visning-stoppar-aldrig}.test.ts`, `spel/blackjack/prov/visningsgrind.ts` | förberedelsen. Proven genom koordinatorn väntar på den | 11 % |
| `koordinatorn` | `spel/blackjack/spelbord/{spelversion,avrakning,koordinator}.ts`, `spel/blackjack/prov/bordshjalp.ts`, `spel/blackjack/prov/{bord,lasning,spelarhandlingar,fullt-bord,avgjort-bord,aterhamtning,behorighet}.test.ts` | förberedelsen, och `skoavslut.ts` för skobytet | 28 % |
| `bordsproven` | `spel/blackjack/prov/{nekat,bordsgranser,spelversion,avrakning,stangt-spel,bordsfacit}.test.ts`, `spel/blackjack/prov/bordsfacit.json` | förberedelsen. Alla prov väntar på `koordinatorn` | 13 % |
| `skobeviset` | `spel/blackjack/spelbord/{skoavslut,skobevis}.ts`, `grund/spelbord/skounderlag.ts`, `spel/blackjack/prov/skobevis.test.ts`, `grund/spelbord/prov/skounderlag.test.ts` | förberedelsen | 10 % |

- **`koordinatorn` lämnar `spelversion.ts` och `avrakning.ts` först**, och `skobeviset` lämnar `skoavslut.ts` först. Andra väntar på dem.
- **`bordsproven` är skild från koden med flit.** Den som skriver pengakoden skriver inte provet som jämför den med den gamla. Delen börjar med inspelningen, som inte väntar på någon.
- `lagret`, `koordinatorn` och `bordsproven` rör pengar. `lagret` och `koordinatorn` granskas av någon annan än den som skrev dem.
- Under bygget körs bara den egna mappens prov. Hela kontrollen körs i hopsättningen och slutkontrollen.

**Inspelningen av `bordsfacit.json`:** ett skript i en tillfällig mapp utanför repot importerar den gamla koordinatorn, det gamla minneslagret och den gamla fasta slumpen ur facit-kopian. Det spelar 200 rundor med `deterministicRandom` och en stegad klocka: en till sju boxar, en till tre spelare, sidoinsatser, delning, dubbling, försäkring, skobyte, paus och frånvaro. Filen bär frö, kommandon och det som jämförs, och ska vara under 400 kB. Skriptet skickas inte in. Kvittot säger hur det gjordes, utan lokala sökvägar.

## 9. Risker, och det som lämnas

Sannolikhet och påverkan är skattningar, 1–5.

| # | Risk | Sannolikhet | Påverkan | Motmedel |
|---:|---|---:|---:|---|
| 1 | **Pengakoden byter allt på en gång:** ören, uuid, tabeller, `avrakna` och portar | 3 | 5 | N25 mot den gamla kodens rundor, N3 mot båda lagren, N33, och `bordsproven` skriven av någon annan |
| 2 | Koordinatorn och PostgreSQL-lagret möts på riktigt först i den andra körningen | 3 | 4 | N33 nu. Resten i del E |
| 3 | Minneslagret är snällare än databasen, så att prov är gröna utan att pröva något | 3 | 4 | Listan över stränghet i 3.5, och N3 |
| 4 | `koordinatorn` blir flaskhalsen: tre delar väntar på den | 4 | 2 | `spelversion.ts` och `avrakning.ts` först. De andra skriver sina prov under tiden |
| 5 | Ett nekat köp känns inte igen och försöks om och om igen | 3 | 4 | En enda klass ur `grund/planbok/regler`. N15 har ett fall per väg |
| 6 | `040` fäller en publicering, eller ett prov i ett tidigare steg | 2 | 4 | N1, och alla databasprov i hopsättningen |
| 7 | De lokala typerna glider isär från dem som steg 5 bygger | 2 | 3 | De ligger i en enda fil, ordagrant ur `dorrar.md`. `Spelversion` får två fält till av databasfil `032`, som bordet inte läser |
| 8 | Lås och trängsel: kedjans globala lås gör att alla bord väntar på varandra | 3 | 3 | Tidsgränser som i dag, trängsel räknas per bord. Ordningen byts i steg 8 |
| 9 | Något ur filmdelen blir kvar, eller för mycket klipps | 2 | 3 | De vända proven, tidsfallet i `bord` och tiderna i N25 |

### Den andra körningen börjar här

**Prov som väntar:**

| Fil i `spel/blackjack/prov` | Innehåll |
|---|---|
| `bord-databas.test.ts`, `bordsprocess.ts` | 11 kontroller och en vakt ur `postgres-shared-table.mjs`, databasvarianten av `fullt-bord` rad 245, 255 och 282, `behorighet` rad 164, N23 och N24 |
| `lasning-databas.test.ts` | `lasning` rad 134, 144, 158 och 177, och databasvarianten av 303, 337 (två), 354 och 369 |
| `spelversion-databas.test.ts` | N18, N20, N30, databasvarianten av `avgjort-bord` rad 167, 240, 277 (två) och 293, och `room-game-config-sql-checks.mjs` rad 142-165 och 177 |
| `stangt-spel-databas.test.ts` | N29: paus, borttagning, avstängt bolag och borttaget bolag |
| `slump-databas.test.ts` | N28 |
| `bocker-databas.test.ts` | N21, N22 (Scouts spelare i spelets valuta), `player-results.mjs:69` och `postgres-native-table.mjs:147` |
| `roller-databas.test.ts` | `database-roles.mjs:445` |
| `handelser-databas.test.ts`, `mottagare-databas.test.ts` | 6 och 5 kontroller |
| `skobevis-databas.test.ts` | `room-game-config-sql-checks.mjs` rad 251-272 |

**Rader som ledaren lägger till och stryker när publiceringen är inne:**

| Fil | Rad |
|---|---|
| `grund/spelbord/package.json`, `dependencies` | Läggs till: `"@scout/grund-publicering": "0.0.0"`. Grinden kräver den samma dag paketet finns och säger då: `granser.json säger att grund/spelbord läser grund/publicering, men beroendet @scout/grund-publicering saknas` |
| `grund/spelbord/portar.ts` | `from './publicering.ts'` blir `from '@scout/grund-publicering'`, och `LasSpelversion`, `LasAktuellVersion` och `Versionslasning` stryks ur listan |
| `grund/spelbord/publicering.ts` | Filen stryks |
| `grund/spelbord/{enhet,las,index,korning}.ts` | Argumentet `versioner` stryks, och `lasSpelversion` och `lasAktuellVersion` importeras ur `@scout/grund-publicering` |
| `grund/spelbord/prov/hjalp.ts` | Den egna versionsläsningen stryks |
| `spel/blackjack/package.json`, `devDependencies` | Läggs till: `"@scout/prov-databas": "*"` |
| `package-lock.json` | `npm install`, aldrig för hand |
| `granser.json` | Ingen rad |

- **Tiden i CI:** med `@scout/prov-databas` i `spel/blackjack` körs alla paketets prov av `prov/databas/kor.ts`, med 9 minuters tak för allt. Räcker den inte är förslaget att databasproven får ett eget paket under `prov/`, som får läsa allt. Det avgörs när tiden är mätt.

### Det andra steg måste veta

| Steg | Vad |
|---|---|
| 5 | `publiceraVersion` lägger in raden i `game_versions` före ändringen av `games.current_version`, annars faller `040`. |
| 7 | `WRONG_CURRENCY` in i `FELKODER`. Inget kommando i en yttre transaktion. `BordskorningsFel` blir 503. `vidCommit` gäller klockan. `behorig` körs efter låsen och får inte ta bordslås. `readSnapshot` finns inte. |
| Etapp 5 | Ytan anropar `provaRegler` före publiceringen. Läget bär `me.lastSettlement`, så att en nettoförlust aldrig firas som vinst. |

**Kontraktet i en egen commit:** filerna är `kontrakt/{lage,kommandon,handelser,skoredovisning,ateranslutning}.ts`, de fyra kontraktsraderna i `spel/blackjack/package.json` och `prov/dorr.test.ts`. Går de in ensamma först väntar raden `./spelbord` i `exports` och i provet till nästa commit, för filen den pekar på finns inte än.

### Lämnas till senare steg

| Vad | Vart |
|---|---|
| Utkorgen, mottagaren, översättaren och visningsgrinden bort. En kedja per bord. Ny låsordning och de globala låsen bort | Steg 8, tre PR:er |
| Rutten för skobeviset, urvalet av läget, kanalen, tillträdet och prövningen att spelet är öppet vid `join` och `bet` | Steg 7 |
| `due_at`, så att schemaläggaren bara frågar efter bord som har något att göra | Steg 8 eller senare |
| Uppmätta tider för `ledMs` och `kortMs`, `handlingar.ts`, och fallet genom kanal och klient (`shared-table-full.mjs:333`) | Etapp 5 |
| Ett tak för hur ofta låtsaspengar fylls på | Ledaren. Nu är antalet fritt, som i den gamla koden |
| Fler bord per spel än ett | Senare. `table_no` finns redan |
