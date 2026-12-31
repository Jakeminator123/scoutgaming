# Dörrarna mellan stegen i etapp 4

Skriven 29 december 2026, rättad 30 december mot kvittona från de byggda stegen, mot ägarens svar och mot ledarens avgöranden för scen och bolag. Den här filen gäller före `plan-3.md` till `plan-7.md`. Planerna är rättade mot den. Finns koden redan (steg 1 till 4, filerna i steg 5 och steg 7 del 0a, B och C, som ligger på `main`) vinner koden.

**Slutsats**

- Dörrarna går ihop. Inget anrop går åt fel håll, och de ställen där två paket inte får läsa varandra är lösta med ett argument, en vy eller en trigger.
- Steg 1 till 4, filerna i steg 5 och steg 7 del 0a, B och C ligger på `main`. De sexton ändringarna i steg 1 och de fyra i steg 2 är gjorda (avsnitt 6).
- Publiceringen och steg 6 byggs nu i arbetskopior. Därefter går resten av steg 7 in i `main`. Mycket av koden kan skrivas tidigare.
- Alla filer som flera steg rör skrivs bara av ledaren, ett steg i taget.
- Kritiken är inarbetad: 33 fynd, varav 32 har ändrat dörrarna eller planerna och ett är avvisat. Det största står i 2.15.
- Signaturerna nedan är typkontrollerade mot varandra, också efter kritiken, med 15 anrop som ska nekas (till exempel en läsning utan bevis och en publicering med egna tal). Databasens nya spärr på belopp är provad i PGlite. Ändringarna 30 december är inte typkontrollerade så: flera bolag i `tilldelaScen`, `declare` i felklasserna, och bolagets val av bakgrund och bord, som del D i steg 5 lägger till i publiceringens dörr (2.9).

**Så läser du signaturerna**

| Ord | Betyder |
|---|---|
| `Tx`, `Las` | `Tx` är en öppen transaktion. `Las` är allt som går att fråga: pool, klient eller transaktion. En funktion som tar `Tx` öppnar aldrig en egen. |
| Belopp | Alltid `number` i hela ören. Namnen slutar på `Minor` i publiceringen; i plånboken och på bordet är allt ören. |
| Fel till en användare | Alltid ett `SakertFel` med `kod` och `status`. Ett databasfel går först genom `saktDatabasfel`. Allt annat blir 503 med koden `lagring`. En egen felklass skriver `declare readonly kod`. Utan `declare` nekar typkontrollen. |
| Fel mellan spelets delar | `WalletDenied`, `PlanbokFel`, `TableError`, `LockSetExceeded`, `BlackjackCoreError` och `RandomPortError` är rena klasser med engelsk kod. De når aldrig en användare: spelserverns kanal översätter dem med `FELKODER`. |
| Språk | Nya namn är svenska. Namn som koordinatorn och kärnan redan använder, värden i databasen och fälten i bordets läge är kvar på engelska. |

## 1. Paketen

| Paket | Steg | Äger i databasen | Dörrar | Läses av |
|---|---|---|---|---|
| `@scout/grund-databas` | 1 | `ops.schema_migrations`; schemat, rollerna och rollfilen | `.`, `./installera`, `./roller`, `./utfarda` | Allt i `grund/`, tjänsterna, ytorna på servern, prov. `./utfarda` bara av konton och bolag. |
| `@scout/prov-databas` | 1 | – | `.` | Bara prov |
| `@scout/prov-fixtur` | 1, 2, 4, 6 | – | `.` (1), `./slump` (2), `./aktor` (4), `./bordslager` (6) | Bara prov |
| `@scout/grund-slump` | 2 | – | `./kvitto` (ren), `./kalla`, `./generator` | `./kvitto`: kärnan, spelbordet, spelservern. `./kalla`: bara spelservern. `./generator`: bara prov. |
| `@scout/spel-blackjack` | 2, 6, 7 | – | `./kontrakt/*` (ren), `./spelbord` (6, ren) | Kontraktet: spelservern, ytorna, klienten i etapp 5. `./spelbord`: spelservern, och ytornas server för `provaRegler` |
| `@scout/grund-planbok` | 3 | `play.players`, `ledger`, `wallet_reservations`, `wallet_hands`, `settlements`; `play.create_player` (010), `play.set_player_status` (011) | `.`, `./regler` (ren), `./konto`, `./rapport`, `./bocker` | `.`: bara spelbordet och spelservern. `./regler`: speltypen. `./konto` och `./rapport`: ytorna. `./bocker`: bara prov. |
| `@scout/grund-konton` | 4 | `identity.accounts`, `account_logins`, `account_tokens`, `sessions`, `login_attempts` | `.`, `./regler` (ren), `./kanal` | Bolagen, spelservern (bara `./kanal`), ytorna, provet av registreringen i plånboken |
| `@scout/grund-bolag` | 4, 7 | `identity.operators`, `operator_memberships`, `journal` | `.`, `./slug` (ren), `./behorighet` (ren), `./borttagning` | Publiceringen, spelservern, ytorna. `./borttagning` bara av publiceringen. |
| `@scout/grund-filer` | 5 | `studio.assets`, `studio.upload_permits` (031); vyn `studio.scene_files` | `.`, `./format` (ren), och ur etapp 5 (5.1 PR 3a) `./lokal`, `./bildform` (ren) och `./pekare` | `innehall/*` och ytorna i etapp 5 och 6. `./pekare`: bara lagringen i `innehall/*`, på servern |
| `@scout/grund-publicering` | 5 | `publish.operator_scenes`, `games`, `game_versions`, `game_addresses`; triggern `game_version_forward` (030); kolumnerna `background_id` och `table_design_id` på `game_versions` (032) | `.`, `./adress` (ren), `./lobbyform` (ren) | Spelbordet, spelservern, ytorna; speltypen bara typer |
| `@scout/grund-spelbord` | 6 | `play.tables`, `rounds`, `shoes`, `table_members`, `table_presence`, `table_receipts`, `table_ticks`, `table_audit`, `player_breaks`, och till steg 8 `presentation_outbox`, `presentation_delivery`, `presentation_receiver`; bordets rad (040) | `.`, `./portar` (ren), `./uppslag` | `.`: bara spelservern. `./portar`: speltypen. `./uppslag`: ytorna. |
| `@scout/grund-ingress` | 7 | – | `.` | Spelservern, realtidskanalen, webben |
| `@scout/tjanster-realtidskanal` | 7 | – | `.` | Bara prov |
| `@scout/tjanster-spelserver` | 7 | – | `.` | Bara prov |

- Databasfunktioner med ägarens rätt är fem: skapa spelare (010), spelarens status (011), bordets rad (040), raderingen av en person och äldre spelversioner i bruk (båda i etapp 6). Därtill första Scoutkontot, som bara installationen kör.
- `050`–`059` används inte. `041` utgår, och numret är ledigt. `032` bär bolagets val av bakgrund och bord (2.9).
- `003`, i steg 1:s serie 001–009, är utdelad: den nekar en ny rad i ett rörelseschema eller en bakning som en scenversion redan pekar på (2.9 och punkt 17 i avsnitt 6).
- `grund/jobb` och `innehall/*` byggs i etapp 5 och 6.

## 2. Dörrarna

### 2.1 `@scout/grund-databas` (steg 1, finns i kod)

```ts
// .
export type Roll = 'migrator' | 'spelserver' | 'webb' | 'studio' | 'dealerworker' | 'lasning';
export interface Svar<R extends Rad = Rad> { rows: R[]; rowCount: number | null; command: string }
export interface Fragare { query<R extends Rad = Rad>(sql: string, varden?: readonly unknown[]): Promise<Svar<R>> }
export type Las = Fragare;                                               // ny, avsnitt 6
export interface Tx extends Fragare { readonly lage: 'skriv' | 'las' }   // ny, avsnitt 6
export interface Klient extends Fragare { release(kasta?: boolean): void }
export interface Databaspool extends Fragare { connect(): Promise<Klient>; end(): Promise<void>; readonly waitingCount?: number }

export class SakertFel extends Error { readonly kod: string; readonly status: number }   // ny, avsnitt 6
export type Lagringskod = 'konflikt' /* 409 */ | 'ogiltig_data' /* 422 */ | 'upptaget' /* 423 */ | 'laseskalering' /* 409 */
  | 'saknar_tabell' | 'saknar_schema' | 'ogiltig_transaktion' | 'otillganglig' /* 503 */;
export class Lagringsfel extends SakertFel { declare readonly kod: Lagringskod; declare readonly regel: string | undefined }   // regel: spärrens namn
export function saktDatabasfel(fel: unknown): Lagringsfel;

export interface Transaktionsval { lage?: 'skriv' | 'las'; granser?: Tidsgranser; globalaLas?: readonly ('spel' | 'studio')[] }
export function transaktion<T>(pool: Databaspool, arbete: (tx: Tx) => Promise<T>, val?: Transaktionsval): Promise<T>;
export function pagar(pool: Databaspool): boolean;      // sant när koden står i en öppen transaktion på just den poolen

/** Kvittot på att någon har prövat rätten att läsa. Går inte att skriva för hand och dör med transaktionen. Ny, avsnitt 6. */
declare const lasbevis: unique symbol;
export interface Lasbevis { readonly [lasbevis]: true }
export type Lasomfang = { slag: 'alla' } | { slag: 'bolag'; bolagId: string } | { slag: 'spelare'; spelarId: string };
/** Kastar om beviset är påhittat, gavs i en annan transaktion eller gäller en rätt som inte står i listan. */
export function kravLasbevis(tx: Tx, bevis: Lasbevis, ratter: readonly string[]): Lasomfang;

export const SPELGRANSER: Tidsgranser;                                   // sats 15 s, lås 5 s (förval)
export const STUDIOGRANSER: Tidsgranser;                                 // sats 5 s, lås 3 s, vila 10 s
export function skapaPool(val: { adress: string; ca?: string; max?: number; namn?: string }): Databaspool;
export function provaAdress(adress: string): { vard: string; port: number; databas: string; roll: string };
export function skapaPooltryck(pool: Databaspool): { oppna(): () => number | null };
export function kravSchema(fragare: Las, versioner: readonly number[]): Promise<void>;
export function innehallshash(varde: unknown): string;                   // sha256 av kanonisk JSON
export function kanoniskJson(varde: unknown): string;
export function klonaJson<T>(varde: T): T;
export function provaRevision(varde: unknown): number;
export function hashaLosenord(losenord: string, salt?: string): Promise<{ salt: string; hash: string }>;
export function stammerLosenord(losenord: string, sparat: { salt: string; hash: string }): Promise<boolean>;

// ./utfarda (läses bara av grund/konton och grund/bolag, se regeln dorrar i avsnitt 5)
export function utfardaLasbevis(tx: Tx, omfang: Lasomfang, ratt: string): Lasbevis;

// ./installera: lasSchemafiler, planera, installera, skapaForstaScoutkonto, Installationsfel
// ./roller: ROLLER, MATRIS, FUNKTIONER, jamforRattigheter, lasRollfil, scramVerifierare
```

- `transaktion()` på samma pool inne i en transaktion delar klient. Ett fel i det inre fäller allt, också om det fångas. En sparpunkt är tillåten.
- Förvalet är utan globalt lås. Bara lagret i `grund/spelbord` ber om `['spel']`, och det gör det alltid, i både kommando och klocka. Låset försvinner i steg 8:s sista PR, inte tidigare.
- **Läsbeviset.** Allt som visar pengar eller namn på spelare tar ett `Lasbevis`. `kravBehorighet` i bolag ger det för ett bolag eller för hela Scout, `egetBevis` i konton ger det för spelaren själv. Funktionen som läser hämtar omfånget med `kravLasbevis`, så en glömd prövning blir ett typfel och ett bevis för fel bolag kan inte visa ett annat. Beviset ligger i `grund/databas`, eftersom plånboken varken får läsa bolag eller konton.
- `bigint` läses som ett säkert heltal och kastar annars. `rowCount` kan vara `null`.

### 2.2 `@scout/prov-databas` och `@scout/prov-fixtur` (steg 1, 2, 4 och 6)

```ts
// @scout/prov-databas
export function nyProvdatabas(t: TestContext, val?: { tom?: boolean }): Promise<Provdatabas>;   // .som(roll, { max? }), .admin, .adress(roll)
export function egetKluster(t: TestContext): Promise<EgetKluster>;                               // .nyDatabas(), .startaOm('snallt' | 'hart')
export function nyPglite(t: TestContext, val?: { tom?: boolean }): Promise<Pgliteprov>;          // räcker där inget lås provas
export function startaBarn(t: TestContext, fil: string, val?: { env?: Record<string, string> }): Barn;   // .rad(monster), .doda()
export function provadress(bas?: string, roll?: string): string;

// @scout/prov-fixtur
export const ID: Fixturid;                                               // bolag, konton, spelare, scener, spel, bord
export const NU: Date;
export function fastKlocka(start?: Date): Provklocka;
export function laggInFixtur(pool: Databaspool): Promise<void>;
export function laggInRunda(fragare: Fragare, val: { bord: string; id: string; avgjord?: boolean }): Promise<void>;
export function sparraNat(t: TestContext): void;
export const PROVLOSENORD: string;                                       // ny i dörren, avsnitt 6
export const INLOGGNING: Readonly<Record<keyof Fixturid['konton'] | keyof Fixturid['spelare'], string>>;   // ny, avsnitt 6

// @scout/prov-fixtur/slump (steg 2)
export function seededRandom(seed: string): RandomPort;                  // också deterministicRandom, replayRandom, streamRng
```

```ts
// @scout/prov-fixtur/aktor (filen prov/fixtur/aktor.ts, del A). Steg 5 till 7 behöver en riktig aktör, och
// publiceringens prov får inte läsa grund/konton.
export type Provperson = keyof Fixturid['konton'] | keyof Fixturid['spelare'];
export function provaktor(db: { som(roll: Roll): Databaspool }, vem: Provperson, val?: { vy?: Vy }):
  Promise<{ aktor: Aktor; huvuden: Headers }>;                           // loggar in på riktigt som webb
```

```ts
// @scout/prov-fixtur/bordslager (steg 6, del A)
export function skapaMinneslager(val?: object): Bordslager & { provkontroll: object };   // samma portar som PostgreSQL-lagret, i ören
```

- Proven körs som den roll som ska köra koden, aldrig som ägaren.
- Mellan steg 1 och `040` kan ingen tjänsteroll skapa ett bord. Ett prov i steg 3 till 5 som behöver ett eget bord lägger in det som `.admin`.
- `prov/` ligger utanför lagren och får läsa allt. `prov/fixtur/aktor.ts` får därför läsa `grund/konton`, fast fixturen också används av konton.

### 2.3 `@scout/grund-slump` (steg 2, finns i kod)

```ts
// ./kvitto (ren kod, node:crypto bara för sha256)
export type RandomPort = { rng(settings?: RngSettings): GameRng; nonce(): string; uuid(): string };
export type GameRng = { readonly mode: RngMode; int(minInclusive: number, maxExclusive: number): number; float(): number; /* ... */ };
export class RandomPortError extends Error {}
export function digest(value: unknown): string;                          // sha256 av JSON, som i dag
export function canonicalJson(value: unknown): string;
export function receiptOf(op: string, outcome: unknown): string;
export function genesisOf(mode: RngMode, seedHash?: string | null): string;
export function chainOf(previous: string, receipt: string): string;
export function verifyJournal(entries: readonly RngJournalEntry[]): JournalVerification;
export function journaledDraw<T>(random: RandomPort, operation: (rng: GameRng) => T): { result: T; entry: RngJournalEntry };
export function rngReceipt(entry: RngJournalEntry): RngReceipt;
// ./kalla
export function secureRandom(): RandomPort;                              // den enda i drift; tar inget frö
// ./generator (bara prov): createRng, MAX_RANGE, CreateRngOptions
```

- `granser.json` släpper bara in spelservern till `./kalla`, och ingen tjänst till `./generator`. Regeln `utan_egen_slump` fäller `Math.random`, `randomInt` och `getRandomValues` i spelbordet och spelservern.
- Regeln ser inte tal som räknas fram ur `randomBytes`. Därför har steg 7 ett prov att spelservern bara kopplar in `secureRandom()`.

`digest` och `innehallshash` är två olika tal. Kedjan, kvittona och skons bevis använder `digest`, eftersom gamla vektorer ska gå att pröva. Begäransnycklar i publiceringen använder `innehallshash`.

### 2.4 `@scout/spel-blackjack/kontrakt/*` (steg 2, 6 och 7, ren kod)

