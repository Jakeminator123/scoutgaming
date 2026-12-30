# Etapp 4, steg 5, andra delen: publiceringen

Planen gäller bara `grund/publicering`. Filerna (`grund/filer`) är klara, se [steg-5-filer](../steg-5-filer/plan.md). Den bygger på [plan-5.md](../plan-5.md), del C till F. Säger de olika gäller [dorrar.md](../dorrar.md), utom på de punkter som står under "Rättat mot dorrar.md" i avsnitt 3.

Gamla sökvägar gäller facit `09a3002b`. Nya sökvägar gäller det här repot.

**Kort**

- 27 av stegets 34 rader ur flyttlistan: 20 kodfiler och 7 provfiler. 39 gamla fall tas in.
- En förberedelse, fyra delar som byggs samtidigt och en hopsättning. Ingen del väntar på en annan.
- Två databasfiler: `030` (spelets version går bara framåt) och `032` (bolagets val av bakgrund och bord).
- Inga nya beroenden, inga nya tabeller, ingen ny låsklass, inga nya databasrättigheter.
- En publicering är en transaktion: lås bolaget, läs behörigheten igen, pröva, skriv versionen, flytta pekaren, skriv journalen.

| Kontrollerat i förväg, utanför repot | Utfall |
|---|---|
| SQL för `030` och `032`, i PGlite ovanpå dagens schema och fixturen | Går in. `030` nekar bakåt och tomt, också för ett borttaget spel, och släpper samma version. Fasta rader gäller också de två nya kolumnerna |
| Lobbyns fråga och listan som `webb` och `studio` | Går. `spelserver` nekas |
| Versionsfrågan som `spelserver` | Går, och markerna läses som tal. Rollen når inte `publish.game_addresses`. `dealerworker` når inget i `publish` |
| Frågorna för tilldelning, bolagets val och att skapa spel, som `webb` och `studio` | Går |
| Signaturerna i avsnitt 3 och 7 mot repots typer | Inga fel. Ett påhittat `Regelprov` går inte att skicka in. `Spelversion` går att skicka till steg 6:s lokala typ |

Inget prov i repot är kört för planen. Antalet gamla fall är räknat i filerna, och stegets sju gamla provfiler är gröna i facit.

## 1. Vad steget levererar

Paketet `@scout/grund-publicering` i `grund/publicering/`:

| Fil | Innehåll | Skrivs av |
|---|---|---|
| `package.json`, `LAS-MIG.md` | Dörrarna `.`, `./adress` och `./lobbyform`, och mappens regler | Förberedelsen |
| `index.ts` | Dörren, bara utskrivna exporter | Förberedelsen |
| `typer.ts` | Typerna i dörren | Förberedelsen |
| `fel.ts` | `PubliceringsFel` | Förberedelsen |
| `tak.ts` | Ren kod: 1000 bolag, 128 spel per bolag, 262 144 byte till lobbyn, 2 097 152 byte för chefens lista, tio gamla namn. Går inte ut genom någon dörr | Förberedelsen |
| `adress.ts` | Ren kod: speltyper, spelets adress, bygga och läsa `/{bolag}/{spel}/{spelbord}` | Förberedelsen |
| `lagring/spelbart.ts` | Det enda villkoret för om ett spel går att spela | Förberedelsen |
| `lagring/gemensamt.ts` | Öppna bolaget, läsa spelet, spara spelet, namnets och nyckelns form | Förberedelsen |
| `lagring/skapa.ts` | `skapaSpel` | 1 |
| `lagring/publicera.ts` | `publiceraVersion` | 1 |
| `lagring/lage.ts` | `sattLage` | 2 |
| `lagring/tilldelning.ts` | `tilldelaScen`, `aterkallaScen`, `lasTilldelade` | 2 |
| `lagring/adressbyte.ts` | `bytAdress`, `bytNamn` | 3 |
| `lagring/borttagning.ts` | Förkontroll och borttagning, av ett spel och av ett bolag med dess spel | 3 |
| `lobbyform.ts` | Ren kod: lobbyns form och prövningen av ett svar | 4 |
| `lagring/lobby.ts` | `lasBolagslista`, `lasBolagslobby` | 4 |
| `lagring/uppslag.ts` | `slaUppAdress`, `lasSpelstart`, `lasSpelversion`, `lasAktuellVersion` | 4 |
| `lagring/chef.ts` | `lasChefensSpel`, `lasBolagetsSpel` | 4 |
| `prov/` | Se avsnitt 4 | Alla |

I `grund/databas` (bara förberedelsen): `schema/030-spelets-version.sql`, `schema/032-bolagets-val.sql`, två rader i `schemakrav.ts` och nya fall i `prov/schema-publicering.test.ts`.

Rutter, sidor, kakor och omdirigeringar hör till ytorna i etapp 5. Paketet tar aldrig emot en `Request`.

## 2. Rad för rad ur flyttlistan

Delarna: **0** förberedelsen, **1** skapa och publicera, **2** läge och tilldelning, **3** namn och borttagning, **4** läsningarna. Varje rad har en ägare. Går en gammal fil till två nya står den andra filens skrivare i sista kolumnen.

### Kod

| Gammal fil | Ny fil i `grund/publicering` | Sätt | Ägare | Vad som är facit |
|---|---|---|---|---|
| `apps/admin/lib/design-preview-catalog.mjs` | `lagring/chef.ts` | skriv om | 4 | Samma prövning som vid spelstart. Borttagna bolag syns inte. Högst 1000 bolag. Villkoret står i `spelbart.ts` (0) |
| `apps/admin/lib/partner-assignment.mjs` | `lagring/publicera.ts` | skriv om | 1 | Bara tilldelade scener, prövade igen under låset. Språk en eller sv. Gränser och tider kommer in som ett `Regelprov`. Tilldelningens rader skrivs i `tilldelning.ts` (2) |
| `apps/admin/lib/partner-table-api.mjs` | `lagring/lage.ts` | skriv om | 2 | Behörigheten läses om under låset. Bolaget häver aldrig Scouts paus. Ett spel utan version kan inte öppnas. Samma omläsning gäller `publicera.ts` (1) |
| `apps/admin/lib/permanent-deletion-api.mjs` | `lagring/borttagning.ts` | skriv om | 3 | Följden visas först, kvitto över lästa revisioner, namnet skrivs in. Själva bolagsraden tar `grund/bolag` (klart i steg 4). Scendelen stryks |
| `apps/admin/lib/resource-lifecycle-api.mjs` | `lagring/lage.ts` | skriv om | 2 | Bara `setRoomState` (från rad 102) och låset per bolag |
| `apps/admin/lib/rooms/presentation-room-api.mjs` | `lagring/skapa.ts` | skriv om | 1 | Rad 55–75 och 392–420: samma nyckel ger samma spel, annat innehåll 409, ett borttaget spels nyckel återanvänds inte |
| `apps/admin/lib/rooms/room-game-config-api.mjs` | `lagring/publicera.ts` | skriv om | 1 | Rätt bolag, läst revision och journal i en transaktion |
| `packages/navigation/game-entry.mjs` | `adress.ts` | bind om | 0 | `GAMES` och `requestedGame`: saknat värde ger blackjack, okänt eller dubbelt ger inget |
| `packages/navigation/table-address.mjs` | `adress.ts` | flytta | 0 | Adressen läses ordagrant, högst 200 tecken |
| `packages/operators/server/operator-portal-store.mjs` | `lagring/adressbyte.ts` | skriv om | 3 | Unik per bolag, gammalt namn reserverat för samma spel, högst tio gamla namn |
| `packages/operators/server/public-rooms.mjs` | `lagring/lobby.ts` | skriv om | 4 | Bara aktiva bolags öppna spel |
| `packages/presentation/contracts/game-lane-id.mjs` | `adress.ts` | skriv om | 0 | De reserverade namnen `original`, `constructor` och `prototype` |
| `packages/presentation/contracts/operator-rooms-contract.mjs` | `lobbyform.ts` | skriv om | 4 | Exakt fältlista. Ett okänt fält på ett spel släpps aldrig vidare. Högst 128 spel |
| `packages/presentation/contracts/presentation-room.mjs` | `lagring/skapa.ts` | skriv om | 1 | De fyra lägena. Namnets regler står i `gemensamt.ts` (0) och adressens i `adress.ts` (0) |
| `packages/presentation/server/game-entry-selector.mjs` | `lagring/uppslag.ts` | skriv om | 4 | Rad 43–63: allt okänt, avstängt eller stängt ger samma 404, lagringsfel 503 |
| `packages/presentation/server/room-game-publication.mjs` | `lagring/publicera.ts` | skriv om | 1 | Rad 163–169, 181–185 och 226–238: pekaren flyttas bara från förväntad version |
| `packages/shared/table-address-name.mjs` | `adress.ts` | flytta | 0 | Samma form i kod och i databasens spärr |
| `services/game/operators/public-operator-rooms.mjs` | `lagring/lobby.ts` | bind om | 4 | Okänt bolag 404, lagringsfel 503. Rad 10–13 klipps |
| `services/game/operators/public-operators.mjs` | `lagring/lobby.ts` | bind om | 4 | Trasig lista blir ett fel. Högst 1000 bolag och 256 KB. Demobolagen (rad 2 och 19) klipps |
| `services/game/operators/table-address-api.mjs` | `lagring/uppslag.ts` | skriv om | 4 | Ogiltig form frågar aldrig databasen. Gammalt namn leder till nuvarande adress. Bara loggen vet varför något saknas |

