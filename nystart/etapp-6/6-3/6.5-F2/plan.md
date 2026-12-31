# 6.5-F2: tagningens format, snitten och knutarna

**Slutsats:** en ny fil, `innehall/filmklipp/tagning.ts`, säger hur en version av snitten ser ut, prövar den, räknar fram det första förslaget ur rörelselistan och säger om en gammal film fortfarande passar. Bara räkning. Omkring 580 rader med prov (skattat; förplanens rad säger 480). Inget nytt beroende och ingen ändring i `granser.json`.

## 1. Innehåll

| Fil i `innehall/filmklipp/` | Gör | Rader | Del |
|---|---|---:|---|
| `tagning.ts` | Formatet, `provaSnitt`, `foreslaSnitt`, `rorelserutaVid`, `lageMotListan` | 210 | 1 |
| `falt.ts` | Fältreglerna som `kontroll.ts` redan har och `tagning.ts` också behöver: heltal, tomt, ankare, rutor och mål. Flyttas ut, ändras inte. Intern, ingen dörr | 30 | 1 |
| `kontroll.ts` | Läser reglerna ur `falt.ts` | −20 | 1 |
| `package.json`, `LAS-MIG.md` | Dörren `./tagning`, och hur snitten räknas | 20 | 1 |
| `prov/tagning.test.ts` | Formatet, `provaSnitt` och `rorelserutaVid` | 130 | 1 |
| `prov/smalistor.ts` | De två påhittade smålistorna | 90 | 2 |
| `prov/tagning-listan.test.ts` | `foreslaSnitt` och `lageMotListan` mot listan och smålistorna, och provet av utskrivna namn | 120 | 2 |

**Regler**

- **En version av snitten är en lista med led.** Varje led har egna rutor i filmen. Två led som följer på varandra delar skarvrutan. Finns det rutor emellan står dealern stilla där, och de hör inte till något klipp. Så blir en skarv i listan samma intervall här.
- **Ledet säger vad det visar med samma fält som klippet**, och pekar på rörelsen med filmens avtryck (SHA-256) och rutor. Inte med `segment`: det gäller bara inom ett paket (läst i `paket/format.ts`). Inte med databasens id: det slår den upp som skriver klippet (6.5-3).
- **Knutarna** är par av filmens ruta (i tagningen) och rörelsens ruta: första rutan, landningen när ledet lägger ett kort, och sista rutan. Typen är `Stodpunkt` ur `kortspar.ts`. De yttersta ligger alltid i ledets ändar. Ett led utan rörelse har inga knutar.
- **Förslaget räknas ur längderna, aldrig ur bildtakten.** Följdens rutor läggs jämnt mellan filmens första och sista ruta. Samma längd ger exakt listans rutor. En film i 24 bilder i sekunden, eller en person som är långsammare, ger rätt andel av sig själv. Avrundning görs från följdens början, så felet växer inte.
- **En film med handling är ett led**, också när den har skarvar inuti: den som vill ha två led väljer delarna. En film utan handling är en serie och delas vid sina skarvar. Varje bit får handling och mål av filmen som visar precis de bilderna. Finns ingen sådan är handlingen null, och ledet blir inget klipp.
- **Läget mot listan** prövas i den här ordningen: `utan-plats` (ingen film med nivå har samma handling och mål), `annat-ankare` (ingen av dem går mellan samma ankare i samma version), `aldre-rorelse` (ingen av dem är filmen som ledet följer), `passar`. Ett led utan rörelse kan bara få ankaret och platsen prövade.
- **Storleken:** högst 150 led och 8 knutar per led, så att den största listan ryms i databasens 200 000 tecken, också med de mellanslag som jsonb lägger till.

**Lämnas till senare:** databasfilen (6.5-F3). Att flytta ett snitt en ruta med knutarna, hoppet i bilden och *Spela skarven* (6.5-2). Kortspåret genom fler än två knutar (6.5-4). Snitt i en film utan vald följd: då finns inget förslag, och utvecklaren sätter leden själv i 6.5-2, i samma format.

**Avvikelser från förplanen:** `foreslaSnitt` avrundar ingen bildtakt, för den behöver ingen. `rorelserutaVid` står inte i dörrlistan, men den är knutarnas betydelse, och 6.5-4 ska inte skriva den en gång till.

## 2. Det ägaren ser

Inget i webben eller studion. På den egna datorn:

```
node verktyg/prov.ts innehall/filmklipp
```

## 3. Dörrar

`@scout/innehall-filmklipp/tagning` är ny och går att köra i webbläsaren. Den läser bara typer ur rörelsepaketets format, och listan kommer som argument. Beställd av 6.5-1 och 6.5-2 i `dorrar-6.md`. Inga andra dörrar ändras.

