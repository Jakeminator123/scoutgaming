# Scenytan: förslag

Underlag inför etapp 5. Källor: casino `27cce132d`, games `ef1210e`, scoutgaming `09a3002b`, den nya stommen och de fyra läsarunderlagen i samma mapp (`scenytan-las-*.md`). "Protokollet" och "målbilden" är `nystart/PROTOKOLL.md` och `nystart/MALBILD.md` den 29 december 2026. `BJ/` är `scoutgaming: services/game/games/blackjack/`. **Räknat** betyder att talet är räknat ur casinos eller games egna filer samma dag. Sökvägar utan repo är casinos, utom `granser.json` och `verktyg/`, som är den nya stommens. Inget är byggt eller provat i en webbläsare för det här förslaget. Tre kritiker har läst det. Det som avvisades står sist. Ändrat 30 december efter [studio-och-kort](studio-och-kort.md), [klippmetoden](klippmetoden.md) och [scen-och-bolag](scen-och-bolag.md): panelens val, regel 12, taket för given, filmklippets fält, filmdealerns väg och `kortfoljd.ts`. Ändrat igen samma dag efter ägarens svar och ledarens avgöranden: bolagets val, casinos rörelser till hand 3 och 4, och det låsta.

## 1. Slutsats för ägaren

- **Scenytan är steg 4 i studion.** Du ställer ihop en scen och spelar en runda i den, med samma kod som spelaren sedan möter.
- **Riktiga filmklipp spelas från första versionen.** Du väljer klipp från din dator, som med GLB:n, och de spelas efter kortens logik. Inget laddas upp.
- **Med "korten" menar vi två saker i casino:** lagret som ritar korten under filmen, och reglerna som väljer klipp efter korten som delas. Utökningen är fyra händer per plats, dubbling, försäkring, kort 8 och senare, och en reserv när ett klipp saknas. Saknas något du tänkte på?

| När | Det här får du | Finns att hämta (skattning) |
|---|---|---:|
| Etapp 5 | Du byter bakgrund (även den gröna och studions), bord, sko och slask var för sig, och provar egna. Du klickar kort, byter klipp och ser en hel runda med docka eller film. Du provar egen GLB och egna filmklipp. **Inget sparas än.** | 50 % |
| Etapp 6 | Du sparar, låser och lägger ut scenen, laddar upp en ny filmdealer, och bolaget kan välja dealer, bakgrund och bord ur den till sitt spel. | 15 % |
| Saknas | En filmdealer med klipp till hand 3 och 4. De två byggda rummen och de tre ljusrummen väntar. | – |

- **Tre saker i det du sa ja till ändras.** Trädet får mappen `innehall/filmklipp`, med en egen plats i läsordningen. Databasen får fyra tabeller till. Kontrollen av reglerna får ett förbud till, så att koden bakom *Prova GLB* aldrig når spelaren. Säg nej om du inte vill.
- **Casinos fyra filmdealrar är ojämna.** En har klipp i registret för alla 146 grundsteg, alltså en runda utan delning och försäkring, men ingen hel runda är provad. En har en egen serie för givarna och spelar på webben, men är inte mätt mot kraven. De två andra har 12 och 18 % av grundstegen. Ingen har klipp till hand 3 och 4 eller försäkring.
- **En ny filmdealer kräver ett filmklipp för varje handling som krävs.** Det är 86 i games vid frysningen, och talet räknas om vid nästa intag. Klippen görs i casino som i dag och laddas upp färdiga i studion. Från etapp 6 kan de också beställas i studion ([studio-och-kort](studio-och-kort.md), avsnitt 3). Filmdealern som vi gör av den neutrala dockan ur games är till för prov.
- **Dockan står bättre till.** Dockan och rörelserna kommer ur games, nivå 1 till 3 (ägarens svar 30 december). Casinos 83 rörelser till hand 3 och 4 är gjorda på casinos grunddocka och tas inte in. Om de 69 givarna dit räknas fram med `harled.ts` eller kommer i ett senare rörelsepaket är fråga 13 i målbilden, och hur de 14 delningarna får sin rörelse är inte avgjort. Till dess gäller trappan (avsnitt 4, regel 9).

## 2. Ytan, sedd av utvecklaren
```
+----------------------------------------------------------------------------------------+
| Scen: Utkast 3 (ändrat)            [Ångra]  [Spara utkast]  [Gå till steg 5: lås]      |
+--------------------+------------------------------------------------+------------------+
| DEALER             |                                                | RUNDAN           |
| (x) Docka ( ) Film |                                                | moment 4 av 18   |
| Version    [v]     |                                                | > kort 1, plats 3|
| [Prova GLB]        |                                                |   vila -> sko    |
| [Prova filmklipp]  |     SCENEN                                     |   sko -> plats 3 |
| Bakgrund   [v] [+] |     bakgrund, dealer, bord, kort och marker    | 3 klipp passar:  |
| Bord       [v] [+] |     samma kod som i spelet                     | [Spela] [Förval] |
| Fler val:          |                                                | [Välj bort]      |
|  Sko       [v] [+] |                                                |------------------|
|  Slask     [v] [+] |                                                | krävs    86 av 86|
|  Stol      [v]     |                                                | delning  41 av 41|
|                    |                                                | hand 3-4 83 av 83|
+--------------------+------------------------------------------------+------------------+
| KORTEN   plats 7 6 5 4 3 2 1  x  kort 1-7   hand 1 2 3 4   dealern  titt  dela  samla  |
| [Spela en hel hand]  prov 12  |<  >  >|   ruta 48/132   0,5x 1x   Dator Telefon Enkel  |
+----------------------------------------------------------------------------------------+
```
- **Till vänster väljer du, i mitten ser du, till höger står varför.** Dealern från de tidigare stegen är vald när ytan öppnas. `[+]` betyder *Lägg till*: en egen bild, en färg eller ett utseende.
- **En scen är dealer, bord och bakgrund. Allt annat är förval.** Rörelseschemat visas inte som val förrän det finns två. Sko och slask ligger under *Fler val*. Ljuset står bara på bakgrunden och är inget eget val ([scen-och-bolag](scen-och-bolag.md), regel 1).
- **Högerspalten går att klicka.** Ett moment visar alla klipp som passar, och du väljer förval eller väljer bort. Förlagorna är casinos regivy (`casino: studion/sidor/components/spelet/SpelView.tsx:1205-1209, 1230-1258`) och valen i Klippkartan (`casino: studion/server/film-routes.ts:17-19`).
- **Nedtill klickar du kort.** Rutnätet finns i `casino: scenen/kontrollplatta.ts:119-206` och är fröet till ytan. Adressen minns scen, moment och ruta, som casinos `?stanna=` (`SpelView.tsx:131-138`).

