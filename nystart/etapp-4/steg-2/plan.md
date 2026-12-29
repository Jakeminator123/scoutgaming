# Etapp 4, steg 2: slump och spelkärna

Planen säger vad steget levererar, vem som bygger vad och vilka dörrar senare steg får räkna med. Gamla sökvägar gäller arbetskopian `facit-09a3002b`. Nya sökvägar gäller det här repot.

Läget i korthet:

- 24 rader ur flyttlistan, 4 delar efter en förberedelse, inga nya beroenden, inga tabeller.
- Alla 82 körningar med fasta frön bärs över som exakta prov.
- Signaturerna i avsnitt 3 är typkontrollerade tillsammans med TypeScript 7.0.2, som deklarationer.
- Tre saker till är provkörda, så att byggaren slipper gissa:

| Provkört | Utfall |
|---|---|
| Fuzz genom kärnans `step` i stället för solobordet, frö 20260822, 1, 3 och 7 | Samma avtryck, antal kommandon, satsat och tillbaka som facit. För 20260822 och 3 är också hela räkneraden lika (`doubles … rejects`) |
| Självtestet med `int(0, 37)` i stället för `rouletteSpin`, alla 20 frön | Samma avtryck som facit, 20 av 20 |
| Typprofilen för ren kod med TypeScript 7.0.2 | Grön på ren kod. Fäller `process`, `fetch`, `setTimeout`, `Buffer`, `document`, `console`, `structuredClone`, `node:fs` och import av `kalla.ts` |

**Ett avsteg från uppdragets ordalydelse.** Uppdraget säger att varje mapp på andra nivån är ett paket `@scout/<lager>-<mapp>`. För spel betyder det att `spel/blackjack` är ett enda paket, `@scout/spel-blackjack`, med `kontrakt`, `karna`, `spelbord` och `prov` inuti. Bara `spel/blackjack/klient` blir ett eget paket, i etapp 5. Så säger målbilden avsnitt 2, `workspaces` i rotens `package.json` och `verktyg/form.ts`.

## 1. Vad steget levererar

### `grund/slump` (`@scout/grund-slump`)

| Fil | Innehåll |
|---|---|
| `package.json` | Dörren: `./kvitto`, `./kalla` och `./generator` |
| `LAS-MIG.md` | Källa, skalning, kvitto, kedja och labbets körning av NIST STS och Dieharder |
| `kvitto.ts` | Ren kod: kvitton, kedja, journalens prövning, `journaledDraw` och alla typer för slumpen |
| `generator.ts` | Den enda filen som drar spelutfall: `createRng`, `MAX_RANGE` och spärren i produktion. Läses bara av `kalla.ts`, labbets verktyg och prov |
| `kalla.ts` | Porten i drift: `secureRandom` |
| `stickprov.ts` | Labbets verktyg: rå ström till fil och självtest. Står inte i dörren |
| `prov/slump.test.ts` | Generatorns 15 fall |
| `prov/stickprov.test.ts` | Labbverktygets 5 fall |
| `prov/kalla.test.ts` | Spärren i produktion och porten i `kalla.ts` |
| `prov/facit.test.ts`, `prov/facit.json` | Självtestets 20 frön |

### `prov/fixtur` (`@scout/prov-fixtur`)

| Fil | Innehåll |
|---|---|
| `package.json`, `LAS-MIG.md` | Dörren `./slump`. Steg 1 skapar samma två filer, se avsnitt 9 |
| `slump.ts` | Förutsägbara slumpportar för prov |
| `slump.test.ts` | Portarnas egna prov. `verktyg/prov.ts` kräver en provfil under `prov/` |

### `spel` och `spel/blackjack` (`@scout/spel-blackjack`)

| Fil | Innehåll |
|---|---|
| `spel/LAS-MIG.md` | Mallen för nästa speltyp |
| `spel/blackjack/package.json` | Dörren: de fyra kontraktsfilerna |
| `spel/blackjack/LAS-MIG.md` | Vad mappen gör, reglerna i ord och hur man lägger till en regel |
| `spel/blackjack/tsconfig.ren.json`, `node-crypto.d.ts` | Typprofilen för `karna` och `kontrakt`, utan typer för Node och webbläsare |
| `kontrakt/lage.ts` | Typer för kort, hand, skovy, rundvy och spelvy |
| `kontrakt/granser.ts` | Insatsnivåerna och prövningen av spelets val |
| `kontrakt/gransnivaer.ts` | Nivåernas namn och text, lästa ur `granser.ts` |
| `kontrakt/tider.ts` | Bordets tider, med provtal för `leadMs` och `cardMs` |
| `karna/sko.ts` | Skons regler och reserven mellan rundor |
| `karna/runda.ts` | Handens och rundans regler |
| `karna/skobevis.ts` | Skons bevis och omräkning |
| `karna/regler.ts` | `newGame`, `step` och `publicView` |
| `prov/…` | Se avsnitt 4 |

`kontrakt/kommandon.ts` och `kontrakt/handelser.ts` kommer i steg 6 och 7, när koordinatorn och kanalen ger dem ett innehåll. `kontrakt/handlingar.ts` kommer i etapp 5 steg 1, eftersom listan beror på standard-1.

## 2. Flyttlistan rad för rad

Delarna heter `slump`, `kontrakt`, `karna` och `facit`. Varje rad har exakt en del.

