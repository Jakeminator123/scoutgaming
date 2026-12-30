# F6: databasfil 060, handlingarna, handens summa och klientpaketet

**Slutsats:** omkring 1 400 rader med prov (skattat), i tre delar. Inget nytt beroende utifrån och inget som syns på en sida. `060` ger filmdealern, sko och slask, bakgrundens slag och klippens fält. En låst scenversion pekar på en fast uppsättning klipp, också på film.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `grund/databas/schema/060-scenytan.sql` | Tabellen nedan | 300 | A |
| `grund/databas/{schemakrav.ts,roller/matris.ts,roller/03-rattigheter.sql,LAS-MIG.md}` | Summan, rättigheterna och lås 7, under rubriken *Etapp 5: scenytan (060)* | 100 | A |
| `granser.json` | Raderna i avsnitt 5 | 12 | A |
| `grund/databas/prov/*`, `grund/filer/prov/register.test.ts` | Nya prov, och listorna som `060` ändrar | 360 | A |
| `prov/fixtur/{innehall,innehall.test,format.test}.ts`, `package.json`, `LAS-MIG.md` | Rader som går genom formatet | 140 | B |
| `spel/blackjack/kontrakt/{handlingar,hand}.ts`, `karna/runda.ts` | Handlingarna. Summan flyttas ur kärnan | 140 | C |
| `spel/blackjack/prov/{handlingar.test,hand.test,klipplista}.ts`, `klipplista.json`, `dorr.test.ts`, `package.json`, `LAS-MIG.md` | Proven, listan och dess skript | 240 | C |
| `innehall/rorelsescheman/{package.json,format.ts,LAS-MIG.md}` | `Ankare`, `Klippmal`, `Moment` | 60 | C |
| `spel/blackjack/klient/{package.json,tsconfig.json,index.ts,LAS-MIG.md}`, rotens `tsconfig.json`, `package-lock.json` | Paketet med bara typer | 80 | C |

**Det `060` gör**

| Tabell | Ändring |
|---|---|
| `dealers` | `kind`: `docka` (förval) eller `film` |
| `table_designs` | Pekare till 3D-filen (får vara tom) och tryckets färg. Tappar `shoe` och `drawer` |
| `table_props` (ny) | Slag `sko`, `slask` eller `stol`, namn, bordsform, kameror, fil |
| `backgrounds` | Slag, färg, telefonbild, vridning, spegling, oskärpa, ljusstyrka. En regel per slag säger vad som måste finnas och vad som ska vara tomt. `light` får vara tomt |
| `motions`, `motion_schedule_items` | Plats, hand, kort, riktning. Schemats rad får också val (förval, variant, bortvald), hur ofta, beskrivning, stämning, *får styras utifrån* (av) och slutord |
| `motion_versions` | *Gjord ur* (källa med version, och sättet) och handbytets ruta |
| `film_dealer_versions`, `film_clips`, `film_dealer_clips` (nya) | Fälten i `scenytan.md`, avsnitt 5. Bara rättighet, anmärkning och granskning får ändras |
| `scene_versions` | Dealerslag `docka`, `film` eller `stillbild`, filmdealer med version, sko, slask. Exakt ett slag. Stolen, stillbilden och det som hör till ett annat slag får vara tomt |
| `studio.scene_files` | Nya delar: film, kortspår, sko, slask, bord, telefonbild. Klippets id sist. Bortvalda klipp, original och förlagor visas aldrig |

**Avgöranden**

1. **Låset bygger på `003`.** En ny rad i `film_dealer_clips` tar lås 7 delat (klass 7 är ledig) och nekas om en scenversion pekar på versionen. `scene_bake_exists()` måste bytas: i dag nekar den varje scen utan bakning, alltså film och stillbild. Den nya tar lås 5, 6 och 7 bara för det som finns, och kräver en bakning bara för en docka. Ett tomt schema eller en tom bakning går att låsa för en stillbild.
2. **Skrivordning:** schemats rader, bakningen, filmklippen, sist scenversionen. Den som låser läser innehållet efteråt, som i `003`.
3. **En filmscen pekar på samma schema som sin filmdealers version**, genom en nyckel över båda.
4. **Gamla rader följer med** genom `ALTER TABLE`, utan att en trigger stängs av. Gamla bakgrunder blir `rum`, och ljuset `{}` blir tomt.
5. **Färgerna prövas av formatet, inte av databasen,** för gamla bord har andra värden. Bakgrundens nya färgkolumn prövas i båda.
6. **Slutordet bor på raden som gör klippet till variant.** Andra rader får inget.
7. **Stadiet är ingen kolumn.** Det läses ur handlingen. Alla tio har minst ett klipp, så inget stryks. TILLBAKA står kvar, liksom ankaret vid kortet (A3), tills fråga 7 är besvarad.
8. **`Moment` tar handlingen som typparameter,** för `innehall` får inte läsa `spel`. Den har också `mal`, som förplanen inte nämner: utan plats, hand och kort går klippet inte att välja.
9. **Filmdealerns täckning räknas,** den sparas inte.
10. **Klipplistan** är games lista med bara handling, plats, hand, kort och riktning. Inga id:n och inga namn. Antalet klipp skrivs aldrig i kod eller prov.