| Fil | Steg 2 | Steg 6 lägger till | Steg 7 lägger till |
|---|---|---|---|
| `lage.ts` | `Kort`, `Atgard`, `Fas`, `Insats`, `Hand`, `Skovy`, `Rundvy`, `Spelvy` | `Bordslage`, `Bordsrunda` och `Bordsvy` med `handNr` | `synligtLage`, `KontraktFel`, `Lagesbindning` |
| `granser.ts` | `Gransniva`, `Sprak`, `Insatsgranser`, `ROOM_LIMIT_PRESETS`, `validateRoomGameConfig`, och `spelgranser` (avsnitt 6) | – | – |
| `gransnivaer.ts` | `roomLimitProfiles`, `formatAmount` | – | – |
| `tider.ts` | `ROOM_GAME_TIMERS`, `RORELSETIDER`, och `speltider` (avsnitt 6) | – | – |
| `handelser.ts` | – | Skapas: `Handelse`, `Presentation`, `presentationEvents`, `settlementLine` | `synligPresentation` |
| `kommandon.ts` | – | Skapas: `Bordskommando` | `FELKODER`, `INTERNA_KODER`, `Stangningsskal`, `tolkaKommando`, `synligtSvar`, `Bordsresultat`, `Kommandosvar` |
| `ateranslutning.ts` | – | Skapas: `reconnectPresentation` | – |
| `skoredovisning.ts` | – | Skapas: `Skoredovisning` | `Skobevissvar`, `tolkaSkoredovisning`, `tolkaSkobevissvar` |
| `handlingar.ts`, `hand.ts` | – | – | Finns först i etapp 5 |

```ts
// granser.ts och tider.ts (steg 2). Den enda omräkningen från marker till ören.
export function spelgranser(niva: Gransniva): { forval: Gransniva; minMinor: number; maxMinor: number; sidoMaxMinor: number;
  pafyllningMinor: number; markerMinor: readonly number[] };             // går rakt in i publiceraVersion
export function speltider(): { insatsMs: number; beslutMs: number; ledMs: number; kortMs: number };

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
    pausedUntil: number | null; insuranceDue: boolean;
    // hands är spelarens egna händer med utfallet och dealer dealerns alla kort. Saknas i ett läge som sparades före dem.
    lastSettlement: { roundId: string; insats: number; ater: number; hands?: readonly Bordshand[]; dealer?: readonly Kort[] } | null } };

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

// kommandon.ts (steg 7)
export type Bordsresultat =
  | { op: 'join'; version: number; memberGen: number; seats: readonly number[]; seatGen: readonly number[] }
  | { op: 'bet' | 'undo' | 'clear' | 'doubleBets' | 'allSeats' | 'repeat'; version: number; reserved: number }
  | { op: 'ready'; version: number; started: boolean; roundId?: string }
  | { op: 'act'; version: number; debits?: readonly { kind: 'double' | 'split'; amount: number }[] }
  | { op: 'wait'; version: number; waiting: boolean }
  | { op: 'pause'; pausedUntil: number }
  | { op: 'leave' | 'insurance' | 'next' | 'refill'; version: number };
export type Kommandosvar = { result: Bordsresultat; replay: boolean; snapshot: Bordslage };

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

// lage.ts (tillägg; typen Bordslage skrivs i steg 6)
export class KontraktFel extends Error { readonly kod: 'lage_ogiltigt' | 'kommando_ogiltigt' | 'svar_ogiltigt' }
export type Lagesbindning = Readonly<{ bordId: string; spelareId: string }>;
/** Tar bara med fält som står i listan. Kastar om bord eller spelare inte stämmer, eller om dealerns
 *  dolda kort finns med innan rundan är avräknad. Resultatet är dolt så länge phase är 'round', alltså tills
 *  round.settle har bokfört pengarna. */
export function synligtLage(ratt: unknown, bindning: Lagesbindning): Bordslage;

// handelser.ts (tillägg; typerna Presentation och Handelse skrivs i steg 6)
export function synligPresentation(ratt: unknown, bordId: string): Presentation | null;   // aldrig resultatet eller försäkringens ater

// kommandon.ts (tillägg; typen Bordskommando skrivs i steg 6)
export type Felkod = /* bordets 29 koder, kärnans och plånbokens som når ut, kontonas och kanalens egna */ string;   // en union i koden
export const FELKODER: Readonly<Record<Felkod, 400 | 401 | 403 | 404 | 405 | 409 | 413 | 415 | 503>>;
export const INTERNA_KODER: ReadonlySet<string>;                     // når aldrig en spelare: bordet_otillgangligt, 503, och en loggrad
export type Stangningsskal = 'utloggad' | 'spelet_stangt' | 'spelaren_stangd' | 'nekad';
export function tolkaKommando(bordId: string, kropp: unknown): Bordskommando;
export function synligtSvar(ratt: unknown, bindning: Lagesbindning): Kommandosvar;   // aldrig bokförings-id, journal eller andra bord

// skoredovisning.ts (tillägg)
export type Skobevissvar = { skor: readonly { skoId: string; commitment: string; oppnad: number; stangd: number | null }[];
  vald: Skoredovisning | null };                                      // det skobevisrutten svarar
export function tolkaSkoredovisning(varde: unknown): Skoredovisning;
export function tolkaSkobevissvar(varde: unknown): Skobevissvar;      // ytan prövar svaret från skobevisrutten

// ateranslutning.ts
export function reconnectPresentation(lage: Pick<Bordslage, 'roomId' | 'presentationVer'> | null, presentation: Presentation | null,
  val?: { appliedVer?: number }): { apply: true; presentation: Presentation } | { apply: false; reason: string };   // skriven i steg 6
```

- `phase` i läget är koordinatorns ord. Kolumnen `play.tables.phase` har `open`, `running` och `settled`. Koordinatorn översätter `bets`, `round` och `settled` när den fyller i `Bordsskrivning.fas`; lagret känner inte speltypens ord.
- `handNr` är 1 till 4 och ändras aldrig under rundan. `handIndex` är motorns plats i listan och kan flytta sig. Kommandot `act` använder fortfarande `handIndex`.
- Kärnans vy saknar `handNr`. Koordinatorn bär numren i bordets tillstånd och sätter dem på vyn innan den anropar `presentationEvents`. Vid en delning behåller den första handen sitt nummer och den nya får nästa lediga.
- Kärnan nås aldrig utifrån. `spelbord/` importerar den relativt inne i paketet. Kärnans `Handelse` och `Kommando` importeras som `Karnhandelse` och `Karnkommando`.
- `KontraktFel` når aldrig en användare med sin text: kanalen svarar 400 för ett kommando och 503 för ett läge.

### 2.5 `@scout/grund-planbok` (steg 3)

```ts
// ./regler (ren kod)
export { WalletDenied, PlanbokFel, ledgerKey };
export type { Oren, Valuta, Spelarstatus, Reservationsslag, Reservation, Rorelse, Avrakning, Planbokslasning, Planbok,
  Nekandeskal, Planbokskod };

// .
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

// fel, i ./regler och .
export type Nekandeskal = "player account is inactive" | "insufficient available" | "insufficient balance"
  | "no reservation" | "reservation does not cover the stake" | "reservation does not cover the insurance";
export class WalletDenied extends Error { playerId: string; reservationId: string | null; walletGen: string; reason: Nekandeskal }

export type Planbokskod = "PLAYER_UNAVAILABLE" | "RESERVATION_OWNER" | "RESERVATION_ROOM"
  | "LEDGER_KEY_REUSED" | "AVRAKNING_KROCKAR";
export class PlanbokFel extends Error { code: Planbokskod }

// ./konto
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

// ./rapport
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

// ./bocker
export type Bokforingsfel = { slag: "saldo" | "lopande_saldo" | "avrakning" | "utbetalning_utan_avrakning" | "insats_utan_avrakning";
  spelarId: string; rundaId: string | null; vantat: Oren; fanns: Oren };
export function kontrolleraBocker(las: Las, i?: { spelarId?: string }): Promise<Bokforingsfel[]>;   // tom lista = stämmer
```

- `./regler` importeras aldrig av något som är orent, och drar aldrig in `grund/databas`. Samma klasser kommer ut ur `.`, så `instanceof` stämmer åt båda håll.
- Saldot ändras bara här. Utbetalning går bara genom `avrakna`, som också skriver avräkningen.
- `namnrymd` är `command` i ett kommando och `tick` i klockan. Plånboken nekar en nyckel av det andra slaget, så ett kommando kan aldrig gå klockans väg förbi behörigheten.
- `PlanbokFel` betyder att bokföringen säger emot sig själv. I en runda som är dragen är det ett driftfel, aldrig ett nej (2.10).
- Varje funktion i `./rapport` har en rad i provet `prov/rapport-nekas.test.ts`: utan bevis, med fel rätt och med ett annat bolags bevis. En ny läsfunktion utan rad fäller provet. `konton` och `bolag` har samma slags tabell.
- `skapad: false` betyder att spelaren redan fanns. Då får ytan inte logga in någon utan lösenord.

### 2.6 `@scout/grund-konton` (steg 4)

```ts
// ./regler (ren kod, får nå webbläsaren)
export type Yta = 'scout' | 'operator' | 'player';                       // samma ord som i sessions.surface
export type Roll = 'admin' | 'chief' | 'developer' | 'operator' | 'player';
export type Vy = 'chef' | 'utvecklare';
export type Ratt =
  | 'oversikt.lasa' | 'rapport.lasa' | 'rapport.lasa_alla' | 'journal.lasa' | 'publiceringar.lasa'
  | 'team.lasa' | 'team.bjud_in' | 'team.roll' | 'team.lage' | 'team.administrator'
  | 'bolag.lasa' | 'bolag.skapa' | 'bolag.andra' | 'bolag.lage' | 'bolag.tabort'
  | 'spel.lasa' | 'spel.lasa_alla' | 'spel.skapa' | 'spel.publicera' | 'spel.lage' | 'spel.adress' | 'spel.tabort'
  | 'scen.lasa' | 'scen.tilldela' | 'innehall.lasa' | 'innehall.skriva' | 'jobb.kopa' | 'person.radera'
  | 'konto.lasa' | 'konto.bjud_in' | 'konto.roll' | 'konto.tabort'
  | 'spelare.lasa' | 'spelare.losenord' | 'spelare.sparra'
  | 'skobevis.lasa';                                                    // vyn Chef; rutten bor i spelservern
export const RATTER: readonly Ratt[];
export function ytaFor(roll: unknown): Yta | null;
export function vyerFor(roll: unknown): readonly Vy[];                   // rollvalet efter inloggning
export function scoutHarRatt(roll: unknown, vy: unknown, ratt: unknown): boolean;
export const LOSENORD: { player: { min: 12; max: 128 }; personal: { min: 8; max: 128 } };
export function normaliseraNamn(varde: unknown): string;
export function kontobrist(namn: string, losenord: string): 'namn' | 'losenord' | null;
export function normaliseraEpost(varde: unknown): string | null;
export function visningsnamn(varde: unknown): string | null;
export type Sprak = 'en' | 'sv';
export function lasProfil(varde: unknown): { visningsnamn: string; sprak: Sprak } | null;

// . (servern)
export type KontoFelKod =
  | 'felformad'      // 400
  | 'ej_inloggad'    // 401
  | 'nekad'          // 403
  | 'saknas'         // 404
  | 'fel_metod'      // 405
  | 'inaktuell' | 'upptaget' | 'sista_admin' | 'stangt'   // 409
  | 'for_stor'       // 413
  | 'fel_typ'        // 415
  | 'ogiltigt'       // 422
  | 'for_manga'      // 429, med Retry-After
  | 'lagring';       // 503
export class KontoFel extends SakertFel { declare readonly kod: KontoFelKod; readonly vanta?: number }   // SakertFel ur grund/databas

type Grund = { readonly kontoId: string; readonly namn: string; readonly session: string; readonly epok: number;
  readonly gallerTill: Date; readonly begaran: string };                 // session är avtrycket, aldrig nyckeln
export type ScoutAktor = Grund & { readonly slag: 'scout'; readonly roll: Roll; readonly vy: Vy };
export type BolagsAktor = Grund & { readonly slag: 'operator' };
export type SpelarAktor = Grund & { readonly slag: 'player' };
export type Aktor = ScoutAktor | BolagsAktor | SpelarAktor;
/** Den som väljer lösenord med en länk har ingen session. Kan bara stå i journalen. */
export type Lankaktor = { readonly slag: 'lank'; readonly kontoId: string; readonly begaran: string };

export type Mejl = { skicka(brev: Brev): Promise<{ skickat: boolean }> };
export type Brev = { till: string; slag: 'invite' | 'reset'; lank: string; mottagare: 'scout' | 'operator';
  bolag?: string; roll?: string };
export function skapaMejl(val: { nyckel: string; avsandare: string; ursprung: string; lankvag: string;
  hamta?: typeof fetch }): Mejl;

export type App = { readonly ursprung: string };                         // resten syns inte utanför paketet
export function skapaApp(val: { ursprung: string; pool: () => Promise<Databaspool>; mejl: Mejl | null; lankvag: string;
  sidor: readonly { vag: string; sok: readonly string[] }[]; klientadress: (begaran: Request) => string | null;
  klocka?: () => Date; logg?: (rad: string) => void }): App;

export type Krav<Y extends Yta, I> = {
  slag: 'las' | 'skriv';
  sok?: readonly string[];                   // tillåtna sökfrågor; allt annat nekas
  indata?: (ra: unknown) => I | null;        // saknas den nekas en kropp; null ger 422
  storst?: number;                           // 64 KB om inget sägs
  tak?: 'inbjudan';                          // räknas innan transaktionen öppnas
} & (Y extends 'scout' ? { yta: Y; vy: Vy | 'valfri'; ratt: Ratt } : { yta: Y });   // valfri: kontots första vy, för rollvalet
export type Anrop<A, I> = { aktor: A; indata: I; sok: URLSearchParams; delar: Readonly<Record<string, string>>;
  tx: Tx; nu: Date; begaran: string };
export type Svar = { readonly status: number };                          // byggs bara av svar() och filsvar()
export function svar(status: number, data: unknown, val?: { kakor?: readonly string[] }): Svar;
export function filsvar(farligt: Response): Svar;                        // filutlämningen i steg 5
export type Rutt = (begaran: Request, sammanhang: { params: Promise<Record<string, string>> }) => Promise<Response>;
/** Returnerar gor en funktion körs den efter commit och ger svaret. Så går mejl. */
export function skyddad<Y extends Yta, I = undefined>(app: App, krav: Krav<Y, I>,
  gor: (a: Anrop<AktorFor<Y>, I>) => Promise<Svar | (() => Promise<Svar>)>): Rutt;
/** varjeVard: en läsande rutt svarar på varje värd, och värd och ursprung prövas inte. Bara för hälsan, som läser
 *  ingen kaka och inte svarar med något hemligt. skyddad() tar aldrig valet. */
export function oppen<I = undefined>(app: App, krav: { slag: 'las' | 'skriv'; sok?: readonly string[];
  indata?: (ra: unknown) => I | null; storst?: number; varjeVard?: true }, gor: (a: { indata: I; sok: URLSearchParams;
  delar: Readonly<Record<string, string>>; begaran: Request; nu: Date }) => Promise<Svar>): Rutt;
/** Med las hämtas sidans data i samma ögonblicksbild som prövningen. tx är den läsande transaktionen. */
export function provaSida<Y extends Yta, T = undefined>(app: App, krav: { yta: Y; vy?: Vy }, sida: { huvuden: Headers; vag: string },
  las?: (tx: Tx, aktor: AktorFor<Y>) => Promise<T>): Promise<{ aktor: AktorFor<Y>; data: T } | { nej: 'logga_in' | 'nekad' | 'fel' }>;

export function lasOmAktor(db: Tx | Las, aktor: Aktor, val?: { ensamt?: boolean; avbryt?: AbortSignal }): Promise<void>;
export function kravOmlast(db: Tx | Las, aktor: Aktor): void;            // kastar om omläsningen saknas

export function loggaIn(app: App, u: { namn: string; losenord: string; ytor: readonly Yta[]; begaran: Request }): Promise<Svar>;   // { yta, vyer }
export function loggaUt(app: App, u: { yta: Yta; begaran: Request }): Promise<Svar>;   // bara den ytans kaka
export function begarNyttLosenord(app: App, u: { namn: string; begaran: Request }): Promise<Svar>;
/** Passar skapaSpelare i @scout/grund-planbok/konto. Ytan skickar in den, eftersom konton inte får läsa planboken. */
export type SkapaSpelare = (tx: Tx, ny: { spelarId: string; bolagId: string; namnnyckel: string; epost: string | null;
  visningsnamn: string; sprak: string; losenord: { salt: string; hash: string }; aktorId: string | null }) =>
  Promise<{ spelarId: string; skapad: boolean }>;
export function registreraSpelare(app: App, u: { namn: string; losenord: string; sprak: Sprak; bolagId: string;
  begaran: Request }, skapa: SkapaSpelare): Promise<Svar>;               // spelare och session i en transaktion

export type Journalskrivare = (tx: Tx, rad: Journalrad) => Promise<void>;   // grund/bolag har den enda
export type Journalrad = { operatorId: string | null; aktor: Aktor | Lankaktor; handling: string; slag: string; id: string;
  fore: number | null; efter: number | null; detalj: object; requestId: string };
export type Konto = { id: string; roll: Roll; status: 'active' | 'blocked' | 'closed'; visningsnamn: string; klart: boolean };
export function lasScoutkonton(db: Las, aktor: ScoutAktor): Promise<readonly (Konto & { epost: string | null })[]>;
export function bjudInScout(tx: Tx, aktor: ScoutAktor, u: { epost: string; roll: Roll }, journal: Journalskrivare): Promise<Brev>;
export function skickaOm(tx: Tx, aktor: ScoutAktor, u: { kontoId: string }, journal: Journalskrivare): Promise<Brev>;
export function bytRoll(tx: Tx, aktor: ScoutAktor, u: { kontoId: string; roll: Roll }, journal: Journalskrivare): Promise<void>;
export function taBortScout(tx: Tx, aktor: ScoutAktor, u: { kontoId: string }, journal: Journalskrivare): Promise<void>;
export function sattSpelarlosenord(tx: Tx, aktor: ScoutAktor, u: { kontoId: string; losenord: string; skal: string },
  journal: Journalskrivare): Promise<void>;
export function lasEgenProfil(db: Las, aktor: SpelarAktor): Promise<{ namn: string; visningsnamn: string; sprak: Sprak }>;
export function sparaProfil(tx: Tx, aktor: SpelarAktor, u: { visningsnamn: string; sprak: Sprak }): Promise<void>;
/** Spelarens rätt att läsa sina egna pengar. Kastar om aktören inte lästs ur en session i samma transaktion. */
export function egetBevis(tx: Tx, aktor: SpelarAktor): Lasbevis;

/** Spelarlistan och pengajournalen bär bara id:n. Ytan hämtar namnen här, med samma bevis (spelare.lasa, team.lasa eller journal.lasa). */
export function kontonamn(tx: Tx, bevis: Lasbevis, ids: readonly string[]):
  Promise<ReadonlyMap<string, { visningsnamn: string; namn: string | null }>>;
export function sokSpelare(db: Las, aktor: ScoutAktor, u: { text: string; antal: number }): Promise<readonly string[]>;   // id:n

// Bara för grund/bolag. LAS-MIG.md säger det.
export function hittaKonto(db: Las, sok: { id: string } | { namn: string }): Promise<Konto | null>;
/** Visningsnamnet är "Inbjuden" tills personen valt ett eget: databasen kräver 2 till 40 tecken. */
export function skapaInbjudet(tx: Tx, u: { epost: string; roll: 'admin' | 'operator'; skapadAv: string; nu: Date }):
  Promise<{ konto: Konto; lank: string }>;
export function valjMedLank(app: App, u: { nyckel: string; losenord: string; ytor: readonly Yta[]; begaran: Request },
  efter: (tx: Tx, konto: Konto, nu: Date) => Promise<void>): Promise<Svar>;   // efter är obligatorisk

// ./kanal (spelservern läser bara den här dörren)
export type { Aktor, SpelarAktor, ScoutAktor };
export type Kanal = { pool: Databaspool; ursprung: string; klocka?: () => Date; logg?: (rad: string) => void };
export function lasSession<Y extends Yta>(db: Las, huvuden: Headers, val: { nu: Date } & (Y extends 'scout' ? { yta: Y; vy: Vy } : { yta: Y })):
  Promise<AktorFor<Y> | null>;                                           // vyn krävs för Scout: aktören bär den
/** Efter bordets och spelarnas lås. Konto delat, sedan session. false: återkallad. Databasfel kastas. */
export function provaUnderLas(tx: Tx, aktor: Aktor, val?: { avbryt?: AbortSignal }): Promise<boolean>;
/** Samma prövning utan lås, för en kanal som står öppen. */
export function gallerAnnu(db: Las, aktor: Aktor): Promise<boolean>;
export type Kanalkrav = { yta: 'player' } | { yta: 'scout'; vy: Vy; ratt: Ratt };
export type Verk = (begaran: Request) => Promise<Response>;
export function skyddad<K extends Kanalkrav>(kanal: Kanal, krav: K,
  gor: (aktor: AktorFor<K['yta']>, begaran: Request) => Promise<Response>): Verk;
export function oppen(gor: Verk): Verk;
```