| Det här kan man göra | Finns i casino i dag | Finns att hämta (skattning) | Måste skrivas |
|---|---|---:|---|
| Välja bakgrund | 20 panorama i `scenen/rum.json`, två byggda rum, tre ljusrum, platta bilder. Grönt och studio finns bara i dockeditorn (`dockan/editor/rum.ts:39-81, 113-131`) och klippkartan (`studion/sidor/components/karta/Nodkarta.tsx:14, 54-56`). | 70 % | En lista i stället för fyra vägar. Casinos gröna läge färgar också bordet, så grönt bord blir ett eget val av bord. |
| Välja bord | En form, fyra filtfärger, åtta ytor (`scenen/nycklar.ts:144-148`) | 85 % | Val ur databasen i stället för ur kod |
| Välja sko och slask | Fem utseenden var (`nycklar.ts:155-156`). Det målade syns bara rätt från en kamera (`scenen/sko-och-lada.ts:670-680`). | 80 % | Egna rader i databasen, med de kameror utseendet klarar |
| Lägga till en egen bakgrund, ett bord, en sko eller en slask | En ny bakgrund är en post i en fil i repot. Läsaren hittade ingen uppladdning. | 20 % | Etapp 5: provas i fliken. Etapp 6: sparas i biblioteket med källa och licens. |
| Klicka kort och se vägen | `kontrollplatta.ts:119-206` | 40 % | Hand 2 till 4, delning, dubbling, titt och insamling |
| Byta klipp i ett moment | Klippkartans förval, variant och bort (`studion/sidor/lib/klippval.ts:40-42`) | 50 % | Valet inne i rundan, för film och docka |
| Spela en hel hand med filmklipp | Ordnare, väljare, kortlager, två videoelement (`SpelView.tsx:302-359, 459-640`) | 60 % | Spelaren bryts ut ur sidan (1 292 rader). Reglerna i avsnitt 4. |
| Prova egna filmklipp | Bara ur mappar i repot | 30 % | Läsa klipp, kortspår och klipplista från datorn |
| Spela en hel hand med docka | `studion/server/grundspel.ts:14, 20, 33`, bara grunddockan | 50 % | Bakade rörelser och valfri docka |
| Sätta in en GLB och spela den | Filprov i `dockan/editor/glbprov.ts:5-26`. Ingen yta spelar en egen GLB genom en hel hand. | 40 % | Kontroll av riggen, besked per fall och koppling till rundan |
| Spara utkast, låsa och lägga ut (steg 5) | Utseenden sparas med versionsskydd (`scenen/spara-utseende.ts:51-60`). Låsning finns inte. | 15 % | Sparande i `scenes.draft` med revision, lista och ångra. Låsning enligt målbilden, avsnitt 8. |

**Prova filmklipp.** Du väljer klippen, deras kortspår och en klipplista. En läsare för casinos register ingår (`casino: lagret/filmregister.ts:161-170`), så att klipp som redan finns går att prova. Filerna lämnar aldrig fliken.

**Prova GLB** ger ett av fyra besked:

| Fall | Filen | Det händer |
|---|---|---|
| A | Standardens rigg | Spelar hela handen med standardens rörelser. Knappen *Bygg som docka* leder till steg 2. |
| B | Annan rigg, med egna animationer | Står i scenen och spelar sina animationer. Den delar inte kort. |
| C | Ingen rigg, eller annan rigg utan animationer | Står stilla. Ytan listar lederna som saknas och länkar till steg 2. |
| D | Trasig fil, eller fil som hämtar från en yttre adress | Nekas. Den förra dealern står kvar (`casino: dockan/editor/scen.ts:347-368`). |

- Filen sparas inte och är aldrig ett värde i en scen. Gränsen är 96 MB, som i `casino: studion/webb/modell.mjs:7`. Vid fall A räknas rörelsen i utvecklarens webbläsare. Den koden ligger i `ytor/studio` och når aldrig spelaren (avsnitt 6, regel 7).

## 3. Två slags dealer i samma scen

**Ledarens tolkning håller**, och ägaren har bekräftat den (protokollet, ägarens besked sent 29 december). "Klipp" är här det som spelas: en bakad *rörelse* för dockan eller ett *filmklipp*. Fem preciseringar:
1. **Korten ligger under filmen, inte ovanpå.** Protokollet sa först "ovanpå"; det är rättat. I koden ritas filmen sist, så att handen täcker kortet (`SpelView.tsx:302-359`).
2. **Dockans rörelser bor inte i filen.** GLB:n är kroppen, och rörelserna kommer ur banken.
3. **Film låser mer än dockan.** Kameran och formen på bord, sko och slask är låsta till inspelningen. Utseendet är fritt.
4. **Casino har två filmspelare** med olika regler för skarvar (`SpelView.tsx:459-640` och `scenen/film.ts`). Vi bygger en.
5. **En spärr får inte följa med.** Casino sänker taket till två händer när en filmdealer saknar klipp (`studion/server/spel-routes.ts:311-315, 400`). Då styr filmen reglerna.

| | Gemensamt | Bara docka | Bara film |
|---|---|---|---|
| Händelser, handlingar, ankare, schema, `kravs`, ordnaren, väljaren, bordets koordinater | ja | – | – |
| Korten och markerna | Fyrhörningar i 3D-scenen, en bild med alla valörer | Kortet hålls i handen | Kortet ritas under filmen, efter kortspåret |
| Bakgrund, bord, sko, slask, ljus | ja | Alla former som rörelserna är gjorda för | Bara inspelningens form |
| Kameran | samma grundkamera | Får flyttas inom gränser | Får vridas och zoomas. Att flytta den är ungefärligt (`scenen/film.ts:1-3`). |
| Uppspelaren | samma gränssnitt | Bakade rörelser i three.js | Två videoelement som turas om |
| Så fås full täckning | samma krav | Bakningen gör allt ur schemat | Varje filmklipp måste finnas, filmat eller framräknat ur ett filmat klipp ([klippmetoden](klippmetoden.md), avsnitt 7) |