**Lämnas:** lagringen som läser `060` (F7), `standard-1` och täckningen (5a), kontrollen att skon passar bordet (F7, 5a), filmklippens format och kontroll (PR 4), beställning, återtagande och radering av klipp (etapp 6), `valj-rorelse` (när `Presentation` finns), React i klientpaketet (5.2). `game_versions` rörs inte; de kolumnerna hör till `032`.

**Blir det över 1 500 rader:** klipplistan, skriptet och dess prov går till 5a. Provet mot casinos rörelser stannar.

## 2. Det ägaren kan se

Ingen sida ändras. Från repots rot visar proven att `060` går in, att en låst scen är fast och att handlingarna täcker listan:

```
node prov/databas/kor.ts grund/databas
node prov/databas/kor.ts prov/fixtur
node verktyg/prov.ts spel/blackjack
```

Det syns först i F7, *Nytt spel* (5.3) och studion (PR 3a).

## 3. Dörrar

```ts
// @scout/spel-blackjack/kontrakt/handlingar
export type Stadium = 'vila' | 'insatser' | 'redo' | 'giv' | 'tillbaka' | 'delning' | 'spelarens-tur'
  | 'dealerns-tur' | 'forsakring' | 'avslut';
export type Handling = 'vila' | 'svep' | 'till-skon' | 'fran-skon' | 'vanta-vid-skon' | 'dra-kort' | 'ge-kort' | 'titta'
  | 'hand-hem' | 'ratta-kort' | 'dela' | 'peka' | 'vand-kort' | 'erbjud-forsakring' | 'forsakring' | 'marker' | 'samla-in';
export type Krav = 'aldrig' | 'far' | 'maste';
/** Utan plats gäller klippet dealern, eller hela bordet. `kravs`: utan klippet går en runda inte att spela. */
export type Handlingsrad = { readonly stadium: Stadium; readonly plats: Krav; readonly hand: Krav; readonly kort: Krav;
  readonly riktning: Krav; readonly kravs: boolean };
export const HANDLINGAR: Readonly<Record<Handling, Handlingsrad>>;

// @scout/spel-blackjack/kontrakt/hand. Ersätter handValue i karna/runda.ts.
export function handsumma(kort: readonly Kort[]): { total: number; soft: boolean };
export function arBlackjack(kort: readonly Kort[]): boolean;   // två kort och 21. Delad hand avgör kärnan, som i dag

// @scout/innehall-rorelsescheman/format
export type Ankare = 'A1' | 'A1.2' | 'A2.3' | 'A2M' | 'S1' | 'A3';   // A3: vid kortet, tills fråga 7 är besvarad
export type Klippmal = { readonly plats?: number; readonly hand?: number; readonly kort?: number; readonly riktning?: 'ut' | 'in' };
/** Tiderna är millisekunder på serverns klocka. */
export type Moment<H extends string = string> = {
  readonly nr: number; readonly handling: H; readonly mal: Klippmal; readonly fran: Ankare; readonly till: Ankare;
  readonly tidigast: number; readonly klar: number; readonly kort?: { readonly shoeDraw: number } };

// @scout/spel-blackjack-klient. Bara typer.
export type Moment = Schemamoment<Handling>;   // Schemamoment är Moment ur rorelsescheman
export type { Handling, Stadium } from '@scout/spel-blackjack/kontrakt/handlingar';
```

Kräver en runda: `vila`, `fran-skon`, `ge-kort`, `vand-kort` och `samla-in`. `hand-hem` är överlappet efter en giv.

## 4. Prov

Inga fall flyttas ur de gamla repona. Handens summa vaktas redan av facit, som inte ändras. Omkring 20 är nya.

