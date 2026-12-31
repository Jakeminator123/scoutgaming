# 6.5-F5: kort ur film, räkningen

**Slutsats:** tre räkningar i `innehall/filmklipp`. Kortspåret följer nu alla knutar i ett led (`kortspar.ts`, en ny funktion). `./kortfoljd` räknar ut vad som ska flyttas när samma film ska ge ett annat kort. `./flytta-hand` flyttar handen i en frilagd ruta. Inget program, ingen databas, ingen rutt. Omkring 650 rader med prov (skattat; förplanens rad säger 520). Inget nytt beroende och ingen ändring i `granser.json`.

## 1. Innehåll

| Fil i `innehall/filmklipp/` | Gör | Rader | Del |
|---|---|---:|---|
| `kortspar.ts` | Ny `kortsparUrKnutar`. `kortsparUr` och `kortIRuta` svarar som förut. Räkningen de delar bryts ut i filen | +50 | 1 |
| `kortfoljd.ts` | Ett nytt mål ur samma film: kortspåret, handens flytt i varje ruta och den längsta flytten | 100 | 1 |
| `package.json`, `LAS-MIG.md` | Två dörrar sist i listan, och hur det räknas | 35 | 1 |
| `prov/kortspar-knutar.test.ts`, `prov/kortfoljd.test.ts` | Påhittade rörelser ur `@scout/innehall-rorelser/prov/provspar` | 250 | 1 |
| `maskkurva.ts` | Maskens kurva åt båda hållen, utflyttad ur `frilagg.ts`. Intern, ingen dörr | 30 | 2 |
| `frilagg.ts` | Läser kurvan ur `maskkurva.ts`. Svaret är oförändrat | −20 | 2 |
| `flytta-hand.ts` | Flyttar handen och böjer underarmen i en frilagd ruta | 85 | 2 |
| `prov/flytta-hand.test.ts` | Ritade rutor | 120 | 2 |

**Kortspåret ur knutarna**

- Tiden läses av `rorelserutaVid` i `tagning.ts`, så att den bara räknas på ett ställe. Knutarnas filmrutor räknas i tagningen, och kortspårets i klippet.
- Ett kort som rörelsen säger är dolt (`synligt`) finns inte i spåret.
- **Nej hellre än en gissning.** Funktionen kastar en mening när ledet har färre än två knutar, när de inte är hela tal som ökar i både film och rörelse, inte börjar och slutar i ledets ändar eller pekar utanför rörelsen, och när ett synligt kort har ett läge som inte går att räkna med. Ett led utan rörelse får alltså inget kortspår.
- Spåret säger aldrig valör eller plats. Vilka kort som ligger på bordet kommer ur spelet, med eller utan spår.

**Ett nytt kort ur samma film**

1. `flyttaKort` i `innehall/rorelser/harled` ger rörelsen till målet. Dess nej går vidare som de är: skon i vägen, en insats i vägen, för vridet, själv framräknad.
2. Ett led som visar landningen ska ha en knut i den rutan. Annars vet ingen vilken filmruta som visar släppet, och svaret är nej. Ett led före eller efter landningen behöver ingen, så en giv som är delad vid kortet går att räkna i sina delar.
3. Kortspåret räknas ur den nya rörelsen med samma knutar. I landningsrutan ligger kortet exakt på målet.
4. Handens flytt är skillnaden i bilden mellan den nya och den gamla rörelsens fingertopp, den som är närmast kortet i landningen. Finger och kort flyttas lika långt i meter, så fingret stannar på samma ställe på kortet fram till släppet.
5. Punkterna går genom `tillBild` och klippets utsnitt till filmens egna punkter, med samma halva punkt i kanten som `visning/scen3d/filmyta.ts`.
6. Nej också när flytten är längre än `langstaFlytt`, och när kortet eller den flyttade handen hamnar utanför filmens bild. `langstaFlytt` har inget förval: 6.5-5 sätter det mot riktig film. Kort 2 till 7 ligger högst 67 av kamerans punkter från kort 1 i samma hand (räknat ur alla kortplatser).