- **Gränssnittet:** `forbered`, `spela(klipp, {fran, fart, mal, ruta, klart, fel})`, `kort(ruta)`, `avbryt`, `paus`, `stang`. Förlagan har fart, ruta, klart och fel (`casino: studion/entre/giv.mjs:38, 53-58`).
- **`kort(ruta)` svarar alltid med fyra hörn i rummet.** Dockan räknar dem ur kortets läge i rörelsen (`casino: studion/entre/scen.mjs:204-208`). Filmen lägger spårets hörn i filmens plan (`scen.mjs:310-316`). Därför räcker ett kortlager. Formen bestäms med ett prov där båda spelar samma tre moment.
- **Ett sätt att rita.** Casino ritar i dag korten på en duk i 1920 × 1080 som skickas till grafikkortet för varje filmruta (`casino: scenen/scen.ts:215-223, 678-688`), cirka 200 MB i sekunden (räknat). Den vägen följer inte med.
- **Ska en scen kunna byta dealerslag?** Ja i utkastet, nej i en låst version. Utkastet minns båda valen. En låst scenversion har exakt ett dealerslag, och en ny version gäller från nästa runda. Film och docka blandas aldrig i samma runda.
- **Det låsta är fast (ledarens avgörande 30 december).** Det en låst scenversion pekar på ändras aldrig: raderna i dess rörelseschema och i dess bakning, och för film uppsättningen klipp. Ett nytt klipp, en ny variant eller en ny bakad rörelse ger en ny version under huven och en ny scenversion. *Lägg ut* gör det av sig självt, ingen ser versionerna, och spelen följer med vid nästa runda. Att en dealer får fler klipp är alltså inte hindrat. Varianter som slumpas, eller som en regissör utifrån väljer, väljs bland den låsta versionens klipp.
- **Spelbolaget får ingen scenyta.** Det väljer dealer, bakgrund och bord var för sig, med bild, ur scenerna det har tilldelats ([scen-och-bolag](scen-och-bolag.md), regel 3). Vid dealern ser det stillbild, namn, märket *3D* eller *Film* och en eventuell märkning av rättigheten. Till en filmdealer går bara bord i inspelningens form att välja. Dealerslaget byts bara av en utvecklare, genom en ny scenversion. Spelen som använder scenen får då en ny spelversion av sig själva och följer med vid nästa runda, utan att bolaget trycker (regel 4). Ett spel kan därför gå från 3D till film, och märket på kortet visar det.

## 4. Kortens utökade logik

- Kedjan är densamma för film och docka: **händelse → handling → moment mellan ankare → klipp → uppspelare**.
- **När två regler krockar gäller den här ordningen:** 1 läget och bordets tid, 2 inget hål, 3 inget hopp, 4 lika för alla.
- **Regel 1 till 6 är spelets krav.** De bor i speltypens kontrakt, utom kortplatserna, och gäller oavsett dealer. **Regel 7 till 15 är val av klipp.** Det är innehåll och visning, och får ändras utan att spelet ändras.

| Nr | Regel | Löser | Plats i trädet |
|---:|---|---|---|
| 1 | **Utfallet kommer först.** Servern avgör, sparar och sänder. Visningen läser bara. | I dag rullar ett filmfel tillbaka rundan (`BJ/table/coordinator.mjs:147-157`). | `spel/blackjack/spelbord` |
| 2 | **Servern säger allt:** delning, titt, dubbling, försäkring erbjuden och avgjord, och handens nummer. Översättaren räknar fram det ur läget före och efter draget. | Kärnan sänder bara kommandot med drag och fas (`BJ/core.mjs:251-252`). Delning och titt stannar i en intern logg (`BJ/round.mjs:87, 152, 230`), och dubbling och avgjord försäkring står inte ens där. Läget har `splitFrom`, `doubled` och `insured` (`round.mjs:75-78`), så kärnan behöver inte ändras. | `kontrakt/handelser.ts` |
| 3 | **Fyra händer per plats, alltid.** Handen får ett nummer när den skapas, och platsen på bordet följer numret. | Motorn tillåter fyra (`round.mjs:28`), men flyttar händernas ordning vid en delning (`round.mjs:108-109, 229`). Annars hoppar kort som redan ligger. | `kontrakt/{granser,lage}.ts` |
| 4 | **Varje kort har en egen plats, och valören syns.** Kort 8 och senare förskjuts. Delar två grannar läggs raderna tätare, och summan står som siffra vid varje hand. | Kort 8 hamnar på kort 7 (`casino: filmen/spel/spelordnare.ts:79-84`). Grannar krockar, se nedan. | `innehall/bord/matt.ts` |
| 5 | **Handlingarna är en fast lista, med `kravs` och reserv.** | En ny dealer vet exakt vad som krävs. | `kontrakt/handlingar.ts` |
| 6 | **Klippet rättar sig efter bordets tid, aldrig tvärtom.** Ett för långt klipp nekas eller spelas fortare inom en gräns. | Casino har ingen tidsbudget; filmens längd styr allt. | `kontrakt/tider.ts`, kontrollen i innehållsslagen |
| 7 | **En plan, två uppspelare.** Planen räknas i webbläsaren efter serverns svar. | I casino räknas planen i samma fråga som draget (`spel-routes.ts:706-730`). Då kan bilden stoppa spelet. | `spel/blackjack/klient/valj-rorelse.ts` |
| 8 | **Dealern hoppar inte.** Nästa klipp börjar i det ankare och den ankarversion där förra slutade. Hela planen prövas innan hon lämnar vilan, så hon går aldrig till skon för ett kort som saknar klipp. Måste regeln vika tonar hon kort till vilan. | Kostnader och hinder finns i `casino: filmen/spel/vagvaljare.ts:87-95, 135-287`. Casino tonar bara mellan två vilor (`scenen/spellista.ts:136, 139-154`). | `visning/scen3d`, ankarna i `innehall/rorelsescheman` |
| 9 | **Aldrig ett hål.** Trappan: rätt klipp, sedan ett kast med färdig bana till platsen, sist ett kort som tonas fram på sin plats medan dealern vilar. Reserver märks i högerspalten och räknas aldrig som täckning. | I dag hoppas ett saknat klipp över utan tid (`SpelView.tsx:610`). Kast finns i `casino: studion/server/kast.ts:22-34`. | `visning/scen3d` |
| 10 | **Kortet landar på släpprutan.** Till dess följer det handen, sedan ligger det på bordets plats. | Kort som blinkar eller landar snett. | `visning/scen3d`, fältet i klippets format |
| 11 | **Vilan följer fasen.** Bara klipp märkta *lugn* spelas medan någon väljer. | Dealern väntar alltid i samma läge (`spelordnare.ts:295`), och ett klipp väljs bort på sitt namn (`casino: studion/sidor/lib/vilospel.ts:92-93`). | `innehall/rorelsescheman`, `visning/scen3d` |
| 12 | **Lika för alla, för de klipp som krävs.** Under rundan sås varianten ur spelversion, rundans id, sändningens nummer och ordningen i den, aldrig ur ett dolt kort, belopp, saldo eller namn. I vilan sås den ur insatsfönstrets id och en tidslucka på serverns klocka. Väntan vid skon och paus är inte avgjord, och till dess får extra vilor skilja mellan två skärmar. En variant kommer aldrig två gånger i rad i samma sändning. | Ett val efter det dolda kortet skulle avslöja det. | `spel/blackjack/klient` |
| 13 | **Läget vinner över klippet.** Den som kommer sent ser korten på plats direkt och fortsätter vid nästa moment. | Finns inte samlat i casino. | `spel/blackjack/klient` |
| 14 | **Hämta tidigt, ställ fram sent.** Under ett val hämtas det som kan komma: handens nästa kort, vägen till skon, delningen och dealerns vändning. Nästa klipp ställs fram i det bakre elementet. Extra klipp kommer sist, och minnet har ett tak. | Casino förbereder ett enda klipp (`SpelView.tsx:512-523`), och utan det fryser bilden 50 till 220 ms (kommentar, rad 508). Efter ett val är planen tom, och där märks väntan mest. | `visning/scen3d` |
| 15 | **Klockan lägger kortet, inte filmen.** Varje moment har en sluttid. Passeras den ligger kortet på plats, klippet avbryts, och nästa moment börjar från vilan. | I casino är filmens slut det enda slutet, och ett nekat `play()` sväljs (`SpelView.tsx:562, 590`). I strömsparläge kan bordet då bli stående. Entrén har en vakt på tre sekunder (`giv.mjs:51`). | `visning/scen3d` |

