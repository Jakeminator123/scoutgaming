# Scenen i 3D

Kameran, ljuset, bordet, korten, bakgrunden, filmen och dealern i 3D, ritade med three.js. Spelaren och studion använder samma scen.

## Dörren

`skapaUppspelare` i `index.ts` tar en rityta (`canvas`), en `Bordsscen`, adressen till bordets 3D-fil, en nivå och en funktion som får veta om något går sönder. Typerna står i `typer.ts`.

- **Sidan äger ytan.** Den bestämmer storleken med sin stil. Scenen följer med när storleken ändras.
- **Bord och bakgrund byts var för sig** med `bytBord` och `bytBakgrund`. Scenen byggs aldrig om.
- **Det som inte går att visa** ger ett fel på en gång, med en mening som går att visa: fel form på bordet, andra mått än `MATT`, andra kortplatser än `PLATSVERSION`, en platt bild som bakgrund eller en webbläsare utan 3D. Det förra är då kvar. En fil som inte går att läsa, eller inte har kommit på 30 s, nekar `klar`.
- **Bordets tryck** skrivs med Big Shoulders, som sidan får av `@scout/visning-utseende/stil.css`. Bordet väntar på typsnittet medan filen läses, högst 3 s, så trycket byter aldrig typsnitt i bilden. Har sidan inte stilfilen, går typsnittet inte att läsa eller dröjer det, skrivs trycket med datorns smala typsnitt, och `klar` nekas aldrig för det. Stängs scenen under väntan nekas `klar` genast, som när filen hämtas, och filen lämnas tillbaka. Namnet står i `tryck.ts` och i stilfilen: ändra båda.
- **`bytBakgrund`** med ett rum tar också adressen till bilden. Se Rummen.
- **`bytTillbehor`** visar skon och slasken, och `null` tar bort dem. Utan anrop ritas de inte. Listan att välja ur är `@scout/visning-scen3d/tillbehorslista`, som är ren kod utan 3D.
- **`lagg`** tar alla kort som ska ligga på bordet och ersätter den förra bilden. Se Korten.
- **`film`** spelar filmer över bordet. Se Filmen.
- **`docka`** ställer dealern vid bordet. Se Dockan.
- **`modell`** ställer en okänd 3D-fil bakom bordet. Se Den egna modellen.
- **`egetBord`** byter bordet mot en okänd 3D-fil. Se Det egna bordet.
- **`skapaFilmdealer`** spelar en hand med film i stället för dockan. Se Filmdealern.
- **`visaPose`** och **`punkt`** visar en färdig pose på dealern och säger var handen syns på ytan. Se Posen.
- **`stillbild`** ger scenen som JPEG i ett eget mått, eller null. Se Stillbilden.
- **`narbilder`** ritar scenen i flera rutor med egna kameror. Se Närbilderna.
- **`ritning`** ger trianglar och ritanrop i en bild, med skuggan.
- **`vidPlatser`** ger de sju ringarna i CSS-punkter, så att sidan kan lägga knappar över dem.
- **`fel`** körs när grafiken tappas. Visa stillbilden, kör `stang()` och börja om.
- **Klippen och korten som typer** (`Bordskort`, `Bordsbild`, `Lostkort`, `Kortmotiv`) bor i [klippväljaren](../klippvaljare/LAS-MIG.md), utan 3D. Typerna går också att läsa här.
- **`stang`** lämnar tillbaka allt, och `minne()` är sedan noll. Samma yta går att använda igen. Hämtas bordet eller dockan nekas löftet genast. Hämtas ett rum blir dess löfte klart genast, utan att rummet visas.

| Nivå | Skugga | Bildpunkter per CSS-punkt | Dockan i rörelse |
|---|---|---|---|
| `dator` | 2048 | högst 2 | Varje bild på skärmen |
| `telefon` | 1024 | högst 2 | Varje bild på skärmen |
| `enkel` | ingen | 1 | Högst 30 bilder i sekunden |

Dockan är densamma på alla tre nivåerna.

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

## Rummen

Ett rum är en bild som är dubbelt så bred som hög, på ett klot runt kameran. Orden förklaras i `innehall/bakgrunder/format.ts`.

