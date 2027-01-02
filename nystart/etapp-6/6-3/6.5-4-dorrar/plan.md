# 6.5-4-dorrar: ny landningsruta, och hål för filmens eget kort

**Slutsats:** två rena räkningar i `innehall/filmklipp`, i två delar som byggs samtidigt. Omkring 550 rader med prov (skattat; uppdraget säger 350). Ingen databasfil, inget nytt beroende, ingen skärm, inget jobb. Hålet har en grind: klarar det inte de ritade svåra fallen går landningen in ensam. Planen bygger på läsning, inget är kört än.

## 1. Innehåll

| Fil i `innehall/filmklipp/` | Vad | Rader | Del |
|---|---|---:|---|
| `strecken.ts` | `landningen` och `medLandningen`, sist i filen | 40 | landningen |
| `prov/landning.test.ts` (ny) | Proven av dem | 140 | landningen |
| `filmkort.ts` (ny) | Var filmens kort kan synas, och hålet i masken | 150 | filmkortet |
| `filmpunkt.ts` (ny, ingen dörr) | Från kamerans bild till filmens punkter, utbruten ur `kortfoljd.ts` | 15 | filmkortet |
| `kortfoljd.ts` | Läser `filmpunkt.ts`. Samma svar som förut | −5 | filmkortet |
| `package.json`, `LAS-MIG.md` | Dörren `./filmkort` sist i `exports`, och reglerna för båda delarna | 35 | filmkortet |
| `prov/filmkort.test.ts` (ny) | Ritade rutor | 190 | filmkortet |

**Landningen**

| Sak | Så blir det | Skäl |
|---|---|---|
| Plats | I `strecken.ts`, ingen ny dörr. `flyttat` duger som den är för steget | Samma mönster: ett nytt helt snitt eller null |
| Vilken knut | Den vars `rorelseruta` är argumentet `landning`. Aldrig platsen i listan | Ett led kan ha två kort |
| Gränserna | Rutan efter knuten före, till rutan före knuten efter | Knutarna måste öka |
| Null | `kort` är null, ingen knut i landningen, landningen är ledets första eller sista knut, okänt lednummer, eller en ruta utanför gränserna eller inte hel | En knut i änden är ledets gräns. Den flyttas med strecket |

**Hålet**, i en ruta som redan är frilagd:

1. **Området** är spårets fyrhörning med en smal marginal. Ett kort som låg stilla när spåret bytte till nästa är också med, för filmens kort ligger kvar där. Måtten är andelar av kortets längsta sida i bilden (omkring 40 till 80 punkter vid 1280, räknat), så de följer filmens storlek.
2. **Kortets färg** är ljus och nästan utan färg, mätt mot det vitaste i området, så att ett kort i skugga räknas. Kantens punkter räknas med färgen delad med täckningen. Skuggan på det gröna är svart och står kvar.
3. **Trycket** är det som är helt omgivet av kortets färg. Det blir också hål. Det som hänger ihop med något utanför området är handen och står kvar.
4. **Nej** när kortets färg finns i en ring strax utanför området: då sticker filmens kort ut, eller så är handen, handsken eller manschetten lika vit. **Nej** också när något som hänger ihop med handen har en färg som handen inte har i ringen, till exempel en bild på kortet under ett finger.
5. Utanför området ändras ingen punkt. Färgen blir svart där masken blir svart.

**Grinden för hålet.** Varje rad i tabellen *Ritade fall* i avsnitt 4 ska ge precis det som står där. Byggaren får ändra måtten men inte facit. Går det inte tas `filmkort.ts`, dess prov, `filmpunkt.ts` och dörren bort, `kortfoljd.ts` återställs, och kvittot säger vilket fall som föll. Tagningar med synliga kort nekas då i jobbet tills vidare.

**Lämnas:** skärmen, krysset, rutten som sparar och jobbet som använder hålet (6.5-4). Flera mål (6.5-5). Spårning av kortet i bilden byggs inte.

## 2. Det ägaren ser