**Handlingarna och kraven.** Samma lista mäter film och docka. 86 är talet vid frysningen (71 i nivå 1 och 15 ur nivå 2). Vägen från skon hem till vilan krävs inte sedan 5.1 F15b (30 december); före det var talet 87. De andra antalen är räknade i `games: spel/blackjack/rorelseschema.json`, som har 215 rader. Resten, mest direktvägar till nästa kort, är extra. Alla antal i avsnittet gäller games och casino vid frysningen och räknas om vid nästa intag: nivå 1 till 3 i games är grunden, fler nivåer och klipp är öppet och ägarens att se över (ägarens svar 30 december), och planer och prov räknar mot listan som tas in.

| Handling | Antal | `kravs` | Reserv |
|---|---:|---|---|
| Vila, vägen till skon, kort 1 till 7 till varje plats, dealerns kort, vändning, insamling | 86 | ja | trappan, vid fel under spel |
| Dubblingens kort | 0 egna | nej | samma klipp som ett vanligt tredje kort |
| Delning och kort till hand 2, 3 och 4 | 41 i games, 83 i casino | nej | trappan |
| Försäkring 15, marker 14, peka 7, titta 1 | 37 | nej | ingen gest; korten och markerna visas ändå |

**Fyra händer per plats** (protokollet, ägarens kvalitetskrav). Motorn är klar: högst fyra händer (`round.mjs:28, 178`). Inget filmklipp till hand 3 eller 4 finns i de fyra registren (räknat).

| Del | Läge |
|---|---|
| Kortplatser | Räknade för en spelare i taget: 124 platser, varav 83 för hand 3 och 4 (`casino: standarden/table-live.ts:262, 428-501`). Koden räknar inte grannens delade händer som hinder (rad 435). 28 av de 83 täcker en annan plats egna kort, 19 av dem mer än halva kortet (räknat). |
| Rörelser | Hand 2 finns i games, 41 av 41. Hand 3 och 4 finns i casino, 83 av 83, men på casinos grunddocka (`dockan/rorelser/lyft-grund-{dela,bytet}-p<plats>h<hand>….json`), och de tas inte in (ägarens svar 30 december). De 69 givarna är fråga 13 i målbilden, och hur de 14 delningarna får sin rörelse är inte avgjort. Till dess tar båda trappan. |
| En lucka kvar | Casinos rörelser delar alltid från handen före: hand 3 ur hand 2, hand 4 ur hand 3 (räknat i filernas fält `from`). Motorn kan också dela hand 1 sist (`round.mjs:166, 214-229`). 21 sådana delningar saknar rörelse också i casino och tar trappans sista steg, eftersom kasten bara gäller nya kort. |

**Tiden för öppningsgiven: högst 25 s för ett fullt bord, för en dealer med överlapp** (förslag, skattning), och farten räknas baklänges. Överlapp betyder att nästa kort dras på hemvägen. Det är ett snabbspår och inget krav (ledarens avgörande 30 december). Utan överlapp tar ett fullt bord omkring 34 s (räknat, [klippmetoden](klippmetoden.md) avsnitt 3). Budgeten är start plus antal kort gånger tid per kort (`BJ/table/coordinator.mjs:192`). Filmens medianer behöver då cirka 1,3 gånger farten. Dockan har rörelser som går direkt till nästa kort och ger nio kort på cirka 17 s (`games: spel/blackjack/level-1.ts:30-58`, räknat), alltså omkring 30 s för sexton (skattning). Gester utan kort får ingen egen tid och spelas bara när tiden räcker. Utan taket blir det så här, i sekunder (räknat):

| | 1 plats, 4 kort | 3 platser, 8 kort | 7 platser, 16 kort |
|---|---:|---:|---:|
| Film, medianer: 4,8 s start och 1,75 s per kort (läsarens räkning) | 12 | 19 | 33 |
| Film, längsta givklippet 2,25 s | 14 | 23 | 41 |
| Docka, målbildens regel: 7,5 s start och längsta given 2,93 s (`games: rorelser/bank.json`) | 19 | 31 | 54 |

**Provrundan i studion.** Rutnätet gör händelser direkt i webbläsaren. En hel hand körs i en rutt på studions server, med `karna` och en färdig kortföljd (`round.mjs:70-71, 88-92`). Spärren mot fasta frön i produktion (`scoutgaming: services/game/games/secure-random.mjs:42`) rörs alltså inte. Rutten är `skyddad()`, saknar plånbok och databas och svarar med öppna händelser ur `kontrakt/handelser.ts`. Ett prov kräver att det dolda kortet inte finns i svaret.

## 5. Format och lagring

| Format | I Git | I databasen | I Blob |
|---|---|---|---|
| **Filmklipp** (nytt) | formatet och kontrollen | filmdealerns version, klipp och lista | original (privat), en visningsfil (publikt) |
| **Kortspår** (nytt, hör till filmklippet) | formatet | – | en liten fil per klipp (publikt) |
| **Sko, slask, stol** (egna val) | mått och format | en rad per utseende | lätt GLB och texturer |
| Bakgrund (ändrat) | formatet | slag: färg, studio, panorama eller platta. Färg har ett färgvärde. Studions lampor och golv är kod i `visning/scen3d`. | bild, bara för panorama och platta |
| Scen (ändrat) | formatet | dealerslag: docka eller film. Sko och slask var för sig. | stillbild |

**Ett filmklipp har de här fälten**