- `AktorFor<Y>` är den gren av `Aktor` som hör till ytan.
- `skyddad` finns i två former med samma namn. Den i `.` äger transaktionen och är till för ytorna. Den i `./kanal` gör det inte och är till för spelservern.
- `skyddad` i `./kanal` svarar 204 när en uppgradering får släppas in. Själva handslaget gör `tjanster/spelserver/kanal/anslutning.ts`.
- `Krav` för ytan `operator` bär varken rätt eller bolag, eftersom konton inte får läsa medlemskapen. Rutten anropar `kravBehorighet` eller `bolagBakom`. Glöms det finns inget bevis, och då går det inte att läsa något.
- `kontonamn` kan inte se om id:na hör till bevisets bolag. Ytan skickar bara id:n som den nyss läst med samma bevis.

### 2.7 `@scout/grund-bolag` (steg 4, och en funktion i steg 7)

```ts
// ./slug (ren kod)
export const UPPTAGNA: readonly string[];
export function arBolagsslug(varde: unknown): varde is string;
export function begartBolag(varden: readonly string[]): string | null | undefined;   // undefined: inget valt, null: nej

// ./behorighet (ren kod)
export type Bolagsroll = 'admin' | 'member';
export type Bolagsvy = 'oversikt' | 'spel' | 'scener' | 'rapport' | 'team';
export const VYNS_RATT: Readonly<Record<Bolagsvy, Ratt>>;
export function bolagsrollHarRatt(roll: unknown, ratt: unknown): boolean;
export type Teamhandling = 'bjud_in' | 'roll' | 'avstang' | 'slapp_in';
export function farAndraMedlem(vem: { roll: Bolagsroll } | 'scout', mal: { roll: Bolagsroll; sigSjalv: boolean },
  handling: Teamhandling, nyRoll?: Bolagsroll): boolean;

// . (servern)
export type { Aktor, ScoutAktor, BolagsAktor, Ratt };                    // vidare ur grund/konton, för publiceringen
export type BolagsFelKod = 'saknas' /* 404 */ | 'nekad' /* 403 */ | 'inaktuell' | 'sista_admin' | 'finns'
  | 'adress_upptagen' | 'borttaget' /* 409 */ | 'ogiltigt' /* 422 */ | 'lagring' /* 503 */;
export class BolagsFel extends SakertFel { declare readonly kod: BolagsFelKod }

export type Bolag = { id: string; slug: string; namn: string; lage: 'active' | 'suspended' | 'removed'; hus: boolean;
  valuta: string; revision: number };
export function lasBolagEnsam(tx: Tx, operatorId: string): Promise<Bolag | null>;            // låset hålls till commit
export function lasBolagDelat(tx: Tx, operatorIds: readonly string[]): Promise<readonly Bolag[]>;   // sorterar själv
export function hittaBolag(db: Las, sok: { id: string } | { slug: string } | { hus: true }): Promise<Bolag | null>;
export function lasBolag(db: Las, ids: readonly string[]): Promise<ReadonlyMap<string, Bolag>>;    // tillträdet i steg 7
export function lasBolagen(db: Las, aktor: ScoutAktor): Promise<readonly Bolag[]>;
export function minaBolag(db: Las, aktor: BolagsAktor): Promise<readonly (Bolag & { roll: Bolagsroll })[]>;
export function skapaBolag(tx: Tx, aktor: ScoutAktor, u: { slug: string; namn: string; valuta: string; requestId: string }): Promise<Bolag>;
export function andraBolag(tx: Tx, aktor: ScoutAktor, u: { operatorId: string; namn: string; expectedRevision: number;
  requestId: string }): Promise<Bolag>;
export function sattBolagslage(tx: Tx, aktor: ScoutAktor, u: { operatorId: string; lage: 'active' | 'suspended';
  expectedRevision: number; requestId: string }): Promise<Bolag>;
export const BORTTAGNING_BEHALLER: readonly ['journal', 'ledger', 'publiceringar'];

/** Läser om aktören, medlemskapet och bolagets läge. I en skrivning ska bolagets lås redan vara taget.
 *  Ger beviset som läsdörrarna kräver. operatorId null betyder alla bolag och går bara för Scout. */
export function kravBehorighet(tx: Tx, aktor: Aktor, operatorId: string | null, ratt: Ratt): Promise<Lasbevis>;
export function bolagBakom(tx: Tx, aktor: Aktor, slug: string, ratt: Ratt): Promise<{ bolag: Bolag; bevis: Lasbevis }>;

export type Medlem = { kontoId: string; visningsnamn: string; roll: Bolagsroll; lage: 'invited' | 'active' | 'suspended';
  revision: number; far: readonly Teamhandling[] };
export function lasTeam(tx: Tx, aktor: Aktor, operatorId: string): Promise<readonly Medlem[]>;
export function bjudIn(tx: Tx, aktor: Aktor, u: { operatorId: string; epost: string; roll: Bolagsroll; requestId: string }):
  Promise<Brev | null>;                                                  // null: ett aktivt konto fanns. En öppen inbjudan får en ny länk
export function bytMedlemsroll(tx: Tx, aktor: Aktor, u: Medlemsval & { roll: Bolagsroll }): Promise<Medlem>;
export function sattMedlemslage(tx: Tx, aktor: Aktor, u: Medlemsval & { lage: 'active' | 'suspended' }): Promise<Medlem>;
export type Medlemsval = { operatorId: string; kontoId: string; expectedRevision: number; requestId: string };
/** Den enda vägen att välja lösenord med länk, för alla konton. Aktiverar också medlemskapen. */
export function valjLosenord(app: App, u: { nyckel: string; losenord: string; begaran: Request }): Promise<Svar>;

export type Handling =                                                   // engelska, som övriga värden i databasen
  | 'operator.created' | 'operator.updated' | 'operator.suspended' | 'operator.activated' | 'operator.removed'
  | 'member.invited' | 'member.added' | 'member.role' | 'member.suspended' | 'member.reactivated' | 'member.activated'
  | 'account.invited' | 'account.link_sent' | 'account.role' | 'account.removed'
  | 'player.created' | 'player.blocked' | 'player.unblocked' | 'player.closed' | 'player.password'
  | 'game.created' | 'game.published' | 'game.opened' | 'game.paused' | 'game.address' | 'game.renamed' | 'game.removed'
  | 'scene.assigned' | 'scene.revoked' | 'person.erased';
export const JOURNALHANDLINGAR: readonly Handling[];
export const skrivJournal: Journalskrivare;                              // okänd handling kastar
export type Journalpost = { nr: number; vid: Date; operatorId: string | null; aktorId: string; handling: Handling; slag: string;
  id: string; fore: number | null; efter: number | null; detalj: object };
export function lasJournal(tx: Tx, aktor: Aktor, u: { operatorId: string | null; urval: 'allt' | 'publiceringar';
  antal?: number; fore?: number }): Promise<{ rader: readonly Journalpost[]; nasta: number | null }>;

// ./borttagning (läses bara av grund/publicering, som tar bort bolagets spel i samma transaktion)
export function taBortBolag(tx: Tx, aktor: ScoutAktor, u: { operatorId: string; namn: string; expectedRevision: number;
  requestId: string }): Promise<void>;
```

Steg 7 lägger till regeln för tillträdet i `spelartilltrade.ts`, ut genom `.`:

```ts
export type Tilltrade =
  | { ok: true }
  | { ok: false; kod: 'fel_bolag' | 'bolag_stangt' | 'fel_valuta' | 'spel_stangt' | 'spelare_stangd' };
export function provaSpelartilltrade(underlag: {
  spel: { bolagId: string; lage: 'draft' | 'live' | 'paused' | 'removed'; valuta: string };
  spelare: { bolagId: string; valuta: string; status: string };
  spelbolag: Pick<Bolag, 'id' | 'lage'>;                    // Bolag ur samma dörr
  spelarbolag: Pick<Bolag, 'id' | 'lage' | 'hus'>;          // hus: Scout
}): Tilltrade;
```

`provaSpelartilltrade` läser ingenting. Spelservern hämtar spelet, spelaren och bolagen genom ägarnas dörrar och skickar in dem.

- `hittaBolag` och `lasBolag` tar inget bevis: namn, adress och läge på ett bolag är inte hemligt, och tillträdet behöver dem innan någon är prövad.
- `taBortBolag` ligger i en egen dörr, `./borttagning`, som bara publiceringen får läsa. Annars står bolagets spel kvar som öppna. Ytan anropar `taBortBolagMedSpel` (2.9).

### 2.8 `@scout/grund-filer` (steg 5)

```ts
// ./format (ren kod)
/** Samma lista som spärren på studio.assets.kind. rigg ligger i repot och laddas aldrig upp. */
export type Slag = 'personer' | 'dockor' | 'rorelser' | 'rigg' | 'bord' | 'bakgrunder' | 'scener' | 'filmklipp';
export type Filpost = { store: 'blob' | 'public'; path: string; sha256: string; bytes: number; contentType: string };   // blob är privat
export function publikAdress(sokvag: string, vard: string): string;   // värden kommer ur tjänstens miljö
export const STORSTA_FIL: number;
export function filsokvag(slag: Slag, id: string, sha256: string, contentType: string): string;
export function provaFilpost(varde: unknown): Filpost | null;       // null vid fel; servern kastar FilFel
export function sammaFiltyp(faktisk: string, vantad: string): boolean;

// . (servern)
export type FilFelKod = 'felformad' /* 400 */ | 'nekad' /* 403 */ | 'saknas' /* 404 */ | 'avbruten' /* 408 */ | 'inaktuell' /* 409 */
  | 'for_stor' /* 413 */ | 'fel_typ' /* 415 */ | 'ogiltigt' /* 422 */ | 'lagring' /* 503 */;
export class FilFel extends SakertFel { declare readonly kod: FilFelKod }
/** BlobKlient är de fyra anrop vi använder (put, head, get, del), så att proven kan ge en påhittad. */
export type Lagerval = { klient: () => Promise<BlobKlient>; nyckel: () => string | null; cacheMapp?: string; cacheByte?: number };
export type PrivatLager = {
  spara(post: Filpost, innehall: Uint8Array | ReadableStream<Uint8Array>, avbryt?: AbortSignal): Promise<Filpost>;
  provaMetadata(post: Filpost, avbryt?: AbortSignal): Promise<200 | 404 | 409 | 503>;
  medProvadFil<T>(post: Filpost, gor: (fil: FileHandle) => Promise<T>, avbryt?: AbortSignal): Promise<T>;
  lamnaUt(post: Filpost, begaran: Request): Promise<Response>;
};
export function skapaPrivatLager(val: Lagerval): PrivatLager;
export function skapaPubliktLager(val: Lagerval): { spara(post: Filpost, innehall: Uint8Array): Promise<{ url: string }> };
export function aterprova(svar: Response, begaran: Request, sha256: string, val?: { oforanderlig?: boolean }): Response;

export type Fil = Omit<Filpost, 'store'> & { store: Filpost['store'] | 'repo'; id: string; slag: Slag; personId: string | null };   // repo går inte att lämna ut
export function registreraFil(tx: Tx, fil: Fil): Promise<Fil>;
export function lasFil(db: Las, id: string): Promise<Fil>;          // borttagen eller okänd: 404

// Uppladdningen: korta transaktioner, och aldrig ett anrop till leverantören inne i en.
export type Tillstandsrad = { id: string; path: string; contentType: string; bytes: number; sha256: string; gallerTill: Date };
export type Tillstand = { id: string; path: string; token: string; gallerTill: Date };
export type Utfardare = (villkor: { path: string; contentType: string; bytes: number; gallerTill: Date }) => Promise<string>;
/** 1. Skriver raden. Den ska vara sparad innan leverantören ger en nyckel, annars kan en nyckel finnas utan rad. */
export function bestallTillstand(tx: Tx, begaran: { slag: Slag; personId: string | null; sha256: string;
  bytes: number; contentType: string; skapadAv: string; nu: Date }): Promise<Tillstandsrad>;
/** 2. Efter commit, utan transaktion. */
export function hamtaNyckel(utfardare: Utfardare, rad: Tillstandsrad): Promise<Tillstand>;
/** 3. När filen är uppe: läs raden. */
export function lasTillstand(db: Las, begaran: { tillstandId: string; skapadAv: string; nu: Date }): Promise<Tillstandsrad>;
declare const filprov: unique symbol;
export type Filprov = { readonly [filprov]: true; readonly path: string; readonly sha256: string; readonly bytes: number; readonly contentType: string };
/** 4. Utan transaktion: läser hela filen och räknar sha256. Får ta den tid det tar. */
export function provaUppladdning(lager: PrivatLager, rad: Tillstandsrad, avbryt?: AbortSignal): Promise<Filprov>;
/** 5. Kort transaktion: läser om tillståndet under lås, jämför med provet och registrerar. */
export function slutforUppladdning(tx: Tx, begaran: { tillstandId: string; skapadAv: string; prov: Filprov; nu: Date }): Promise<Fil>;
export function sistaTillstand(db: Las, path: string): Promise<Date | null>;   // raderingen i etapp 6 läser den

// Tillagt i etapp 5 (5.1 PR 3a, #1390).
// ./lokal: lagrar i en mapp på den egna datorn, bakom samma gränssnitt. Kastar i production.
export function skapaLokalKlient(mapp: string): BlobKlient;

// ./bildform (ren kod, också i webbläsaren)
export type Bildform = { readonly contentType: 'image/png' | 'image/jpeg' | 'image/webp'; readonly bredd: number; readonly hojd: number };
export const STORSTA_SIDA = 4096;
/** null: ingen hel stillbild av de tre slagen, något efter bildens slut, eller en sida över gränsen. */
export function lasBildform(bytes: Uint8Array): Bildform | null;

// ./pekare (bara servern)
/** Låser filernas rader tills transaktionen är klar. Okänd, raderad eller fel slag: saknas. Läsande transaktion: ogiltigt. */
export function lasFilerForPekare(tx: Tx, filer: readonly { id: string; slag: Slag }[]): Promise<readonly Fil[]>;
```

