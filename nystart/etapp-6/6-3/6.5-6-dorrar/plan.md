# 6.5-6-dorrar: ren räkning för den mjuka skarven

**Slutsats:** en ny fil i `innehall/filmklipp` med fem funktioner: ankarets ruta, avgörandet, vikten, kortskyddet och toningen. En del, omkring 420 rader med prov (skattat; uppdraget säger 350). Ingen databasfil, inget nytt beroende, ingen skärm, inget jobb. Planen bygger på läsning och på en mätning av de påhittade givarna. Inget av koden är skrivet än.

## 1. Innehåll

| Fil i `innehall/filmklipp/` | Vad | Rader |
|---|---|---:|
| `mjuk-skarv.ts` (ny) | De fem funktionerna | 150 |
| `filmpunkt.ts`, `filmkort.ts` | `avstandTill` flyttas till den första, som ingen dörr har. Samma svar som förut | 3 |
| `package.json`, `LAS-MIG.md` | Dörren `./mjuk-skarv` sist i `exports`, en rad sist i tabellen och stycket *Så blir skarven mjuk* | 30 |
| `prov/mjuk-skarv.test.ts` (ny) | Ritade rutor | 240 |

| Sak | Så blir det | Skäl |
|---|---|---|
| Ankarets bild | Den frilagda rutan där snittet **först** är i ankaret, räknat på namn och version, som i `motas` | Alla klipp ur tagningen möts i samma bild, utan fil eller rad |
| Redan lika | När ändens ruta **är** ankarets ruta. Aldrig för att hoppet är litet | Två lika rutor är ändå inte samma bild |
| Gränsen | Grönt och gult tonas, rött nekas: `hoppfarg` ur `strecken.ts`, inga nya tal | Rött heter *Stort hopp* på skärmen, och inget av de 275 mätta snitten är rött. Nekas gult faller 22 % av dem. Hoppet följer med i svaret, så skärmen kan säga *Märkbart hopp* |
| Måttet | `hoppMellan` på tagningens egna rutor. Kastar om bilden inte är 160 bred, och när rutorna inte har något grönt gemensamt | Då går det inte att mäta på en frilagd ruta av misstag |
| Vikten | 1 i ändens ruta, 0 från åtta rutor in, `t²(3 − 2t)` däremellan. I ett klipp under 16 rutor är toningen halva klippet, avrundat nedåt | Åtta är förlagans tal. Ingen ruta tonas mot två bilder |
| Toningen | Färgen är redan gånger täckningen. Båda blandas med samma vikt, täckningen genom `maskkurva.ts`, och färgen blir aldrig ljusare än täckningen. Vikt 0 och 1 ger rutans och ankarets egna byte | Ingen grå arm och ingen grön kant. Förlagan räknade i grönt och kopieras inte |
| Kortskyddet | Varje läge där kortspårets fyra hörn är högst 1 cm över filten, i hela klippet och i varje ruta. Vikten är 0 i kortet och 12 % av dess längsta sida utanför, och full efter 12 % till | Hänger inte på att den som anropar skickar landningen. I de påhittade givarna är kortet under 1 cm två rutor före landningen och över 5 cm i skon och i händerna (mätt). Hålet för filmens kort når 9 % |
| Kort i handen | Skyddas inte | Annars tonas handen men inte fingrarna om kortet |

**Lämnas till 6.5-6:** valet på skärmen, meningarna, jobbet som läser rutorna och kodar, och sparningen. **Byggs inte:** ankarbilderna ur databasen, förlagans likhet mellan silhuetter, och dess val av bästa ruta.

## 2. Det ägaren ser

Inget i webben eller studion. På den egna datorn: `node verktyg/prov.ts innehall/filmklipp/prov/mjuk-skarv.test.ts`

## 3. Dörrar

```ts
// @scout/innehall-filmklipp/mjuk-skarv
/** Ledets ände och rutan vars bild är ankaret, båda räknade i tagningen. */
export type Skarvande = { readonly ruta: number; readonly ankarruta: number };
/** En post per led, i ledens ordning. Också för ett led som inte blir något klipp. */
export function skarvandar(snitt: Snitt): readonly { readonly fran: Skarvande; readonly till: Skarvande }[];

/** Så bred är bilden som hoppet mäts på. */
export const MATBREDD = 160;
export type Skarvlage = { readonly lage: 'lika' } | { readonly lage: 'tonas' | 'nekas'; readonly hopp: number };
/** Bilderna är tagningens egna rutor i rgb24, aldrig frilagda. Är änden ankarets ruta läses de inte. */
export function provaAnden(ande: Skarvande, bilder: { readonly anden: Uint8Array; readonly ankaret: Uint8Array }, bild: Storlek): Skarvlage;

/** Mot vilken ände rutan tonas, och ankarets del, över 0 till och med 1. Null när rutan inte tonas. `ruta` räknas i klippet. */
export function ankarvikt(ruta: number, rutor: number): { readonly ande: 'fran' | 'till'; readonly vikt: number } | null;
/** Ett tal per punkt i filmen: 0 där ett kort landar eller ligger, 1 där toningen är fri. */
export function kortskydd(spar: Kortspar | null, klipp: Pick<Filmklipp, 'rutor' | 'bild' | 'utsnitt'>, kamera: Kamera): Float32Array;
/** Ankaret är null för en ände som redan är lika. En ruta in ger en ny ruta ut, lika stor. `n` räknas i klippet. */
export function skapaToning(
  klipp: Pick<Filmklipp, 'rutor' | 'bild'>,
  ankare: { readonly fran: Uint8Array | null; readonly till: Uint8Array | null },
  skydd: Float32Array,
): (ruta: Uint8Array, n: number) => Uint8Array;
```