Därtill är `packages/operators/server/operator-store.mjs` rad 659–754 facit för ordningen i `publicera.ts` (del 1). Raden själv togs i steg 4.

### Prov

| Gammal fil | Ny fil i `grund/publicering/prov` | Sätt | Ägare |
|---|---|---|---|
| `apps/admin/test/operators/partner-table-actions.test.mjs` | `lage.test.ts`. Två delprov går till `publicera.test.ts` (1), se avsnitt 4 | bind om | 2 |
| `apps/admin/test/rooms/room-lifecycle.test.mjs` | `lage.test.ts` | bind om | 2 |
| `test/fixtures/room-game-config-sql-checks.mjs` | `samtidigt.test.ts` och `publicera.test.ts` | skriv om | 1 |
| `test/operators/operator-portal-postgres.mjs` | `adressbyte.test.ts` | bind om | 3 |
| `test/operators/public-operators.mjs` | `lobby.test.ts` | bind om | 4 |
| `test/operators/table-address-api.mjs` | `uppslag.test.ts` | bind om | 4 |
| `test/operators/table-address-postgres.mjs` | `uppslag.test.ts` | bind om | 4 |

Två löst fall utan egen rad i steget: första fallet i `apps/web/test/table-address.mjs` (adressens form) till `adress.test.ts` (0), och `test/storage/database-roles.mjs:481` (publicering som tjänstens roll) till `publicera.test.ts` (1).

### Det som hör till ett annat steg

| Gammal del | Vart | Varför |
|---|---|---|
| Stegets sju rader för filer | Klara | `grund/filer` ligger på `main` |
| `game-entry.mjs` rad 34–60 och 99–107, `partner-table-api.mjs` ruttdelen | Etapp 5, steg 2 och 3 | Adressfrågor, omdirigering och kroppens fält är ytans |
| `room-game-config-sql-checks.mjs` rad 148–165 och 251–272 | Steg 6 | Rundan och skon finns inte här |
| `table-address-api.mjs` rad 186 och 207 | Steg 7 | De går genom motorn och ingressen |
| Dealer, utseendeutkast, logga, accentfärg, inbäddning, flaggor per bolag (`allow`) | Stryks | Finns inte i datamodellen |

## 3. Dörrarna

Signaturerna är `dorrar.md` 2.9 ordagrant, plus `backgroundId` och `tableDesignId` på tre ställen, märkta med **valet**.

### `@scout/grund-publicering/adress` (ren kod)

```ts
export type Speltyp = 'blackjack';
export const SPELTYPER: readonly Speltyp[];
export function lasSpeltyp(varden: readonly string[]): Speltyp | null;   // [] ger blackjack
export function arSpeladress(varde: unknown): varde is string;
export function speladress(del: { bolag: string; spel: Speltyp; bord: string }): string;
export function lasSpeladress(sokvag: string): { bolag: string; spel: Speltyp; bord: string } | null;
```

- **Formen:** `^[a-z0-9]+(-[a-z0-9]+)*$`, 2 till 48 tecken, samma som databasens spärr. Dessutom nekas `original`, `constructor` och `prototype`.
- `speladress` kastar `RangeError` för en del med fel form. `lasSpeladress` ger `null`, tar högst 200 tecken och avkodar aldrig.
- Bolagets del prövas med `arBolagsslug` ur `@scout/grund-bolag/slug`.

### `@scout/grund-publicering/lobbyform` (ren kod)

```ts
export type LobbySpel = { id: string; namn: string; spel: Speltyp; adress: string; sprak: 'en' | 'sv'; valuta: string;
  minMinor: number; maxMinor: number; stillbild: string | null };   // stillbild är sökvägen i det publika lagret
export type Bolagslobby = { bolag: { slug: string; namn: string }; spel: readonly LobbySpel[] };
export function provaBolagslobby(varde: unknown): Bolagslobby;   // kastar vid fel form
export function provaBolagslista(varde: unknown): readonly { slug: string; namn: string }[];
```

- `adress` är spelbordets del av adressen, inte hela sökvägen.
- Toppnivån och bolagsdelen har exakt de här fälten. Ett **spel** får ha okända fält, så att en äldre sida klarar ett nyare svar, men de följer aldrig med ut. Kända fält prövas alltid.
- Unika id, högst 128 spel, högst 1000 bolag, spelets namn högst 100 tecken, bolagets högst 120, inga styrtecken, `minMinor` över noll och högst `maxMinor`, `stillbild` är en relativ sökväg utan `..`.
- Prövningen kastar ett vanligt `Error('Lobbyn har fel form')`, aldrig med värden ur svaret. Filen läser inte `fel.ts`, som drar in databaspaketet.

### `@scout/grund-publicering` (servern)

```ts
import type { Aktor, ScoutAktor } from '@scout/grund-bolag';
import { SakertFel, type Las, type Tx } from '@scout/grund-databas';

export type FelKod =
  | 'saknas' | 'nekad' | 'inaktuell' | 'nyckel_anvand'
  | 'scout_paus' | 'radering_paus' | 'opublicerat' | 'borttaget' | 'adress_upptagen' | 'fel_namn'
  | 'scen_ej_tilldelad' | 'scen_ej_godkand' | 'for_manga_namn' | 'ogiltigt' | 'lagring';
export class PubliceringsFel extends SakertFel {
  override readonly name = 'PubliceringsFel';
  declare readonly kod: FelKod;
  constructor(kod: FelKod, val?: { orsak?: unknown });      // statusen följer av koden
}

export type Spellage = 'draft' | 'live' | 'paused' | 'removed';
export type Spel = { id: string; operatorId: string; spel: Speltyp; namn: string; adress: string;
  valuta: string; lage: Spellage; pausadAv: 'scout' | 'operator' | 'erasure' | null;   // samma ord som i databasen
  version: number | null; revision: number };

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
  backgroundId: string | null; tableDesignId: string | null;               // valet. null är scenens egen
  requestId: string }): Promise<{ spel: Spel; version: number; upprepad: boolean }>;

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
  backgroundId: string | null; tableDesignId: string | null;               // valet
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
  { sceneId: string; sceneVersion: number; backgroundId: string | null; tableDesignId: string | null;   // valet
    sprak: 'en' | 'sv'; granser: Granser; vid: Date } | null })[]>;
```

