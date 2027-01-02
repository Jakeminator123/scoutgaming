# Riggen

Figurmodellen: hur en docka laddas, och hur kropp, armar och fingrar ställs i en pose vid bordet. Koden är speglad ur games. Här bakas också rörelserna: de räknas om till ledvridningar för en docka, så att spelarens telefon slipper räkna. Och här finns dockans ledlista, mimik och händernas mått.

| Dörr | Gör | Får läsas av webbläsaren |
|---|---|---|
| `./format` | Typerna, och ledlistan, mimiken och handprofilerna med typ | Ja |
| `./kontroll` | Prövar en dockas 3D-fil: leder och hudvikter. Kastar ett fel med en mening om vad som är fel. `forScen` ger också en kopia där prefixet framför ledernas namn är struket | Ja |
| `./figur` | Laddar en docka, ställer den i en pose och läser av hur den står | Nej. Spelarens sidor och bordets klient når den aldrig |
| `./baka` | Bakar rörelser för en docka. Ställer också en ruta i taget och mäter en justering på samma docka. `medDokument` ger en kopia av en GLB med ett ändrat dokument | Nej. Samma regel som för `./figur` |
| `./matjustering` | Mäter en justering på dockan: hur mycket som blev av det begärda, och om en hand eller handled blev sämre | Nej. Samma regel som för `./figur` |
| `./handprov` | Säger vad som är fel på en hand (`handFaults`) eller en handled (`handledensFel`), och handledens gränser (`HANDLED`) | Nej. Bara studion. Webben, bordets klient och uppspelaren når den aldrig |
| `./bakfil` | Den bakade filens form: packar, läser och räknar ut ställningen vid en viss tid | Ja. Dockspelaren läser den |
| `./lagring` | `sparaRigg` skriver riggen i databasen, som rollen `studio` | Nej |

`./format`, `./kontroll` och `./bakfil` når varken `three` eller `figur/`. Det ska förbli så.

Spärren för webben, bordets klient och uppspelaren står under `nar_aldrig` i `granser.json`. En ny dörr som räknar på dockan får sin rad där.

## Skrivet för hand och speglat

| Filer | Ändras |
|---|---|
| `format.ts`, `kontroll.ts`, `lagring.ts`, `baka.ts`, `kontakt.ts`, `bakfil.ts`, `matjustering.ts`, `avlas.ts`, `handprov.ts`, `ta-in.ts`, `regler.ts`, `figur/index.ts`, `figur/bordet.ts`, `prov/` utom facit | För hand |
| `leder.json`, `mimik.json`, `handprofiler.json`, `standard.json`, `glb.ts`, allt annat i `figur/` | Aldrig för hand. `ta-in.ts` skriver dem, och `figur/kvitto.ts` har avtryck av varje fil |
| Facit i `prov/facit.ts` | Aldrig för hand. `prov/gor-facit.ts` skriver det |

Behöver en speglad fil bli annorlunda: ändra i games och ta in på nytt. Går det inte skrivs en regel i `regler.ts`. Ett prov faller om en speglad fil har ändrats för hand.

De speglade filerna har inga förklaringar, eftersom källans kommentarer tas bort vid intaget. Förklaringarna finns i games.

## Bordets mått

`figur/bordet.ts` ger de speglade filerna bordets mått med de namn som games använder. Talen kommer ur `@scout/innehall-bord`. Tre saker är riggens egna och står bara där: sitsens höjd över golvet, punkten mitt emellan axlarna, som är ett medelvärde, och markerbrickan (`MARKERBRICKA`, med fackens mitt i `fackMitt`). Lägg aldrig in en enskild persons mått.

Läser en ny version av games ett fält som saknas i `bordet.ts` stannar intaget med ett typfel. Lägg då till fältet, med talet ur `@scout/innehall-bord`, och i `bordetsTal` i `prov/gor-facit.ts`. Ett prov kräver att varje tal i `bordet.ts` jämförs där.

## Riggen i databasen

Varje dockversion pekar på en rad i `studio.rigs`. `sparaRigg` skriver den, och registrerar `leder.json` som en fil i lagret `repo`.

- **Namnet och sökvägen bär ledlistans version** (`RIGGNAMN`). Leder och former räknas ur `LEDLISTA` och `MIMIK`.
- **En ändrad ledlista måste få ett nytt nummer.** Annars svarar `sparaRigg` `inaktuell`, eftersom en sparad rigg aldrig ändras. Detsamma gäller om antalet gemensamma former i mimiken ändras.
- Proven mot databasen ligger i `tjanster/dealerworker/jobb/dealern.test.ts`, hos den som anropar.

