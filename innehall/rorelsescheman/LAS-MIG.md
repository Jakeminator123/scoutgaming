# Rörelsescheman

Ett rörelseschema säger vilket klipp som fyller var och en av dealerns handlingar. `standard-1` är schemat för blackjack.

| Dörr | Ger |
|---|---|
| `./format` | `Ankarnamn`, `Klippmal` och `Moment` (en sak dealern ska göra, med mål, ankare och tider). `Schemarad`: ett klipp på en väg. `Kedjebit`, `Uppgift` och `Klipptider`. För klippvalen: `Klippkort`, `Klippref`, `Klippuppgift`, `Kortkrav`, `Besked`, `Valrad`, `Kortrad` och svaren. För det som låses: `Granskning`, `Kartklipp`, `Kortbrist` och `Schemasvar` |
| `./blackjack/standard-1` | `STANDARD_1`, `FORSTA_RADERNA`, `standardUr(lista)`, `listansRad(rorelse)`, `KRAVDA`, `HANDLINGARNAS_MAL`, `STAMNINGAR` och `BORDETS_TIDER`. Läser hela paketlistan, så webbläsaren ska inte hämta den |
| `./kontroll` | `provaSchema`, `uppgifter`, `saknas`, `ospelbara`, `forLanga`, `vagen`, `uppgiftnyckel` och `hogstMs`. För klippvalen: `passar`, `nyttVal` och `arUppgift`, samma regler på skärmen och servern. `arStamning`: är ordet en av spelets stämningar? |
| `./urval` | `urvalet`: dealerns val och direktiv lagda över en lista. `provaUrvalet`: bristerna som valen ger. Ren kod, också för webbläsaren |
| `./lasbar-rad` | `lasbarRad` och `tolkaRad` |
| `./lagring` | `lasKlippval`, `sparaKlippval`, `sparaDirektiv`, `frysSchema`, `frysDealernsSchema`, `lasDealernsRorelser` och `schematFinns`, som rollen `studio`, och läsningen `lasListansRorelser`, också som `dealerworker`. Når aldrig webbläsaren |

- Mappen läser aldrig `spel`. Speltypen fyller i sina handlingar: `Moment<Handling>`. Vilka mål en handling har står i speltypens `kontrakt/handlingar.ts`.
- Ett moment bär bara kortets dragnummer, aldrig valören.
- Ankaret `A3`, handen vid ett lagt kort, står kvar tills ägaren har svarat på fråga 7 i målbilden.

## standard-1

- **Räknas ur `lista.json`** i [innehall/rorelser](../rorelser/LAS-MIG.md) och skrivs aldrig för hand.
- **En väg** är handling, mål, från och till. Varje väg har högst ett förval, och varianter byts bara inom vägen. En variant ska ha samma version av båda ankarna som förvalet.
- **Först varje korts hela giv, från skon till skon:** draget, kortet och vägen hem. Går filmen förbi skon kapas den där. **Sedan en rad per tolkad film,** också delarna.
- **Nivån är filmens.** En parkerad film får nivå 4 och är bortvald. Den andra filmen på samma väg är också bortvald. En film utan handling får ingen rad.
- **`KRAVDA` ägs av kontraktet.** `spel/blackjack/prov/standard-1.test.ts` faller när den skiljer sig från `HANDLINGAR.kravs`. `provaSchema` nekar en rad vars `kravs` säger något annat, och `ospelbara` läser bara `KRAVDA`. Samma prov spelar hela rundor och skriver ut dem som läsbara rader.
- **`HANDLINGARNAS_MAL` ägs också av kontraktet:** varje handling, också dem utan klipp i listan, med målet den ska ha och får ha. Samma prov faller när de skiljer sig.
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

## Klippvalen och direktiven

Valet hör till klippet och direktivet till kortet, i var sin tabell. Kortet är handling, mål och de två ankarnas namn. Därför står direktivet kvar när klippens filer byts.

| Dörr | Gör |
|---|---|
| `lasKlippval(db, dealerId)` | Alla kort och val, också vilande, tillbakadragna och raderade. Avtrycket är minnet av ett klipp som är borta |
| `sparaKlippval(tx, ny, lasFilm)` | Ett val, en flytt (samma sak med ett annat `kort`) eller ett bortval. `lasFilm` skickas in, för `innehall/filmklipp` kommer efter den här mappen |
| `sparaDirektiv(tx, ny)` | Hela direktivet på ett kort: beskrivning, stämning och lugn |

