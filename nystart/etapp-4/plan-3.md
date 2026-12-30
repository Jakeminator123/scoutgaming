# Förplan för steg 3: plånboken

> **[dorrar.md](dorrar.md) gäller före den här planen.** Texten är rättad mot den: databasens namn och felkoder, den femte dörren `./regler`, `SpelarkontoFel`, chefens rapport och `reserverat`.
>
> **Rättad efter kritiken:** läsningarna kräver ett bevis, ett fel i en dragen runda är ett driftfel, kontona låses i en fast ordning, och ledaren gör ändringarna i rollfilen. Skyddsnätets nummer här är P2, P3, P4, P7, B6, I8 och O6; hela listan står i `dorrar.md`, avsnitt 7.

**Slutsats.** Steget blir ett paket, `grund/planbok`, med fem dörrar och två databasfunktioner. Reglerna i dagens plånbok flyttas i sak, men beloppen är hela ören från början och varje utbetalning går genom en enda metod som också skriver avräkningen. Allt som inte rör databasen kan byggas nu; alla prov mot databasen väntar på steg 1.

- Skriven mot facit på commit `09a3002b`, `MALBILD.md`, `malbild/datamodell.md`, `malbild/skyddsnat.md` och `flyttlista/LISTA.md`.
- Koden är läst. Inget prov var kört när planen skrevs. Steget byggs sedan 30 december, mot steg 1:s arbetskopia.
- Dörrarna i steg 1 och 2 är avstämda i `dorrar.md`. Grundschemat är läst.
- Databastyperna är steg 1:s: `Tx`, `Las`, `transaktion`, `saktDatabasfel`.
- `bord/` är kort för `services/game/games/blackjack/table/`.

## Beslut som styr planen

| # | Beslut | Skäl |
|---|---|---|
| 1 | Belopp är `number` i hela ören, prövade med `Number.isSafeInteger`. Avrundningen i `cents()` och decimaltexten försvinner. | Bordets tillstånd är JSON som hashas, och kärnan räknar med `number`. `bigint` går inte att skriva i JSON. |
| 2 | `WalletDenied`, `ledgerKey` och plånbokens metodnamn (`reserve`, `consume`, `debit` …) behålls, också argumentet `roomId`. Nya funktioner får svenska namn. | Koordinatorn anropar dem på ett tjugotal ställen. Den ska ändras så lite som möjligt i steg 6. |
| 3 | `PlanbokFel` ersätter `TableError` i plånboken. | `TableError` hör till spelbordet, som plånboken inte får läsa. Följden för steg 6 står i avsnitt 9, risk 1. |
| 4 | Utbetalning går bara genom `avrakna`. `credit` tar bara `refill`. | I dag krediterar koordinatorn och skriver avräkningen som journaltext i två steg (`bord/coordinator.mjs:365-391`). En metod gör att det ena aldrig finns utan det andra. |
| 5 | Radlåset på spelaren tas av plånboken, inte av bordets lagring. | `play.players` ägs av plånboken. I dag ligger låset i `bord/postgres-store.mjs:162-165`. |
| 6 | Skapa och spärra spelare är databasfunktioner, och bara `webb` får köra dem. | Webben har ingen skrivrätt i `play`. De ersätter signerade kommandon till motorn. |
| 7 | Historik och rapport räknas ur `settlements`, utan cache, golv eller avkortning. | Golvet på 100 000 rader fanns för att underlaget var JSON-text utan användbart index. |
| 8 | Spelarlistan och pengajournalen byggs här, inte i steg 4. | Listan har dem på steg 4 (`studio-admin-data.mjs`), men de läser bara plånbokens tabeller. Då slipper steg 4 skriva i det här paketet. |

## 1. Vad steget levererar

### Paketet `grund/planbok` (`@scout/grund-planbok`)

| Fil | Innehåll | Del |
|---|---|---|
| `package.json` | Namn, fem dörrar i `exports`, beroende på `@scout/grund-databas` | A |
| `LAS-MIG.md` | Vad paketet gör, dörrarna, tabellerna, de regler som inte får brytas | A |
| `index.ts` | Dörren för spelbordet | A |
| `regler.ts` | Dörren `./regler`. Ren kod för speltypen: `WalletDenied`, `PlanbokFel`, `ledgerKey` och typerna. Drar aldrig in `grund/databas` | A |
| `typer.ts` | Dörrarnas gemensamma typer | A |
| `fel.ts` | `WalletDenied` och `PlanbokFel` | A |
| `belopp.ts` | Prövar hela ören, säker summa | A |
| `nyckel.ts` | `ledgerKey` och tolkningen av en nyckel | A |
| `planbok.ts` | Saldo, reservation, debitering, påfyllning, öppna händer | A |
| `avrakning.ts` | Utbetalning och avräkningsrad i ett steg | A |
| `spelare.ts` | Låsa och hämta spelare | A |
| `konto.ts` | Dörren för webben: skapa och spärra spelare genom databasfunktionerna | B |
| `rapport.ts` | Dörren för läsning. Släpper ut det som ligger i de tre filerna under. | C |
| `historik.ts` | Spelarens egna resultat | C |
| `ekonomi.ts` | Bolagets och chefens rapport | C |
| `listor.ts` | Spelarlista och pengajournal | C |
| `bocker.ts` | Dörren för kontroll: stämmer saldo, ledger och avräkning? | D |
| `prov/hjalp.ts` och `prov/*.test.ts` | Se avsnitt 4 | A–D |

### I `grund/databas`

| Fil | Innehåll | Del |
|---|---|---|
| `schema/010-skapa-spelare.sql` | Funktionen `play.create_player` | B |
| `schema/011-spelarens-status.sql` | Funktionen `play.set_player_status` | B |
| `roller/…` | Rätten att köra de två funktionerna, och raderna i rollmatrisen | B |

