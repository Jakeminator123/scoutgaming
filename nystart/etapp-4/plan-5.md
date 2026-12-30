# Etapp 4, steg 5: publicering och filer (förplan)

> **[dorrar.md](dorrar.md) gäller före den här planen.** Texten är rättad mot den: databasens namn och felkoder, `Spelversion` med spel och valuta, `lasAktuellVersion`, `erasure`, filernas felkod och publika lager, bolagets lista och numren 030–032.
>
> **Rättad efter kritiken:** publiceringen kräver ett `Regelprov`, ett bolag tas bort tillsammans med sina spel, en uppladdad fil läses utanför transaktionen, och `lasAktuellVersion` säger om spelet är öppet.
>
> **Rättad 30 december** mot ledarens regler för scen och bolag, mot ägarens svar samma dag och mot kvittona från steg 1: bolaget väljer dealer, bakgrund och bord var för sig (del D, databasfil `032`), en återkallad scen stoppar bara nya val, tilldelningen tar flera bolag i ett anrop, utvecklarens vy tilldelar, och en ändrad scen ger en ny spelversion per spel (etapp 6).

Skriven 29 december 2026 mot facit `09a3002b`, flyttlistan, målbilden och skyddsnätet. Dörrarna är sedan stämda mot de andra stegen i `dorrar.md`, och grundschemat är läst. Inget prov är kört; antalet fall är räknat i filerna.

**Kort**

- Två paket: `@scout/grund-publicering` (spel, versioner, tilldelning, lobby, adress) och `@scout/grund-filer` (privat och publikt lager, filregister, utlämning).
- 34 rader i flyttlistan: 7 till filer, 27 till publicering. Nästan hela publiceringen skrivs om, eftersom de frysta paketen är borta. Filerna flyttas eller binds om.
- Sex delar. Fyra av dem kan börja direkt. Starten och del A och B (filerna) byggs nu.
- En publicering är en transaktion: lås bolaget, läs behörigheten igen, pröva tilldelning och revision, skriv versionen, flytta pekaren, skriv journalen.

## 1. Vad steget levererar

`grund/filer/`

| Fil | Innehåll | Del |
|---|---|---|
| `package.json`, `LAS-MIG.md` | Paketet och dess regler. Dörrar: `.` och `./format` | A |
| `index.ts` | Dörren, bara utskrivna exporter | A |
| `format.ts` | Ren kod: innehållsslag, filtyper, största storlek, sökvägar och prövning av en filpost | A |
| `fel.ts` | `FilFel` | A |
| `cache.ts` | Nedladdningscachen: tak i byte, äldst bort först, fil i bruk skyddas | A |
| `lager.ts` | Privat lager: spara, läsa, pröva metadata, öppna prövad fil, ta bort | A |
| `utlamning.ts` | HTTP-svaret: Range, HEAD, ETag, CSP med sandbox, bilaga | A |
| `aterprov.ts` | 304 och cachehuvuden | A |
| `register.ts` | Rader i `studio.assets` | B |
| `tillstand.ts` | Uppladdningstillstånd för exakt en sökväg, prövningen av den uppladdade filen utanför transaktionen, och slutanropet som registrerar | B |
| `publikt.ts` | Publika lagret: sökväg med sha256 i namnet, aldrig överskrivning | B |

`grund/publicering/`

| Fil | Innehåll | Del |
|---|---|---|
| `package.json`, `LAS-MIG.md` | Dörrar: `.`, `./adress` och `./lobbyform` | C |
| `index.ts` | Dörren, bara utskrivna exporter | C |
| `adress.ts` | Ren kod: speltyper, regeln för spelets adress, bygga och läsa `/{bolag}/{spel}/{spelbord}` | C |
| `lobbyform.ts` | Ren kod: lobbyns form och prövning av ett svar | C |
| `fel.ts` | `PubliceringsFel` | C |
| `lagring/spelbart.ts` | Den enda prövningen av om ett spel går att spela. Lobbyn, chefens lista och spelstarten läser den | C |
| `lagring/skapa.ts` | Skapa spel med begäransnyckel | D |
| `lagring/publicera.ts` | Ny version med bolagets val av bakgrund och bord, pekare och journal | D |
| `lagring/lage.ts` | Öppna och pausa | D |
| `lagring/tilldelning.ts` | Scout tilldelar en scen till ett eller flera bolag och återkallar, bolaget läser sina | D |
| `lagring/adressbyte.ts` | Byta bordsnamn, gamla namn hålls reserverade | E |
| `lagring/borttagning.ts` | Förkontroll med kvitto, borttagning av ett spel, och borttagning av ett bolag med alla dess spel | E |
| `lagring/lobby.ts` | Publika listan över bolag och spel | F |
| `lagring/uppslag.ts` | Adress till spel, och de tre läsningarna av en spelversion | F |
| `lagring/chef.ts` | Chefens lista över bolag och spel, och bolagets lista över sina egna | F |

Skälet till mappen `lagring/`: publiceringens SQL tar emot en transaktion och behöver bara typer ur `grund/databas`. Typer följs inte i webbläsarprovet, så filerna måste spärras med en egen rad i `granser.json` (avsnitt 6).

Rutter, sidor och cookies hör till ytorna i etapp 5. Steget levererar ingen `Request`-hanterare utom filutlämningen.

## 2. Flyttlistan rad för rad

### grund/filer