- **Den förra bakgrunden ligger kvar** tills bilden finns. Löftet är då klart, och nekas med en mening som går att visa om bilden inte går att hämta eller läsa, eller inte har kommit på 30 s.
- **Det sista valet vinner.** Ett nytt val avbryter hämtningen. Löftet för rummet som valdes bort blir klart utan fel, så visa inte "klart" utan att jämföra med det senaste valet.
- **En scen som börjar med ett rum** visar studion tills bilden finns. `klar` väntar inte på bilden, och ett fel i den syns inte. Behöver sidan veta om den gick att visa: börja med studion och kör `bytBakgrund`.
- **Oskärpan** är en mindre bild som grafikkortet jämnar ut. Bilden görs mindre när den hämtas, så ett suddigt rum tar också mindre minne.
- **Tonkurvan ändrar inte bilden.** Rummets ljus på bordet används inte än: studions lampor lyser alltid.

## Skon och slasken

- **Måtten** kommer ur `MATT`. Utseendet väljs på id i `tillbehor.ts`, och varje id i listan ska ha ett där. Ett okänt id ritas som det första i listan.
- **Kort täcks aldrig fel.** Plasten skriver inget djup, glidplattan är lägre än ett kort, och korten i skon börjar 1 mm bakom kortet som dras.

## Filmen

`film({ led, huvud, kort, klar })` körs efter `klar`. Vänta på `redo` och kör sedan `spela()`. En ny film stänger den förra, men den förras bild ligger kvar tills den nya har visat sin första, så att dealern inte blinkar mellan två.

- **Ett led** är en bit av en film, med första och sista rutan. Leden möts i samma bild. Den visas en gång: varje led utom det första börjar i sin andra ruta. Bitar som följer på varandra i samma film skickas som ett led.
- **`huvud`** skapar det som visar filmen, och körs två gånger. `videohuvud()` är det vanliga. Ett huvud laddar i förväg medan det andra visar. Båda delar det som hämtas. Har en hämtning inte svarat på 10 s börjar en till när filmen behövs igen, och den som svarar först gäller. När det sista huvudet släpps bryts det som ännu hämtas.
- **`kort(led, ruta)`** svarar med korten för rutan, och de ritas i samma bild som filmen. Den tredje, `syns`, är falsk när filmen inte kan visa rutan och den förra bilden står kvar. Skicka samma objekt när inget har ändrats, annars räknas skuggan om för varje ruta. Kortet i handen är filmens, så utelämna det medan hon håller i det.
- **Filmen ligger över korten**, så att handen täcker dem.
- **Bytet** går efter filmens egen ruta, aldrig efter klockan. Nästa film ställs fram 0,75 s före skarven, och senast vid ledets sista ruta. Tidigare gav hack i mätningen, så ändra inte det utan att mäta igen.
- **`tidigast`** i ett led är när dess första ruta ska synas, i ms från `spela()` på skärmens klocka, också när fliken har varit dold. Till dess står det förra ledets sista bild kvar, och vakten räknar inte den väntan. Är tiden inne tar ledet över högst 100 ms senare, fast det förra inte är klart. Ett led som är helt förbi hoppas över. Utan `tidigast` går leden i ett svep.
- **En film som faller bort stoppar aldrig rundan.** Går den inte att läsa, saknar en grön film sitt gröna eller kommer ingen ny ruta på 3 s, står den senaste bilden kvar. Har ingen bild visats än syns ingen film förrän nästa led börjar. Klockan räknar ledets rutor och korten läggs ändå. Inget fel kastas.
- **Det gröna** mäts en gång per film med `matGront`, i rutan där den ställs fram. Ingen färg står i koden.
- **Masken** är det andra sättet, `genomskinlighet: 'mask'`. Filmen är dubbelt så hög, med bilden överst, ritad på svart, och masken under. Vitt syns, svart är genomskinligt. `bild` är storleken utan masken. Inget grönt mäts, och filmer av båda slagen får blandas i samma runda.
- **Vilket sätt en okänd film har** svarar `matGront(lasPunkter(bild))` och `matMask(lasPunkter(bild), 160)` på. Scenen prövar det inte själv: en film som sägs ha mask men saknar den visas fel. Korten påverkas aldrig.
- **`stall`** stannar på en ruta. **`stang`** släpper filmerna, men korten ligger kvar.