## 2. Rad för rad ur flyttlistan

### Stegets tolv rader

| Gammal fil | Ny fil | Sätt | Del | Vad som följer med och vad som stryks |
|---|---|---|---|---|
| `bord/postgres-wallet.mjs` | `planbok.ts`, `avrakning.ts`, `belopp.ts`, `spelare.ts` | bind om | A | Alla regler följer med. Nytt: hela ören, `table_id`, `round_id` och saldot efter i varje ledgerrad. |
| `services/game/storage/async-player-results.mjs` | `historik.ts`, `avrakning.ts` | skriv om | A, C | Läser `settlements` i stället för journalens JSON. Läsningen av solobordet stryks. |
| `services/game/player/player-history.mjs` | `historik.ts` | bind om | C | Svarets form. `currentRound` stryks här: ytan läser den ur bordet. Interna id:n lämnas aldrig ut. |
| `apps/admin/lib/partner-game-readout.mjs` | `ekonomi.ts` | bind om | C | Per spel, UTC-dag och valuta. Cachen, golvet och `readPublishedRoomSettings` (rad 142-158) stryks. |
| `packages/storage/server/player-administration.mjs` | `010-…sql`, `011-…sql`, `konto.ts` | skriv om | B | Skapa och byta läge. Stängt öppnas aldrig (rad 26). Lösenordsbytet (rad 41-57) går till `grund/konton` i steg 4. |
| `packages/storage/server/player-operator.mjs` | `010-…sql` och baslinjens främmande nyckel | skriv om | B | Funktionen utgår. Exakt ett bolag blir en obligatorisk kolumn. |
| `services/game/studio/studio-game-commands.mjs` | `011-…sql`, `konto.ts` | skriv om | B | Signatur, tidsfönster och engångsnyckel stryks. Kvar: rollen prövas i transaktionen, omförsök krediterar inte igen, avbrott rullas tillbaka helt. |
| `test/fixtures/shared-wallet-sql-checks.mjs` | `prov/planbok.test.ts`, `prov/samtidigt.test.ts` | bind om | A, D | Se avsnitt 4. |
| `test/access/player-results.mjs` | `prov/historik.test.ts` | bind om | C | Se avsnitt 4. |
| `test/access/player-history.mjs` | `prov/historik.test.ts` | bind om | C | Se avsnitt 4. |
| `apps/admin/test/operators/partner-game-readout.test.mjs` | `prov/ekonomi.test.ts` | bind om | C | Se avsnitt 4. |
| `test/rooms/studio-game-commands.mjs` | `prov/konto.test.ts` | bind om | B | Se avsnitt 4. |

### Delar av andra stegs rader som tas här

| Gammal fil | Står på | Det steg 3 tar | Del |
|---|---|---|---|
| `bord/ports.mjs` | steg 6 | `WalletDenied` (rad 62-67) och `ledgerKey` (rad 76-77) | A |
| `bord/postgres-store.mjs` | steg 6 | Radlåset på spelarna (rad 162-165) | A |
| `test/storage/postgres-persistence.mjs` | steg 1 | Hela ören (rad 171) och stängd spelare (rad 318) | A, B |
| `test/storage/database-roles.mjs` | steg 1 | Rad 370, plånbokens del: skapa spelare som `webb`, insats och rörelse som `spelserver` | B |
| `apps/admin/lib/studio-admin-data.mjs` med typfil | steg 4 | Spelarlistan och pengajournalen (beslut 8) | C |
| `apps/admin/test/admin/studio-admin-data.test.mjs` | steg 4 | Fallen på rad 146 och 220 | C |

`apps/admin/components/admin/lib/economy-journal.mjs` pekar också på plånboken men hör till etapp 5. Dörren `pengajournal` räcker för den.

## 3. Dörrarna

### `@scout/grund-planbok/regler` – ren kod, för speltypen

```ts
export { WalletDenied, PlanbokFel, ledgerKey };
export type { Oren, Valuta, Spelarstatus, Reservationsslag, Reservation, Rorelse, Avrakning, Planbokslasning, Planbok,
  Nekandeskal, Planbokskod };
```

`spel/*/spelbord` läser bara den här dörren. Samma klasser kommer också ut ur `.`, så `instanceof` stämmer åt båda håll.

### `@scout/grund-planbok` – för spelbordet

```ts
export type Oren = number;                     // helt, säkert heltal
export type Valuta = string;                   // tre versaler, prövad av databasen
export type Spelarstatus = "active" | "blocked" | "closed";
export type Reservationsslag = "stake" | "insurance";

export type Spelare = { id: string; bolagId: string; valuta: Valuta; saldo: Oren; status: Spelarstatus; gen: string };
export type Reservation = { playerId: string; roomId: string; kind: Reservationsslag; amount: Oren; gen: string };
export type Rorelse = { ledgerId: string };

export type Avrakning = {
  rundaId: string; bordId: string; spelId: string; spelbolagId: string;
  insats: Oren;      // allt som dragits i rundan: insats, dubbling, delning, försäkring
  ater: Oren;        // 0 när spelaren förlorade allt
  vid: Date;         // samma tid för alla spelare i rundan
  key: string;       // ledgerKey med effekten payout
};

export function taSpelarlas(tx: Tx, spelarIds: readonly string[]): Promise<Spelare[]>;   // sorterat, FOR NO KEY UPDATE
export function hamtaSpelare(las: Las, spelarId: string): Promise<Spelare | null>;

export interface Planbokslasning {
  funds(p: string): Promise<{ available: Oren; currency: Valuta }>;
  available(p: string): Promise<Oren>;
  currency(p: string): Promise<Valuta>;
  gen(p: string): Promise<string>;
  reservation(id: string): Promise<Reservation | null>;
}
export interface Planbok extends Planbokslasning {
  reserve(p: string, i: { reservationId: string; roomId: string; kind: Reservationsslag; amount: Oren }): Promise<void>;
  release(p: string, i: { reservationId: string }): Promise<void>;
  consume(p: string, i: { reservationId: string; key: string; rundaId: string }): Promise<Rorelse & { amount: Oren }>;
  debit(p: string, i: { amount: Oren; kind: "double" | "split"; key: string; rundaId: string }): Promise<Rorelse>;
  credit(p: string, i: { amount: Oren; kind: "refill"; key: string }): Promise<Rorelse>;
  avrakna(p: string, i: Avrakning): Promise<{ ledgerId: string | null; valuta: Valuta }>;
  syncHands(roomId: string, playerIds: readonly string[]): Promise<void>;
}
export function lasPlanbok(las: Las): Planbokslasning;
export function oppnaPlanbok(tx: Tx, krav: {
  assertPlayer: (p: string) => void;           // kastar om spelaren inte är låst
  assertRoom: (bordId: string) => void;        // kastar om bordet inte är låst
  namnrymd: "command" | "tick";                // en nyckel av det andra slaget nekas
}): Planbok;

export function ledgerKey(d: { namespace: "command" | "tick"; roomId: string; actorId: string;
  identity: string; playerId: string; effect: string }): string;
```