| Gammal fil | Ny fil | Sätt | Del | Vad som följer med |
|---|---|---|---|---|
| `packages/shared/studio-error.mjs` | `fel.ts` | flytta | A | Meddelande och status. Lagringens egen text kommer aldrig med. |
| `packages/studio-registry/server/blob-reader.mjs` | `cache.ts`, `lager.ts`, `utlamning.ts` | bind om | A | Hela beteendet, delat i tre filer: 400 MB cache, `.part`-fil och sha256 före namnbyte, fingeravtryck av filen, lån så att en fil i bruk aldrig rensas, återläsning efter skrivning, bara nyskapat objekt tas bort vid fel. |
| `packages/studio-registry/server/private-media-contract.mjs` | `format.ts` | bind om | A | 1 GiB, prövning av posten, teckenkodning bara för JSON och glTF. Importen av dealerns identitet, äldre sökvägar och SVG stryks. |
| `packages/studio-registry/server/private-media-revalidation.mjs` | `aterprov.ts` | flytta | A | 304 bara när identiteten stämmer. Fel sparas aldrig i cache. |
| `apps/admin/test/media/registry/cloud-media-store.test.mjs` | `prov/lager.test.ts` | bind om | A | Se avsnitt 4. |
| `apps/admin/test/media/registry/private-media-check.test.mjs` | `prov/cache.test.ts` | flytta | A | Fixturens mp4 byts mot GLB. |
| `test/media/private-media-revalidation.mjs` | `prov/aterprov.test.ts` | flytta | A | Oförändrat. |

`register.ts`, `tillstand.ts` och `publikt.ts` har ingen rad i listan. De är nya och kommer ur [KRAV](../slutdomar/KRAV.md) 1 och 2, datamodellens `studio.assets` och målbildens publika lager.

### grund/publicering, kod

| Gammal fil | Ny fil | Sätt | Del | Vad som är facit |
|---|---|---|---|---|
| `apps/admin/lib/design-preview-catalog.mjs` | `lagring/chef.ts`, `lagring/spelbart.ts` | skriv om | F, C | Samma prövning som vid spelstart. Borttagna bolag syns inte. Högst 1000 bolag. |
| `apps/admin/lib/partner-assignment.mjs` | `lagring/tilldelning.ts`, `lagring/publicera.ts` | skriv om | D | Bara tilldelade scener, prövas igen under låset. Språk en eller sv. Gränser och tider kommer in som ett `Regelprov`, aldrig som egna tal. |
| `apps/admin/lib/partner-table-api.mjs` | `lagring/lage.ts`, `lagring/publicera.ts` | skriv om | D | Behörigheten läses om under låset. Bolaget häver aldrig Scouts paus. Spel utan version kan inte öppnas. Ruttdelen väntar till etapp 5. |
| `apps/admin/lib/permanent-deletion-api.mjs` | `lagring/borttagning.ts` | skriv om | E | Följden visas först, kvitto över lästa revisioner, namnet skrivs in. Bolagsdelen tas också här: `provaBolagsborttagning` och `taBortBolagMedSpel`, som sist anropar `taBortBolag` i `grund/bolag`. Scendelen stryks. |
| `apps/admin/lib/resource-lifecycle-api.mjs` | `lagring/lage.ts` | skriv om | D | Bara `setRoomState` (från rad 102). |
| `apps/admin/lib/rooms/presentation-room-api.mjs` | `lagring/skapa.ts` | skriv om | D | Rad 55–75 och 392–420: samma nyckel ger samma spel, annat innehåll 409, ett borttaget spels nyckel återanvänds inte. |
| `apps/admin/lib/rooms/room-game-config-api.mjs` | `lagring/publicera.ts` | skriv om | D | Rätt bolag, läst revision och journal i en transaktion. Admins skrivväg försvinner. |
| `packages/navigation/game-entry.mjs` | `adress.ts` | bind om | C | Speltyper och `lasSpeltyp`: saknat värde ger blackjack, okänt eller dubbelt ger inget. Rad 99–107 väntar till etapp 5, steg 2. |
| `packages/navigation/table-address.mjs` | `adress.ts` | flytta | C | Adressen läses ordagrant, högst 200 tecken. |
| `packages/operators/server/operator-portal-store.mjs` | `lagring/adressbyte.ts` | skriv om | E | Unik per bolag, gammalt namn reserverat för samma spel, högst tio gamla namn. Logga, accentfärg och inbäddning stryks. |
| `packages/operators/server/public-rooms.mjs` | `lagring/lobby.ts` | skriv om | F | Bara aktiva bolags öppna spel. |
| `packages/presentation/contracts/game-lane-id.mjs` | `adress.ts` | skriv om | C | De reserverade namnen. Formen tas från `table-address-name.mjs`, se beslut nedan. |
| `packages/presentation/contracts/operator-rooms-contract.mjs` | `lobbyform.ts` | skriv om | C | Exakt fältlista. Okända fält skickas aldrig vidare. Högst 128 spel per bolag. |
| `packages/presentation/contracts/presentation-room.mjs` | `lagring/skapa.ts`, `adress.ts` | skriv om | D, C | Namnets regler (trimmat, 1–100 tecken, inga kontrolltecken) och de fyra lägena. |
| `packages/presentation/server/game-entry-selector.mjs` | `lagring/uppslag.ts` | skriv om | F | Rad 43–63: allt okänt, avstängt eller stängt ger samma 404, lagringsfel 503. |
| `packages/presentation/server/room-game-publication.mjs` | `lagring/publicera.ts` | skriv om | D | Rad 163–169, 181–185, 226–238: pekaren flyttas bara från förväntad version. |
| `packages/shared/table-address-name.mjs` | `adress.ts` | flytta | C | Samma form i kod och i databasens spärr. |
| `services/game/operators/public-operator-rooms.mjs` | `lagring/lobby.ts` | bind om | F | Okänt bolag 404, lagringsfel 503. Rad 10–13 klipps. |
| `services/game/operators/public-operators.mjs` | `lagring/lobby.ts` | bind om | F | Demobolagen klipps. Trasig lista blir ett fel. Högst 1000 bolag och 256 KB. |
| `services/game/operators/table-address-api.mjs` | `lagring/uppslag.ts` | skriv om | F | Ogiltig form frågar aldrig databasen. Gammalt namn leder till nuvarande adress. Bara loggen vet varför något saknas. |

Från steg 4:s rad: `packages/operators/server/operator-store.mjs` rad 659–754 är facit för ordningen i `publicera.ts` (del D).

**Löst fall från steg 1:** `test/storage/database-roles.mjs:481` (publicering som tjänstens roll, fasta versioner) till `prov/publicera.test.ts`, del D, med rollerna `webb` och `studio`.