| Grupp | Fält |
|---|---|
| Vad | handling, plats, hand, kort, riktning. Stadiet läses ur handlingen och har inget eget fält. |
| Fog och förlaga | startankare och slutankare med version, första och sista rutan, rörelsen med version och dockrutor, och *handbytets ruta* för hela givar |
| Tillkomst | dealer, metod, kvalitet, beställning, tagningen klippet är kapat ur, granskning och *gjord ur*: källklippet och sättet, flyttat kort eller baklänges. Tomt betyder inspelat, eller att källan inte säger hur klippet kom till, som i rörelsepaketet. |
| Kort | släppruta, kortspår med dragnummer och fyra hörn per ruta, aldrig valör |
| Bild | rutor, bildtakt, kamera, `table_shape`, **utsnitt**, sätt för genomskinlighet, generation |
| Spårbarhet | referensmaterial, bearbetning och resultat var för sig, rättighet |

- **Utan rörelse går kortspåret inte att räkna** (`casino: filmen/efterarbete/kortlager.ts:19, 73-76`). Intaget nekar då ett givklipp, om det inte har ett färdigt kortspår med sig.
- **Personen står på dealern, aldrig i ett filnamn eller id.** Casinos register och väljare har personnamn i koden. De får inte följa med.
- **Genomskinlig film: bilden överst och masken under i en vanlig MP4,** som i entrén (`giv.mjs:29-33`). Casinos webbkopior är VP9 med alfakanal. Läsarna fann inget belägg för att en iPhone visar den kanalen.
- **Utsnittet runt dealern avgör om det går.** En hel bild i 1080p med mask blir 1920 × 2160, alltså 16 200 makroblock mot högst 8 704 i H.264 nivå 4.2 (räknat). Taket blir därför 8 704 med masken inräknad, till exempel 1152 × 960 för dealern. Entréns fil är redan beskuren (`giv.mjs:27`) och ligger strax över, på 8 784. En storlek räcker från start.

**Databasen: fyra nya tabeller, från 47 till 51.** Förslaget räknade från 45; grundschemat i etapp 4 slutar med 47. En filmdealer är en rad i `dealers`, som får kolumnen `kind` (docka eller film). Då finns en lista att välja ur, en person per dealer och en väg för radering.

| Tabell | Ägare | Innehåll |
|---|---|---|
| `studio.film_dealer_versions` | `innehall/filmklipp` | dealer, version, `table_shape`, kamera, schema med version, täckning, granskning, låst när. Fast efter låsning, utom granskningen. |
| `studio.film_clips` | `innehall/filmklipp` | ett klipp per rad med fälten ovan, och pekare till filerna. Fast utom rättigheten. Fälten för tillkomst läggs in nu. Köpt film är en metod bland andra, och varje köp kräver ägarens ja (ägarens svar 30 december). |
| `studio.film_dealer_clips` | `innehall/filmklipp` | vilka klipp en version består av: förval, variant eller bortvald, hur ofta en variant slumpas in, beskrivning, stämning, *får styras utifrån* (av från början), *lugn*, ordning. Fast när versionen är låst: då nekas också en ny rad. Ett nytt klipp eller en ny variant ger en ny version av filmdealern och en ny scenversion (krav på databasfil `060`, 5.1 F6). |
| `studio.table_props` | `innehall/bord` | slag (sko, slask, stol), utseende, `table_shape`, vilka kameror det klarar |

**Storlekar.** Mätt: 179 webbkopior i 1080p väger i snitt 0,46 MB, alla från en enda filmdealer. Kortspåren väger 0,01 till 0,06 MB. Resten är skattningar. MP4 med mask räknas till 1,5 till 2,5 gånger webbkopian, tills fem riktiga klipp är kodade.

| Vad spelaren hämtar | Webbkopia, VP9 | MP4 med mask | Docka |
|---|---:|---:|---:|
| En hand, en spelare (15 olika klipp) | 7 MB | 10–17 MB | 1,3 MB med dockan |
| En hand, sju platser (51 olika klipp) | 23 MB | 35–59 MB | 1,9 MB |
| Det som krävs (86 klipp) | 40 MB | 60–100 MB | 2,4 MB |

- **Väntan kostar mer än trafiken.** Vila, vägen till skon och första kortet är 2 till 3,5 MB film. Det tar 2 till 3 s vid 10 Mbit/s och 3 till 6 s vid 5 Mbit/s (skattning). Trafiken kostar några dollar per 1 000 nya spelare (skattning; priset är inte kontrollerat mot en prislista).

## 6. Plats i trädet och i etapperna

**Tillägg i trädet: `innehall/filmklipp/`**, ett nionde innehållsslag med samma inre form som de andra (`format.ts`, `kontroll.ts`, `lagring.ts`, `prov/`, `start/`).
- **Varför:** ett filmklipp är bundet till en dealer, en kamera och en bordsform. Det är varken en neutral rörelse eller en docka. Regel 4 kräver en ägare till tabellerna.
- **Ordning i `innehall/`:** en egen plats 5, efter `dockor` och `rorelsescheman`, eftersom kontrollen läser ankarna. `scener` blir plats 6. Handlingarna skickas in av appen.
- **Filmdealerns väg genom de fem stegen:** i steg 1, i avdelningen *Skapa dealer*, skapar du en filmdealer utan docka: namn, person och samtycke. Steg 2 hoppas över. Klippen läggs in i avdelningen *Studion*. Steg 3 visar täckningen på kartan och låter dig välja klipp, och från etapp 6 beställa dem som saknas. Steg 4 och 5 är desamma som för en docka.

| Befintlig mapp | Får |
|---|---|
| `spel/blackjack` | `kontrakt`: händelser, handlingar, handens nummer, tider. `klient`: händelse till moment, variant, komma ikapp, vilans signal, när valet öppnar. |
| `innehall/rorelsescheman` | ankare och vägar som TypeScript i `standard-1`. `kontroll.ts` räknar täckningen, med handlingar och klipplista som argument. För film räknas handlingarna, inte schemats rörelser. Studion, publiceringen och provet använder samma funktion. |
| `innehall/bord`, `bakgrunder`, `scener` | sko och slask för sig, bakgrundens slag, dealerslag |
| `visning/klippvaljare` | väljaren och trappan, som ett eget paket utan 3D (5.1 PR 6a, inne) |
| `visning/scen3d` | gränssnittet, dockspelaren, filmspelaren, kortlagret, ljudet. Den får signaler, staplar och moment som färdiga listor och läser aldrig `spel`. |
| `ytor/studio` (steg 4) | panelen, rutnätet, regivyn, täckningen, *Prova GLB* med sin egen uppspelare, *Prova filmklipp* |

**Ur casino, fil för fil.** Radantalet är källans.