| Nr | Gammal fil | Ny fil | Sätt | Del |
|---|---|---|---|---|
| 1 | `packages/game-rng/index.d.mts` | typerna in i `grund/slump/kvitto.ts` och `kalla.ts` | flytta | slump |
| 2 | `packages/game-rng/index.mjs` | `grund/slump/kvitto.ts` (kvitton, kedja, `verifyJournal`) och `kalla.ts` (`createRng`, `MAX_RANGE`) | flytta | slump |
| 3 | `tools/rng-sample.mjs` | `grund/slump/stickprov.ts` | bind om | slump |
| 4 | `services/game/games/secure-random.mjs` | `kvitto.ts` (`journaledDraw`, `RandomPortError`, `rngReceipt`) och `kalla.ts` (`secureRandom`, spärren på rad 42) | flytta | slump |
| 5 | `docs/games/RNG.md` | `grund/slump/LAS-MIG.md` | skriv om | slump |
| 6 | `test/games/rng/game-rng.mjs` | `grund/slump/prov/slump.test.ts` | flytta | slump |
| 7 | `test/games/rng/rng-sample.mjs` | `grund/slump/prov/stickprov.test.ts` | flytta | slump |
| 8 | `test/fixtures/blackjack/deterministic-random.mjs` | `prov/fixtur/slump.ts` (`deterministicRandom`) och `spel/blackjack/prov/full-sko.ts` (`capacityShoeFixture`, rad 41) | flytta | slump |
| 9 | `test/fixtures/game-random.mjs` | `prov/fixtur/slump.ts` | flytta | slump |
| 10 | `services/game/games/blackjack/core.mjs` | `spel/blackjack/karna/regler.ts` | flytta | karna |
| 11 | `services/game/games/blackjack/round.mjs` | `spel/blackjack/karna/runda.ts` | flytta | karna |
| 12 | `packages/shared/blackjack-shoe-rules.mjs` | `spel/blackjack/karna/sko.ts` | flytta | karna |
| 13 | `services/game/games/blackjack/shoe-proof.mjs` | `spel/blackjack/karna/skobevis.ts`; `digest` (rad 9) finns i `kvitto.ts` | flytta | karna |
| 14 | `apps/admin/lib/rooms/room-limit-profiles.d.mts` | typen in i `spel/blackjack/kontrakt/gransnivaer.ts` | flytta | kontrakt |
| 15 | `apps/admin/lib/rooms/room-limit-profiles.mjs` | `spel/blackjack/kontrakt/gransnivaer.ts` | flytta | kontrakt |
| 16 | `packages/presentation/contracts/room-game-config.mjs` | `spel/blackjack/kontrakt/granser.ts` och `tider.ts`, bara rad 1–14 | bind om | kontrakt |
| 17 | `test/blackjack/blackjack-core.mjs` | `spel/blackjack/prov/regler.test.ts` | flytta | karna |
| 18 | `test/blackjack/blackjack-sidebets.mjs` | `spel/blackjack/prov/sidoinsatser.test.ts` | flytta | karna |
| 19 | `test/blackjack/fuzz-blackjack.mjs` | `spel/blackjack/prov/slumprundor.ts` och `slumprundor.test.ts` | bind om | facit |
| 20 | `test/blackjack/split-rules.mjs` | `spel/blackjack/prov/delning.ts` och `delning.test.ts` | bind om | facit |
| 21 | `test/fixtures/blackjack/behavior.mjs` | `spel/blackjack/prov/beteende.ts` | flytta | karna |
| 22 | `test/fixtures/blackjack/regression.json` | `spel/blackjack/prov/regression.json` | flytta | karna |
| 23 | `test/fixtures/blackjack/reserve-policy.json` | `spel/blackjack/prov/skoreserv.json` | flytta | karna |
| 24 | `test/games/rng-integration.mjs` | `spel/blackjack/prov/slump-i-spelet.test.ts` | bind om | karna |

### Bitar som hör till ett annat steg

| Rad | Bit | Steg | Varför |
|---|---|---|---|
| 16 | `validateRoomGameDrafts` (från rad 15) | 5 | Utkast och revision hör till publiceringen |
| 24 | Fall 6 (rad 148): kvittot i revisionskedjan, aldrig i den öppna utkorgen | 6 | Koordinatorn och kedjan finns inte än |
| 24 | Fall 7 (rad 169) och roulettebitarna i fall 2, 3 och 10 | stryks | Roulette byggs inte nu |
| 10 | Den del av S3 som rullar tillbaka databasen | 6 | Steget har ingen databas. Kärnans del provas här, se avsnitt 4 |

### Ändringar som är tillåtna i en flyttad rad

- **Rad 2 och 3:** `rouletteSpin` stryks ur `GameRng`, ur `RngOperation` och ur självtestet. I självtestet byts den mot `rng.int(0, 37)` på samma plats och med samma antal, `n(37000)`. Då dras samma ord och proven efter den ger samma tal.
- **Rad 3:** `git rev-parse HEAD:packages/game-rng` blir `HEAD:grund/slump`, och hänvisningen går till mappens `LAS-MIG.md`. Testa `import.meta.main` i stället för `process.argv[1]`.
- **Rad 4:** `kvitto.ts` får inte läsa `process.env`, eftersom kärnan importerar den. Spärren flyttar till `createRng` i `kalla.ts` och kastar samma fel, `RandomPortError('Deterministic game-rng modes are refused in production')`. Den kastar när `random.rng()` anropas inne i `journaledDraw`, så kärnan svarar fortfarande `INVALID_INPUT`.
- **Rad 10:** `BlackjackCoreError`, koderna, meddelandena och ordningen på fält och händelser är orörda.
- **Rad 13:** nycklarnas ordning i `material` och i `openProof` är en del av beviset. Ändra den inte. Raden `digest` skrivs av delen `slump`, eftersom den äger `kvitto.ts`. Beteendet provas av `karna` genom de gamla bevisen i `regression.json`.
- **Rad 17:** fall 10 läser `secureRandom` ur `@scout/grund-slump/kalla` och fixturen ur `@scout/prov-fixtur/slump`.
- **Rad 22:** fältet `source` innehåller ett personnamn. Skriv `"facit ur den gamla spelkärnan, commit 5aa7ed1"`. Provet läser inte fältet. Allt annat är orört.
- **Överallt:** personnamn i kommentarer, provnamn och aktörsnamn stryks. Exporterade namn, fältnamn, felkoder, felmeddelanden och namnen på kontrollerna i `verifyShoe` behålls på engelska. Kommentarer skrivs på svenska.

## 3. Dörrarna

Importer mellan paket skrivs utan filslut: `import { digest } from '@scout/grund-slump/kvitto'`. Importer inom ett paket är relativa och har `.ts`.

