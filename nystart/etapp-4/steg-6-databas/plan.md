# Etapp 4, steg 6: spelbordet, andra körningen

Publiceringen på riktigt, databasproven, N20 och skobeviset mot databasen. Planen bygger på [förplanen](../plan-6.md), [dörrarna](../dorrar.md) och det som den [första körningen](../steg-6-minne/plan.md) lämnade i [hopsättningens kvitto](../steg-6-minne/hopsattning.json). Säger de olika gäller ledarens avgöranden, sedan dörrarna, sedan den här planen och sist förplanen.

Gamla sökvägar gäller facit `09a3002b`. Förkortningar: `T/` = `test/`, `AT/` = `apps/admin/test/`, `BJ/` = `services/game/games/blackjack/`, `AL/` = `apps/admin/lib/`. **Kort `rad` i en gammal provfil är raden där fallet börjar.**

**Kort**

- Bordet slutar ta emot publiceringens läsningar som argument och läser `@scout/grund-publicering` direkt. En fil stryks.
- Tio nya filer med databasprov i `spel/blackjack/prov`, omkring 76 fall. 26 gamla kontroller saknade `test()`: 23 av dem tas in, 3 stryks eller slås ihop. 10 gamla fall som väntade tas in, och 8 fall körs en gång till mot PostgreSQL.
- En förberedelse, fem delar som byggs samtidigt och en hopsättning. **Delarna skriver bara prov.** All produktkod ändras i förberedelsen.
- En ny dörr: `pagar(pool)` i `grund/databas`. En ändrad: `vidFel` får `fel: unknown`.
- Inga nya beroenden utifrån, ingen databasfil, ingen ny rätt, ingen rad i `granser.json`.

**Kontrollerat mot koden i arbetskopian**

| Underlaget säger | Så är det nu | Följd |
|---|---|---|
| Bytet är importer och argument, rad för rad | Fyra fel från drivrutinen saknar kod. Direkt är de driftfel. Genom publiceringen blir de `PubliceringsFel('lagring')` utan orsak, och då räknas de som **bordets** fel | `felklass.ts` rättas i samma ändring, se 7.2. Annars vilar eller spärras ett friskt bord när databasen försvinner |
| `lagerkontrakt.test.ts` kräver `/finns inte/` för en okänd version i båda lagren | Publiceringen kastar `PubliceringsFel` med koden `saknas` | Minneslagret kastar ett fel med `kod: 'saknas'`, och provet kräver koden i båda |
| Körningen kräver databasfilerna 1 och 40 | `lasSpelversion` läser `background_id` och `table_design_id`, som kommer med fil 032 | `kravSchema(pool, [1, 32, 40])` |
| N18 lägger in minnesvariantens ogiltiga version (minsta insats 550) | Databasen nekar den. Det enda som databasen tar emot och `regler()` nekar är `side_max_minor = 0` | N18 använder noll som största sidoinsats |
| N30 lägger in minnesvariantens version | Markern 700 är mindre än minsta insatsen, och det nekar databasen | Egna tal, se avsnitt 4 |
| N33 får en version som databasen tar emot | Fixturens version 2 har redan alla marker som provet satsar | Provet läser versionerna ur databasen och ger dem till minneslagret |
| `spelserver` kan behöva läsa `publish.game_addresses` | Varken `lasSpelversion` eller `lasAktuellVersion` läser tabellen | Ingen ny rätt, inget förslag till ledaren |
| `SpelversionFel` ska in i 2.10 och 2.11 | Klassen står bara i 2.11 | En rad ändras i 2.11. De nio tilläggen går in i 2.10 |

**Provkört: en enda sak.** Elva fel lades i publiceringens fel och skickades genom `felklass.ts`, utan att något skrevs. Sju med kod (`55P03`, `40P01`, `57014`, `08006`, `42703`, `ECONNRESET`, `57P01`) klassas likadant före och efter. Fyra utan kod tappar sin klass. Resten av planen är läst i koden, inte körd. Inga prov, typer, gränser eller former är körda för planen.

## 1. Vad steget levererar

### `grund/databas` (`@scout/grund-databas`), till en egen commit

| Fil | Ändring | Skrivs av |
|---|---|---|
| `transaktion.ts` | `pagar(pool)` | förberedelsen |
| `index.ts` | Namnet släpps ut | förberedelsen |
| `prov/transaktion.test.ts` | Fallen för `pagar` | förberedelsen |
| `LAS-MIG.md` | En rad om `pagar` | förberedelsen |

### `grund/spelbord` (`@scout/grund-spelbord`)

| Fil | Ändring | Skrivs av |
|---|---|---|
| `package.json` | Beroendet på `@scout/grund-publicering` | förberedelsen |
| `publicering.ts` | **Stryks** | förberedelsen |
| `portar.ts`, `typer.ts` | Typerna läses ur `@scout/grund-publicering`. `vidFel` och felets fält | förberedelsen |
| `las.ts`, `enhet.ts`, `korning.ts` | Argumentet `versioner` stryks. `pagar`, `fel` i `vidFel` och kravet på fil 032 | förberedelsen |
| `felklass.ts` | Publiceringens lagringsfel utan orsak är ett driftfel | förberedelsen |
| `prov/hjalp.ts` | Den egna versionsläsningen stryks | förberedelsen |
| `prov/hjalp.test.ts` | **Stryks.** Den provade bara den läsningen | förberedelsen |
| `prov/korning.test.ts`, `prov/lagerkontrakt.test.ts` | Raderna som bar `versioner`, felklasserna, `fel` i larmen och koden `saknas` | förberedelsen |
| `LAS-MIG.md` | Var versionerna läses, och `fel` i `vidFel` | förberedelsen |

### `spel/blackjack` (`@scout/spel-blackjack`), bara prov