| Fil i casino | Rader | Dom | Till |
|---|---:|---|---|
| `dockan/rorelseschema.ts`, `rorelsekatalog.json` | 266 och 79 kB | bind om läsaren (läser JSON i dag, rad 1); skriv trädet i TypeScript, eftersom JSON nekas i `innehall/`, med casinos katalog som facit | `innehall/rorelsescheman`, trädet i `blackjack/standard-1` |
| 83 rörelsefiler till hand 3 och 4 | – | tas inte in: de är gjorda på casinos grunddocka (ägarens svar 30 december). De 69 givarna är fråga 13 i målbilden, och delningarnas rörelse är inte avgjord | – |
| `filmen/spel/spelordnare.ts`, `studion/server/spel-routes.ts` | 1 175 | bind om den första, delad i tre och utan gissningar; ur den andra bara ordningen i `planAv` (385-552) | `spel/blackjack/klient` |
| `filmen/spel/{vagvaljare,serieval,viloschema}.ts`, `dockan/kropp/vilval.ts` | 407 | bind om; namntabellen bort, klippen som argument; den sista flyttas | `visning/klippvaljare` (`vagvaljare` och `vilval`, inne) |
| `lagret/filmregister.ts` | 1 200 | hämta bara fälten | `innehall/filmklipp/format.ts` |
| `studion/sidor/lib/{vilospel,spelet,spelmarker}.ts` | 620 | dela: vilans signal (33-38), netto, fas och `oppnarVid` (115-119, 157-174) och `markerPaBordet` (47-64) läser spelets läge; resten blir neutral, och namnregler blir *lugn* | `spel/blackjack/klient`, `visning/scen3d` |
| `studion/sidor/lib/spelbild.ts`, `kortvila.ts`, `spelljud.ts` | 221 | flytta; ny regel för kort 8 och senare | `visning/scen3d` |
| `studion/server/kast.ts` | 35 | bind om till trappans andra steg; banorna räknas vid intaget (`dockan/verktyg/grundkast.ts:18-31`) | `visning/klippvaljare` (`trappa`, inne) |
| `filmen/efterarbete/{kortlager,insamlingslager}.ts`, `studion/server/markerspar.ts` | 545 | bind om; de räknar spår i förväg och läser disken. Ur den första bara takten (52-55), resten startar andra program (30-41). | `innehall/filmklipp` |
| `studion/sidor/components/spelet/SpelView.tsx` | 1 292 | skriv om; bryt ut 302-359 och 459-640 | `visning/scen3d`, `ytor/studio` |
| `scenen/film.ts`, `studion/sidor/lib/spelfilm.ts`, `studion/entre/giv.mjs` | 825 | bind om till en filmspelare | `visning/scen3d` |
| `scenen/spellista.ts`, `geometri.ts` | 562 | bind om den första, utan regler på filnamn (273-308); flytta den andra | `visning/scen3d` |
| `scenen/scen.ts`, `bord.ts`, `rum.ts`, `sko-och-lada.ts` | 2 900 | bind om; fyra bakgrundsvägar blir en | `visning/scen3d`, mått i `innehall/bord` |
| `scenen/nycklar.ts` | 334 | bind om; utgångna val bort | `innehall/scener/format.ts` |
| `scenen/kontrollplatta.ts`, `studion/webb/Scen.tsx`, `studion/sidor/lib/webbscen.ts` | 835 | flytta rutnätet (119-206), skriv om resten; förlaga för panelen | `ytor/studio` |
| `dockan/editor/glbprov.ts`, `rum.ts` | 194 | bind om | `ytor/studio`, `visning/scen3d` |
| `filmen/spel/spelgranskning.ts`, `spelsteg.ts` | 424 | skriv om | `rorelsescheman/kontroll.ts`, prov i `spel/blackjack/prov` |

- **Ny kod: *filma docka*.** Inget verktyg i casino gör en film med mask av dockan. Games har en förlaga: film av dockan utan bakgrund, i ett stort arbetsformat ur webbläsaren (`games: studio/server/film.ts:8-11`). Kodningen till spelarens format är ny. Inspelningen ger vanlig video utan genomskinlighet (`casino: dockan/editor/inspelning.ts:25-27`), och masken görs i Python (`casino: studion/entre/verktyg/giv.py:122-127`). Verktyget ritar dockan utan bakgrund, med hål där kortet syns och med egen skugga, och kodar bild och mask i 24 rutor per sekund. Kortspåret skrivs samtidigt, eftersom kortets läge är känt. Plats: `tjanster/dealerworker/jobb` (Bedömning). I etapp 5 körs det som ett kommando på utvecklarens dator, som bakningen, och i etapp 6 som ett jobb.
- **Följer inte med:** `studion/server/spel-bordet.ts`, `premium.ts` och `adresser.ts`, och friläggningen i `filmen/efterarbete/lagg-pa-bord.ts`.
- **Följer med, i etapp 6:** casinos `kortfoljd.ts`. 6.5 behöver den för att räkna fram kort 2 till 7 ur film (ledarens avgörande 30 december). Den kräver märkta fingertoppar i varje ruta (`kortfoljd.ts:9-11, 58-61`).
- Ur games: `rorelser/rigg/glb.ts` (182) flyttas till `innehall/rigg`, bredvid `leder.json` som den läser (rad 1). `produktion/dealerglb.ts` (95) binds om till en fil per rörelse.

**Etapperna**

| Etapp | Görs | Klart när |
|---|---|---|
| 4 | Händelserna i regel 2 och handens nummer får sin form när översättaren binds om | En delad och dubblad hand ger rätt händelser i provet |
| 5, steg 1 A | **Telefonprov av film**, före all annan filmkod: casinos färdiga fil med mask, två videoelement, bakgrund, bord och kort i 20 s på en iPhone och en enkel Android, lokalt | Filmen syns genomskinlig och flyter. Annars väljs ett annat format. |
| 5, steg 1 B | Ett skal av `ytor/studio` med inloggning. Logiken, båda uppspelarna, kortlagret och ytan utan sparande, med *Prova GLB*, *Prova filmklipp* och *Lägg till* i fliken. De fyra tabellerna och `innehall/filmklipp`. Hand 3 och 4 tar trappan tills fråga 13 i målbilden är besvarad; casinos rörelser dit tas inte in. | Samma kort ger samma moment med docka och film. Rundan går klart med alla klipp borttagna. Spelbordets klient (steg 2) får börja. |
| 5, steg 1 C | *Filma docka*, först på en hel tagning (T1 i [klippmetoden](klippmetoden.md)). Den neutrala filmdealern och en låst filmscen i startinnehållet. Ingen film av en person laddas upp före etapp 6. | Samma hand går med film i spelarens webb |
| 6 | Spara, låsa, *Lägg till* i biblioteket, uppladdning av film, *Bygg som docka*, samtycke och radering för film. Klipp beställs i studion, och en uppladdad tagning kapas vid ankarna. Dealerworkern får rätt att lägga till filmklipp. | En utvecklare lägger ut en scen av varje slag utan att ändra kod |