## Dockan

`docka({ fil, vila })` körs efter `klar` och ger en `Docka` som står i vila. `fil` är adressen till hennes 3D-fil, och `vila` en bakad rörelse som slutar i vilan. En ny docka stänger den förra, och den förra står kvar om den nya inte går att läsa.

- **`spela(led, { bord, klar })`** spelar bakade rörelser efter varandra och går sedan till vilan. `lagger` är kortet som ledet lägger. `bord` är korten som ligger från början. Utelämnas den ligger de som redan är lagda.
- **`tar`** är korten som lämnar bordet: i ledets första ruta när det också lägger ett kort, annars i den sista. Så byter ett kort plats eller vänds. Saknar filen en landning ligger kortet i den sista rutan.
- **`tidigast`** är ms från planens början. Hon går till ledets början och står still där till dess, med kortet hon har i handen. En övergång eller ett bortfall skjuter därför bara upp det som inte ryms, aldrig resten av planen.
- **`fart`** kortar ledet: 1,5 är en och en halv gång så fort.
- **`kast`** gäller bara utan bakning: kortet glider själv från skon på 0,6 s medan hon står still, och ligger sedan. Utan `kast` läggs det direkt.
- **Läs filerna** med `lasBakning` ur `@scout/innehall-rigg/bakfil`. Gick det inte: skicka ledet med `bakning: null`.
- **Rutorna** räknas från 0 till `rutor() - 1`, 30 per sekund, med övergångarna medräknade. `stall` stannar på en ruta, också mellan två hela, och `fortsatt` går vidare därifrån. `klar` körs när hon själv har gått till slutet, aldrig av `stall`. En paus skjuter bara upp det, också före den första bilden.
- **Ställningen kommer alltid ur `stallningVid`.** Räkna aldrig själv mellan två rutor: bakningen har prövat handen mot filten med just den.
- **Två led i följd måste mötas**, med samma ankarnamn och samma version. Annars kastar `spela` en mening som går att visa. Det gör den också för ett kort som inte går att lägga och en rörelse för en annan docka. Inget har då ändrats, och hon fortsätter med det hon gjorde.
- **Övergången** tar 0,6 s och går bara mellan ankare som inte möts: från och till vilan, efter ett avbrott och efter ett led utan bakning. Den räknas en gång, när `spela` körs, och sidan står still så länge. Inget kort syns i handen då.
- **`forbered(led)`** räknar samma övergångar i förväg, från och till vilan. Kör den medan något ändå laddar eller står stilla. Ett avbrott mitt i en rörelse går inte att förbereda: det tar 10 till 30 ms på en dator, och flera gånger så länge på en långsam telefon.
- **Kortet i handen** följer bakningens kortspår som `losa` fram till landningens ruta. Från den ligger det i kortlagret. Ett draget kort har redan i skon framsidan från det led som lägger det. Vet ingen valören är `motiv` null.
- **Kortens hörn:** spårets långsida pekar oftast mot spelaren och inte mot kortets överkant. `dockspelare.ts` vänder dem efter platsen, annars står valören upp och ner tills kortet landar. Kortet lyfts över filten och över kort som ligger.
- **Ett bortfall stoppar aldrig bordet.** Ett led utan bakning tar ingen tid: kortet läggs direkt och hon står kvar. Avbryts en rörelse av `spela` eller `stang` läggs alla dess kort direkt, och de som skulle tas är borta. Går hennes 3D-fil inte att läsa, eller har den inte kommit på 30 s, nekas `docka`, och sidan lägger korten med `lagg`.
- **Medan hon spelar äger hon korten.** Kör inte `lagg` eller `film` då. Hennes nästa bild ersätter din.
- **Utan `vila`** är vilan den första rörelsens början. Fram till dess syns hon inte: i sin 3D-fil står hon mellan kameran och bordet. Skicka den alltid när den finns, och säg till när den saknas.
- **`avbryt`** i valet är en signal. Avbryts den innan hon står framme nekas löftet, och den förra dealern står kvar.