- **Låsen:** personens delat, om dealern har en, och sedan dealerns ensamt. Allt annat läses efter dem. Fick dealern sin person under väntan blir svaret `inaktuell`. Raderas personen nekas allt: databasen släpper igenom en ändring ända tills raderingen är klar, så det prövas här.
- **Handling och ankare är aldrig fri text.** Raderingen av en person tömmer beskrivning, stämning och slutord, men inte dem. Ett kort i en begäran ska därför finnas i `STANDARD_1`, vara en av spelets uppgifter (`arUppgift`) mellan två av listans ankare, vara klippets eget eller redan ha en rad hos dealern. Annars `saknas`. Ett hål som listan saknar klipp för går alltså bra, till exempel hand 3.
- **En annan dealers rörelse ger `saknas`,** vid varje skrivning och också när raden redan finns. Databasen prövar det bara när dealern har en person, och aldrig i efterhand.
- **Ett förval per kort.** Ett nytt gör det gamla till variant, också ett som vilar eller är tillbakadraget. Ett sådant spelas inte och ställer inga krav på det nya.
- **Förval och variant kräver `passar`,** `bortvald` går alltid. Dockans ankarversioner kommer ur `STANDARD_1`. Finns kortet inte där, och för filmen, kommer de och kameran ur kortets förval.
- **Avtrycket** är filens. Paketets rörelser delar listans fil, så där är det filmens, eller SHA-256 av kedjans bitar. Finns rörelsen inte i dagens lista, eller har klippet ett annat avtryck än raden, blir svaret `inaktuell`.
- **Ett underkänt filmklipp** går bara att välja bort. Förval, variant och ändrade texter på ett val som spelas ger `inaktuell`. `lasFilm` svarar med `underkant`.
- **`val: null`** skriver listans val på listans kort, och `bortvald` för ett klipp som listan saknar. Listans förval blir variant när kortet har ett annat förval som gäller.
- **Samma begäran igen** ger `oforandrat` med raden som den är, också med en gammal revision. Annars ger en gammal revision `inaktuell`.
- **Ångra:** svaret bär varje ändrad rad före och efter, klippet först. Skicka tillbaka raderna i den ordningen, med valet, alla fält och, efter en flytt, kortet.
- En variant på ett kort utan förval sparas. `provaSchema` nekar den när schemat fryses.
- Ett fel ur databasen byts mot ett utan värden, för det kan bära texten ur raden.

## Dealerns val i en låst version

*Lägg ut* låser valen med `frysDealernsSchema(tx, { dealerId, lista })`, och kartan läser dem med `lasDealernsRorelser(db, { dealerId, lista })`. Båda räknar med `urvalet`, så `foljerMed` är just de rader som låses. En okänd lista ger `saknas`. Dockans dealer och lista ger `lasDockansLista` i `innehall/scener`. Filmdealern använder samma räkning i `innehall/filmklipp`.

- **Utan egna val och direktiv**, eller när de inte ändrar något, gäller listan och inget skrivs.
- **Annars har schemat dealerns id** och ett neutralt namn. Raderingen av en person tömmer texterna i det genom id:t. Samma rader som i någon tidigare version ger den versionen, annars skrivs nästa nummer. En låst version ändras aldrig.
- **Anroparen har låsen:** personens, om dealern har en, och sedan dealerns ensamt.
- **Aldrig med:** ett klipp som är bortvalt, underkänt, vilande, tillbakadraget eller raderat. I `Kartklipp` står det som `bortvald`, och `rad` säger vad som är sparat.
- **Listans förval** utan egen rad är variant så länge dealern har ett eget förval på kortet.
- **Ett annat avtryck** betyder att källan är utbytt. Raden räknas inte, men ett klipp som var borta kommer inte tillbaka.
- **Texterna** är klippets egna, annars kortets, annars listans. Lugn är kortets.
- **En flyttad rörelse** låses med kortets handling. I `frysSchema` ska handlingen vara rörelsens egen.
- **Granskningen av en dockas rörelse** står inte i databasen. En egen rörelse är `ny` utan rad, `underkand` när den är bortvald och annars `godkand`. Paketets är alltid `godkand`.

| Brist | När |
|---|---|
| `utan-klipp` | En uppgift som krävs har inget klipp kvar på någon väg, eller så är en väg tom som vägen hem behöver, till exempel `fran-skon` |
| `utan-forval` | Vägen har varianter men inget förval med samma ankare |
| `gar-inte-hem` | Det som `ospelbara` hittar när inget som krävs är tomt eller utan förval |
| `for-langt` | Klippet är längre än bordet väntar |

En uppgift är tom först när ingen av dess vägar har ett klipp, precis som hålen på kartan. Vilan har fyra vägar, och tre av dem går att välja bort utan en brist. Har uppgiften en annan väg kvar säger `vag` vilken bristen gäller. En tom uppgift som inte krävs, också för hand 2 till 4, står i `tomma` och stoppar inte.

## Schemat i databasen

`frysSchema` prövar allt före första skrivningen: schemats form, att varje krävd uppgift går att spela från vilan och tillbaka, att allt annat har en väg hem, att varje rad stämmer med sin rörelse i databasen (handling, mål, ankare med version, rutor och bordsform) och att den ryms i tiderna i rörelsens egen takt. Samma innehåll en gång till ger `fanns`, annat innehåll på samma version ger `inaktuell` och en brist `ogiltigt`. En ändring blir en ny version. En rad utan `lugn` är inte lugn, så standardlistans låsta scheman stämmer som förut.

`lasListansRorelser` ger rörelserna i den senaste låsta versionen, i listans ordning, var och en med sin rad i dagens paket. Raden är `null` när paketet inte har rörelsen: ankarna eller filmen har bytts, eller så är den en dealers egen. Bortvalda rader är med.

Proven av klippvalen ligger här. De flesta av `frysSchema` ligger i `tjanster/dealerworker/jobb`, hos den som anropar.