| Fil i `prov/` | Innehåll | Skrivs av |
|---|---|---|
| `bordshjalp.ts` | Delas: `bordMot(lager)` för vilket lager som helst, och `nyttBord()` som i dag | förberedelsen |
| `databashjalp.ts`, `databashjalp.test.ts` | Databasen, ett utlagt spel genom publiceringens kod, lagret som `spelserver` och böckerna efter varje prov | förberedelsen |
| `korning.test.ts` | Raderna som bar `versioner`, och `fel` i larmen | förberedelsen |
| `spelversion.test.ts` | En kommentar rättas | förberedelsen |
| `bord-databas.test.ts` | Två anslutningar mot samma bord, återrullning, full sko, N23 | `bord` |
| `omstart-databas.test.ts` | Omstart av processen och databasen, N24 | `omstart` |
| `bordsprocess.ts` | Barnprocessen som dödas | `omstart` |
| `klusterhjalp.ts` | Ett eget kluster som går att starta om, med böckerna prövade efteråt | `omstart` |
| `mottagare-databas.test.ts` | Utkorgens mottagare mot två pooler och en omstart | `omstart` |
| `skobevis-databas.test.ts` | Skobeviset mot databasen, och efter en omstart | `omstart` |
| `spelversion-databas.test.ts` | N18, N20, N30 och publicering kring en avgjord runda | `versioner` |
| `stangt-spel-databas.test.ts` | N29 | `versioner` |
| `lasning-databas.test.ts` | Läget och medlemskapet mot databasen | `lasning` |
| `handelser-databas.test.ts` | Händelserna genom utkorgen | `lasning` |
| `slump-databas.test.ts` | N28 | `pengar` |
| `bocker-databas.test.ts` | N21, N22 och spelarens historik | `pengar` |
| `roller-databas.test.ts` | En hel hand som `spelserver` med riktig inloggning | `pengar` |

`package.json` får utvecklingsberoenden och `LAS-MIG.md` fyra rader, båda i förberedelsen. `kontrakt/`, `karna/` och `spelbord/` ändras inte.

### Övrigt

| Fil | Ändring | Skrivs av |
|---|---|---|
| `prov/fixtur/bordslager.ts` | `provversion()` får `backgroundId` och `tableDesignId`. Okänd version ger koden `saknas` | förberedelsen |
| `prov/fixtur/bordslager.test.ts` | N33 med versionerna ur databasen | förberedelsen |
| `verktyg/granser.test.ts` | Fyra rader, se 7.5 | förberedelsen |
| `nystart/etapp-4/dorrar.md` | Tio rader, se 7.7 | förberedelsen |
| `package-lock.json` | `npm install`, aldrig för hand | förberedelsen |

## 2. Rad för rad ur flyttlistan

Steget har 27 rader. **23 är klara i första körningen**, och deras delar står i [den planens avsnitt 2](../steg-6-minne/plan.md). Fyra hela rader återstår, och fyra av de klara lämnade fall som tas in nu. En rad som delas har en bokstav per bit, och varje bit har en del.

### De fyra raderna som återstår

| # | Gammal fil | Ny fil | Sätt | Del | Vad som ändras, och vad som hör till ett annat steg |
|---:|---|---|---|---|---|
| 13a | `T/blackjack/postgres-shared-table.mjs`, rad 106 till 209 och 293, och vakten | `spel/blackjack/prov/bord-databas.test.ts` | bind om | `bord` | SQL mot grundschemat. Spelarna, bolagen och valutan kommer ur fixturen |
| 13b | samma, rad 258 | `spel/blackjack/prov/omstart-databas.test.ts` | bind om | `omstart` | Skild från 13a, för den startar om databasen och behöver ett eget kluster |
| 23 | `T/fixtures/postgres-shared-table-process.mjs` | `spel/blackjack/prov/bordsprocess.ts` | flytta | `omstart` | Startas med `startaBarn`. Får tre ställen att stanna på, för N24 |
| 24 | `T/presentation/runtime/postgres-presentation-flow.mjs` | `spel/blackjack/prov/handelser-databas.test.ts` | bind om | `lasning` | Rad 99 och 273 och importerna på rad 12-18 och 21 stryks: de gäller film. **Steg 8:** leveransdelen skrivs om när utkorgen tas bort |
| 25 | `T/presentation/runtime/postgres-presentation-receiver.mjs` | `spel/blackjack/prov/mottagare-databas.test.ts` | bind om | `omstart` | Mottagaren nås bara genom bordskörningen, se avsnitt 4. **Steg 8:** tas bort med utkorgen |

### Fall ur rader som annars är klara

| # | Gammal fil och rad | Ny fil | Del |
|---:|---|---|---|
| 14 | `T/blackjack/shared-table-client-snapshot.mjs` rad 134, 144, 158, 177, och databasvarianten av 303, 337 (två), 354 och 369. **Steg 7:** rad 257, urvalet för klienten | `lasning-databas` | `lasning` |
| 15 | `T/blackjack/shared-table-command-authority.mjs` rad 164 | `bord-databas` | `bord` |
| 16 | `T/blackjack/shared-table-full.mjs` rad 245, 255 och 282. **Etapp 5, steg 2:** rad 333, som går genom kanal och klient | `bord-databas` | `bord` |
| 18 | `T/blackjack/shared-table-settled.mjs` rad 167, 240, 277 (två) och 293 | `spelversion-databas` | `versioner` |

### Bitar ur andra stegs rader som hör hit

| Gammal fil och rad | Varför här | Ny fil | Del |
|---|---|---|---|
| `T/fixtures/room-game-config-sql-checks.mjs` rad 142 och 177 (steg 5) | Provet spelar en runda med koordinatorn | `spelversion-databas` | `versioner` |
| samma, rad 251-272 och 273 och framåt (steg 5) | Provet läser skobeviset | `skobevis-databas` | `omstart` |
| `T/storage/database-roles.mjs` rad 445 (steg 1) | Handen går genom koordinatorn | `roller-databas` | `pengar` |
| `T/access/player-results.mjs` rad 69 (steg 3) | Rundan spelas av koordinatorn | `bocker-databas` | `pengar` |
| `T/storage/postgres-native-table.mjs` rad 147 | Bordets egna rader får aldrig synas som pengar | `bocker-databas` | `pengar` |

### De 23 klara raderna

**Del för alla: första körningen.** Ingen del ändrar deras nya filer nu. Förberedelsen ändrar bara raderna i avsnitt 7. Sätt och ändringar per rad står i första planen.