- En fil får vara 1 GiB, och en öppen transaktion som är overksam i tio sekunder avbryts. Därför läses filen aldrig inne i en transaktion.
- Avbryts processen mellan steg 1 och 2 finns en rad utan nyckel. Den gör ingen skada. Det omvända kan inte hända, och det är det `sistaTillstand` bygger på.
- `skyddad` öppnar sin transaktion före rutten. För uppladdningens steg 3 till 5 behöver den kunna göra förarbete först. Det byggs i etapp 5, steg 1, med den första uppladdningen.
- **Regel:** `registreraFil` nekar en fil med `personId` och `store` lika med `public`, med ett prov (ledarens avgörande 30 december). Databasen hindrar inte att en persons fil registreras i det publika lagret.
- **Regel:** den som sparar en rad som pekar på en fil anropar `lasFilerForPekare` först, i samma transaktion. Då kan ingen peka på en raderad fil, och en radering väntar på den som sparar (lås 9 i avsnitt 3.3).

### 2.9 `@scout/grund-publicering` (steg 5)

```ts
// ./adress (ren kod)
export type Speltyp = 'blackjack';
export const SPELTYPER: readonly Speltyp[];
export function lasSpeltyp(varden: readonly string[]): Speltyp | null;   // [] ger blackjack
export function arSpeladress(varde: unknown): varde is string;
export function speladress(del: { bolag: string; spel: Speltyp; bord: string }): string;
export function lasSpeladress(sokvag: string): { bolag: string; spel: Speltyp; bord: string } | null;

// ./lobbyform (ren kod)
export type LobbySpel = { id: string; namn: string; spel: Speltyp; adress: string; sprak: 'en' | 'sv'; valuta: string;
  minMinor: number; maxMinor: number; stillbild: string | null };   // stillbild är sökvägen i det publika lagret
export type Bolagslobby = { bolag: { slug: string; namn: string }; spel: readonly LobbySpel[] };
export function provaBolagslobby(varde: unknown): Bolagslobby;   // kastar vid fel form
export function provaBolagslista(varde: unknown): readonly { slug: string; namn: string }[];

// . (servern)
export type FelKod =
  | 'saknas'            // 404, samma för okänt, fel bolag, stängt och borttaget
  | 'nekad'             // 403
  | 'inaktuell'         // 409, någon annan har ändrat
  | 'nyckel_anvand'     // 409, samma begäransnyckel med annat innehåll
  | 'scout_paus' | 'radering_paus' | 'opublicerat' | 'borttaget'   // 409
  | 'adress_upptagen' | 'fel_namn'                                 // 409
  | 'scen_ej_tilldelad' | 'scen_ej_godkand' | 'for_manga_namn' | 'ogiltigt'   // 422
  | 'lagring';          // 503
export class PubliceringsFel extends SakertFel {   // SakertFel ur grund/databas
  declare readonly kod: FelKod;
  constructor(kod: FelKod, val?: { orsak?: unknown });   // statusen följer av koden och går inte att välja
}

export type Spel = { id: string; operatorId: string; spel: Speltyp; namn: string; adress: string;
  valuta: string; lage: Spellage; pausadAv: 'scout' | 'operator' | 'erasure' | null;   // samma ord som i databasen
  version: number | null; revision: number };
export type Spellage = 'draft' | 'live' | 'paused' | 'removed';

/** Valutan är bolagets, läst under låset. adress null: en ledig adress bildas ur namnet under samma lås. */
export function skapaSpel(tx: Tx, aktor: Aktor, begaran: { operatorId: string; spel: Speltyp; namn: string;
  adress: string | null; requestId: string }): Promise<{ spel: Spel; upprepad: boolean }>;
export function bytNamn(tx: Tx, aktor: Aktor, begaran: { operatorId: string; gameId: string; namn: string;
  expectedRevision: number; requestId: string }): Promise<Spel>;

export type Granser = { forval: string; minMinor: number; maxMinor: number; sidoMaxMinor: number;
  pafyllningMinor: number; markerMinor: readonly number[] };             // hela ören, och varje tal delbart med 100
export type Tider = { insatsMs: number; beslutMs: number; ledMs: number; kortMs: number };
export type Scenprov = { sceneId: string; sceneVersion: number; godkand: boolean;
  rattighet: 'cleared' | 'unclear' | 'blocked';
  dealer: 'docka' | 'film' | 'stillbild';   // scenens dealerslag, samma ord som Scendealer.slag
  bordsform: string;                         // formen på scenens eget bord
  valtBordsform: string | null };            // formen på bordet bolaget valde. null när tableDesignId är null
/** Beviset att talen kommer ur speltypens egna tabeller. Byggs bara av provaRegler i spel/<typ>/spelbord. */
declare const regelprov: unique symbol;
export type Regelprov = { readonly [regelprov]: true; readonly spel: Speltyp; readonly sprak: 'en' | 'sv';
  readonly granser: Granser; readonly tider: Tider };
export function publiceraVersion(tx: Tx, aktor: Aktor, begaran: { operatorId: string; gameId: string;
  expectedRevision: number; regelprov: Regelprov; scenprov: Scenprov;
  backgroundId: string | null; tableDesignId: string | null;   // bolagets val. null visar scenens egen, men släpper inte ett sparat bord
  oppna?: boolean;                                             // öppnar spelet om det aldrig har varit öppet eller pausat
  requestId: string }): Promise<{ spel: Spel; version: number; upprepad: boolean }>;

export type SpelMedScen = { bolag: { id: string; slug: string; namn: string }; spel: Spel; sceneVersion: number;
  tableDesignId: string | null; ownTableDesignId: string | null };
/** Spelen vars nuvarande version visar scenen, i alla bolag, också utkast, pausade och ett avstängt bolags. Aldrig borttagna. */
export function lasSpelMedScen(tx: Tx, aktor: Aktor, sceneId: string): Promise<readonly SpelMedScen[]>;
/** Formen per bord-id i gemener. Bär varje spels ownTableDesignId ?? tableDesignId. Läses bara när dealern är film. */
export type Bordsformer = Readonly<Record<string, string>>;
/** bordBytt: scenens bord används, och bolagets eget är sparat. */
export type Foljt = { spel: Spel; version: number; bordBytt: boolean };
/** En ny spelversion per spel som använder scenen, med bolagets val kvar. */
export function foljScenen(tx: Tx, aktor: Aktor, begaran: { sceneId: string; scenprov: Scenprov;
  bordsformer: Bordsformer; requestId: string }): Promise<{ foljda: readonly Foljt[]; upprepad: boolean }>;

export function sattLage(tx: Tx, aktor: Aktor, begaran: { operatorId: string; gameId: string;
  lage: 'live' | 'paused'; expectedRevision: number; requestId: string }): Promise<Spel>;
export function bytAdress(tx: Tx, aktor: Aktor, begaran: { operatorId: string; gameId: string; adress: string;
  expectedRevision: number; requestId: string }): Promise<Spel>;

export type Tilldelning = { sceneId: string; namn: string; tilldelad: Date; aterkallad: Date | null };
export type ScenBegaran = { operatorId: string; sceneId: string; requestId: string };
/** Ett eller flera bolag i ett anrop. Bolagen låses i id-ordning, och varje bolag får sin egen journalrad. */
export function tilldelaScen(tx: Tx, aktor: Aktor, begaran: { operatorIds: readonly string[]; sceneId: string;
  requestId: string }): Promise<void>;
export function aterkallaScen(tx: Tx, aktor: Aktor, begaran: ScenBegaran): Promise<void>;
export function lasTilldelade(tx: Tx, aktor: Aktor, operatorId: string): Promise<readonly Tilldelning[]>;

export type Forkontroll = { namn: string; tillaten: boolean; kraver: readonly string[]; paverkar: readonly string[];
  tarBort: readonly string[]; behaller: readonly string[]; kvitto: string };
export function provaBorttagning(tx: Tx, aktor: Aktor, spel: { operatorId: string; gameId: string }): Promise<Forkontroll>;
export function taBortSpel(tx: Tx, aktor: Aktor, begaran: { operatorId: string; gameId: string; namn: string;
  kvitto: string; requestId: string }): Promise<void>;
/** Bolaget och alla dess spel, under samma bolagslås. Kvittot gäller bolagets och varje spels revision. Ytan öppnar transaktionen. */
export function provaBolagsborttagning(tx: Tx, aktor: ScoutAktor, operatorId: string): Promise<Forkontroll>;
export function taBortBolagMedSpel(tx: Tx, aktor: ScoutAktor, begaran: { operatorId: string; namn: string;
  kvitto: string; requestId: string }): Promise<void>;

export function lasBolagslista(db: Las): Promise<readonly { slug: string; namn: string }[]>;
export function lasBolagslobby(db: Las, slug: string): Promise<Bolagslobby>;
export function slaUppAdress(db: Las, sokvag: string):
  Promise<{ traff: 'spel'; gameId: string } | { traff: 'flyttad'; adress: string }>;   // annars 'saknas'
export type Spelversion = { gameId: string; operatorId: string; spel: Speltyp; valuta: string; version: number;
  sprak: 'en' | 'sv'; sceneId: string; sceneVersion: number;
  backgroundId: string | null; tableDesignId: string | null;   // bolagets val
  ownTableDesignId: string | null;   // bolagets eget bord när scenens används i stället. null när tableDesignId är satt
  granser: Granser; tider: Tider };
export function lasSpelstart(db: Las, gameId: string): Promise<Spelversion>;                    // spelbart nu, för bordssidan
export function lasSpelversion(db: Las, gameId: string, version: number): Promise<Spelversion>; // en fryst version, även pausat spel
/** Pekarens version oavsett läge. null: spelet finns inte eller saknar version. Bordet och tillträdet läser den.
 *  oppet: spelet är live och bolaget aktivt, samma prövning som lobbyn och spelstarten. */
export function lasAktuellVersion(db: Las, gameId: string): Promise<{ version: Spelversion; lage: Spellage; oppet: boolean } | null>;
export function lasChefensSpel(tx: Tx, aktor: Aktor): Promise<readonly { bolag: { id: string; slug: string;
  namn: string }; spel: readonly (Spel & { spelbart: boolean })[] }[]>;
/** Bolagets egen lista, också pausade spel och utkast. */
export function lasBolagetsSpel(tx: Tx, aktor: Aktor, operatorId: string): Promise<readonly (Spel & { publicerat:
  { sceneId: string; sceneVersion: number; backgroundId: string | null; tableDesignId: string | null;   // bolagets val
    ownTableDesignId: string | null;                                                                     // som i Spelversion
    sprak: 'en' | 'sv'; granser: Granser; vid: Date } | null })[]>;
```

- Ytan anropar i ordning: `provaRegler({ sprak, forval })` ur `./spelbord`, sin egen prövning av scenen (`innehall/scener`), och sedan `publiceraVersion` i samma transaktion. Ytan skickar aldrig ett belopp eller en tid.
- `publiceraVersion` prövar ändå formen (hela kronor, minst mot högst, ingen marker under minsta insatsen), och databasen gör det en gång till.
- `Regelprov` skrivs på ett enda ställe utanför proven, i `provaRegler`. Publiceringens prov får inte läsa `spel` och bygger det i en hjälpfil, `prov/hjalp.ts`.
- `lasSpelstart` kastar när spelet inte är spelbart och är till för bordssidan. Spelbordet och tillträdet läser `lasAktuellVersion`.
- **Ett bolag tas bort så här:** ytan öppnar transaktionen, `provaBolagsborttagning` visar följden och ger kvittot. `taBortBolagMedSpel` tar bolagslåset, prövar kvittot, sätter varje spel som `removed` med journalrad och anropar `taBortBolag`. Insatser som redan ligger släpps av spelbordets klocka (2.10).
- När scenen får uppmätta tider i etapp 5 får `provaRegler` dem som ett eget argument, prövat mot scenens rad. Till dess gäller `speltider()`.
- **Rättat när steget byggdes** (30 december):
  - `publiceraVersion` nekar `sidoMaxMinor` noll med `ogiltigt`. Databasen godtar noll, men steg 6 nekar det när rundan startar, och ett sådant spel hade gått att publicera men aldrig att spela.
  - `skapaSpel` nekar bolagets spel nummer 129 med `ogiltigt`. Annars kan ett bolag stänga sin egen lobby, som har taket 128 spel.
  - `tilldelaScen` nekar en tom lista, fler än 1000 bolag och en avvecklad scen.
  - `slaUppAdress` ger `saknas` också vid ett lagringsfel. Orsaken finns i felet.
  - `provaBorttagning` ger `paverkar: ['oppet']` när spelet är spelbart nu, och kvittot binder den följden. Ett kvitto som togs medan bolaget var avstängt gäller alltså inte när bolaget har öppnats igen. `provaBolagsborttagning` ger bara spelens namn: ytan visar varje spels läge ur `lasChefensSpel`.
  - `publiceraVersion` tar också en scen med filmad dealer eller stillbild (databasfil `060`). En stillbild har ingen dealer, så scenen själv räknas som den, precis som i `lasBolagsval`.
  - `publiceraVersion` prövar `dealer` i `Scenprov` mot scenens rad, under låset, och nekar med `ogiltigt` när de skiljer sig. Annars kan en filmscen få ett bord i fel form.

**Scen och bolag** (sex regler från 30 december, med regel 3 och 5 i ny lydelse efter ägarens svar samma dag):