## Den egna modellen

`modell({ fil, spela, avbryt })` visar en 3D-fil som någon provar i studion. Den kräver inget skelett och delar inga kort. Ska filen dela kort används `docka`.

- **`fil` är en blob-adress.** Allt annat nekas, och filens egna adresser ut hämtas aldrig. Pröva filen med `provaEgenDocka` i `@scout/innehall-dockor/kontroll` först: scenen prövar inte om den är för tung.
- **Den förra dealern står kvar** tills modellen är ritad en gång. Vid ett fel, ett avbrott eller ett nyare val är scenen orörd. En senare `docka` stänger modellen, och tvärtom.
- **Platsen** är bakom bordet, med fötterna på golvet och vänd mot spelarna. Lägre än 1,0 m eller högre än 2,3 m visas som 1,73 m. `hojd` säger alltid måttet i filen.
- **Egna rörelser** spelas bara med `spela: true`, efter varandra, om och om igen. Annars står modellen stilla i filens grundläge, och inga nya bilder ritas.
- **Filens lampor tas bort,** och genomsläppligt glas ritas som vanlig yta.
- **Koden hämtas först när `modell` körs,** så att spelaren aldrig laddar den. Läs `egen-modell.ts` bara med `import()`.

## Det egna bordet

`egetBord({ fil, plats, avbryt })` byter bordet mot en 3D-fil som någon provar i studion. `fil`, lamporna, glaset och hämtningen av koden följer samma regler som den egna modellen.

