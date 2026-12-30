# F15: vägarna

**Slutsats:** en ren graf över paketets lista i `innehall/rorelser/paket/graf.ts`, och ett prov i `spel/blackjack/prov` som spelar hela rundor på den och skriver ut täckning, luckor och minsta spelbara mängd. Omkring 800 rader med prov (skattat, planens rad säger 550). Inget nytt beroende och ingen ändring i `granser.json`. Beställningen är [rorelsepaketet.md](../../rorelsepaketet.md), avsnitt 5 och 6.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `innehall/rorelser/paket/graf.ts` | Kapar, slår ihop lika segment, söker kortaste kedjan | 180 | 1 |
| `innehall/rorelser/package.json` | Dörren `./paket/graf` | 1 | 1 |
| `innehall/rorelser/LAS-MIG.md` | Dörren och reglerna nedan | 20 | 1 |
| `innehall/rorelser/prov/graf.test.ts` | Proven på en liten lista i kod | 200 | 1 |
| `spel/blackjack/prov/provrundor.ts` | Händelserna, rundorna och översättningen till steg | 150 | 2 |
| `spel/blackjack/prov/tackning.ts` | Täckning, luckor, handlingar som behövs, minsta mängd | 90 | 2 |
| `spel/blackjack/prov/provrundor.test.ts` | Proven mot den incheckade listan, och utskriften | 160 | 2 |
| `spel/blackjack/LAS-MIG.md` | Vad provet säger när ett nytt paket tas in | 10 | 2 |

**Grafens regler**

- **Vilka filmer:** hela filmer med handling och nivå. Delar (`ur`) är bitar av hela filmer och hoppas över. Serier och otolkade saknar handling. Parkerade saknar nivå och är aldrig täckning.
- **Kapningen** går vid varje inre skarv. En bit börjar i skarvens sista ruta och slutar i nästa skarvs första.
- **Ett segment är en kant**, hur många filmer som än har det. Är en hel film precis segmentet gäller dess handling och mål, annars den första filmens i listan. Slutet av dealerns kort 3 till 7 blir så `fran-skon`.
- **Hemväg:** en bit efter filmens första som inte tar eller lägger ett kort. Den har filmens handling, men gör inte steget en gång till.
- **Mellan två steg** får kedjan bara gå genom förbindelser: hemvägar, och kanter utan mål och utan taget eller lagt kort med handlingen `till-skon`, `fran-skon` eller `dra-kort`. Den går alltså aldrig genom ett svep, en gest eller ett kort som ingen bad om.
- **Kortast** räknas i rutor, över hela rundan på en gång. Skarvrutan räknas en gång. Väntan räknas inte.
- **Ett steg utan film är en lucka.** Dealern går till vilan och står kvar där (regel 8 i scenytan). Finns filmen men går den inte att nå stannar spelningen, och svaret säger vid vilket steg.

**Rundornas regler**

- Rundan är en lista händelser (nedan), aldrig filmer. Ett kort är säkert när nästa händelse redan är bestämd: inne i given, och de två korten efter en delning. Efter ett osäkert kort, och efter given, går handen till skon och sedan till vilan. Till handbytet går den bara före ett säkert kort.
- **Grundrundorna, nio stycken:** en per plats med kort 1 till 7 till handen och dealerns kort 1 till 7, ett fullt bord där alla tar ett tredje kort, och en spelare som står direkt.
- **Övriga rundor:** en spelare och ett dealerkort, delning med ett och med två kort var, erbjuden försäkring, tagen försäkring (tas in, betalas ut), sju kort till samma hand, omdelning till hand 3 och 4, och en runda med svep och utbetalning. Det är underlagets rundor a till f, så att talen går att jämföra.
- Markerna begärs bara i den sista, fast en riktig runda alltid har dem. Annars bär varje runda samma lucka. Det står i utskriften.

**Lämnas till senare:** händelser ur spelbordet och valet av variant (6a), tiderna (F8), standard-1 (5a), kartan (5d), filmerna på provsidan (4a). `helGiv` i F14 kapas inte här, se till ledaren.

## 2. Det ägaren kan se

Ingen ny skärm, den kommer i 4a. Från repots rot, utan paketet: `node verktyg/prov.ts spel/blackjack`. Provet skriver en rad per runda (steg, andel med film, längd i sekunder, luckor med våra ord, till exempel "marker, plats 2, ut"), handlingarna som rundorna behöver och minsta spelbara mängd per handling.

## 3. Dörrar

Ny: `@scout/innehall-rorelser/paket/graf`. Den tar bara typer ur `format.ts` och går att läsa i webbläsaren.

```ts
// alla fält readonly
type Bit = { avtryck: string; start: number };            // filmen, och rutan där segmentet börjar i den
type Kant = {
  segment: string; fran: string; till: string; rutor: number; // fran och till är nycklar i poser
  handling: string; mal?: Mal; tar?: KortId; lagger?: KortId;
  hemvag: boolean; filmer: Bit[];
};
type Graf = { poser: Lista['poser']; ut: ReadonlyMap<string, readonly Kant[]> };
type Steg = {
  handling: string; mal?: Mal; lagger?: KortId;           // det som ska hända
  fran?: string; till?: string;                           // skiljer insamlingens början och slut åt
  sedan?: string;                                         // dit handen går efteråt. Gäller inte en lucka
  vantar?: true;                                          // en slinga som inte räknas i tiden
};
type Led = { kant: Kant; film: Bit; steg: number | null }; // null: en förbindelse. Fortsätter i samma film när det går
type Spelning = { led: Led[]; rutor: number; luckor: number[]; stopp: number | null }; // index i steg

const VILAN: string, SKON: string;                        // ankarna A1 och A2.3, på ett ställe
function grafUr(lista: Lista): Graf;
function spela(graf: Graf, steg: readonly Steg[], fran?: string): Spelning;      // fran är vilan om inget sägs
function kedja(graf: Graf, vag: { fran: string; till: string; steg: Steg }): Spelning; // ett kort mellan två ankare
```

