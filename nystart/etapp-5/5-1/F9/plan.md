# F9: måtten för bord, bakgrund och scen

**Slutsats:** tre små paket, omkring 1 400 rader med prov (skattat), i tre delar. Hand 1 och 2 och dealerns rad ryms utan krock med games tal. Hand 3 och 4 ryms bara om korten blir mindre: 0,7 av full storlek. Bordets mått är desamma i den nya kopian av games (`4819a13`) som i den gamla (`ef1210e`). Kameran är ändrad.

Räknat i en tillfällig kopia med games egen kod:

| Prov | Utfall |
|---|---|
| Hand 1 och 2 på sju platser, sju kort var, och dealerns sju kort: 105 lägen | 0 krockar mellan händer, 0 mot sko, slask, insatsringar och kant |
| Dealerns kort 8 till 12, samma steg på 48 mm | Ryms, 0 krockar |
| Kort 8 till 11 i hand 1 och 2 | Ryms med 2 mm steg. Med 3 mm krockar 3 av 56 |
| Casinos färdiga lägen för hand 3 och 4 mot games lägen | 68 av 83 krockar, varav 15 med den egna platsens kort |
| Hand 3 och 4 på alla sju platser samtidigt, sju kort var, närmast den egna ringen | Full storlek: 9 av 14 händer. 0,8: 12. **0,7: 14 av 14** |

## 1. Innehåll

| Fil | Gör | Rader |
|---|---|---:|
| `innehall/bord/format.ts` | Typerna för mått, kortlägen, bordets utseende och tillbehör | 90 |
| `innehall/bord/matt.ts` | Talen: kort, kamera, filt, sarg, hylla, sko, glidplatta, slask, skärkort, ringar, försäkringslinje, golv. Med version | 100 |
| `innehall/bord/geometri.ts` | Ren räkning: kortets hörn, överlapp, hinder, kortet i skons mynning, slaskens mitt, mittlinjen, punkt på bordet till bild och tillbaka | 110 |
| `innehall/bord/platser.ts` | De 208 lägena utskrivna, en rad per hand, och `kortplats(id)`. Talen skrivs av `ta-in.ts` | 80 |
| `innehall/bord/delade-hander.ts` | Söker lägen för hand 3 och 4. Körs bara vid intaget | 110 |
| `innehall/bord/ta-in.ts` | Kommandot som läser talen ur en kopia av games, visar vad som skiljer och skriver om lägena | 120 |
| `innehall/bord/kontroll.ts` | Prövar ett bord och ett tillbehör | 70 |
| `innehall/bakgrunder/{format,kontroll}.ts` | Färg, studio, rum och platt bild. En bild kräver källa och licens | 110 |
| `innehall/scener/{format,kontroll}.ts` | `Bordsscen` och prövningen av den | 150 |
| `prov/` i varje paket | Avsnitt 4 | 390 |
| `package.json` och `LAS-MIG.md` i varje paket | Dörren och en kort förklaring | 90 |

**Tre avgöranden**

1. **Bordets mått säger inget om dockan.** Källfilen har två verkliga dealers axlar, händer och namn. De följer inte med, och inte heller sökregelns villkor om dealerns högra axel. Scenen bär i stället dockans id, version och riggens version som text. Riggens egna mått får sitt format i F5, så en ny rigg ändrar inget här.
2. **Lägena är data, inte kod.** Hand 1, hand 2 och dealerns kort 1 till 7 hämtas ur games `placering.ts`, `kortlagen.ts` och `level-2.ts`, aldrig ur `LIVE.cards`. Ändras de i games körs kommandot igen.
3. **Kort på hand 1 och 2 flyttas aldrig vid en delning.** Bara hand 3 och 4 är mindre, alla lika. Sökningen börjar i full storlek och minskar med 0,05 tills alla 14 händer ryms. Kort 8 till 11 förskjuts 2 mm var, gånger storleken. Från kort 12 ligger de på kort 11, och dealerns från 13 på 12.

**Lämnas med flit**

| Vad | Vem |
|---|---|
| Riggens mått och handpunkter, dealerns längd, stödet under fötterna, armbågar | F5 |
| `lagring.ts` i alla tre, `provaScen` och typen `Scenprov` (paketet `grund/publicering` finns inte än) | F7, 3a, 5a |
| Listan över filtar, skor, slaskar och rum | PR 1, 3a |
| Ljuset i 3D och bordets form i 3D | PR 1 |
| Filmens klippformat | PR 4 |
| Rörelser till de nya lägena för hand 3 och 4 | 5c |

