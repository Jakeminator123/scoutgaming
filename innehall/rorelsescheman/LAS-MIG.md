# Rörelsescheman

Ett rörelseschema säger vilket klipp som fyller var och en av dealerns handlingar. `standard-1` är schemat för blackjack.

| Dörr | Ger |
|---|---|
| `./format` | `Ankarnamn`, `Klippmal` och `Moment` (en sak dealern ska göra, med mål, ankare och tider). `Schemarad`: ett klipp på en väg. `Kedjebit`, `Uppgift` och `Klipptider` |
| `./blackjack/standard-1` | `STANDARD_1`, `FORSTA_RADERNA`, `standardUr(lista)`, `KRAVDA` och `BORDETS_TIDER`. Läser hela paketlistan, så webbläsaren ska inte hämta den |
| `./kontroll` | `provaSchema`, `uppgifter`, `saknas`, `ospelbara`, `forLanga` och `vagen` |
| `./lasbar-rad` | `lasbarRad` och `tolkaRad` |
| `./lagring` | `frysSchema` och `schematFinns`, som rollen `studio`. Når aldrig webbläsaren |

- Mappen läser aldrig `spel`. Speltypen fyller i sina handlingar: `Moment<Handling>`. Vilka mål en handling har står i speltypens `kontrakt/handlingar.ts`.
- Ett moment bär bara kortets dragnummer, aldrig valören.
- Ankaret `A3`, handen vid ett lagt kort, står kvar tills ägaren har svarat på fråga 7 i målbilden.

## standard-1

- **Räknas ur `lista.json`** i [innehall/rorelser](../rorelser/LAS-MIG.md) och skrivs aldrig för hand.
- **En väg** är handling, mål, från och till. Varje väg har högst ett förval, och varianter byts bara inom vägen. En variant ska ha samma version av båda ankarna som förvalet.
- **Först varje korts hela giv, från skon till skon:** draget, kortet och vägen hem. Går filmen förbi skon kapas den där. **Sedan en rad per tolkad film,** också delarna.
- **Nivån är filmens.** En parkerad film får nivå 4 och är bortvald. Den andra filmen på samma väg är också bortvald. En film utan handling får ingen rad.
- **`KRAVDA` ägs av kontraktet.** `spel/blackjack/prov/standard-1.test.ts` faller när den skiljer sig från `HANDLINGAR.kravs`. `provaSchema` nekar en rad vars `kravs` säger något annat, och `ospelbara` läser bara `KRAVDA`. Samma prov spelar hela rundor och skriver ut dem som läsbara rader.
- **`BORDETS_TIDER` ägs också av kontraktet**, i `RORELSETIDER`. Samma prov faller när de skiljer sig. Den som låser ett schema utanför `spel` läser dem här.
- **`FORSTA_RADERNA`** är det som en docka får först: varje korts hela giv från skon till skon för hand 1 och dealern, allt annat som krävs, och `fran-skon`. Delning, försäkring, svep och pek är inte med.

## Täckning och tider

- `uppgifter` är förvalens mål för hand 1 och för det som inte har någon hand. Hand 2 till 4 finns bara efter en delning och krävs inte.
- En lucka nekar bara att scenen läggs ut. Den ändrar aldrig vilka kort som delas.
- `ospelbara`: krävda uppgifter som inte går att spela från vilan och tillbaka dit med schemats egna förval, och varje annat förval som inte har någon väg hem till vilan, för alla händer. Att det som inte krävs inte går att nå är ingen brist, för då spelas det aldrig. `fran-skon` krävs inte i kontraktet, men utan den blir handen stående vid skon, så ett schema med kort behöver den. Bara `frysSchema` prövar det, för rollen `webb` får inte läsa ankarna. Tillsammans med `saknas` i `provaScen` stoppar det en scen där en grundrunda stannar.
- `forLanga`: en giv som slutar vid skon eller i handbytet ryms i `kortMs`. Vägen till skon, vändningen och delningen ryms var för sig i `ledMs`. En bortvald rad räknas inte.

## Den läsbara raden

`<STADIUM> <från>-<placering>-<till>[-<ord>]`, till exempel `GIV A2.3-P2H1C1-A2.3-tappa-kort`. Den är ett namn för människor, aldrig en nyckel.

- Stadiet är ett argument, för speltypens kontrakt äger det. Raden skriver det med stora bokstäver, så den som visar raden skickar ordet med å, ä och ö.
- Riktningen skrivs inte och kommer inte tillbaka.
- Ett ankare med bindestreck, eller ett som ser ut som en placering, nekas.

## Lagringen

`frysSchema` prövar allt före första skrivningen: schemats form, att varje krävd uppgift går att spela från vilan och tillbaka, att allt annat har en väg hem, att varje rad stämmer med sin rörelse i databasen (handling, mål, ankare med version, rutor och bordsform) och att den ryms i tiderna i rörelsens egen takt. Samma innehåll en gång till ger `fanns`, annat innehåll på samma version ger `inaktuell` och en brist `ogiltigt`. En ändring blir en ny version.

Provet mot databasen ligger i `tjanster/dealerworker/jobb`, hos den som anropar.