## Baka en rörelse

1. Hämta rörelsen ur paketet med `lasSpar` i `@scout/innehall-rorelser/paket/spar`, eller räkna fram den med `flyttaKort`. `rorelsenUr` i `@scout/innehall-rorelser/rakna-fram` gör en rad ur listan till en rörelse. Pröva den med `provaRorelse`. Byt sedan `id` till `baknyckel(filmens avtryck, rörelsen)`: `bakad` nekar annat. Gör det i den ordningen, eftersom `provaRorelse` inte godtar nyckeln som id.
2. `skapaBakare(docka)` laddar basdockan en gång. Den nekar en docka med ett annat avtryck än det du skickar in, och det ska vara `basdocka` i paketets kvitto. Med `handprofil` väljer du händernas mått själv, med versionen ur `HANDPROFILER`. Då gäller det valet och inte det som filen säger, både i posen och i raden. `bakare.rad` är raden som varje bakning på dockan får, utan att något bakas.
3. `bakad(rorelse)` ger bakningen, raden till `studio.motion_bakes` och måtten.
4. `packaBakning(bakning)` ger filen. Den ligger aldrig i Git.

`innehall/dockor/prova-docka.ts` gör allt detta med den riktiga dockan och mäter resultatet.

Det här gäller filen:

- **Läs den bara genom dörren**: `lasBakning`, och sedan `stallningVid` med en tid räknad i källans rutor. Ingen räknar en egen övergång mellan två rutor. Bakningen har prövat handen mot filten med just den.
- **Tiderna har inte alltid lika avstånd.** Bakningen kan lägga in extra rutor mellan två av källans, högst sju. `landning` och `handbyte` är källans rutnummer, så slå upp dem i `tider`.
- **Kortet byts i en ruta.** Hoppar kortet mer än 15 cm på ett steg är det nästa kort ur skon. Då ligger det förra kvar tills steget är slut.
- **Ett kort utan böjning är plant.** Har bara den ena av två rutor en böjning tonas den till eller från noll på vägen. På en exakt ruta gäller rutans egna tal, och saknas böjningen där saknas den också i ställningen.
- **Nyckeln räcker inte som filnamn.** Två framräknade kort ur samma film får samma nyckel. Lägg till platsen och kortets nummer.
- **Inga namn i filen.** Den bär nyckeln, handlingen, ankarna och tal. Rörelsens `namn` följer aldrig med.
- **Inget i filen tas för givet.** `lasBakning` prövar hela huvudet, nekar en led som heter `__proto__`, `constructor` eller `prototype`, och packar upp högst 2 MB. En fil som inte håller får samma besked som en trasig.
- **Ändras formen** får `form` ett nytt nummer, och alla rörelser bakas om. En äldre form nekas vid läsningen.

Filen är packad med gzip: huvudets längd, huvudet som JSON och sedan talen. Varje kanal har 16 bitar i sitt eget spann, och talen ligger som skillnader mellan rutorna.

## En ruta i taget

Studion visar en rörelse medan den ändras, innan den är bakad. `skapaBakare(docka)` har två funktioner till för det:

- **`ruta(rorelse, nr)`** svarar med rutans ställning, ställd som `bakad` ställer den: med personens tillägg och med händerna lyfta över filten. Ställningen går att skicka direkt till uppspelaren. Ett vanligt id räcker.
- **`mat(fore, efter)`** är `matJustering` på bakarens docka, med samma tillägg.
- **Ordningen spelar ingen roll.** Dockan nollställs före varje ruta. Vrids en hand förbi ett halvt varv inom ett klipp kan bakningens rutor ändå vara ställda på ett annat sätt, för bakningen minns rutan före.
- **Saker på bordet nekas**, som i `bakad`. En rörelse med marker går alltså inte att visa så här än. Regeln är `harSaker` i `@scout/innehall-rorelser/kontroll`, och Räkna fram använder samma. Kan bakningen en dag visa saker ändras den där.
- **Id:t byts sist.** `justera` och `provaRorelse` vill ha ett vanligt id, och `bakad` vill ha `baknyckel(...)`. Räkna och mät först, och byt id på rörelsen som ska bakas.
- **Tillägget sparas per rörelse.** Ändra aldrig en rörelse som har visats, gör en ny.