Regler som följer med oförändrade:

- Anroparen äger transaktionen, låsen och sparpunkterna. Plånboken öppnar aldrig en egen anslutning.
- Tillgängligt är saldo minus reservationer. `reserve` anger det nya hela beloppet, 0 släpper, och samma belopp skriver inget.
- `consume` tar bort reservationen före debiteringen.
- Samma nyckel med samma innehåll ger samma ledgerrad. Samma nyckel med annat innehåll nekas.
- En blockerad spelare får slutföra det som redan är lovat: `consume` och `avrakna`. En stängd får ingenting.
- `syncHands` prövar hela ändringen före första skrivningen.
- `namnrymd` är låst för hela enheten. Ett kommando kan inte skriva med en nyckel av slaget `tick`, och klockan inte med `command`: `TypeError`.
- `credit` prövar inte hur ofta någon fyller på. Beloppet hör till spelversionen och skickas in av koordinatorn. Antalet är fritt, som i dag; det är ett beslut och provas i steg 6 (N31).

**`avrakna`.** Den gör allt i anroparens transaktion: krediterar `payout` när `ater` är över 0 och skriver raden i `settlements`. Spelarens bolag och valuta läses ur `players`, aldrig från anroparen. En upprepning med samma tal är ofarlig; andra tal ger `AVRAKNING_KROCKAR`. Att insatsen stämmer med ledgern prövas i prov och i `bocker`, inte vid körning. Kastar `avrakna` ändå rullas hela avräkningen tillbaka och försöks igen, se tabellen över fel.

### Feltyper

```ts
export type Nekandeskal = "player account is inactive" | "insufficient available" | "insufficient balance"
  | "no reservation" | "reservation does not cover the stake" | "reservation does not cover the insurance";
export class WalletDenied extends Error { playerId: string; reservationId: string | null; walletGen: string; reason: Nekandeskal }

export type Planbokskod = "PLAYER_UNAVAILABLE" | "RESERVATION_OWNER" | "RESERVATION_ROOM"
  | "LEDGER_KEY_REUSED" | "AVRAKNING_KROCKAR";
export class PlanbokFel extends Error { code: Planbokskod }
```

| Fel | Betyder | Vad spelbordet gör |
|---|---|---|
| `WalletDenied` | Plånboken säger nej till spelaren | Nekat kommando, eller en klockhändelse som väntar tills plånboken ändrats |
| `PlanbokFel` | Motsägelse i anropet | Kommando: nekas. `window.close` och platsernas händelser: avvisas. `round.settle`, `turn.autostand` och `insurance.timeout`: driftfel. Allt rullas tillbaka, bordet syns i bordshälsan och händelsen försöks igen. |
| `TypeError`, `RangeError` | Programfel: ogiltigt belopp, nyckel eller slag | Allt rullas tillbaka |
| Databasfel | Drift | Allt rullas tillbaka. Översätts aldrig till ett nekande. |

De två skälen "does not cover" kastas av koordinatorn själv (`bord/coordinator.mjs:109`) och hör därför till typen.

### `@scout/grund-planbok/konto` – för webben

```ts
export type NySpelare = {
  spelarId: string;                            // uuid som anroparen väljer; gör omförsök ofarligt
  bolagId: string; namnnyckel: string; epost: string | null; visningsnamn: string; sprak: string;
  losenord: { salt: string; hash: string }; aktorId: string | null;   // null: spelaren registrerar sig själv
};
export function skapaSpelare(tx: Tx, ny: NySpelare): Promise<{ spelarId: string; valuta: Valuta; skapad: boolean }>;
export function sattSpelarstatus(tx: Tx, i: { spelarId: string; status: Spelarstatus; aktorId: string; skal: string | null }):
  Promise<{ status: Spelarstatus; andrad: boolean }>;

export type SpelarkontoKod =
  | "upptaget"        // 409, namnet eller e-posten finns
  | "finns"           // 409, id:t finns med annat innehåll
  | "saknas"          // 404, skapa: bolaget är okänt eller stängt; status: spelaren finns inte
  | "stangt"          // 409, stängt konto öppnas aldrig
  | "pagaende_spel"   // 409
  | "nekad";          // 403, aktören är inte ett aktivt Scout-konto med rätt roll
export class SpelarkontoFel extends SakertFel { declare readonly kod: SpelarkontoKod }   // basklassen ur grund/databas
```