- **Tilldelningen följer av *Lägg ut* (regel 2).** Utvecklaren trycker *Lägg ut* en gång i studions steg 5 (etapp 6) och väljer ett eller flera bolag, med Scout förvalt. Ytan anropar `tilldelaScen` med alla valda bolag. Hos Scout öppnar ytan dessutom ett spel direkt, hos andra bolag hamnar scenen i deras lista.
- **`tilldelaScen` med flera bolag är godkänt:** lås i id-ordning, en journalrad per bolag, och ett fel för ett bolag fäller hela anropet.
- **Rätten `scen.tilldela` finns i vyn Utvecklare och i vyn Chef.** Chefens lista visar tilldelningarna, tar bort dem med `aterkallaScen` och har *Lägg till* tills studions steg 5 finns (etapp 6). Utan knappen kan inget nytt bolag publicera i etapp 5. Chefens vy behåller rätten för *Lägg till* och för återkallandet.
- **Bolaget väljer dealer, bakgrund och bord var för sig (regel 3).** Scenen är förvalet: den som väljer en dealer får scenens bakgrund och bord tills valet ändras. Valen räknas ur de scener som bolaget har tilldelats. Scout godkänner inte spelet först: bolaget publicerar direkt, och Scout kan pausa.
- **Valet står i två kolumner.** `publish.game_versions` får `background_id` och `table_design_id`, som båda får vara tomma, i databasfil `032` (steg 5 del D). Tomt betyder scenens egen. `scene_id` och `scene_version` står kvar och bär dealern, rörelseschemat och placeringen. Inga nya tabeller.
- **Valet ligger i dörren.** Begäran till `publiceraVersion` har två fält som får vara `null`, `backgroundId` och `tableDesignId`. `Spelversion` och `publicerat` i `lasBolagetsSpel` har samma två, så att bordssidan och bolagets lista ser valet.
- **Dörren prövar valet under låset.** Bakgrunden och bordet ska finnas i någon scen som bolaget är tilldelat och som inte är återkallad, annars nekar `publiceraVersion` med `scen_ej_tilldelad`. Ett spel som redan använder dem får behålla dem. Dörren prövar också samma villkor för bordets form som regel 5 har för spelarens val: med filmdealer går bara bord i samma form. Dörren får veta dealerns slag och bordens form av `Scenprov` (avgjort 30 december, avsnitt 6 rad 7): `innehall/scener` gör läsningen i etapp 5, och dörren läser inte `studio.table_designs`. Dörren nekar med `ogiltigt` när `valtBordsform` saknas fast `tableDesignId` är satt, när den är satt fast `tableDesignId` är `null`, och när dealern är film och `valtBordsform` skiljer sig från `bordsform`.
- **Läsningen som räknar upp valen ligger inte här.** Dealers, bakgrunder och bord ur bolagets tilldelade scener räknas upp av en ny läsning bredvid `lasPublikScen` i `innehall/scener/lagring.ts` (etapp 5, 5.1 F7). Samma läsning tjänar *Nytt spel* (5.3) och spelets meny (5.2 PR 6b). `lasTilldelade` räknar bara upp scenerna.
- **Dörren godtar mer än läsningen erbjuder.** En bakgrund eller ett bord ur en äldre eller ogranskad version av en tilldelad scen går att publicera (regel 8 i steg 5:s plan: någon version). `lasBolagsval` visar bara det som finns i den senaste versionen med en godkänd dealer.
- **En återkallad scen stoppar bara nya val.** Publiceringen nekar ett nytt val av en dealer, en bakgrund eller ett bord som bara finns i återkallade scener. Ett spel som redan använder dem fortsätter och kan få nya versioner, till exempel ny gräns eller nytt språk. Den främmande nyckeln släpper igenom en återkallad rad, så `revoked_at` prövas i koden, under låset. Det gäller också en ny version av en återkallad scen, och scenens egen bakgrund och eget bord när valet är `null`: dealern, bakgrunden och bordet prövas var för sig. En avvecklad scen (`studio.scenes.status`) räknas som en återkallad. Följd för etapp 5: när spelets scen är återkallad eller avvecklad byggs `Scenprov` med den scenversion som spelet redan använder, inte den senaste. Annars nekas också en ny gräns med `scen_ej_tilldelad`.
- **En ändrad scen ger en ny spelversion per spel (regel 4).** När scenen får en ny version (*Lägg ut* igen) skriver samma transaktion en ny spelversion för varje spel som använder scenen: en kopia av spelets nuvarande version med den nya scenversionen. Bolagets egna val (bakgrund, bord, namn, språk och gränser) följer med oförändrade, och varje spel får en journalrad. Bolaget publicerar inte om, och ingen trycker en gång till. Bordet byter vid nästa runda, som för varje ny spelversion (steg 6, N20). Följd: ett spel kan gå från 3D till film vid nästa runda utan att bolaget har tryckt.
- **Regel 4 ändrar inga dörrar i etapp 4.** Spelversionen är fortfarande fryst och pekar på en exakt scenversion. Invariant 8 i datamodellen och raden `game_versions` ändras därför inte av regeln, och det går alltid att se vilken scenversion en runda spelades med. Koden byggs i etapp 6 tillsammans med *Lägg ut* (80 rader med prov, skattning).
- **Spelaren byter bakgrund och bord i spelets meny (regel 5),** bland det som finns i bolagets tilldelade scener. Förvalet är det bolaget valde för spelet, alltså de två kolumnerna. Dealern är bordets och byts aldrig där.
- **Det låsta är fast.** Det en låst scenversion pekar på är fast, också raderna i dess rörelseschema och i dess bakning. Databasfil `003` nekar en ny rad i ett schema eller en bakning som en scenversion redan pekar på. Den som vill utöka ett schema med fler rörelser eller klipp, eller baka fler rörelser, får en ny version av schemat eller bakningen och en ny scenversion. *Lägg ut* gör det av sig självt, ingen ser versionerna, och spelen följer med vid nästa runda. Att scheman växer är alltså inte hindrat. Samma sak gäller filmens klipp, som ett krav i etapp 5 (5.1 F6).
- **Inga versioner, id:n eller filnamn visas** för bolaget, chefen eller spelaren (regel 6). Fälten `version` och `sceneVersion` i dörren är till för ytans kod, inte för skärmen. Adressen bildas ur namnet (`adress: null`).

**Spelen följer scenen** (ändrat kontrakt i etapp 6, 6.1-F3, databasfil `033`):

| Kod | `foljScenen` | `lasSpelMedScen` |
|---|---|---|
| `nekad` 403 | Alla utom Scout i vyn Utvecklare | Alla utom Scout (`spel.lasa_alla`, båda vyerna) |
| `saknas` 404 | Okänd scen, eller ett id med fel form | Samma |
| `ogiltigt` 422 | Fel form, `valtBordsform` satt, en annan scen i beviset, fel slag | – |
| `scen_ej_godkand` 422 | Inte godkänd, spärrad eller okänt scennummer | – |
| `inaktuell` 409 | Ett bolag vars lås anroparen inte har tagit, ett bord utan form i `bordsformer`, eller ett spel med ett högre scennummer. Ytan läser om och försöker en gång till | – |
| `nyckel_anvand` 409 | Samma nyckel med ett annat scennummer, eller med en annan scen när något av spelen har haft båda scenerna | – |
| `lagring` 503 | Fel i koden | För stort svar |

- `publiceraVersion` får ett nytt fall av `nekad`: Scout med `oppna` i ett annat bolag än sitt eget, vilket läge spelet än har och också när det inte finns. De andra koderna är oförändrade.
- **`oppna` öppnar bara ett utkast.** Rätten är `spel.publicera`. Ett pausat, öppet eller borttaget spel får samma svar som utan `oppna`, och `spel.lage` i svaret säger hur det blev. Samma nyckel igen öppnar aldrig något.
- **Det sparade bordet** står i `own_table_design_id`. Kräver filmen en annan form än bolagets bord används scenens, och bolagets kommer tillbaka när formen passar igen. Publicerar bolaget samma scen med `tableDesignId: null` ligger det kvar: null betyder *inget nytt val*, och bolagets bord kan komma tillbaka vid nästa utläggning. Bara ett bord som väljs med id, också scenens eget, eller en annan scen tömmer det. Scenens bord valt med id är sedan bolagets val och följer inte med när scenen byter bord.
- **`foljScenen` prövar beviset men inte tilldelningen.** Ett spel som använder scenen följer med också när den är återkallad eller avvecklad, och i ett avstängt bolag. Spelets läge ändras inte.
- **Samma nyckel i `foljScenen`** ger samma spel och versioner och skriver inget nytt. En begäran som inte gav något spel en ny version lämnar inget spår: skickas den igen prövas den som ny. En nyckel hör till en scen. Används den för en annan scen med andra spel räknas det som en ny begäran.
- **Låsen:** bolagen i id-ordning, sedan dealern, sist aktörens konto (avsnitt 3.3). Dealerlåset byggs i 5.1 PR 5a. *Lägg ut* tar det ensamt efter bolagens lås och före scenversionen, alltså före `foljScenen`.
- **Anroparen låser alla bolag eller inget.** *Lägg ut* låser bolagen med `lasBolagEnsam`, tar dealerlåset, läser om `lasSpelMedScen` och börjar om i en ny transaktion om ett bolag har tillkommit. Har transaktionen redan ett bolags eller ett kontos lås men inte alla som behövs svarar `foljScenen` `inaktuell` i stället för att ta ett lås i fel ordning.
- **`lasSpelMedScen` läses i en läsande transaktion, eller efter bolagens lås.** Den tar inga bolagslås men läser om aktören, och det låser kontot i en skrivande transaktion.

### 2.10 `@scout/grund-spelbord` (steg 6)

```ts
// ./portar (ren kod)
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
export type Lagesunderlag = { rad: Bordsrad; medlemmar: readonly Medlem[];
  konto: { available: Oren; currency: Valuta; pausedUntil: number | null } | null };
export interface Bordslasning extends Planbokslasning {
  lagesunderlag(bordId: string, spelarId: string | null): Promise<Lagesunderlag | null>; // ett ögonblick: insatserna och pengarna hör ihop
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

// . (servern)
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
  vidFel?: (h: { kod: Korningskod; bordId: string | null; fel: unknown }) => void;   // fel skrivs aldrig ut till en klient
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

**Klockan och ett stängt spel.** `oppet` är falskt när spelet är pausat eller borttaget, eller när spelets bolag är avstängt eller borttaget.

| Händelse | Öppet | Stängt |
|---|---|---|
| `window.close` | Som i dag | Alla insatser släpps, ingen runda börjar, en rad i kedjan. Ingenting dras. |
| `round.next` | Som i dag | Läggs inte ut. Nästa fönster öppnas när spelet öppnas igen. |
| `round.settle`, `turn.autostand`, `insurance.timeout` | Som i dag | Som i dag: en dragen runda spelas och betalas alltid klart. |

- Provet är N29 i steg 6: fyra sätt att stänga, med öppet fönster och lagd insats.
- Läget läses i samma enhet som händelsen. En paus som sparas i samma ögonblick kan släppa igenom en runda till, tills bolagslåset kommer i steg 8.
- Fönstrets händelse får ett eget `tickId` när spelet är stängt, så att en tidigare avvisad händelse inte hindrar att insatserna släpps.

**Fel i en runda som är dragen.** I `round.settle`, `turn.autostand` och `insurance.timeout` är varje fel ett driftfel, utom `WalletDenied` i försäkringen, som blir `blocked`. Allt rullas tillbaka, inget utfall skrivs, bordet syns i bordshälsan, `vidFel` larmar, och händelsen försöks igen med vila från 250 millisekunder till 30 sekunder. `rejected` finns bara kvar för `window.close` och platsernas händelser, där spelaren själv kan ta tillbaka sin insats. I den gamla koden skrevs `rejected` också på en avräkning, och då lades den aldrig ut igen: rundan låste sig och ingen fick betalt.

Tillägg ur stegets första körning, planens avsnitt 3.6. Rad 1 upphörde i den andra körningen.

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

### 2.11 `@scout/spel-blackjack/spelbord` (steg 6, ren kod)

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

// kontrakt/skoredovisning.ts. Kärnan har redan en typ som heter Skobevis.
export type Skoredovisning = { status: 'open' | 'verified' | 'incomplete' | 'failed'; skoId: string; commitment: string;
  oppnad: number; stangd: number | null; proof?: unknown;                         // proof bara när status är verified
  sparning: { status: 'verified'; references: readonly { roomId: string; shoeId: string; roundId: string; configVersion: number }[] }
    | { status: 'unavailable' | 'failed'; reason: string } };
```

### 2.12 `@scout/grund-ingress` (steg 7)

```ts
export type Ingress = Readonly<{ publikAdress: string; spelserverAdress: string; hemlighet: string }>;
/** variabel är namnet på det som saknas eller är fel, aldrig värdet. */
export class IngressFel extends Error { readonly kod: 'ingress_saknas' | 'ingress_ogiltig'; readonly variabel: string }

/** null när ingen av de tre är satt. Kastar IngressFel när några men inte alla är satta eller när något är fel. */
export function lasIngress(miljo: Readonly<Record<string, string | undefined>>): Ingress | null;
/**
 * Som lasIngress, men båda adresserna ska vara http på den egna datorn, med var sin port. Anropas bara när INGRESS_LAGE är
 * exakt lokalt. Kastar ingress_ogiltig för INGRESS_LAGE när miljön har ett tecken på molnet. Tillagd i etapp 5 (5.2, förarbetet).
 */
export function lasLokalIngress(miljo: Readonly<Record<string, string | undefined>>): Ingress | null;

export function arBordsId(varde: unknown): varde is string;
/** Bordets id ur exakt /shared-room/<uuid>, annars null: ingen fråga, kodning eller avslutande snedstreck. */
export function bordUrVag(rav: unknown): string | null;

export type Signerad = 'kommando' | 'skobevis' | 'anslutning';
export function signeradVag(metod: string, rav: string): Signerad | null;

/** Tar bort varje inkommet x-scout-*, x-forwarded-*, forwarded och x-vercel-*, och signerar. */
export function signera(huvuden: Headers, ingress: Ingress): Headers;

type Inkommet = Readonly<{ method?: string; url?: string; headers: IncomingHttpHeaders; rawHeaders: readonly string[] }>;
export type Provning =
  | Readonly<{ ok: true; slag: 'halsa' | 'version' }>
  | Readonly<{ ok: true; slag: Signerad; huvuden: Readonly<Record<string, string>> }>   // tvättade, med publik värd
  | Readonly<{ ok: false; status: 405 | 421 }>;
export function provaIngress(fraga: Inkommet, ingress: Ingress): Provning;

export const ANSLUTNINGSHUVUD: 'x-scout-anslutning';   // v1.<process>.<anslutning>, bara från spelserverns 101
export function lasAnslutningshuvud(rawHeaders: readonly string[]): string | null;   // kastar vid dubbelt eller trasigt
```

- `signera` och `provaIngress` tar båda bort `x-vercel-*`, där en inloggning till molnet kan ligga. `x-real-ip` tas inte bort.
- Hela kakan skickas vidare. Webben väljer därför ut sina egna kakor före `signera` (etapp 5).

### 2.13 Tjänsterna (steg 7)

```ts
// @scout/tjanster-spelserver
export type Bindning = Readonly<{ aktor: SpelarAktor; bolagId: string; bordId: string; spelId: string }>;   // bolagId är spelets bolag

export function skapaSpelserver(beroenden: {
  ingress: Ingress; pool: Databaspool; slump: RandomPort; klocka: { nu(): number };
  commit: string | null; karnsumma: string | null; logga?: (handelse: { slag: string } & Record<string, string | number | boolean | null>) => void;
}): { server: http.Server; starta(): Promise<void>; halsa(): Halsa; stang(): Promise<void> };

export type Halsa = { lever: boolean; klar: boolean; commit: string | null; coreSha: string | null };

// typer.ts och spellista.ts, bara inne i paketet
export type Speltyp = Readonly<{
  slag: 'blackjack';
  tolkaKommando: typeof tolkaKommando; synligtSvar: typeof synligtSvar; synligtLage: typeof synligtLage;
  synligPresentation: typeof synligPresentation; felkoder: typeof FELKODER; internaKoder: typeof INTERNA_KODER;
  skapaKoordinator: typeof skapaKoordinator; oversattPresentation: typeof oversattPresentation; provaSkobevis: typeof provaSkobevis;
}>;
export function speltyp(slag: string): Speltyp;      // okänt slag kastar

// miljo.ts och startkontroll.ts
export class StartFel extends Error { readonly kod: string; readonly variabel?: string }

// @scout/tjanster-realtidskanal
export function skapaRealtidskanal(beroenden: {
  miljo: Readonly<Record<string, string | undefined>>; commit: string | null;
  WebSocket?: typeof import('ws').WebSocket; brygga?: { closeTimeoutMs?: number };
}): http.Server;                                  // server.close() tömmer öppna bryggor
```

### 2.14 Där två planer sa olika

Planen i sista kolumnen är rättad.

