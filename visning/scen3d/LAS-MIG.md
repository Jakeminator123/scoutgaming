# Scenen i 3D

Kameran, ljuset, bordet, korten och bakgrunden, ritade med three.js. Spelaren och studion använder samma scen. Dealern och filmen kommer senare.

## Dörren

`skapaUppspelare` i `index.ts` tar en rityta (`canvas`), en `Bordsscen`, adressen till bordets 3D-fil, en nivå och en funktion som får veta om något går sönder. Typerna står i `typer.ts`.

- **Sidan äger ytan.** Den bestämmer storleken med sin stil. Scenen följer med när storleken ändras.
- **Bord och bakgrund byts var för sig** med `bytBord` och `bytBakgrund`. Scenen byggs aldrig om.
- **Det som inte går att visa** ger ett fel på en gång, med en mening som går att visa: fel form på bordet, andra mått än `MATT`, andra kortplatser än `PLATSVERSION`, en bakgrund som inte finns än eller en webbläsare utan 3D. Det förra är då kvar. En fil som inte går att läsa nekar `klar`.
- **`lagg`** tar alla kort som ska ligga på bordet och ersätter den förra bilden. Se Korten.
- **`vidPlatser`** ger de sju ringarna i CSS-punkter, så att sidan kan lägga knappar över dem.
- **`fel`** körs när grafiken tappas. Visa stillbilden, kör `stang()` och börja om.
- **`stang`** lämnar tillbaka allt, och `minne()` är sedan noll. Samma yta går att använda igen.

| Nivå | Skugga | Bildpunkter per CSS-punkt |
|---|---|---|
| `dator` | 2048 | högst 2 |
| `telefon` | 1024 | högst 2 |
| `enkel` | ingen | 1 |

## Korten

`lagg({ kort, losa })` tar hela bilden varje gång och lägger den direkt. Lagret vet inget om tid: den som spelar räknar ut var korten är. Den som ansluter sent får därför rätt bord med ett anrop.

- **`kort`** ligger på en plats ur `@scout/innehall-bord/platser`. Handen skrivs alltid ut, till exempel `P2H1C1`. Skicka dem i den ordning de gavs: ett kort läggs en korttjocklek över det högsta av de tidigare korten som det överlappar.
- **`losa`** är kort i rörelse eller i dockans hand, med fyra hörn i meter. De ligger precis där hörnen säger och flyttas aldrig upp av lagret.
- **Hörnens ordning** är `kortHorn`:s, sett på framsidan: nära vänster, nära höger, borta höger, borta vänster. Framsidan syns när hörnen går motsols uppifrån. En vändning är därför bara nya hörn. Hörnen är kortets undersida när det ligger, åt vilket håll det än är vänt.
- **`motiv: null`** är ett kort som ingen vet valören på. Det har baksida på båda sidor. Skicka aldrig med valören på ett dolt kort.
- **Valören** står stor mitt på kortet och liten i två hörn. Nästa kort lämnar bara en remsa på 12 till 14 mm, och den lilla måste rymmas där. `kortbild.test.ts` kräver att minst 70 procent av den syns på varje kort. På en telefon är den liten, så sidan ska också visa handens summa.
- **Fel** kastas för en okänd plats, samma plats två gånger och fler än 320 kort, som är det mesta som kan ligga ute. Den förra bilden är då kvar.
- **Före `klar`** sparas bilden och visas med bordet. Kortens bild och nät skapas vid det första kortet.
- **`vandning`** och **`insamling`** räknar ut korten för en andel från 0 till 1. De ritar inget: skicka svaret till `lagg`.

## Filerna

| Fil | Gör |
|---|---|
| `index.ts` | Sätter ihop delarna |
| `typer.ts` | Dörrens typer, delarnas signaturer och de få av webbläsarens typer som koden behöver |
| `scen.ts` | Ritaren, kameran, nivåerna, tappad grafik och städningen |
| `platser.ts` | Ren räkning: hur mycket av kamerans bild som ryms på ytan, och var en punkt på bordet syns |
| `bord.ts`, `tryck.ts` | Läser bordets 3D-fil, färgar den och lägger trycket på filten |
| `kortlager.ts` | Alla kort som ett nät: framsida, baksida och kant med rundade hörn |
| `kortbild.ts` | Ritar de 52 framsidorna, baksidan och papperskanten i en bild, och säger var varje motiv står |
| `kortbana.ts` | Ren räkning: kortets hörn under en vändning, och korten under insamlingen |
| `studio.ts` | Lamporna, omgivningsljuset, den mörka fonden och golvet |
| `bakgrund.ts` | Byter bakgrund |

## Regler

- **Rita bara när något har ändrats.** Delarna ritar aldrig själva. `index.ts` ritar efter varje byte och efter varje `lagg`.
- **Storlek och täthet sätts bara när de har ändrats.** Det tömmer ytan. Bara `scen.ts` gör det.
- **Skuggan räknas om bara efter `nySkugga()`.** Kör den när ett nät som ger skugga har kommit till eller flyttats.
- **Måtten kommer ur `MATT`.** Kameran är bordets, inte dockans. Upp till 600 punkters bredd fyller de sju platserna bredden, med korten i alla fyra händer, och bildens sidor beskärs. På en bredare yta syns mer av sidorna, och från omkring 840 punkter syns hela kamerabilden. En låg yta kan visa hela bilden tidigare. Ytans form får aldrig avgöra: då byter bordet storlek i ett steg när webbläsarens rader visas eller göms.
- **Varje del städar efter sig** med `slapp()`: geometri, material, bilder och skuggkartor. Annars är `minne()` inte noll.
- Mappen läser varken `spel` eller `visning/utseende`. Färger skickas in.

## Så kopplas resten in

| Del | Så här |
|---|---|
| Dockan | En egen fil och en `Scendel`, som bordet. `scen.dealer` säger vilken fil. Medan hon rör sig kör `index.ts` en slinga som ställer tiden, kör `nySkugga()` och ritar. I vila stannar slingan. |
| Korten | Finns. Dockspelaren skickar kortet i handen som `losa`, och reservtrappan skickar samma bild utan docka. Den som spelar håller tiden och kör `lagg` för varje ruta. |
| Filmen | En bild i samma rityta, lagd i kamerans siktlinjer. Den är inget eget element på sidan. |
| Rum och platt bild | Två nya fall i `bakgrund.ts` |

## Beroenden

- `three` och `@types/three` har alltid samma version. Höj dem tillsammans, i en egen PR.
- Versionen är 0.180.0, samma som dockan, riggen och den grå studion är byggda med. En nyare version kan ändra ljus, färg och skuggor, så jämför bilden före och efter.
- `meshoptimizer` packar upp det lätta bordet och den lätta dockan. Importera avkodaren ur `meshoptimizer/decoder`, så att packaren inte följer med till spelaren.
- `@gltf-transform/*` och `sharp` är till för verktygen som gör dockan lätt och är utvecklingsberoenden. Använd dem aldrig i scenens kod. De flyttar till `innehall/dockor` när `latt.ts` skrivs där. Ta då bort raderna här, om inget prov här använder dem.

## Prov

`node verktyg/prov.ts visning/scen3d` prövar räkningen och delarna utan webbläsare. Bilden, bytena och minnet prövas i Chrome av `prov/klick/startat`.