Inget i webben eller studion. På den egna datorn:

```
node verktyg/prov.ts innehall/filmklipp/prov/landning.test.ts
node verktyg/prov.ts innehall/filmklipp/prov/filmkort.test.ts
```

## 3. Dörrar

```ts
// @scout/innehall-filmklipp/strecken, sist i filen
/** Filmens ruta där kortet landar, räknad i tagningen, och hur långt den får flyttas, båda med. */
export type Landning = { readonly ruta: number; readonly lagst: number; readonly hogst: number };
/** `nr` är ledets nummer, från 1. `landning` är rutan i rörelsen som ledet följer, som i `kortUrFilm`. */
export function landningen(snitt: Snitt, nr: number, landning: number): Landning | null;
/** Snittet med bara den knuten flyttad till `ruta`. Räkna ur den sparade versionen. Null som i `landningen`, och utanför gränserna. */
export function medLandningen(snitt: Snitt, nr: number, landning: number, ruta: number): Snitt | null;

// @scout/innehall-filmklipp/filmkort
/** Kortets fyra hörn i filmens punkter. */
export type Kortruta = readonly [Bildpunkt, Bildpunkt, Bildpunkt, Bildpunkt];
/** Där filmens egna kort kan synas, en lista för varje ruta i klippet, med en plats för varje kort i spåret. `landningar` är klippets rutor där ett kort landar. */
export function kortomraden(spar: Kortspar, klipp: Pick<Filmklipp, 'rutor' | 'bild' | 'utsnitt'>, kamera: Kamera, landningar: readonly number[]): readonly (readonly (Kortruta | null)[])[];
/** `punkter` är hålets storlek i varje område, 0 när handen täcker kortet. `nej` är en mening som går att visa, och då görs klippet inte. */
export type Utankort = { readonly ruta: Uint8Array; readonly punkter: readonly number[] } | { readonly nej: string };
/** Kastar när filmen inte visar kort. Rutan kommer ur `skapaFrilaggning`, och svaret är en ny ruta. */
export function skapaKorthal(tagning: Pick<Tagningsuppgift, 'kort'>, bild: Storlek): (ruta: Uint8Array, omraden: readonly (Kortruta | null)[]) => Utankort;
```

Ändrat efter granskningen: `punkter` var en summa, så ett tidigare landat kort dolde att det nya saknades. Och utan `landningar` tappades ett kort som landar strax före nästa.

Ingen dörr har ett fält som kan bära en valör. Ingen annan dörr ändras: `kortUrFilm` svarar som förut.

## 4. Prov

Inget prov flyttas: de gamla repona har inga sparade snitt, och casinos borttagning av filmens kort bygger på spårkort med egna färger. **S** ska ses falla en gång.

| `landning.test.ts` | Fall |
|---|---:|
| Samma ruta ger samma snitt, i båda de påhittade listorna i `smalistor.ts` | 1 |
| **S** Varje ruta mellan gränserna godkänns av `provaSnitt`, och bara den knuten skiljer. En ruta utanför åt båda hållen, 10,5 och NaN ger null. Indata är fryst | 1 |
| Ett led med två kort: rätt knut flyttas, och den andra är gränsen. Dealerns kort, som saknar plats. En rörelse som inte börjar i ruta 0 | 1 |
| **S** Null: led utan kort fast det har en knut där, ingen knut i landningen, landning i ledets ände, lednummer 0, ett för högt och 1,5. En giv som är delad i landningen ger null på båda sidor | 1 |
| **S** Kortspåret efter flytten, tidigare och senare: kortet ligger på sin plats från den nya rutan till ledets slut, och inte i rutan före | 1 |

**Ritade fall** i `filmkort.test.ts`, med facit ur ritningen. Handen får inte tappa en punkt längre än 2 punkter från kortets kant.

