# Förplan 6.1 och 6.2: lägg ut, och kartan blir skrivbar

**[dorrar-6.md](dorrar-6.md) går före den här planen där de skiljer sig.** Där står också läget 30 december och ledarens tjugo avgöranden (avsnitt 2). PR-namnen är gemensamma för de fyra planerna: `6.1-2` syns, `6.1-F2` är ett förarbete.

**Slutsats**

- **Tio synliga PR:er och åtta förarbeten, omkring 11 700 rader med prov (skattat).** Målbildens skattning var 4 000. Skillnaden är krocken när två sparar (KRAV 20), stillbilden, förarbetet före `skyddad`, direktivet, *Lägg till* i biblioteket, och att valen ska överleva ett nytt rörelsepaket.
- **6.1 och 6.2 behöver var sin databasfil.** Den i 6.1 är en kolumn, som minns bolagets eget bord (6.1-F3). Tabellerna för scener, scheman och klipp finns redan (läst).
- **Valen på kartan sparas per dealer i ett eget lager, inte i scenens utkast.** *Lägg ut* fryser lagret till det som scenen pekar på. Ingen ser versionerna.
- **Direktivet hör till klippkortet, valet till klippet.** De ligger i var sin tabell. Byter ägaren alla rörelsefiler står varje direktiv kvar på sitt kort, och valen flyttas över med ett tryck.
- **En spärr räcker:** ett lås per dealer, som *Lägg ut*, publiceringen, raderingen och dealerworkern delar. Det är samma lås i alla fyra planerna och tas alltid efter bolagens och personens lås.
- **Inget köp.** Molnet: två databasfiler och utrullningen av dem kräver ägarens ja.
- **Störst risk:** 6.1 står på nio leveranser i etapp 4 och 5 som inte är inne på `main` (räknat i avsnitt 7). Publiceringen är inne (#1383).

Märkning: *läst* är öppnat av mig på `main` (7aa5d8329) eller i de frysta källorna. *Planerat* står i en plan men inte i kod. *Antaget* är min bedömning. Rader är *mätta* i källan och *skattade* i det nya.

## 1. Vad delen levererar

### Det ägaren kan se och klicka på

| Nr | Klickprov | Leverans |
|---:|---|---|
| 1 | Sätt ihop en scen i steg 4, ge den ett namn och spara. Den ligger i *Dina scener* med bild och läge | 6.1 |
| 2 | Öppna samma scen i två flikar och spara i båda. Den andra får sitt eget och det sparade bredvid varandra och väljer själv | 6.1 |
| 3 | Tryck *Lägg ut* i steg 5, med Scout ifyllt. Spelet ligger i Scouts lobby | 6.1 |
| 4 | Bocka i ett bolag till och tryck igen. Bolaget ser dealern, bakgrunden och bordet bland sina val | 6.1 |
| 5 | Byt bakgrund, tryck *Lägg ut*. Spelen byter vid nästa runda, och bolagets egna val är kvar | 6.1 |
| 6 | Tryck på ett klippkort: godkänn ett nytt klipp, gör en variant till förval, välj bort en annan, ångra | 6.2 |
| 7 | Skriv ett direktiv på ett kort, också på ett som saknar klipp | 6.2 |
| 8 | Dra ett klipp till ett kort som lyser. Ett kort som inte passar säger varför | 6.2 |
| 9 | Radera ett klipp. Används det säger studion vilka spel det gäller, och klippet dras tillbaka i stället | 6.2 |
| 10 | Tryck *Lägg till* i biblioteket: en egen bakgrund med ljus, horisont, källa och licens, eller ett nytt utseende på bordet. Den går att välja i steg 4 | 6.1 |

### Avgöranden

| # | Avgörande | Skäl |
|---:|---|---|
| 1 | **Kartans val ligger i ett eget lager per dealer**, en ändringsbar tabell. `scenes.draft` bär bara scenens val: dealer, bord, bakgrund, sko, slask och stol. Målbildens underlag föreslog `scenes.draft` för allt | Steg 3 kommer före steg 4, så det finns ingen scen att spara i. Två scener med samma dealer ska ha samma karta. En ny schemaversion per klick hade kopierat hela listan |
| 2 | **Ett val på kartan sparas direkt**, med *Ångra*. Ingen *Spara*-knapp i steg 3 | Ett klick kan inte ge ett utkast att tappa. Lagret är ändå inte utlagt förrän *Lägg ut* |
| 3 | **Tomt lager betyder standardlistan.** En rad skapas först när ägaren ändrar något | Inget antal och ingen lista fryses i databasen eller koden |
| 4 | **Valet följer filens avtryck, inte ett id eller filnamn.** Samma avtryck i ett nytt paket: valet följer med. Annars vilar det under *Passar inte längre*, och har kortet fått ett nytt klipp med samma handling, mål och ankare föreslår studion *Flytta över valen*, en knapp för alla. Klippet är ändå *Ny, inte granskad* tills ägaren godkänner det. Ett raderat avtryck kommer inte tillbaka | Rörelserna ska göras om. Då får varken valen försvinna, raderade klipp dyka upp igen eller ägaren behöva göra om allt för hand |
| 5 | ***Lägg ut* skriver bara det som har ändrats.** Lika innehåll ger ingen ny version, bara tilldelningen. Det jämförs mot förra versionens rader, utan ny kolumn | Ett nytt bolag kan få en redan utlagd scen utan att alla spel byter version. Två klick blir ett |
| 6 | **Ändrade val kräver ingen ny bakning.** En ny bakningsversion behövs bara när scenen fått en rörelse som inte är bakad | Vyn över scenens filer tar bara de bakade rörelser som schemat använder (läst) |
| 7 | **Ett ord på knappen: *Radera*.** Används klippet heter samma knapp *Dra tillbaka* | Få val. Ägaren ska inte behöva kunna skillnaden i förväg |
| 8 | ***Används* betyder: ett spel visar det, också pausat, ett bord spelar klart en äldre version, eller en scen som ett bolag kan välja har det i sin senaste version.** Det sista är ett tillägg till ledarens regel | Annars kan bolaget välja en dealer som sedan nekas vid publiceringen |
| 9 | **Scouts spel får scenens namn, förvalt språk och förvald gräns**, och skapas bara om Scout inte redan har ett spel med scenen. Inga fält för det i steg 5. Andra bolag sätter sina egna i *Nytt spel* | Ett val i steg 5: vilka bolag. Målbilden och visningen sade olika. Scout ändrar i bolagets yta |
| 10 | **Ett bolag som redan har scenen är en rad text, ingen bock.** Har chefen tagit bort scenen står bolaget obockat | *Lägg ut* tar aldrig bort en tilldelning. Det gör chefen |
| 11 | **Kräver en ny film en annan bordsform än bolagets valda bord används scenens eget bord**, och steg 5 säger det före trycket | Annars kunde ett enda bolags val stoppa alla andras, och utvecklaren kan inte ändra det. Bolaget får veta det: spelkortet säger *Bordet är bytt för att passa den nya dealern. Välj bord.* (6.1-3). Bolagets eget val sparas kvar (databasfilen i 6.1-F3) och kommer tillbaka när formen passar igen. Godkänt av ledaren 30 december |
| 12 | **Ett avstängt bolags spel följer också med** | Annars hänger ett gammalt klipp kvar tills någon öppnar bolaget |
| 13 | **En pensionerad dealer går inte att välja i nya spel, och inte att lägga ut.** Spel som använder den fortsätter. Villkoret, bara status `ready`, läggs i `lasBolagsval` och i publiceringens dörr före 5.3 PR 3a (ledarens avgörande i [protokollet](../PROTOKOLL.md)). 6.1-2 prövar det för *Lägg ut* | Samma regel som för en återkallad scen. I dag går den att välja (läst) |
| 14 | **En egen scen ligger överst i bolagets val** | Senast tilldelad först. Bara en ändrad sortering |
| 15 | **Raderas förvalet blir den första godkända varianten nytt förval**, och ägaren ser det före trycket. Finns ingen blir kortet ett hål. Krävs handlingen blir scenen *ofullständig* | Kartan får aldrig sluta med noll förval utan att det syns |
| 16 | **Ett filmklipp går bara att dra till ett kort med samma handling och mål.** Dockans klipp kan få en ny handling | Filmklippets handling står fast på klippet (läst). Ett nytt filmklipp ur samma tagning kommer med 6.5 |
| 17 | **Uppladdning av enstaka rörelser ligger inte här** utan i 6.4-2 | Den kräver bakning som jobb |
| 18 | **Ett nytt klipp utan rad i valen visas som *Ny, inte granskad*.** Raden skrivs av studion när ägaren godkänner eller placerar klippet, aldrig av dealerworkern | Dealerworkern får då ingen rätt till valen, och ett avbrutet jobb kan inte ändra kartan |
| 19 | **Ett tillbakadraget klipp tas bort när det blir fritt.** Varje *Lägg ut* och varje *Radera* på kartan prövar dealerns tillbakadragna klipp och begär bort dem som inget spel längre använder, i samma transaktion. Resten står i filtret *Väntar på radering* | Studion ser spelen just då, och dealerworkern gör det aldrig. Direkt efter *Lägg ut* spelar bord ofta klart den gamla versionen, så klippet blir oftast fritt först vid nästa tryck. Därför behövs filtret |
| 20 | **Direktivet ligger på klippkortet, utan avtryck och utan pekare till ett klipp.** En variant kan ha en egen beskrivning och stämning. Tomt betyder kortets | Direktivet ska överleva att alla filer byts. Regissören väljer på stämning, så två varianter på samma kort måste kunna skilja sig |
| 21 | **6.2-1 äger ordningen i kartans högerruta:** ett läge i taget, högst en fylld knapp, resten under *Mer* | Nio PR:er fyller samma spalt. Utan en ägare blir den full (se tabellen i avsnitt 2) |

## 2. Skärmar, jobb och format

| Vad | Förlaga | Ny plats | PR |
|---|---|---|---:|
| *Dina scener*: bild, namn och läge (*Utkast*, *Utlagd*, *Ändrad sedan sist*, *Ofullständig*). *Lägg undan* och *Ta tillbaka* | Ingen lämplig, ritas med `Bildkort` | `ytor/studio/app/(studion)/bibliotek/[slag]/page.tsx`, slaget `scener` först. Studions första sida skrivs bara av 6.7-8 | 6.1-1 |
| Steg 4, överst: namn, *Spara*, *Ångra* | Gamla koden `components/admin/scene-editor.tsx` | `ytor/studio/app/(studion)/4-gra-studio/spara.tsx` | 6.1-1 |
| Steg 4, krocken: mitt och det sparade bredvid varandra | Gamla koden `scene-editor.tsx` och `scene-draft.tsx` | `4-gra-studio/krock.tsx`, regeln i `4-gra-studio/utkast.ts` | 6.1-1 |
| Steg 5: scenens bild, bolagen, *Lägg ut* och kvittot | Visningen `ytor/webb/app/visning/studio/lagg-ut.tsx` | `ytor/studio/app/(studion)/5-lagg-ut/` | 6.1-2 |
| Steg 5, före trycket: vilka spel som byter, och vad som saknas | Ingen, nytt | `5-lagg-ut/foljder.tsx` | 6.1-2 |
| Bolagets sida hos chefen: *Lägg till* bort, *Ta bort* kvar | 5.3 PR 2 (planerat) | `ytor/webb/app/chef/bolag/[bolag]/scener.tsx` | 6.1-3 |
| Stillbild, tagen ur scenen i webbläsaren | Ingen, nytt | `visning/scen3d/stillbild.ts` och `5-lagg-ut/bild.ts` | 6.1-4 |
| Biblioteket: *Lägg till* en bakgrund eller ett bord | 5.1 PR 7 (planerat): *Eget bord* i steg 4, som inte sparas | `ytor/studio/app/(studion)/bibliotek/lagg-till.tsx` | 6.1-5 |
| Kartans högerruta: *Förval*, *Variant*, *Välj bort*, *Ångra* | Casino `studion/sidor/components/karta/Klippen.tsx` | `ytor/studio/app/(studion)/3-rorelser/klippval.tsx` | 6.2-1 |
| Kartans högerruta: *Godkänn* och *Underkänn* på ett nytt klipp | Fälten finns på filmklippet (läst) | `3-rorelser/granska-klipp.tsx`. 6.4, 6.5 och 6.6 använder samma fil | 6.2-1 |
| Kartans högerruta: ordningen, och vilka delar som visas i vilket läge | Visningens `karta.tsx` | `3-rorelser/hogerruta.tsx` och regeln i `hogerruta.ts` | 6.2-1 |
| Samma tre val i steg 4, i *Rundan* | 5.1 PR 6b (planerat) | Samma komponent, ur `ytor/studio/delar/` | 6.2-1 |
| Direktivet: *Så här gör dealern*, *Stämning*, *Hur ofta*. Under *Fler val*: *Lugn*, *Får styras* och slutordet | Målbildens skiss av klippkortet | `3-rorelser/direktiv.tsx` | 6.2-2 |
| Dra ett klipp. Kort som passar lyser. *Flytta till …* gör samma sak med tangentbord | Ingen, nytt | `3-rorelser/dra.tsx`, regeln i `innehall/rorelsescheman/kontroll.ts` | 6.2-3 |
| *Radera* och *Dra tillbaka*, med följderna före trycket | Casino `lagret/radera.ts`, raderna om följder | `3-rorelser/radera.tsx` | 6.2-4 |
| *Passar inte längre*: val vars klipp har bytts ut, och *Flytta över valen* | Ingen, nytt | `3-rorelser/vilande.tsx`. 6.6-2 sätter samma läge på en justering som inte går att räkna om | 6.2-5 |

**Kartans högerruta, ett läge i taget.** Provet räknar fyllda knappar: högst en per läge, med alla delar på plats.

| Läge | Syns direkt | Fylld knapp | Under *Mer* |
|---|---|---|---|
| Hål | Kortets namn och direktivet | *Beställ* (från 6.4-2, annars ingen) | – |
| Nytt klipp | Klippet spelas | *Godkänn*, med *Underkänn* bredvid utan fyllning | *Gör om* |
| Godkänt klipp | *Förval*, *Variant* eller *Välj bort* som ett enda val, och direktivet | Ingen | *Beställ variant*, *Justera*, *Flytta till …*, *Radera* eller *Dra tillbaka* |
| Passar inte längre | Vad som har bytts | *Flytta över valen* | *Radera* |

**Rutter i `ytor/studio/app/api/`.** Alla är `skyddad` med ytan scout, vyn Utvecklare och en `rutt.ts` bredvid.

| Rutt | Rätt | Gör |
|---|---|---|
| `POST scener`, `PUT scener/[scen]` | `innehall.skriva` | Skapar och sparar. 409 bär det senast sparade |
| `POST scener/[scen]/lage` | `innehall.skriva` | Lägger undan och tar tillbaka |
| `POST scener/[scen]/forkontroll` | `scen.tilldela` | Vad som saknas och vilka spel som byter. Skriver inget |
| `POST scener/[scen]/lagg-ut` | `scen.tilldela` | Allt i en transaktion (avsnitt 4) |
| `POST scener/[scen]/stillbild` | `innehall.skriva` | Prövar och sparar bilden före transaktionen |
| `PUT klippval` | `innehall.skriva` | Ett val, ett direktiv eller en flytt. Rutten och lagringen byggs hela i 6.2-F2, så 6.2-1, 6.2-2 och 6.2-3 fyller bara skärmen |
| `POST klippval/forkontroll`, `POST klippval/ta-bort` | `innehall.skriva` | Följderna, och sedan tillbakadragandet eller raderingen |
| `POST klipp/[id]/granska` | `innehall.skriva` | Godkänner eller underkänner ett nytt klipp |
| `POST bibliotek/[slag]` | `innehall.skriva` | Sparar en bakgrund eller ett bord ur en uppladdad fil |

**Jobb: inga.** Dockans bakning är ett kommando tills 6.4-1. 6.2-4 begär bara filen bort. Den tas bort ur lagret av dealerworkerns städning (6.3-F4), som tar varje fil som är begärd bort men inte raderad. 6.3-F4 måste därför gå in samtidigt med eller före 6.2-4.

**Format: inget låst.** Kartan ritar de stadier, ankare, mål och klipp som listan bär. Visningens fasta listor (6 stadier och 4 ankare, läst) får inte följa med. Stämningarna läses ur speltypens kontrakt. Vilken filtyp ett klipp har avgör paketets lista.

## 3. Flyttlistan

**Ingen rad i flyttlistan hör till 6.1 eller 6.2** (läst). De sju raderna under *Etapp 6, steg 3* gäller jobb och kö, alltså 6.4. Närliggande rader:

| Rad eller not | Vart | Sätt |
|---|---|---|
| Tre fall i `studio-admin-api` om arbete före transaktionen (prov, rad 285, 302 och 316) | `grund/konton/prov/`, i 6.1-F2 | Skriv om |
| `runtime-object-lifecycle.mjs` (30 rader, mätt) och `image-signature.mjs` (99, mätt) | Tas i 5.1 PR 3a (planerat). Här används de | – |
| Prövningen av sidskyddet, och bildkontrollens prov | `ytor/studio/prov/` | Skriv om |

**Källor som inte står i listan men används:**

| Källa | Rader (mätt) | Ny fil | Sätt | Rader (skattat) |
|---|---:|---|---|---:|
| Gamla `scene-draft.tsx` | 43 | `4-gra-studio/utkast.ts` | Flytta, med två delar som i dag: *Namn* och *Utseende* | 50 |
| Gamla `scene-editor.tsx` | 210 | `spara.tsx`, `krock.tsx` | Skriv om | 330 |
| Visningens `lagg-ut.tsx`, `scenkort.tsx` och `bockruta.tsx` | 77, 17 och 14 | `5-lagg-ut/` | Flytta och koppla till dörrarna. Exemplet i visningen stryks i samma PR | 350 |
| Casino `Klippen.tsx` | 405 | `klippval.tsx` | Skriv om. Tre regler följer med: ett nytt förval gör det gamla till variant, samma klick igen tar bort valet, och ett nej står i ord under knappen | 260 |
| Casino `film-routes.ts` | 297 | `api/klippval/` | Skriv om. Reglerna följer med, inte filhanteringen | 160 |
| Casino `radera.ts`, bara följderna i ord | cirka 25 av 520 | `radera.tsx` och `foljder.ts` | Skriv om: betald film sägs ut, vad som spelas i stället sägs ut | 200 |
| Casino `Vald.tsx` | 532 | – | Bara bild av layouten. Jag har inte läst den i sin helhet | 0 |

Gamla klippkartans kod raderas, som redan är bestämt. Inget ur den flyttas.

## 4. Databasen

### 6.1: en liten databasfil, *bolagets bord* (6.1-F3). Ledaren delar ut numret

| Behov | Finns (läst) |
|---|---|
| Spara utkast med krock | `studio.scenes.draft` och `revision`. Rollen `studio` får ändra namn, utkast, revision och läge |
| Låsa en scen | `studio.scene_versions`, och spärrarna som håller det låsta fast |
| Scen utan stillbild | Kolumnen får vara tom |
| Tilldela, skapa spel och ny spelversion | Rollen `studio` skriver i `publish` och lägger rader i journalen |
| Journalens ord | Fri text med fast form i databasen. Den slutna listan står i koden |
| Bolagets eget bord när scenens används i stället | **Saknas, och är det enda filen lägger till:** en kolumn i `publish.game_versions`, tom annars. `032` bär bara bordet som visas (läst i #1383). Rollerna `webb` och `studio` får redan läsa och lägga till rader i tabellen, så rättigheterna ändras inte |

### 6.2: en databasfil, *klippval*. Ledaren delar ut numret när PR:en är nästa att merga

| Del | Vad filen gör |
|---|---|
| Ny tabell, *klippkorten* | En rad per dealer och klippkort, när ägaren har skrivit något. **Kortet:** handling, plats, hand, kort, riktning, ankare in och ut. **Direktivet:** beskrivning, stämning och lugn. Inget avtryck och ingen pekare till ett klipp. Revision |
| Ny tabell, *klippvalen* | En rad per klipp som ägaren har tagit ställning till. **Klippet:** en rörelses version eller ett filmklipp, och källans avtryck. **Platsen:** samma fält som kortet, tomma när klippet saknar plats. **Valet:** val, hur ofta, får styras och slutord, och en egen beskrivning och stämning när varianten skiljer sig (tomt betyder kortets). **Läget** *vilande*, som 6.2-5 och 6.6-2 använder. **Slutet:** tillbakadraget och raderat, när och av vem. Revision. Samma gränser som i de frysta tabellerna |
| Unikt villkor | Högst ett förval per dealer och kort, bland det som inte är raderat. Tomma mål räknas som lika |
| Villkor | Ett klipp utan handling måste vara bortvalt. Raderat är slutgiltigt: raden ligger kvar som minne av avtrycket och kan inte väckas |
| `motion_schedule_items` får `calm` | Finns redan för filmens klipp men inte för dockans (läst). Annars tappas *Lugn* när en docka läggs ut |
| `motion_schedule_items.level` blir *minst 1* | I dag 1 till 4 (läst). Nivåerna är öppna, så en femte nivå får inte kräva en databasfil |
| Ny funktion med ägarens rätt | Tar en lista av spel och svarar vilka äldre spelversioner som ett bord eller en öppen runda fortfarande använder. Inget om bord, spelare eller pengar |

**Varför en funktion:** rollen `studio` når inte schemat `play`, och det ska den inte göra (läst). Målbilden avsnitt 7 räknar upp fem funktioner med ägarens rätt, och den här är den femte, *äldre spelversioner i bruk*. Ledaren har sagt ja (30 december): studion får köra den, och svaret är bara spel och version.

**Raderingen:** beskrivningarna är fri text och båda tabellerna pekar på en dealer. Filen lägger därför in dem i raderingens lista och i `erase_person` (6.3-F1).

**Läsare i `granser.json`:** `innehall/filmklipp` (fryser filmdealern) och `innehall/scener` får läsa båda tabellerna. Raderna går in med 6.2-F1.

**Ingen kolumn för läsbara raden.** Den räknas ur fälten varje gång.

### Rättigheter per roll

| Roll | Klippkorten och klippvalen | Funktionen |
|---|---|---|
| `studio` | Läsa, lägga till, ändra valet och slutet. Aldrig ta bort | Köra |
| `dealerworker` | Ingenting. Jobbet bär id:n på det som ska göras | Ingenting. `erase_person` pausar spelen i databasen |
| `webb`, `spelserver`, `lasning` | Ingenting. Spelaren ser bara det frysta | Ingenting |

Rollfilen och matrisen ändras i samma commit, av ledaren.

### Lås

**Ny låsklass: ett lås per dealer. Klass 1 till 9 är upptagna. Ledaren delar ut numret vid merge, och det behövs redan i 5.1 PR 5a.** Låset är ett transaktionslås i koden, ingen databasfil. Ett radlås duger inte: rollerna `webb` och `dealerworker` får inte ändra i dealerns tabell och kan därför inte låsa raden. Samma lås ger nästa nummer på dockans versioner och bakningar (6.3, 6.4, 6.7).

| Vem | Hur |
|---|---|
| *Lägg ut*, varje ändring av klippvalen, dra tillbaka, radera, en ny dockversion eller bakning, `erase_person` | Ensamt |
| Bolagets publicering i webben | Delat. `lasScenunderlag` tar det själv i en skrivande transaktion (`tx.lage` är `'skriv'`), så ingen ny väg kan glömma det |

**Ordning: bolagen i id-ordning, personen, dealern, och sedan raderna i ordningen i `grund/databas/LAS-MIG.md`: schemats rader, bakningar, filmklipp, filmdealerns rader, scenversionen.** Bolaget måste komma först, eftersom `bolagBakom` tar bolagets lås innan rutten hinner göra något annat (läst). Den omvända ordningen hade låst publiceringen och *Lägg ut* mot varandra.

| Alternativ | Varför inte |
|---|---|
| Lås per fil | Hundratals lås per tryck |
| Lås per scen | Missar en scen som just nu får klippet |
| Ett lås för allt | Stoppar alla bolags publicering medan ett klipp raderas |

### Så går *Lägg ut*, i en transaktion

1. Läs scenen och de spel som visar den. Bolagen är de valda, Scout om det är valt, och alla med ett sådant spel.
2. Lås bolagen i id-ordning, sedan dealern ensamt.
3. Läs spelen igen. Har ett nytt bolag tillkommit: rulla tillbaka och svara 409. Sidan försöker en gång till av sig själv.
4. Pröva scenens revision. Någon annan har sparat: 409, och krocken visas. Är dealern pensionerad, eller raderas dess person, nekas trycket.
5. Frys klippvalen: schemat, vid behov bakningen eller filmdealerns version, och sist scenversionen. Inget av det skrivs om innehållet är lika.
6. Läs tillbaka det skrivna och kör `provaScen`. En brist rullar tillbaka allt och visas i ord. Databasens spärrar prövar inte täckningen (läst).
7. Tilldela de valda bolagen.
8. Ge varje spel som visar scenen en ny spelversion.
9. Har Scout inget spel med scenen: skapa, publicera och öppna ett. `sattLage` kräver `spel.lage`, som vyn Utvecklare saknar (läst), så 6.1-F3 låter publiceringen öppna ett nytt spel själv (avsnitt 5).
10. En journalrad för scenen, en per bolag och en per spel.
11. Från 6.2-4: begär bort de tillbakadragna klipp hos dealern som inget spel längre använder.

**Filmens fälla:** en ny version av en filmdealer väntar på granskning, och listorna visar bara godkända (läst). Den som trycker *Lägg ut* godkänner versionen i samma transaktion, men bara när varje klipp och den förra versionen redan är godkända.

**Frysningen:** varje rad får klippets egen beskrivning och stämning, annars kortets.

**En egen kopia av schemat** skapas först när dealern har egna val. Kopian får dealerns id som sitt id, så att alla scener med samma dealer delar den och ingen ny koppling behövs.

## 5. Dörrar

### Det som behövs och redan finns på `main` (läst)

| Paket | Funktion |
|---|---|
| `@scout/grund-konton` | `skyddad`, `provaSida`, och rätterna `innehall.lasa`, `innehall.skriva`, `scen.tilldela`, `spel.skapa` och `spel.publicera` för vyn Utvecklare |
| `@scout/grund-bolag` | `lasBolagEnsam(tx, id)`, `lasBolagen(db, aktor)`, `kravBehorighet(tx, aktor, operatorId \| null, ratt)`, `skrivJournal(tx, rad)` |
| `@scout/grund-filer` | `skapaPubliktLager(val).spara`, `registreraFil(tx, fil)` |
| `innehall/scener` | `lasAllaScener`, `lasBolagsval`, `lasPublikScen` |
| `visning/utseende` | `Bildkort`, `Segment`, `Bekrafta`, `Dialog`, kvittot |

### Det som behövs och är planerat

| Från | Vad | PR |
|---|---|---|
| Etapp 4 steg 5, inne (#1383) | `skapaSpel(tx, aktor, { operatorId, spel, namn, adress: null, requestId })`, `publiceraVersion(tx, aktor, { …, regelprov, scenprov, requestId })`, `tilldelaScen(tx, aktor, { operatorIds, sceneId, requestId })`, `lasTilldelade` | 6.1-F3, 6.1-2 |
| Etapp 4 steg 5 del D, inne (#1383) | Bolagets val av bakgrund och bord i spelversionen (`032`). `Scenprov` bär dealerns slag, formen på scenens bord och formen på bolagets. Dörren prövar slaget mot scenens rad och nekar en film vid ett bord i en annan form. Det som saknas bygger 6.1-F3: att öppna ett nytt spel, och att minnas bolagets eget bord | 6.1-F3, 6.1-2 |
| Etapp 4 steg 6, byggs | `provaRegler({ sprak, forval }): Regelprov`. Bordets rad, utan vilken Scouts spel inte går att spela. Steget byggs i ett, så 6.1-2 väntar på hela | 6.1-2 |
| 5.0 PR 4 | `ytor/studio` med de fem sidorna, sidlistan, skyddet och säkerhetsregeln | 6.1-1 |
| 5.1 PR 3a | Lagringen för bord, bakgrunder och scener, bildkontrollen och pekarna | 6.1-1, 6.1-4 |
| 5.1 PR 3b | Steg 4 med valen i adressen | 6.1-1 |
| 5.1 PR 5a | **Beställt och inskrivet i [planen](../etapp-5/plan-5-1.md):** `innehall/personer/lagring.ts` med `taDealerlas(tx, dealerId, 'ensamt' \| 'delat')`, och att `lasScenunderlag` tar det delade låset i en skrivande transaktion. `lasScenunderlag(tx, sceneId, version, valtBord)` och `provaScen(underlag, { handlingar, tider }): Scenprov & { brister }`, som fyller i dealerns slag och bordens form. Standardlistan och läsbara raden | 6.1-2, 6.2-1 |
| 5.1 PR 5d och 5e | Kartan, läsande, och uppspelningen med grannarna | 6.2-1 |
| 5.1 PR 8 | Den första filmdealern. Utan den provas filmens väg bara med påhittade rader | 6.2-1, 6.2-3 |
| 5.3 PR 2 och 3a | Chefens *Lägg till*, och webbens `publicera.ts` | 6.1-2, 6.1-3 |

### Det som saknas och byggs här

| Paket | Ny dörr | PR |
|---|---|---:|
| `grund/konton` | `skyddad(app, { …, forarbete: (a) => Promise<F> }, gor)`, där `gor` får `a.forarbetat`: arbete efter att behörigheten prövats men före transaktionen. Behörigheten prövas igen i transaktionen. Faller den städas det som förarbetet lade upp. Byggs en gång, här, och används av 6.3 och framåt | 6.1-F2 |
| `grund/publicering` | `lasSpelMedScen(tx, aktor, sceneId)`: spelen, bolagen, läget och bordet som bolaget har valt | 6.1-F3 |
| `grund/publicering` | `foljScenen(tx, aktor, { sceneId, scenprov, bordsformer, requestId })`: en ny spelversion per spel, med bolagets val kvar. `scenprov` kommer ur `provaScen` med scenens eget bord. `bordsformer` ger formen per bord-id: varje spel kan ha sitt eget bord, och `grund/publicering` får inte läsa `studio.table_designs`, så ytan läser formerna ur `innehall/bord`. Passar bolagets bord inte används scenens, och bolagets val sparas bredvid. Funktionen skriver versionen själv, utan `publiceraVersion` och utan provet av nya val ([etapp 4:s plan](../etapp-4/PLAN.md), *Lämnat mellan stegen*). Ett spel som redan använder scenen följer därför med också när den är återkallad, som målbilden säger | 6.1-F3 |
| `grund/publicering` | `publiceraVersion` kan öppna ett spel som aldrig har varit öppet, med rätten `spel.publicera`. Ett pausat spel förblir pausat: det kräver `spel.lage` som i dag | 6.1-F3 |
| `grund/publicering` | `lasAnvandning(tx, aktor, scenversioner)`: vilka spel som använder dem, också pausade och äldre versioner vid ett bord. Eget förarbete, eftersom 6.3-2 behöver den före grinden | 6.2-F3 |
| `grund/filer` | `begarRadering(tx, { ids })`: sätter tiden och inget mer | 6.3-F2 |
| `innehall/scener` | `skapaScen`, `sparaUtkast(tx, { sceneId, namn, utkast, expectedRevision })`, `lasScenposter`, `sattScenlage`, `sparaScenversion(tx, …): { version; ny }` | 6.1-1, 6.1-2 |
| `innehall/personer` | `taDealerlas`, som är inskriven i 5.1 PR 5a. Saknas den vid intaget byggs den här. Låset ligger där för att `rorelsescheman`, `dockor`, `filmklipp`, webben och dealerworkern alla når den mappen (`granser.json`, läst) | 6.1-2 |
| `innehall/rorelsescheman` | `lasKlippval(db, dealerId)`, `sparaKlippval(tx, …)`, `sparaDirektiv(tx, …)`. `frysSchema(tx, …)`: standardlistan i 6.1-2, valen i 6.2-1 | 6.2-F2, 6.1-2, 6.2-1 |
| `innehall/rorelsescheman/kontroll` | `passar(uppgift, kort): readonly Besked[]` och `nyttVal(val, klick)`. Ren kod, samma på sidan och servern. `Klippuppgift` är en neutral typ i `format.ts`: slag, handling, mål, ankare, längd, bordsform, kamera och rättighet | 6.2-F2 |
| `innehall/filmklipp` | `somUppgift(klipp): Klippuppgift`. `rorelsescheman` står före `filmklipp` och får inte läsa det (läst), så rutten hämtar klippet och skickar in uppgiften | 6.2-F2 |
| `innehall/filmklipp` | `frysFilmdealer(tx, …)`. Mappen skapas i 5.1 (planerat) | 6.2-1 |
| `grund/bolag` | **Alla nya journalord i etapp 6, i en PR:** `scene.released`, `game.followed`, `clip.withdrawn`, `clip.removed`, `person.created`, `person.consented`, `person.withdrawn`, `person.erasure_started`, `dealer.received`, `dealer.approved`, `purchase.approved`, `dealer.person_denied`, `dealer.person_linked`, `dealer.retired`, `dealer.removed`, `take.removed` | 6.1-F1 |
| `grund/konton` | `jobb.kopa` i listan över rätter som bara `admin` har | 6.1-F1 |

**Hopsättningen av *Lägg ut* ligger i `ytor/studio/lagg-ut/`**, med en fil per steg från 6.1-2: `spelen.ts`, `frys.ts`, senare `stillbild.ts` (6.1-4) och `frigor.ts` (6.2-4). Då skriver 6.1-4 och 6.2-1 inte i samma fil. `grund` får inte skriva scenversioner och `innehall` får inte publicera, så ytan är det enda stället som når båda (`granser.json`, läst).

**Till 6.4, 6.5 och 6.6:** ett nytt klipp från en beställning, en tagning eller en justering syns som *Ny, inte granskad* tills studion skriver dess rad i samma lager, under samma dealerlås. Regissören får bara det som redan är bestämt: fälten *får styras* och stämning, och att valet av variant är en funktion.

## 6. Prov

**S** = ska ses falla en gång.

### Utan webbläsare

| Vad | Prov |
|---|---|
| Spara | **S** Två sparar på samma revision: den andra får 409 och det sparade. Inget skrivs |
| Krocken | **S** Bara den del som båda har ändrat kräver ett val. Lika ändringar är ingen krock |
| *Lägg ut*, allt eller inget | **S** Ett fel i sista steget lämnar varken version, tilldelning, spel eller journalrad |
| Två klick | **S** Samma begäran två gånger ger en scenversion och ett Scoutspel. Oförändrat innehåll ger ingen ny version |
| Nytt spel öppnas | **S** Vyn Utvecklare publicerar ett nytt spel och det öppnas. Ett pausat spel öppnas aldrig av en publicering, och ingen annan rätt följer med |
| Spelen följer | **S** Öppet, pausat och utkast med version får en ny version. Borttaget får ingen. Språk, gränser, bakgrund och bord är lika före och efter. Ett avstängt bolags spel följer |
| Återkallad scen | **S** Spelet följer med. Ett nytt val nekas |
| Ofullständig | **S** En scen per brist: raderad fil, rörelse utan bakning, krävd handling utan klipp, spärrad rättighet. Beskedet säger kortets namn, aldrig ett id |
| Filmens granskning | **S** En filmdealer med ett ogranskat klipp godkänns inte av *Lägg ut* |
| Låsen | **S** Med två anslutningar mot PostgreSQL 18: radering mot publicering, åt båda hållen. *Lägg ut* mot publicering låser sig inte |
| Klippvalen | **S** Ett nytt förval gör det gamla till variant. Aldrig två förval. En variant bara på samma kort |
| Direktivet | **S** Byt alla avtryck i den påhittade listan: varje direktiv står kvar på sitt kort. En variant med egen stämning fryses med sin egen |
| Nivåerna | **S** En påhittad lista med fler nivåer än i dag går att frysa och läsa tillbaka |
| Högerrutan | **S** Högst en fylld knapp per läge, med alla delar inlagda |
| Bordet byts | **S** Bolagets bord passar inte filmen: scenens används, bolagets val finns kvar, och det kommer tillbaka när formen passar igen |
| Passar | **S** Ett fall per besked: fel ankare, fel ankarversion, för långt, fel mål, annan bordsform eller kamera, spärrad rättighet |
| Radera | **S** Använt av öppet spel, pausat spel, äldre version vid ett bord, eller en valbar scen: dras tillbaka. Annars raderas det. En fil som ett annat klipp delar begärs inte bort. Paketets rörelse rörs aldrig, men en egen rörelse (uppladdad eller justerad) följer med sitt sista klipp. Ett tillbakadraget klipp som blir fritt begärs bort vid nästa *Lägg ut* |
| Nytt paket | **S** Påhittad lista i tre utgåvor: samma avtryck behåller valet, nytt avtryck gör det vilande, raderat avtryck kommer inte tillbaka. *Flytta över valen* föreslår bara ett klipp på samma kort, och det flyttade är fortfarande inte granskat. Provet får inte räkna klipp |
| Roller | **S** `webb` når inte klippvalen. `studio` når inte `play`. Funktionen svarar bara med spel och version |
| Rutter | Varje rutt mot fel vy, utloggad och chef |

### Med webbläsare

**Klickproven ryms inte i dagens två jobb.** Vart och ett har taket 5 minuter, taket får inte höjas, och jobben är redan delade (läst i `ci.test.ts` och `prov/klick/LAS-MIG.md`). 6.1-F5 lägger därför in egna jobb för studion. Budget: högst 30 sekunder per flöde och 200 sekunder per jobb (skattat, mäts i 6.1-F5).

| Vad | PR |
|---|---:|
| Krocken i två flikar: utkastet ligger kvar och valet krävs | 6.1-1 |
| Från steg 4 till Scouts lobby, med bara tangentbord | 6.1-2 |
| *Lägg till* en bakgrund: utan licens går den att spara men inte att lägga ut | 6.1-5 |
| **Hela vägen:** ta emot en docka, gör klar rörelserna, välj på kartan, sätt ihop scenen, lägg ut, bolaget publicerar, personen raderas och spelet pausas. Eget jobb i CI, med provdockan och en påhittad lista med få rörelser | 6.1-F4 |
| Stillbilden är inte svart och har rätt form | 6.1-4 |
| Kartan med alla klipp i listan, i 390 och 1280 punkters bredd | 6.2-1 |
| Dra med mus och pekskärm, och *Flytta till …* med tangentbord | 6.2-3 |
| Steg 5 med tom konsol: säkerhetsregeln för 3D gäller också där | 6.1-4 |
| Ingen text visar ordet version, ett id eller ett filnamn | Alla |

### Bara mot en yttre tjänst

| Vad | Varför |
|---|---|
| Att bilder ur det publika lagret får läsas tillbaka till en stillbild | Beror på lagrets svarshuvuden. Lokalt syns felet inte |
| Att en stillbild sparas och visas i lobbyn | Kräver lagrets nyckel |

### Skyddsprov ur den gamla koden

| Prov (mätt) | Blir |
|---|---|
| `scene-edit.test.mjs`, fem fall (rad 163, 178, 184, 192 och 200, av 329 rader) | Provet av `utkast.ts` |
| `scene-editor-browser.test.mjs` (98) | Klickprovet av krocken, KRAV 20 |
| Tre fall i `studio-admin-api.test.mjs` | Provet av förarbetet i `skyddad` |

KRAV 1 och 13 (en fil är borta först när den inte kan laddas upp igen) hör till 6.3. 6.2 säger aldrig att filen är borta, bara att klippet är raderat ur studion.

## 7. Leveranser i ordning

### Förarbeten som inte syns

| PR | Vad | Väntar på | Rader (skattat) |
|---:|---|---|---:|
| 6.1-F1 | **Ändrat kontrakt:** alla nya journalord i etapp 6, `jobb.kopa` bara för `admin`, och raderna i `granser.json` för dörrarna i 6.1 till 6.4 | – | 250 |
| 6.1-F2 | **Ändrat kontrakt:** förarbete före `skyddad`, med de tre gamla fallen. 6.3-F5 och alla uppladdningar väntar på den | – | 350 |
| 6.1-F3 | **Ändrat kontrakt. Spelen följer scenen:** `lasSpelMedScen` och `foljScenen`, med felkoderna. Det publiceringen byggdes utan (beställning 1 och 12): att öppna ett nytt spel med `spel.publicera`, och databasfilen *bolagets bord* med kolumnen i `publiceraVersion` och `Spelversion`. Två granskare (behörighet) | 6.1-F1. Etapp 4 steg 5 är inne. Nummer vid merge | 850 |
| 6.1-F4 | **Hela vägen:** klickprovet från underlag till utlagt spel, i den minsta versionen, i ett eget jobb. Stryker de sista raderna i `vantar` | 6.1-2, 6.1-F5, 6.2-4, 6.3-4, 6.4-1 | 400 |
| 6.1-F5 | **Klickjobb för studion** i `ci.yml` och `ci.test.ts`, med uppmätt tid. Dealerworkern läggs in i startprogrammet av 6.4-F3 | 5.0 PR 4 | 250 |
| 6.2-F1 | **Ändrat kontrakt:** databasfilen *klippval* med de två tabellerna, `calm`, nivån, funktionen, roller, matris, prov, läsarna och raderna i raderingens lista | 6.3-F1. Nummer vid merge | 600 |
| 6.2-F2 | Klippvalens hela lagring och rutt: val, direktiv och flytt, `passar`, `nyttVal` och `Klippuppgift`, med prov | 6.2-F1, 5.0 PR 4, 5.1 PR 4b och 5a | 650 |
| 6.2-F3 | `lasAnvandning` i `grund/publicering`, på funktionen i 6.2-F1. 6.2-4, 6.3-2 och 6.7-10 använder den | 6.1-F3, 6.2-F1 | 250 |

### Det som syns

| PR | Vad som syns | Väntar på | Samtidigt med | Rader (skattat) |
|---:|---|---|---|---:|
| 6.1-1 | **Spara scenen:** namn, *Ångra*, krocken och *Dina scener* | 6.1-F5, 5.0 PR 4, 5.1 PR 3a och 3b | Övriga förarbeten | 1 200 |
| 6.1-2 | **Lägg ut:** steg 5, Scouts spel öppnas, andra bolag får scenen, spelen byter vid nästa runda | 6.1-1, 6.1-F3, 5.1 PR 5a, 5.3 PR 3a, hela etapp 4 steg 6 | 6.2-F1 | 1 400 |
| 6.1-3 | **Chefens *Lägg till* är borta.** *Ta bort* är kvar. **Bolagets spelkort säger när bordet är bytt** för att passa en ny dealer | 6.1-2, 5.3 PR 1 och 2 | 6.1-4, 6.2-1 | 250 |
| 6.1-4 | **Riktiga bilder på scenerna** i studion, lobbyn och *Nytt spel*. Säkerhetsregeln för 3D på `5-lagg-ut` | 6.1-2, 6.1-F2 | 6.1-3, 6.2-1 (egen fil i `lagg-ut/`) | 500 |
| 6.1-5 | **Lägg till en bakgrund eller ett bord** i biblioteket | 6.1-1, 6.3-F5, 5.1 PR 7 | 6.1-2 till 6.1-4 | 500 |
| 6.2-1 | **Förval, variant, välj bort och ångra** på kartan och i steg 4. *Godkänn* och *Underkänn* på ett nytt klipp. *Lägg ut* tar med valen. Högerrutans ordning | 6.1-2, 6.2-F2, 5.1 PR 5d | 6.1-3 till 6.1-5 | 1 100 |
| – | *Ägarens titt: han öppnar kartan och studions första sida på telefon och dator. "Snyggt nog? Vad är fulast?"* | 6.2-1, 6.7-8 | Bygget fortsätter under tiden | – |
| 6.2-2 | **Direktivet** på varje kort, också på hål | 6.2-1 | 6.2-4 | 600 |
| 6.2-3 | **Dra ett klipp** till sitt kort, med besked | 6.2-1 | 6.2-2, 6.2-4 | 750 |
| 6.2-4 | **Radera och dra tillbaka**, med spelen och följderna, och filtret *Väntar på radering* | 6.2-1, 6.2-F3, 6.3-F2, 6.3-F4 | 6.2-2, 6.2-3 | 1 150 |
| 6.2-5 | **Valen följer med ett nytt paket.** *Passar inte längre* och *Flytta över valen* | 6.2-4, 5.1 F14 | 6.2-3 | 650 |

| Summa (räknat ur skattningarna) | Rader |
|---|---:|
| Förarbeten, åtta (6.1: 2 100, 6.2: 1 500) | 3 600 |
| 6.1, fem | 3 850 |
| 6.2, fem | 4 250 |
| Allt | 11 700 |

- **Längsta kedjan:** 5.1 PR 5a → 5.3 PR 3a → 6.1-2 → 6.2-1 → 6.2-4 → 6.2-5.
- **Inget nytt beroende.** Att dra går med webbläsarens egna pekhändelser. Visar sig ett bibliotek behövas går det in för sig före 6.2-3.
- **Så krockar de inte:** 6.2-F2 har byggt lagringen och rutten hela, och 6.2-1 delar högerrutan i en fil per del. 6.2-2, 6.2-3 och 6.2-4 fyller var sin, och 6.4-2 och 6.6-1 lägger till var sin.
- **Kan strykas utan att delen faller, i ordning:** dra med mus (6.2-3 blir bara *Flytta till …*, omkring 400 rader mindre), 6.1-4, 6.1-5, och *Fler val* i 6.2-2. **Det ägaren själv har bett om stryks bara av honom**, i alla fyra planerna: radera, direktiv, punktbeställning, variant, en snygg yta och att bygga en dealer, också ur bilder, film och kamera.
- **6.2-5 får inte strykas** om ett nytt rörelsepaket är på väg.

## 8. Pengar och moln

| Vad | När | Belopp | Ägarens ja |
|---|---|---|---|
| Köpt film, bild eller modell | Aldrig i den här delen | 0 krediter | – |
| Databasfilen *klippval* körs i molnets databas | När 6.2-F1 rullas ut, före 6.2-1 | 0 | Nej, ledaren kör den och säger till efteråt (ägaren 31 december) |
| Databasfilen *bolagets bord* körs i molnets databas | När 6.1-F3 rullas ut, före 6.1-2 | 0 | **Ja** |
| Studions första riktiga skrivningar i molnets databas | När 6.1-1 mergas, om studion är utrullad | 0 | **Ja, om det inte täcks av ja:et till studions projekt** (antaget att det finns) |
| Studions nyckel till det publika lagret | Före 6.1-4 | 0 | **Ja**, en ny inställning i molnet |
| Stillbilder i lagret | Från 6.1-4 | Under 1 USD i månaden (skattat: 200 bilder à 0,3 MB) | Nej, ryms i ja:et till lagren |
| Radering av filer i lagret | Inte här. 6.3 | – | Tas i 6.3 |

GPU-workern och läppsynkkedjan rörs inte av någon leverans här.

## 9. Risker, och det som lämnas

S är sannolikhet och P påverkan, 1 till 5 (skattat).

| # | Risk | S | P | Vad planen gör |
|---:|---|---:|---:|---|
| 1 | Etapp 4 och 5 blir sena. 6.1-2 väntar på fem saker | 4 | 4 | 6.1-1, 6.1-F1, 6.1-F2, 6.1-F3 och 6.2-F1 kan byggas före |
| 2 | Ett klipp raderas medan ett spel börjar använda det | 2 | 5 | Dealerlåset, prövat åt båda hållen med två anslutningar |
| 3 | En kommande väg till publicering glömmer det delade låset | 2 | 4 | `lasScenunderlag` tar det själv i en skrivande transaktion |
| 4 | *Lägg ut* byter alla bolags spel till något fult eller trasigt | 3 | 4 | `provaScen` före, en lista över spelen före trycket. Att lägga ut igen med det förra utseendet är vägen tillbaka |
| 5 | Ett nytt rörelsepaket gör de flesta val vilande | 4 | 2 | *Flytta över valen* i 6.2-5, som ingår i minsta versionen. Direktivet ligger i en egen tabell på kortet, utan avtryck, och överlever alltid |
| 6 | Kartan blir svår att överblicka | 3 | 3 | Filtret *Det som krävs* är förvalt. Prov med hela listan |
| 7 | Stillbilden blir svart eller nekas av webbläsaren | 3 | 2 | Scenen går att lägga ut utan bild. Egen PR |
| 8 | Funktionen med ägarens rätt läcker mer än den ska | 1 | 5 | Svarar bara med spel och version. Eget prov |
| 9 | *Lägg ut* håller låsen länge när många spel visar scenen | 2 | 3 | Raderna skrivs i en sats per tabell. Tiden mäts i 6.1-2 med 50 påhittade spel |
| 10 | Skattningen är för låg | 3 | 2 | Målbildens tal var mindre än hälften. 6.1-2 delas vid 1 500 rader: förkontrollen går först. *(Ersatt 31 december: se [protokollet](../PROTOKOLL.md), Beslut, nummer 13 från den kvällen.)* |

### Avvikelser

En rad som inte är avgjord för sig är planens förval och byggs så, om ledaren inte säger annat.

| Avvikelse | Från | Läge |
|---|---|---|
| Kartans val i en egen tabell, inte i `scenes.draft` | Förslaget i [studio-och-kort](../malbild/studio-och-kort.md) | Inte avgjord för sig |
| En valbar scen räknas som användning, inte bara ett spel | Ledarens tidigare regel 30 december | Inte avgjord för sig |
| Bolagets bord byts till scenens när filmen kräver en annan form. Bolaget ser det, och valet sparas | *Bolagets val följer med oförändrade* | **Godkänd** (avgörande 7) |
| Inga fält för namn, språk och gräns i steg 5 | Raden i förplan 5.0 | Inte avgjord för sig |
| `skyddad` med förarbete flyttas från 6.3 till 6.1 | Förplan 5.1 | Inte avgjord för sig |
| En funktion till med ägarens rätt, *äldre spelversioner i bruk* | Listan i målbilden avsnitt 7 | **Godkänd** (avgörande 2) |

### Lämnas

| Vad | Till |
|---|---|
| Filen tas bort ur lagret | 6.3-F4 |
| Beställa ett klipp från kortet och ladda upp en rörelse. Bakning som jobb | 6.4-2. 6.4-1 |
| Ett nytt filmklipp ur en tagning | 6.5 |
| Justera en rörelse | 6.6 |
| *Radera tagningen*, alltså originalfilmen | 6.5-2 |
| Egna tider per scen, bolagets egen dealer, regissörens dörr och minne, varianter vid en händelse | Efter etapp 6 |