| # | Gammal fil | Ny fil |
|---:|---|---|
| 1 | `AL/shared-table-proof-readout.mjs` | `grund/spelbord/skounderlag.ts`, `spel/blackjack/spelbord/skobevis.ts`. **Steg 7:** rutten, för spelservern finns inte än |
| 2 | `BJ/presentation/postgres-receiver.mjs` | `grund/spelbord/mottagare.ts` |
| 3 | `BJ/table/audit-chain.mjs` | `grund/spelbord/kedja.ts`, `spel/blackjack/spelbord/skoavslut.ts` |
| 4 | `BJ/table/ports.mjs` | `grund/spelbord/{typer,fel,nycklar}.ts` |
| 5 | `BJ/table/postgres-runtime.mjs` | `grund/spelbord/{korning,felklass}.ts` |
| 6 | `BJ/table/postgres-store.mjs` | `grund/spelbord/{enhet,skriv,rundor,las}.ts`, `spel/blackjack/spelbord/spelversion.ts` |
| 7 | `T/blackjack/shared-postgres-transaction.mjs` | `grund/spelbord/prov/delad-transaktion.test.ts` |
| 8 | `T/fixtures/blackjack/table-memory-store.mjs` | `prov/fixtur/bordslager.ts` |
| 9 | `services/game/presentation/partner-presentation.mjs` | `spel/blackjack/kontrakt/handelser.ts` |
| 10 | `AT/rooms/shared-table-proof-readout.test.mjs` | `spel/blackjack/prov/skobevis.test.ts`. **Steg 7:** rad 77, 85 och 91, som provar rutten |
| 11 | `T/blackjack/blackjack-presentation.mjs` | `spel/blackjack/prov/{handelser,visning-stoppar-aldrig}.test.ts` |
| 12 | `T/blackjack/blackjack-table.mjs` | `spel/blackjack/prov/{bord,visning-stoppar-aldrig}.test.ts` |
| 14 | `T/blackjack/shared-table-client-snapshot.mjs` | `spel/blackjack/prov/lasning.test.ts`, och tabellen ovan |
| 15 | `T/blackjack/shared-table-command-authority.mjs` | `spel/blackjack/prov/behorighet.test.ts`, och tabellen ovan |
| 16 | `T/blackjack/shared-table-full.mjs` | `spel/blackjack/prov/fullt-bord.test.ts`, och tabellen ovan |
| 17 | `T/blackjack/shared-table-runtime.mjs` | `spel/blackjack/prov/korning.test.ts` |
| 18 | `T/blackjack/shared-table-settled.mjs` | `spel/blackjack/prov/avgjort-bord.test.ts`, och tabellen ovan |
| 19 | `T/blackjack/table-limit-profiles.mjs` | `spel/blackjack/prov/bordsgranser.test.ts` |
| 20 | `T/blackjack/table-player-actions.mjs` | `spel/blackjack/prov/spelarhandlingar.test.ts` |
| 21 | `T/blackjack/table-state-recovery.mjs` | `spel/blackjack/prov/aterhamtning.test.ts` |
| 22 | `T/fixtures/blackjack/presentation-gate.mjs` | `spel/blackjack/prov/visningsgrind.ts` |
| 26 | `BJ/presentation/outbox-presentation.mjs` | `spel/blackjack/spelbord/oversattare.ts` |
| 27 | `BJ/table/coordinator.mjs` | `spel/blackjack/spelbord/{koordinator,avrakning}.ts` |

## 3. Dörrarna

`dorrar.md` 2.10 och 2.11 gäller, med de nio tilläggen ur första körningen. Tillägg 1 upphör nu. Här står det som ändras och det som steg 7 bygger mot.

### 3.1 `@scout/grund-databas` (ny, till en egen commit)

```ts
/** Sant när koden står i en öppen transaktion på just den poolen. Frågar aldrig databasen, kastar aldrig, ändrar inget. */
export function pagar(pool: Databaspool): boolean;
```

- Falskt utanför en transaktion, för en annan pool och efter att transaktionen är slut, också i arbete som startade i den.
- Sant i nästlat arbete, och sant också när transaktionen redan har fått ett fel och bara kan rullas tillbaka.

### 3.2 `@scout/grund-spelbord` (servern)

```ts
/** globaltLas är true om inget sägs, och bort i steg 8. Bara proven stänger av det. */
export function skapaBordslager(val: { pool: Databaspool; behorig: Behorig; lockTimeoutMs?: number; statementTimeoutMs?: number;
  globaltLas?: boolean }): Bordslager;

export function skapaBordskorning(val: {
  pool: Databaspool; klocka: { nu(): number }; slump: RandomPort; behorig: Behorig;
  skapaKoordinator: (b: { store: Bordslager; clock: () => number; random: RandomPort }) => Koordinator;
  oversatt: (rad: Utkorgsrad) => unknown;                                        // bort i steg 8
  harLyssnare: (bordId: string) => boolean;
  vidCommit?: (h: { bordId: string; spelare: readonly string[] }) => void;
  vidObservation?: (h: { bordId: string; version: number; presentationVer: number; spelversion: number }) => void;
  /** fel är det fel som låg bakom. Det kan bära text ur databasen: den som tar emot larmet skriver aldrig ut det till en klient. */
  vidFel?: (h: { kod: Korningskod; bordId: string | null; fel: unknown }) => void;
  intervallMs?: number;                                                          // 250
}, delar?: Korningsdelar): Bordskorning;                                         // delar är bara för prov

// Oförändrade: lasBord, lasBordForSpel, lasSkounderlag, BordskorningsFel, Bordskorning, Bordsfelsvy, Korningshalsa, Korningskod
```

`versioner` finns inte längre i någon signatur. `./uppslag` är oförändrad.

### 3.3 `@scout/grund-spelbord/portar` (ren kod)

```ts
// Oförändrade namn, ny källa. Raden är export type, så Node läser aldrig paketet när dörren öppnas.
export type { Granser, Regelprov, Spellage, Speltyp, Spelversion, Tider } from '@scout/grund-publicering';
// Stryks: LasAktuellVersion, LasSpelversion, Versionslasning
```

`Spelversion` har nu `backgroundId: string | null` och `tableDesignId: string | null` (dörrar 2.9). Bordet läser dem inte. Resten av dörren är oförändrad.

### 3.4 `@scout/spel-blackjack`

Ingen dörr ändras. Skillnaden mot 2.11 i dag är att `SpelversionFel` har fyra koder:

```ts
export class SpelversionFel extends Error { readonly kod: 'spel_ogiltigt' | 'granser_ogiltiga' | 'tider_ogiltiga' | 'sprak_ogiltigt' }
```

### 3.5 Det som steg 7 kan räkna med

| Läge | Vad anroparen ser |
|---|---|
| Databasen är borta när versionen läses | Driftfel: `halsa().failed`, larmet `shared_table_system_failed`. Inget bord vilar |
| Versionen finns inte, eller går inte att spela | Bordets fel: bordet syns i `bordshalsa`, de andra går vidare |
| Ett kommando i en yttre transaktion | Nekas, och det yttre arbetet rullas tillbaka. Som i dag |

## 4. Proven

### Gamla prov