| # | Sak | Planerna sa | Valt | Skäl | Rättad |
|---:|---|---|---|---|---|
| 1 | Transaktionen | `iTransaktion`, `deladTransaktion`, avbrott som argument | `transaktion(pool, arbete, val?)` | Finns i kod. Nästlat arbete delar redan klient och förgiftar. | 3–7 |
| 2 | Databasfel | `databasfel(fel).kod === 'unik'` med `sparr` | `saktDatabasfel(fel)` med `kod: 'konflikt'` och `regel` | Finns i kod | 3, 4, 5, 6 |
| 3 | Fel till användaren | En egen `Error` per paket, olika fält | Alla ärver `SakertFel` med `kod` och `status` | En enda regel i `svar.ts` och i kanalen, i stället för en lista över klasser | 3, 4, 5 |
| 4 | Namnet `KontoFel` | Både steg 3 och steg 4 | Steg 3:s heter `SpelarkontoFel` | Registreringen möter båda i samma anrop | 3 |
| 5 | Slumpen | `Slump`, `skapaSlump()` | `RandomPort`, `secureRandom()` | Finns i kod | 6, 7 |
| 6 | Vem som skapar bordets rad | Steg 7: spelservern vid första anslutningen. Steg 6: databasen. | En trigger i `040` när spelet får sin första version | Bordets adress måste gå att slå upp innan någon ansluter, och webben får inte skriva i `play` | 7 |
| 7 | Tillträdets läsning av spelet | `lasSpelstart`, som saknade spel och valuta | `lasAktuellVersion` med version och läge | Ett pausat spel ska ge rätt skäl, inte ett kast. Bordet behöver samma läsning för att avräkna under en paus. | 5, 6, 7 |
| 8 | Sessionen under lås | Steg 7 skickade ett sessions-id, steg 4 hela aktören | `provaUnderLas(tx, aktor, { avbryt? })` | Epok, roll och utgång ska jämföras med första läsningen | 7 |
| 9 | `behorig` | Med och utan `commandId` | Med `commandId`, och `authority: { bindning, avbryt }` | Loggen ska kunna peka på kommandot. Bindningen bär både aktör och bord, så att `behorig` kan neka ett annat bord. Lagret tittar aldrig i `authority`. | 6, 7 |
| 10 | Uppgraderingen | `skyddad` svarar med `Response`, men 101 går inte i en `Response` | 204 betyder släpp in, `anslutning.ts` gör handslaget | Node kastar RangeError på status 101 (provat) | 7 |
| 11 | Plånbokens felklasser för speltypen | Steg 6 behövde en ren dörr som steg 3 inte hade | `@scout/grund-planbok/regler` | Koordinatorn är ren kod och får inte dra in SQL | 3, 6 |
| 12 | Spelarens drag | `Handling` ur `handlingar.ts` | `Atgard` ur `lage.ts` | Finns i kod. `Handling` är dealerns ord i etapp 5. | 6 |
| 13 | Rundans typ | `Rundvy` skrevs om i steg 6 | Steg 2:s `Rundvy` och `Spelvy` | En typ, en plats | 6 |
| 14 | Skobevisets typ | `Skobevis` i steg 6, som kärnan redan har | `Skoredovisning` i `kontrakt/skoredovisning.ts` | Två typer med samma namn i samma paket. Ytan behöver också läsa den. | 6, 7 |
| 15 | Kommandots typ | `Kommando` i steg 7, som kärnan redan har | `Bordskommando`, skriven i steg 6 | Koordinatorn tar emot den ett steg före kanalen | 6, 7 |
| 16 | Utkorgens tabeller | `play.table_outbox`, `table_delivery`, `table_presentation_receiver` | `play.presentation_outbox`, `presentation_delivery`, `presentation_receiver` | Finns i grundschemat | 6 |
| 17 | `041` och `050` | Reserver för spärrar och läsrätt | Utgår | Allt finns i grundschemat och rollfilen | 6, 7 |
| 18 | `032` | Ett skydd av filraden | Skyddet utgår. Numret bär bolagets val av bakgrund och bord (2.9). | Rollerna får bara ändra två kolumner på filraden | 5 |
| 19 | Pausens tredje ord | `radering` | `erasure` | Databasens ord. Felkoden heter fortfarande `radering_paus`. | 5 |
| 20 | Bolagets fält | `status` och `arScout` mot `lage` och `hus` | `lage` och `hus` | Steg 4 äger typen | 7 |
| 21 | Spelarens reservationer i listan | Steg 3 lovade `reserverat`, rollen `webb` får inte läsa det | Fältet utgår | Målbilden nämner bara saldo, ledger och avräkning | 3 |
| 22 | Skobevisets rättighet | Steg 7: Scouts administratör. Steg 4 hade ingen rätt. | Rätten `skobevis.lasa` i vyn Chef | En matris för alla rätter. Avgjort 29 december: bolaget läser beviset för sina egna bord genom ytan `operator`, i etapp 5 (5.3 PR 7). | 4, 7 |
| 23 | Publiceringens prov | De behövde en inloggad aktör men får inte läsa konton | `provaktor` i `@scout/prov-fixtur/aktor` | `prov/` ligger utanför lagren | 4, 5 |
| 24 | Ordningen i `main` | Steg 6: "steg 4 blockerar inte" | Steg 4 före publiceringen, som är före steg 6 | Publiceringen behöver `grund/bolag` | 6 |
| 25 | `laser` för tjänsterna | Steg 7 skrev `laser: ["spel/blackjack"]` | Bara `laser_aldrig` | Raden hade krävt klienten som beroende så snart den finns i etapp 5 | 7 |
| 26 | Bolagslåset | Steg 5 sa att det globala låset finns kvar i publiceringen, steg 4 att det inte gör det | Publicering, bolag och konton körs utan globalt lås | Förvalet i `transaktion()`. Annars döljs fel i de nya låsen. | 5 |

### 2.15 Ändrat efter kritiken

Numren är kritikens. Alla 33 med svar står i `slut.json`.

| Fynd | Förut | Nu | Rättad |
|---|---|---|---|
| P1 | Läsdörrarna för pengar tog bara ett id, och `null` gav alla bolag | De tar ett `Lasbevis` | 3, 4 |
| P2 | Ett fel i avräkningen låste rundan för alltid | Driftfel som försöks igen | 3, 6 |
| P3 | Ett ändrat förval i koden stoppade redan publicerade spel | `regler` prövar form, bara `provaRegler` hör till dagens förval | 6 |
| P4 | Ytan skickade in gränser och påfyllning som fria tal | `Regelprov`, och `provaRegler` hämtar talen själv | 5, 6 |
| P5 | Klockan drog insatser på ett pausat spel och hos ett avstängt bolag | Insatserna släpps, ingen ny runda | 5, 6 |
| P6 | Ingen tog provet att ett fel i slumpen rullar tillbaka databasen | N28 i steg 6 | 6 |
| P7 | Ingen tog det globala låset | Lagret tar det alltid, till steg 8 | 3, 6, 7 |
| P8 | `behorig` jämförde inte spelare och bord | Fyra utskrivna nej | 7 |
| P9 | Kvittot gick att läsa före behörigheten | `Kommandoenhet` och `Klockenhet` | 3, 6 |
| P10, bygge-12 | Ett borttaget bolag lämnade öppna spel | `taBortBolagMedSpel` med kvitto | 4, 5 |
| P12, bygge-14 | Två vägar kunde låsa fast varandra | Aktören delat först, målet ensamt sist | 3, 4 |
| P13 | Webben kunde importera pengakoden | Regeln `dorrar` i `granser.json` | 3, 6 |
| bygge-02 | Händelserna krävde ett nummer som vyn saknade | `Bordsvy` | 6 |
| bygge-03 | En tung fil lästes inne i en transaktion | Fem steg | 5 |

**Avvisat: P14.** Kritiken sa att en reservation kan byta spelare, bord eller slag utan att databasen säger nej, eftersom `spelserver` får `UPDATE` på hela raden. Det stämmer inte. Triggern `wallet_reservation_guard` nekar varje sådant byte ("Reservationens identitet är fast"), och steg 1 har provet i `schema-planbok.test.ts`. Rollfilen ändras inte. Bara ordvalet i `plan-3.md` är rättat.

## 3. Anropen över paketgränserna

Reglerna: ett lager läser bara nedåt. Mellan två mappar i samma lager krävs en rad i `granser.json`. Bara `grund/` och `innehall/*/lagring.ts` har SQL. En tabell läses bara av ägaren och de läsare som står i filen.

### 3.1 Vem anropar vem

| Den som anropar | Anropar | Tillåtet genom |
|---|---|---|
| `grund/slump` | Ingen | – |
| `grund/ingress` | Ingen | `laser_aldrig: grund/databas` |
| `grund/planbok` | `grund-databas`, också `kravLasbevis` | `grund/*` får läsa `grund/databas` |
| `grund/planbok/prov` | `grund-konton`: hela registreringen | `far_lasa`, och utvecklingsberoende |
| `grund/konton`, `grund/bolag` | `grund-databas/utfarda`: `utfardaLasbevis` | Regeln `dorrar`: bara de två |
| `grund/konton` | `grund-databas` | Som ovan |
| `grund/bolag` | `grund-konton`: `Aktor`, `lasOmAktor`, `kravOmlast`, `hittaKonto`, `skapaInbjudet`, `valjMedLank`, `kontonamn`, typen `Journalskrivare` | `laser: grund/konton` |
| `grund/filer` | `grund-databas` | Som ovan |
| `grund/publicering` | `grund-bolag`: `lasBolagEnsam`, `kravBehorighet`, `skrivJournal`, `Aktor`; `./slug`: `arBolagsslug`; `./borttagning`: `taBortBolag` | `laser: grund/bolag` |
| `grund/publicering` | Tabellerna `identity.operators`, `studio.scenes`, `studio.scene_versions` och vyn `studio.scene_files` | Läsare i `tabeller` |
| `grund/spelbord` | `grund-planbok`: `oppnaPlanbok`, `lasPlanbok`, `taSpelarlas` | `laser: grund/planbok` |
| `grund/spelbord` | `grund-publicering`: `lasSpelversion`, `lasAktuellVersion` | `laser: grund/publicering` |
| `grund/spelbord` | `grund-slump/kvitto`: `digest`, `RandomPort` | `laser: grund/slump` |
| `spel/blackjack/karna` | `grund-slump/kvitto` | Neråt |
| `spel/blackjack/spelbord` | `grund-spelbord/portar`, `grund-planbok/regler`, `grund-slump/kvitto`; `grund-publicering` bara typer | Neråt. Alla tre är rena. |
| `tjanster/spelserver` | `spel-blackjack` (bara i `spellista.ts`), `grund-spelbord`, `grund-konton/kanal`, `grund-bolag`, `grund-publicering`, `grund-planbok`, `grund-slump`, `grund-ingress`, `grund-databas` | Neråt |
| `tjanster/realtidskanal` | `grund-ingress` | Neråt; allt annat i `laser_aldrig` |
| `ytor/*` (etapp 5) | `grund-konton`, `grund-bolag`, `grund-publicering`, `grund-planbok/konto` och `/rapport`, `grund-spelbord/uppslag`, `grund-ingress` (`signera`), `grund-filer`, `spel-blackjack/kontrakt/*` och `/spelbord` på servern | Neråt. Regeln `dorrar` håller dem borta från plånbokens och spelbordets huvuddörrar, `aldrig_i_webblasaren` håller serverns dörrar borta från webbläsaren. |
| `prov/fixtur`, `prov/hand` | Allt de behöver | `prov/` ligger utanför lagren |

### 3.2 Anrop som hade gått åt fel håll

| Behovet | Varför det inte går | Löst så |
|---|---|---|
| Registreringen i konton ska skapa en spelare | Konton får inte läsa plånboken | Ytan skickar in `skapaSpelare` som argument (`SkapaSpelare`) |
| Ett Scoutkonto ska ge en journalrad | Konton får inte läsa bolag | `Journalskrivare` är ett obligatoriskt argument |
| Den som väljer lösenord ska aktiveras i sitt bolag | Konton får inte läsa bolag | `valjMedLank` tar en funktion. Ytan anropar `valjLosenord` i `grund/bolag`, som skickar in den. |
| Tillträdet behöver spel, spelare och bolag | Bolag får inte läsa publicering eller plånbok | `provaSpelartilltrade` tar emot data, spelservern läser |
| Spelbordet ska pröva sessionen före kvittot | Spelbordet får inte läsa konton eller bolag | `behorig` skickas in av spelservern |
| Körningen ska starta koordinatorn och översätta utkorgen | `grund` får aldrig läsa `spel` | `skapaKoordinator` och `oversatt` skickas in |
| Publiceringen ska skapa bordet | Publiceringen får inte läsa spelbordet | Triggern i `040` |
| Publiceringen ska kräva en godkänd scen | `grund` får inte läsa `innehall` | `Scenprov` är ett obligatoriskt argument och jämförs med tilldelningen under låset |
| Publiceringen behöver gränser och tider | `grund` får inte läsa `spel` | `Regelprov` är ett obligatoriskt argument. Bara `provaRegler` bygger det, ur `kontrakt/`. |
| Klockan ska veta om spelet och bolaget är öppna | Spelbordet får inte läsa bolag | `oppet` i `lasAktuellVersion` |
| Ett borttaget bolag ska ta med sig sina spel | Bolag får inte läsa publiceringen | `taBortBolagMedSpel` ligger i publiceringen och anropar `grund-bolag/borttagning` |
| Plånbokens läsningar ska veta att någon har prövat rätten | Plånboken får inte läsa bolag eller konton | `Lasbevis` ligger i `grund/databas` |
| Lobbyn ska visa stillbilden | Publiceringen får inte läsa filer | Vyn `studio.scene_files` |
| Koordinatorn behöver plånbokens felklasser | `./` i plånboken drar in SQL | `./regler` |
| Ytan ska läsa skobevisets svar | Ytorna får aldrig läsa `tjanster` | Typen och prövningen ligger i `kontrakt/skoredovisning.ts` |

### 3.3 Lås

Låsen tas alltid i den här ordningen. En transaktion som inte behöver ett steg hoppar över det.

| Ordning | Lås | Hur | Tas av |
|---:|---|---|---|
| 1 | Globalt, `spel` sedan `studio` | `globalaLas` i `transaktion()` | Bara lagret i `grund/spelbord`, alltid, i kommando och klocka, till steg 8:s sista PR |
| 2 | Bolag | Transaktionslås, klass 1, ensamt eller delat | Bolag, publicering. Kommandon tar det delat först i steg 8. |
| 3 | Scouts konton | Transaktionslås, klass 2 | Konton |
| 4 | Bord, sorterade på id | `FOR NO KEY UPDATE` på raden | Spelbordet |
| 5 | Spelare, sorterade på id | `FOR NO KEY UPDATE` i `taSpelarlas` | Plånboken, åt spelbordet; `set_player_status`; plånbokens två triggrar |
| 6 | Revisionskedjan | Transaktionslås, klass 3 | Spelbordet, till steg 8 |
| 7 | Eget konto, sedan egen session | Kontot: transaktionslås, klass 8, sedan `FOR SHARE` på raden. Sessionen: `FOR SHARE` | `provaUnderLas`, `lasOmAktor` |
| 8 | Målkonto, medlemsrad | Kontot: transaktionslås, klass 8, ensamt, sedan `FOR NO KEY UPDATE`. Medlemsraden: `FOR NO KEY UPDATE` | Konton, bolag. `set_player_status` tar bara raden |
| 9 | Filernas rader i `studio.assets`, sorterade på id | `FOR SHARE` på raden i `lasFilerForPekare`. Inget transaktionslås, så ingen klass | Lagringen i `innehall/bord`, `innehall/bakgrunder` och `innehall/scener`, innan raden som pekar på filen skrivs. En radering ändrar samma rad och väntar, och raderingen i etapp 6 söker efter pekare först när den har ändrat raden |
| 10 | Rörelseschemats version, sedan bakningens, sedan filmdealerns | Transaktionslås, klass 5, 6 och 7, delat för en ny rad och ensamt för scenversionen, som tar dem i den ordningen och bara för det scenen har. Tas av triggrarna i databasfil `003` och `060`. Ett nytt filmklipp tar först klass 9 på var och en av sina filer | Scheman, bakningar, filmklipp och scener. Bolagslåset (klass 1) tas innan scenversionen skrivs, aldrig efter |