- Databasfunktionerna kastar `23505` eller `23514` med ett namn i `CONSTRAINT`. `konto.ts` läser namnet i `saktDatabasfel(fel).regel`. Ett `RAISE` utan felkod blir P0001 och därmed 503.
- `sattSpelarstatus` läser inte om aktören. Ytan anropar `lasOmAktor(tx, aktor)` före den, annars rullar `skyddad()` tillbaka allt. Före, inte efter: kontots lås ska tas före kontots rad (ändrat i steg 4, bolag).

- Det finns inget argument för startkredit eller valuta. Krediten är alltid 100 000 ören, och valutan är bolagets.
- `skapad: false` betyder att samma spelare redan fanns. Ytan får **inte** logga in någon på det svaret; då krävs lösenordet.
- Dörren prövar inte namnets form eller lösenordets längd. Det gör `grund/konton` i steg 4, som också räknar fram salt och hash.

### `@scout/grund-planbok/rapport` – för webben, bara läsning

```ts
export type Period = { fran: Date; till: Date };          // från och med, till men inte med; högst 366 dygn

/** Varje läsning tar ett bevis och hämtar bolaget eller spelaren ur det, aldrig ur ett eget argument. */
export function spelarhistorik(tx: Tx, bevis: Lasbevis): Promise<{             // spelarens eget bevis
  valuta: Valuta; rundor: number; vunna: number; forlorade: number; insats: Oren; ater: Oren; netto: Oren;
  senaste: { insats: Oren; ater: Oren; netto: Oren; utfall: "win" | "loss" | "push"; vid: Date } | null;
} | null>;

export type Ekonomirad = { valuta: Valuta; rundor: number; insats: Oren; ater: Oren; netto: Oren };   // netto = insats - ater
export function bolagsrapport(tx: Tx, bevis: Lasbevis, i: { period: Period }):   // rapport.lasa, för ett bolag
  Promise<(Ekonomirad & { spelId: string; dag: string; varavScout: Scoutdel })[]>;
export type Scoutdel = { rundor: number; insats: Oren; ater: Oren };
export function chefsrapport(tx: Tx, bevis: Lasbevis, i: { period: Period }):    // rapport.lasa_alla, för alla bolag
  Promise<(Ekonomirad & { bolagId: string; aktiva: number; varavScout: Scoutdel })[]>;   // aktiva: olika spelare med minst en runda
export function aktivaSpelare(tx: Tx, bevis: Lasbevis, i: { period: Period }): Promise<{ valuta: Valuta; aktiva: number }[]>;   // rapport.lasa_alla

export function spelarlista(tx: Tx, bevis: Lasbevis, i?: { spelarIds?: readonly string[]; antal?: number }): Promise<{   // spelare.lasa
  rader: { id: string; bolagId: string; valuta: Valuta; saldo: Oren; status: Spelarstatus; skapad: Date }[];
  fler: boolean;                               // sant när listan är avkortad; högst 500
}>;
export function antalSpelare(tx: Tx, bevis: Lasbevis): Promise<number>;            // spelare.lasa
export function pengajournal(tx: Tx, bevis: Lasbevis, i?: { spelarId?: string; antal?: number }): Promise<{              // spelare.lasa
  rader: { spelarId: string; slag: string; belopp: Oren; saldoEfter: Oren; valuta: Valuta; vid: Date }[];
  fler: boolean;                               // högst 100
}>;
```

- Aktiva spelare läggs aldrig ihop över bolag: Scouts spelare finns hos flera. Därför har `aktivaSpelare` en egen fråga.
- Rapporterna räknas på **spelets** bolag. `varavScout` visar den del som Scouts egna spelare står för vid bolagets bord.
- Rapporterna innehåller inga spelar-id:n. Valutor läggs aldrig ihop, och ingen funktion returnerar en totalsumma.
- Dagen är UTC. En period som är omvänd eller för lång ger `RangeError` i stället för ett avkortat svar.
- Läsfel kastas. De får aldrig se ut som noll kronor. I dag svarar rapporten `not-connected`; den texten blir ytans sak.
- Historiken har en valuta, inte en lista: spelarens valuta kan inte ändras, och `avrakna` tar valutan ur spelarens rad.
- Namn på spelare och spel finns inte i svaren. Ytan hämtar dem ur `grund/konton` och `grund/publicering`.
- **Beviset.** Varje funktion anropar `kravLasbevis(tx, bevis, ratter)` före sin första fråga och tar bolaget eller spelaren ur svaret. Beviset ges av `kravBehorighet` i `grund/bolag` och av sessionens läsning i `grund/konton`. Ett glömt anrop i en rutt ger därför ett typfel, och ett påhittat bevis kastar.
- Omfånget "alla bolag" ges bara åt Scout. Det finns inget `null` som betyder alla.

### `@scout/grund-planbok/bocker` – för prov och drift

```ts
export type Bokforingsfel = { slag: "saldo" | "lopande_saldo" | "avrakning" | "utbetalning_utan_avrakning";
  spelarId: string; rundaId: string | null; vantat: Oren; fanns: Oren };
export function kontrolleraBocker(las: Las, i?: { spelarId?: string }): Promise<Bokforingsfel[]>;   // tom lista = stämmer
```

Den används av proven i steg 3, 6 och 7 och av driftkontrollen i etapp 7. En dragen insats i en avslutad runda utan avräkning kan den inte se, eftersom rundans läge ägs av spelbordet. Det provet hör till steg 6.

### Tabeller paketet äger

`play.players`, `play.ledger`, `play.wallet_reservations`, `play.wallet_hands` och `play.settlements`. `play.player_breaks` hör till `grund/spelbord`.

### Det steget behöver av andra