### `@scout/grund-slump/kvitto`

Ren kod. Enda import är `{ createHash }` ur `node:crypto`. Får läsas av kärnan.

```ts
export const RNG_VERSION = 'game-rng/1';
export type RngMode = 'secure' | 'seeded' | 'replay';
export type RngOperation = 'int' | 'float' | 'shuffle' | 'draw';
export type JsonValue = null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

export type RngIdentity = { readonly rngVersion: 'game-rng/1'; readonly mode: RngMode; readonly seedHash?: string };
export type RngJournalEntry = RngIdentity & {
  readonly sequence: number;
  readonly op: RngOperation;
  readonly min?: number;
  readonly max?: number;
  readonly size?: number;
  readonly count?: number;
  readonly words: number;
  readonly rejections: number;
  readonly outcome: JsonValue;
  readonly receipt: string;
  readonly chain: string;
  readonly samples?: readonly number[];
};
/** Det som får stå bredvid ett hemligt utfall: allt utom utfallet och orden. */
export type RngReceipt = Omit<RngJournalEntry, 'outcome' | 'samples'>;
export type RngProof = RngIdentity & {
  readonly operations: number; readonly words: number; readonly rejections: number; readonly receipt: string;
};

export type GameRng = {
  readonly mode: RngMode;
  int(minInclusive: number, maxExclusive: number): number;
  float(): number;
  shuffle<T>(items: readonly T[]): T[];
  drawWithoutReplacement<T>(items: readonly T[], count: number): T[];
  fillUint32(target: Uint32Array): Uint32Array;
  proof(): RngProof;
};
export type RngSettings = { journal?: ((entry: RngJournalEntry) => void) | null; recordSamples?: boolean };
/** Slumpen som skickas in i spelkärnan. I drift: secureRandom() ur kalla.ts. */
export type RandomPort = {
  rng(settings?: RngSettings): GameRng; nonce(): string; uuid(): string;
  /** Släpper fram lägena seeded och replay. Sätts bara av prov, aldrig av porten i drift. */
  readonly allowDeterministic?: true;
};

export type JournalVerification = {
  readonly verified: boolean; readonly entries: number; readonly receipt: string | null; readonly problems: readonly string[];
};
export type JournaledDraw<T> = { result: T; entry: RngJournalEntry & { readonly samples: readonly number[] } };

export class RandomPortError extends Error {}
export function canonicalJson(value: unknown): string;
export function receiptOf(op: string, outcome: unknown): string;
export function genesisOf(mode: RngMode, seedHash?: string | null): string;
export function chainOf(previous: string, receipt: string): string;
export function verifyJournal(entries: readonly RngJournalEntry[]): JournalVerification;
/** sha256 av JSON.stringify(value). Nycklarnas ordning räknas. Läses av skobeviset här och av revisionskedjan i steg 6. */
export function digest(value: unknown): string;
/** Kör exakt en dragning på en ny generator och kräver ett kvitto som går att räkna om. */
export function journaledDraw<T>(random: RandomPort, operation: (rng: GameRng) => T): JournaledDraw<T>;
export function rngReceipt(entry: RngJournalEntry): RngReceipt;
```

`canonicalJson` sorterar nycklarna och `digest` gör det inte. De får inte slås ihop: kvitton bygger på den ena och sparade skobevis på den andra.

### `@scout/grund-slump/kalla`

Får aldrig läsas av `karna` eller `kontrakt`; `granser.ts` och typprofilen fäller det. Läses av spelservern (steg 7) och av prov.

```ts
import type { RandomPort } from './kvitto.ts';

/** Porten i drift. Tar inga val: varje argument är ett fel. */
export function secureRandom(options?: undefined): RandomPort;
```

### `@scout/grund-slump/generator`

Drar slump och läser `process.env.NODE_ENV`. Läses bara av prov utanför mappen; `granser.json` nekar spelservern.

```ts
import type { GameRng, RngMode, RngSettings } from './kvitto.ts';

export const MAX_RANGE = 0xffffffff;
export type CreateRngOptions = RngSettings & {
  mode: RngMode;
  seed?: string | Uint8Array;
  samples?: readonly number[];
  /** Krävs för seeded och replay, nekas för secure. */
  allowDeterministic?: boolean;
};
/** Kastar RandomPortError för seeded och replay när NODE_ENV är production. */
export function createRng(options: CreateRngOptions): GameRng;
```

### `@scout/prov-fixtur/slump`

Får bara läsas av prov.

```ts
import type { RandomPort, RngJournalEntry, RngSettings } from '@scout/grund-slump/kvitto';

/** Så många ord en dragning får använda. Samma tak som replayShuffle. */
export const REPLAY_WINDOW = 10000;
export function uuidOf(hex: string): string;
export function streamRng(peek: (words: number) => number[], consume: (words: number) => void): RandomPort['rng'];
/** Generator n får fröet "<seed>/<n>". */
export function seededRandom(seed: string): RandomPort;
export function replayRandom(next: () => number[], label?: string): RandomPort;
/** En ström av sha256("<seed>:<n>"). De gamla utfallen bygger på den. */
export function deterministicRandom(seed: string): RandomPort & { uint32(): number };
```

### `@scout/spel-blackjack/kontrakt/lage`

Bara typer. Får läsas av servern och av klienten.