- **`FOR NO KEY UPDATE` på bord och spelare** stoppar två samtidiga ändringar men inte en ny rad som pekar dit. Med `FOR UPDATE` hade en spelares första närvarorad väntat på en hel runda.
- **`set_player_status`** tar spelaren, sedan aktörens konto delat och sist spelarens konto ensamt. Det är samma ordning som när lösenordet byts, så att samma administratör kan göra båda samtidigt. Rutten anropar `lasOmAktor` före funktionen, så att kontots lås tas före kontots rad. Efteråt kan spärren och en utloggning från samma konto låsa varandra (mätt 30 december: 409 i sex varv av sex). Spärren tar alltså aktörens konto (ordning 7) före spelaren (ordning 5). Det är det enda undantaget från ordningen, och ofarligt så länge spelbordets kommandon bara har spelare som aktör.
- **Kontots lås (klass 8)** tas före kontots rad, delat eller ensamt som raden. Radlås köar inte i ordning: ett nytt delat går före den som väntar på det ensamma, och då kunde en session hålla sin egen utloggning borta (mätt 30 december: 15 sekunder och 503 med åtta kommandon igång, 17 ms med låset). Inloggningen tar det delat, som ett kommando.
- **Transaktionslåsens klasser** delas ut av ledaren, som databasfilernas nummer: 1 bolag, 2 Scouts konton, 3 revisionskedjan, 4 utkorgens mottagare, 5 och 6 databasfil `003`, 7 filmdealerns version och 9 en fil i ett filmklipp (båda databasfil `060`, etapp 5 F6) och 8 kontot. Nästa lediga är 10.
- Utkorgens mottagare har klass 4, per bord och i en egen transaktion. Bort i steg 8.
- `create_player` låser bolagets rad delat i stället för klass 1. Det räcker, eftersom en avstängning ändrar samma rad.
- Ett bolag som stängs samtidigt som ett kommando kan hinna få igenom just det kommandot, tills steg 8. Provet i steg 7 visar det som gäller då: det påbörjade kommandot går klart, nästa nekas. Steg 8 ändrar förväntan när bolagslåset kommer. Inget prov skrivs avslaget.
- Så länge det globala låset finns kvar döljer det att ett finare lås saknas. Proven av lås i steg 6 körs därför både med och utan det (`globaltLas: false`).

## 4. Det som saknades, och vem som tar det

| Vad | Behövs av | Tas av |
|---|---|---|
| `Tx` med läge, `Las`, `SakertFel` | Alla | Steg 1, avsnitt 6. Gjort i bygget. |
| `Lasbevis`, `kravLasbevis`, `./utfarda` | Steg 3 del C, steg 4 | Samma som ovan |
| Regeln `dorrar` i `granser.json` och `verktyg/granser.ts`, med ett nekat prov per rad | Steg 3, 4, 6 | Ledaren, i steg 3:s öppning |
| `Regelprov` | Steg 6, etapp 5 | Steg 5, del C (typen). Steg 6, del D (`provaRegler`). |
| S3:s databashalva: slumpen kastar mitt i en runda | – | Steg 6, del E (N28), mottaget från steg 2 |
| Förarbete före `skyddad`:s transaktion | Den första uppladdningen | Etapp 5, steg 1. De tre gamla fallen (`studio-admin-api` rad 285, 302, 316) följer med. |
| `PROVLOSENORD` och `INLOGGNING` i fixturens dörr, bord för pausat och borttaget spel | Steg 4, 5, 6, 7 | Steg 1, avsnitt 6 |
| `spelgranser(niva)` och `speltider()` | Steg 5:s prov, etapp 5 | Steg 2, avsnitt 6. Gjort i bygget. |
| `provaktor` | Steg 5, 6, 7 | Steg 4, del A |
| Minneslagret `./bordslager` | Steg 6 | Steg 6, del A, först av allt |
| `lasAktuellVersion` med `oppet`, valuta och spel i `Spelversion` | Steg 6, 7 | Steg 5, del F |
| Bolagets val av bakgrund och bord: kolumnerna i `032`, fälten i `publiceraVersion` och i `Spelversion` (2.9) | *Nytt spel* och spelets meny i etapp 5 | Steg 5, del D. Läsningen ut i del F. |
| `@scout/grund-planbok/regler` | Steg 6 | Steg 3, öppningen |
| Rätten `skobevis.lasa` | Steg 7 | Steg 4, del B |
| `Bordskommando`, `Bordslage`, `Skoredovisning` som typer | Steg 7 del A | Steg 6, del 0 |
| En scen med `lead_ms` och `card_ms` för den hela handen | Steg 7, steg 8 | Steg 7, del F, inlagd som rollen `studio` i `prov/hand`. `innehall/scener` finns först i etapp 5. |
| Beroendet `ws` 8.23.4 | Steg 7 | Inne på `main`, i en egen PR. Planens 8.22.0 har en känd sårbarhet. |
| Beroendet `@vercel/blob` 2.8.0 | Riktig fillagring | En egen PR efter steg 5. Lagringsplatserna har ägarens ja (29 december) och skapas när PR:en behöver dem; ledaren säger till då. |
| `test/storage/database-roles.mjs:370` (webbens och studions rättigheter till konton) | – | Steg 4, del A |
| `test/storage/database-roles.mjs:445` (en hel runda som `spelserver`) | – | Steg 6, del E |
| `test/storage/database-roles.mjs:481` (publicering som tjänst) | – | Steg 5, del D |
| `test/storage/database-roles.mjs:766` (matrisen är exakt det koden använder) | – | Steg 7, del E |
| `test/rooms/studio-game-commands.mjs:97` (nytt lösenord åt en spelare) | – | Steg 4, del C |

**Beställt av etapp 5, taget in nu**