```ts
/** Vilken film i listan ledet följer, och rutorna i den. */
export type Ledrorelse = { readonly avtryck: string; readonly forsta: number; readonly sista: number };

export type Snittled = Pick<Filmklipp, 'plats' | 'hand' | 'kort' | 'riktning' | 'fran' | 'till'> & {
  /** Null när ingen vet vad biten visar. Då blir den inget klipp. */
  readonly handling: string | null;
  /** Rutorna i tagningen, båda med. */
  readonly forsta: number;
  readonly sista: number;
  readonly rorelse: Ledrorelse | null;
  readonly knutar: readonly Stodpunkt[];
};

/** En version av snitten: det som sparas i film_take_cuts.cuts. Ledets nummer (cut_position) räknas från 1. */
export type Snitt = { readonly form: 1; readonly led: readonly Snittled[] };

/** Prövar en version mot tagningens antal rutor. Varje brist är en mening, och en tom lista betyder godkänt. */
export function provaSnitt(v: unknown, tagning: { readonly rutor: number }): readonly string[];

/** `foljd` är filmernas avtryck i ordning. `film` är rutorna som följden tar, oftast hela filmen. Snittet är null när något brister. */
export function foreslaSnitt(
  lista: Pick<Lista, 'poser' | 'rader'>,
  foljd: readonly string[],
  film: { readonly forsta: number; readonly sista: number },
): { readonly snitt: Snitt | null; readonly brister: readonly string[] };

/** Rörelsens ruta som filmens ruta visar, rakt emellan knutarna. Kan ha decimaler. Null utanför dem. */
export function rorelserutaVid(knutar: readonly Stodpunkt[], filmruta: number): number | null;

export type Listlage = 'passar' | 'aldre-rorelse' | 'annat-ankare' | 'utan-plats';
export function lageMotListan(
  led: Pick<Snittled, 'handling' | 'plats' | 'hand' | 'kort' | 'riktning' | 'fran' | 'till' | 'rorelse'>,
  lista: Pick<Lista, 'poser' | 'rader'>,
): Listlage;
```

`provaSnitt` nekar: okända fält, fler led eller knutar än taket, en tom lista, ett led kortare än två rutor eller utanför filmen, led i fel ordning eller som går in i varandra, två led som delar ruta men inte ankare och version, knutar utan rörelse, knutar som inte börjar och slutar i ledets och rörelsens ändar, och knutar som inte ökar i både film och rörelse.

`foreslaSnitt` brister: tom följd, en film som inte finns i listan, två filmer som inte möts, och en film med för få rutor. En brist säger filmens nummer i följden, aldrig avtrycket. Får landningen ingen egen ruta i en kort film utgår den knuten.

## 4. Prov

Inget prov flyttas. Kontrollen i games `produktion/klipp.ts` (`granskar`) är underlag för reglerna, men den har inget eget prov här och är låst till nivåer.

| Nya prov | Fall | Del |
|---|---:|---|
| Ett rätt snitt godkänns. Varje regel i `provaSnitt` bryts för sig och ger sin brist. Fel form (null, text, lista med hål) ger en brist och aldrig ett kast | 5 | 1 |
| Den största tillåtna listan ryms i 200 000 tecken, räknat med jsonb:s mellanslag | 1 | 1 |
| `rorelserutaVid`: exakt i varje knut, rakt emellan, null utanför, och samma ruta som `kortsparUr` med två knutar i två takter | 3 | 1 |
| Varje serie i listan ger precis listans skarvar, och varje förslag går igenom `provaSnitt`. Antalet räknas ur listan och får inte vara noll | 2 | 2 |
| Båda smålistorna genom hela kedjan: förslag, prövning och läge. Även i annan takt, med stilla rutor före och efter, och med en landning som får sin knut på rätt ruta | 4 | 2 |
| Bristerna i `foreslaSnitt`, var för sig | 2 | 2 |
| `lageMotListan`: alla fyra lägen, genom att listan ändras och ledet står kvar. En parkerad film ger ingen plats | 3 | 2 |
| Inget ankarnamn och ingen nyckel ur listans `poser` står i paketets `.ts`-filer utanför `prov/` | 1 | 2 |

**Smålistorna:** den ena har få hela givar och en serie. Den andra har kapade led, andra ankarnamn, fler kort, en skarv där dealern står stilla i flera rutor, annan takt och annan bildstorlek. Avtryck, versioner och namn är påhittade. Filtypen finns inte i listans format, så den prövas i 6.5-1.

`kontroll.test.ts` körs oförändrat och visar att flytten till `falt.ts` inte ändrade någon regel.

## 5. Beroenden och gränser

Inget nytt beroende, ingen ny rad i `granser.json` och ingen ändring i låsfilen: `filmklipp` läser redan `innehall/bord` och `innehall/rorelser`. Ingen delad fil ändras.

## 6. Delar

1. **Formatet och räkningen:** `tagning.ts`, `falt.ts`, `kontroll.ts`, `package.json`, `LAS-MIG.md` och `prov/tagning.test.ts`. Skriver först av allt typerna och signaturerna i avsnitt 3.
2. **Listan och smålistorna:** `prov/smalistor.ts` och `prov/tagning-listan.test.ts`. Läser dörren som del 1 skriver först, och kör sina prov när del 1 är klar. Ett fel i räkningen rättas av del 1.

## Till ledaren

- **Smålistorna** ska enligt förplanen också köras av 6.2 och 6.6. `rorelsescheman` får inte läsa `filmklipp`. Den som först behöver dem där flyttar filen till `innehall/rorelser/prov/`, med en dörr som `provspar`. Den mappen är inte det här ledets.
- **Till 6.5-F3:** `cut_position` är ledets nummer, från 1. Taket 200 000 tecken räcker. Klippets rörelse med version slås upp ur ledets avtryck när klippet skrivs. `studio.assets` har kolumnen `sha256`, och `motion_versions.reference_asset_id` pekar dit (läst). Det kräver att den som sparar rörelsen lägger paketets film som referens.
- **En egen, justerad rörelse** finns inte i paketets lista. `lageMotListan` säger *äldre rörelse* om den, tills den som anropar lägger rörelsen som en rad i listan den skickar in. Det hör till 6.5-2 och 6.6-2.
- **Antagande:** alla rörelser i en följd har samma bildtakt. Det gäller en lista i taget, för takten står en gång i den.