```ts
export type Valor = 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';
export type Farg = '♠' | '♥' | '♦' | '♣';
/** serial är kortets nummer i skon före blandningen, shoeDraw platsen det drogs på. */
export type Kort = { r: Valor; s: Farg; serial?: number; shoeDraw?: number };
export type Atgard = 'hit' | 'stand' | 'double' | 'split';
export type Fas = 'dealing' | 'insurance' | 'decisions' | 'dealer' | 'settled';
/** Insatsen på en plats: huvudinsats, Perfect Pairs och 21+3. */
export type Insats = { main: number; pp: number; tp: number };
export type Sidoresultat = { stake: number; returned: number; profit: number; label: string; draws: (number | undefined)[] };
export type Hand = {
  box: number; splitFrom: number | null;
  stake: number; pp: number; tp: number;
  cards: Kort[]; done: boolean; doubled: boolean; busted?: boolean;
  /** Försäkringens belopp, 0 utan försäkring. */
  insured: number;
  /** Allt som huvudhanden och försäkringen ger tillbaka, insatsen inräknad. null tills rundan är avgjord. */
  result: number | null;
  sideReturn: number; sideLabels: string[]; sideResults?: { pp?: Sidoresultat; tp?: Sidoresultat };
};
export type Skovy = {
  id: string; total: number; remaining: number; dealt: number; cutAfter: number; cutReached: boolean;
  commitment: string; shufflePending: boolean; decks: number; burn: number;
};
export type Rundvy = {
  boxes: Hand[]; hands: Hand[]; dealer: Kort[]; phase: Fas; active: number;
  /** Platsen i skon för dealerns dolda kort. Själva kortet står aldrig här. */
  holeDraw?: number;
  legalActions: Atgard[];
};
export type Spelvy = { version: number; roundId: string | null; turnSeq: number; shoe: Skovy | null; round: Rundvy | null };
```

### `@scout/spel-blackjack/kontrakt/granser`

```ts
export type Gransniva = 'casual' | 'prive' | 'high';
export type Sprak = 'en' | 'sv';
export type Insatsgranser = { min: number; max: number; sideMax: number; chips: readonly number[]; refill: number };
/** Hela marker, inte ören. Bara för den som visar nivåerna. */
export const ROOM_LIMIT_PRESETS: Readonly<Record<Gransniva, Readonly<Insatsgranser>>>;
export type Spelgranser = { forval: Gransniva; minMinor: number; maxMinor: number; sidoMaxMinor: number; pafyllningMinor: number; markerMinor: readonly number[] };
/** Den enda omräkningen från marker till ören. Okänd nivå kastar samma fel som validateRoomGameConfig. */
export function spelgranser(niva: Gransniva): Spelgranser;
export type Spelval = { language: Sprak; limitPreset: Gransniva };
/** Kastar { code: 'studio_invalid_room_game_config', statusCode: 422 }. */
export function validateRoomGameConfig(value: unknown): Spelval;
```

### `@scout/spel-blackjack/kontrakt/gransnivaer`

```ts
export type RoomLimitProfile = {
  id: Gransniva; label: string; min: number; max: number; sideMax: number; chips: number[]; refill: number; stakes: string;
};
export const roomLimitProfileNote: string;
export function formatAmount(value: number): string;
export function roomLimitProfiles(): RoomLimitProfile[];
```

### `@scout/spel-blackjack/kontrakt/tider`

```ts
/** Spelarens tid i millisekunder. Samma tal som i dag. */
export const ROOM_GAME_TIMERS = Object.freeze({ betMs: 20000, actionMs: 15000 });
/**
 * PROVTAL till etapp 5. Då mäts de ur standard-1 och raden byts.
 * Bordet väntar leadMs + antal dragna kort * cardMs.
 * leadMs rymmer dealerns vändning (3,8 s) och cardMs det längsta givklippet (2,93 s).
 */
export const RORELSETIDER = Object.freeze({ leadMs: 4000, cardMs: 3000 });
export type Speltider = { insatsMs: number; beslutMs: number; ledMs: number; kortMs: number };
export function speltider(): Speltider;
```

### `spel/blackjack/karna`: öppen inom paketet, stängd utåt

`karna` står inte i `package.json`. Klienten och andra paket når den alltså inte. `spelbord` ligger i samma paket och importerar relativt i steg 6. Signaturerna gäller ändå som en dörr.