Blir leveransen över 1 500 rader flyttas `innehall/scener` till F7, som ändå är nästa som använder det.

## 2. Det ägaren kan se

Inget på en sida. Bordet med kort syns efter PR 1 och 2b. På datorn, från repots rot:

- `node verktyg/prov.ts innehall` visar proven vid namn.
- `node innehall/bord/ta-in.ts <mapp med games>` säger *Inget skiljer*, eller vilka tal som har ändrats. Med `--skriv` skrivs lägena om.

## 3. Dörrar

`@scout/innehall-bord` har `./format`, `./matt`, `./geometri`, `./platser` och `./kontroll`. De andra två har `./format` och `./kontroll`. `ta-in.ts` och `delade-hander.ts` har ingen dörr.

```ts
// @scout/innehall-bord/format. Meter. x mot bildens höger, y upp från filten, z mot spelarna.
export type Punkt = readonly [x: number, y: number, z: number];
export type Plats = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type HandNr = 1 | 2 | 3 | 4;
export type KortId = `P${Plats}H${HandNr}C${number}` | `DC${number}`;       // hand 1 skrivs alltid ut
export type Kortlage = { mitt: Punkt; vridning: number; skala: number };    // grader
export type Kamera = { brannvidd: number; lutning: number; roll: number; hojd: number;
  mitt: { x: number; y: number }; bild: { bredd: number; hojd: number } };
export type Bordsmatt = { version: string; form: string; kalla: string; kamera: Kamera; /* kort, filt, sarg, hylla, sko, glidplatta, slask, skarkort, ringar, forsakring, golv */ };
export type Bord = { id: string; namn: string; form: string; filt: string; tryck: string; tra: string };
export type Tillbehor = { id: string; namn: string; slag: 'sko' | 'slask' | 'stol'; form: string };
// ./matt
export const MATT: Bordsmatt;
// ./platser
export const PLATSVERSION: string;
export function kortplats(id: KortId): Kortlage;                            // kastar vid ett okänt id
// ./geometri
export function kortHorn(lage: Kortlage, luft?: number): readonly Punkt[];  // alltid fyra
export function overlappar(a: readonly Punkt[], b: readonly Punkt[]): boolean;
export function hinder(m: Bordsmatt): readonly { namn: string; horn: readonly Punkt[] }[];
export function skomynning(m: Bordsmatt): { mitt: Punkt; lang: Punkt; kort: Punkt; ut: Punkt };
export function slaskmitt(m: Bordsmatt): { mitt: Punkt; vridning: number };
export function mittlinje(m: Bordsmatt): { genom: Punkt; tvars: Punkt };
export function kameraram(k: Kamera): { lage: Punkt; fram: Punkt; hoger: Punkt; upp: Punkt };
export function tillBild(p: Punkt, k: Kamera): { x: number; y: number } | null;
export function tillFilt(bild: { x: number; y: number }, k: Kamera): Punkt | null;
// ./kontroll. En tom lista betyder godkänt. Samma form i alla tre paketen.
export function provaBord(v: unknown): readonly string[];
export function provaTillbehor(v: unknown): readonly string[];

// @scout/innehall-bakgrunder/format
export type Bakgrundsvisning = { slag: 'farg'; farg: string } | { slag: 'studio' }
  | { slag: 'rum' | 'platt'; bild: string; telefonbild: string | null; horisont: number; ljusstyrka: number };
export type Ursprung = { kalla: string; licens: string };
export type Bakgrund = { id: string; namn: string; visning: Bakgrundsvisning; ursprung: Ursprung | null };
export function provaBakgrund(v: unknown): readonly string[];               // ./kontroll

// @scout/innehall-scener/format. Aldrig person, underlag eller rättighet.
export type Scendealer = { slag: 'docka'; docka: string; version: number; riggversion: string; fil: string }
  | { slag: 'film'; filmdealer: string; version: number } | { slag: 'stillbild' };
export type Bordsscen = { sceneId: string; version: number; dealer: Scendealer; bord: Bord; mattversion: string; platsversion: string;
  bakgrund: Bakgrundsvisning; sko: Tillbehor; slask: Tillbehor; stol: Tillbehor | null; stillbild: string | null };
export function provaBordsscen(v: unknown): readonly string[];              // ./kontroll
```

## 4. Prov

Sju fall flyttas och skrivs om, omkring sexton är nya.