| Beställning | Tas av | Vad |
|---|---|---|
| B1 | Steg 5 | `LobbySpel.valuta` |
| B2, B6 | Steg 7 | `FELKODER` och `Stangningsskal` i `kontrakt/kommandon.ts` |
| B3 | Steg 6 | `split`, `double`, `insurance` och `peek` i `Handelse` |
| B4 | Steg 6 | `handNr` i läget och i händelserna |
| B5 | Steg 6 och 7 | `me.lastSettlement` med `insats` och `ater`, och rundan i `hands` och `dealer` |
| D1, D2, D3 | Steg 5 | `lasBolagetsSpel`, `bytNamn`, `adress: null` |
| D4, D6 | Steg 3 | `aktiva`, `varavScout`, `aktivaSpelare`, `spelarIds`, `antalSpelare` |
| D5, D7 | Steg 4 | `kontonamn` öppen för ytor, `sokSpelare`, nytt brev för en öppen inbjudan |
| D8 | Steg 6 och 7 | `lasBordForSpel(db, spelId, nr = 1)`. Det räcker, eftersom ett spel har ett bord. `Skoredovisning` i kontraktet. |
| S1, S2 | Steg 5 | `filmklipp` i `Slag`. `Filpost.store` med `public`, och `publikAdress(sokvag, vard)`. |
| S3 | Steg 6 | `Atgard` i stället för `Handling` |
| S4 | Etapp 5 | Provet av provtalen är omskrivet där, i 5.1 F8 (#1393). Inget görs i etapp 4. |

## 5. Byggordningen

| Omgång | Vad | Väntar på |
|---|---|---|
| Inne | Steg 1, steg 2 och steg 7 del 0a, B (`grund/ingress`) och C (`realtidskanal`), med `verktyg/utrullning.ts` | På `main` |
| A | Steg 3 hela. Steg 4 konton (del 0, A, B, C). Steg 5 filer (del A, B). | På `main` (#1364, #1359 och #1356) |
| B | Steg 4 bolag (del D, E). Steg 5 publicering (del C, D, E, F): koden kan skrivas så snart steg 4 del 0 finns, proven väntar på bolag. | Steg 4 konton |
| B, vid sidan av | Steg 6 del 0, minneslagret, C, D och F mot minneslagret. De blir inte klara här: fallen som läser SQL, spelversionen eller bordshälsan ligger i del E. | Steg 2 inne. Steg 3:s öppning och typerna `Spelversion` och `Regelprov`. |
| C | Steg 6 del A mot PostgreSQL, B, E, och F:s prov mot databasen | Steg 3 och steg 5 publicering inne. Steg 4 för `provaktor`, bara i proven. |
| C, vid sidan av | Steg 7 del A | Steg 6 del 0 |
| D | Steg 7 del 0b, D, E, F | Steg 6 inne, steg 4 hela |

**In i `main`:** inne är steg 7 del 0a, B och C, steg 1, steg 2, 5 filer, 4 konton, steg 3 och 4 bolag, i den ordningen. Kvar, i den här ordningen: 5 publicering, 6, resten av 7, 8.

- Steg 3 och 4 möts bara i provet av registreringen. Den som går in sist tar provet.
- Steg 7 går in i flera PR:er. Del 0 är delad: **0a** är paketen och raderna för `grund/ingress` och `tjanster/realtidskanal`. Den är inne, tillsammans med del B och C. **0b** är `tjanster/spelserver` och `prov/hand`. Dess typer kommer ur steg 4, 5 och 6, så den går in efter steg 6.
- `040` ändrar vad en publicering gör. Publiceringens egna prov körs om i steg 6:s PR.

### Filer som flera steg rör

Regel: bara ledaren ändrar filerna i tabellen, ett steg i taget, i samma ordning som stegen går in i `main`. En del som behöver en ändring skriver raderna i sin rapport.

- **I del 0** går det in som kan stå utan databas: paketens filer, dörrarna, `mappar`, `rena`, `dorrar` och `aldrig_i_webblasaren`.
- **I samma commit som SQL-filen** går det in som databasen måste stämma med: rollfilens rader, `MATRIS` och `FUNKTIONER`, och tabellens rad i `granser.json`. Ledaren gör den när delen lämnar sin SQL. Tidigare går det inte: en rätt på en funktion som inte finns fäller hela rollfilen.
- **I samma ändring** skriver steg 3 och 6 sina funktioner i `MED_AGARENS_RATT`, och steg 5 sina nycklar utan index i `UTAN_INDEX`, med nyckelns namn, till exempel `upload_permits_person_id_fkey`. Båda listorna står i `schema-baslinje.test.ts`.

| Fil | Vem skriver vad |
|---|---|
| `granser.json` | Ledaren, enligt regeln ovan. Hela ändringen står nedan. |
| `package-lock.json` | Aldrig för hand och aldrig sammanslagen. Vid krock: ta `main`:s fil och kör `npm install`. |
| `grund/databas/roller/03-rattigheter.sql`, `matris.ts` | Varje steg under sin egen rubrik. Alltid båda filerna i samma commit. Ett nytt undantag från de hårda gränserna i `roller-matris.test.ts` är ett beslut för ledaren, inte en rättning av provet. Startkrediten till en ny spelare skapas av en databasfunktion och behöver inget undantag. |
| `grund/databas/schema/001-baslinje.sql` | Bara ledaren. Får ändras fram till etapp 7. |
| `grund/databas/schema/003` | Inne på `main` (#1361, punkt 17 i avsnitt 6) |
| `grund/databas/schema/010`–`059` | Bara steget som äger numret |
| `prov/fixtur/package.json` | Steg 1 skapar `.`, steg 2 `./slump`. Steg 4 del 0: `./aktor` med beroendet `@scout/grund-konton`. Steg 6 del 0: `./bordslager` med `@scout/grund-planbok` och `@scout/grund-spelbord`. |
| `prov/fixtur/{id,innehall}.ts` | Bara steg 1. Senare tillägg går genom ledaren, eftersom alla prov delar raderna. |
| `spel/blackjack/package.json`, `prov/dorr.test.ts` | Steg 2, sedan steg 6 del 0. Alltid samma commit. |
| `kontrakt/lage.ts` | Steg 2, steg 6 del 0 (typerna), steg 7 del A (`synligtLage`) |
| `kontrakt/kommandon.ts`, `skoredovisning.ts` | Steg 6 del 0 (typerna), steg 7 del A (resten) |
| `kontrakt/handelser.ts` | Steg 6 del C, steg 7 del A (`synligPresentation`) |
| `kontrakt/granser.ts`, `tider.ts` | Steg 2 |
| `kontrakt/ateranslutning.ts` | Steg 6 del 0 |
| `grund/bolag/index.ts`, `package.json` | Steg 4, sedan en rad i steg 7 |
| `grund/planbok/package.json` | Steg 3, sedan ett utvecklingsberoende i steg 4 |
| `verktyg/form.ts` | Steg 4 del 0 (rutter måste importera ur konton), sedan steg 7. Ledaren lägger i en egen PR till regeln att de två installationerna på Vercel, tjänsterna `webb` och `realtidskanal` i `vercel.json`, har samma `installCommand`. |
| `verktyg/granser.ts` | Steg 3:s öppning (regeln `dorrar`), sedan steg 7 |
| `verktyg/prov.ts` | Steg 1 |
| `.github/workflows/ci.yml`, `verktyg/ci.test.ts` | Steg 1 (jobbet `databas`), sedan steg 7 (jobbet `spelserver`) |

I steg 7 skriver del E `ci.yml`, `granser.ts` och `form.ts` själv. Den är ensam om dem då, eftersom steg 3 till 6 är inne.

### `granser.json`, hela ändringen

| Steg | `mappar` | `tabeller` | `rena` | `aldrig_i_webblasaren` | `vantar` |
|---|---|---|---|---|---|
| 1 | `grund/planbok`: `laser` blir `far_lasa` för `grund/konton` | Alla ägare. Inga läsare på `identity.accounts`, `play.players`, `play.wallet_reservations`, `publish.games`, `publish.game_versions`. `studio.scenes` får läsaren `grund/publicering`. | – | – | – |
| 2 | Slumpens källa spärras, se nedan | – | – | – | `spel/blackjack/spelbord`, `spel/blackjack/klient` in |
| 3 | – | – | `grund/planbok/regler.ts` | Finns: `grund/planbok` | – |
| 4 | – | – | `grund/konton/regler.ts`, `grund/bolag/slug.ts`, `grund/bolag/behorighet.ts` | `grund/konton/index.ts`, `grund/konton/kanal.ts`, `grund/bolag/index.ts`, `grund/bolag/borttagning.ts` | – |
| 5 | – | `studio.upload_permits`, ägare `grund/filer` | `grund/filer/format.ts`, `grund/publicering/adress.ts`, `grund/publicering/lobbyform.ts` | `grund/filer/{index,lager,register,tillstand,publikt}.ts`, `grund/publicering/index.ts`, `grund/publicering/lagring` | – |
| 6 | – | – | `grund/spelbord/portar.ts`, `spel/*/spelbord` | Finns | `spel/blackjack/spelbord` ut |
| 7 | `grund/ingress`, `tjanster/realtidskanal`, `tjanster/spelserver`: bara `laser_aldrig` | – | – | `grund/ingress` | – |

- Raden för `grund/planbok` måste in före steg 4. Med `laser` kräver grinden beroendet så fort `grund/konton` finns, och då blir hela trädet rött.
- **Steg 2 spärrar slumpens källa.** `grund/slump/kalla.ts` och `generator.ts` står i `laser_aldrig` för ytor, visning, innehåll, `spel/*/spelbord` och `grund/spelbord`. `tjanster/*` nekas `generator.ts`. `tjanster/realtidskanal` och `tjanster/dealerworker` nekas `kalla.ts`. Den nya nyckeln `utan_egen_slump` gäller `spel/*/spelbord`, `grund/spelbord` och `tjanster/spelserver`.
- **Steg 7:s rad för `tjanster/realtidskanal` ersätter steg 2:s.** Den nekar hela `grund/slump` och täcker därmed `kalla.ts`. Raden för `tjanster/dealerworker` är kvar. Ingen nyckel får stå två gånger i `mappar`, för JSON tar tyst den sista. Tappas ett förbud mot slumpens källa blir provet i `granser.test.ts` rött.
- En ny tjänst utöver de tre får läsa `kalla.ts` tills den har en egen rad, eftersom `tjanster/*` bara nekar `generator.ts`. Raden läggs till när tjänsten skapas.
- Webbläsaren når konton, bolag, filer och publicering bara genom de rena dörrarna. `grund/planbok` är spärrad i sin helhet, också `./regler`.
- I steg 7 går raderna för `grund/ingress` och `tjanster/realtidskanal` in med del 0a, och raden för `tjanster/spelserver` med 0b.

**Den nya nyckeln `dorrar`.** I dag säger filen vem som får läsa vilken mapp, inte vilken dörr. En yta kan därför importera `oppnaPlanbok`, och det märks först när databasen säger nej. Regeln: en fil i listan får bara importeras av mapparna till höger, av den egna mappen och av `prov/`. Alla andra filer stoppas redan av paketets `exports`. Den läggs in i steg 3:s öppning, med ett nekat prov per rad. En rad vars fil inte finns ännu är tillåten, som i `vantar`.

| Dörr | Läses bara av |
|---|---|
| `grund/planbok/index.ts` | `grund/spelbord`, `tjanster/spelserver` |
| `grund/planbok/bocker.ts` | Prov, och driftkontrollen i etapp 7 |
| `grund/databas/utfarda.ts` | `grund/konton`, `grund/bolag` |
| `grund/bolag/borttagning.ts` | `grund/publicering` |
| `grund/spelbord/index.ts` | `tjanster/spelserver` |
| `grund/konton/kanal.ts` | `tjanster/spelserver` |

## 6. Tillbaka till steg 1 och steg 2

Punkt 1 till 16 i steg 1 och alla fyra i steg 2 är gjorda och ligger på `main`. Kvittona är `steg-1/in.json`, `steg-1/in-provning.json` och `steg-2/in.json`. Punkt 11 gjordes annorlunda än texten sa och är rättad här. Punkt 17 är ny efter den externa granskningen 30 december och är inne (#1361).

### Steg 1

| # | Ändring | Var | Om den inte görs |
|---:|---|---|---|
| 1 | `export interface Tx extends Fragare { readonly lage: 'skriv' \| 'las' }` och `export type Las = Fragare`. `transaktion()` ger ett `Tx`. | `typer.ts`, `transaktion.ts`, `index.ts` | En funktion som tar lås går att anropa med en pool. Låset släpps då direkt och inget säger ifrån. Reserv: båda som andra namn på `Fragare`. |
| 2 | `export class SakertFel extends Error` med `kod` och `status`, och `Lagringsfel extends SakertFel` | `fel.ts`, `index.ts` | Fyra paket hittar på var sin form, och kanalen behöver en lista över klasser |
| 3 | `granser.json` enligt raden för steg 1 ovan | `granser.json` | Trädet blir rött när steg 4 skapar `grund/konton` |
| 4 | `spelserver` får inte `INSERT` på `play.tables` | `03-rattigheter.sql` rad 124, `matris.ts` | Spelservern kan skapa bord förbi triggern |
| 5 | `studio.assets.store` får också värdet `public`. `repo` är kvar, för riggen. | `001-baslinje.sql` rad 136 | Stillbilden i lobbyn går inte att registrera |
| 6 | Bordets `state` i fixturen är JSON-värdet `null`, inte `{}`. Bord också för det pausade och det borttagna spelet (`ID.bord.pausat`, `ID.bord.borttaget`). `PROVLOSENORD` och `INLOGGNING` ut i dörren. | `prov/fixtur/{innehall,id,typer,index}.ts` | Koordinatorn skulle läsa `{}` som ett trasigt tillstånd. Värdet skickas som texten `null`, annars blir det SQL:s NULL och raden nekas. Utan dörren går inloggningen i steg 4 inte att prova mot fixturen. |
| 7 | Proven räknar tabellerna mot `granser.json`, inte mot talen 49 och 47 | `schema-baslinje.test.ts` rad 79 och 93 | Proven faller när `031` kommer |
| 8 | Ändringen i `verktyg/prov.ts` och jobbet `databas` i samma PR som provdatabasen | `verktyg/prov.ts`, `ci.yml` | Varje provfil startar sitt eget kluster, och proven av lås körs aldrig i CI |
| 9 | Målbilden: 49 tabeller i steg 1 och 50 med `upload_permits`, bordets rad som fjärde funktion med ägarens rätt, och första Scoutkontot som sjätte, bara för installationen (den femte är äldre spelversioner i bruk, etapp 6) | `MALBILD.md` avsnitt 7, `datamodell.md` | Bygget och målbilden säger olika. Bara text. |
| 10 | `Lasbevis`, `Lasomfang` och `kravLasbevis` i `.`, och `utfardaLasbevis` i den egna dörren `./utfarda` (2.1), med prov: ett påhittat bevis, ett bevis ur en annan transaktion och fel rätt nekas | `lasbevis.ts`, `utfarda.ts`, `package.json` | Pengarna får läsdörrar utan prövning (P1) |
| 11 | Installationens prov använder hela den riktiga serien som grund, och nummer från 900 för påhittade filer. `installera()` kör alltid den riktiga rollfilen, så med bara 001–009 faller proven när `010` finns. Funktionsproven jämför med `FUNKTIONER` och med den namngivna listan `MED_AGARENS_RATT`. Den och `UTAN_INDEX` utökas av steget som lägger till en funktion eller en tabell. | `installera.test.ts`, `roller-matris.test.ts`, `schema-baslinje.test.ts` | Steg 3 blir rött av steg 1:s egna prov så fort `010` finns (bygge-01) |
| 12 | Två spärrar på `publish.game_versions`: minsta, högsta, sidinsats, påfyllning och varje marker delbara med 100, och ingen marker under minsta insatsen. Texten står under tabellen. | `001-baslinje.sql`, `publish.game_versions` | En marker på 150 ören går att spara, och då blir halva insatsen inte hela ören (bygge-07) |
| 13 | `studio` får läsa `locale` på `identity.accounts`, som `spelserver`. Provet av omläsningen körs med `webb`, `studio` och `spelserver`. | `03-rattigheter.sql`, `matris.ts` | Studion kan varken logga in eller publicera (bygge-09) |
| 14 | `FOR NO KEY UPDATE` i stället för `FOR UPDATE` på spelarens rad | `001-baslinje.sql` rad 973, 980, 1023 och 1026 | En ny närvarorad väntar på en hel runda (bygge-15) |
| 15 | `studio.assets.kind` tar bara de åtta orden i `Slag` (2.8). Fixturen byter: `rig` till `rigg`, `dealer_source` och `dealer_play` till `dockor`, `motion` och `motion_bake` till `rorelser`, `background` till `bakgrunder`, `chair` till `bord`, `still` till `scener`. | `001-baslinje.sql` rad 135, `prov/fixtur/innehall.ts` | `lasFil` ger värden som typen inte har (bygge-16) |
| 16 | Kolumnen `light` på `studio.scene_versions` utgår. Ljuset står bara på bakgrunden, i `studio.backgrounds.light`. Fixturens rader och proven som nämner kolumnen följer med. | `001-baslinje.sql`, `prov/fixtur/innehall.ts` | Ljuset står på två ställen och kan säga olika |
| 17 | En ny rad nekas i ett rörelseschema eller en bakning som en scenversion redan pekar på. Den som vill utöka får en ny version av schemat eller bakningen och en ny scenversion (2.9). Reglerna heter `scene_locks_schedule`, `scene_locks_bake` och `scene_lock_read_committed` (#1361). | Databasfil `003` | En låst scen kan ändras i efterhand, genom att rörelser eller bakningar läggs till i samma version |

Punkt 12, provad i PGlite mot båda nivåerna i fixturen (godtas) och fyra trasiga versioner (nekas):

```sql
CONSTRAINT game_versions_whole CHECK (min_minor % 100 = 0 AND max_minor % 100 = 0 AND side_max_minor % 100 = 0
  AND refill_minor % 100 = 0 AND chips_minor::text ~ '^[{][0-9]+00(,[0-9]+00)*[}]$'),
CONSTRAINT game_versions_smallest_chip CHECK (min_minor <= ALL (chips_minor))
```

Punkt 16 gick in med steg 1. Punkt 17 är inne (#1361).

### Steg 2

| # | Ändring | Var | Om den inte görs |
|---:|---|---|---|
| 1 | `prov/fixtur/package.json` slås ihop med steg 1:s: dörrarna `.` och `./slump`, beroenden från båda, version `0.0.0` | När steg 2 går in efter steg 1 | Den som går in sist skriver över den andras dörr |
| 2 | `spelgranser(niva)` i `granser.ts` och `speltider()` i `tider.ts`, med ett prov | `kontrakt/` | Omräkningen till ören skrivs på flera ställen. Faktor hundra fel i en gräns är den dyraste sortens fel här. |
| 3 | Kommentaren "Omräkningen till minor görs där spelversionen skrivs, i steg 5" stryks | `kontrakt/granser.ts` | Den skickar nästa byggare till `grund`, som inte får läsa `spel` |
| 4 | `prov/dorr.test.ts` behåller listan `KONTRAKT` men säger i en kommentar att steg 6 lägger till fyra kontraktsfiler och `./spelbord`. Det andra provet nekar bara kärnan. | `prov/dorr.test.ts` | Steg 6 tror att provet ska vara kvar som det är |

### Det ledaren måste göra

| # | Vad | När |
|---:|---|---|
| 1 | Databasfil `003` (punkt 17) | Inne (#1361) |
| 2 | Säga till ägaren före spelserverns första utrullning. Ja:et till Render (30 december) täcker tjänsten, dess miljövariabler och den första utrullningen som en åtgärd. Senare ändringar kräver ett nytt ja. Fillagringens två platser har hans ja (29 december): de skapas när `@vercel/blob` behöver dem, och ledaren säger till då. Nya miljövariabler i Vercel kräver fortfarande hans ja. | Före `@vercel/blob` och före steg 8 |
| 3 | **Skobeviset för bolaget.** Avgjort 29 december: bolaget läser skobeviset för sina egna bord genom ytan `operator` i `Kanalkrav`. Det byggs i etapp 5 (5.3 PR 7), med ett prov att ett annat bolags bord nekas. Etapp 4 bygger rutten för chefen. | Avgjort |
| 4 | **Påfyllningen.** Avgjort 29 december: etapp 4 behåller dagens regel (N31). Spelaren får nya demokronor med varje nytt kommando, utan gräns på antalet. Beloppet är låst till nivån (P4), och en spärrad eller pausad spelare nekas. En gräns på antalet tas upp med ägaren när bordet går att spela. | Avgjort |
| 5 | Kontrollera avsnitt 7: varje nummer i skyddsnätet har en ägare | Före varje stegs merge |
| 6 | **`spelserver` och `publish.game_addresses`.** På `main` har `spelserver` ingen rätt på tabellen: adressen är webbens sak, och `roller-matris.test.ts` låser det. Ingen plan för steg 3 till 7 läser adressen. Avgjort 30 december: läser steg 6 adressen läggs rätten till, med skälet i matrisen. | I steg 6, bara om adressen läses |
| 7 | **Hur publiceringens dörr får veta dealerns slag och bordets form** (2.9). Sedan databasfil `060` står slaget i scenens rad (`dealer_kind`), och dörren prövar beviset mot den. Bordets form läser den inte, för `grund/publicering` läser inte `studio.table_designs`. Avgjort 30 december: `Scenprov` bär det dörren behöver (`dealer`, `bordsform` och `valtBordsform`, se 2.9), och `innehall/scener` gör läsningen i etapp 5. Ytans prövning bygger `Scenprov`, och ett prov i etapp 5 visar att fälten kommer ur scenens rader och inte ur begäran. | Avgjort |
| 8 | Rubriken för steg 7 i `03-rattigheter.sql` och `matris.ts` nämner 050 till 059. Numren används inte. Stryk dem ur rubriken. | När det passar |

## 7. Skyddsnätets nummer

Alla 64 nummer ur `malbild/skyddsnat.md`. Varje nummer har en ägare. "Också" är prov som visar samma sak på ett annat ställe. Filerna slutar på `.test.ts`.

| Nr | Ägare | Prov | Också |
|---|---|---|---|
| R1 | Steg 2 | `spel/blackjack/prov/regler` | Steg 6 `lasning`, steg 7 `kommandon` |
| R2 | Steg 2 | `regler`, `delning` | – |
| R3 | Steg 2 | `sidoinsatser` | – |
| R4 | Steg 2 | `regler` | – |
| R5 | Steg 2 | `slumprundor` | Steg 6 `bocker-databas` |
| R6 | Steg 2 | `npm run granser` på repot, enligt steg 2:s plan | – |
| R7 | Steg 6 | `granser`: `provaRegler` hämtar talen själv | Steg 5 `publicera`: utan `Regelprov` går det inte |
| S1 | Steg 2 | `grund/slump/prov/slump`, `stickprov` | – |
| S2 | Steg 2 | `grund/slump/prov/kalla` | – |
| S3 | Steg 6 | `slump-databas` (N28): databasens halva | Steg 2 `slump-i-spelet`: kärnans halva |
| S4 | Steg 6 | `skobevis`, `skobevis-databas` | Steg 2 `regler`: åtagandet i kärnan |
| S5 | Steg 6 | `grund/spelbord/prov/kedja`, `sparrar` | – |
| S6 | Steg 6 | `handelser` (N12) | Steg 7 `lage`, `delat-bord` |
| P1 | Steg 6 | `grund/spelbord/prov/lagerkontrakt`, `bord-databas` | Steg 3 `avrakning` |
| P2 | Steg 3 | `planbok`, `sparrar` | – |
| P3 | Steg 3 | `planbok`, `samtidigt` | Steg 6 `bord-databas` (N23) |
| P4 | Steg 3 | `belopp`, `nekat` | Steg 6 `granser` (N17), baslinjens spärr |
| P5 | Steg 6 | `bord-databas` (N24), `nekat` (N15), `stangt-spel-databas` (N29) | Steg 3 `avrakning` |
| P6 | Steg 6 | `visning-stoppar-aldrig` (N10) | Steg 7 `kommandotjanst` |
| P7 | Steg 3 | `historik`, `ekonomi`, `rapport-nekas` | – |
| D1 | Steg 6 | `delad-transaktion`, `lagerkontrakt` (N32) | – |
| D2 | Steg 6 | `bord-databas` | Steg 7 `kommando-databas` |
| D3 | Steg 6 | `behorighet`, `lagerkontrakt` (N4) | Steg 7 `tilltrade`, `kommandotjanst` |
| D4 | Steg 7 | `overlapp` | – |
| D5 | Steg 6 | `mottagare-databas` | Steg 7 `kommandotjanst` |
| D6 | Steg 6 | `spelversion-databas` (N20, N30) | – |
| D7 | Steg 6 | `spelarhandlingar` | – |
| D8 | Steg 6 | `fullt-bord` | – |
| D9 | Steg 7 | `lage`, `bordskanal`: serverns del | Klientens del i etapp 5, steg 2 |
| D10, D11 | Etapp 5, steg 2 | Väntar: de gäller klienten, som inte finns i etapp 4 | – |
| D12 | Etapp 5, steg 2 | Väntar: frågan i klienten | Steg 6 `spelarhandlingar`: servern respekterar pausen |
| D13 | Steg 7 | `anslutning`, `handslag`, `vagval` | – |
| D14 | Steg 7 | `brygga` | – |
| D15 | Steg 7 | `avstangning` | – |
| I1 | Steg 4 | `konton/prov/session`, `aktor` | – |
| I2 | Steg 4 | `kaka`, `session` | Steg 7 `behorighet` |
| I3 | Steg 4 | `forsok`, `inloggning` | – |
| I4 | Steg 4 | `konto`, `registrering` | Baslinjens nyckel |
| I5 | Steg 4 | `lank`, `mejl` | `bolag/prov/aktivering` |
| I6 | Steg 4 | `begaran` | Steg 7 `ursprung` |
| I7 | Steg 4 | `registrering` | Returadressen i etapp 5, steg 2 |
| I8 | Steg 3 | `konto`: omspelning krediterar inte igen | Signerade kommandon från Scout utgår. Webben använder databasfunktionen. |
| B1 | Steg 4 | `bolag/prov/matris`, `behorighet` | Steg 5 `behorighet` |
| B2 | Steg 4 | `samtidigt`, `team` | – |
| B3 | Steg 4 | `bolag`, `samtidigt` | Steg 5 `samtidigt` |
| B4 | Steg 4 | `journal` | Steg 5 `publicera` |
| B5 | Steg 4 | `konton/prov/roller` | – |
| B6 | Steg 3 | `konto` | – |
| O1 | Steg 4 | `bolag/prov/krav`: en tabell över varje läsväg och skrivväg | Steg 3 `rapport-nekas`, steg 5 `behorighet` |
| O2 | Steg 7 | `spelartilltrade`, `tilltrade` | Steg 6 `bocker-databas` (N22) |
| O3 | Steg 1 | `schema-planbok` | Steg 3 `konto` |
| O4 | Steg 5 | `lobby` | – |
| O5 | Steg 5 | `uppslag`, `lobby` | – |
| O6 | Steg 3 | `ekonomi` | – |
| O7 | Steg 1 | `roller-nekas` | Steg 7: matrisen mot det koden använder |
| U1, U2, U4 | Steg 5 | `publicera`, `tilldelning` | – |
| U3 | Steg 5 | `skapa`, `samtidigt` | – |
| U5, U6 | Steg 5 | `lage`, `publicera`, `behorighet` | – |
| U7 | Steg 5 | `borttagning`, för spel och för bolag | Steg 6 `stangt-spel-databas` (N29): insatser som redan låg |
| U8 | Steg 5 | `grund/filer/prov/lager`, `cache`, `aterprov` | Behörigheten prövas i ytans rutt i etapp 5 |