`index.ts` släpper också ut allt i `./adress` och `./lobbyform`.

### Felen

| Kod | Status | När |
|---|---:|---|
| `saknas` | 404 | Okänt spel, ett annat bolags spel, fel form på ett id. I de publika läsningarna också pausat, borttaget och avstängt |
| `nekad` | 403 | Scouts eget bolag kan inte tas bort |
| `inaktuell` | 409 | Revisionen eller kvittot stämmer inte längre |
| `nyckel_anvand` | 409 | Samma `requestId` med annat innehåll eller i ett annat bolag |
| `scout_paus` | 409 | Bolaget vill öppna ett spel som Scout pausade |
| `radering_paus` | 409 | Spelet är pausat med `erasure`. Gäller alla |
| `opublicerat` | 409 | Spelet saknar version |
| `borttaget` | 409 | Eget spel som är borttaget. Bara för den som har rätten i bolaget |
| `adress_upptagen` | 409 | Ett annat spel i bolaget har eller har haft adressen |
| `fel_namn` | 409 | Det inskrivna namnet stämmer inte |
| `scen_ej_tilldelad` | 422 | Scenen, bakgrunden eller bordet ingår inte i det bolaget får välja |
| `scen_ej_godkand` | 422 | Scenen är inte godkänd, är spärrad eller finns inte i den versionen |
| `for_manga_namn` | 422 | Spelet har redan tio gamla namn |
| `ogiltigt` | 422 | Fel form på ett namn, en adress, ett tal, en nyckel eller ett bevis |
| `lagring` | 503 | Databasen, eller mer än taken |

- Fel ur `grund/bolag` och `grund/konton` (`saknas`, `nekad`, `lagring`) går igenom oförändrade. De har samma kod och status.
- Funktioner som tar `Tx` låter råa databasfel gå igenom, som `grund/bolag` gör. `skyddad()` gör dem säkra. Bara läsningarna som tar `Las` gör om dem till `lagring`, med `medLagringsfel`.
- Ett fel i `tx.query()` fäller hela transaktionen. Läs därför först, eller skriv `ON CONFLICT ON CONSTRAINT … DO NOTHING`. Fånga aldrig `23505`.

### Gemensamt för varje skrivning

Ordningen är: form, bolagets lås, omläst behörighet, spelet i samma bolag, nyckeln, revisionen, skrivningen, journalen.

- `oppnaBolag` tar låset (klass 1) och prövar rätten. Inget annat lås tas. Låset hålls till commit.
- Ett spel hämtas alltid med både `operator_id` och `id`. Därför ger ett annat bolags spel samma svar som ett okänt.
- Varje ändring av ett spel höjer `revision` med ett och ger exakt en journalrad. En ändring till samma värde ger varken eller.
- `bytAdress`, `bytNamn` och `sattLage` sparar inte nyckeln. Den som gör om ett lyckat anrop får `inaktuell` och läser om.
- Journalens `slag` är `game` eller `scene`. För ett spel står revisionen före och efter.

### Skapa (`spel.skapa`)

1. Form: speltyp, namn (trimmat, 1 till 100 tecken, inga styrtecken, osynliga tecken eller halva teckenpar), adress, nyckel. Annars `ogiltigt`.
2. Nyckeln söks oavsett bolag. Finns den: annat bolag, speltyp, namn eller adress ger `nyckel_anvand`, borttaget spel ger `borttaget`, annars samma spel med `upprepad: true`. En begärd adress räknas som lika om den är någon av spelets adresser. Med `null` jämförs den inte.
3. Högst 128 spel som inte är borttagna per bolag, annars `ogiltigt`. Då kan lobbyns tak aldrig nås av ett bolags egna spel.
4. Adressen: ett upptaget namn, också ett gammalt eller ett borttaget spels, ger `adress_upptagen`. Med `null` bildas den ur namnet: NFKD utan tecken (å och ä blir a, ö blir o), gemener, allt annat blir ett bindestreck, högst 48 tecken, och `spel` när resultatet är för kort eller reserverat. Första lediga av `bas`, `bas-2`, `bas-3` och så vidare tas, och basen kortas så att siffran ryms.
5. Spelet får bolagets valuta. Journal `game.created`.

**Följd:** har spelet bytt namn mellan försöken svarar en upprepning `nyckel_anvand` i stället för det första svaret. Det blir aldrig ett extra spel. En kolumn för det första innehållet övervägdes och ströks.

### Publicera (`spel.publicera`)

1. Spelet: `saknas` eller `borttaget`.
2. Nyckeln söks i `game_versions` oavsett bolag. Annat spel eller annat innehåll ger `nyckel_anvand`. Lika ger den första versionen med `upprepad: true`, också när revisionen har gått vidare. Innehållet är scen, scenversion, de två valen, språk, gränser och tider.
3. Revisionen: `inaktuell`.
4. `Regelprov`: spelets egen speltyp, språk `en` eller `sv`, `forval` som `^[a-z][a-z0-9-]{0,39}$`, varje belopp ett säkert heltal delbart med 100, minst över noll, högst inte under minst, `sidoMaxMinor` över noll, påfyllning från noll, 1 till 12 marker som inte är under minsta insatsen, insats- och beslutstid 1–600 000 ms, ledtid 0–60 000, korttid 1–60 000. Annars `ogiltigt`.
5. `Scenprov`: fel form ger `ogiltigt`. `godkand` som inte är `true`, eller `blocked`, ger `scen_ej_godkand`. `unclear` går.
6. Bordets form (`ogiltigt`): `valtBordsform` saknas fast `tableDesignId` är satt, den är satt fast `tableDesignId` är `null`, eller dealern är `film` och `valtBordsform` skiljer sig från `bordsform`.
7. Scenen: bolaget ska ha den. En återkallad eller avvecklad scen går bara om spelets **nuvarande** version använder den. Annars `scen_ej_tilldelad`. Därefter ska scenversionen finnas, annars `scen_ej_godkand`.
8. Scenversionens dealer, och bakgrunden och bordet, var för sig: finns i någon version av en tilldelad scen som varken är återkallad eller avvecklad, eller visas redan av spelets nuvarande version. Annars `scen_ej_tilldelad`. `null` prövas som scenversionens egen bakgrund och eget bord. Det går alltid i en scen som bolaget får välja, och sparas som tomt.
9. Ny version med nästa nummer, pekaren och revisionen, journal `game.published` med version, scen, val, språk och förval.

Publiceringen öppnar aldrig spelet, och ett pausat spel förblir pausat. Dörren läser inte `studio.table_designs` eller `studio.backgrounds`. Formerna kommer i `Scenprov`, som `innehall/scener` bygger i etapp 5.

### Läget (`spel.lage`)

| Från | `live` | `paused` |
|---|---|---|
| `draft`, utan version | `opublicerat` | `opublicerat` |
| `draft`, med version | Öppnas | Pausas |
| `live` | Ingen ändring | Pausas av den som trycker: `scout` eller `operator` |
| `paused` av `operator` | Öppnas av bolaget eller Scout | Bolaget: ingen ändring. Scout: tar över pausen |
| `paused` av `scout` | Scout öppnar. Bolaget: `scout_paus` | Ingen ändring, för båda |
| `paused` av `erasure` | `radering_paus` | `radering_paus` |
| `removed` | `borttaget` | `borttaget` |