```ts
// sko.ts
export type Skoregler = { readonly decks: number; readonly cutAfter: number; readonly total: number; readonly burn: number };
/** JSON-texten är en del av varje åtagande: {"decks":8,"cutAfter":312,"total":416,"burn":1} */
export const SHOE_RULES: Skoregler;
export const SHOE_RESERVE_POLICY = 'blackjack-shoe-reserve/1';
export function roundCardReserve(boxes: number): number;

// runda.ts
export const RANKS: readonly Valor[];
export const SUITS: readonly Farg[];
export function handValue(cards: readonly Kort[]): { total: number; soft: boolean };
export type Kortkalla = { draw(): Kort };
export class Round {
  constructor(boxes: readonly (number | Partial<Insats>)[], shoe: Kortkalla | Kort[]);
  shoe?: Kortkalla | Kort[]; boxes: Hand[]; hands: Hand[]; dealer: Kort[]; phase: Fas; active: number;
  events: ({ e: string } & Record<string, unknown>)[]; holeCard?: Kort;
  deal(): void; live(): Hand[]; resolveInsurance(insuranceTaken?: readonly boolean[]): void;
  canSplit(hand: Hand): boolean; legal(): Atgard[]; act(action: Atgard): void;
}

// skobevis.ts
export type Skodrag = { position: number; kind: 'burn' | 'deal'; card: Kort };
export type Skoreserv = { policy: string; boxes: number; minimum: number };
export type Skobevis = {
  version: 1 | 2; shoeId: string; rules: Skoregler; nonce: string; samples: number[]; draws: Skodrag[];
  policy?: string; commitment: string; rng?: RngReceipt;
  closed?: true; reason?: 'cut-card' | 'round-reserve'; reserve?: Skoreserv; remaining?: Kort[]; commandDraws?: Skodrag[];
};
export type Stangningsbevis = {
  status: 'verified' | 'incomplete' | 'failed'; proofDigest?: string; reason?: string; policy?: string; boxes?: number;
};
export type Skoprovning = {
  status: 'verified' | 'failed' | 'incomplete';
  checks: { name: string; pass: boolean; incomplete?: true }[];
  disclaimer: string;
};
export function openProof(shoeId: string, rules: Skoregler, samples: number[], nonce: string, policy?: string | null): Skobevis;
export function replayShuffle(samples: readonly number[], decks?: number): Kort[];
export function verifyShoe(proof: Skobevis, expectedCommitment?: string, closingEvidence?: Stangningsbevis | null): Skoprovning;

// regler.ts
export const CONTRACT_VERSION = 'blackjack-core/1';
export { SHOE_RULES } from './sko.ts';
export class BlackjackCoreError extends Error { code: Felkod; constructor(code: Felkod, message: string); }
export type Felkod =
  | 'INPUTS_REQUIRED' | 'INVALID_INPUT' | 'INVALID_CONFIG' | 'INVALID_STATE' | 'UNKNOWN_COMMAND' | 'ROUND_IN_PROGRESS'
  | 'INVALID_BETS' | 'INVALID_STAKE' | 'NO_ACTIVE_ROUND' | 'STALE_COMMAND' | 'ILLEGAL_ACTION' | 'INSURANCE_UNAVAILABLE'
  | 'ROUND_NOT_SETTLED' | 'SHOE_EXHAUSTED' | 'FUNDING_REQUIRED' | 'RESERVATION_REQUIRED' | 'RESERVATION_INSUFFICIENT'
  | 'AVAILABLE_REQUIRED' | 'INSUFFICIENT_BALANCE';

/** cards ligger med nästa kort sist. */
export type Sko = { id: string; cards: Kort[]; dealt: number; cutReached: boolean; proof: Skobevis };
/** Rundan som den sparas: Round utan dragkällan. */
export type Rundlage = Pick<Round, 'boxes' | 'hands' | 'dealer' | 'phase' | 'active' | 'events' | 'holeCard'>;
/** Hemligt: innehåller skons ordning och det dolda kortet. Skickas aldrig till en klient. */
export type Spellage = {
  contract: 'blackjack-core/1'; version: number; shoe: Sko | null; round: Rundlage | null;
  paid: boolean; roundId: string | null; turnSeq: number;
};
/** bets har alltid sju platser. take gäller alla händer, takeBoxes bara de uppräknade platserna. */
export type Kommando =
  | { op: 'start'; bets: readonly Insats[] }
  | { op: 'act'; roundId: string; turnSeq: number; handIndex: number; box: number; action: Atgard }
  | { op: 'insurance'; roundId: string; take: boolean; takeBoxes?: undefined }
  | { op: 'insurance'; roundId: string; take?: undefined; takeBoxes: readonly number[] }
  | { op: 'collect'; roundId: string };
/** I drift spelversionens hela ören. Saknas ett tal nekas starten med INVALID_CONFIG. */
export type Spelinstallning = { limits: { min: number; max: number; sideMax: number } };
/** Läses på servern ur plånboken. Nyckeln i reserved är platsens nummer. */
export type Tackning = {
  available: number;
  reserved: { stake: Record<number, number>; insurance: Record<number, number> };
};
export type Effekt =
  | { kind: 'stake'; direction: 'debit'; source: 'reservation'; box: number; amount: number }
  | { kind: 'insurance'; direction: 'debit'; source: 'reservation'; box: number; hand: number; amount: number }
  | { kind: 'double' | 'split'; direction: 'debit'; source: 'available'; box: number; hand: number; amount: number }
  | { kind: 'payout'; direction: 'credit'; box: number; hand: number; amount: number };
export type Handelse =
  | { type: 'shoe.closed'; roundId: null; payload: { shoeId: string; proof: Skobevis } }
  | { type: 'shoe.opened'; roundId: null; payload: {
      shoeId: string; commitment: string; rules: Skoregler; policy: string; coverage: string; rng?: RngReceipt } }
  | { type: `engine.${Kommando['op']}`; roundId: string; payload: {
      shoeId: string; version: number; draws: Skodrag[]; phase: Fas | 'collected';
      bets?: Insats[]; limits?: { min: number; max: number; sideMax: number }; rng?: RngReceipt;
      action?: Atgard; take?: boolean; takeBoxes?: number[] } };
/** Samma händelse utan rng. Korten i draws är 'hidden until settlement' tills rundan är avgjord. */
export type OppenHandelse = { type: Handelse['type']; roundId: string | null; payload: Record<string, unknown> };
export type Utfall = {
  state: Spellage; events: Handelse[]; effects: Effekt[]; publicEvents: OppenHandelse[]; view: Spelvy & { shuffled: boolean };
};
export function newGame(inputs: { random: RandomPort }): Utfall;
export function step(
  state: Spellage, command: Kommando, config: Spelinstallning, inputs: { random: RandomPort; funding?: Tackning },
): Utfall;
export function publicView(state: Spellage): Spelvy;
```

Tre saker som senare steg får räkna med:

- `step` ändrar aldrig det läge den får. Ett nekat kommando kastar `BlackjackCoreError` och lämnar inget efter sig.
- Kärnan rör aldrig ett saldo. Den lämnar effekter, och koordinatorn utför dem genom plånboken i samma transaktion.
- Ett fel i slumpkällan, till exempel ur `randomFillSync`, kastas vidare oförändrat. Det blir aldrig `BlackjackCoreError`, och kärnan drar inte om.

## 4. Proven

### Gamla prov och deras nya plats

| Gammal fil | Fall i dag | Ny fil | Fall efter |
|---|---|---|---|
| `test/games/rng/game-rng.mjs` | 15 | `grund/slump/prov/slump.test.ts` | 15. Fall 10 behåller `drawWithoutReplacement` och tappar roulette. Fall 15 läser `kvitto.ts`, `kalla.ts` och `stickprov.ts` |
| `test/games/rng/rng-sample.mjs` | 5 | `grund/slump/prov/stickprov.test.ts` | 5 |
| `test/blackjack/blackjack-core.mjs` | 19, varav ett med 17 underfall | `spel/blackjack/prov/regler.test.ts` | 19 och 17 |
| `test/blackjack/blackjack-sidebets.mjs` | 9 | `spel/blackjack/prov/sidoinsatser.test.ts` | 9 |
| `test/games/rng-integration.mjs` | 10 | `spel/blackjack/prov/slump-i-spelet.test.ts` | 8: fall 1–5 och 8–10. Fall 6 går till steg 6, fall 7 stryks |
| `test/blackjack/fuzz-blackjack.mjs` | 1 (3 000 rundor, 11 ankare, nekade kommandon) | `spel/blackjack/prov/slumprundor.test.ts` | minst 4: handsumman, nekade kommandon, de 11 ankarna och rundorna |
| `test/blackjack/split-rules.mjs` | 77 kontroller under 10 regler, sedan 50 000 rundor. Inget `test()` | `spel/blackjack/prov/delning.test.ts` | 10 fall, ett per regel, med alla 77 kontroller, och 1 fall för rundorna |
| `apps/admin/test/rooms/room-limit-profiles.test.mjs` | 1 | `spel/blackjack/prov/granser.test.ts` | 1, inne bland de nya. Filen själv står i etapp 5 steg 3, men koden den provar kommer nu |