- **Mät filen först** med `matBord(fil)` ur `@scout/visning-scen3d/bordsmatning`, i en webbarbetare: en tung fil tar flera sekunder. Den läser bara formen, aldrig bilderna, och når inte resten av scenen. Filen ska vara prövad innan, som med `provaEgenDocka` i [dockor](../../innehall/dockor/LAS-MIG.md#prova-egen-docka).
- **`prov`** säger om korten hamnar rätt med filen som den är gjord, se [Ett eget bord](../../innehall/bord/LAS-MIG.md#ett-eget-bord). **`plats`** är var scenen ska ställa bordet. Passar det ligger det som i filen. Annars är det flyttat (`flyttat`), så att det syns: kanten mot spelarna dit sargen ska vara, ytan på höjden 0, och i fel enhet i bordets vanliga bredd. Ligger något löst bredvid bordet i filen mäts den bredaste ytan i stället för allt.
- **Korten, skon, slasken och dealern rörs aldrig.** De ligger där `MATT` och kortplatserna säger, vilket bord som än syns.
- **Det förra bordet står kvar** tills det nya är ritat en gång, och vid ett fel, ett avbrott eller ett nyare val. `stang` ger tillbaka det vanliga, som hela tiden ligger dolt i scenen.
- **Färgerna** följer `bytBord` när filen har materialet `filt`, och då ritas trycket. Utan `filt` (`fargas` är falskt) behåller filen sina färger och får inget tryck.

## Filmdealern

`skapaFilmdealer({ scen, huvud, efter, nu })` tar den öppna scenen och ger en dealer som spelas som dockan: `spela`, `stall`, `ruta`, `rutor` och `stang`. `nu` är klockan som `efter` går på, och utan den webbläsarens. Den som spelar handen behöver därför bara en väg. Den gröna bakgrunden eller masken, skarvarna och hämtningen sköter Filmen.

- **Ett led** är dockans, med `film` i stället för `bakning`: klippet, antalet rutor, kortets spår och släpprutan. Med `film: null` läggs kortet direkt på sin tid.
- **Korten räknas ur leden innan filmen startar.** Filmen avgör bara när de syns. Saknas den, är den trasig eller hänger den ligger samma kort på samma plats.
- **Ett steg är en enda film.** Alla led med film går i ett svep, i planens ordning. Ett led utan film mitt i svepet lägger sitt kort när det är dess tur. Före och efter svepet går klockan.
- **Kortet i handen** är sidans, ur spåret, fram till släpprutan. Från den ligger det i kortlagret. Kommer inget kort efter det i samma svep visas nästa kort ur skon med baksidan.
- **Farten går inte att ändra.** Filmen går i sin egen, 24 eller 30 rutor i sekunden, och förloppet räknas i 30 som dockans.
- **Den sista bilden står kvar** när leden är slut, också under ett steg utan film.
- **Vakten** är 7 s. Har filmen inte kommit vidare då läggs resten av korten på sin tid. Den är längre än filmens egen väntan, så att den bara gäller när filmen verkligen hänger.
- **På tid**, `spela(led, { bord, paTid: true })`, är för bordet med riktiga pengar. Då lägger klockan varje kort på ledets `tidigast` och vägen till släpprutan, och filmen visar bara handen. Inget som filmen gör ändrar när ett kort ligger, så vakten behövs inte. Ett kort som ligger syns aldrig också i handen. Är filmen före klockan syns kortet där handen släppte det tills klockan lägger det. `spela([], { bord, paTid: true })` lägger korten direkt, och klippet som gick ställs på sin sista bild. `stang` lägger då bara korten vars tid har gått.
- **`visa(film)`** ställer fram filmens första bild, stilla, och rör inga kort. Löftet nekas när bilden inte går att visa.
- **`stall`** stannar på en ruta och visar korten för den. `klar` körs bara när handen själv har gått till slutet.
- **`stang`** tar bort filmen och lägger det som var på väg. Stod hon still rörs inga kort.
- **`filmlandningar(led)`** säger när varje kort ligger, till ljudet.

## Inspelningen

`skapaInspelning({ docka, bord, bild, tillbehor })` i `@scout/visning-scen3d/inspelning` ritar dockan för en film med mask. Den körs bara i en webbläsare, av det som filmar, och aldrig av spelarens sidor.

- **`ruta(stallning, kort)`** ger bilden som RGBA med översta raden först. Färgen är redan gånger täckningen, alltså ritad på svart.
- **Bakgrunden finns inte med.** Dockans skugga på bordet är svart som täcker till en del.
- **Hål** blir det där bordet, skon, slasken eller kortet i handen är framför henne. Kortet ritas av scenen när filmen spelas.
- **Ljuset är scenens.** `EXPONERING` ska vara samma tal som i `skapaGrund` i `scen.ts`. Ändras det ena utan det andra får filmen en annan ton än dockan.
- **`stang`** lämnar tillbaka allt.

## Posen

För studions finlir. Spelarens sidor behöver den inte.

- **`visaPose({ stallning, blick })`** tar en färdig pose i samma form som en ruta i en bakad fil. Den som visar den räknar den: `poseOfFrame` och `avlasare` ur `@scout/innehall-rigg/figur`. Scenens kod når aldrig den dörren, `./baka` eller `./handprov`, eftersom bordets klient läser scenen. Bara prov får det.
- **Posen gäller tills** `spela`, `stall` eller `fortsatt` körs. `stall` och `fortsatt` går tillbaka till rörelsen, och `spela` börjar från posen som syns.
- **Korten på bordet ligger kvar**, också de som är lagda med `lagg` medan hon är i vila. Posens kort syns i handen med baksidan. `lagg` tar bort kortet ur handen, så kör `lagg` först och sedan `visaPose`.
- **Fel** kastas när ingen dealer står framme och för en pose till en annan docka. Inget har då ändrats.
- **`punkt(del, sida)`** ger handleden, armbågen eller blickpunkten i CSS-punkter. `sida` är hennes egen. Den gäller också utan pose, utom för blicken, som bara finns i en pose. Fråga igen när ytan ändrar storlek.
- **`meter`** räknar om ett drag: så många punkter gånger `meter` är flytten längs bilden, på det avståndet från kameran.

## Stillbilden

`stillbild({ bredd, hojd })` ger en JPEG av scenen som den är nu, i just de bildpunkterna och med bordets kamera, hur liten ytan på sidan än är.

- **Ytan lånas** för en ritning, och har sedan sin storlek och sin bild igen, också när något går fel. Allt sker i samma anrop, för webbläsaren sparar inte bilden på ytan.
- **Null** är svaret före `klar`, efter `stang()`, när bilden inte gick att ta och när `arTom` säger att den är helt svart eller helt genomskinlig. Löftet nekas aldrig.
- **Den vet inte om allt är framme.** Vänta själv på `bytBakgrund` och `docka` först.
## Närbilderna

För studions rörelseprov. Utan anropet ritas allt som vanligt.

- **`narbilder(las)`** ritar samma scen en gång per ruta på samma yta, var och en med sin kamera. En docka i minnet räcker till alla.
- **`las`** körs före varje bild, så rutorna får flytta sig med sidan och kamerorna följa dockan. Den ska vara snabb. En ruta utan storlek hoppas över, och en tom lista ger en tom yta.
- **Ytan mellan rutorna är genomskinlig.** Lägg ytan bakom sidans egna rubriker och knappar.
- **Kameran står alltid upprätt.** Ingenting närmare den än 0,1 m syns.
- **`null`** ger bordets kamera och hela ytan tillbaka. Flyttas en ruta utan att ytan ändrar storlek: kör `rita()`.
- **`vidPlatser` och `punkt`** räknar alltid med bordets kamera, aldrig med närbildernas.

## Filerna

| Fil | Gör |
|---|---|
| `index.ts` | Sätter ihop delarna |
| `typer.ts` | Dörrens typer, delarnas signaturer och de få av webbläsarens typer som koden behöver |
| `scen.ts` | Ritaren, kameran, närbildernas rutor, nivåerna, tappad grafik och städningen |
| `platser.ts` | Ren räkning: hur mycket av kamerans bild som ryms på ytan, var en punkt på bordet syns, och hur lång en CSS-punkt är där |
| `modell.ts` | Hämtar en fil med en tidsgräns, och läser en 3D-fil, bordets eller dockans |
| `bord.ts`, `tryck.ts` | Färgar bordets 3D-fil och lägger trycket på filten |
| `kortlager.ts` | Alla kort som ett nät: framsida, baksida och kant med rundade hörn |
| `kortbild.ts` | Ritar de 52 framsidorna, baksidan och papperskanten i en bild, och säger var varje motiv står |
| `kortbana.ts` | Ren räkning: kortets hörn under en vändning, och korten under insamlingen |
| `filmspelare.ts` | Filmens kö: två huvuden, bytet i skarven och vakten. Varken three eller webbläsare, och tiden skickas in |
| `filmkalla.ts` | Huvudet med ett videoelement. Filmen hämtas hel och spelas ur minnet |
| `filmdealer.ts` | Ren räkning: en hand med film, med dockans yta. Korten, släpprutan, vakten och leden utan film. Tiden skickas in |
| `filmyta.ts` | Filmens yta i kamerans siktlinjer. Tar bort det gröna, eller läser masken, i grafikkortet |
| `dockspelare.ts` | Ren räkning: förloppet av leden, ankarregeln, kortet i handen, paus, steg och en pose mitt i. Tiden skickas in |
| `docka.ts` | Tar dockans 3D-fil, ställer leder och ansikte och mäter händernas höjd |
| `egen-modell.ts` | Ställer en okänd 3D-fil bakom bordet och kan spela dess rörelser. Hämtas när den behövs |
| `bordsmatning.ts` | Mäter en okänd 3D-fil som ett bord. Egen dörr, utan resten av scenen |
| `eget-bord.ts` | Ställer en okänd 3D-fil som bordet. Hämtas när den behövs |
| `inspelning.ts` | Ritar dockan med mask, för den som filmar henne. Egen dörr |
| `overgang.ts` | Övergången mellan två ställningar, med armen lyft så att handen går över filten |
| `stillbild.ts` | Scenen som JPEG, och `arTom`: om bilden är tom |
| `nyckel.ts` | Ren räkning: hur grön bakgrunden är i en bild, och om bilden har en mask under sig |
| `studio.ts` | Lamporna, omgivningsljuset, den mörka fonden och golvet |
| `bakgrund.ts` | Byter bakgrund, och ser till att det sista valet vinner |
| `rum.ts` | Hämtar rummets bild genom `modell.ts` och lägger den runt kameran |
| `tillbehor.ts` | Skon, glidplattan och slasken, med korten i dem |
| `tillbehorslista.ts` | Skorna och slaskarna som går att välja. Ren kod |

## Regler

- **Rita bara när något har ändrats.** Delarna ritar aldrig själva. `index.ts` ritar efter varje byte, efter varje `lagg` och för varje ny ruta medan en film går eller dockan rör sig. I vila går ingen slinga.
- **Storlek och täthet sätts bara när de har ändrats.** Det tömmer ytan. Bara `scen.ts` gör det.
- **Skuggan räknas om bara efter `nySkugga()`.** Kör den när ett nät som ger skugga har kommit till eller flyttats.
- **Måtten kommer ur `MATT`.** Kameran är bordets, inte dockans. Upp till 600 punkters bredd fyller de sju platserna bredden, med korten i alla fyra händer, och bildens sidor beskärs. På en bredare yta syns mer av sidorna, och från omkring 840 punkter syns hela kamerabilden. En låg yta kan visa hela bilden tidigare. Ytans form får aldrig avgöra: då byter bordet storlek i ett steg när webbläsarens rader visas eller göms.
- **Varje del städar efter sig** med `slapp()`: geometri, material, bilder och skuggkartor. Annars är `minne()` inte noll.
- Mappen läser varken `spel` eller `visning/utseende`. Färger skickas in.

## Så kopplas resten in

| Del | Så här |
|---|---|
| Dockan | Finns. Kvar är att `scen.dealer` ska säga vilken fil, en rörlig vila, och en stillbild när `enkel` inte räcker. Korten i hand 3 och 4 är mindre på bordet än i handen, och byter storlek när de landar. |
| Korten | Finns. Dockan lägger dem själv. Filmdealern gör det också. Reservtrappan skickar samma bild med `lagg`, utan docka. |
| Filmen | Finns, för filmer med grön bakgrund och med mask. Övertoning mellan två filmer finns inte: leden möts i samma bild. |
| Platt bild | Ett nytt fall i `bakgrund.ts` |
| Rummets ljus på bordet | `visning.ljus` skickas till `studio.ts` |

## Beroenden

- `three` och `@types/three` har alltid samma version. Höj dem tillsammans, i en egen PR.
- Versionen är 0.180.0, samma som dockan, riggen och den grå studion är byggda med. En nyare version kan ändra ljus, färg och skuggor, så jämför bilden före och efter.
- `meshoptimizer` packar upp det lätta bordet och den lätta dockan. Importera avkodaren ur `meshoptimizer/decoder`, så att packaren inte följer med till spelaren.
- Verktygen som gör dockan lätt (`@gltf-transform/*` och `sharp`) ligger i `innehall/dockor`. Scenens kod använder dem aldrig.

## Prov

`node verktyg/prov.ts visning/scen3d` prövar räkningen och delarna utan webbläsare. Filmens kö prövas med påhittade huvuden och egen klocka, och dockans förlopp med små bakningar och en påhittad figur. `pose.test.ts` ställer en ruta genom figurmodellen och jämför händer och armbågar. Dörren prövas med en påhittad ritare när en hämtning hänger, och när tryckets typsnitt gör det. Den står i `prov/grafik.ts`, och `narbilder.test.ts` prövar med den vilken ruta, gräns och kamera varje bild får. `egen-modell.test.ts` prövar modellens plats, rörelser och städning på samma sätt, och `eget-bord.test.ts` mätningen, bytet av bord och att korten ligger kvar. `filmdealer.test.ts` prövar korten, släpprutan, steg utan film och en film som aldrig kommer, med en påhittad scen och egen klocka. På tid kräver det samma tider för varje kort med en hel, sen, snabb, trasig och hängande film. Bilden, bytena och minnet prövas i Chrome av `prov/klick/startat`. Stillbilden prövas med en påhittad ritare och ritade bilder, och på riktigt när studion lägger ut en scen. Hämtningen i `videohuvud` prövas med ett påhittat videoelement. Att filmen syns går bara att pröva i en webbläsare med en riktig film.