Ett annat ord än `live` och `paused` ger `ogiltigt`. Revisionen prövas före läget, så en gammal sida får alltid `inaktuell`. Journal `game.opened` eller `game.paused`.

### Tilldelningen (`scen.tilldela`, läsningen `scen.lasa`)

- `tilldelaScen`: en tom lista eller fler än 1000 bolag ger `ogiltigt`. Id:n görs om till gemener, dubbletter tas bort, och **alla lås tas i id-ordning innan någon rätt prövas**. En okänd eller avvecklad scen (`status` skild från `active`) ger `saknas`. Ett bolag som redan har scenen ändras inte och får ingen journalrad. En återkallad tilldelning öppnas igen med ny tid. Ett fel för ett bolag fäller hela anropet.
- `aterkallaScen`: sätter tiden. Ingen tilldelning ger `saknas`, redan återkallad ändrar inget. Inget spel stoppas.
- `lasTilldelade`: också återkallade, i ordning efter tilldelningens tid. Namnet är scenens.
- Journal `scene.assigned` och `scene.revoked`, en per ändrat bolag.

### Adress och namn (`spel.adress`)

- `bytAdress`: samma adress ändrar inget. Ett annat spels namn, nu eller förut, ger `adress_upptagen`. Spelets eget gamla namn tas tillbaka. Ett nytt namn när spelet redan har tio gamla ger `for_manga_namn`. Den gamla raden blir `previous` **innan** den nya blir `current`, eftersom ett index bara tillåter en.
- `bytNamn`: adressen ändras inte.
- Journal `game.address` med från och till, och `game.renamed`.

### Borttagningen (`spel.tabort`, `bolag.tabort`)

- **Förkontrollen** ger fasta ord, och ytan översätter dem. Spel: `tarBort` `['spel']`, `paverkar` `['oppet']` när spelet är spelbart nu, annars tom. Bolag: `tarBort` `['bolag', 'spel']`, `paverkar` namnen på spelen som försvinner. `behaller` är `BORTTAGNING_BEHALLER` ur `grund/bolag`. `kraver` är tom, utom för Scouts eget bolag: `tillaten: false` och `['eget-bolag']`.
- **Kvittot** är `innehallshash` över id, namn och revision, och för ett spel också om det är öppet. För ett bolag: bolagets, och id och revision för varje spel som inte är borttaget, sorterat på id. Ett nytt, ändrat eller borttaget spel gör kvittot ogiltigt.
- Förkontrollen skriver inget. Den går i en skrivande transaktion, eftersom kvittot ska läsas under låset.
- **Ordningen vid borttagning:** lås och rätt, `borttaget`, kvittot (`inaktuell`), namnet exakt (`fel_namn`), sedan raden.
- Spelet blir `removed`, pausen töms, `removed_at` sätts. Journal `game.removed`. Adresser och versioner står kvar, så namnet är upptaget för alltid. Ett spel pausat med `erasure` får tas bort.
- `taBortBolagMedSpel` tar varje spel först, med en journalrad var, och anropar sist `taBortBolag` med bolagets revision läst under låset. Scouts eget bolag nekas (`nekad`) innan något skrivs.
- Rundor som pågår spelas klart av spelbordets klocka (steg 6).

### Läsningarna

- **Spelbart** är ett enda SQL-villkor i `spelbart.ts`: bolaget är aktivt, spelet är `live`, versionen finns och speltypen finns i `SPELTYPER`. Lobbyn, uppslaget, spelstarten, `oppet` och chefens `spelbart` läser samma text. En återkallad scen ändrar det inte.
- **`lasBolagslista`:** aktiva bolag med minst ett spelbart spel, i namnordning. Ett bolag vars adress står i `UPPTAGNA` är inte med. Över 1000 bolag eller 256 KB ger `lagring`.
- **`lasBolagslobby`:** `arBolagsslug` prövas före frågan. En fråga. Ett aktivt bolag utan spelbara spel ger en tom lista. Okänt, avstängt och borttaget bolag ger `saknas`. Över 128 spel eller 256 KB, räknat i UTF-8, ger `lagring`. Stillbilden är scenens, bara ur det publika lagret, annars `null`. Svaret går genom `provaBolagslobby`.
- **`slaUppAdress`:** fel form ger `saknas` utan fråga. En fråga annars. Nuvarande namn ger spelet, ett gammalt ger hela den nya sökvägen. Ej spelbart ger `saknas`. Också ett lagringsfel ger `saknas`, med orsaken i felet så att loggen kan skilja dem.
- **`lasSpelstart`:** ej spelbart ger `saknas`, lagringsfel ger `lagring`.
- **`lasSpelversion` och `lasAktuellVersion`** körs av `spelserver` och får bara läsa `publish.games`, `publish.game_versions` och `identity.operators`. En fryst version går att läsa i alla lägen, också för ett borttaget spel.
- **`lasChefensSpel`** (`spel.lasa_alla`): alla bolag som inte är borttagna, också avstängda och bolag utan spel. Inga borttagna spel. Över 1000 bolag eller 2 MB ger `lagring`.
- **`lasBolagetsSpel`** (`spel.lasa`): utkast och pausade med, inte borttagna.
- Inget kapas någonsin. För mycket är ett fel.

### Rättat mot `dorrar.md`

| Punkt | Här | Skäl |
|---|---|---|
| `publiceraVersion`, `Spelversion` och `publicerat` får `backgroundId` och `tableDesignId` | Båda får vara `null` | Beslutat i 2.9. Signaturen där saknar dem |
| `sidoMaxMinor` ska vara över noll | Databasen godtar noll | Steg 6 nekar noll när rundan startar. Ett sådant spel hade gått att publicera men aldrig att spela |
| `skapaSpel` nekar spel nummer 129 med `ogiltigt` | Ny regel | Annars kan ett bolag stänga sin egen lobby |
| `tilldelaScen` nekar tom lista, fler än 1000 bolag och en avvecklad scen | Ny regel | Listan har samma tak som bolagen |
| `slaUppAdress` ger `saknas` också vid lagringsfel | Orsaken finns i felet | O5 och det gamla fallet på rad 136 |
| Konstruktorn för `PubliceringsFel` | Som `BolagsFel` och `FilFel` | Statusen ska inte gå att välja |

## 4. Proven

### Gamla prov

| Gammal provfil | Fall | Tas in | Ny plats i `prov/` | Del |
|---|---:|---:|---|---|
| `apps/admin/test/operators/partner-table-actions.test.mjs` | 2, det ena med 11 delprov | 7 delprov | `lage.test.ts` 5, `publicera.test.ts` 2 | 2, 1 |
| `apps/admin/test/rooms/room-lifecycle.test.mjs` | 13 | 5 | `lage.test.ts` | 2 |
| `test/fixtures/room-game-config-sql-checks.mjs` | 0 `test()`, egna kontroller | 4 nya fall ur rad 93–132 | `samtidigt.test.ts` 2, `publicera.test.ts` 2 | 1 |
| `test/operators/operator-portal-postgres.mjs` | 14 | 7 | `adressbyte.test.ts` | 3 |
| `test/operators/public-operators.mjs` | 7 | 6 | `lobby.test.ts` | 4 |
| `test/operators/table-address-api.mjs` | 9 | 6 | `uppslag.test.ts` | 4 |
| `test/operators/table-address-postgres.mjs` | 4 | 3 | `uppslag.test.ts` | 4 |
| `apps/web/test/table-address.mjs` | 4 | 1 | `adress.test.ts` | 0 |
| **Summa** | | **39** | | |

Därtill `test/storage/database-roles.mjs:481` till `publicera.test.ts` (1). Skriv det gamla fallets fil och rad i en kommentar vid varje övertaget fall.