Bindningarna i `rng-integration.mjs`:

- **Fall 1–5:** solobordets och roulettens bitar i fall 2 och 3 stryks. Resten är orört.
- **Fall 8 (rad 180):** skrivs mot kärnans händelser. Spela förbi skärkortet. Räkna om den stängda skon ur `shoe.closed` och den öppna ur läget. Varje `engine.*` med drag ska ha rätt kort på rätt plats, platserna ska följa varandra utan luckor efter det brända kortet, och `publicEvents` ska aldrig bära `rng` i en öppen runda.
- **Fall 9 (rad 236):** samma prov på kärnans sko: rätt ordning godkänns, utan `serial` eller med två kort bytta nekas den.
- **Fall 10 (rad 250):** `newGame` med `seededRandom` och `NODE_ENV=production` ger `INVALID_INPUT` med texten `refused in production`. `secureRandom` ger fortfarande en sko.

### De 82 körningarna med fasta frön

Källa: `.cache/facit/fron.json` i `facit-09a3002b`, 82 rader och 31,6 kB. Raderna bärs över ordagrant, så att granskaren kan jämföra dem med källan. Ingen fil kommer nära 1 MB.

| Rader | Frön | Data | Prov |
|---|---|---|---|
| 20 regelkärnan | `facit-1` … `facit-20`, 300 rundor var | `spel/blackjack/prov/facit.json` | `facit-regler-1.test.ts`, `-2` |
| 21 fuzz | 20260822 och 1–20, 3 000 rundor var | samma fil | `facit-slumprundor-1.test.ts`, `-2`, `-3` |
| 21 delning | 20260823 och 1–20, 50 000 rundor var | samma fil | `facit-delning-1.test.ts`, `-2` |
| 20 självtest | `facit-1` … `facit-20`, skala 0,25 | `grund/slump/prov/facit.json` | `facit.test.ts` |

Så räknas de om:

- **Regelkärnan:** funktionen `karna(fro)` i `nystart/facit/skript/fron.mjs` flyttas till `spel/blackjack/prov/facit.ts`. Hela `utfall` jämförs med `deepEqual`.
- **Fuzz:** `slumprundor.ts` släpper ut `korSlumprundor(fro, rundor, { granska })`. Ordningen är låst av facit:
  1. Slumpen är `seededRandom('fuzz-blackjack:<frö>')`. Gör 12 `newGame` före fuzzbordet: ett bord för nekade kommandon och ett för vart och ett av de 11 ankarna.
  2. Styrningen är `sfc32` med samma fyra konstanter och 16 kastade ord. Ett försök med ett nekat kommando drar exakt ett ord (`randi` på listans längd), oavsett vad listan innehåller.
  3. Avtrycket per kommando är raden i `fron.mjs` efter `krok`: `[op, action ?? take ?? null, delta, dealt, shuffled, rundan]`.
  4. Jämför `kommandon`, `satsat`, `tillbaka`, `spar` och alla tre raderna i `rader`. `rejects` är antalet försök med nekade kommandon.
- **Delning:** `delning.ts` släpper ut `korDelningar(fro, rundor)` och jämför de sju raderna. De 77 kontrollerna är samma för alla frön och körs en gång, i `delning.test.ts`. `resultat` jämförs därför inte per frö.
- **Självtestet:** provet bygger den gamla texten och jämför `spar`. Rad 4 heter i facit `rouletteSpin(37 pockets) chi-square` med `<n> spins, 36 df`. Provet byter tillbaka det namnet, ingenting annat. Avtrycket är sha256 av raderna, trimmade och förenade med `\n`.

Tid: cirka 285 sekunder processortid för alla 82 (skattning ur mätningar på en belastad dator), alltså cirka 95 sekunder på CI:s fyra kärnor. Alla körs varje gång. Med `granska: false` hoppar de 20 extra fröna i fuzz över inspektionen av varje steg. Den behövs inte där, eftersom avtrycket redan är lika med en körning som var inspekterad. Frö 20260822 körs med `granska: true` i `slumprundor.test.ts`.

### Nya prov

S2 och S3 står i `nystart/malbild/skyddsnat.md`, KRAV i `nystart/slutdomar/KRAV.md`.