I proven, internt i `spel/blackjack/prov`: typen `Handelse` (`insatserna-stangs`, `given`, `kort`, `delning`, `erbjuden-forsakring`, `kontroll`, `forsakring`, `vandning`, `dealerkort`, `utbetalning`, `insamling`), `steg(handelser): Steg[]`, `GRUNDRUNDOR`, `OVRIGA`, `tackning(graf, runda)`, `behovs(lista, rundor)` och `minsta(lista, rundor)`.

- `behovs` tar bort alla filmer med en handling i taget och bygger grafen på nytt (rättat efter granskningen: planen tog först bort kanterna, och då försvann också lika bilder ur andra filmer). Handlingen behövs när en runda då får en lucka eller stannar.
- `minsta` tar bort en hel film i taget, högsta nivån först, och behåller borttagningen när alla grundrundor går. Svaret är en mängd där ingen film går att ta bort. Bara rundor vars kedja använde ett segment som försvann spelas om. Utan det tog en provräkning 27 sekunder; målet är under 5.

## 4. Prov

Inga prov flyttas ur de gamla repona (0 fall). Alla är nya.

| Fil | Visar | Fall (skattat) |
|---|---|---:|
| `graf.test.ts` | Kapning vid en skarv, vid två, och vid en ställning som står still i flera rutor. Lika segment blir en kant med alla sina filmer, och den hela filmens handling vinner. Delar, parkerade och otolkade är inte med. Kortaste vägen väljs, och skarvrutan räknas en gång. Kedjan går inte genom svepet när vägen till skon saknas. `sedan` styr vägen hem. En lucka, ett stopp, en väntan utan tid. Två kedjor med samma längd ger alltid samma svar | 14 |
| `provrundor.test.ts` | Grundrundorna går utan lucka. Övriga rundor stannar aldrig, och har bara luckor som reservtrappan tar: marker, försäkringsmarker, hand 3 och 4. Varje film i en kedja slås upp i listan, och slutrutan har samma ställning och version som nästa films startruta. Varje lagt kort är det som begärdes, i ordning. Handen går till handbytet bara före ett säkert kort. Varje handling som behövs i grundrundorna har `kravs` sant. Minsta mängden spelar grundrundorna, och ingen film går att ta bort | 9 |
| Samma fil, prov som ska fälla | Utan draget, utan ett enda kort och utan vändningen går grundrundan inte, och felet säger runda och steg. `kravs` falskt för en handling som behövs hittas | 4 |

Att varje handling i listan finns i `HANDLINGAR`, med giltigt mål, prövas redan i `handlingar.test.ts` (F15a) och skrivs inte en gång till. Inget prov nämner ett antal ur paketet. Bär ett nytt paket en film som saknas i dag försvinner luckan, och inget prov faller. Fel pekar ut en film med tolv tecken av avtrycket, kategori och ankare.

**Avstämning.** En provräkning med reglerna ovan på dagens lista, som kvittot ska räkna om:

| Runda | Steg | Med film | Rutor | Underlaget |
|---|---:|---:|---:|---:|
| En spelare, ett dealerkort | 9 | 100 % | 532 | 532 |
| Fullt bord | 33 | 100 % | 1 925 | 1 795 |
| Delning, ett kort var / två kort var | 11 / 13 | 100 % | 595 / 819 | 575 / 759 |
| Försäkring erbjuden / tagen | 10 / 11 | 100 / 91 % | 552 | 552 |
| Sju kort till samma hand | 13 | 100 % | 989 | 929 |
| Omdelning till hand 3 och 4 | 17 | 71 % | 687 | 667 |
| Med svep och utbetalning | 11 | 91 % | 586 | 586 |

Minsta spelbara mängd: 68 hela filmer och en viloslinga, som underlaget. Skillnaden i rutor är vägen hem: underlaget gick rakt till vilan efter ett osäkert kort, här går handen till skon först.

## 5. Beroenden och gränser

Inget nytt beroende: `@scout/innehall-rorelser` är redan utvecklingsberoende i `spel/blackjack` (F15a). `granser.json`, kontraktet och F14:s filer ändras inte. Kortets plats skrivs som text (`P2H1C1`), så provet behöver inte `@scout/innehall-bord`.

**Till ledaren**

- Regeln "annars till skon" kostar 12 till 20 rutor (0,4 till 0,7 s) per osäkert kort i rundorna ovan, mot att gå rakt till vilan, som paketet också har film för. Rättas regeln i 6a är det en rad i `provrundor.ts`.
- `helGiv` tar fortfarande hela filmer, så dealerns kort 3 till 7 blir ingen hel giv. Segmenten finns nu i grafen. Kapningen i `spar.ts` hör till F10 eller 5a.
- 4a får inte läsa `spel`. Den skriver sina egna steg och anropar `spela`.

## 6. Delar

| Del | Skriver i |
|---|---|
| 1 grafen | `innehall/rorelser/`: `paket/graf.ts`, `package.json`, `LAS-MIG.md`, `prov/graf.test.ts` |
| 2 provrundorna | `spel/blackjack/`: `prov/provrundor.ts`, `prov/tackning.ts`, `prov/provrundor.test.ts`, `LAS-MIG.md` |

Del 1 skriver först av allt typerna, funktionernas signaturer och raden i `package.json`. Del 2 läser dörren och börjar med händelserna och rundorna, som inte kräver sökningen.