| Från | Räknar med | Används av |
|---|---|---|
| `grund/databas` (steg 1) | `Las` och `Tx` (`Tx` går att använda som `Las`) med `query<R>(sql, varden?): Promise<Svar<R>>`. `rowCount` kan vara `null` | A–D |
| `grund/databas` | `transaktion(pool, arbete, val?)`, där ett kast rullar tillbaka allt | prov |
| `grund/databas` | `saktDatabasfel(fel): Lagringsfel` med `kod` och `regel`, och basklassen `SakertFel` | B |
| `grund/databas` | `Lasbevis` och `kravLasbevis` i huvuddörren, `utfardaLasbevis` i `./utfarda` (bara för proven här). `Tx.lage` | C |
| `grund/databas` | `FOR NO KEY UPDATE` i de två triggrar som låser spelarens rad, och installationens prov med egna nummer från 900 | B, D |
| `grund/databas` | `bigint` läses som säkert heltal och kastar annars. Summor kastas till `bigint` i SQL. | A, C, D |
| Baslinjen (steg 1) | De fem tabellerna enligt datamodellen 1.3 och 1.6, med triggrarna ur `ops/neon-game/008-shared-wallet.sql` i sak | A–D |
| Baslinjen | Avräkningens två bolag heter `game_operator_id` (spelets) och `player_operator_id` (spelarens) | A, C |
| Baslinjen | Triggrarna kastar `23514` med namngivna spärrar: `wallet_balance_guard`, `wallet_account_guard`, `wallet_reservation_guard`, `wallet_hand_guard`, `account_closed_is_final`, `player_identity_guard`. Nyckeln i ledgern heter `ledger_source_key` och ger `23505`. | A, B |
| Baslinjen | Statusbyte på `players` följer med till `accounts` och höjer `epoch` | B |
| `prov/databas` (steg 1) | `nyProvdatabas(t)` med `.som(roll)`, som ger en ny pool varje gång, och `.admin`. `nyPglite(t)` räcker där inget lås provas | A–D |
| `prov/fixtur` (steg 1) | Scout, två bolag, ett avstängt bolag, två spelare per bolag, två valutor, ett spel per bolag, ett bord och en runda, fast klocka. Ett prov som behöver ett eget bord lägger in det som `.admin`, eftersom ingen tjänsteroll kan skapa bord före `040`. | A–D |
| `grund/slump`, spelkärnan (steg 2) | Behövs inte | – |
| `grund/konton`, `grund/bolag` (steg 4) | Behövs inte. Funktionerna läser kontot och bolaget i databasen. | – |

Punkterna 1, 2, 3, 6, 10, 11 och 14 i `dorrar.md`, avsnitt 6, som steget behöver, är gjorda i steg 1:s bygge. Punkt 11: installationens prov använder hela den riktiga serien som grund, så steg 1:s egna prov håller när `010` finns.

### Rättigheter som rollmatrisen måste ge

| Roll | `players` | `ledger` | `wallet_reservations` | `wallet_hands` | `settlements` |
|---|---|---|---|---|---|
| `spelserver` | SELECT, UPDATE på `balance_minor` och `wallet_gen` | SELECT, INSERT | SELECT, INSERT, UPDATE, DELETE | SELECT, INSERT, DELETE | SELECT, INSERT |
| `webb` | SELECT | SELECT | – | – | SELECT |
| `lasning` | – | – | – | – | SELECT |
| `studio`, `dealerworker` | – | – | – | – | – |

- `spelserver` får aldrig skriva `status`, `operator_id` eller `currency`.
- En reservation byter aldrig spelare, bord eller slag. Det håller triggern `wallet_reservation_guard` ("Reservationens identitet är fast"), och steg 1 har redan provet. Därför räcker rätten på hela raden.
- `webb` läser inte reservationerna. Målbilden nämner bara saldo, ledger och avräkning, och rollfilen i steg 1 följer den. Fältet `reserverat` i spelarlistan utgår därför.
- Tabellen finns redan i `03-rattigheter.sql`. Steget lägger bara till körrätten för de två funktionerna, i den filen och i `FUNKTIONER` i `matris.ts`, under rubriken steg 3. Ledaren gör det i samma commit som `010` och `011`.
- De två funktionerna skrivs också i `MED_AGARENS_RATT` i `schema-baslinje.test.ts`, i samma ändring som SQL-filen. Annars fäller steg 1:s prov dem.
- Ett nytt undantag från de hårda gränserna i `roller-matris.test.ts` är ett beslut för ledaren, inte en rättning av provet. Startkrediten skapas av `create_player` och behöver inget undantag.

## 4. Proven

### Gamla prov

| Gammal provfil | Fall i dag | Tas in | Ny plats | Kommentar |
|---|---:|---:|---|---|
| `test/fixtures/shared-wallet-sql-checks.mjs` | 10 | 10 | `prov/planbok.test.ts` (58, 68, 79, 104, 118, 129, 144), `prov/samtidigt.test.ts` (38, 48, 94) | Hjälpfunktionen `check` blir vanliga `test()`. Valutabytet på rad 101 blir ett nekat byte. |
| `test/access/player-results.mjs` | 4 | 2 | `prov/historik.test.ts` | Rad 37 och 69. Rad 139 och 155 rör tal och solobord och stryks. |
| `test/access/player-history.mjs` | 2 | 2 | `prov/historik.test.ts` | Solobordets rader byts mot `settlements`. |
| `partner-game-readout.test.mjs` | 8 | 6 | `prov/ekonomi.test.ts` | Rad 51, 72, 86, 127, 165, 188. Rad 127 blir nekad period, rad 165 blir kastat läsfel. Cachen (145) och inställningarna (174) stryks. |
| `test/rooms/studio-game-commands.mjs` | 12 | 3 | `prov/konto.test.ts` | Rad 44 omspelning, 75 tillbakarullning, 81 fel aktör. Rad 97 går till steg 4. Övriga åtta provar signaturen och stryks. |
| `test/storage/postgres-persistence.mjs` | 15 | 2 | `prov/belopp.test.ts`, `prov/konto.test.ts` | Rad 171 och 318. Den senare faller i dag på ett fel i provet och skrivs nytt. |
| `studio-admin-data.test.mjs` | 16 | 2 | `prov/listor.test.ts` | Rad 146 och 220. |
| **Summa** | **67** | **27** | | |