| Krav | Fil | Vad provet visar |
|---|---|---|
| Omsplit till fyra händer | `delning.test.ts` | Genom kärnan, med lagd sko: tre delningar ger fyra händer på platsen. Varje delning är en egen debitering med handens insats. `collect` ger fyra utbetalningar med hand 0–3 och rätt belopp, också när en av händerna är dubblad |
| Femte handen nekas | `delning.test.ts` | Fjärde delningen, som skulle ge en femte hand: `split` saknas i `legalActions`, `step` svarar `ILLEGAL_ACTION`, och läge och effekter är orörda |
| Taket gäller per plats | `delning.test.ts` | En andra plats kan fortfarande delas när den första har fyra händer. Sidoinsats och försäkring betalas bara på platsens första hand. Delade ess delas inte om |
| Pengar per hand | `delning.test.ts` | Summan av debiteringar är summan av händernas insatser. Saldot efter rundan räknas för hand i provet, inte ur kärnan |
| KRAV 12, regelns halva | `regler.test.ts` | Dealern får tolv kort med stannaregeln på 17: A upp, A dolt, A A A A 6 A A A A A. Försäkringen avböjs först. Rundan avräknas. Klippen i etapp 5 måste klara tolv kort |
| S2, bara säker källa i drift | `grund/slump/prov/kalla.test.ts` | `NODE_ENV=production`: `createRng` nekar `seeded` och `replay` men inte `secure`, och `secureRandom` nekar varje argument |
| S3, kärnans halva | `slump-i-spelet.test.ts` | Porten kastar vid `rng`, `nonce` och `uuid`. Samma felobjekt når anroparen, läget är orört och den trasiga funktionen anropas en gång |
| Gränser | `granser.test.ts` | Talen för de tre nivåerna står utskrivna i provet. `min` ≤ `max`, `sideMax` ≤ `max`, minsta marken går att satsa. Okänd nivå, okänt språk, extra fält och `__proto__` nekas med 422 |
| Tider | `granser.test.ts` | `leadMs` är minst 3 800 och `cardMs` minst 2 930, alla är hela tal, och filen säger PROVTAL tills etapp 5 stryker ordet |
| Dörren | `dorr.test.ts` | Paketet släpper bara ut de fyra kontraktsfilerna. `import.meta.resolve` på `karna/regler` kastar |
| Fixturen | `prov/fixtur/slump.test.ts` | Samma frö ger samma ström, ett annat frö en annan. `replayRandom` förbrukar exakt de ord som drogs. Varje kvitto säger `seeded` eller `replay`, aldrig `secure` |

Varje skydd ska ses falla en gång. Byggaren ändrar koden tillfälligt, ser provet bli rött, ändrar tillbaka och skriver i kvittot vad som ändrades. Det gäller taket på fyra händer, utbetalningen 3:2, spärren i produktion, nyckelordningen i `material` och en rad per facitfil.

## 5. Beroenden

Inga nya externa paket. Kontrollerat med `npm view`: `typescript` 7.0.2 och `@types/node` 24.19.5 finns, och båda står redan i rotens `package.json`.

| Paket | `dependencies` | `devDependencies` | Varför |
|---|---|---|---|
| `@scout/grund-slump` | – | – | Bara `node:crypto`. Paketets prov använder inte `@scout/prov-fixtur`, annars blir det en cirkel |
| `@scout/prov-fixtur` | `@scout/grund-slump` `"*"` | – | Portarna bygger på `createRng` |
| `@scout/spel-blackjack` | `@scout/grund-slump` `"*"` | `@scout/prov-fixtur` `"*"` | Kärnan läser `kvitto`, proven läser fixturen |

De interna paketen är arbetsytor med `"private": true` och hämtas aldrig från npm.

## 6. Ändringar i `granser.json`

En ändring:

```json
"vantar": ["spel/blackjack/spelbord", "spel/blackjack/klient"]
```

- Steg 6 stryker den första raden när `spelbord` skapas, och etapp 5 den andra. `form.ts` fäller en rad vars del finns.
- `tabeller` är orörd, eftersom steget inte har någon tabell.
- `rena` täcker redan `spel/*/karna` och `spel/*/kontrakt`, och kontrollen följer importen in i `grund/slump/kvitto.ts`.

## 7. Förberedelsen

Görs av en person innan delarna startar. Den tar ingen rad ur flyttlistan. Den skriver signaturerna i avsnitt 3 och skalet runt dem.

1. `grund/slump/package.json`, `prov/fixtur/package.json`, `spel/blackjack/package.json`. Exempel:

   ```json
   {
     "name": "@scout/spel-blackjack",
     "version": "0.0.0",
     "private": true,
     "type": "module",
     "exports": {
       "./kontrakt/lage": "./kontrakt/lage.ts",
       "./kontrakt/granser": "./kontrakt/granser.ts",
       "./kontrakt/gransnivaer": "./kontrakt/gransnivaer.ts",
       "./kontrakt/tider": "./kontrakt/tider.ts"
     },
     "scripts": { "typer": "tsc -p tsconfig.ren.json" },
     "dependencies": { "@scout/grund-slump": "*" },
     "devDependencies": { "@scout/prov-fixtur": "*" }
   }
   ```

2. En kort `LAS-MIG.md` i var och en av de tre mapparna, så att `form.ts` är nöjd. Delarna skriver dem färdigt.
3. `spel/blackjack/tsconfig.ren.json`:

   ```json
   {
     "extends": "../../tsconfig.bas.json",
     "compilerOptions": {
       "module": "nodenext",
       "target": "es2024",
       "lib": ["es2024"],
       "types": [],
       "paths": { "node:crypto": ["./node-crypto.d.ts"] }
     },
     "include": ["karna", "kontrakt"]
   }
   ```

4. `spel/blackjack/node-crypto.d.ts`. Den ska vara en modul. Med `declare module` ändras typerna för hela repot, och då faller `kalla.ts`.

   ```ts
   type Avtryck = { update(text: string, kodning?: 'utf8'): Avtryck; digest(form: 'hex'): string };
   export function createHash(sort: 'sha256'): Avtryck;
   ```

5. `kontrakt/lage.ts` färdig, eftersom den bara är typer.
6. Signaturfiler: `kvitto.ts`, `kalla.ts`, `prov/fixtur/slump.ts`, `karna/{sko,runda,skobevis,regler}.ts`, `kontrakt/{granser,gransnivaer,tider}.ts`. Typerna skrivs ut, och värdena står som `export declare function …`, `export declare const …` och `export declare class …`. Då kan alla fyra delar typkontrollera från start. Den som kör ett prov mot en fil som inte är byggd får `does not provide an export named …`.
7. `spel/blackjack/prov/dorr.test.ts`, provet av dörren. Den behövs också för att `form.ts` kräver mappen `prov`.
8. `vantar` i `granser.json`.
9. `npm install`, så att `package-lock.json` och länkarna i `node_modules` stämmer. Utan det faller `npm ci` i CI.