### grund/publicering, prov

| Gammal fil | Ny fil | Sätt | Del |
|---|---|---|---|
| `apps/admin/test/operators/partner-table-actions.test.mjs` | `prov/lage.test.ts`, `prov/publicera.test.ts` | bind om | D |
| `apps/admin/test/rooms/room-lifecycle.test.mjs` | `prov/lage.test.ts` | bind om | D |
| `test/fixtures/room-game-config-sql-checks.mjs` | `prov/samtidigt.test.ts` | skriv om | D |
| `test/operators/operator-portal-postgres.mjs` | `prov/adressbyte.test.ts` | bind om | E |
| `test/operators/public-operators.mjs` | `prov/lobby.test.ts` | bind om | F |
| `test/operators/table-address-api.mjs` | `prov/uppslag.test.ts` | bind om | F |
| `test/operators/table-address-postgres.mjs` | `prov/uppslag.test.ts` | bind om | F |

### Beslut där listan lämnar ett val

| Val | Beslut | Skäl |
|---|---|---|
| Två regler för adressen: `[a-z][a-z0-9-]{0,63}` och 2–48 tecken utan dubbla bindestreck | Den kortare, plus de reserverade namnen `original`, `constructor` och `prototype` | Den har redan en likadan spärr i databasen, ryms i 64 tecken och är vad dagens spelare ser. |
| Skyddsnätets O4 säger att trasig data ger tom lista. De gamla proven kräver 503. | Fel vid lagringsfel och trasig lista. Ett ospelbart spel utelämnas ensamt. | En tom lista ser ut som att bolaget saknar spel. Flyttlistan säger samma sak om klienten. |
| Speltyper | Bara `blackjack` i koden. Databasen får tillåta fler. | Ingen motor kan spela något annat i etapp 4. |
| Radering av fil | Steg 5 tar bara bort ett objekt som den själv just skapat. | Radering av registrerade filer är etapp 6, steg 3. |

## 3. Dörrarna

### @scout/grund-publicering

Alla skrivningar tar en öppen transaktion. Ytan öppnar den, eftersom scenen prövas av `innehall/scener` i samma transaktion och `grund` inte får läsa den.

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
export class PubliceringsFel extends SakertFel { declare readonly kod: FelKod }   // SakertFel ur grund/databas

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
  rattighet: 'cleared' | 'unclear' | 'blocked' };
/** Beviset att talen kommer ur speltypens egna tabeller. Byggs bara av provaRegler i spel/<typ>/spelbord. */
declare const regelprov: unique symbol;
export type Regelprov = { readonly [regelprov]: true; readonly spel: Speltyp; readonly sprak: 'en' | 'sv';
  readonly granser: Granser; readonly tider: Tider };