**Kvalitetsproven och deras plats.** Ingen film får ligga i Git. Logiken provas därför med en påhittad uppspelare och påhittade klipprader, och webbläsarprovet gör en liten film med webbläsarens egen kodare när det körs.

| Prov | Plats | Så kan det falla |
|---|---|---|
| Samma händelser genom båda uppspelarna | `innehall/rorelsescheman/prov`, `visning/scen3d` | En handling som krävs saknar klipp, eller momenten skiljer |
| Sju platser, två grannar delar till fyra, och hand 1 delas sist | `spel/blackjack/prov`, `spel/blackjack/klient` | Ett liggande kort byter plats, eller en valör syns inte |
| Klienten svarar aldrig, svarar fel eller kopplar ner mitt i given | `prov/hand` | Saldo, journal eller kvitto skiljer sig |
| Uppspelaren svarar aldrig, `play()` nekas, eller fliken ligger i bakgrunden | `spel/blackjack/prov` | Ett kort saknas på bordet, eller valet öppnar inte |

**Reglerna i målbilden**
- **Regel 7:** `karna` nekas redan i klientfiler (`granser.json:29-38`). Figurmodellen och spåren till *Prova GLB* får ett eget förbud för `spel/*/klient` och `ytor/webb`. Spåren hämtas genom en `skyddad()` rutt. Klippvalet beror aldrig på ett dolt kort.
- **Regel 8:** spelservern läser varken `visning` eller `innehall`. Den kan bara två tal: `lead_ms` och `card_ms`.
- **Regel 10:** film, kortspår och klipplistor ligger i databasen och Blob. Provet nekar `.mp4` och `.webm` (`verktyg/repo.ts:11-17`). Id:n byggs av handling och ankare.

## 7. Risker

Sannolikhet (S) och påverkan (P) är skattningar från 1 till 5. Listan är sorterad efter S gånger P.

| Nr | Risk | S | P | S×P | Det här dämpar |
|---:|---|---:|---:|---:|---|
| 1 | Film täcker för lite. Av casinos 409 krävda steg gäller 166 hand 3 och 4, 82 hand 2 och 15 försäkring. Av de 146 som är kvar har registren 18, 26, 27 och 146 (räknat, utan den egna serien). | 4 | 4 | 16 | Trappan, *Prova filmklipp* och spärr för publicering under 100 % av det som krävs |
| 2 | Telefonens grafikkort orkar inte docka, skuggor och bakgrund | 3 | 5 | 15 | Prov på riktig telefon. Lägena *telefon* och *enkel*. |
| 3 | Genomskinlig film, eller två filmer samtidigt, fungerar inte på iPhone | 3 | 5 | 15 | Leverans A, före all annan filmkod |
| 4 | Ursprung och rättighet är inte klarlagda, för filmerna och för många rörelser | 3 | 5 | 15 | Bromsar inte bygget (protokollet, rörelser och rättigheter). Fältet är obligatoriskt, `blocked` publiceras aldrig, och rättigheterna bedöms inför skarp publicering. |
| 5 | Filmerna är tunga på mobilnät, 25 till 40 gånger dockans rörelser (skattning) | 4 | 3 | 12 | Utsnitt, hämtning i förväg, det som krävs först |
| 6 | Kort från två grannar som delar täcker varandra | 4 | 3 | 12 | Tätare rader, summan som siffra och ett eget prov |
| 7 | Given känns seg vid fullt bord, eller klippen ser för snabba ut | 4 | 3 | 12 | Taket i avsnitt 4, provat för ögat i ytan |
| 8 | Ytan växer och försenar etapp 5 | 4 | 3 | 12 | Tre leveranser. Klienten väntar bara på B. |
| 9 | Bred film i en stående telefon: dealern blir liten eller beskuren | 4 | 3 | 12 | Ett fast utsnitt runt dealer och egen plats, provat i A |
| 10 | En persons film hamnar i det publika repot eller går inte att radera | 2 | 5 | 10 | Provet för regel 10, person på dealern, radering som omfattar film |
| 11 | Hand 3 och 4 saknar rörelse: casinos tas inte in, givarna är fråga 13 i målbilden, och delningen är inte avgjord | 3 | 3 | 9 | Trappan. Givarna kan räknas fram med `harled.ts` om svaret blir det. |
| 12 | Ny form på bord eller sko, eller klipp av olika generation, gör filmerna felaktiga | 2 | 4 | 8 | `table_shape` på bord, sko, slask och klipp. Kontrollen nekar en blandning. |

## 8. Frågor till ägaren

Ingen av dem stoppar arbetet. Förvalet byggs om du inte svarar.
1. **Får trädet mappen `innehall/filmklipp` med en egen plats i läsordningen, databasen fyra tabeller till och kontrollen ett förbud till?** *Förval: ja.*
2. **Får casinos filmklipp användas?** Du har sagt att rättigheterna inte ska bromsa bygget och bedöms inför skarp publicering. *Förval: ja till att prova dem från din dator i etapp 5, nej till att ladda upp dem före etapp 6, eftersom samtycke och full radering ska finnas först.* Vilken riktig filmdealer vill du ha först?
3. **Vad ska synas när ett klipp saknas?** Din regel i casino är att handen alltid bär kortet, och att det aldrig läggs till rätta av sig självt (`casino: domen/DOMAR.md:151-152`). En reserv går emot den. För film syns det vid delning till hand 3 och 4. *Förval: kortet tonas fram på sin plats medan dealern vilar.* Alternativet är att det glider ut.
4. **Ska sko och slask få annan form, eller bara annat utseende?** *Förval: bara utseende. En ny form flyttar kortplatserna (`casino: standarden/table-live.ts:331-336, 357-362`) och kräver nya rörelser.*

**Ledarens val, tills du säger annat:** en ny scen har docka som förval. En egen GLB går genom steg 2 innan den kan läggas ut, så att den blir lätt och godkänd, och rörelserna bakas sedan i Studion. Ett fullt bord ska delas ut på högst 25 s av en dealer med överlapp.

## 9. Skillnader mot målbilden

Ställena anges med avsnitt och radens första ord, eftersom radnumren flyttar sig när listan förs in. Utan filnamn gäller raden MALBILD.md.