| Gammal provfil | Fall i filen | Tas in nu | Ny plats i `spel/blackjack/prov` | Resten |
|---|---:|---:|---|---|
| `T/blackjack/postgres-shared-table.mjs` | 11 och en vakt | 12 | `bord-databas` (10 och vakten), `omstart-databas` (1) | – |
| `T/presentation/runtime/postgres-presentation-flow.mjs` | 8 | 6 | `handelser-databas` | Rad 99 och 273 stryks |
| `T/presentation/runtime/postgres-presentation-receiver.mjs` | 5 och en vakt | 5 | `mottagare-databas` | Vakten är densamma som i `bord-databas` |
| **Summa utan `test()`** | **26** | **23** | | |
| `T/blackjack/shared-table-client-snapshot.mjs` | 24 | 9 | `lasning-databas` | 13 klara. Rad 257, två fall, i steg 7 |
| `T/blackjack/shared-table-command-authority.mjs` | 8 | 1 | `bord-databas` | 7 klara |
| **Summa som väntade** | | **10** | | |
| `T/blackjack/shared-table-settled.mjs` | 11 | 5 igen | `spelversion-databas` | Alla 11 klara i minnet |
| `T/blackjack/shared-table-full.mjs` | 11 | 3 igen | `bord-databas` | 10 klara i minnet. Rad 333 i etapp 5 |
| **Summa som körs en gång till** | | **8** | | |

Lösa kontroller ur andra filer: `room-game-config-sql-checks.mjs` 4, `database-roles.mjs` 1, `player-results.mjs` 1, `postgres-native-table.mjs` 1.

### Vad varje gammal kontroll ska visa

**`bord-databas`**, två pooler och två koordinatorer om inget annat står:

| Rad | Visar |
|---:|---|
| 106 | Två klienter vid två bord. Samma kommando från båda drar en gång, och kedjan är en enda och hel |
| 123 | Kvittensen av utkorgen avbryts av databasens tidsgräns. Raden ligger kvar, och nästa försök levererar den. Gränserna står på rollen och prövas med `SHOW` |
| 152 | Två vill ha samma plats samtidigt: en får den, den andra får `STALE_COMMAND` |
| 158 | Två satsar samtidigt på en annan medlems tomma plats: en vinner, den andra får `NOT_YOUR_BOX`, och bara en insats finns |
| 169 | Plånboken nekar en insats på en tom plats (`INSUFFICIENT_BALANCE`): **alla** tabeller är som före |
| 179 | Två bord samtidigt delar på samma saldo: det som är reserverat vid det ena går inte att satsa vid det andra |
| 186 | Ett fel sist i enheten rullar tillbaka bord, plånbok, kvitto, kedja och utkorg |
| 198 | Bordets rad är låst av någon annan: `55P03`, inget är sparat, och samma kommando går sedan igenom |
| 209 | Räcker inte låsplanen rullas enheten till sin sparpunkt. Spelarens lås hålls kvar, och omtaget prövar platsens generation igen |
| 293 | 77 rundor ger en sko som är nästan slut. Sju platser kräver 219 kort, så skon byts. Återrullning, omtag och upprepat kommando ger ett skobyte. Ett ändrat bevis faller |
| vakt | Saknas en databasfil startar körningen inte, och den installerar inget |
| 164 (`behorighet`) | Ordningen på en anslutning: `BEGIN`, bordets lås, spelarens lås, kedjans lås, behörigheten, `ROLLBACK`. Kvittot läses aldrig, och ingen annan anslutning används |
| 245, 255, 282 (`fullt-bord`) | Ett sparat läge utan tidsstämplarna släpper ingen spelare för tidigt |

Riktig PostgreSQL för rad 106, 123, 152, 158, 179, 198, 209 och N23. Resten av filen går i PGlite.

**`omstart-databas`, `mottagare-databas`, `skobevis-databas`:**

| Rad | Visar |
|---:|---|
| 258 | Processen dör efter commit och före svaret, databasen startar om. Samma kommando ger samma svar, ett annat innehåll ger `REQUEST_REUSED`, och en process som dör före commit lämnar inget |
| 42, 59, 67 (`mottagare`) | Två mottagare i ordning. En gammal version skrivs aldrig, samma version skrivs inte om, och 24 samtidiga leveranser slutar på den högsta |
| 77 (`mottagare`) | Mottagaren står kvar efter en omstart av databasen, och nästa fönster går igenom |
| 99 (`mottagare`) | En läsning som väntar på ett lås avbryts av databasens gräns och går att göra igen |
| 251 (`skobevis`) | En öppen sko visar bara sitt åtagande. En stängd sko är `verified`. En ändrad rad är `failed`, och ett annat bords sko finns inte |
| 273 (`skobevis`) | Samma svar, tecken för tecken, efter en omstart av databasen |

**`spelversion-databas`:** rad 142 och 177 (versionen är fryst genom fönster, runda och avräkning, också för en ny koordinator, och en ny version rör inte ett öppet fönster), och de fem ur `shared-table-settled.mjs`.

**`lasning-databas`:** rad 134 (senaste versionen utan skrivning eller lås), 144 (ett versionsnummer, en version som saknas och ett fel i databasen), 158 (läsning i en enhet går på enhetens anslutning, och `read` går direkt på poolen), 177 (valuta och tillgängligt i en enda fråga), 303, 337 (två), 354 och 369. De fem sista har minnesvarianter i `lasning.test.ts` som börjar på rad 132, 171 (två), 192 och 215. **Paren är satta efter ordningen i filerna: byggaren jämför innehållet innan provet skrivs.**

**`handelser-databas`:** rad 117, 152, 180, 193, 216 och 255. De visar ett plan utan dolda kort, försäkring och delning med dealerns kort efter spelarens, att mottagaren tar högre version och aldrig lägre, `collect` före nästa fönster, att en krasch eller en förlorad kvittens levereras om en enda gång, och att en hand som når 21 visas före dealerns drag.

### Nya prov

**S**: provet ska ses falla en gång när skyddet tas bort i en kopia. Det skrivs i kvittot.

