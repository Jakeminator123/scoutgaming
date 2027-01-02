# Scener

En scen är allt som ska synas på bordet: dealern, bordet, bakgrunden, skon, slasken, stolen och en stillbild.

| Dörr | Gör |
|---|---|
| `./format` | Typerna: scenen (`Bordsscen`, `Scendealer`), en scen i en lista (`Scenval`), det ett bolag får välja (`Bolagsval`), `Placering`, `Scenunderlag`, `Dockunderlag` och `Dockrorelse`. `Spelscen` är scenen till spelarens bord, med `Scenrorelse`, och `Scenbyte` är bolagets val. `Scenutkast`, `Sparadscen`, `Scenpost`, `Sparsvar`, `Bibliotek` och `Klippscen` är studions egna och når aldrig spelaren |
| `./kontroll` | `provaBordsscen` prövar scenens form, och `provaSpelscen` också filerna och rörelserna. `provaScen` säger om en låst scen får läggas ut. `scenbrister` är bristerna i själva versionen. `provaUtkast` prövar att ett utkast är exakt fem koder. En tom lista betyder godkänt. `FILMBRIST` är bristen för en film. `kortbrister` och `tommaKort` gör det som är fel på dealerns klippval till meningar |
| `./lagring` | Läsningarna och skrivningen nedan. Bara för servern |
| `./startscen` | `STARTSCEN`: den första scenens fasta id, version och namn |
| `./rader` | Utkastets koder som rader. `fastId` ger samma id för samma kod, `idUr` samma id för samma text och `bordMedFil` samma id för samma bord med samma 3D-fil. `valbrister` säger vad som hindrar och `sparaVal` skriver. Bara för servern |

- Dealern är exakt ett av slagen docka, film och stillbild.
- Formatet känner inte till någon viss docka. Den pekas ut med id och version, och riggens version är bara ett värde.
- En version skrivs som ett id: små bokstäver, siffror och bindestreck. Den går ut till spelaren och bär aldrig ett namn på en person. Kontrollen ser inte om ett ord är ett namn.
- Bordet, skon och slasken ska ha samma form, annars ligger korten fel.
- Scenen går ut till spelaren. Den bär aldrig person, underlag, rättighet, källa eller licens, och kontrollen nekar alla fält som inte står i formatet.
- Alla filer är sparade filer. En fil som provas i fliken är aldrig ett värde i en scen.
- `provaBordsscen` prövar bara formen. Om scenen får läggas ut avgör `provaScen`.

## Läsningarna