| Prov | Faller när |
|---|---|
| `060` mot tom databas, och mot filerna före `060` med gamla rader i | En gammal rad stoppar filen eller får fel slag |
| **Negativt:** ett nytt klipp i en filmdealers version som en låst scen pekar på nekas, också från två anslutningar och i en äldre ögonblicksbild. En ny version går | En låst scen får ett klipp till |
| Två dealerslag i en scen nekas, och inget alls. Filmscen med fel schema eller utan filmdealer nekas | Scenen är tvetydig |
| Stillbildsscen med tomt schema, tom bakning, utan stol och stillbild går in, och låsen i `003` gäller fortfarande för docka | `scene_bake_exists` nekar den, eller slutar vakta dockan |
| Bakgrundens fyra slag: rätt fält går, fel fält nekas | En färg har en bild, ett rum saknar sin |
| Sceners filer: varje del visar sitt eget slag, inget bortvalt, inget original och ingen förlaga | Webben ser en privat fil |
| `webb` läser inte original, granskare eller anmärkning. `spelserver` läser inget av det nya | En rättighet är för vid |
| Fixturens bord, sko, slask och bakgrunder går genom `provaBord`, `provaTillbehor` och `provaBakgrund` | F7 kan inte läsa dem |
| Varje rad i klipplistan har en känd handling med giltigt mål, och varje stadium har minst en rad | Ett klipp hör ingenstans hemma |
| Casinos rörelser, avskrivna med stadium som eget facit, ger samma stadium | En handling ligger fel |
| Handens summa: mjuk, hård, flera ess, och blackjack bara med två kort | Flytten ändrade svaret |

**Ändras i samma leverans:** `schema-baslinje` (läsare av `scene_files`, tabellerna, nycklar utan index, decimaltal), `schema-last-scen` (kolumnlista i `COPY`), `schema-studio`, `roller-nekas`, `register` (bakgrundens slag) och `dorr.test.ts` (två kontraktsfiler till). Inget krav tas bort. Raderna skrivs ordagrant i kvittot.

## 5. Beroenden och `granser.json`

Inga paket utifrån. Nya paket i arbetsytan: `@scout/innehall-rorelsescheman` och `@scout/spel-blackjack-klient`, som läser det första och `@scout/spel-blackjack`. Fixturen får `@scout/innehall-bord` och `@scout/innehall-bakgrunder` för provet. Rotens `tsconfig.json` får `spel/blackjack/klient` i `exclude`, som förplanen säger.

| `granser.json` | Rad |
|---|---|
| Nya tabeller | `film_dealer_versions`, `film_clips`, `film_dealer_clips`: ägare `innehall/filmklipp`. `table_props`: ägare `innehall/bord`. Läsare av alla: `innehall/scener` |
| Ny läsare | `innehall/scener` av `scene_files`. `innehall/filmklipp` av `dealers`, `motion_versions` och `motion_schedules` |
| Stryks ur `vantar` | `innehall/rorelsescheman/format.ts`, `spel/blackjack/klient` |

**Till ledaren**

- **Krockar med steg 6 i etapp 4:** `vantar` (raden intill), `package.json` och `dorr.test.ts` i `spel/blackjack`, `matris.ts`, `schemakrav.ts`, `package-lock.json` och `prov/fixtur/package.json`. Med F5: `vantar` och `package-lock.json`. Den som går in sist behåller bådas rader.
- `kontrakt/handelser.ts` i steg 6 räknar handens summa själv. Den bör läsa `kontrakt/hand`.
- `060` mot databasen i molnet kräver ägarens ja, och ska köras före kod som läser de nya kolumnerna.
- `malbild/datamodell.md` och låslistan i `etapp-4/dorrar.md` (klass 7) behöver raderna. F6 skriver inte där.
- Förslag, inte byggt: en hård gräns i `roller-matris.test.ts` för vem som får godkänna ett filmklipp.
- Källorna har personnamn i id:n och filnamn. Inget av dem skrivs av.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| A: `databasen` | `grund/databas`, `grund/filer/prov/register.test.ts`, `granser.json` | Inget. Skriver **först av allt** tabellerna och kolumnerna i `060`. Proven körs klart när B är inne |
| B: `fixturen` | `prov/fixtur` | A:s första steg |
| C: `kontraktet` | `spel/blackjack`, `innehall/rorelsescheman`, `tsconfig.json`, `package-lock.json` | Inget. Skriver **först av allt** de två paketens skelett och låsfilen, också B:s två rader |