| Ställe | Ändring |
|---|---|
| 2, trädet, och 4, "Inne i `innehall/`" | "Åtta slag" blir "Nio slag". Ny rad: `filmklipp/` – "Filmklipp och kortspår, med släppruta, ursprung och rättighet". "låda" blir "slask". `bakgrunder/` får slag. `scen3d/` får väljaren och de två uppspelarna. Plats 5 blir `filmklipp` och plats 6 `scener`. |
| 3, ordlistan | Ändras: **scen** (får sko och slask), **docka** (bara `dealer_versions`). Nya: **dealer**, **dealerslag**, **filmdealer**, **filmklipp**, **kortspår**, **klipp**, **moment**, **slask** och **tillbehör** (sko, slask, stol). |
| 5, "Bolagets yta" | Bolaget väljer dealer, bakgrund och bord var för sig, med bild. Vid dealern står namn, *3D* eller *Film* och märkning av rättigheten |
| 6, "Scen och spel", "Bord", "Bakgrund" | Välj dealerslag, sko och slask. Färg behöver ingen bild. Nytt stycke, **En ny filmdealer**: samtycke om det är en person, klipp med handling, rörelse och ankare, täckning, granskning. |
| 7, tabellen och rollerna | 47 blir 51, och studions 15 blir 19. Webben läser filmklipp och tillbehör i publicerade scener, aldrig personen. Dealerworkern får lägga till filmklipp. Raderingen av en person omfattar film. |
| 8, formaten och stegen | Nya rader för filmklipp, sko, slask och stol. I steg 1 skapas en filmdealer utan docka (namn, person och samtycke), klippen läggs in i *Studion*, och steg 4 får valen och proven i avsnitt 2. |
| 8, "Nivåerna i standard-1" | Delningen gäller hand 2. Casinos rörelser till hand 3 och 4 tas inte in. De 69 givarna dit är fråga 13, och delningarnas rörelse är inte avgjord. Till dess gäller trappan. |
| 8, "Bordets tider", "Gränser för telefonens docka" | Samma två tal gäller film. Tak för öppningsgiven. Film: högst 8 704 makroblock med masken. |
| 8, "Scenytan (tillägg)" | Ersätts av en länk hit. "Trädet, reglerna, stommen och kärnan ändras inte" blir "Trädet får en mapp. Reglerna får en plats i läsordningen och ett förbud per klient. Kärnan ändras inte." |
| 12, etapp 4 steg 6, "Spelhändelserna" | Översättaren räknar fram delning, titt, dubbling, försäkring och handens nummer. Numret sparas i bordets läge. |
| 10, 12, 13 och 14 | Proven och leveranserna A, B och C i avsnitt 6. Nya risker: filmens täckning, film på iPhone, filmernas vikt, grannar som delar. |
| datamodell.md, `dealers` och `table_designs` | `dealers` får `kind`. I `table_designs` utgår `shoe` och `drawer`. |
| datamodell.md, `backgrounds` | Nya kolumner `kind` och `colour`. En CHECK per slag: färg kräver färgvärde, och bild kräver fil, källa och licens. |
| datamodell.md, `scene_versions` | Nya kolumner `dealer_kind`, `film_dealer_version`, `shoe_id` och `discard_id`. En CHECK kräver exakt ett dealerslag. Nyckeln till filmdealern omfattar version och schema, så att databasen nekar olika scheman. Nycklarna till tillbehören omfattar slaget, så att en sko aldrig kan vara en stol. |
| datamodell.md, nya tabeller och undantag per kolumn | De fyra i avsnitt 5. Granskning på `film_dealer_versions` och rättighet på `film_clips` får ändras. |
| granser.json, `mappar` och `tabeller` | `"innehall/filmklipp": { "far_lasa": ["innehall/bord", "innehall/bakgrunder", "innehall/personer", "innehall/rorelser", "innehall/rigg", "innehall/dockor", "innehall/rorelsescheman"] }`, och fyra tabellrader med ägare enligt avsnitt 5 |
| granser.json, nytt fält | Förbud per klient: `spel/*/klient` och `ytor/webb` når aldrig `innehall/rigg/figur`. Dagens lista gäller alla klientfiler lika (`verktyg/granser.ts:517-530`), så kontrollen byggs ut med ett prov. |
| PROTOKOLL.md | Infört 29 december: beslutet om 3D direkt är märkt som överspelat av ägarens senare besked, och "ett eget lager ovanpå" är ändrat till "ett eget lager under filmen". |

**Osäkert och inte provat**
- Film på en riktig telefon: genomskinlighet, två videoelement samtidigt och strömsparläge.
- Att filma dockan med mask. Ingen har kört det hela vägen.
- Hur mycket den egna serien täcker. Den har sju platser med sju kort var (`casino: studion/server/premium.ts:117-122`).
- Filmdealern som har alla grundsteg är bara räknad i registret. Dess färdiga klippfiler finns inte på den här datorn.
- Tiderna är räknade ur klippens längd, inte uppmätta vid ett bord. `casino: dockan/editor/insamlingsvagen.ts` (219 rader) är inte läst.

## Avvisad kritik

Av 54 fynd är inget avvisat i sin helhet. De här delarna förs inte in:

| Fynd | Avvisad del | Skäl |
|---|---|---|
| ägarkritiken 2 | Meningen "de andra tre täcker 4 till 36 %" | Egen räkning gav ett annat svar: en av dem har klipp i registret för alla 146 grundsteg. Avsnitt 1 har de nya talen. |
| ägarkritiken 11 | Flytta den nya mappen från avsnitt 1 till avsnitt 6 | Ägaren har sagt ja till trädet, så ändringen ska synas först (ägarkritiken 3). Den är kort. |
| kritik-regler 6 | Alternativet att kärnan lämnar ut en händelselista | Kärnan ändras inte (protokollet, ledarens tolkning 29 december). Översättaren räknar händelserna ur läget före och efter. |
| kritik-regler 8 | Fem nya tabeller, alltså 50 | `film_dealers` utgår enligt kritik-regler 11, så det blir fyra och 49. |
| kritik-bygge 2 | Reserv ur en landning högst 5 cm bort | Den kräver ny styrkod och kan vrida kortet upp till 37 grader. Kasten har färdiga banor till 69 av de 83 platserna (`casino: dockan/verktyg/grundkast.ts:18-33`). |
| kritik-bygge 6 | 720p med mask som enda format | Med utsnittet ryms 1152 × 960 för dealern under samma tak, 8 640 av 8 704 makroblock. |
| kritik-bygge 12 | Räkna om de fyra personerna mot de 87 handlingarna nu | Registren följer casinos steg. De 146 grundstegen motsvarar en runda utan delning och försäkring. Omräkningen görs när klippen läses i det nya formatet. |
| kritik-bygge 13 | Tak på 20 s, och ett tredje tal för gester | 20 s kräver 1,6 gånger farten redan med filmens medianer. Gester spelas bara när tiden räcker, så två tal räcker. |
| kritik-bygge 15 | Filmspelaren först i leverans C | Ägaren satte filmklippen främst. Filmspelaren byggs i B, efter telefonprovet i A. |