### Nekade fall, ett prov var (`prov/nekat.test.ts`, del A)

Varje prov jämför plånbokens fem tabeller före och efter. Inget får ha ändrats.

| Nr | Fall | Svar |
|---:|---|---|
| 1 | Ny reservation över tillgängligt | `WalletDenied`, insufficient available |
| 2 | Höjd reservation över tillgängligt | samma |
| 3–4 | Reservation av blockerad, av stängd | `WalletDenied`, inactive |
| 5–7 | Reservation som tillhör annan spelare, annat bord, annat slag | `RESERVATION_OWNER` |
| 8 | Släppa en annans reservation | `RESERVATION_OWNER` |
| 9–10 | Förbruka en reservation som saknas, en annans | `WalletDenied`, no reservation |
| 11 | Förbruka med nyckel för ett annat bord | `RESERVATION_ROOM` |
| 12 | Förbruka när saldot är lägre än insatsen (triggern borttagen i provet) | `WalletDenied`, insufficient balance |
| 13 | Förbruka som stängd | `WalletDenied`, inactive |
| 14 | Dubbla eller dela över tillgängligt | `WalletDenied`, insufficient available |
| 15–16 | Dubbla som blockerad, som stängd | `WalletDenied`, inactive |
| 17–18 | Påfyllning som blockerad, som stängd | `WalletDenied`, inactive |
| 19 | Avräkning av stängd | `WalletDenied`, inactive |
| 20–22 | Använd nyckel med annat belopp, annat slag, annan reservation | `LEDGER_KEY_REUSED` |
| 23 | Samma runda avräknad med andra tal | `AVRAKNING_KROCKAR` |
| 24 | Spelaren finns inte | `PLAYER_UNAVAILABLE` |
| 25–26 | Spelare eller bord utanför låsen | Anroparens eget fel, före första frågan |
| 27 | Belopp: 0, negativt, bråk, NaN, text, för stort | `TypeError` |
| 28 | Nyckel som är trasig, gäller en annan spelare eller hör till fel namnrymd | `TypeError` |
| 29 | Okänt slag, också `payout` till `credit` | `TypeError` |
| 30 | Saldot skulle passera säkert heltal | `RangeError` |
| 31 | Öppen hand för stängd spelare, eller en lista där en spelare är olåst | Databasens spärr, respektive anroparens fel |

### Övriga nya prov

| Fil | Del | Det nya |
|---|---|---|
| `prov/belopp.test.ts`, `prov/nyckel.test.ts` | A | Hela ören. Nyckelns text är exakt den som dagens kod bildar, jämförd mot fasta exempel. |
| `prov/avrakning.test.ts` | A | Vinst, förlust utan ledgerrad, lika. Blockerad får sin utbetalning. Upprepning ger en rad. Fel efter krediten rullar tillbaka båda. Scouts spelare vid ett annat bolags bord får rätt bolag i var sin kolumn. |
| `prov/konto.test.ts` | B | Startkrediten är 100 000 ören i båda valutorna och finns i ledgern. Samma id två gånger, också samtidigt, ger en kredit. Upptaget namn och avstängt bolag skriver inget. Alla nio byten mellan tre lägen. Stängd öppnas aldrig, inte heller med direkt SQL som `spelserver`. Stängning nekas vid reservation och vid öppen hand. Gammal session är ogiltig också efter återöppning. Journalraden följer med och rullas tillbaka. |
| `prov/roller.test.ts` | B | Som `webb`: båda funktionerna går, ingen direkt skrivning i `play` går. Som `spelserver`: status, bolag och valuta går inte att skriva. Övriga roller får inte köra funktionerna. |
| `prov/ekonomi.test.ts` | C | Två bolag med två valutor ger fyra rader och ingen totalsumma. Bolaget ser bara sina spel. Periodens gränser, och en runda strax före och efter midnatt UTC. |
| `prov/historik.test.ts` | C | Spelare utan rundor får nollor i sin valuta. Svaret innehåller inget id. |
| `prov/rapport-nekas.test.ts` | C | En rad per funktion i `./rapport`: utan bevis, med ett bevis ur en annan transaktion, med fel rätt, och med ett annat bolags eller en annan spelares bevis. Inget av dem ger en rad. Provet läser dörrens exporter, så en ny funktion utan rad fäller det. |
| `prov/listor.test.ts` | C | Bolagets lista visar bara dess spelare. `fler` är sant precis över gränsen. |
| `prov/bocker.test.ts` | D | En hel runda med dubbling, delning och försäkring stämmer. Fyra avsiktliga fel, ett per slag, hittas. |
| `prov/samtidigt.test.ts` | D | Två bord reserverar samma pengar: ett får nej. Blockering mot pågående reservation i båda ordningarna. Två spelare låsta i omvänd ordning ger ingen låsning. En ny rad som pekar på en låst spelare väntar inte. |
| `prov/kontolas.test.ts` | Steg 4, del C | Två anslutningar: samma administratör spärrar en spelare och byter lösenord på samma spelare. Båda blir klara, i båda ordningarna, också när spelarens id är lägre än administratörens. Skrivs i steg 4, eftersom det behöver `sattSpelarlosenord`. |
| `prov/sparrar.test.ts` | D | Se under. |

### Prov som ses falla