| # | Visar | Fil | Del | S | Fall |
|---:|---|---|---|---|---:|
| N18 | En version med största sidoinsats noll läggs in med SQL medan en runda pågår. Rundan betalas, bordet syns i bordshälsan, det andra bordet går vidare, och en rättad version öppnar fönstret | `spelversion-databas` | `versioner` | | 2 |
| N20 | Version 2 publiceras mitt i en runda: rundan slutar enligt version 1, också för en ny koordinator, och nästa fönster följer 2. `play.rounds` och `round.started` säger samma version. En paus mitt i: rundan avräknas, och nästa fönster kommer först när spelet öppnas | `spelversion-databas` | `versioner` | S | 3 |
| N21 | Egen fråga: ingen avgjord runda har en dragen insats utan avräkning, efter flera rundor med två spelare. Böckerna är tomma efteråt | `bocker-databas` | `pengar` | S | 2 |
| N22 | Scouts spelare i SEK vid bolag A:s bord: plats, runda och avräkning med båda bolagen och valutan | `bocker-databas` | `pengar` | | 1 |
| N23 | Samma pengar från två bord. Samma kommando två gånger. Samma klockhändelse från två koordinatorer på var sin pool | `bord-databas` | `bord` | S | 3 |
| N24 | Processen dödas efter att insatsen är dragen, mitt i avräkningen, och efter commit före svaret. Nästa process slutför exakt en gång | `omstart-databas` | `omstart` | | 3 |
| N28 | Slumpen kastar vid start, drag och skobyte, i kommando och i klocka. Alla tabeller är som före. Samma kommando eller händelse går sedan igenom exakt en gång | `slump-databas` | `pengar` | S | 6 |
| N29 | Paus, borttaget spel, avstängt bolag och borttaget bolag, med öppet fönster och lagd insats: insatsen släpps, inget dras, ingen runda, en rad i kedjan. Öppnas spelet igen kommer nästa fönster | `stangt-spel-databas` | `versioner` | S | 5 |
| N30 | En version med andra tider och gränser än dagens förval spelas, avräknas och får nästa fönster | `spelversion-databas` | `versioner` | S | 2 |
| N33 | Finns, tre fall. Versionerna kommer nu ur databasen | `prov/fixtur/bordslager.test.ts` | förberedelsen | | 3 |
| N37 | `pagar`: utanför, i arbetet, nästlat, en annan pool, efter ett fångat fel, och i arbete som lever kvar efter commit | `grund/databas/prov/transaktion` | förberedelsen | S | 4 |
| N38 | Ett utlagt spel går att spela, och böckernas krok fäller ett prov med trasiga böcker | `databashjalp` | förberedelsen | S | 2 |
| N39 | Felklasserna genom publiceringen: de fyra felen utan kod är driftfel, `saknas` är bordets | `grund/spelbord/prov/korning` | förberedelsen | S | 0 nya, rader i ett fall |

**Så många fall per del:** `bord` 18, `omstart` 12, `versioner` 19, `lasning` 15, `pengar` 12. Summa 76. Antalet får bli ett annat om ett fall delas, men inget i tabellerna får saknas.

### Vad byggaren behöver veta om databasen

- **Ordningen:** raden i `publish.game_versions` först, sedan `games.current_version`. Tabellen går inte att ändra eller tömma, och `current_version` går bara framåt.
- **Belopp:** varje tal ska vara delbart med 100, största insatsen minst den minsta, 1 till 12 marker, ingen mindre än minsta insatsen. Insats- och beslutstid 1 till 600 000 ms, ledtid 0 till 60 000, korttid 1 till 60 000.
- **N30, tal som går in:** `forval 'borttagen'`, min 1100, max 3300, sida 1100, påfyllning 1300, marker 1100 och 2200, tider 7000, 3000, 0 och 1 ms.
- **N18 och N30 läggs in med SQL som ägaren.** `provaRegler` ger aldrig sådana tal, och det är meningen.
- **Scenen** måste vara tilldelad bolaget. Bolag A har fixturens `scen1`, bolag B `scen2`.
- **N28, vid ett drag** når slumpen bara planens id. Provets port ska därför kunna kasta i `rng`, `nonce` och `uuid` var för sig.
- **N29, ett stängt bolag:** spela med en spelare ur Scouts bolag och en av bolagets egna. Ett avstängt eller borttaget bolag rör inte spelarnas konton, så båda kan satsa vid bordet. Att spelarens bolag är aktivt prövar tillträdet i steg 7.
- **Skyddet mot en ändrad sko** (`shoe_closed_once`) stängs av i provets egen databas när beviset ska ändras.
- **PGlite har en enda session.** Vänta aldrig på `pumpa` eller på en annan pool inne i en transaktion där: provet hänger.
- **`insats_utan_avrakning` syns inte direkt** i bordets senaste runda. N21 har därför en egen fråga.
- **Provet kör alltid som `spelserver`.** Ägaren ordnar data och läser facit. En publicering görs som `webb`.
- **Mottagaren släpps inte ut genom paketets dörr.** Provet når den genom `skapaBordskorning`: `pumpa` levererar och `presentation` läser. Gamla, upprepade och omkastade rader ges med körningens andra argument, `{ store: { ...lager, outbox: { ...lager.outbox, pending, deliveredVer, ack } } }`. Svarar `deliveredVer` noll når också en gammal rad fram till mottagaren, och `ack` visar vad den svarade.
- **`bordsprocess.ts`** får adressen och certifikatet i miljön, lindar poolen och stannar före eller efter en vald sats: efter insatsens rad i `play.ledger`, före avräkningens rad i `play.settlements`, eller efter `COMMIT`. Den skriver en rad när den står där, och provet dödar den då. Samma lindade pool ska gå till både lagret och koordinatorn.
- **Läsbeviset** till `spelarhistorik` (`@scout/grund-planbok/rapport`) görs med `utfardaLasbevis` ur `@scout/grund-databas/utfarda`, som i plånbokens prov.

### Skyddsnätets nummer

| Nr | Prov efter den här körningen |
|---|---|
| S3 | `slump-databas` |
| S4 | `skobevis-databas` |
| P1 | `bord-databas` |
| P3 | N23 |
| P5 | N24 i `omstart-databas`, `stangt-spel-databas` |
| O2 | N22 |
| U7 | N29 |
| D2 | `omstart-databas`, `bord-databas` rad 106 |
| D3 | `bord-databas`, ordningen ur `behorighet` rad 164 |
| D5 | `mottagare-databas` |
| D6 | `spelversion-databas` |

## 5. Beroenden

Inga beroenden utifrån, så det finns ingen version att slå upp. Bara paket i repot:

| Paket | Läggs till | Varför |
|---|---|---|
| `@scout/grund-spelbord`, `dependencies` | `"@scout/grund-publicering": "0.0.0"` | Bordet läser spelets version |
| `@scout/spel-blackjack`, `devDependencies` | `"@scout/prov-databas": "*"` | Databasproven. Paketet körs då av `prov/databas/kor.ts` |
| samma | `"@scout/grund-databas": "*"` | `skapaPool` i barnprocessen, `transaktion` och typerna |
| samma | `"@scout/grund-publicering": "*"` | Lägga ut, pausa och ta bort ett spel med publiceringens egen kod |
| samma | `"@scout/grund-bolag": "*"` | Stänga av ett bolag (`sattBolagslage`) |