**`partner-table-actions`** (raden är delprovets första rad):

| Rad | Beslut | Plats |
|---|---|---|
| 104, 142 | Flaggorna finns inte. Kravet blir: ett nytt spel går inte att publicera utanför tilldelningen, och ett nekat fält lämnar allt orört. Listorna `limitPresets` och `languages` per bolag är strukna: bolaget väljer fritt bland nivåerna i `provaRegler` och språken `en` och `sv` | `publicera.test.ts` (1) |
| 128 | Utkast finns inte. Kravet blir: ett spel utan version går inte att öppna, och går att öppna efter publiceringen | `lage.test.ts` (2) |
| 153 | Pausat spel lämnar lobbyn. Provas mot `spelbart.ts` villkor i databasen, inte mot `lobby.ts` | `lage.test.ts` (2) |
| 208 | Bolaget häver aldrig Scouts paus, bara sin egen | `lage.test.ts` (2) |
| 239 | Rollen och bolaget läses om under låset | `lage.test.ts` (2) |
| 271 | En roll utan rätt pausar inte | `lage.test.ts` (2) |
| 63, 81, 89, 276 och testet på 308 | Stryks: dealer, utseendeutkast och migrering 022 finns inte | – |

**`room-lifecycle`:** rad 87 (paus och öppning), 106 (journalen namnger spelet och läget), 121 (annat bolag och gammal revision), 127 (fel i journal rullar tillbaka) och 142 (påhittad aktör: ett objekt som inte kommer ur en inloggning nekas) tas in. HTTP-delen av 142 hör till ytans rutt. Resten stryks: arkiv, paketens kodning och frysta ankare finns inte.

**`operator-portal-postgres`:** 115, 141, 154, 172, 236, 245 och 263 tas in. 245 blir "ett borttaget spels namn leder ingenstans men är upptaget". 263 blir "ett id med fel form ger `saknas`, en adress med fel form `ogiltigt`". 55, 91, 274 och 302 (migrering 028) och 195, 313 och 350 (logga och färg) stryks.

**`public-operators`:** alla utom rad 48 (lokal fixtur utan databas). **`table-address-api`:** 43, 63, 79, 93, 110 och 136. Rad 43 och 79 prövar träffen, inte svaret 307. Fel speltyp på rad 79 kan inte hända med en speltyp och skrivs när nästa kommer. **`table-address-postgres`:** 56, 84 och 98. Rad 98 räknar frågorna: en.

### Kraven som steg 4 lämnade vidare

| Gammalt fall | Kravet | Plats |
|---|---|---|
| `partner-session` rad 639, 696, 702 och `partner-admin-workspace` rad 343 | Behörighet som dras in mellan läsning och lås ger nej och ingen skrivning | `publicera.test.ts` (1) |
| `partner-session` rad 665 | Allt i publiceringen går på samma anslutning, utan inre BEGIN | `publicera.test.ts` (1) |
| `partner-admin-workspace` rad 310 | Bolagslåset före skrivningen. Scouts person står med sin egen identitet i journalen | `publicera.test.ts` (1) |
| `partner-permission-matrix` rad 280 | Varje roll mot varje skrivning | Behörighetsraderna, alla delar |
| `operator-audit` rad 96, 99 | En publicering ger exakt en journalrad av rätt slag | `publicera.test.ts` (1) |
| `partner-team-api` rad 420 | Läsaren ser publiceringarna genom `lasJournal`, men inte resten av journalen | `publicera.test.ts` (1) |

### Nya prov

**S** betyder att provet ska ses falla en gång när skyddet tas bort i en tillfällig kopia. Skriv i kvittot vilket skydd det var.

| Fil | Krav | Fall | Del |
|---|---|---|---|
| `schema-publicering.test.ts` i `grund/databas/prov` | U1 | **S** `030`: `webb`, `studio` och ägaren kan inte flytta pekaren bakåt eller tömma den, inte heller för ett borttaget spel. Samma version går | 0 |
| samma | U4 | `032`: ett okänt id nekas av rätt nyckel, tomt går, och fältet är fast efteråt | 0 |
| `adress.test.ts` | Adress | Formen, de reserverade namnen, 200 tecken, ingen avkodning, dubbelt och okänt spel ger `null` | 0 |
| `adress.test.ts` | Form | Koden och databasens spärr ger samma svar för samma lista av adresser | 0 |
| `gemensamt.test.ts` | Grunden | **S** `sparaSpel` med gammal revision ger `inaktuell` och ingen journalrad. Ett annat bolags spel och ett okänt ger samma svar. En skrivning utan bolagets lås nekas. Namnets regler, ett fall var | 0 |
| `gemensamt.test.ts` | Hjälpen | `provaRader` och `provaJournalfel` faller för en rad med fel svar, så att de går att lita på | 0 |
| `skapa.test.ts` | U3 | Samma nyckel ger samma spel. Annat namn, annan adress och annat bolag ger `nyckel_anvand`. Ett borttaget spels nyckel ger `borttaget` | 1 |
| `skapa.test.ts` | Adress | `null`: å, ä, ö, emoji, långt namn, reserverat namn, upptaget namn och ett borttaget spels namn | 1 |
| `skapa.test.ts` | Tak | Spel 129 nekas, och borttagna spel räknas inte | 1 |
| `publicera.test.ts` | U1 | **S** UPDATE och DELETE på `game_versions` nekas för `webb` och `studio` | 1 |
| `publicera.test.ts` | U2 | **S** Fel vid versionen, pekaren och journalen, ett fall var: inget av de tre finns kvar | 1 |
| `publicera.test.ts` | U4 | **S** Scen utanför tilldelningen, och scen som återkallas mellan läsning och lås: nej. Nytt spel med återkallad scen: nej | 1 |
| `publicera.test.ts` | U4 | **S** Ett spel vars nuvarande version använder en återkallad scen får en ny version med annan gräns och annat språk. En ny version av den återkallade scenen ger inget nytt. En avvecklad scen svarar likadant | 1 |
| `publicera.test.ts` | U4 | **S** Valet: bakgrund och bord ur en annan tilldelad scen går. `null` sparas som tomt. Utanför tilldelningen, eller bara i en återkallad scen, nekas var för sig. Ett spel som redan använder dem får behålla dem, både när valet står i kolumnen och när det är scenens eget. `null` i en återkallad scen nekas när spelet inte redan visar scenens egna | 1 |
| `publicera.test.ts` | Avgörande 7 | **S** Bordets form: de tre nekade fallen var för sig. Film med samma form går. Docka med annan form går | 1 |
| `publicera.test.ts` | U4 | Scenprov som saknas, inte är godkänt, är `blocked` eller gäller en okänd version. `unclear` går | 1 |
| `publicera.test.ts` | R7 | **S** Utan `Regelprov`, och ett fall per regel i steg 4 under "Publicera" | 1 |
| `publicera.test.ts` | Belopp | Samma nekade tal prövas med ren SQL mot `game_versions_whole` och `game_versions_smallest_chip` | 1 |
| `samtidigt.test.ts` | U3 | **S** Två anslutningar skapar med samma nyckel, och två publicerar med samma nyckel: en rad, samma svar | 1 |
| `samtidigt.test.ts` | U2, B3 | **S** Två publicerar från samma revision: en vinner, en får `inaktuell`, en ny version | 1 |
| `samtidigt.test.ts` | B3 | Publicering och paus samtidigt i samma bolag går efter varandra. I två bolag väntar de inte på varandra. Pausen skrivs med ren SQL under bolagets lås, så att provet inte väntar på del 2 | 1 |
| `lage.test.ts` | U6 | **S** Varje ruta i tabellen "Läget", för bolaget och för Scout. Ingen häver `erasure` | 2 |
| `lage.test.ts` | U6 | **S** Två anslutningar öppnar och pausar från samma revision: en vinner | 2 |
| `tilldelning.test.ts` | U4 | **S** Tre bolag i ett anrop: tre rader och tre journalrader. Ett okänt bolag i listan: inget tilldelat. En upprepning ändrar inget | 2 |
| `tilldelning.test.ts` | Lås | **S** Två anrop med samma bolag i omvänd ordning låser sig inte | 2 |
| `tilldelning.test.ts` | U4 | Återkalla och ge tillbaka. Ett öppet spel står kvar öppet när scenen återkallas | 2 |
| `adressbyte.test.ts` | Adress | **S** Två spel byter samtidigt till samma namn: ett får det | 3 |
| `adressbyte.test.ts` | Namn | Nytt namn lämnar adressen. Samma namn ger ingen journalrad | 3 |
| `borttagning.test.ts` | U7 | **S** Spel: utan kvitto, gammalt kvitto, fel namn, och ändrat efter förkontrollen. Efteråt finns versioner, adresser och journal kvar | 3 |
| `borttagning.test.ts` | U7 | **S** Bolag: samma fyra, och ett femte: ett spel som skapats efter förkontrollen. Efteråt är inget av bolagets spel `live` | 3 |
| `borttagning.test.ts` | U7 | **S** Fel i sista steget lämnar bolaget och spelen orörda. Scouts eget bolag nekas utan skrivning | 3 |
| `lobbyform.test.ts` | O4 | **S** Ett okänt fält på ett spel följer aldrig med. Okänt fält på toppnivån, dubbla id och 129 spel nekas | 4 |
| `lobbyform.test.ts` | Webbläsaren | `adress.ts`, `lobbyform.ts` och `tak.ts` importerar inget ur `node:`, `pg` eller `grund/databas` | 4 |
| `lobby.test.ts` | O4 | **S** Utkast, pausat, borttaget, avstängt och borttaget bolag syns inte. Ett ospelbart spel döljer inte de andra | 4 |
| `lobby.test.ts` | Tak | 1001 bolag, 129 spel och för många byte ger `lagring`, aldrig en kortare lista. Lobbyn ställer en fråga | 4 |
| `uppslag.test.ts` | O5 | **S** Okänt bolag, okänt spel, stängt spel, ogiltig adress och lagringsfel ger samma kod, status och text i `slaUppAdress` | 4 |
| `uppslag.test.ts` | Öppet | **S** `oppet` är falskt för pausat och borttaget spel och för avstängt och borttaget bolag, ett fall var, men versionen kommer ut | 4 |
| `uppslag.test.ts` | O7 | `lasSpelversion` och `lasAktuellVersion` går som `spelserver`. Rollen når inte `publish.game_addresses`, och `dealerworker` når inget i `publish` | 4 |
| `chef.test.ts` | U6 | Chefens `spelbart` är samma svar som lobbyn för varje spel i fixturen. Avstängda bolag syns, borttagna inte. Bolagets lista har utkast, pausade och valet | 4 |
| Varje dels rader | O1, B1, U5, U6 | **S** Behörighetsraderna: varje funktion mot varje person, se nedan | 1–4 |
| Varje dels rader | B4 | **S** Utan journalraden är inget skrivet, för varje skrivande funktion | 1–3 |
| `behorighet.test.ts` | O1 | Varje funktion i dörren har en rad eller ett skäl. En ny funktion utan rad fäller provet | Hopsättningen |
| `dorr.test.ts` | Dörren | De tre dörrarna släpper ut exakt de här namnen, och ingen inre fil går att nå | Hopsättningen |