**Handen i bilden:** handen flyttas hel, och flytten avtar längs underarmen och ut från handen. Avtoningen är alltid så bred att bilden inte viks, alltså minst dubbla flytten. Måtten följer handens storlek i bilden. Bild och mask flyttas med samma karta, var för sig, så att halvorna aldrig blandas. Täckningen läses och skrivs genom maskens kurva. Punkter utanför området är orörda.

**Avvikelser från förlagorna**

| Förlagan | Här | Skäl |
|---|---|---|
| casino `kortfoljd.ts` läser fingret ur bilden | Fingret kommer ur rörelsen | Förplanen: ingen hudfärg och ingen fast bildstorlek |
| Den lägger högst sju mål i taget och har en egen retur i sekunder | Ett mål per anrop, och returen är `flyttaKort`:s | Ett mål som nekas fäller inte de andra. En retur räknad två gånger kan skilja sig |
| games `filmplan.ts` mäter flytten i handleden | I fingertoppen | Handleden ligger högre än kortet, så flytten blir en annan i bilden |
| games `flytta()` har fast avtoning, 100 punkter | Följer flytten | Över 66 punkters flytt viks bilden (räknat) |

**Lämnas till senare**

- Hålet i masken där filmens eget kort syns, och att peka ut landningsrutan: 6.5-4.
- Jobbet `rakna-kort`, gränsen för flytten, rutnätet och kodningen: 6.5-5.
- `dealerarm()` tas inte med, som förplanen säger. **Känd gräns:** kroppen tätt bakom handen böjs med vid en lång flytt.
- Korten i hand 3 och 4 är i full storlek i handen och byter storlek när de landar, som hos dockan.

## 2. Det ägaren ser

Inget i webben eller studion. På den egna datorn:

```
node verktyg/prov.ts innehall/filmklipp
```

## 3. Dörrar

Kortspår och kortföljd är beställda i `dorrar-6.md` (6.5-3 till 6.5-6). `./flytta-hand` är beställd i förplanens avsnitt 2 och läses av jobbet `rakna-kort` (6.5-5). Inget som studion läser ändras.

```ts
// @scout/innehall-filmklipp/kortspar (ny funktion)
/** Ledets rutor i tagningen, och knutarna. Ett `Snittled` duger som det är. */
export type Knutled = { readonly forsta: number; readonly sista: number; readonly knutar: readonly Stodpunkt[] };
/** Kortspåret för klippet som ledet blir. Knutarnas rörelserutor räknas i `spar`. Kastar en mening när något inte stämmer. */
export function kortsparUrKnutar(spar: Pick<Spar, 'frames' | 'synligt'>, led: Knutled, bilderPerSekund: number): Kortspar;

// @scout/innehall-filmklipp/kortfoljd
export type Bildpunkt = readonly [x: number, y: number];
/** Högra handen i en ruta av klippet, i filmens punkter: där den är i källan, och hur långt den ska flyttas. */
export type Handlage = { readonly hand: readonly Bildpunkt[]; readonly armbage: Bildpunkt; readonly flytt: Bildpunkt };
export type Kortfilm = {
  readonly rorelse: Rorelse;
  readonly spar: Kortspar;
  /** En per ruta i klippet. */
  readonly hand: readonly Handlage[];
  /** Den längsta flytten, i kamerans punkter. */
  readonly langst: number;
};
/** Kastar en mening när målet behöver egen film. Källan ändras aldrig. */
export function kortUrFilm(
  kalla: Rorelse,
  mal: Kortmal,
  led: Knutled,
  klipp: Pick<Filmklipp, 'bild' | 'utsnitt' | 'bilderPerSekund'>,
  krav: { readonly matt: Bordsmatt; readonly langstaFlytt: number },
): Kortfilm;

// @scout/innehall-filmklipp/flytta-hand
/** `ruta` kommer ur skapaFrilaggning: bilden på svart överst, masken under. Svarar med en ny ruta. */
export function flyttaHanden(ruta: Uint8Array, bild: Storlek, lage: Handlage): Uint8Array;
```