`spel/blackjack` får aldrig publiceringen som vanligt beroende. Den rena koden får typerna genom `@scout/grund-spelbord/portar`.

## 6. Ändringar i `granser.json`

**Inga.**

- `grund/spelbord` har redan `grund/publicering` i `laser`. Raden är tillåten men beroendet saknas, och det är hela felet som `npm run granser` visar i dag.
- `grund/spelbord/portar.ts` står i `rena`. Typimporten ur ett paket ska gå igenom. Det är läst i verktyget, inte kört. Faller det: skriv det till ledaren med felet, och ändra inte regeln.
- Tabellernas ägare finns. Raderna i `dorrar` gäller inte prov, och ett utvecklingsberoende från `spel` till `grund` och `prov` är tillåtet.

## 7. Förberedelsen

En person, i den här ordningen. Den är färdig när `npm run typer`, `npm run lint`, `npm run granser`, `npm run form` och `node verktyg/repo.ts` ger kod 0 och proven i `grund/databas`, `grund/spelbord`, `prov/fixtur`, `verktyg` och `spel/blackjack` är gröna. **Alla 451 prov i minnet ska vara gröna utan att deras förväntningar ändras**, utom raderna som står här.

### 7.1 `pagar`, hållen åtskild

Bara de fyra filerna i `grund/databas`, så att ledaren kan lägga dem i en egen commit före koden som använder dem. Förslag:

```ts
export function pagar(pool: Databaspool): boolean {
  const yttre = pagaende.getStore();
  return yttre !== undefined && !yttre.stangd && yttre.pool === pool;
}
```

### 7.2 Bytet till publiceringen

1. `grund/spelbord/package.json` får beroendet. `portar.ts` och `typer.ts` importerar ur `@scout/grund-publicering`. `publicering.ts` stryks.
2. `las.ts`: `skapaVersionslasning()` och `skapaLasning(pool)` utan argument, med `lasSpelversion` och `lasAktuellVersion` ur paketet. `enhet.ts` och `korning.ts` tappar `versioner`, också ur `byggEnhet`.
3. `felklass.ts`: ett `PubliceringsFel` med koden `lagring` och utan orsak räknas som `'08000'`, på samma sätt som `Lagringsfel` med `otillganglig`. Koden `saknas` är fortfarande bordets fel. Lägg fallen i "felklasserna" i `prov/korning.test.ts`.
4. `korning.ts`: `kravSchema(pool, [1, 32, 40])`, och fallet "starta kräver databasfilerna" prövar också att 032 saknas.
5. `prov/fixtur/bordslager.ts`: en okänd version kastar ett fel med `kod: 'saknas'`. `lagerkontrakt.test.ts` kräver `{ kod: 'saknas' }` i båda lagren. Ett okänt bord är ett vanligt fel i båda, som i dag.
6. Proven: `grund/spelbord/prov/hjalp.ts` tappar avsnittet "Bort när @scout/grund-publicering finns" och `versioner` i `lagret()`, och `hjalp.test.ts` stryks. `versioner` stryks också i `grund/spelbord/prov/korning.test.ts`, `spel/blackjack/prov/korning.test.ts` och `korningen()` i `bordshjalp.ts`.

### 7.3 `enhet.ts` och `korning.ts`

- `runLocked`: `const nastlad = pagar(pool);` före `transaktion()` ersätter variabeln `direkt`. **Nekandet av ett kommando i en yttre transaktion kastas fortfarande inne i arbetet.** Kastas det utanför rullas det yttre inte tillbaka, och `delad-transaktion.test.ts` faller. `byggEnhet` har en egen variabel `pagar`: byt namn på den.
- `vidFel` får `fel`. De mängder som samlar bord med fel under ett varv bär felet med sig, så att larmet får det första felet per bord. Felet från `vidCommit` och från varvet i bakgrunden skickas också med. Förvalet när `vidFel` saknas skriver aldrig ut felets text.

### 7.4 Fixturen och N33

- `provversion()` får `backgroundId: null, tableDesignId: null`. Markern 100 under minsta insatsen 500 står kvar, för 451 prov räknar med den. Den går alltså inte att lägga i databasen, och det skrivs i en kommentar.
- Kommentaren på rad 16 i `spel/blackjack/prov/spelversion.test.ts` säger att minsta insatsen 550 går att lägga i publiceringens tabell. Det går inte: rätta kommentaren, aldrig provet.
- N33 läser version 1 och 2 genom PostgreSQL-lagrets egen `read.version` och ger dem till minneslagret. `uppslag` och `VERSIONER` stryks. Insatserna och fröna står kvar.

### 7.5 `verktyg/granser.test.ts`, fyra rader

Rad 53:

```diff
-  'spel/blackjack/spelbord/koordinator.ts': "import { saldo } from '@scout/grund-planbok/saldo';\nimport { ge } from '../karna/regler.ts';\nexport const koordinera = () => ge({ runda: saldo }, Date.now());\n",
+  'spel/blackjack/spelbord/koordinator.ts': "import type { saldo } from '@scout/grund-planbok/saldo';\nimport { ge } from '../karna/regler.ts';\nexport const koordinera = (runda: typeof saldo, nu: () => number) => ge({ runda }, nu());\n",
```

Efter raden med `spel/roulette/kontrakt/fel.ts`:

```diff
+  ettBrott({ 'spel/blackjack/spelbord/fel.ts': 'export const nu = Date.now;\n' }, 3, 'spel/blackjack/spelbord/fel.ts', 1, /Date\.now/);
```

Rad 495:

```diff
-  for (const mapp of ['spel/blackjack/spelbord', 'grund/spelbord', 'tjanster/spelserver']) {
+  for (const mapp of ['grund/spelbord', 'tjanster/spelserver']) {
```

### 7.6 Paketen

Raderna i avsnitt 5, sedan `npm install`. Låsfilen är redan omräknad av ledaren och ligger ocommittad: den räknas om igen, ändras aldrig för hand, och varje ändrad rad skrivs i kvittot.

### 7.7 Dokumenten

**`dorrar.md`, bara detta.** Raden för `SpelversionFel` i 2.11 blir den i 3.4 ovan. Sist i 2.10, efter stycket "Fel i en runda som är dragen", läggs en mening ("Tillägg ur stegets första körning, planens avsnitt 3.6. Rad 1 upphörde i den andra körningen.") och tabellen med nio rader, ordagrant ur [första planens avsnitt 3.6](../steg-6-minne/plan.md). Inget ändras i 2.9. `pagar` och det nya fältet i `vidFel` förs inte in: de skrivs ordagrant under `till_ledaren`.