## Visa en pose som inte är bakad

`avlasare(figur)` i `./figur` ger en funktion som läser av figuren som den står, med samma lednamn och former som i en bakad fil. Studion ställer figuren med `figur.pose(poseOfFrame(...))`, läser av den och skickar ställningen till uppspelaren. Uppspelaren når aldrig figurmodellen själv. Bakningen läser av med samma funktion.

- **Kortet skickas med.** Figuren vet inte vilket kort som syns: `avlasare(figur)(kort)`, eller `null` utan kort.
- **Händerna lyfts inte.** Bakningen lyfter en hand som hamnar under filten. Avläsningen gör det inte.

## Mäta en justering

`matJustering(figur, fore, efter)` ställer dockan före och efter och svarar med ett utfall per ändring i receptet. Blev mindre än hälften av det begärda är `racker` falskt.

- **Dockan står kvar i den sista posen.** Ställ den på nytt innan den visas.
- **En person mäts med sitt eget tillägg till posen.** Utan `tillagg` mäts den neutrala dockan, och där följer armbågen med mycket mer. `mat` på bakaren lägger till det själv.
- **`samre` jämför med källan.** Ett fel som källan redan har räknas bara till den del det har vuxit. Ett kort som spåret säger inte syns räknas inte.

## Mäta armbågen

`node innehall/rigg/prov/armbagen.ts` mäter hur mycket av en flyttad armbåge som blir av, med `matJustering`, på påhittade rörelser och provdockan. Den visar medianen och spridningen för den neutrala dockan och för en person. Dealrarna är personer, så personens tal avgör om studion får visa *Armbåge*: minst hälften i median. Kör om den när games har tagits in på nytt.

## Ta in games på nytt

Kör från repots rot, i den här ordningen:

1. `node innehall/bord/ta-in.ts <mapp med games>`. Bordets mått går först, eftersom riggen räknar med dem. Följ `innehall/bord/LAS-MIG.md`.
2. `node innehall/rigg/ta-in.ts <mapp med games> --fran <commit>` visar vad som skiljer. Läs de nya orden som kommandot visar: inget personnamn får följa med. Säger kommandot att en fil läser något som inte står i `regler.ts` har games fått en ny fil: lägg till den under `filer`, med en mening om vad den gör.
3. Samma kommando med `--skriv` skriver de speglade filerna och kvittot. Kommandot tar ingen namnlista: pröva de skrivna filerna mot namnlistan före första committen. Stannar det på en regel har källan ändrats på det stället: rätta regeln i `regler.ts`.
4. `node innehall/rigg/prov/gor-facit.ts <mapp med games>` räknar om facit med games egen kod, och jämför varje tal i `figur/bordet.ts` med games. Skiljer något skrivs inget facit.
5. Ta in rörelsepaketet ur samma version av games, efter *Så tas ett nytt paket in* i `innehall/rorelser/LAS-MIG.md`.
6. `node verktyg/prov.ts innehall/rigg`

Riggen och rörelselistan går in i samma PR. `prov/spegel.test.ts` binder dem: varje `fore` i `figur/kvitto.ts` ska finnas bland avtrycken i `styrkod` i listans kvitto. Provet är rött när riggen och paketet är ur olika versioner av games, och när paketet saknar mappen `styrkod`.

Facit har fyra lägen: dockan som den är, samma docka läst som en person, en grundperson efter games standard, och samma grundperson med handprofilen m1. Grundpersonen har ändmarkörer i fingrarna och den naturliga handprofilen, en pose med kantstöd och en med höger hand i stöd vid sargen. Läget m1 har egna poser där dess fingerkod slår till. I de andra lägenas poser står händerna som med den naturliga profilen, så där hade ett fel inte synts. Läser games figurkod en ny uppgift ur dockans fil eller ur rutan får den en pose eller ett läge i `prov/gor-facit.ts`. Annars kan handkoden gå fel utan rött prov.

Skiljer sig axlarnas mitt, sitsens höjd eller markerbrickan ändras talet för hand i `figur/bordet.ts`.

`fran` i `figur/kvitto.ts` säger vilken commit i games som ligger här. Den ska vara samma som rörelsepaketet kommer ur, annars går det inte att jämföra med paketets ankarbilder. Säger listans kvitto en commit (`gamesCommit`) kräver ett prov att den är densamma.

Mappen med games ändras aldrig. Dockor, spår och bilder tas inte in här och ligger aldrig i Git.