Ingen annan dörr ändras. `avstandTill` blir ingen dörr.

## 4. Prov

Ur förlagans `snabb-ankare.test.mjs` skrivs 3 av 11 fall om: vikten, toningen och kortskyddet. Kodaren som dör hör till jobbet. Resten gäller förlagans filer och köp och följer inte med. **S** ska ses falla en gång.

| `mjuk-skarv.test.ts` | Fall |
|---|---:|
| Vikten: 1 i ruta 0 och i den sista, null precis utanför, sjunker varje ruta och är speglad. Klipp med 2, 3, 15, 16, 17 och 40 rutor har aldrig en ruta med två ändar. Ett klipp med en ruta, och en ruta utanför klippet, kastar | 1 |
| **S** Ruta 0 och den sista är ankarets byte, och varje ruta utanför toningen är sin egen. En ände med null är orörd | 1 |
| **S** En arm i den ena bilden och tomt i den andra, åt båda hållen: täckningen följer vikten, och färgen delad med täckningen är armens | 1 |
| **S** Ankaret har en hand över kortets plats. Kortets yta är klippets egen i varje ruta: en hel giv, ett överlapp, ett kort som ligger från ruta 0, och ett kort klipp som landar inne i toningen. Runt kortet i handen tonas det | 2 |
| **S** Utfallet: en hel giv genom toningen har lika många rutor, lika stora. Klippet och kortspåret är frysta och oförändrade, med samma `slappruta`, och `provaKlipp` och `provaKortspar` godkänner dem | 1 |
| Hoppet: 1,5 och precis 3 tonas, minsta steg över 3 nekas, och 0 mellan två olika rutor tonas. Samma svar som `hoppfarg` | 1 |
| **S** En annan pose nekas. En bild som är 320 bred, en för kort ruta och en frilagd ruta kastar | 1 |
| **S** Ankarrutan i båda listorna i `smalistor.ts`: den lägsta rutan med samma namn och version. Samma namn i två versioner blandas aldrig, och samma snitt ger samma svar | 1 |
| Samma indata ger samma byte, rutorna som kom in är orörda, och fel storlek på ruta, ankare eller skydd kastar | 1 |

`filmkort.test.ts` körs oförändrat. `tagning-listan.test.ts` läser paketets kod och fäller ett utskrivet ankarnamn.

## 5. Beroenden och `granser.json`

Inget nytt beroende, ingen ändring i låsfilen och ingen i `granser.json`.

## 6. Delarna

En del, `skarven`: allt ligger i samma fil och prövas med samma ritade rutor, så två byggare skulle mest vänta på varandra.

## Till ledaren

- **Gult tonas** är mitt avgörande. Ska gult nekas är det en rad och ett prov.
- **Hoppet hittar inte varje fel pose.** 60 % av slumpade rutor ur samma film är också gröna. Klippet kommer som ogranskat, och personen som granskar är spärren.
- **Film med egna kort:** varje kort som ligger på filten höjer hoppet med omkring 0,2 till 0,3 (räknat). Efter tio till femton kort nekas änden fast posen är rätt. Felet går åt det säkra hållet. Räcker det inte får jobbet hoppa över kortens ytor i båda bilderna.
- **6.5-6, ordningen:** friläggning, hål, flyttad hand, toning, kodning. Ankarets ruta går genom samma friläggning och hål, med klippets eget utsnitt. Den lilla bilden skalas med medelvärde, som i webbläsaren.
- **6.5-6, generationen:** `motas` kräver samma generation. Får de mjuka klippen en ny möter de inte tagningens andra klipp, och ett nekat klipp blir en lucka. Förslag: behåll generationen och spara snittet som en ny version, så får klippen nya id:n.
- **6.5-6, hela klippet nekas** när någon av ändarna nekas, som i planen. Det gamla klippet ligger då kvar som det är.
- **6.5-5:** ett framräknat kort som slutar i landningen har ett ankare som inte finns i snittet. Den änden tonas inte.
- **Två tagningar** av samma dealer har var sin ankarbild. Skarven mellan dem blir inte mjukare.
- **Kända gränser:** rör sig handen fort i klippets sista åtta rutor kan en svag dubbelbild synas. Måtten är bara prövade på ritade rutor.
- **Krockar vid intaget:** sista raden i `exports` och i tabellen i `LAS-MIG.md`. Båda sidor behålls.