**Behörighetsraderna.** Varje del skriver sina i `prov/rader/<del>.ts` och kör dem med `provaRader` och `provaJournalfel` ur `prov/hjalp.ts`, i ett av sina egna prov. Svaret per person står utskrivet och räknas aldrig fram ur rättslistan:

| Funktion | Bolagets admin | Bolagets läsare | Annat bolags admin | Scout, chef | Scout, utvecklare | Spelare |
|---|---|---|---|---|---|---|
| `skapaSpel`, `publiceraVersion`, `bytAdress`, `bytNamn` | ja | `nekad` | `saknas` | `nekad` | ja | `nekad` |
| `sattLage` | ja | `nekad` | `saknas` | ja | `nekad` | `nekad` |
| `provaBorttagning`, `taBortSpel`, `provaBolagsborttagning`, `taBortBolagMedSpel` | `nekad` | `nekad` | `saknas` | ja | `nekad` | `nekad` |
| `tilldelaScen`, `aterkallaScen` | `nekad` | `nekad` | `saknas` | ja | ja | `nekad` |
| `lasTilldelade`, `lasBolagetsSpel` | ja | ja | `saknas` | ja | ja | `nekad` |
| `lasChefensSpel` | `nekad` | `nekad` | `nekad` | ja | ja | `nekad` |

För funktioner med `gameId` anropas också det egna bolagets id med ett annat bolags spel. Svaret ska vara exakt detsamma som för ett okänt id. Stämmer en ruta inte med `grund/bolag` gäller `grund/bolag`, och skillnaden skrivs i kvittot.

**Hur proven körs**

- Lås och samtidighet går mot riktig PostgreSQL 18 (`varld(t, { riktig: true })`). Resten går i PGlite.
- `node verktyg/prov.ts grund/publicering`, `node verktyg/prov.ts grund/databas` och `node prov/databas/kor.ts grund/publicering grund/databas grund/bolag grund/filer`.
- Fixturen ändras inte. Den har ett enda bord, och bolag A har bara den första scenen. Prov som behöver ett eget bord, en egen bakgrund eller en egen scen använder `egenScen`.
- Spelens id:n i fixturen: ett öppet, ett pausat av bolaget och ett borttaget i bolag A, ett öppet i bolag B. Det borttagna har bara en `previous`-adress.

## 5. Beroenden

| Paket | Version | Sort | Varför |
|---|---|---|---|
| `@scout/grund-databas` | 0.0.0 | beroende | `Tx`, `Las`, `SakertFel`, `innehallshash` |
| `@scout/grund-bolag` | 0.0.0 | beroende | Låset, rätten, journalen, `./slug` och `./borttagning` |
| `@scout/prov-databas` | 0.0.0 | utveckling | Databas i proven |
| `@scout/prov-fixtur` | 0.0.0 | utveckling | Fixturen och riktiga aktörer |

Inga nya beroenden utifrån, så ingen version behöver väljas. `grund/publicering` läser inte `grund/konton` (typen `Aktor` kommer genom `grund/bolag`), inte `spel` och inte `innehall`, inte ens i prov.

## 6. Ändringar i `granser.json`

Bara två listor avviker från plan-5, avsnitt 6. Förberedelsen lägger till raderna, i `rena` sist och i den andra direkt efter `grund/bolag/borttagning.ts`:

```json
"rena": ["…", "grund/publicering/adress.ts", "grund/publicering/lobbyform.ts"]
```

```json
"aldrig_i_webblasaren": ["…", "grund/bolag/borttagning.ts", "grund/publicering/index.ts", "grund/publicering/lagring", "grund/ingress", "…"]
```

Det här står redan rätt och rörs inte: `mappar` (`grund/publicering` läser `grund/bolag`), `dorrar` (`grund/bolag/borttagning.ts`), alla fyra `publish.*` med `grund/publicering` som ägare och inga läsare, och läsaren `grund/publicering` på `identity.operators`, `studio.scenes`, `studio.scene_versions` och `studio.scene_files`.