| Skydd | Så visas det |
|---|---|
| Saldot får inte understiga reservationerna | Provet tar bort triggern i sin egen databas; samma skrivning går då igenom |
| Stängning nekas vid reservation eller öppen hand | Samma sätt |
| Unik nyckel i ledgern | Indexet tas bort; dubbel rad går då igenom |
| En avräkning per spelare och runda | Primärnyckeln tas bort |
| Fasta rader i ledger och avräkning | Triggern tas bort; ändringen går då igenom |
| Kodens egna nej (fall 1, 9, 14, 20 och 23) | Raden stryks för hand en gång, provet ses falla, och det redovisas i PR:en |

Proven kräver riktig PostgreSQL. Saknas databasen ska de falla, inte hoppas över.

## 5. Databasfunktioner och filnummer

| Nummer | Funktion | Får köras av |
|---|---|---|
| `010` | `play.create_player(id, operator_id, name_key, email, display_name, locale, password_salt, password_hash, actor_id)` → `currency`, `created` | `webb` |
| `011` | `play.set_player_status(player_id, status, actor_id, reason)` → `status`, `changed` | `webb` |
| `012`–`019` | Lediga | – |

Gemensamt: ägs av `migrator`, `SECURITY DEFINER`, låst `search_path`, alla namn med schema, `REVOKE ALL … FROM PUBLIC`, och sedan rätt bara till `webb`.

**`create_player`, i ordning:**

1. Lås bolagets rad delat. Den måste finnas och vara aktiv. Valutan är bolagets.
2. Skapa kontot med rollen player. Finns id:t redan: samma bolag och samma namnnyckel ger `created = false`, annat ger fel. Inget mer skrivs.
3. Skapa inloggningsnamn och eventuell e-post. Upptaget namn fäller hela transaktionen.
4. Skapa spelaren med saldot 100 000 och ledgerraden `start_credit` med nyckeln `start_credit:<spelarens id>`. Nyckeln kan inte krocka med spelets nycklar, som är JSON-listor.
5. Skriv journalraden. Aktören är spelaren själv vid egen registrering.

**`set_player_status`, i ordning:**

1. Lås spelarens rad med `FOR NO KEY UPDATE`. Lås sedan aktörens konto delat och sist spelarens konto ensamt, aldrig sorterade på id. Det är samma ordning som när lösenordet byts i steg 4. Rutten anropar `lasOmAktor` före funktionen (`dorrar.md`, avsnitt 3.3).
2. Aktören måste vara ett aktivt Scout-konto med rollen admin eller chief. I dag krävs admin.
3. Samma läge ger `changed = false`. Från stängd går inget annat läge.
4. Byt läge på spelaren. Triggrarna nekar stängning vid pågående spel, för över läget till kontot och höjer epoken, så att alla sessioner slutar gälla.
5. Skriv journalraden med skälet.

Aktörens id kommer från webben. Funktionen skyddar mot en återkallad roll och mot fel i ytan, inte mot en helt övertagen webbapp; den kan redan skriva i `identity`.

Journalens åtgärder: `player.created`, `player.blocked`, `player.unblocked`, `player.closed`. Steg 4 äger listan och måste ta in dem.

## 6. Ändringar i granser.json

```json
"grund/planbok": { "far_lasa": ["grund/konton"], "laser_aldrig": ["grund/spelbord"] },

"tabeller": {
  "play.players": { "agare": "grund/planbok", "lasare": [] },
  "play.ledger": { "agare": "grund/planbok", "lasare": [] },
  "play.wallet_reservations": { "agare": "grund/planbok", "lasare": [] },
  "play.wallet_hands": { "agare": "grund/planbok", "lasare": [] },
  "play.settlements": { "agare": "grund/planbok", "lasare": [] }
}
```

- `laser` blir `far_lasa` för `grund/konton`. Med `laser` kräver grinden beroendet i `package.json` så fort steg 4 skapar paketet, och plånboken använder det inte.
- Inga läsare. Spelbordet och ytorna går genom dörrarna. Prov och `grund/databas/schema` är redan undantagna. Steg 1 har lagt in läsare på `play.players` och `play.wallet_reservations`; de töms.
- `rena` får `grund/planbok/regler.ts`.
- `aldrig_i_webblasaren` har redan `grund/planbok`.
- Steg 1 har lagt in tabellerna. Den första raden bör ledaren ta redan i steg 1, eftersom hela trädet annars blir rött när steg 4 skapar `grund/konton`.
- **Den nya regeln `dorrar`** läggs in i öppningen, i `granser.json` och i `verktyg/granser.ts`. Den säger vem som får importera en viss dörr. Här gäller den `grund/planbok/index.ts` (bara `grund/spelbord` och `tjanster/spelserver`) och `grund/planbok/bocker.ts` (bara prov). Alla sex rader står i `dorrar.md`, avsnitt 5. `verktyg/granser.test.ts` får ett nekat fall per rad.

## 7. Delarna

**Först en gemensam öppning**, gjord av ledaren: `package.json` med alla fem dörrar, `regler.ts`, `LAS-MIG.md`, `typer.ts`, `fel.ts`, `belopp.ts`, `nyckel.ts` med sina två prov, `prov/hjalp.ts`, `granser.json`, och regeln `dorrar` i `verktyg/granser.ts` med prov. Därefter kan alla fyra byggas samtidigt.

| Del | Filer | Beror på |
|---|---|---|
| **A. Plånboken** | `index.ts`, `planbok.ts`, `avrakning.ts`, `spelare.ts`; `prov/planbok`, `prov/nekat`, `prov/avrakning` | Öppningen |
| **B. Spelarens konto** | `010-…sql`, `011-…sql`, `konto.ts`; `prov/konto`, `prov/roller` | Öppningen |
| **C. Läsning** | `rapport.ts`, `historik.ts`, `ekonomi.ts`, `listor.ts`; `prov/historik`, `prov/ekonomi`, `prov/listor`, `prov/rapport-nekas` | Öppningen, och `Lasbevis` i steg 1. Proven lägger in egna rader i `settlements` och bygger beviset med `utfardaLasbevis`. |
| **D. Kontroll** | `bocker.ts`; `prov/bocker`, `prov/samtidigt`, `prov/sparrar` | Öppningen för att skriva, A och B för att köra |