Flytten är 0 i källans ändar. Slutar ledet på platsen slutar det med flytten kvar, och det nya klippet hör till målets ankare.

## 4. Prov

| Ur förlagan | Fall där | Hit | Del |
|---|---:|---:|---|
| casino `kortfoljd.test.ts` | 4 | 2 skrivs om: fingret på kortet fram till släppet, och det som nekas. De andra två hör till en viss dealer | 1 |
| games `filmplan.test.ts` | 5 | 2 skrivs om ur tre: varje mål landar rätt, och inget av kortet blir kvar på källans plats. De andra två hör till games egen studio | 1 |

| Nya prov | Fall | Del |
|---|---:|---|
| Kortspåret genom kameran, med tre knutar, i 24 och 60 bilder i sekunden: varje hörn mot en egen uträkning ur rörelsen | 1 | 1 |
| Två knutar ger exakt samma spår som `kortsparUr`. Klippets ruta 0 är ledets första, också mitt i en tagning | 2 | 1 |
| Varje nej i `kortsparUrKnutar`, var för sig. Ett dolt kort finns inte i spåret | 2 | 1 |
| Samma svar i andelar av bilden för två bildstorlekar och ett utsnitt | 1 | 1 |
| `kortUrFilm`: ingen knut i landningen, för lång flytt och utanför bilden nekas. Indata är oförändrade | 2 | 1 |
| Källans eget läge som mål ger flytten 0 i varje ruta | 1 | 1 |
| `flyttaHanden`: en märkt punkt i handen hamnar rätt, också med decimaler. Punkter långt bort är exakt desamma. Flytten 0 ger samma ruta | 3 | 2 |
| Ingen vikning vid en flytt på 30, 70 och 140 punkter: en ritad skala längs armen behåller sin ordning | 1 | 2 |
| Halvorna blandas aldrig, färgen är aldrig ljusare än täckningen, och indata är oförändrad. Fel storlek nekas | 3 | 2 |

`kortspar.test.ts`, `tagning.test.ts` och `frilagg.test.ts` körs oförändrade. Läsaren `ytor/studio` körs också: `node verktyg/prov.ts ytor/studio`. `visning/scen3d` läser inte paketet (sökt).

## 5. Beroenden och gränser

Inget nytt beroende och ingen ändring i `granser.json` eller låsfilen: `filmklipp` läser redan `innehall/bord` och `innehall/rorelser`. Ingen delad fil utanför paketet ändras.

## 6. Delar

1. **Spåret och målen:** `kortspar.ts`, `kortfoljd.ts`, `package.json`, `LAS-MIG.md`, `prov/kortspar-knutar.test.ts` och `prov/kortfoljd.test.ts`. Skriver först av allt typerna i avsnitt 3 och de två raderna i `exports`.
2. **Handen i bilden:** `maskkurva.ts`, `frilagg.ts`, `flytta-hand.ts` och `prov/flytta-hand.test.ts`. Läser typen `Handlage` som del 1 skriver först.

## Till ledaren

- **6.5-F4 rörs:** maskens kurva flyttas från `frilagg.ts` till `maskkurva.ts`, utan ändrat svar. Rättas 6.5-F4 i sin PR i just de raderna får den här grenen en krock.
- **Till 6.5-5:** är källan en hel giv av flera klipp ska knutarnas rörelserutor räknas i given, inte i klippets egen film.
- **Till 6.5-5:** rörelsens hand är inte exakt den filmade personens. Hur väl flytten håller på en riktig kropp är inte prövat.