export function publiceraVersion(tx: Tx, aktor: Aktor, begaran: { operatorId: string; gameId: string;
  expectedRevision: number; regelprov: Regelprov; scenprov: Scenprov;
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
  sprak: 'en' | 'sv'; sceneId: string; sceneVersion: number; granser: Granser; tider: Tider };
export function lasSpelstart(db: Las, gameId: string): Promise<Spelversion>;                    // spelbart nu, för bordssidan
export function lasSpelversion(db: Las, gameId: string, version: number): Promise<Spelversion>; // en fryst version, även pausat spel
/** Pekarens version oavsett läge. null: spelet finns inte eller saknar version. Bordet och tillträdet läser den.
 *  oppet: spelet är live och bolaget aktivt, samma prövning som lobbyn och spelstarten. */
export function lasAktuellVersion(db: Las, gameId: string): Promise<{ version: Spelversion; lage: Spellage; oppet: boolean } | null>;
export function lasChefensSpel(tx: Tx, aktor: Aktor): Promise<readonly { bolag: { id: string; slug: string;
  namn: string }; spel: readonly (Spel & { spelbart: boolean })[] }[]>;
/** Bolagets egen lista, också pausade spel och utkast. */
export function lasBolagetsSpel(tx: Tx, aktor: Aktor, operatorId: string): Promise<readonly (Spel & { publicerat:
  { sceneId: string; sceneVersion: number; sprak: 'en' | 'sv'; granser: Granser; vid: Date } | null })[]>;
```

Reglerna bakom dörren:

- **Ordningen i varje skrivning:** bolagslås, läs om aktör och behörighet, läs spelet i samma bolag, pröva begäransnyckeln, pröva revisionen, skriv, journal. Upprepning med samma nyckel och samma innehåll ger första svaret även när revisionen gått vidare.
- **Vem får vad:** bolagets administratör och Scouts utvecklare skapar, publicerar och byter adress. Den som publicerar väljer dealer, bakgrund och bord var för sig. Bolaget publicerar direkt: Scout godkänner inte först, men kan pausa. Bolagets läsare får bara läsa. Chefen öppnar, pausar och tar bort, men publicerar inte och byter inte namn.
- **Tilldelningen följer av *Lägg ut*.** Rätten `scen.tilldela` finns i båda Scouts vyer. Utvecklaren tilldelar när scenen läggs ut i studions steg 5 (etapp 6), till ett eller flera bolag i samma anrop och med Scout förvalt. Chefens lista visar tilldelningarna, tar bort dem och har *Lägg till* tills studions steg 5 finns. Utan knappen kan inget nytt bolag publicera i etapp 5. Flera bolag i ett anrop är godkänt: lås i id-ordning, en journalrad per bolag, och ett fel för ett bolag fäller hela anropet.
- **Paus:** `scout` hävs bara av Scout. `erasure` hävs av ingen här och ger felkoden `radering_paus`. `removed` är slutgiltigt.
- **`bytNamn`** kräver rätten `spel.adress` och skriver journalraden `game.renamed`. Adressen ändras inte.
- **Belopp:** varje gräns och varje marker är hela kronor, annars `ogiltigt`. Då blir halva insatsen och 3:2 alltid hela ören.
- **Reglerna har ett bevis**, precis som scenen. `Regelprov` byggs bara av `provaRegler` i `spel/blackjack/spelbord` (steg 6), som själv hämtar talen ur nivåns tabell. Påfyllningens belopp ingår. `publiceraVersion` prövar ändå formen, och databasen gör det en gång till.
- **Ett bolag tas bort i en transaktion som ytan öppnar.** `taBortBolagMedSpel` tar bolagslåset, läser om aktören, prövar kvittot och namnet, sätter varje spel som `removed` med en journalrad var och anropar `taBortBolag`. Kvittot gäller bolagets revision och varje spels, så ett nytt eller ändrat spel gör det ogiltigt. Rundor som pågår spelas klart av spelbordets klocka, och insatser som bara är lagda släpps.
- **`oppet`** är sant när spelet är `live` och bolaget aktivt. Det räknas i `spelbart.ts`, samma ställe som lobbyn och spelstarten använder.
- **Bordets rad** skapas av databasen när spelet får sin första version (`040` i steg 6). Publiceringen gör inget för det.
- **Spelbart** betyder: bolaget är aktivt, spelet är `live` och versionen finns. En återkallad scen ändrar inte det.
- **Bolagets val av bakgrund och bord (del D).** `publish.game_versions` får kolumnerna `background_id` och `table_design_id` i `032`. Båda får vara tomma, och tomt betyder scenens egen. `scene_id` och `scene_version` står kvar och bär dealern, rörelseschemat och placeringen. Signaturerna ovan saknar valet, och starten levererar dem som de står. Del D lägger till `backgroundId` och `tableDesignId`, som får vara `null`, i begäran till `publiceraVersion`, i `Spelversion` och i `publicerat`.
- **Dörren prövar valet under låset.** Bakgrunden och bordet ska finnas i någon scen som bolaget är tilldelat och som inte är återkallad, annars `scen_ej_tilldelad`. Ett spel som redan använder dem får behålla dem. Med filmdealer går bara bord i samma form, samma villkor som spelarens meny har. Hur dörren får veta dealerns slag och bordets form avgör ledaren före del D (`dorrar.md`, avsnitt 6).
- **En återkallad scen stoppar bara nya val.** `publiceraVersion` nekar ett nytt val av en dealer, en bakgrund eller ett bord som bara finns i återkallade scener. Ett spel som redan använder dem fortsätter och kan få nya versioner, till exempel ny gräns eller nytt språk. Den främmande nyckeln släpper igenom en återkallad rad, så `revoked_at` prövas i koden, under låset.
- **Läsningen som räknar upp dealers, bakgrunder och bord** ur bolagets tilldelade scener ligger i `innehall/scener` (etapp 5, 5.1 F7), inte här. `lasTilldelade` räknar bara upp scenerna.
- **En ändrad scen ger en ny spelversion per spel.** Läggs scenen ut igen skriver samma transaktion en kopia av varje spels nuvarande version, med den nya scenversionen. Bolagets val följer med oförändrade, och bolaget publicerar inte om. Det byggs i etapp 6 och ändrar inga dörrar här (`dorrar.md`, 2.9).
- **Databasfel** blir `lagring` utan leverantörens text. `inaktuell` och `saknas` avslöjar aldrig ett annat bolags spel; en begäransnyckel som hör till ett annat bolag ger `nyckel_anvand` och inget mer.

**Äger:** `publish.operator_scenes`, `publish.games`, `publish.game_versions` och `publish.game_addresses`. Adressen står bara i den sista, med `state` current eller previous.

### @scout/grund-filer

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
```

- `lamnaUt` prövar inte behörighet. Den som anropar gör det först och läser posten ur registret, aldrig ur adressen.
- `provaUppladdning` läser hela filen och räknar sha256, utan transaktion. Metadata räcker inte, eftersom webbläsaren själv angett dem. En fil får vara 1 GiB, och en transaktion som är overksam i tio sekunder avbryts.
- `slutforUppladdning` är en kort transaktion: den läser om tillståndet under lås, jämför med `Filprov` och skriver raden. Leverantören anropas aldrig inne i en transaktion, inte heller för nyckeln.
- `Slag` är samma lista som spärren på `studio.assets.kind` (punkt 15 i `dorrar.md`, avsnitt 6). En rad med `store` `repo` går att läsa men aldrig att lämna ut.
- Nyckeln skickas in av tjänstens konfiguration. Paketet läser ingen miljövariabel.

**Äger:** `studio.assets` och den nya `studio.upload_permits`.

### Det steget behöver av andra

| Paket | Räknar med | Används av |
|---|---|---|
| `grund/databas` (steg 1) | `Tx` och `Las`; `transaktion(pool, arbete, val?)`; `saktDatabasfel(fel): Lagringsfel` med `kod` och `regel` (`games_create_request`, `game_versions_request`, `game_addresses_pkey` …); `SakertFel`; `bigint` läses som säkert heltal | B, D, E, F |
| `grund/databas` | `innehallshash(varde)`, sha256 av JSON med sorterade nycklar | D, E |
| `grund/bolag` (steg 4) | `lasBolagEnsam(tx, operatorId): Promise<Bolag \| null>` med `Bolag = { id, slug, namn, lage, hus, valuta, revision }`; låset hålls till commit | D, E |
| `grund/bolag` | Typerna `Aktor` och `Ratt`, som bolag släpper vidare ur konton; `kravBehorighet(tx, aktor, operatorId, ratt): Promise<Lasbevis>` som läser session, medlemskap och roll på nytt. Rätter: `spel.skapa`, `spel.publicera`, `spel.lage`, `spel.adress`, `spel.tabort`, `scen.tilldela`, `spel.lasa`, `spel.lasa_alla` | D, E, F |
| `grund/bolag` | `skrivJournal(tx, rad: { operatorId: string \| null; aktor: Aktor; handling: string; slag: string; id: string; fore: number \| null; efter: number \| null; detalj: object; requestId: string }): Promise<void>` | D, E |
| `grund/bolag` | Egen ren dörr `./slug` med `arBolagsslug(varde: unknown): varde is string`, och `BORTTAGNING_BEHALLER` i ren kod | C, E |
| `grund/bolag/borttagning` | `taBortBolag(tx, aktor, u)`. Bara det här paketet får läsa dörren | E |
| `spel/blackjack` (steg 2 och 6) | Inget. `grund` får inte läsa `spel`, inte ens i prov. Ytan anropar `provaRegler` och skickar in svaret. Proven bygger sitt `Regelprov` i `prov/hjalp.ts` med egna tal. | – |
| `prov/fixtur`, `prov/databas` (steg 1) | Två bolag plus Scout, två scener med två versioner var, och `nyProvdatabas(t).som(roll)`. Fixturens två stillbilder ligger i det publika lagret, så lobbyns prov i del F får en stillbild. Ett prov som behöver ett eget bord lägger in det som `.admin`, eftersom ingen tjänsteroll kan skapa bord före `040`. | B, D, E, F |
| `prov/fixtur/aktor` (steg 4) | `provaktor(db, vem, { vy? })` ger en inloggad aktör. Publiceringens prov får inte läsa `grund/konton` | D, E, F |
| `grund/slump` | Behövs inte. Id:n och nycklar är `randomUUID` | – |

Andra steg som läser steg 5: `grund/spelbord` (steg 6) läser `lasSpelversion` och `lasAktuellVersion`. `tjanster/spelserver` (steg 7) läser `lasAktuellVersion`. Ytorna och `innehall/*` läser resten i etapp 5 och 6.

## 4. Proven

### Gamla prov

| Gammal provfil | Fall i dag | Tas in i steg 5 | Ny plats |
|---|---:|---:|---|
| `cloud-media-store.test.mjs` | 23 | 20 | `grund/filer/prov/lager.test.ts` |
| `private-media-check.test.mjs` | 5 | 5 | `grund/filer/prov/cache.test.ts` |
| `test/media/private-media-revalidation.mjs` | 4 | 4 | `grund/filer/prov/aterprov.test.ts` |
| `partner-table-actions.test.mjs` | 2, det ena med 11 delprov | 7 delprov (rad 104, 128, 142, 153, 208, 239, 271) | `grund/publicering/prov/lage.test.ts`, `publicera.test.ts` |
| `room-lifecycle.test.mjs` | 13 | 5 (rad 87, 106, 121, 127, 142) | `prov/lage.test.ts` |
| `room-game-config-sql-checks.mjs` | saknar `test()` | 4 nya fall ur rad 93–132 | `prov/samtidigt.test.ts` |
| `operator-portal-postgres.mjs` | 14 | 7 (rad 115, 141, 154, 172, 236, 245, 263) | `prov/adressbyte.test.ts` |
| `public-operators.mjs` | 7 | 6 (rad 48 stryks) | `prov/lobby.test.ts` |
| `table-address-api.mjs` | 9 | 6 (rad 43, 63, 79, 93, 110, 136) | `prov/uppslag.test.ts` |
| `table-address-postgres.mjs` | 4 | 3 (rad 56, 84, 98) | `prov/uppslag.test.ts` |
| `apps/web/test/table-address.mjs` | – | första fallet, adressens form | `prov/adress.test.ts` |

Delproven på rad 104, 128, 142 och 271 gäller i dag flaggor per bolag (`allow`) och utkast. De finns inte i datamodellen. Kravet blir: inget nytt spel går att publicera utanför tilldelningen, och en roll utan rätt får inte pausa. Listorna `limitPresets` och `languages` per bolag är strukna: bolaget väljer fritt bland nivåerna i `provaRegler` och språken `en` och `sv`. Det är ledarens förval 30 december, och ägaren kan ändra det: en spärr per bolag kräver då en plats i databasen.

`cloud-media-store`, de tre som inte tas in nu:
- Rad 26, publika alias: stryks.
- Rad 47, den riktiga leverantörens omförsök: kräver `@vercel/blob` och tas in i PR:en som lägger till beroendet.
- Rad 65, radering med gravsten: skrivs om i etapp 6, steg 3. SVG-delen på rad 78 vänds till ett prov som nekar SVG.

HTTP-delen av de gamla fallen (metoder, frågor, huvuden) prövar ytornas rutter. I steg 5 prövas samma beslut på funktionen; ruttfallen skrivs i etapp 5.

**Kraven som steg 4 lämnar vidare.** Fallen är skrivna mot frysta paket och skrivs därför som nya prov:

| Gammalt fall | Kravet i steg 5 | Plats |
|---|---|---|
| `partner-session` rad 639, 696, 702 och `partner-admin-workspace` rad 343 | Behörighet som dras in mellan läsning och lås ger nej och ingen skrivning | `publicera.test.ts` |
| `partner-session` rad 665 | Allt i publiceringen går på samma anslutning, utan inre BEGIN | `publicera.test.ts` |
| `partner-admin-workspace` rad 310 | Bolagslåset före skrivningen, Scouts person står med sin egen identitet i journalen | `publicera.test.ts` |
| `partner-permission-matrix` rad 280 | Varje roll mot varje skrivning: 403 och inget ändrat, eller tillåtet | `behorighet.test.ts` |
| `operator-audit` rad 96, 99 | En publicering ger exakt en journalrad av rätt slag | `publicera.test.ts` |
| `partner-team-api` rad 420 | Läsaren ser publiceringarna men aldrig journalens innehåll. Kräver en läsning i `grund/bolag`; steg 5 lämnar bara raden den läser | `publicera.test.ts` |

### Nya prov

Prov märkta **S** ska ses falla en gång när skyddet tas bort, och det skrivs i PR-texten vilket skydd det var.

| Krav | Prov |
|---|---|
| U1 | **S** UPDATE och DELETE på `game_versions` nekas för `webb`, `studio` och för ägaren via triggern. Pekaren kan inte gå bakåt eller till ett annat spels version. |
| U2 | **S** Fel vid version, pekare eller journal: ingen av de tre raderna finns kvar. Ett fall per plats. |
| U3 | **S** Två anslutningar skapar med samma nyckel: ett spel, samma svar. Samma nyckel med annat namn, annan adress eller annat bolag: 409. Detsamma för publicering. |
| U2, 6.2 | **S** Två anslutningar publicerar från samma revision: en vinner, en får `inaktuell`, en ny version. |
| U4 | **S** Bolag A publicerar bolag B:s scen: nej. Tilldelningen återkallas mellan läsning och lås, för ett spel som inte använder scenen: nej. Ett nytt spel med en återkallad scen: nej. |
| U4 | **S** Återkallad scen i utlagt spel: spelet fortsätter, och får en ny version med samma scen, ny gräns och nytt språk. |
| U4 | **S** Bolagets val (del D): en bakgrund och ett bord ur en annan tilldelad scen går igenom och står i versionen. Ett tomt val ger scenens egna. En bakgrund eller ett bord som bolaget inte är tilldelat, eller som bara finns i återkallade scener, nekas med `scen_ej_tilldelad`. Ett spel som redan använder dem får en ny version med samma val. Provet av bordets form skrivs när ledaren har avgjort hur dörren får veta formen. |
| U4 | En scen tilldelas tre bolag i ett anrop: tre rader och en journalrad per bolag. Ett fel för ett av bolagen lämnar inget tilldelat. Utvecklarens vy får tilldela, bolagets administratör nekas. |
| U4 | Scenprov som saknas, inte är godkänt, är `blocked` eller gäller en annan version: nej. `unclear` går igenom. |
| U5 | Bolagets administratör publicerar utan Scout. Läsaren nekas. |
| U6 | **S** Chefen öppnar, pausar och tar bort, men nekas att publicera, byta namn och byta adress. Bolaget häver inte Scouts paus. Ingen häver `erasure`. |
| U7 | **S** Borttagning utan kvitto, med gammalt kvitto, med fel namn, eller när spelet ändrats efter förkontrollen: 409. Efteråt finns versioner och journal kvar. |
| U7 | **S** Samma fyra fall för ett bolag, och ett femte: ett nytt spel som skapats efter förkontrollen. Efter en lyckad borttagning är inget av bolagets spel `live`, och ett fel i sista steget lämnar både bolaget och spelen orörda. |
| R7 | **S** Publicering utan `Regelprov`, och med ett där formen är fel, nekas. Att avvikande tal inte går att få in provas i steg 6, där `provaRegler` finns. |
| Öppet | `oppet` är falskt för pausat och borttaget spel och för avstängt och borttaget bolag, ett fall var, men versionen kommer ändå ut. |
| O1 | **S** Varje funktion med `operatorId` anropas med ett annat bolags spel: samma svar som för ett okänt spel, och ingen skrivning. En tabell över alla funktioner, så att en ny funktion utan rad fäller provet. |
| O4 | **S** Lobbyn visar inte utkast, pausat, borttaget eller ett avstängt eller borttaget bolags spel. Ett ospelbart spel döljer inte de andra. |
| O5 | Okänt bolag, okänt spel, stängt spel och ogiltig adress ger samma kod och text. Lagringsfel skiljer sig bara i status, och uppslaget av adress gör det inte alls. |
| O7 | `spelserver` får bara läsa `publish`, och når inte `publish.game_addresses`. `dealerworker` når inget i `publish`. `webb` läser bara filer i publicerade scener. |
| Adress | **S** Två spel byter samtidigt till samma namn: ett får det. Ett gammalt namn kan bara tas tillbaka av samma spel, och behålls när spelet tas bort. |
| Belopp | Gränser och marker som inte är hela kronor, är negativa, har min över max eller en marker under min nekas i kod och av databasens spärrar `game_versions_whole` och `game_versions_smallest_chip` (punkt 12 i `dorrar.md`, avsnitt 6, som ligger på `main`). |
| D6 | Fel i leverantör och databas kommer ut utan sökväg, nyckel eller SQL-text. |
| U8 | **S** En fil med rätt storlek och fel sha256 lämnas aldrig ut, inte heller ur cachen. |
| KRAV 1 | **S** `sistaTillstand` räknar alla tillstånd för sökvägen, även använda och utgångna. |
| KRAV 2 | **S** Slutanrop med fel sha256, fel typ, fel storlek, utgånget tillstånd, en annan persons tillstånd eller saknad fil registrerar inget. Två samtidiga slutanrop ger en rad. |
| KRAV 2 | **S** Ett lager som svarar långsammare än de tio sekunder en transaktion får vara overksam: uppladdningen går igenom, och ingen anslutning är lånad medan filen läses. Provet sätter vilogränsen till 200 millisekunder. |
| KRAV 1 | Fel hos leverantören efter beställningen: raden finns kvar utan nyckel, och `sistaTillstand` räknar den. |
| KRAV 3 | SVG nekas som filpost, vid tillstånd, vid sparning och vid utlämning. |
| KRAV 5 | Alla svar har CSP med `sandbox` och `nosniff`. Annat än bild, film och GLB går som bilaga. |
| Webbläsaren | `./adress`, `./lobbyform` och `./format` importerar inget ur `node:`, `pg` eller `grund/databas`. |

Prov för samtidighet går mot riktig PostgreSQL 18 med flera anslutningar och får aldrig hoppas över.

**Lämnas till steg 6:** version 2 mitt i en runda, att rundan behåller sin version (rad 148–165) och skobeviset (rad 251–272). **Till steg 7:** `table-address-api` rad 186 och 207.

## 5. Databasfunktioner och filnummer

Baslinjen har alla tabeller, främmande nycklar, UNIQUE, spärrar på belopp, `create_request_id`, `lead_ms` och `card_ms`, `game_addresses`, `erasure` i `paused_by` och triggern som håller versioner fasta. Den har också `game_removed_is_final`, `game_currency_fixed`, `games_paused_by_when_paused` och `games_playable_has_version`. Det skrivs inte en gång till.

| Nummer | Innehåll | Del |
|---|---|---|
| `030` | En trigger på `publish.games`: `current_version` går bara framåt (`game_version_forward`). En reserverad adress kan inte pekas om: rollerna får bara ändra `state`. | D |
| `031` | `studio.upload_permits`: `id`, `path`, `kind`, `person_id null`, `sha256`, `bytes`, `content_type`, `created_by`, `expires_at`, `finished_at null`. Rader stryks aldrig av webb eller studio. | B |
| `032` | Bolagets val av bakgrund och bord: `publish.game_versions` får `background_id` och `table_design_id`. Båda får vara tomma, och tomt betyder scenens egen. Inga nya tabeller. | D |
| `033–039` | Lediga. | – |

- Inga nya funktioner med högre rätt. De som står i `dorrar.md`, avsnitt 1, räcker.
- `031` behövs eftersom kravet ska hålla över omstarter och datamodellen saknar tabellen. Den är den 50:e tabellen (steg 1 har 49) och ska in i målbildens lista i samma PR.
- Rollmatrisen får en ny rad: `studio` läser, skapar och avslutar tillstånd, `dealerworker` läser. `webb` och `spelserver` når dem inte.
- Raden i rollfilen och matrisen och tabellens rad i `granser.json` går in i samma commit som `031`, gjord av ledaren. Detsamma gäller `030` och dess funktion.
- `032` behöver ingen ny rad i rollfilen: rätterna på `publish.game_versions` gäller hela tabellen. Triggern som håller versioner fasta gäller också de två nya kolumnerna.
- Filraden får inget eget skydd i en databasfil, som `032` förut var tänkt för. `studio` och `dealerworker` har bara rätt att ändra `delete_requested_at` och `deleted_at`, och provet gäller rättigheten.
- `studio` och `webb` måste båda få skriva `identity.journal` och läsa det som behörigheten kräver, annars kan studion inte publicera. Det prövas med rollerna, inte med ägaren.
- `studio` kan inte läsa tillbaka id:t på en journalrad. Publiceringen bygger därför aldrig på det id:t.
- Nycklar utan index i `031` skrivs i `UTAN_INDEX` i `schema-baslinje.test.ts`, med nyckelns namn (till exempel `upload_permits_person_id_fkey`), i samma ändring som SQL-filen.
- **Regel:** `registreraFil` nekar en fil med `personId` och `store` lika med `public`, med ett prov (ledarens avgörande 30 december). Databasen hindrar inte att en persons fil registreras i det publika lagret.

## 6. Ändringar i granser.json

```json
"aldrig_i_webblasaren": ["grund/publicering/index.ts", "grund/publicering/lagring", "grund/filer/index.ts", "grund/filer/lager.ts",
  "grund/filer/register.ts", "grund/filer/tillstand.ts", "grund/filer/publikt.ts"],
"tabeller": {
  "publish.operator_scenes": { "agare": "grund/publicering", "lasare": ["innehall/scener/lagring.ts"] },
  "publish.games": { "agare": "grund/publicering", "lasare": [] },
  "publish.game_versions": { "agare": "grund/publicering", "lasare": [] },
  "publish.game_addresses": { "agare": "grund/publicering", "lasare": [] },
  "studio.assets": { "agare": "grund/filer", "lasare": ["innehall/*"] },
  "studio.scene_files": { "agare": "grund/filer", "lasare": ["grund/publicering"] },
  "studio.upload_permits": { "agare": "grund/filer", "lasare": [] },
  "identity.operators": { "lasare": ["grund/publicering"] },
  "studio.scenes": { "lasare": ["grund/publicering"] },
  "studio.scene_versions": { "lasare": ["grund/publicering"] }
}
```

- Steg 1 har fyllt i ägarna, och bara tre rader ändras: `studio.upload_permits` läggs till, `studio.scenes` får läsaren `grund/publicering`, och läsarna på `publish.games` och `publish.game_versions` töms. `innehall/scener` som läsare av tilldelningen läggs till först när koden kommer.
- `rena` får `grund/publicering/adress.ts`, `grund/publicering/lobbyform.ts` och `grund/filer/format.ts`.
- Stillbilden läses ur vyn `studio.scene_files` (`part = 'still'`, `store = 'public'`). `webb` har ingen rätt på `studio.assets`.
- `mappar` ändras inte. `grund/publicering` läser redan `grund/bolag`, och `grund/filer` bara `grund/databas`.
- Skälet till läsningen av bolag, scen och fil: lobbyn behöver bolagets läge och namn, scenens stillbild och dess publika adress i en enda fråga. Annars blir det en fråga per spel.
- Spelbordet får inte läsa tabellerna. Det går genom dörren. Rapportens läsning i etapp 5 lägger till sin egen rad.

## 7. Delarna

| Del | Filer som bara den skriver | Beror på | Storlek (skattning) |
|---|---|---|---|
| **A Lagret** | `grund/filer/{package.json,LAS-MIG.md,index.ts,format.ts,fel.ts,cache.ts,lager.ts,utlamning.ts,aterprov.ts}` och `prov/{lager,cache,aterprov,format}.test.ts` | Inget | 30 % |
| **B Registret** | `grund/filer/{register,tillstand,publikt}.ts`, `prov/{register,tillstand,publikt}.test.ts`, SQL `031` | A:s typer, steg 1 | 12 % |
| **C Formerna** | `grund/publicering/{package.json,LAS-MIG.md,index.ts,adress.ts,lobbyform.ts,fel.ts}`, `lagring/spelbart.ts`, `prov/{adress,lobbyform}.test.ts` | Inget | 10 % |
| **D Publicera** | `lagring/{skapa,publicera,lage,tilldelning}.ts`, `prov/{skapa,publicera,lage,tilldelning,samtidigt,behorighet}.test.ts`, `prov/hjalp.ts`, SQL `030` och `032` | C, steg 1 och 4 | 25 % |
| **E Namn och borttagning** | `lagring/{adressbyte,borttagning}.ts`, `prov/{adressbyte,borttagning}.test.ts` | C, steg 1 och 4 | 11 % |
| **F Läsningarna** | `lagring/{lobby,uppslag,chef}.ts`, `prov/{lobby,uppslag,chef}.test.ts` | C, steg 1 och 4 | 12 % |

- **Före delarna gör ledaren en commit** med båda `package.json`, `LAS-MIG.md`, `fel.ts` och `index.ts` där alla signaturer i avsnitt 3 finns som typer. Därefter ändrar A bara `index.ts` i filer och C bara `index.ts` i publicering.
- `granser.json`, `package-lock.json` och rollmatrisen ändras av ledaren, aldrig av en del. Delarna skriver sin rad i rapporten.
- Del D lägger bolagets val i `publiceraVersion`, `Spelversion` och `publicerat` tillsammans med `032`, och del F läser ut det. Det är den enda ändringen i `index.ts` som del D gör. Starten och del A, B och C ändras inte av det.
- `prov/behorighet.test.ts` går över alla funktioner och skrivs av D sist, när E och F är inne.
- Filer och publicering kan gå i varsin PR. De delar inga filer.

## 8. Vad som kan börja, och vad som måste vänta

| Kan byggas nu | Mot vad |
|---|---|
| Del A hel | Påhittad Blob-klient, som i dagens prov |
| Del C utom `spelbart.ts` | Bara `arBolagsslug` saknas; den är ren och kan skrivas av steg 4 först |
| B, D, E och F: kod och typer | `Tx`, `Las`, `Aktor`, `kravBehorighet` och `skrivJournal` som typer |
| Prov av nekade fall i ren kod: fel form, fel scenprov, fel gränser | Inget |

| Måste vänta | På vad |
|---|---|
| Behörighet, bolagslås och journal på riktigt | `grund/bolag` i steg 4 |
| Riktig leverantör av filer | En egen PR med `@vercel/blob` 2.8.0, och en privat och en publik lagringsplats. De har ägarens ja (29 december) och skapas när PR:en behöver dem; ledaren säger till då. Nya miljövariabler kräver fortfarande hans ja |
| Merge av D, E och F | Att steg 4 är inne på `main` |
| – | Provet av bordets form i del D väntar inte längre: `Scenprov` bär dealerns slag och bordens form (`dorrar.md`, avsnitt 6 rad 7, avgjort 30 december) |

Steg 1 ligger på `main`, så SQL, rollproven och proven mot databas väntar inte längre på baslinjen. Steg 3 (plånboken) behövs inte alls. Steg 5 och 3 kan gå samtidigt.

## 9. Risker och det som lämnas

| Risk | Sannolikhet 1–5 | Påverkan 1–5 | Vad planen gör |
|---|---:|---:|---|
| Steg 4:s dörr ser annorlunda ut än här: aktören, omläst behörighet | 2 | 3 | Avstämt i `dorrar.md`. Del 0 i steg 4 går in före D, E och F. |
| Scenen prövas i ytan, så ett slarvigt anrop kan publicera utan riktig prövning | 2 | 4 | `scenprov` är ett krav i typen, gäller en exakt version och jämförs med tilldelningen under låset. Gränserna har samma skydd genom `Regelprov`, som bara `provaRegler` bygger. Etapp 5 lägger prövning och publicering i en enda funktion per yta och provar att den används. |
| Något går sönder när `blob-reader.mjs` delas: strömmar, avbrott, fil i bruk | 3 | 4 | Flytta och se proven gröna före delningen, i samma PR. Inga förbättringar i samma commit. |
| Uppladdningstillstånd saknar facit i databasen | 3 | 3 | Del B är liten och ensam. Blir den försenad går den till etapp 5, steg 1, som är första läsaren. Publiceringen påverkas inte. |
| Bolagslåset blir en flaskhals: publicering väntar på pågående kommandon | 2 | 3 | Publiceringen körs redan nu utan globalt lås, och bolagslåset tas först. Kommandona får bolagets delade lås i steg 8. |
| Lobbyn blir långsam eller för stor | 2 | 2 | En fråga, tak på 1000 bolag, 128 spel per bolag och 256 KB. För mycket är ett fel, aldrig en kapad lista. |

**Lämnas vidare**

| Vad | Vart |
|---|---|
| Rundan behåller sin version, version 2 mitt i en runda, skobeviset | Steg 6 |
| En ändrad scen ger en ny spelversion per spel, i samma transaktion som *Lägg ut* i studions steg 5 (regel 4, avgjord 30 december). Bolaget trycker inte en gång till. | Etapp 6 |
| Läsningen som räknar upp dealers, bakgrunder och bord ur bolagets tilldelade scener, bredvid `lasPublikScen` | Etapp 5, 5.1 F7 |
| De tre raderna dealer, bakgrund och bord i *Nytt spel*, och *Lägg till* i chefens lista | Etapp 5, 5.3 |
| Spelarens byte av bakgrund och bord i spelets meny, med bolagets val som förval | Etapp 5, 5.2 PR 6b |
| Adressen genom motorn och ingressen | Steg 7 |
| Den nya låsordningen utan globala lås | Steg 8 |
| Rutter, svarshuvuden, exakta fält i kroppen, sidor, omdirigering | Etapp 5, steg 2 och 3 |
| `image-signature.mjs`, `runtime-object-lifecycle.mjs`, omkodning som tar bort EXIF och GPS (KRAV 4) och bildbiblioteket | Etapp 5, steg 1, före första bilduppladdningen |
| `provaScen` i `innehall/scener/kontroll.ts` som ger `Scenprov` | Etapp 5, steg 1 |
| Radering av registrerade filer, städning och föräldralösa filer (KRAV 1:s slut och KRAV 13) | Etapp 6, steg 3 |
| Uppmätta `ledMs` och `kortMs`; etapp 4 byggdes med provtal | Etapp 5. Gjort i 5.1 F8 (#1393): 4 700 och 2 500 ms, räknade ur rörelsepaketets lista |