**`spel/blackjack/LAS-MIG.md`:**

- En yta får aldrig fira på `outcome`. En försäkrad, förlorad hand är `win` när dealern har blackjack. Läs `insats` och `ater`.
- Skobeviset läser högst 10 000 rader ur kedjan, för alla bord tillsammans, till steg 8. En runda ger omkring 13 rader med en plats och 40 med sju (skattning). Sedan svarar en stängd sko `incomplete` med `audit_incomplete`.
- `prov/databashjalp.ts` ger proven ett utlagt spel i databasen, och paketets prov körs av `prov/databas/kor.ts`.

**`grund/databas/LAS-MIG.md`** får en rad om `pagar`, och **`grund/spelbord/LAS-MIG.md`** säger att versionerna läses ur publiceringen.

### 7.8 Provhjälpen som alla fem delar delar

```ts
// spel/blackjack/prov/bordshjalp.ts
/** Allt som inte kräver minneslagret: lage, skicka, anslut, satsa, klar, gor, forsakra, nasta, tomKlockan, spelaKlart,
 *  starta, tid, tidigast, koordinator. */
export function bordMot(lager: Bordslager, val?: Motval): Bordet;
/** Som i dag: bordMot och minnets delar (kontroll, laggSko, kedjetyper, helaLagret). */
export function nyttBord(val?: Bordsval): Provbord;

// spel/blackjack/prov/databashjalp.ts
export const START = 1_760_000_000_000;
export type Databasbas = { admin: Databaspool; som(roll: Roll, val?: { max?: number }): Databaspool };
export type Riktigbas = Databasbas & { adress(roll: Roll): string; ca: string };
/** Fixturen i PGlite: en session. */
export function pglite(t: TestContext, val?: { bocker?: boolean }): Promise<Databasbas>;
/** Fixturen i riktig PostgreSQL: varje som() är en egen pool. */
export function riktig(t: TestContext, val?: { bocker?: boolean }): Promise<Riktigbas>;
/** Kroken bakom båda. Läggs till först i provet, och stänger själv databasen innan den faller. omstart använder den direkt. */
export function provaBocker(t: TestContext, val?: { bocker?: boolean }): (admin: () => Databaspool, stang: () => Promise<void>) => void;
/** PostgreSQL-lagret som spelserver. Behörigheten säger ja om inget annat anges. */
export function lagret(bas: Databasbas, val?: { pool?: Databaspool; behorig?: Behorig; lockTimeoutMs?: number;
  statementTimeoutMs?: number; globaltLas?: boolean }): Bordslager;

export type Utlagt = { spelId: string; bordId: string };
/** Ett nytt spel hos bolag A med publiceringens kod, som webb: skapa, publicera version 1, öppna. */
export function laggUtSpel(bas: Databasbas, val?: { sprak?: 'sv' | 'en'; forval?: string }): Promise<Utlagt>;
/** Nästa version med publiceringens kod. Svarar med numret. */
export function nyVersion(bas: Databasbas, spel: Utlagt, val?: { sprak?: 'sv' | 'en'; forval?: string }): Promise<number>;
/** En version som provaRegler aldrig ger, med SQL som ägaren: raden först, sedan current_version. */
export function laggInVersion(bas: Databasbas, spel: Utlagt, val: { granser: Granser; tider: Tider; sprak?: 'sv' | 'en' }): Promise<number>;
export function sattSpelet(bas: Databasbas, spel: Utlagt, lage: 'live' | 'paused'): Promise<void>;
export function taBortSpelet(bas: Databasbas, spel: Utlagt): Promise<void>;
export function sattBolaget(bas: Databasbas, lage: 'active' | 'suspended'): Promise<void>;
export function taBortBolaget(bas: Databasbas): Promise<void>;

/** Lägger korten överst i skon, i den ordning de dras. */
export function laggSko(bas: Databasbas, bordId: string, valorer: readonly Valor[]): Promise<void>;
/** Alla tabeller under play, sorterade. Jämförs före och efter något som ska rullas tillbaka. */
export function allt(bas: Databasbas): Promise<Record<string, readonly unknown[]>>;
/** Väntar tills så många anslutningar står och väntar på ett lås. Aldrig en fast paus. */
export function vantarPaLas(bas: Databasbas, antal: number): Promise<void>;
```

- **`tid` och `koordinator` är get och set.** De dör om objektet sprids ut. Minnets delar läggs på med `Object.assign` på samma objekt.
- Mönstret för kroken står i `grund/spelbord/prov/hjalp.ts`. Hur ett `Regelprov` och ett `Scenprov` byggs står i `grund/publicering/prov/hjalp.ts`. **Läs dem, importera dem aldrig.** `Regelprov` kommer ur den riktiga `provaRegler`.
- Aktören kommer ur `@scout/prov-fixtur/aktor`. En chef i bolag A får skapa, publicera och pausa. Att ta bort ett spel och att stänga av eller ta bort ett bolag kräver Scouts chef. Inloggningen är långsam: dela aktören i provet.
- Namnen är fria att justera så länge förberedelsen gör det. Efter den ändrar ingen del filen.

## 8. Delarna

Fem delar samtidigt. **Alla skriver bara i sina egna filer i `spel/blackjack/prov`.** Hittar ett prov ett fel i produktkoden eller i provhjälpen ändras inget där: felet skrivs i delens kvitto med ett minsta exempel, provet står kvar rött, och hopsättningen låter rätta det. Ett rött prov görs aldrig snällare.

| Del | Äger i `spel/blackjack/prov` | Fall | Databas | Storlek (skattning) |
|---|---|---:|---|---:|
| `bord` | `bord-databas.test.ts` | 18 | Riktig för tio fall, PGlite för åtta | 25 % |
| `omstart` | `omstart-databas.test.ts`, `mottagare-databas.test.ts`, `skobevis-databas.test.ts`, `bordsprocess.ts`, `klusterhjalp.ts` | 12 | Riktig, högst ett eget kluster per fil | 25 % |
| `versioner` | `spelversion-databas.test.ts`, `stangt-spel-databas.test.ts` | 19 | PGlite | 22 % |
| `lasning` | `lasning-databas.test.ts`, `handelser-databas.test.ts` | 15 | PGlite. Rad 216 får kräva riktig | 15 % |
| `pengar` | `slump-databas.test.ts`, `bocker-databas.test.ts`, `roller-databas.test.ts` | 12 | PGlite. `roller-databas` riktig, med inloggning | 13 % |