| Prov | Källa | Faller när |
|---|---|---|
| Talen i `matt.ts` och åtta kända lägen står utskrivna i provet | Ny | Ett tal ändras av misstag |
| 49 lägen för hand 1. Hand 2 och dealerns rad fria från alla andra | games `kortlagen` 1, `level-2` 1 | Fel källa |
| Punkt på filten till bild och tillbaka, med kamerans tal | games `dealerstandard` 1 | Fel kamera |
| Mittlinjen inom 3 mm, raden har minst sitt steg, delade händer ligger hos sin plats, försäkringen går fri från de två första korten | casino `kortplatser` 4 | Källan är fel avskriven |
| **Alla 28 händer med elva kort och dealern med tolv, samtidigt:** inget kort på en annan hand, en ring, ett hinder eller utanför filten | Ny | Grannar delar till fyra |
| Hand 3 och 4 ligger närmast den egna ringen. Hand 1 och 2 har full storlek | Ny | Handen hamnar hos grannen |
| Kort 8 och 13 och okända id:n | Ny | Kort 8 ligger på kort 7 |
| Sökningen på ett litet påhittat bord, också när inget ryms | Ny | Den svarar med en krock |
| `ta-in.ts` på en påhittad liten källmapp: lika, ett ändrat tal, `--skriv`. Filen i Git är exakt den som skrivs av sina egna tal | Ny | Någon ändrar lägena för hand |
| Kontrollerna: en giltig post av varje slag och en per fel | Ny | Bild utan licens, två dealerslag, en scen med person eller rättighet |

## 5. Beroenden och `granser.json`

Inget nytt yttre beroende. `innehall/scener` beror på `@scout/innehall-bord` och `@scout/innehall-bakgrunder` (`0.0.0`). `package-lock.json` får bara raderna för de tre paketen. I `vantar` stryks nio rader, inget läggs till:

```
innehall/bakgrunder/format.ts   innehall/bakgrunder/kontroll.ts   innehall/bakgrunder/prov
innehall/bord/format.ts         innehall/bord/kontroll.ts         innehall/bord/prov
innehall/scener/format.ts       innehall/scener/kontroll.ts       innehall/scener/prov
```

`npm run form` är röd tills alla tre delarna finns. Det prövas vid hopsättningen.

## 6. Delar

| Del | Skriver | Väntar på |
|---|---|---|
| `matten` | Paketen, `granser.json`, låsfilen, `bord/{format,matt,geometri}.ts` och deras prov. **Först av allt:** `package.json` i alla tre och `bord/format.ts` | – |
| `korten` | `bord/{platser,delade-hander,ta-in}.ts` och deras prov | `bord/format.ts`, sedan `matt.ts` och `geometri.ts` |
| `scenen` | `bord/kontroll.ts`, `bakgrunder/` och `scener/` | `bord/format.ts` |

## Till ledaren

1. **Det som skiljer mellan kopiorna av games.** Kameran: brännvidd 3 199,9 blev 1 290,3 bildpunkter, höjd 1,551 blev 0,6175 m, 2,85 m bakåt blev 0, bildens mitt i höjdled 525,5 blev 485,5. Dealerns längd hålls nu mellan 166 och 173 cm och fotstödet räknas på ett nytt sätt; båda hör till F5. Lika i båda: hela `table-live.ts`, `space.ts`, `placering.ts`, `kortlagen.ts`, `level-2.ts`, `bank.json` och `rorelseschema.json`.
2. **Hand 3 och 4 med 0,7 storlek är ett val som ägaren bör få se i PR 2b.** Med alla platser delade ligger en hand upp till 28 cm från sin ring. Talen är från min sökning; byggarens kan skilja lite.
3. **5c blir större.** De 83 rörelserna landar på casinos lägen, och 68 av dem krockar med games lägen. Landningen måste flyttas, som games gör för kort 2 till 7, och kortet måste bli mindre på vägen. Annars läggs korten utan rörelse. Förplanens tal, 13 krockar av 83, stämmer inte med min räkning.
4. **Provet av "alla 124 kortplatser" i 6a** blir 208: 196 för spelarna och 12 för dealern.
5. **F5** får tre filer till ur den nya kopian: `handmatt.ts`, `sarg.ts` och `gemensamt/rigg/hand.ts`. Handens punkter läses där ur `leder.json`, så riggens format ska bära dem som data med version.
6. `ta-in.ts` startar games kod i en tillfällig kopia av mapparna `spel`, `rorelser` och `gemensamt`. Den fungerar utan installerade paket och utan `material/` (provat). Den kan flytta till dealerworkern när det paketet finns.