Klart när `npm run typer`, `lint`, `granser` och `form` är gröna. `npm run prov` är rött för `prov/` tills delen `slump` har lagt `slump.test.ts`. Det är väntat.

## 8. Delarna

Efter förberedelsen äger varje del sina filer ensam. Ingen del ändrar `package.json`, `granser.json`, låsfilen eller `kontrakt/lage.ts`. Behövs en ändrad signatur skrivs den i kvittot, och ledaren ändrar.

| Del | Äger | Rader | Extra hög |
|---|---|---|---|
| `slump` | `grund/slump/` utom `package.json`; `prov/fixtur/slump.ts`, `slump.test.ts`, `LAS-MIG.md`; `spel/blackjack/prov/full-sko.ts` | 1–9 | ja: slumpen avgör spelutfallet |
| `kontrakt` | `spel/blackjack/kontrakt/granser.ts`, `gransnivaer.ts`, `tider.ts`; `spel/blackjack/prov/granser.test.ts`; `spel/LAS-MIG.md`; `spel/blackjack/LAS-MIG.md` | 14–16 | ja: insatsgränser |
| `karna` | `spel/blackjack/karna/`; i `spel/blackjack/prov/`: `regler.test.ts`, `sidoinsatser.test.ts`, `slump-i-spelet.test.ts`, `beteende.ts`, `regression.json`, `skoreserv.json` | 10–13, 17, 18, 21–24 | ja: utfall och pengar |
| `facit` | i `spel/blackjack/prov/`: `slumprundor.ts`, `slumprundor.test.ts`, `delning.ts`, `delning.test.ts`, `facit.ts`, `facit.json`, `facit-regler-*.test.ts`, `facit-slumprundor-*.test.ts`, `facit-delning-*.test.ts` | 19, 20 | ja: provar utfall och pengar |

Ordningen inom delarna, så att ingen väntar i onödan:

- **`slump`:** `kvitto.ts` och `kalla.ts` först, sedan `prov/fixtur/slump.ts`. De tre filerna väntar `karna` och `facit` på. Därefter `full-sko.ts`, `stickprov.ts`, proven och `LAS-MIG.md`.
- **`karna`:** `sko.ts`, `runda.ts`, `skobevis.ts`, `regler.ts`, sedan proven. `runda.ts` behöver ingenting av `slump`.
- **`facit`:** data och hjälpare först. Sedan delningen, som bara behöver `runda.ts`, `sko.ts` och `kalla.ts`. Sist fuzz och regelkärnans frön, som behöver `regler.ts`.
- **`kontrakt`:** väntar inte på någon.

Bygger en del klart före den den beror på: kör mot den gamla koden i `facit-09a3002b` med en tillfällig import. Lämna den aldrig kvar.

`facit` rättar aldrig ett avtryck för att bli grön. Skiljer sig ett frö är det `karna`, `slump` eller provets egen ordning som är fel. Skriv första avvikande kommandot i kvittot.

Klart för steget: `npm run kontroll` är grön, 82 av 82 frön är lika, och kvittona redovisar alla 24 rader i avsnitt 2.

## 9. Risker och det som lämnas

### Risker

| Risk | Skydd |
|---|---|
| Ett deklarerat klassfält blir en egen nyckel med `undefined` när Node stryker typerna. Då ändras fältordningen i det sparade läget | Skriv `declare` framför fälten i `Round` och `BlackjackCoreError`. Provat: då skapas ingen extra nyckel |
| Nycklarnas ordning i skobeviset ändras vid omskrivningen till TypeScript | De gamla bevisen i `regression.json` och provet `rejects changed proof historical serialization` |
| Kärnan får en väg till klocka eller egen slump | `rena` i `granser.json`, typprofilen och provet som byter ut `Math.random`, `Date.now` och `crypto` mot fel. `Date` och `Math` ingår i språket, så typprofilen stoppar dem inte ensam |
| En egen port som märker sig själv med `allowDeterministic`, eller vars generator ljuger om läget, slipper spärren | `journaledDraw` nekar varje annan förutsägbar generator, i alla miljöer. Steg 7 provar att spelservern bara kopplar in `secureRandom()`. Till dess finns ingen drift |
| Facitproven gör CI långsam | Åtta filer delar på arbetet. Mäts vid första körningen i CI. Går hela kedjan över 5 minuter föreslår `facit` ett snabbläge till ledaren. Inget prov hoppas över utan beslut |
| Steg 1 skapar också `prov/fixtur/package.json`, `LAS-MIG.md` och rader i låsfilen | Ledaren slår ihop `exports` och `dependencies` och kör om `npm install`. Filerna `slump.ts` och `slump.test.ts` krockar inte |

### Till senare steg

| Sak | Steg |
|---|---|
| Kvittot i revisionskedjan (fall 6), `shoeClosingEvidence`, att ett fel i slumpen rullar tillbaka hela transaktionen, `leadMs + draws * cardMs`. `spelbord` läser `SHOE_RESERVE_POLICY` och `verifyShoe` relativt ur `karna` | 6 |
| `kommandon.ts` och `handelser.ts` | 6 och 7 |
| Frysning av gränserna i spelversionen och `validateRoomGameDrafts`. Omräkningen till ören är `spelgranser()` i kontraktet | 5 |
| Spelserverns inkoppling av `secureRandom()` och `coreSha` | 7 |
| `handlingar.ts`, mätta tal i `tider.ts`, KRAV 11 och klippen för tolv dealerkort | etapp 5 |
| Klienten behöver handens summa. I dag importerar den `handValue` ur kärnan, och det går inte längre. Flytta funktionen till `kontrakt/` och låt `runda.ts` läsa den därifrån. Skriv ingen andra version | etapp 5 |

### Till ledaren

- `test/games/core-boundary.mjs` har två fall som prövar den riktiga kärnan och att klienten inte når den. De täcks av att `npm run granser` körs på repot. Det behövs inget nytt prov, men raden bör bockas av med den motiveringen.
- `spel/blackjack/package.json` har skriptet `typer`, så `npm run typer` i roten kör typprofilen utan ändring i `verktyg/` eller CI.