Paketet får **inte** läsa `studio.table_designs`, `studio.backgrounds`, `identity.journal`, `identity.accounts` eller något i `play`. `tak.ts` behöver ingen rad, eftersom kontrollen följer det en ren fil läser.

## 7. Förberedelsen

En byggare gör det här ensam, före delarna. Bara förberedelsen och hopsättningen rör delade filer. Två andra arbetskopior ändrar samma filer (040 och 060), så ändra så lite som möjligt och skriv varje ändrad rad ordagrant i kvittot.

**I `grund/publicering`:**

1. `package.json` med dörrarna `.`, `./adress` och `./lobbyform`, och beroendena i avsnitt 5. Formen är som i `grund/bolag/package.json`.
2. **Färdiga:** `typer.ts`, `fel.ts`, `tak.ts`, `adress.ts`, `lagring/spelbart.ts`, `lagring/gemensamt.ts`, `prov/adress.test.ts`, `prov/gemensamt.test.ts` och `prov/hjalp.ts`.
3. `index.ts` med alla exporter ur avsnitt 3. Den ändras inte efteråt.
4. **Skal** för `lobbyform.ts` och de åtta andra filerna i `lagring/`: rätt signatur och en kropp som kastar, med kommentaren `// Inte skriven än.`. Då är typkontrollen grön från start, och varje del byter bara sina egna kroppar.
5. `LAS-MIG.md`: dörrarna, ordningen i en skrivning, ett exempel på `provaRegler`, `publiceraVersion` och `sattLage` i en transaktion, och det mappen aldrig gör:
   - öppnar aldrig en egen transaktion och tar inget annat lås än bolagets
   - ändrar aldrig en publicerad version
   - räknar aldrig ut en gräns eller en tid själv, och läser aldrig `spel` eller `innehall`
   - säger aldrig att ett annat bolags spel finns
   - kapar aldrig en lista
   - raderar aldrig en rad

`lagring/gemensamt.ts`:

```ts
export type Spelval = { operatorId: string; gameId: string };
export type Andring = { namn?: string; lage?: Exclude<Spellage, 'draft'>; pausadAv?: Spel['pausadAv']; version?: number };
export type Rad = { handling: Handling; detalj: object; requestId: string };
export const SPELKOLUMNER: string;                                  // kolumnerna i Spel, med g och a som namn
export const SPELKALLA: string;                                     // publish.games g och nuvarande adress a. Ett borttaget spel kan sakna adress
export function tolkaId(varde: unknown): string | null;             // id i gemener, null vid fel form
export function kravNyckel(requestId: string): string;              // fel form: ogiltigt, före all SQL
export function stadatNamn(varde: unknown): string;                 // trimmat, 1 till 100 tecken, inga osynliga: annars ogiltigt
/** Tar låset i en skrivande transaktion, prövar rätten och ger bolaget. */
export function oppnaBolag(tx: Tx, aktor: Aktor, operatorId: string, ratt: Ratt): Promise<Bolag>;
export function lasSpel(tx: Tx, val: Spelval): Promise<Spel | null>;
export function kravSpel(tx: Tx, val: Spelval): Promise<Spel>;      // saknas eller borttaget
export function kravRevision(spel: Spel, expectedRevision: number): void;   // inaktuell
/** Den enda som ändrar en rad i publish.games: revisionen upp ett, raden i journalen, och spelet som det blev. */
export function sparaSpel(tx: Tx, aktor: Aktor, fore: Spel, till: Andring, rad: Rad): Promise<Spel>;
/** För läsningarna som tar Las: PubliceringsFel går igenom, allt annat blir lagring. */
export function medLagringsfel<T>(lasning: () => Promise<T>): Promise<T>;
```

- `oppnaBolag` anropar `lasBolagEnsam` först när transaktionen skriver, annars `hittaBolag`, och sedan `kravBehorighet`. Ett okänt bolag ger `saknas`.
- `sparaSpel` skriver med `WHERE id = … AND operator_id = … AND revision = …` och kastar `inaktuell` om ingen rad ändrades. Läget `removed` sätter också `removed_at`.

`lagring/spelbart.ts` har `SPELBART`, villkoret som SQL med `o` för bolaget och `g` för spelet, byggt av `SPELTYPER`:

```sql
o.status = 'active' AND g.status = 'live' AND g.current_version IS NOT NULL AND g.kind IN ('blackjack')
```

`prov/hjalp.ts` går inte att låna ur `grund/bolag/prov`, så den skrivs här med samma form:

```ts
export type Varld = { admin: Databaspool; webb: Databaspool; som(roll: Roll): Databaspool;
  aktor(vem: Provperson, vy?: 'chef' | 'utvecklare'): Promise<Aktor> };   // sparar aktören, inloggningen tar en stund
export function varld(t: TestContext, val?: { riktig?: boolean }): Promise<Varld>;
export function skriver<T>(v: Varld, arbete: (tx: Tx) => Promise<T>): Promise<T>;
export function laser<T>(v: Varld, arbete: (tx: Tx) => Promise<T>): Promise<T>;
export function utfall(arbete: () => Promise<unknown>): Promise<string>;   // ja, eller felets kod
export function journalen(v: Varld): Promise<readonly Rad[]>;
export function avtryck(v: Varld): Promise<unknown>;                       // hela publish, bolagens rader och journalen
export function vantarPaLas(v: Varld, antal: number): Promise<void>;
/** Det enda stället utanför spel som bygger ett Regelprov. */
export function regelprov(andrat?: { sprak?: 'en' | 'sv'; granser?: Partial<Granser>; tider?: Partial<Tider> }): Regelprov;
export function scenprov(andrat?: Partial<Scenprov>): Scenprov;
/** En egen scen med egen bakgrund och eget bord, inlagd som admin och tilldelad de bolag som anges. */
export function egenScen(v: Varld, u?: { bolag?: readonly string[]; bordsform?: string }):
  Promise<{ sceneId: string; sceneVersion: number; backgroundId: string; tableDesignId: string }>;
export type Svar = 'ja' | 'nekad' | 'saknas';
export type Behorighetsrad = { namn: string; handling: Handling | null;    // null: läser bara
  svar: Readonly<Record<'aAdmin' | 'aLasare' | 'bAdmin' | 'chef' | 'utvecklare' | 'spelare', Svar>>;
  gor(tx: Tx, aktor: Aktor, val: Spelval): Promise<unknown>;
  medSpel: boolean };                                                       // sant: prövas också med ett annat bolags spel
/** Kör varje rad i en egen transaktion som alltid rullas tillbaka, så att raderna inte påverkar varandra. */
export function provaRader(v: Varld, rader: readonly Behorighetsrad[]): Promise<void>;
/** Med en spärr på identity.journal faller varje skrivande rad och inget är skrivet. Utan den blir det exakt raden handling. */
export function provaJournalfel(v: Varld, rader: readonly Behorighetsrad[]): Promise<void>;
```

Här betyder `Rad` i `journalen` radtypen ur `grund/databas`.

**I `grund/databas`, och inget mer:**

`schema/030-spelets-version.sql`:

```sql
-- Spelets version går bara framåt. En ny version kan bara läggas till, så pekaren är det enda som går att flytta.
CREATE FUNCTION publish.game_version_forward() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.current_version IS NOT NULL AND (NEW.current_version IS NULL OR NEW.current_version < OLD.current_version) THEN
    RAISE EXCEPTION 'Spelets version går bara framåt' USING ERRCODE = '23514', CONSTRAINT = 'game_version_forward';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER game_version_forward BEFORE UPDATE ON publish.games
  FOR EACH ROW EXECUTE FUNCTION publish.game_version_forward();
```

`schema/032-bolagets-val.sql`:

```sql
-- Bolagets val av bakgrund och bord. Tomt betyder scenens egen. Raden är fast som resten av versionen.
ALTER TABLE publish.game_versions
  ADD COLUMN background_id uuid REFERENCES studio.backgrounds (id),
  ADD COLUMN table_design_id uuid REFERENCES studio.table_designs (id);
```

- `schemakrav.ts`: raderna `30` och `32` runt `31`, under rubriken för steg 5. `030` ligger under en fil som redan finns. Installationen klarar det och skriver "fyller en lucka".
- `UTAN_INDEX` i `prov/schema-baslinje.test.ts`, i bokstavsordning:

```ts
  game_versions_background_id_fkey: 'bakgrunder är fasta',
  game_versions_table_design_id_fkey: 'bordens utseenden är fasta',
```

- **Ingen** rad i `03-rattigheter.sql` eller `roller/matris.ts`. Rätterna på `publish.game_versions` gäller hela tabellen, och triggerfunktioner räknas inte i matrisen.
- Nya fall i `prov/schema-publicering.test.ts` enligt avsnitt 4. Räknar ett annat prov upp schemafilerna rättas bara den uppräkningen.

**I roten:** `granser.json` enligt avsnitt 6. `package-lock.json` genom `npm install`. Bara posten `grund/publicering` och länken `node_modules/@scout/grund-publicering` får tillkomma.

**Klart när** allt är grönt: `npm run typer`, `npm run lint`, `npm run granser`, `npm run form`, `node verktyg/repo.ts`, `node verktyg/prov.ts grund/publicering`, `node verktyg/prov.ts grund/databas` och `node prov/databas/kor.ts grund/databas grund/bolag grund/filer`. Hela `npm run kontroll` körs inte.

## 8. Delarna

| Del | Filer som bara den skriver | Storlek (skattning) |
|---|---|---:|
| **1 Skapa och publicera** (`skapa-och-publicera`) | `lagring/{skapa,publicera}.ts`, `prov/{skapa,publicera,samtidigt}.test.ts`, `prov/rader/skapa-och-publicera.ts` | 35 % |
| **2 Läge och tilldelning** (`lage-och-tilldelning`) | `lagring/{lage,tilldelning}.ts`, `prov/{lage,tilldelning}.test.ts`, `prov/rader/lage-och-tilldelning.ts` | 20 % |
| **3 Namn och borttagning** (`namn-och-borttagning`) | `lagring/{adressbyte,borttagning}.ts`, `prov/{adressbyte,borttagning}.test.ts`, `prov/rader/namn-och-borttagning.ts` | 20 % |
| **4 Läsningarna** (`lasningarna`) | `lobbyform.ts`, `lagring/{lobby,uppslag,chef}.ts`, `prov/{lobbyform,lobby,uppslag,chef}.test.ts`, `prov/rader/lasningarna.ts` | 25 % |

- Alla fyra bygger på förberedelsen och ingen på en annan del. Behöver ett prov något som en annan del skriver, till exempel ett pausat eller återkallat läge, läggs det in med ren SQL som `admin`.
- Delarna rör aldrig `index.ts`, `typer.ts`, `fel.ts`, `tak.ts`, `adress.ts`, `lagring/spelbart.ts`, `lagring/gemensamt.ts`, `prov/hjalp.ts`, `prov/{adress,gemensamt}.test.ts`, `granser.json`, `package-lock.json` eller `grund/databas`. Behövs en ändring där skrivs den ordagrant i kvittot.
- Alla fyra rör behörighet, och 1 till 3 också lås. Inget rör pengar eller spelutfall, men del 1 fryser gränserna som spelet sedan följer.

**Hopsättningen**, ensam efter delarna:

1. `prov/behorighet.test.ts` och `prov/dorr.test.ts`. Funktionerna utan aktör (`lasBolagslista`, `lasBolagslobby`, `slaUppAdress`, `lasSpelstart`, `lasSpelversion`, `lasAktuellVersion`) och den rena koden står med ett skäl i stället för en rad.
2. Ett prov genom hela dörren: tilldela, skapa, publicera, öppna, se spelet i lobbyn, slå upp adressen, pausa och ta bort.
3. Kontrollera att ingen `Inte skriven än` finns kvar.
4. Mutationsproven: varje **S** har setts falla. Kopian tas bort efteråt.
5. Kommandona i avsnitt 7, med `grund/publicering` först i `prov/databas/kor.ts`. Kvittot säger exakt vad som kördes.

## 9. Risker och det som lämnas

| Risk | Sannolikhet 1–5 | Påverkan 1–5 | Vad planen gör |
|---|---:|---:|---|
| Ytan publicerar med ett slarvigt `Scenprov` | 2 | 4 | Beviset gäller en exakt version och prövas mot tilldelningen under låset. Etapp 5 lägger prövning och publicering i en funktion per yta |
| Prövningen av valet missar ett fall: scenens eget bord, återkallad scen, gammalt val | 3 | 3 | Varje fall har ett eget prov, märkt **S** |
| Fyra delar skriver mot en gemensam grund som visar sig fel | 2 | 3 | `gemensamt.ts` och `hjalp.ts` är färdiga och provade i `prov/gemensamt.test.ts` innan delarna startar |
| Tre arbetskopior ändrar `schemakrav.ts`, `UTAN_INDEX` och `granser.json` | 3 | 2 | Få rader, egna rubriker, varje rad ordagrant i kvittot |
| Bolagslåset blir en flaskhals | 2 | 3 | Låset gäller ett bolag och hålls bara under en kort transaktion. Kommandona får bolagets delade lås i steg 8 |
| Lobbyn blir långsam eller för stor | 2 | 2 | En fråga och tre tak. För mycket är ett fel |

**Lämnas vidare**

| Vad | Vart |
|---|---|
| Rundan behåller sin version, version 2 mitt i en runda, skobeviset | Steg 6 |
| Adressen genom motorn och ingressen | Steg 7 |
| Bolagets delade lås för spelets kommandon | Steg 8 |
| `provaScen` i `innehall/scener` som bygger `Scenprov`, och läsningen som räknar upp dealers, bakgrunder och bord | Etapp 5, steg 1 |
| Rutter, svarshuvuden, omdirigering, kroppens fält, och texterna för felkoderna och förkontrollens ord | Etapp 5, steg 2 och 3 |
| Fel speltyp i adressen | När nästa speltyp kommer |
| En ändrad scen ger en ny spelversion per spel (regel 4) | Etapp 6 |
| Vem som häver pausen `erasure` | Etapp 6, med raderingen av en person |

### Till ledaren

1. **`dorrar.md` 2.9** behöver raderna under "Rättat mot dorrar.md". Steg 6:s lokala `Spelversion` stämmer i övrigt ordagrant och får `backgroundId: string | null` och `tableDesignId: string | null` när den byts mot den här.
2. **Spelets namn i historiken** saknar dörr. Etapp 5 räknar med `lasSpelnamn(tx: Tx, bevis: Lasbevis, gameIds: readonly string[]): Promise<ReadonlyMap<string, string>>`. Den byggs inte nu: ingen har avgjort vad beviset ska tillåta för en spelare, ett bolag och Scout, och målbildens lista saknar den.
3. **Lobbyns stillbild** visar scenens egen bakgrund, också när bolaget har valt en annan. En bild per val kräver en ny rendering och är ett beslut för etapp 5.
4. **Avstängt bolag:** Scout kan ta bort ett spel där, men inte pausa det eller återkalla en scen. Regeln står i `grund/bolag`. Den gör ingen skada, eftersom inget spel i ett avstängt bolag är spelbart.
5. **Ordningen för commit:** först `dorrar.md`, `030`, `032`, summorna och `UTAN_INDEX`, sedan paketet.