| Fall | Ska ge |
|---|---|
| Kort under fingrar, i tre hudtoner, i två storlekar, med och utan brus | Hål i hela kortet, och hela handen kvar |
| **S** Två filmer där bara kortets tryck skiljer, utan finger på trycket | Exakt samma ruta |
| Kortet i handens skugga. Filmens kort 3 punkter fel | Hål |
| Kortet ensamt på det gröna, med skugga | Hål, utan kant kvar. Skuggan står kvar |
| Handen täcker hela kortet | 0 punkter och samma ruta |
| **S** Överexponerad hand, vit handske, vit manschett intill, filmens kort 12 punkter fel | Nej |
| **S** En bild på kortet under ett finger. Röda naglar | Nej |
| **S** Vita, bleka och blanka naglar, och en ring, på ett finger över kortet (tillagt efter granskningen) | Nej |
| **S** Det nya kortet saknas i sitt område och ett landat ligger rätt (tillagt efter granskningen) | 0 punkter för det nya |
| **S** En hand i tryckets färg: svart, mörkgrå eller röd handske, mycket mörk hud (ändrat i hopsättningen: med svart handske blev svart tryck kvar i 8 av 20 slumpade försök, utan nej) | Nej |
| **S** Allt utanför området, med brus överallt | Lika, punkt för punkt |
| Ett landat kort när spåret har bytt till nästa | Hål på båda ställena |
| `syns-inte`, fel storlek på rutan, fryst indata | Kastar, kastar, oförändrad |

`kortomraden` prövas mot `tillBild` i två bildstorlekar och ett utsnitt. `strecken`, `kortfoljd`, `kortspar-knutar`, `tagning` och `frilagg` körs oförändrade, och `ytor/studio/prov` eftersom studion läser `./strecken`.

## 5. Beroenden och `granser.json`

Inget nytt beroende, ingen ändring i låsfilen och ingen i `granser.json`: paketet läser redan `innehall/bord`.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `landningen` | `strecken.ts`, `prov/landning.test.ts` | Inget |
| `filmkortet` | `filmkort.ts`, `filmpunkt.ts`, `kortfoljd.ts`, `package.json`, `LAS-MIG.md`, `prov/filmkort.test.ts` | Inget. Skriver om landningen i `LAS-MIG.md` ur avsnitt 1 och 3, också om hålet faller på grinden |

## Till ledaren

- **6.5-3 (jobbet `kapa-tagning`):** tills 6.5-4 använder hålet ska en tagning med `kort: 'syns'` nekas med en mening, till exempel *Filmen visar egna kort. Den går inte att göra klipp av än.* Annars ser spelaren filmens kort, med filmens valör, ovanpå spelets.
- **6.5-4, jobbet:** ordningen är friläggning, hål, kodning. Ett `nej` i en ruta stoppar klippet. Är `punkter` 0 för kortet som ledet lägger i varje ruta från landningen till ledets slut följer filmen inte rörelsen, och klippet nekas. Titta aldrig på summan. Skicka landningen till `kortomraden`, räknad i klippet. Kort som landade i tidigare led av samma tagning ligger kvar i filmen: skicka med deras områden också, även för ett led utan kort.
- **6.5-4, `slappruta`:** räknas ur snittets knut, inte ur rörelsen. Annars följer den inte med när landningen flyttas.
- **6.5-4, rutten:** webbläsaren skickar ledets nummer och den nya rutan. Servern tar landningen ur listans `kort` (sista rutan i en följd med `lagger`) eller ur den bakade filens `landning`, räknar med `medLandningen` ur den sedda versionen och sparar med `sparaSnitt`.
- **Kända gränser för hålet:** måtten är satta mot ritade rutor, inte riktig film. Ett litet tryck i handens egen färg som rör fingret kan bli kvar. Något ljust på ett finger som når ut till kortets vita kan bli ett hål i fingret. En vit sko eller ett annat vitt kort intill ger nej om dess område inte skickas med. Klippet kommer alltid som ogranskat.
- **Krockar vid intaget:** 6.5-3-dorrar lägger också rader sist i `exports` och i tabellen i `LAS-MIG.md`. Båda sidor behålls.
