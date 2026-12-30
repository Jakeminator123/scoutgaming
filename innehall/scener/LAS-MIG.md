# Scener

En scen är allt som ska synas på bordet: dealern, bordet, bakgrunden, skon, slasken, stolen och en stillbild.

| Dörr | Gör |
|---|---|
| `./format` | Typerna: scenen (`Bordsscen`, `Scendealer`), en scen i en lista (`Scenval`), det ett bolag får välja (`Bolagsval`), `Placering` och `Scenunderlag` |
| `./kontroll` | `provaBordsscen` prövar scenens form. `provaScen` säger om en låst scen får läggas ut. `scenbrister` är bara bristerna. En tom lista betyder godkänt |
| `./lagring` | Läsningarna och skrivningen nedan. Bara för servern |
| `./startscen` | `STARTSCEN`: den första scenens fasta id, version och namn |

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
| `lasPublikScen` | En scenversion, färdig för spelaren |
| `lasScenval` | Scenerna med de id:n du ger, också pensionerade |
| `lasAllaScener` | Alla aktiva scener. **Bara för chefens sidor**: listan säger inget om vilket bolag som har vad |
| `lasBolagsval` | Dealers, bakgrunder och bord ur bolagets tilldelade scener, var för sig |

- **`null` från `lasPublikScen`** betyder att versionen inte finns eller inte går att visa: något som krävs saknas eller har fel form. Visa bordets reservbild, aldrig ett fel med tekniska ord. Saknas bara stillbilden, telefonbilden eller stolen är det fältet tomt och scenen kvar.
- **`lasPublikScen` prövar inte behörighet**, tilldelning, granskning eller status. Ett spel som redan använder scenen fortsätter, också när scenen är återkallad. Den som anropar har redan prövat spelaren.
- **`operatorId` kommer aldrig ur webbläsaren.** Bolagets sidor tar det ur sessionen, och spelets meny ur spelets version.
- `adress` gör en fil till en adress, eller till `null` när den inte får visas. Den som anropar äger den, eftersom det publika lagrets värd bara står i ytans miljö.
- Listorna visar en scens senaste version med en godkänd dealer. En scen utan någon godkänd är inte med. En stillbild behöver ingen godkänd dealer.
- Rättigheten är den sämsta bland rörelserna eller klippen som kan spelas. En dealer med `blocked` är inget val, men scenens bakgrund och bord är kvar.
- En dealer, en bakgrund och ett bord visas en gång. Den scen bolaget fick först gäller, och dess bakgrund och bord är dealerns förval.
- Bilden av en dealer och ett bord är stillbilden ur den första scenen som har en. En scen med en spärrad dealer ger ingen bild, för stillbilden visar dealern. Finns ingen annan är bilden tom.
- **Ingen av läsningarna prövar dealerns status.** En dealer som är `draft` eller `retired` är fortfarande ett val; bara `ready` ska vara det. Villkoret läggs här och i publiceringens dörr i samma leverans, innan ett bolag kan lägga ut ett eget spel.
- **`lasScenval`, `lasAllaScener` och `lasPublikScen` prövar inte rättigheten.** Listorna ger stillbilden också för en spärrad dealer, med märket `blocked`. Listornas bild visas därför aldrig för en spelare.
- En filmdealer vars film är borta, eller vars alla klipp är underkända, är kvar som val. Detsamma gäller en docka vars bakade rörelser är borta. `provaScen` nekar tills vidare alla dockor och filmer.
- Id:n ska ha databasens form. Något annat är ett fel och ger inget tomt svar.
- SQL står bara i `lagring.ts`. `ur-rad.ts` gör raderna till svar och är ingen dörr.
- Scenversionens kolumn `placement` bär `mattversion`, `platsversion` och för en docka `riggversion`. Inget annat därur följer med ut. Stolen behöver en rad i `studio.table_props` med samma fil som scenens.

## Får scenen läggas ut?

1. `lasScenunderlag(tx, sceneId, version, valtBord)` läser raderna, som rollen `webb` eller `studio`. `valtBord` är bordet som bolaget valde, och `null` är scenens eget.
2. `provaScen(underlag, krav)` svarar med `Scenprov`, som `publiceraVersion` tar, och `brister`. `godkand` är sant bara när listan är tom.

- Dealerns slag, rättigheten och bordens form kommer ur raderna, aldrig ur en begäran.
- En okänd scenversion, ett okänt bord och ett id med fel form ger `SakertFel` med koden `saknas` och status 404.
- En del vars fil är raderad är en brist. Det gäller också 3D-filen till bordet som bolaget valde. Den räknas som borta när ingen låst scen visar den, för `webb` ser filer bara genom vyn.
- En del vars fil ligger utanför det publika lagret är en brist: den når aldrig spelaren, och en låst version går inte att rätta. Det gäller alla delar, också stillbilden och det valda bordets 3D-fil.
- En stol vars fil inte hör till något tillbehör är en brist.
- Ett valt bord med en annan form är ingen brist här. Formen står i beviset, och publiceringen avgör.
- Docka och film nekas alltid med en brist, tills täckningen i deras rörelser och klipp prövas. `krav` läses inte för en stillbild, och en stillbild tar inget dealerlås.
- Underlaget bär inte bakgrunden som bolaget valde. Är dess fil raderad märks det inte här.

## Skrivningen

Rollen `studio` skriver. Den som anropar äger transaktionen och rullar tillbaka allt vid ett fel.

| Skrivning | Gör |
|---|---|
| `skapaScen` | En scen utan version. Samma namn en gång till ger `fanns`, ett annat ger `inaktuell` (409) |
| `frysStillbild` | En låst version av slaget stillbild. Samma innehåll en gång till ger `fanns`, annat innehåll ger `inaktuell` |

- `frysStillbild` låser stolens och stillbildens filer, skriver raden, låser scenens alla filer och prövar den sedan, i samma transaktion. En raderad fil ger `saknas` (404), och en scen med en brist ger `ogiltigt` (422). Scenen prövas också när den fanns. Låset läser databasfil `066`, så en tjänst som anropar den har `66` i sitt `kravSchema()`.
- En scen och en begäran att radera en av dess filer går aldrig igenom båda. Den som kommer sist väntar och nekas: begäran med `anvands`, scenen med `saknas`. Fastnar de i varandra avbryter databasen en av dem (`40P01`), och anropet går att göra om. Låset är `lasScenensFiler` i `grund/filer`, och varje ny väg som låser en scen tar det.
- `mattversion` och `platsversion` tas ur `innehall/bord`. Höjs någon av dem är startscenen inte längre samma innehåll: höj då versionen i `startscen.ts`.
- Vem som skapade scenen räknas inte som innehåll.

Proven som läser databasen körs med `node prov/databas/kor.ts innehall/scener`.