- Ingen fil skrivs av två delar. Fem dörrar i stället för en gemensam `index.ts` är skälet till att det går.
- A och B rör pengar och åtkomst och ska granskas noga. C och D är enklare.
- `package-lock.json` ändras bara i öppningen.
- Del B skriver raderna till rollfilen och `FUNKTIONER` i sin rapport. Ledaren lägger dem i samma commit som SQL-filerna. En rätt på en funktion som inte finns fäller hela rollfilen, så de kan inte gå in tidigare.

## 8. Vad som kan byggas före stegen innan är klara

| Kan byggas nu | Måste vänta | På |
|---|---|---|
| `belopp.ts`, `nyckel.ts`, `fel.ts`, `typer.ts` med prov | Att köra något prov mot databasen | Steg 1: baslinje, `prov/databas`, `prov/fixtur` |
| Plånbokens kod mot typen `Tx` | Avräkningens två bolagskolumner och triggrarnas namn | Steg 1: baslinjen |
| SQL i `010` och `011` mot datamodellen | Raderna i `roller` och rollprovet | Steg 1: matrisens form |
| Frågorna i `historik`, `ekonomi`, `listor`, `bocker` | Att `package.json` kan peka på `@scout/grund-databas` | Steg 1: paketets namn |
| Alla provfall som text och data | – | – |

- Steg 2 blockerar ingenting.
- Steg 4 och 5 kan byggas samtidigt som steg 3. Steg 6 måste vänta på del A.

## 9. Risker, och det som lämnas

### Risker

Påverkan och sannolikhet är skattningar, 1–5.

| # | Risk | Påverkan | Sannolikhet | Motmedel |
|---|---|---:|---:|---|
| 1 | Spelbordet känner inte igen felen. `bord/coordinator.mjs:881-882` skiljer på `WalletDenied`, `TableError` och allt annat. Importeras `WalletDenied` från fel ställe, eller saknas `PlanbokFel`, blir ett nekat köp ett internt fel och klockhändelsen försöks om och om igen. | 5 | 3 | Klassen finns bara här. Steg 6 har ett prov per väg (N15), också att ett fel i avräkningen försöks igen och betalar ut exakt en gång. |
| 2 | Ören, nya kolumner och nya rättigheter ändrar pengakoden på en gång. Ett ställe som räknar i marker ger fel med faktor 100. | 5 | 3 | `belopp.ts` nekar bråk. `kontrolleraBocker` körs i slutet av varje spelprov i steg 6 och 7. |
| 3 | Databasfunktionerna är webbens enda väg till pengar och kör med ägarens rätt. Fel i rättighet eller omförsök ger dubbel startkredit eller öppnar ett stängt konto. | 5 | 2 | Inget beloppsargument, prov med varje roll, samtidiga omförsök, låst `search_path`. |
| 4 | Halva insatsen och 3:2 blir inte hela ören om en marker har udda belopp. | 3 | 2 | Steg 5 och en spärr i baslinjen nekar varje gräns och marker som inte är hela kronor. En insats är alltid en summa av bordets marker. |
| 5 | Triggern som höjer `wallet_gen` kräver rättighet som `spelserver` saknar. | 3 | 3 | Alla plånboksprov körs som `spelserver`, inte som ägaren. |
| 6 | Filerna i `grund/databas/roller` och `granser.json` ändras av flera steg samtidigt. | 2 | 4 | Små rader, en PR i taget. |

### Det andra steg måste veta

| Steg | Vad |
|---|---|
| 1 | Kolumnnamnen för två bolag, triggrarnas namn och rättigheterna i avsnitt 3. Saldots `CHECK` och triggrarna måste ligga i baslinjen. |
| 5 | Spelets valuta står i `publish.games.currency` och kommer ut i `Spelversion.valuta`. |
| 2 | Kärnan räknar i det den får och behöver inte ändras. Nivåerna i kontraktet är hela marker och görs om till ören på ett enda ställe, `spelgranser()` i `kontrakt/granser.ts`. |
| 4 | Får inte skapa spelare själv. Tar in de fyra åtgärderna i journalens lista. Spelarlistan och pengajournalen är redan gjorda. Registreringen sätts ihop i ytan: `skapaSpelare` och sedan en session, i samma transaktion. |
| 6 | Byt utbetalning och journalrad i `settle` mot `avrakna`. Skriv raden i `rounds` före första dragningen. Skicka `rundaId`. Använd `taSpelarlas` i stället för egen SQL. Minneslagret räknar i ören och kör samma nekade fall som den riktiga plånboken. |

### Lämnas

| Vad | Till |
|---|---|
| Hela låsordningen: bordets och bolagets lås ersätter det globala. Till dess tar steg 6 alltid det globala låset; plånbokens radlås är redan de rätta. | Steg 8 |
| En journalkedja per bord, och att utkorgen försvinner | Steg 8 |
| Hela ören på saldo och journal stod som en egen PR i steg 8. Den är inte längre nödvändig, eftersom beloppen är hela ören från början. | Stryks |
| Radering av en person, en egen databasfunktion | När dealerworkern byggs, i etapp 6 |
| Chefens och bolagets sidor, valutans format och händelsernas namn | Etapp 5 |
| Driftkontrollen som kör `kontrolleraBocker` mot den riktiga databasen | Etapp 7 |
| Dagssummor för rapporterna. Byggs när en månadsrapport tar över en sekund. | Senare |
| Bolagets egen rätt att blockera sina spelare. I dag får bara Scout. | Inget beslut finns |