| Läsning | Svar |
|---|---|
| `lasPublikScen` | En scenversion, färdig för spelarens bord: scenen, filerna, rörelserna och bolagets val. Se [nedan](#scenen-till-spelarens-bord) |
| `lasScenval` | Scenerna med de id:n du ger, också pensionerade |
| `lasAllaScener` | Alla aktiva scener, utom dem med en filmdealer så länge `provaScen` nekar varje film. Ta bort undantaget när en film går att lägga ut. **Bara för chefens sidor**: listan säger inget om vilket bolag som har vad |
| `lasBolagsval` | Dealers, bakgrunder och bord ur bolagets tilldelade scener, var för sig |
| `lasStudioval` | Alla bakgrunder, bord, skor och slaskar, också de som ingen scen har än. **Bara rollen `studio`**: `webb` nekas av databasen (`42501`) |
| `lasBiblioteket` | Bara bakgrunderna och borden som en utvecklare har lagt till. **Bara rollen `studio`**. Se [nedan](#biblioteket) |
| `lasBordsformer` | Formen på varje bord du ger, med id:t i gemener, som `foljScenen` i `grund/publicering` tar dem. Ett okänt bord är inte med |
| `lasScenposter` | Studions scener med namn, utkast, läge och den låsta versionen, den senast sparade först. Med id:n bara de scenerna. En undanlagd är med och en raderad aldrig. **Bara rollen `studio`** |
| `lasKlippscener` | De låsta versionerna som har ett klipp, och om ett bolag kan välja dem. Se [nedan](#ett-klipp-som-raderas). **Bara rollen `studio`** |

- **`null` från `lasPublikScen`** betyder att versionen inte finns eller inte går att visa: något som krävs saknas eller har fel form. Visa bordets reservbild, aldrig ett fel med tekniska ord. Saknas bara stillbilden, telefonbilden eller stolen är det fältet tomt och scenen kvar.
- **`lasPublikScen` prövar inte behörighet**, tilldelning, granskning eller status. Ett spel som redan använder scenen fortsätter, också när scenen är återkallad. Den som anropar har redan prövat spelaren.
- **`operatorId` kommer aldrig ur webbläsaren.** Bolagets sidor tar det ur sessionen, och spelets meny ur spelets version.
- `adress` gör en fil till en adress, eller till `null` när den inte får visas. Den som anropar äger den, eftersom det publika lagrets värd bara står i ytans miljö.
- Listorna visar en scens senaste version med en godkänd dealer. En scen utan någon godkänd är inte med. En stillbild behöver ingen godkänd dealer.
- Rättigheten är den sämsta bland rörelserna eller klippen som kan spelas. **En spärrad version (`blocked`) hoppas över,** och listorna visar den senaste som inte är spärrad. Det är samma version som `provaScen` godtar.
- Är alla versioner spärrade visas den senaste, med märket. En sådan dealer är inget val, men scenens bakgrund och bord är kvar.
- En dealer, en bakgrund och ett bord visas en gång. **Den scen bolaget fick senast gäller,** och dess bakgrund och bord är dealerns förval. En scen som bolaget får tillbaka räknas som ny. Lades två till i samma stund avgör scenens id.
- **En dealer kan ha flera scener.** `perScen` har var och en med id, version, form och förval, den senast tilldelade först. Klarar den inte `provaScen` kan en äldre göra det.
- Bilden av en dealer och ett bord är stillbilden ur den första scenen som har en. En scen med en spärrad dealer ger ingen bild, för stillbilden visar dealern. Finns ingen annan är bilden tom.
- **I `lasBolagsval` är bara en dealer med status `ready` ett val.** En som är `draft` eller `retired` utelämnas som en spärrad: scenens bakgrund och bord är kvar, utan bilden. En stillbild har ingen dealer och är alltid ett val. `publiceraVersion` i `grund/publicering` har samma villkor: ändra dem tillsammans. Här står villkoret i `GAR_ATT_VALJA` och `DEALERN_KLAR`, som `lasKlippscener` delar. De andra läsningarna prövar inte status.
- **`lasScenval`, `lasAllaScener` och `lasPublikScen` prövar inte rättigheten.** Listorna ger stillbilden också för en spärrad dealer, med märket `blocked`. Listornas bild visas därför aldrig för en spelare.
- **Den rökiga skon och slasken har koden `rokig` som id ut till spelaren,** för spelarens ritning väljer utseendet på den. Alla andra behåller sitt id.
- En filmdealer vars film är borta, eller vars alla klipp är underkända, är kvar som val. Detsamma gäller en docka vars bakade rörelser är borta. `provaScen` nekar en sådan docka, och tills vidare alla filmer.
- **I `lasStudioval`** är bakgrundens bild telefonens om den finns, annars den stora. En bakgrund vars stora bild är borta eller saknar adress är inte med, och ett bord utan 3D-fil har `fil: null`. Ordningen är namnet och sedan id:t. Källa, licens och person följer aldrig med.
- **Läget i `lasScenposter`** räknas ur raderna: `utlagd` när scenen har en låst version och minst ett bolag har den, och `andrad` när den dessutom har ett utkast som inte är lika med `utlagt`, eller ett namn som väntar. Om valen går att välja längre avgör studion, som har utbudet.
- **Ordningen i `lasScenposter`** är `sparad`, den senaste först, och sedan id:t. Tiden är kolumnen `saved_at` ur databasfil `072`.
- Id:n ska ha databasens form. Något annat är ett fel och ger inget tomt svar, utom i `lasPublikScen`, som svarar null.
- SQL står bara i `lagring.ts`. `ur-rad.ts` och `biblioteket.ts` gör raderna till svar och är inga dörrar.
- Scenversionens kolumn `placement` bär `mattversion`, `platsversion` och för en docka `riggversion`. Inget annat därur följer med ut. Stolen behöver en rad i `studio.table_props` med samma fil som scenens.

## Scenen till spelarens bord

`lasPublikScen(db, sceneId, version, adress, val?)` svarar med `Spelscen`, eller null när scenen inte går att visa. Då visas bordet utan scen.

- **Bolagets gräns:** läsningen prövar ingen spelare och inget bolag. `sceneId`, `version` och `val` kommer alltid ur `lasSpelstart` i `grund/publicering`, för spelets eget bolag, och aldrig ur webbläsaren.
- **Bolagets val** är `{ bakgrund: backgroundId, bord: tableDesignId }`, där null är scenens egen. Går valet inte att visa är hela svaret null. Scenens egen bakgrund eller eget bord visas aldrig i stället. Det gäller ett okänt id, ett id med fel form, ett bord med en annan form och en bild som är borta.
- Filen till ett val hittas bara när en låst scen har den, för `webb` ser filer bara genom vyn. Den som bolaget får välja har alltid det.
- **Stillbilden är null när bakgrunden eller bordet är utbytt.** Den visar scenens eget rum och bord.
- `filer.bord` är bordets 3D-fil och `filer.dockaTelefon` dockans lättare fil. Saknas en av dem är den null, och resten av scenen är kvar.
- `rorelser` är schemats rader i ordning. En bortvald rad är inte med, och inte heller en rad vars rörelse inte är bakad eller vars fil är borta eller privat. En film och en stillbild har inga.
- Ankarets version är ett litet nummer som bara gäller i det svaret. Två rörelser möts när både namnet och numret är lika.
- **Ingen text som en utvecklare skriver når spelaren.** Slutordet blir ett nummer i svaret, samma för samma ord, och en stämning utanför spelets lista (`arStamning`) blir null. Läser du rörelser eller klipp till spelaren på ett nytt ställe gäller samma sak där.
- Ut går aldrig person, källa, licens, rättighet, beskrivning, etikett eller en rörelses id.
- `webb` läser ankarna och antalet rutor bara här (`RORELSERNA` i `lagring.ts`). Lägg dem aldrig i de andra läsningarna: de ska fungera också innan rättigheten är körd. Utan den nekas `lasPublikScen` (`42501`), och en nekad fråga avbryter hela transaktionen. Läs därför scenen i en egen.

## Får scenen läggas ut?

1. `lasBolagEnsam(tx, operatorId)` ur `grund/bolag` tar bolagets lås. **Den som lägger ut en scen tar det före steg 2.** Annars blir ordningen dealer, bolag, och två kan vänta på varandra.
2. `lasScenunderlag(tx, sceneId, version, valtBord)` läser raderna, som rollen `webb` eller `studio`. `valtBord` är bordet som bolaget valde, och `null` är scenens eget.
3. `provaScen(underlag, krav)` svarar med `Scenprov`, som `publiceraVersion` tar, och `brister`. `godkand` är sant bara när listan är tom.

`publicera` i `prov/hjalp.ts` visar hela ordningen i en transaktion.

- Dealerns slag, rättigheten och bordens form kommer ur raderna, aldrig ur en begäran.
- En okänd scenversion, ett okänt bord och ett id med fel form ger `SakertFel` med koden `saknas` och status 404.
- En del vars fil är raderad är en brist. Det gäller också 3D-filen till bordet som bolaget valde. Den räknas som borta när ingen låst scen visar den, för `webb` ser filer bara genom vyn.
- En del vars fil ligger utanför det publika lagret är en brist: den når aldrig spelaren, och en låst version går inte att rätta. Det gäller alla delar, också stillbilden och det valda bordets 3D-fil.
- En stol vars fil inte hör till något tillbehör är en brist.
- Ett valt bord med en annan form är ingen brist här. Formen står i beviset, och publiceringen avgör.
- En film nekas alltid med en brist, tills täckningen i klippen prövas. Bristen står i `provaScen` och inte i `scenbrister`: scenen går att låsa och visa i studion, men aldrig att lägga ut. `krav` läses inte för en stillbild.
- Underlaget bär inte bakgrunden som bolaget valde. Är dess fil raderad märks det inte här.

### Dealerns lås

- **I en skrivande transaktion tar `lasScenunderlag` dealerns lås delat,** för en docka och en film, och läser allt efter väntan. Ingen väg till publicering kan alltså glömma det. Två bolag som lägger ut samma scen väntar inte på varandra.
- Den som låser en ny version (`frysDocka`, `frysFilm` eller `frysStillbild`) har låset ensamt, för den nya dealern och alla som scenen har haft. Kommer bolaget först får det den gamla versionen hel, och den som låser den nya ser sedan spelet. Kommer den nya versionen först väntar bolaget och får nej på den gamla.
- I en läsande transaktion tas inget lås, för den är en ögonblicksbild. Pröva därför alltid scenen igen i transaktionen som publicerar.
- `nyare` är scenens högsta senare version med en godkänd dealer. En spärrad version räknas inte, så spärras en rörelse efteråt går den förra versionen att lägga ut igen. Är `nyare` satt nekar `provaScen` med *Scenen har fått en nyare version. Välj den igen.* Bristen ligger inte i `scenbrister`, så den som kör startinnehållet igen kan pröva en äldre version.
- **En stillbild har ingen dealer, så den som lägger ut en tar inget lås.** Låses en ny version i samma stund kan bolaget bli kvar på stillbilden. Byter scenen från en docka eller en film till en stillbild väntar de två på varandra som vanligt.

### En docka får läggas ut när

- dockans version är godkänd,
- båda dockans filer, för dator och telefon, finns i det publika lagret. En fil som aldrig har funnits och en som är raderad ger samma brist, för `webb` ser inte skillnaden,
- varje rörelse i schemat är bakad för dockans version och har sin fil i det publika lagret. En bortvald rörelse räknas inte, och ett schema utan rader nekas,
- varje handling i `krav.handlingar` har en rörelse som går att spela till varje plats och kort som den ska klara. Bristen säger den första luckan i ord, till exempel *Dockan saknar en rörelse: ge kort 5 till plats 2.*, och hur många till det är.

**Täckningen.** `uppgifter` i underlaget är målen i standard-1, för hand 1 och för det som inte har någon hand. Hand 2 till 4 finns bara efter en delning och krävs inte. `lagring.ts` räknar dem ur standard-1, och `kontroll.ts` och `format.ts` läser aldrig den eller paketets lista, för de når webbläsaren. En krävd handling utan uppgifter prövas på namnet. En delning bär sin källhand i målet när den inte är handen närmast före.

- En lucka nekar bara att scenen läggs ut. Den ändrar aldrig vilka kort som delas, och ligger inte i `scenbrister`: scenen går att låsa ändå.
- **Täckningen är målen, inte vägarna.** Att handen kommer till skon och hem igen prövar `frysSchema`, när schemat låses.
- **`krav.tider` läses inte.** En yta prövar scenen som rollen `webb`, och den får inte läsa en rörelses takt (`fps`). `frysSchema` i `innehall/rorelsescheman` prövar tiderna när schemat låses, som rollen `studio`.

En docka går med alla bord, så ett valt bord med en annan form är ingen brist.

## Skrivningen

Rollen `studio` skriver. Den som anropar äger transaktionen och rullar tillbaka allt vid ett fel.

| Skrivning | Gör |
|---|---|
| `skapaScen` | En scen utan version. Samma namn en gång till ger `fanns`, ett annat ger `inaktuell` (409) |
| `frysStillbild` | En låst version av slaget stillbild. Samma innehåll en gång till ger `fanns`, annat innehåll ger `inaktuell` |
| `frysDocka` | Samma sak för en docka: dealerns version, numret på bakningen och schemats version |
| `frysFilm` | Samma sak för en filmdealer: dealerns version och schemats version |
| `skapaUtkast` | En ny scen med namn och utkast, till studion. Finns id:t svarar den `oforandrat` eller `krock` |
| `sparaUtkast` | Scenens namn och utkast, om `expectedRevision` stämmer. Annars `krock` med det sparade |
| `sattScenlage` | Lägger undan scenen eller tar tillbaka den. Revisionen ändras inte |
| `sparaScenversion` | Det sparade utkastet som en låst version, till Lägg ut. Se [nedan](#utkastet-som-en-låst-version) |
| `kravBiblioteksnamn`, `kravUtanPerson` | Skriver inget. Prövar texterna på en rad i biblioteket mot personernas och deras dealrars namn, i samma transaktion som sparningen. Se [nedan](#biblioteket) |
| `kravStillbildsplats`, `harStillbild`, `stillbildsId` | Bilden av en sparad scen, före Lägg ut. Se [nedan](#sparningens-bild) |

För `frysStillbild`, `frysDocka` och `frysFilm`:

- Alla tre låser stolens och stillbildens filer, skriver raden, låser scenens alla filer och prövar den sedan, i samma transaktion. En raderad fil ger `saknas` (404), och en scen med en brist ger `ogiltigt` (422). Det gör också en ny version som är spärrad. Scenen prövas också när den fanns, men en rörelse som har spärrats efteråt ger ändå `fanns`. Låset läser databasfil `066`, så en tjänst som anropar dem har `66` i sitt `kravSchema()`.
- **Alla tre tar först personernas lås delat och sedan dealrarnas ensamt,** i id-ordning: den nya dealern och alla som scenens versioner har. Så väntar de också in ett bolag som lägger ut en äldre version med en annan dealer. En scen som bara har haft stillbilder har inget lås att ta. Tar den som anropar bolagens lås ska det ske före.
- Har scenen fått en dealer till, eller en av dem en person, under väntan blir svaret `inaktuell`. Gör om hela transaktionen.
- Riggens version i `placement` läser `frysDocka` ur `studio.rigs`. En okänd dealer eller version ger `saknas`, och en bakning utan rader ger `ogiltigt`.
- **En raderad dealer låses aldrig.** Är filerna borta blir svaret `ogiltigt`, som för andra brister. Ligger de kvar, för att en annan dealer har samma filer, läser `frysDocka` och `frysFilm` märket (läget `retired` och namnet `RADERAD_DEALER`) under dealerns lås och ger `saknas`. En dealer som bara är tagen ur listan går att låsa, så startinnehållet går att köra om.
- **`frysFilm` kräver** att filmdealerns version är godkänd, är gjord för samma schema och har minst ett klipp som inte är bortvalt, och att varje film och kortspår ligger i det publika lagret. Annars blir svaret `ogiltigt`. En okänd dealer eller version ger `saknas`.
- En scen och en begäran att radera en av dess filer går aldrig igenom båda. Den som kommer sist väntar och nekas: begäran med `anvands`, scenen med `saknas`. Fastnar de i varandra avbryter databasen en av dem (`40P01`), och anropet går att göra om. Låset är `lasScenensFiler` i `grund/filer`, och varje ny väg som låser en scen tar det.
- `mattversion` och `platsversion` tas ur `innehall/bord`. Höjs någon av dem är startscenen inte längre samma innehåll: höj då versionen i `startscen.ts`.
- Vem som skapade scenen räknas inte som innehåll.

### Studions utkast

`studio.scenes.draft` är valen i steg 4 med samma korta koder som i adressen. Där kan också stå `utlagt`, utkastet som senast lades ut, och `namn`, ett nytt namn som väntar. En scen som låstes utanför studion har ett tomt utkast.

- **En sparning rör aldrig en låst version.** Bolagen har kvar den, och `utlagt` bevaras.
- **Har scenen en låst version väntar ett nytt namn i utkastet.** Kolumnen `label` är det som chefen och bolagen läser, och *Nytt spel* föreslår den som spelets namn. Studions läsningar ger namnet som väntar. `sparaScenversion` skriver `label` och `utlagt` och tar bort `namn`, i samma transaktion som versionen.
- **`skapaScen` jämför med `label`.** Startinnehållet går därför att köra igen efter ett nytt namn i studion, men inte efter att scenen har lagts ut med det.
- **Raderas en person töms scenen** när den senaste låsta versionen visar personen, eller när den saknar låst version och utkastet nämner dealern. Visar den låsta versionen någon annan töms bara utkastet, och bolagen kan fortfarande välja scenen. Ett `namn` som väntar tas bort. Regeln står i databasfil `071`.
- **Samma innehåll är aldrig en krock.** Det ger `oforandrat` utan skrivning, också med en gammal revision. Annat innehåll med fel revision ger `krock`, och `scen` i svaret är det sparade.
- **`skapaUtkast` och `sparaUtkast` skriver `saved_at`** med databasens `now()`, i samma sats som innehållet. `oforandrat`, `krock`, `sattScenlage` och låsningen av en version rör den inte.
- Namnet sparas rensat, med `renatNamn`. Heter en person i listan så blir svaret `personens_namn` (409): raderingen når bara scener som har visat personen eller vars utkast nämner dealern.
- En filmdealer står i utkastet som sitt id, så att raderingen hittar det. En som är okänd, pensionerad eller vars person raderas ger `ogiltigt` (422). Fick dealern en person under väntan blir svaret `inaktuell` (409): gör om.
- Låsen tas i ordningen personen och dealern delat, sedan scenens rad. Den som anropar tar kontots sist.
- En okänd och en raderad scen ger `saknas` (404). Inget fel bär namnet.

### Utkastet som en låst version

`sparaScenversion(tx, { sceneId, expectedRevision, skapadAv, nu })` svarar med `Versionssvar`:

| `utfall` | Betyder | Anroparen |
|---|---|---|
| `ny` | Nästa nummer är låst. `anmarkningar` säger i ord vad som saknas utan att stoppa | Kör `provaScen` på `underlag`, och rullar tillbaka vid en brist |
| `oforandrad` | Innehållet är lika med den senaste versionens, och det är den som gäller. En scen utan utkast ger alltid det | Samma sak |
| `krock` | Revisionen stämmer inte. `scen` är det sparade | Rullar tillbaka. Inget är skrivet |
| `brister` | Något går inte att lägga ut. `brister` säger allt på en gång, i ord | **Rullar tillbaka:** rader kan vara skrivna |

- **Den som anropar har redan tagit bolagens lås.** Sedan kommer personernas delat, dealrarnas ensamt och scenens rad. Allt läses efter väntan.
- **Jämförelsen gäller innehållet, inte utkastet.** En ny godkänd docka, en ny bakning, en ny lista, ändrade klippval eller en ny bordsfil ger alltså en ny version av samma utkast. En äldre version ändras aldrig.
- Dockan är Standarddealerns senast godkända version, med dess högsta bakning. `STANDARDDEALERN` i `./rader` är dess id, och *Dina dealrar* i studion varnar för just den. Ska fler dockor gå att lägga ut ändras båda. En film nekas med `FILMBRIST`.
- **Dealerns egna klippval följer med.** `frysDealernsSchema` i `innehall/rorelsescheman` lägger dem över den senaste standardlistan. Utan egna val, eller när de ger samma innehåll, är schemat listan.
- **Valen hör till dealern, inte scenen.** Ett ändrat val når en scen först när just den läggs ut igen, och en scen utan utkast får det aldrig.
- Har en uppgift inget valt klipp är det en brist när handlingen krävs. Är den frivillig är samma mening en anmärkning.
- **Kartan läser samma lista:** `lasDockansLista(db)` ger dockans dealer och den senaste standardlistan till `lasDealernsRorelser`, eller null när ingen är inlagd.
- **Ett namn som väntade blir scenens,** och då är `nyttNamn` sant. Är bara namnet nytt är utfallet ändå `oforandrad`.
- **Revisionen höjs inte,** så den som har scenen öppen i steg 4 får ingen krock. `saved_at` står också kvar, så scenen byter inte plats i *Senaste arbetet* och *Dina scener*.
- `inaktuell` (409) betyder att något ändrades i samma stund, till exempel att en fil togs bort eller att raderingen av en person bytte namnet på ett eget bord. Gör om hela transaktionen: nästa försök ger en brist i ord. Heter scenen som en person, eller nämner namnet på en rad ur biblioteket en person eller en av dess dealrar, blir svaret `personens_namn` (409). Det prövas före bristerna, som annars hade skrivit ut namnet. En okänd eller raderad scen ger `saknas` (404).
- En brist bär kortets, rummets, bakgrundens eller bordets namn, aldrig ett id.

#### Sparningens bild

Studion tar en bild av det sparade i webbläsaren. Den blir en rad i `studio.assets` före Lägg ut, och `sparaScenversion` hittar den själv.

- **Id:t räknas ur scenen och sparningens nummer,** med `stillbildsId` i `stillbild.ts`. En sparning har alltså högst en bild, och samma bild när en ny docka eller ändrade klippval ger en version till av samma sparning.
- **Bara en ny version får bilden.** Den jämförs inte med den förra versionens, så en ny bild är ingen ändring. En låst version ändras aldrig: kom bilden för sent är versionen utan.
- **En bild som saknas hindrar inget.** Är den okänd, begärd bort, privat eller av ett annat slag är versionens bild null.
- **Bara en dealer utan person får en bild,** vad grinden för personfiler än säger: en publik fil kan inte bära en person. `kravStillbildsplats` säger nej före lagret (`nekad`), och `sparaScenversion` prövar det igen under dealerns lås. Får dealern en person senare hittar raderingen bilden genom versionen.
- En film nekas också, för den går inte att lägga ut än. Den som öppnar för film bestämmer samtidigt vad som gäller för dess bild.
- `lasScenposter` ger sökvägen i det publika lagret som `last.bild`.

Raderna för valen skriver `sparaVal` i `rader.ts`:

- **Samma kod ger alltid samma rad.** De fasta borden och bakgrunderna, skon och slasken är startinnehållets rader, så kommandot och Lägg ut hittar varandras. De rökiga och varje egen färg har egna id:n.
- **En rad ändras aldrig.** Ändras `BORDEN`, `MATT.form` eller `FASTA` under samma kod blir svaret `inaktuell` varje gång, också för startinnehållet. Ge det ändrade en ny kod. En fast bakgrund kan i stället behålla koden och få ett nytt id i `OMGJORDA`, som den gröna: `bakgrundsId` är enda stället som räknar id:t. Den gamla raden står kvar för scenerna som är låsta med den.
- **Ett rum läggs aldrig in här,** för bilden kommer med startinnehållet. Saknas raden eller bilden är det en brist med rummets namn.
- **Den gemensamma 3D-filen** tas ur startinnehållets senast sparade bord med samma form, när filen är publik och inte begärd bort. Varje fil ger bordet ett eget id. Utan fil är `harBordsfil` falskt, och då ser spelaren ett platt bord utan dealer.
- **Startinnehållets bord känns igen på id:t,** `bordMedFil(<kod i BORDEN>, <filens id>)`. Lägger du in ett bord med fil på ett annat id, också i ett prov, får ingen annan scen filen. Ta aldrig bort villkoret: då byter varje scen till filen ur det bord som någon nyss lade till.

### Biblioteket

En utvecklare lägger till egna bakgrunder och bord. `innehall/bakgrunder` och `innehall/bord` sparar raderna, och här står hur de blir en del av en scen. Koden i utkastet är radens uuid.

- **`lasBiblioteket`** ger raderna med `created_by`. Startinnehållet och det som `sparaVal` räknar fram är inte med. `visning` är null när en av bakgrundens bilder är borta, för då går den inte att lägga ut. Källan, licensens text och kontot följer aldrig med.
- **En bakgrund utan licens går att välja och spara, men inte att lägga ut.** `valbrister` säger det, och databasfil `073` nekar versionen också när koden hoppas över.
- **Bakgrundens rad och ett bord med egen 3D-fil används som de är.** Ett eget bord utan fil får den gemensamma på en framräknad rad, `bordMedFil(<uuid>, <filens id>)`, med tom `created_by`. Finns ingen gemensam fil används raden själv.
- Ett bord med andra mått än `MATT` går inte att välja längre, för korten hade legat fel. Det står ändå kvar i `lasBiblioteket`.
- **`kravBiblioteksnamn`** tar namnet rensat med `renatNamn`, annars blir svaret `ogiltigt` (422). `ursprung` är bakgrundens källa och licens, och null för ett bord. Nämner en av texterna en person blir det `personens_namn` (409), och finns namnet redan i samma lista `namnet_finns` (409). En bakgrund jämförs med de fasta, rummen, *Egen färg* och bibliotekets, och ett bord med `BORDEN` och bibliotekets. Raden med samma id räknas inte. Felet bär aldrig namnet.
- **En persons hela namn får inte stå i radens namn, källa eller licens,** inte heller bland andra ord. Detsamma gäller namnet på en dealer som har en person: raderingen tvättar båda. Ingen i studion kan ändra en rad, så namnet hade stått kvar tills personen raderas. Ordgränserna är de som `studio.person_name_patterns` har i databasfil `074`: ändra dem tillsammans. Scenens namn prövas bara mot personens hela namn, för det byter raderingen.
- **`kravUtanPerson`** är samma prov för en text i taget. Ropa på den med licensen före `sattLicens`, i samma transaktion.
- **Sparades raden innan personen lades till** nekar Lägg ut den så länge personen finns, om namnet står i radens namn. Raderingen av personen tvättar raden (databasfil `074`): namnet blir *Raderad bakgrund* eller *Raderat bord*, och ur källan och licensen tas bara personens och dess dealrars namn bort. Bordsraden som Lägg ut räknade fram får samma namn, så nästa Lägg ut känner igen den.
- **Känd gräns:** ett namn hittas bara som hela ord med sina prickar, så ett namn utan prickar eller med understreck mellan orden, som i filnamnet `fornamn_efternamn.jpg`, varken nekas eller tvättas.
- **Raderingen väntar in den som skriver i biblioteket,** och tvärtom (databasfil `074`). Lägg ut läser därför det egna bordets namn igen efter att den framräknade raden är skriven. Har raderingen bytt det under väntan blir svaret `inaktuell` (409), och nästa försök kopierar det tvättade namnet.
- Två som sparar olika rader med samma namn i samma stund får båda in den.
- **Bara `lasBiblioteket` och `kravBiblioteksnamn` nämner `created_by`,** som kom med databasfil `073`. Lägg ut och spelarens läsningar gör det aldrig, så att de går också innan filen är körd.

## Ett klipp som raderas

Dörrarna till *Radera* och *Dra tillbaka* i studion, som rollen `studio`.

| Dörr | Gör |
|---|---|
| `lasKlippscener(db, { dealerId, klipp })` | De låsta versionerna där klippet inte är bortvalt, som `Klippscen`, ett svar per klipp i frågans ordning. Tar inga lås |
| `taKlippfiler(tx, { dealerId, klipp })` | Tar låsen och svarar med filerna som bara dockans klipp har. Ändrar inget. Filmens filer ger `taFilmklippfiler` i `innehall/filmklipp` |

- **Versionerna är de som vyn `locked_scene_assets` räknar,** för en docka och en film. Gamla, undanlagda och raderade scener är med, för ett spel kan använda dem. Svaret säger aldrig vilket bolag det är.
- **`valbar`** är sant när ett bolag kan välja scenen i just den versionen, med samma villkor som i `lasBolagsval`. Är alla scenens versioner spärrade är den senaste ändå valbar. Klippet dras då tillbaka i stället för att raderas.
- **Ett klipp kan dela fil med ett som redan är raderat,** hos samma dealer eller en annan. Då är det klippets versioner också med, för de visar filen.
- **Ett okänt klipp och en annan dealers** ger en tom lista i `lasKlippscener` och `saknas` (404) i `taKlippfiler`. En tom lista betyder alltså inte att klippet finns: det prövar `taBortKlipp`.
- **Dockans filer** är filen till dealerns egen rörelse, och de bakade filerna i varje dockversion och bakning. Paketets rörelse och fil är aldrig med.
- **En fil hålls kvar** när ett filmklipp har den, eller en rörelse som inte är raderad, hos den här dealern eller en annan. Filen till en egen rörelse hålls också kvar så länge en rörelse som är gjord ur den finns kvar, och följer sedan med den sista av dem. En rörelses referens är en originaltagning och står alltid kvar. En raderad dealer håller inget.
- **En låst version ändras aldrig.** Bara filen begärs bort. Tas scenen i bruk igen får bolaget som väljer den nej av `provaScen`, tills den läggs ut på nytt utan klippet.

**Låsordningen är bolagen i id-ordning, personen delat, dealern ensamt, filernas rader i id-ordning och sist kontot.** `lasAnvandning` i `grund/publicering` låser kontot, så den går inte att köra före de andra i en skrivande transaktion. Ytan följer därför fyra steg, och `prov/radera-klipp.test.ts` kör dem:

1. **En läsande transaktion:** `lasKlippscener`, `lasAnvandning` på versionerna och bolagen ur svaret.
2. **En skrivande:** bolagens lås, och sedan `taKlippfiler` eller `taFilmklippfiler`, som tar resten.
3. **`lasKlippscener` och `lasAnvandning` igen.** Står ett bolag i svaret som inte är låst blir det `inaktuell`, och inget skrivs.
4. **Inget spel och ingen `valbar`:** `taBortKlipp` med `raderad`, och `begarRadering` med filerna och versionerna som `friaVersioner`. Annars `taBortKlipp` med `tillbakadragen`, och ingen fil rörs.

Proven som läser databasen körs med `node prov/databas/kor.ts innehall/scener`.