- Mot förplanen är N24 och rad 258 flyttade från `bord-databas` till `omstart-databas`. Då ligger dödade processer och egna kluster hos en byggare, och ingen fil blir ensam långsammast.
- **Ingen del väntar på en annan.** Alla väntar på förberedelsen.
- Böckerna prövas efter varje prov genom hjälpens krok. `bocker: false` kräver ett skäl i en kommentar.
- **S görs i en kopia** som tas bort efteråt. Kopian måste ha egna länkar i `node_modules`. Pekar de på originalet provas originalets kod, och provet ser grönt ut fast skyddet är borta.
- Under bygget körs bara den egna filen, med `node --test`. Hela paketet körs i hopsättningen.

**Hopsättningen**, en person efter delarna:

1. Läser delarnas kvitton och låter rätta produktfel i den fil som äger dem.
2. Gör mutationsproven som korsar delar: N20, N21, N23, N28, N29 och N30 mot koden i `grund/spelbord` och `spel/blackjack/spelbord`. **N23 kräver att tre lås tas bort på en gång**, se risk 2.
3. Kör kommandona nedan i ordning, och skriver kommando och utfall i kvittot. Aldrig att hela kontrollen är grön.
4. Mäter `node prov/databas/kor.ts spel/blackjack` ensamt och skriver tiden, och hur lång tid den längsta filen tog.
5. Skriver förslaget till commits: `pagar`, bytet med sina prov, `verktyg/granser.test.ts`, provhjälpen och databasproven, dokumenten. Kontraktets filer är oförändrade i den här körningen.
6. Skriver till ledaren, ordagrant: signaturen för `pagar`, den nya raden för `vidFel`, varje rad i `dorrar.md`, `package.json` och låsfilen, och dubbletten i avsnitt 9.

```
npm run typer
npm run lint
npm run granser
npm run form
node verktyg/repo.ts
node verktyg/prov.ts spel/blackjack
node verktyg/prov.ts grund/spelbord
node verktyg/prov.ts prov/fixtur
node verktyg/prov.ts verktyg
node verktyg/prov.ts grund/databas
node prov/databas/kor.ts spel/blackjack grund/spelbord prov/fixtur grund/databas grund/publicering
```

`npm run kontroll` körs inte. Med en mapp kör `verktyg/prov.ts` också databasproven, och då startar varje fil ett eget kluster. Det är långsamt men rätt.

## 9. Risker, och det som lämnas

Sannolikhet och påverkan är skattningar, 1 till 5.

| # | Risk | Sannolikhet | Påverkan | Motmedel |
|---:|---|---:|---:|---|
| 1 | **Tiden i CI.** Hela `spel/blackjack` flyttar till jobbet `databas`, som har 10 minuter, och `kor.ts` avbryter efter 9. De 451 gamla proven tog 183 till 194 sekunder på en lastad dator, och 76 kommer till | 3 | 4 | Mät ensamt. PGlite där det räcker, högst tre egna kluster. Räcker det inte: databasproven i ett eget paket under `prov/`, som första körningen föreslog. Det är ledarens beslut |
| 2 | **Lås som döljer varandra.** Det globala låset, kedjans lås och spelarens lås räcker var för sig för N23. Provet är då grönt fast ett av dem är borta | 4 | 4 | N23 kör med `globaltLas: false`. För S tas också kedjans lås och spelarens lås bort i kopian |
| 3 | Ett fel byter klass på vägen genom publiceringen, så att ett friskt bord spärras | 3 | 4 | 7.2 punkt 3, och N39 |
| 4 | `pagar` kastar nekandet på fel ställe, och ett kommando i en yttre transaktion rullar inte tillbaka den | 2 | 5 | 7.3. `delad-transaktion.test.ts` faller då |
| 5 | Ett prov hänger: PGlite har en session, och `pumpa` väntar på en anslutning som provet håller | 3 | 2 | Regeln i avsnitt 4. `kor.ts` avbryter ett prov efter 5 minuter och säger vilket |
| 6 | Prov faller under last på tidsgränser för anslutning | 3 | 2 | Kör om en gång, och skriv det i kvittot. Faller det igen är det rött |
| 7 | En dödad process håller kvar sina lås en stund, så att nästa kommando får `55P03` | 3 | 2 | Vänta tills anslutningen är borta ur `pg_stat_activity`, aldrig en fast paus |
| 8 | Provhjälpen har ett fel som alla fem delar ärver | 2 | 4 | `databashjalp.test.ts`, och hjälpen lägger ut spelet med riktig kod |
| 9 | Databasprovet visar ett fel i lagret eller koordinatorn | 3 | 4 | Det är därför de skrivs. Delen rapporterar, hopsättningen rättar, och rättningen granskas av någon annan |

### Till ledaren

- **Dubblett i kontraktet.** `kontrakt/handelser.ts` har egna `vardTio`, `summa` och `arBlackjack`, som gör samma sak som `handsumma` och `arBlackjack` i `kontrakt/hand.ts`. Den ändras inte här, för `hand.ts` har inga typer att läsa, bara funktioner. Minsta ändring: `import { arBlackjack, handsumma } from './hand.ts';` i `handelser.ts`, och de tre egna stryks.
- `provversion()` i fixturen har en marker som databasen nekar. Den rättas bäst när minnesproven ändå skrivs om.

### Till steg 7

- Tillträdet nekar `join` och insatser i ett stängt spel. Bordet gör det inte.
- Resultatet döljs i urvalet för klienten tills rundan är avräknad. Bordet döljer det inte.
- Fälten `ledgerId`, `startedSeq` och `waitingOn` stryks ur svaret, och id:n prövas innan `lasSkounderlag` anropas.
- `vidFel` bär felet. Tjänsten loggar kod och bord, och aldrig feltexten till en klient.
- `T/blackjack/shared-table-client-snapshot.mjs` rad 257, och rutten för skobeviset med roll, bolag och fråga.

### Till steg 8

- Det globala låset, `globaltLas`, den gemensamma kedjan och skobevisets tak på 10 000 rader.
- Utkorgen, mottagaren, översättaren och `visningsgrind.ts`. Då skrivs `mottagare-databas` och leveransdelen av `handelser-databas` om.
- Bolagslåset. Till dess kan en paus som sparas i samma ögonblick som en klockhändelse släppa igenom en runda till.
- `delad-transaktion.test.ts`, fallen om låsordningen.
