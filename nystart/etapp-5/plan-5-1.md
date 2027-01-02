# Förplan 5.1: format, scen i 3D och scenytan

**Slutsats:** sexton PR:er och tjugoen små förarbeten tar delen från ett tomt bord till en hel hand, med docka och med film, i samma scen, och till kartan över klippen i studions steg 3. Bordet, dealern och korten behöver varken inloggning, databas eller etapp 4 och kan börja direkt. Utvecklaren ser scenen på en sida, `/studio/4-gra-studio`, och valen följer med i adressen. Spelarens bord väntar inte på delen, eftersom förplan 5.2 bygger ett platt bord först. Filmformatet fungerar på dator (mätt). En riktig telefon återstår, innan filmkoden skrivs.

> **[dorrar-5.md](dorrar-5.md) gäller före den här planen.** Texten är rättad mot de tre andra förplanerna i etapp 5 och mot etapp 4:s `dorrar.md`, som den såg ut 29 december 2026 klockan 21.44.

| Tre saker att veta | |
|---|---|
| Beställt av etapp 4 och inlagt i dess förplaner | Händelser för delning, dubbling, titt och försäkring, och ett fast nummer per hand (steg 6). Slaget `filmklipp` och en publik adress för filer (steg 5). Värdet `public` i `studio.assets.store` (steg 1) |
| Bordets tider är räknade (5.1 F8, inne) | En giv till sju platser tar 44,7 s med 4,7 s väntan och 2,5 s per kort. Rörelsernas egen tid är 33,9 s. Med överlapp är det 31,9 s och 24,2 s (räknat). Med provtalen var det 52 s. Tabellen står sist i avsnitt 6 |
| Har ägarens ja (29 december) | Ett privat och ett publikt fillager i molnet, och paketet `@vercel/blob`. De skapas när en leverans behöver dem, och ledaren säger till då. Till dess läser samma dörr ur en lokal mapp |

Läget står i avsnitt 6: det som är märkt *inne* ligger på `main` (30 december), och det som är märkt *byggs* är påbörjat. Inget annat är byggt eller kört i repot. Tal är **mätta**, **räknade** (ur filerna) eller **skattade**. Källor: casino, games (den frysta kopian på `4819a13`), facit (gamla koden på `09a3002b`) och stommen. Bytet till den nyare kopian av games är ledarens tolkning av ägarens ord och står som fråga 8 i målbildens avsnitt 14. Vissa källfiler har personnamn i filnamnet; de skrivs om här och får nya namn. Rättad efter tre granskningar och efter filmprovet 29 december; `slut-5.json` säger vad som ändrades och varför. Ändrad 30 december efter tre underlag: [studion och korten](../malbild/studio-och-kort.md), [klippmetoden](../malbild/klippmetoden.md) och underlaget om scen och bolag, och samma dag efter ägarens svar och ledarens avgöranden.

**Antalen är inte låsta.** Nivå 1 till 3 i games är grunden (ägarens svar 30 december). Fler nivåer och klipp är öppet, och ägaren ser över vilka de blir och hur de sätts samman. Tal som 87 klipp som krävs (86 sedan 5.1 F15b, där vägen från skon inte krävs), 69 handlingar, 72 klippkort, 183 eller 189 klipp, 215 spår och 124 kortplatser gäller games vid frysningen och räknas om vid nästa intag. Planer och prov räknar mot den intagna listan, som sedan 30 december är rörelsepaketets (F14), aldrig mot ett utskrivet tal.

**Rörelsepaketet (30 december).** Ägaren har lämnat nivå 1 till 3 som ett paket: filmer, skarvposer och rörelsespår. Det är intaget med ett kommando i `innehall/rorelser` (F14, inne), och i Git ligger bara en lista och ett kvitto. Underlaget är [rorelsepaketet.md](rorelsepaketet.md), och avsnitt 6 bär de nya leveranserna. Säger en rad i den här planen ändå annat om rörelsernas källa gäller underlagets avsnitt 4.

**Namntvätt före första committen.** Repot är publikt och historiken skrivs inte om. Games figurmodell har ett verkligt förnamn på 27 rader i 5 filer, och casinos förlagor har samma sak i `sko-och-lada.ts`, `rum.json` och `scen.mjs` (mätt). I F5, F9, F10, F13, 1, 2, 3a, 3b och 5a gäller därför samma ordning:

1. Tvätta kommentarer, prov, id:n och licenstexter innan den första committen.
2. Kör ledarens lokala namnlista, som ligger utanför Git, mot hela ändringen **och mot de bakade filerna**. 8 av 72 bakade klipp bär ett namn i sitt id (mätt i sidoprovet). Kravet är noll träffar.
3. Granskaren skriver i PR:en att det är gjort. Ingen maskin i repot kan pröva det, eftersom listan själv vore en läcka.

Ur `rum.json` följer bara bildens källa, licens, ljus och horisont med, aldrig leverantörens uppdragsnummer (`task`, `filmTask`).

## 1. Vad delen levererar, och vad ägaren kan se och klicka på

| Efter PR | Syns var | Det går att klicka på |
|---:|---|---|
| 1 | Provsidan, på datorn eller på telefonen i samma nät | Bordet i 3D. Byt filt. Välj bakgrund: **Grön**, **Studio** eller en egen färg |
| 2 | Provsidan | Den neutrala dealern står vid bordet. Välj en rörelse, spela, pausa, stega. Byt Dator, Telefon, Enkel |
| 2b | Provsidan | Kort som ligger, vänds och samlas in |
| 3b | `/studio/4-gra-studio` | Samma bord i studion. Välj bakgrund och bord. Sko och slask ligger under *Fler val*. Casinos alla rum finns, åtta visas och resten under *Visa alla*. *Lägg till* en egen bild eller färg. Skicka länken, och den andre ser samma scen |
| 4b | Samma sida | Välj *Film*. *Prova egna filmklipp* från datorn, och se dem dela kort över bordet |
| 5a | Bolagets yta | Tre färdiga scener med olika rum och filt. Ur dem väljer bolaget dealer, bakgrund och bord för ett spel |
| 5b, 5c | Studions steg 4 | Klicka ett kort, och dealern delar det. Se vad som saknas. Efter 5c också hand 3 och 4 |
| 5d | `/studio/3-rorelser` | **Kartan** över klippen: rundans stadier, ett rutnät med plats gånger kort, hål som syns, och en ruta till höger för det valda klippkortet. Bara läsning |
| 5e | Samma sida | Spela det valda klippet och dess grannar på kartan, med dockan |
| 6a, 6b | Studions steg 4 | *Spela en hel hand*, med docka eller film. Klicka ett moment och byt klipp. Lyssna |
| 7 | Samma sida | *Prova egen docka*. Ett besked i klartext om filen duger. Eget bord, sko eller slask |
| 8 | Samma sida, och spelarens bord | Samma hand med en neutral filmdealer |

**Provsidan** ligger i `prov/klick`, utanför lagren. Den startas med ett kommando, byggs aldrig av Vercel och följer inte med till spelaren. Med `--telefon` går den att öppna från en telefon i samma nät. Den finns för att PR 1 och 2 annars skulle vänta på inloggning och databas utan skäl. Den ligger inte på webben, eftersom dockans 3D-fil inte får ligga i Git och det publika fillagret är inte skapat än (ägarens ja finns, 29 december).

**Bilder i varje PR** är artefakter från CI-jobbet, inklistrade i beskrivningen. En `.png` i Git fälls av `verktyg/repo.ts`.

**Avgöranden**

| # | Val | Skäl |
|---:|---|---|
| 1 | Studions app, inloggning och femstegslista byggs av 5.0 (PR 4). Den här delen lägger in sidan för steg 4 och dess rutter | En ägare per fil. `scenytan.md` räknade skalet hit |
| 2 | Bordet blir **en** lätt 3D-fil, inte casinos bord som ritas av 998 rader kod | En väg i stället för två. Bara filtens färg och tryck hämtas ur `scenen/bord.ts`. Avviker från `scenytan.md` |
| 3 | `visning/scen3d` läser varken `spel` eller `visning/utseende`. Färger skickas in | Ingen ny syskonregel i `granser.json` |
| 4 | Databasändringen är en ny fil, `060`, inte en ändrad grundfil | Steg 1 låter grundfilen skrivas om till etapp 7, men då måste varje databas läggas in på nytt, också den i molnet. Steg 3 till 7 har numren 010 till 059, och steg 8 tar numren efter `040`. Ledaren delar ut numret |
| 5 | Provrundan räknas på servern i `spel/blackjack/spelbord/provhand.ts` | `karna` är stängd för andra paket, och det dolda kortet får inte nå webbläsaren ens i studion |
| 6 | Verktygen körs som kommandon på utvecklarens dator i etapp 5 | De blir jobb i etapp 6. Koden ligger redan på rätt plats |
| 7 | Täckning visas i **handlingar**, inte i klipp, och provet spelar hela rundor | Att räkna handlingar visar inte att dealern hoppar mellan två klipp. Antalet skrivs aldrig ut i koden: provet räknar mot den intagna listan. Vid frysningen var de 87 klipp som krävdes omkring 69 handlingar, eller 72 klippkort, beroende på hur vilorna räknas (räknat). Sedan 5.1 F15b krävs inte vägen från skon, så alla tre talen är ett lägre |
| 8 | `cn` och `postcss` görs av 5.0 | 5.0 tar båda raderna |
| 9 | *Grön* och *Studio* är egna val och ligger först i listan. Alla 20 panorama i casino och de två byggda rummen tas in; åtta visas, resten under *Visa alla* | Ägaren bad om den gröna, studion och alla andra. Alla 20 har källa och licens i registret: 11 är fria (CC0) och 9 egna (räknat) |
| 10 | Fyra filtar, ett grönt bord, två skor, två slaskar. Sko och slask ligger under *Fler val*. Stolen och rörelseschemat är inga valrader förrän det finns två. Ljuset står bara på bakgrunden: scenversionen har ingen egen kolumn för ljus | Casino har fem skor och fem slaskar, men de målade syns rätt bara från en kamera. Ett val med ett svar är inget val. En scen är ett färdigt paket av dealer, bord och bakgrund, och allt annat är förval (regel 1 om scen och bolag, 30 december) |
| 11 | Valen ligger i adressen: dealerslag, bakgrund, bord, sko, slask och moment | En omladdning och en skickad länk ger samma scen, utan databas. Egna filer följer inte med, och sidan säger det |
| 12 | Startinnehållet läses in av dealerworkern med bara rollen `studio`. Konton, tilldelning och publicering görs av ett eget demokommando i `prov/klick` (5.2 PR 2b) | Dealerworkern ska enligt målbilden aldrig se konton, pengar eller spel, och koden följer med i containern i etapp 6 |
| 13 | Kartan bor i studions steg 3 och är samma för docka och film. I etapp 5 läser den bara | Ägaren bad om kort med stadium, ankare och en läsbar rad. Att välja förval, välja bort, dra klipp, radera och beställa kommer i etapp 6 |
| 14 | Varje kort går från skon till skon, en **hel giv**. I rörelsepaketet är den en kedja av upp till tre segment, inte ett klipp. Överlapp är ett snabbspår och inget krav | Spelservern ger ett kort i taget när spelaren tar kort. Då får inget nytt kort ligga i handen medan dealern väntar (klippmetoden, avsnitt 3) |
| 15 | Stadiet är en egenskap hos handlingen i `kontrakt/handlingar.ts`, ingen egen kolumn | Då kan handlingen och stadiet aldrig säga olika |
| 16 | Den läsbara raden skrivs `<STADIUM> <ingångsankare>-<placering>-<utgångsankare>[-<ord>]`. Den byggs alltid ur klippets fält, skrivs aldrig för hand och är ett namn för människor, aldrig en nyckel | Ägaren lät ledaren bestämma skrivsättet (30 december). Två vilor kan få samma rad, och skrivsättet går att ändra utan att klippen rörs |

## 2. Skärmar och format

### Skärmen `/studio/4-gra-studio`

En sida, sju platser. Varje del är en egen fil, så att två PR:er inte skriver i samma. PR 3b lägger alla sju, de fem sista tomma. **Synligt från början:** dealer, bakgrund, bord och en stor knapp, *Spela en hel hand*. Sko och slask ligger under *Fler val*. Allt annat ligger hopfällt under *Visa mer*.

| Del | Det man ser | Synlig | Förlaga | Ny fil under `ytor/studio/app/(studion)/4-gra-studio/` | PR |
|---|---|---|---|---|---:|
| Vänster: välj | Docka eller Film, bakgrund och bord. Under *Fler val*: sko och slask. Allt förvalt. *Lägg till* vid bakgrund och bord | Ja | casino `scenen/nycklar.ts:144-156` | `valj.tsx`, `lagg-till.tsx` | 3b |
| Mitten: scenen | Samma kod som i spelet. Dator, Telefon, Enkel | Ja | casino `studion/webb/Scen.tsx` | `scen.tsx` | 3b |
| Nederst: spela | *Spela en hel hand*. Under *Visa mer*: tolv färdiga händer, stega, halv fart | Knappen | casino `studion/sidor/components/spelet/SpelView.tsx` | `spela.tsx` | 6b |
| Nederst: korten | Plats 7 till 1, kort 1 till 7, hand 1 till 4, dealerns kort, titta, dela, samla. En ruta visar alla vägar som listan har, till exempel hel giv och överlapp | Visa mer | casino `scenen/kontrollplatta.ts:119-206` | `korten.tsx` | 5b |
| Höger: rundan | Moment för moment, klippen som passar, *Förval* och *Välj bort*. Det som saknas under | Visa mer | casino `SpelView.tsx:1205-1258` | `rundan.tsx`, `tackning.tsx` | 6b, 5b |
| Ruta: egna filmklipp | Välj filer. Listan säger vad varje klipp är. Vad som saknas kommer med 5b | Knapp | casino `lagret/filmregister.ts:161-170` | `prova-film.tsx` | 4b |
| Ruta: egen docka | Ett av fem besked | Knapp | casino `dockan/editor/glbprov.ts` | `prova-docka.tsx` | 7 |

- **Dealerslagen** står i en lista, `dealerslag.ts`, som 3b skapar med *Docka*. PR 4b lägger till *Film* i en egen fil och når scenen bara genom listan. `scen.tsx` ägs av 5b efter 3b.
- **Adressen** bär valen (`?dealer=&bakgrund=&bord=&sko=&slask=&moment=`). Ett okänt värde ger förvalet och en rad som säger det.

### Kartan, `/studio/3-rorelser`

Sakinnehållet står i [studion och korten](../malbild/studio-och-kort.md), avsnittet om korten och kartan, och i [klippmetoden](../malbild/klippmetoden.md). Här står det som byggs i etapp 5. *Kort* betyder redan spelkort, så rutan heter **klippkort** och ytan **kartan**. Ett klippkort är en sak dealern gör, mellan två ankare, i ett stadium, med ett förval och noll eller flera varianter.

| Del | Det man ser | PR |
|---|---|---:|
| Överst: rundan | Ett stadium per ruta, från vänster till höger, med *finns* av *krävs*. Summan är alltid summan av rutorna. Filter: *Det som krävs*, nivå och *Bara det som saknas* | 5d |
| Mitten: rutnätet | GIV är plats gånger kort, med en väljare för hand 1 till 4 och en rad för dealern. DELNING är plats gånger hand. Övriga stadier är en rad klippkort. Finns är ljust, saknas är ihåligt, valt är lime | 5d |
| Höger: klippkortet | Namnet, den läsbara raden, förvalet och varianterna med längd och metod, och tagningen klippet kom ur. En fil per del | 5d |
| Höger: spela | Klippet spelas i rutan. *Spela med grannarna* spelar klippet före, det valda och klippet efter. Bara docka. Film kommer med PR 8 | 5e |

- **Sidan:** 5.0 PR 4 lägger en enkel sida i `ytor/studio/app/(studion)/3-rorelser/`, och PR 5d byter den. Varje del är en egen fil, också varje del av högerrutan. Kartan får listan med lägen (förval, variant och bortvald) som argument. I etapp 5 skickar sidan in standard-1 och dealerns klipp ur lagringen i PR 5a, och 6.2-1 lägger dealerns egna val ovanpå utan att kartan skrivs om (beställt av etapp 6).
- **En ruta är ett mål. En väg är ett klippkort.** Har en ruta flera vägar, till exempel hel giv och överlapp, säger den hur många. Varianter finns bara inom samma väg, annars hoppar dealern.
- **Hål syns alltid.** Kort 8 och senare är inget hål: *utan eget klipp, kortet tonas fram*.
- **Stadierna** är casinos tio: VILA, INSATSER, REDO, GIV, TILLBAKA, DELNING, SPELARENS TUR, DEALERNS TUR, FÖRSÄKRING och AVSLUT. F6 prövar listan mot alla klipp. Stadiet TILLBAKA och klipp som slutar vid kortet står kvar tills ägaren har svarat (fråga 7 i målbildens avsnitt 14). Att stryka dem ändrar hans beslut 2 december. Rörelsepaketet använder båda.
- **Den läsbara raden:** `<STADIUM> <ingångsankare>-<placering>-<utgångsankare>[-<ord>]` (ledarens avgörande 30 december). Grundklippet skrivs `GIV A2.3-P2H1C1-A2.3`, en variant `GIV A2.3-P2H1C1-A2.3-tappa-kort` och snabbspåret med överlapp `GIV A2M-P2H1C1-A2M`. Utan slutord är det grundklippet. Ordet har små bokstäver a till z, siffror och bindestreck, utan å, ä och ö. A2.3 är grundformen och A2M snabbspåret. Handen skrivs alltid ut, också hand 1. Riktningen, ut eller in, har ingen egen plats i skrivsättet, och hur den skrivs är inte avgjort. Provet kräver bara att radens egna fält går fram och tillbaka.
- **Från och till** är ett av ankarna A1, A1.2, A2.3, A2M eller S1, och kortet står i målet. Klipp som börjar eller slutar med handen vid kortet är tillåtna så länge fråga 7 är öppen.
- **Ord:** studion får säga *ankare*, *stadium*, *överlapp* och *tagning*. Ordlistan får därför ett argument för ytan i 5.0 PR 4. För spelaren, bolaget och chefen är orden fortsatt förbjudna.
- **Säkerhetsregeln för 3D** (`csp.ts` i 5.0) gäller steg 4 och bordssidan. PR 5e lägger till steg 3.
- **Ändra kommer i etapp 6:** välja förval, välja bort, dra ett klipp till sitt klippkort, radera, beställa ett klipp eller en variant, och justera en rörelse.

### Studions rutter i steg 4

| Väg | Skydd | Rätt | Tar emot | Dörr | PR |
|---|---|---|---|---|---:|
| `GET /studio/api/halsa` | `oppen`, läs | – | – | ingen | 5.0 PR 4 |
| `POST /studio/api/provrunda` | `skyddad` scout, utvecklare | `innehall.lasa` | En av de tolv händerna, eller en kortföljd ur en fast lista. Aldrig fri text | `spel-blackjack/spelbord/provhand`. Svaret byggs av `synligtLage` och `synligPresentation`, så att ett nytt fält aldrig kan bära det dolda kortet | 6a (dörren), 6b (rutten) |
| `GET /studio/api/fil/[id]` | samma | `innehall.lasa` | Filens id. Bara slaget *rörelse* lämnas ut | `lasFil`, det privata lagret, `filsvar` | 7. Spåren till *Prova egen docka* |

Provet *varje adress mot varje kontotyp* körs mot alla tre: spelare, bolag och ett konto med bara vyn Chef får nej. Publika filer har ingen rutt; de hämtas från filernas värd. Lokalt lämnar `prov/klick` ut mappen på en egen adress, så att ingen yta får en rutt som bara gäller på en utvecklares dator.

**Ord på skärmen**

| Skriv | Skriv inte |
|---|---|
| Prova egen docka (hjälptext: en fil som slutar på .glb) | GLB, rigg, mesh, UV |
| Det här saknas: *kort 5 till plats 2* | täckning 82 av 86, handling. *Ankare* får bara stå i studion, på kartan |
| Dockans armar passar inte våra rörelser. Den kan stå här, men inte dela | leder saknas, bind-pose |
| Dator, Telefon, Enkel | LOD, profil, trianglar |
| Provas bara här. Inget sparas | utkast, session |

Orden till höger läggs i den gemensamma ordlistan (`visning/utseende/ordlista.ts`, 5.0 PR 1), som ett prov läser.

Uppmätta tal (trianglar, storlek, bilder per sekund) ligger under *Mer om filen*, hopfällt.

**De fem beskeden för en egen docka**

| Filen | Besked | Det händer |
|---|---|---|
| Standardens skelett | *Klar att dela kort* | Spelar hela handen |
| Standardens skelett, men ingen handprofil | *Handprofil saknas* | Dockan visas stilla men delar inte, och scenen går inte att låsa. Beskedet säger vad som saknas (ledarens avgörande 30 december) |
| Annat skelett, egna animationer | *Kan röra sig, men inte dela kort* | Spelar sina egna animationer |
| Inget skelett | *Kan bara stå här* | Står stilla. Listar vad som saknas |
| Trasig, över 96 MB, eller hämtar från en annan adress | *Filen går inte att öppna* och skälet | Den förra dealern står kvar |

### Format i `innehall/`

Varje slag har samma inre form: `format.ts` (typer), `kontroll.ts` (rena prov), `lagring.ts` (databasen), `prov/`. Dörrar: `./format` och `./kontroll` får nå webbläsaren, `./lagring` aldrig. Format och kontroll för bord, bakgrund och scen kommer i F9, lagringen i 3a.

| Slag | Vad formatet säger | Förlaga | Ny plats | PR |
|---|---|---|---|---:|
| Bord | **Måtten**: sju platser, kortens lägen för hand 1 till 4, kort 8 och senare, dealerns rad till tolv kort, skons mynning, slaskens ficka, kamera. Utseende: filt, tryck, trä. Tillbehör: sko, slask, stol | **Kortens platser:** games `spel/blackjack/placering.ts` och `kortlagen.ts` för hand 1 och 2, och dealerns rad i `spel/blackjack/level-2.ts:47-57`. **Inte** `LIVE.cards` i games `rorelser/rigg/standarden/table-live.ts`: det är casinos platser. Hand 3 och 4 räknas om med casinos sökregel (casino `standarden/table-live.ts:430-496`). **Övriga mått:** games `table-live.ts` (566), casino `scenen/geometri.ts` (254), `sko-och-lada.ts` (802) | `innehall/bord/{format,matt,kontroll,lagring}.ts` | F9, 3a |
| Bakgrunder | Slag: färg, studio, rum, platt bild. Källa och licens krävs för en bild. Ett rum bär vridning och spegling, och rum och platt bild bär oskärpa och ljus | casino `scenen/rum.json`, `rum.ts` (398) | `innehall/bakgrunder/` | F9, 3a |
| Personer | Namn bara i databasen. Startinnehållet har ingen person. I etapp 5 byggs bara dealerlåset, `taDealerlas`. Resten kommer i etapp 6 (6.3-F3) | datamodellen | `innehall/personer/lagring.ts` | 5a |
| Rigg | Leder, mimik, handprofiler i JSON. Figurmodellen och bakningen som egna dörrar: `./figur`, `./baka`. Lagringen skriver raden i `rigs`, som varje dockversion pekar på | games `rorelser/rigg/`, `telefonprov/games/baka.ts` | `innehall/rigg/`, `lagring.ts` | F5, F10, 5a |
| Rörelser | Spår ruta för ruta, ankare vid start och slut med version, släppruta. Handlingen är bara *ge kort*: plats, hand, kort och riktning är egna fält. *Gjord ur* säger källklipp och sätt, *flyttat kort* eller *baklänges*, och tomt betyder inspelat. Rörelsepaketet säger inte vad som är framräknat, så för dess rader säger ett tomt fält inget. En hel giv bär handbytets ruta, där klippet börjar efter ett överlapp. Härledningen i `harled.ts` räknar fram ett kort ur ett annat, och marker in är marker ut baklänges | Rörelsepaketet, genom listan och `lasSpar`. Härledningen: games `studio/level-1/giv.ts` (143) | `innehall/rorelser/` | F13, F14, F10, 5a |
| Dockor | Original, två lätta varianter, bakade rörelser. Uppmätta gränser: 100 000 trianglar, bilder 2048, 3 MB | casino `studion/entre/verktyg/dealer.mjs` (167), games `produktion/dealerglb.ts` (95) | `innehall/dockor/`, `./latt` | F10, 5a |
| Rörelsescheman | Vägen för varje handling, som TypeScript. Typen `Moment`. Täckning som en funktion. Varje rad är förval, variant eller bortvald, med hur ofta en variant slumpas in, en beskrivning, en stämning och *får styras utifrån* (av från början). Den läsbara raden räknas ur fälten | Rörelsepaketets lista (F14), casino `dockan/rorelseschema.ts` (266) | `innehall/rorelsescheman/`, `blackjack/standard-1.ts` | F6, 5a |
| **Filmklipp** (nytt slag) | Klipp med ankare, släppruta, kortspår med fyra hörn per ruta, utsnitt, rättighet. Plats, hand, kort och riktning. Metod, kvalitet, granskning och dealer. *Gjord ur* och handbytets ruta, som för rörelser. Aldrig kortets valör | casino `lagret/filmregister.ts` (1 200, bara fälten) | `innehall/filmklipp/` | 4b |
| Scener | Dealerslag (docka, film eller **stillbild**), bord, bakgrund, sko, slask, stol, stillbild. Ljuset läses från bakgrunden. `provaScen` | casino `scenen/nycklar.ts` (334) | `innehall/scener/` | F9, F7, 3a, 5a |

**Filerna**

| Fil | Innehåll | Lager |
|---|---|---|
| Lätt docka | GLB, bilder i WebP, meshopt | Publikt |
| Bakad rörelse | Egen liten fil per docka och rörelse: ledernas vridning, kortets läge, mimik. 422 byte per ruta packad (mätt) | Publikt |
| Filmklipp | Spelarens format: MP4, bilden överst och masken under, högst 8 704 makroblock. Bildfrekvens, storlek, utsnitt och sätt för genomskinlighet läses per klipp. Vid filmprovet: 24 bilder/s, till exempel 1152 × 960 för bilden (filen 1152 × 1920). 0,43 MB per klipp (mätt), alltså omkring 37 MB för de 87 klipp som krävdes vid frysningen (räknat) | Publikt |
| Kortspår | Fyra hörn per ruta och kortets dragnummer | Publikt |
| Original och tung docka | – | Privat |

Den bakade filen packas i bakningen och packas upp med webbläsarens egen funktion. Valet bekräftas med en mätning i F10.

### `visning/scen3d`

| Fil | Gör | Förlaga (rader, räknat) | PR |
|---|---|---|---:|
| `scen.ts` | Scen, kamera, ljus, tre lägen, tappad grafik | casino `studion/entre/scen.mjs` (359), `scenen/scen.ts` (702) | 1 |
| `bord.ts`, `bakgrund.ts`, `studio.ts` | Bordet med filt, bakgrundens fyra slag, den grå studion | casino `scenen/bord.ts` (delar av 998), `rum.ts` (398), `dockan/editor/rum.ts` (155) | 1 |
| `platser.ts` | Punkt på bordet till punkt på skärmen | casino `scenen/geometri.ts` | 1 |
| `dockspelare.ts` | Bakade rörelser, mjuk övergång, vila. Nekar två klipp i följd med olika ankarversion | casino `studion/entre/scen.mjs` | 2 |
| `kortlager.ts` | Kort, baksidor, marker, vändning. Under filmen, i 3D vid dockan | casino `studion/sidor/lib/{spelbild,kortvila}.ts` (135 + 24) | 2b |
| `tillbehor.ts` | Sko, slask, stol | casino `scenen/sko-och-lada.ts` | 3b |
| `filmspelare.ts` | Två videoelement, mask, övertoning, väktare på 3 s | casino `studion/entre/giv.mjs` (59), `scenen/film.ts` (593) | 4a, och masken i 4b |
| `valjare.ts`, `trappa.ts` | Klipp för en väg, och slumpen bland varianterna. Överlapp väljs bara när nästa kort är säkert, annars hel giv. Ett frivilligt argument tar en lista med vikter från en regissör. Saknas ett klipp: närmaste variant, kast, kortet lagt direkt | casino `filmen/spel/{vagvaljare,serieval,viloschema}.ts` (287 + 28 + 28), `studion/server/kast.ts` (35), `dockan/kropp/vilval.ts` (64) | 6a |
| `ljud.ts` | Kortljud, av från start | casino `studion/sidor/lib/spelljud.ts` (62) | 6b |

**Slumpen bland varianter (PR 6a).** Varje variant slumpas in *Sällan*, *Ibland* eller *Ofta*. Talet bakom sparas men visas inte.

| Regel | Så här |
|---|---|
| Under rundan | Räknas ur spelversion, rundans id, sändningens nummer och ordningen i den. Allt finns också hos den som ansluter sent. Aldrig ur ett dolt kort, ett belopp, ett saldo eller ett namn. Ett prov ansluter mitt i en runda |
| I vilan | Räknas ur insatsfönstrets id och en tidslucka på serverns klocka. Väntan vid skon och paus är inte avgjord. Till dess får extra vilor skilja mellan två skärmar, för regeln om lika för alla gäller klippen som krävs |
| Upprepning | Förvalet får alltid upprepas. En variant kommer aldrig två gånger i rad i samma sändning |
| Vilka klipp | Varianter som slumpas eller väljs av en regissör väljs alltid bland den låsta scenversionens klipp. Ett nytt klipp eller en ny variant ger en ny version under huven (avsnitt 4, databasfil `060`) |
| En regissör utifrån | I etapp 5 byggs bara sömmen: valet av variant är en funktion med slumpen som förval och ett frivilligt argument, provat med en påhittad regissör. Ingen väg in, inget konto, ingen lagring. Regissören får önska en stämning ur en fast lista, och den påverkar bara varianter som har stämningen och *får styras utifrån*. Den väljer bara bland varianterna och replikerna i den låsta scenversionen, påverkar aldrig utfall eller saldo och ser aldrig skon. En regissör som saknas eller är långsam försenar aldrig rundan: då slumpas varianten |

Varianter vid en händelse, till exempel en gest när en spelare vinner, kommer senare. Regissörens dörr och minne byggs efter etapp 6: dealerns personlighet i chatten, som minns spelare och ser visningsnamn, saldo och bordets läge som spelarna ser det. Om tjänsten blir Sprites 2 eller OpenClaw avgörs då (ledarens avgörande 30 december).

**Tre regler för filmspelaren, ur filmprovet på dator (mätta):**

| Regel | Skäl |
|---|---|
| Hämta nästa klipp tidigt, men ställ fram det omkring 0,75 s före skarven | Då blev skarven 42 ms, en vanlig ruta. En sekund före eller tidigare gav oftast omkring 260 ms |
| Rita allt en gång innan filmen startar, också ett kort | Annars stod filmen still 279 till 997 ms när det första kortet syntes, vid strypt processor |
| Utsnitt eller stående bild hos spelaren, aldrig hel bild | Hel bild ligger över 8 704 makroblock, som en telefon inte måste klara. Regeln gäller inte provsidan: där visar 4a rörelsepaketets filmer i hel bild |

### I `spel/blackjack`

| Fil | Gör | Förlaga | PR |
|---|---|---|---:|
| `kontrakt/handlingar.ts` | Listan över dealerns handlingar, vilka som krävs, och varje handlings stadium och mål | casino `dockan/rorelsekatalog.json` | F6 |
| `kontrakt/onskan.ts` | Formen för en regissörs önskan: en stämning ur en fast lista. Formen stannar i blackjack tills ett andra spel finns. Klienten gör om önskan till vikter åt väljaren | ny | 6a |
| `kontrakt/hand.ts` | Handens summa, flyttad ur `karna` så att klienten får läsa den | etapp 4 steg 2 | F6 |
| `kontrakt/tider.ts` | Räknade tal i stället för provtal. Inne | se avsnitt 6 | F8 |
| `klient/valj-rorelse.ts`, `moment.ts`, `vilosignal.ts` | Händelser till moment, variant, komma ikapp, när dealern vilar | casino `filmen/spel/spelordnare.ts` (437), ordningen i `studion/server/spel-routes.ts:385-552` | 6a |
| `spelbord/provhand.ts`, med egen dörr `./provhand` | En färdig kortföljd genom riktiga regler, med det dolda kortet borttaget. Egen dörr, så att studion slipper koordinatorn och planboken | ny | 6a |

## 3. Rad för rad ur flyttlistan

Flyttlistan har fyra rader för etapp 5 steg 1 (räknat). Alla har en ägare.

| Dagens fil (rader) | Ny fil | Sätt | PR | Not |
|---|---|---|---:|---|
| `packages/shared/image-signature.mjs` (99) | `grund/filer/bildform.ts`, med egen ren dörr `./bildform` | Flytta | 3a | Används av *Lägg till* i webbläsaren och av startinnehållet. SVG nekas (KRAV 3). JPEG och sidor över 4096 nekas i dag (rad 80-84); gränserna vidgas för rummens bilder |
| `packages/studio-registry/server/runtime-object-lifecycle.mjs` (30) | `grund/filer/pekare.ts` | Skriv om | 3a | Raden låses när en ny pekare sparas, och en raderad fil nekas. Raderingsjobbet kommer i etapp 6 steg 3 |
| `packages/presentation/contracts/dealer-identity.mjs` (39) | `innehall/dockor/kontroll.ts` | Skriv om | 5a | Namnlistorna utgår. Kvar: fast form och reserverade namn. Databasen hindrar återbruk |
| `apps/admin/client/lobby/lib/utils.ts` (6) | `visning/utseende/klassnamn.ts` | Skriv om ur casino `cn.ts` | 5.0 PR 1 | Görs av 5.0, inte här |

**Rader på andra steg som möter den här delen**

| Dagens fil | Ägare | Gräns |
|---|---|---|
| `apps/web/postcss.config.mjs` | 5.0 | – |
| `packages/presentation/runtime/game-overlay-layout.mjs` | 5.2 PR 3 | Tryckytorna där. Punkten på skärmen kommer ur `visning/scen3d/platser.ts` |

**Ur games och casino, utanför flyttlistan**

**Ingen grunddocka tas från casino** (ägarens svar 30 december). Dockan och rörelserna kommer ur games, nivå 1 till 3. Ur casino tas utseendet, bordet med kameran och platsernas ringar, och filmspelaren. Kortens lägen för hand 1 och 2 kommer ur games (F9). Vilka mått som kommer varifrån står i formatet för bord (avsnitt 2). Kvar att prova är handledens väg, som bär den gamla grunddockans mått: ett lokalt prov utan kostnad görs före första köpet, först i 6.8.

| Källa | Ny fil | Sätt | PR |
|---|---|---|---:|
| games på `4819a13`: `rorelser/rigg/{glb,bordskontakt,armbagslyft,fingergrepp,individuell}.ts` (182, 220, 75, 46, 94) och `rorelser/rigg/dockan/kropp/{figure-model,doll,hand-rule,hand-pose,armbage,korttumboj,fingertopp}.ts` (1 179, 207, 187, 5, 67, 60, 36). Fyra filer till: `rorelser/rigg/handmatt.ts` (51), `rorelser/rigg/sarg.ts` (50), `gemensamt/rigg/hand.ts` (26) och `rorelser/rigg/standarden/rigg.ts` (71). Radantalen för de tolv första är räknade i kopian på `ef1210e`. På `4819a13` är summan för alla sexton 2 640 (räknat) | `innehall/rigg/`, `innehall/rigg/figur/` | Spegla med ett kommando för intag: samma filnamn, inga personnamn, ett kvitto med avtryck. Proven följer med. Måtten läses ur `innehall/bord/matt` i stället för två egna kopior. Ägarens nyare ändringar i games tas in med samma kommando, när han säger till | F5 |
| games `studio/level-1/giv.ts` (143) | `innehall/rorelser/harled.ts` | Skriv om (inne). Härledningen: ett kort ur ett annat, med båda vägarna hem, till handbytet och till skon, och marker in som marker ut baklänges. Får platser och rörelse som argument och läser inget ur `spel`. Rörelsepaketet har egna rörelser och vägar hem för korten till hand 1 och 2, så härledningen behövs för det paketet saknar | F13 |
| games `rorelser/rigg/dockan/kropp/persondockor.ts` (9) | – | Följer inte med. Listan är nycklad på person | – |
| Rörelsepaketets lista, `innehall/rorelser/paket/lista.json` (F14), i stället för games `rorelseschema.json` och nivålistor | `innehall/rorelsescheman/blackjack/standard-1.ts` | Skriv i TypeScript. Listan bär inga id:n ur paketet, så inget namn följer med, och antalen räknas om vid nästa intag. Givarna till spelarna går från skon till skon. Dealerns kort 3 till 7 får draget framför och kapas vid skon | 5a |
| games `produktion/dealerglb.ts` | `innehall/dockor/latt.ts` | Bind om. Klipplistan skickas in, en fil per rörelse. Två lägen, docka och person: `person:true` är inskrivet i dag, och utan ändring går den neutrala dockan inte att baka (provat) | F10 |
| casino `studion/entre/verktyg/dealer.mjs` | `innehall/dockor/latt.ts` | Bind om. Tre antaganden bort: första delen är kroppen (rad 25), halsen hittas på höjden (38), källbilden är 8192 (59). Saknade bilder får inte krascha | F10 |
| casino `studion/entre/verktyg/bord.mjs` (25) | `tjanster/dealerworker/jobb/latt-bord.ts` | Bind om | 1 |
| `telefonprov/games/baka.ts` | `innehall/rigg/baka.ts` | Bind om. Handen mot bordet räknas i bakningen, också mellan rutorna: dealerns första kort har handen 8,9 mm under filten mellan ruta 5 och 6 (mätt) och rättas här | F10 |
| casino, 83 rörelser till hand 3 och 4 (`lyft-grund-…`) | – | Tas inte in: de är gjorda på casinos grunddocka (ägarens svar 30 december). Ägarens paket har egna rörelser dit, också för delningarna (2 januari) | 5c |
| casino, 20 panorama och två byggda rum | `innehall/bakgrunder`, genom `jobb/startinnehall/bakgrunder.ts` | Källa och licens följer med, omskrivna utan namn. En rad i sidan säger om något rum saknas och varför | 3a |
| casino `filmen/efterarbete/{kortlager,insamlingslager}.ts` | `innehall/filmklipp/kortspar.ts` | Bind om. Bara räkningen, inga startade program | 4b |
| casino `filmen/spel/{spelgranskning,spelsteg}.ts` (424) | `innehall/rorelsescheman/kontroll.ts` | Skriv om | 5a |

## 4. Dörrar

### Från etapp 4

| Paket | Används | PR |
|---|---|---:|
| `@scout/grund-konton` | `skyddad(app, { slag: 'las', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa', sok }, gor)`, `provaSida` genom 5.0:s `sida.ts`, `filsvar` | 3b, 7 |
| `@scout/grund-filer/format` | `Slag` med `filmklipp`, `Filpost` med `store: 'blob' \| 'public'`, `publikAdress(sokvag, vard)`, `filsokvag`, `provaFilpost`, `STORSTA_FIL` | 3a |
| `@scout/grund-filer` | `skapaPrivatLager(val)`, `skapaPubliktLager(val).spara(post, innehall)`, `registreraFil(tx, fil)`, `lasFil(db, id)`. Etapp 4 tar emot en klient för lagret. **Den lokala klienten** (`grund/filer/lokal.ts`, en mapp i stället för molnet, med prov) skrivs i 3a | 3a |
| `@scout/grund-publicering` | Bara typen `Scenprov`, i `innehall/scener/kontroll.ts`. Startinnehållet tilldelar inget och loggar inte in; det gör demokommandot (5.2 PR 2b) | 3a, 5a |
| `@scout/grund-databas` | `Tx`, `Las`, `transaktion(pool, arbete, { lage })`, `skapaPool({ adress })`. Startinnehållet använder bara rollen `studio` | 3a |
| `@scout/spel-blackjack/kontrakt/lage` | `Kort`, `Atgard`, `Hand`, `Spelvy` | 5a |
| `@scout/spel-blackjack/kontrakt/handelser` | `Handelse`, `HandNr`, `Presentation`, `synligPresentation` | 6a |
| `prov/databas`, `prov/fixtur` | `nyProvdatabas(t)`, `laggInFixtur(pool)`: två neutrala scener med två versioner var, Scout och två bolag | F7, 3a |

**Beställningen till etapp 4 är inlagd.**

| Nr | Steg | Vad | Så står det nu |
|---:|---:|---|---|
| B3 | 6 | Delning, dubbling, titt och försäkring | `Handelse` har `split`, `double`, `insurance` och `peek` |
| B4 | 6 | Ett fast nummer per hand | `handNr` 1 till 4 i händelserna och på varje hand i läget (`Bordshand`), så att den som ansluter sent också får det |
| S1 | 5 | Slaget `filmklipp` | Finns i `Slag` |
| S2 | 5 | Publik eller privat, och adressen | `Filpost.store` och `publikAdress(sokvag, vard)`. Databasens spärr får `public` i steg 1 |
| S3 | 6 | Spelarens drag heter `Atgard` | Finns i `kontrakt/lage` |
| S4 | 2 | Provet av bordets tider | Ingen beställning. Provet i steg 2 sade själv att etapp 5 byter raden. F8 har gjort det: ingen rörelse spelas fortare än 1,5 gånger |

### Från andra delar i etapp 5

| Från | Vad | PR |
|---|---|---:|
| 5.0 PR 4 | `ytor/studio` med eget projekt, de två avdelningarna, proxy, `sida.ts`, `sidor.ts`, `miljo.ts`, `studioadress`, och raden i `prov/klick` som startar studion. Ordlistans argument för ytan | 3b, 5d |
| 5.0 PR 1 | Knapp, valkort, fält, skal, ordlistan | 3b |
| 5.0 PR 6a, 6b | Segment och flikar (6a). Dialog och rullista (6b) | 3b |
| 5.0 `csp.ts` | På sidorna för steg 3 och 4 och på spelarens bord: `'wasm-unsafe-eval'` för 3D-filens avkodare, `blob:` för bild, media och hämtning, det publika lagrets värd för bild, media och hämtning | 3b, 5e |
| 5.2 PR 0: `klient/klocka.ts`, `klient/regler.ts` | När ett kort får synas. Markstaplar | 6a |

### Det den här delen ger

```ts
// @scout/visning-scen3d. Samma form för docka och film.
skapaUppspelare(val: { element: HTMLElement; scen: Bordsscen; niva: 'telefon' | 'enkel' | 'dator';
  farger: Scenfarger; fel(orsak: string): void }): Uppspelare
type Uppspelare = {
  klar: Promise<void>;                                             // bord och bakgrund syns
  forbered(klipp: string, avbryt?: AbortSignal): Promise<void>;
  spela(klipp: string, val: { fran?: string; fart?: number; ruta?(n: number): void; klart(): void; fel(orsak: string): void }): void;
  kort(ruta: number): readonly Kortlage[];                         // alltid fyra hörn
  lagg(bord: Bordsbild): void;                                     // liggande kort och marker, direkt på plats
  vidPlatser(cb: (platser: readonly Platspunkt[]) => void): () => void;
  avbryt(): void; paus(pa: boolean): void; stang(): void;
};

// @scout/innehall-scener
//   ./format    Bordsscen: dealerslag, filadresser, stillbild, bordets mått. Aldrig person, underlag eller rättighet
//   ./lagring   lasPublikScen(db: Las, sceneId, version, adress): Promise<Bordsscen | null>
//               lasScenval(db: Las, sceneIds: readonly string[], adress): Promise<readonly
//                 { sceneId; version; namn; slag: 'docka' | 'film' | 'stillbild'; stillbild: string | null; rattighet }[]>
//                 En tom lista ger ett tomt svar. Bolagets sida får bara anropa den här och läsningen av valen.
//               lasBolagsval(db: Las, operatorId, adress): läsningen av valen, bredvid lasPublikScen (F7, inne).
//                 Den räknar upp dealers, bakgrunder och bord ur bolagets tilldelade scener, var för sig, med namn och bild.
//                 En återkallad scen ger inga nya val. Samma läsning tjänar Nytt spel (5.3 PR 3a) och spelets meny (5.2 PR 6b).
//                 Alla fyra läsningarna tar adress, som gör en fil till en adress.
//               lasAllaScener(db: Las, adress): samma form, alla scener. Bara för chefens sidor.
//               lasScenunderlag(tx: Tx, sceneId, version, valtBord: string | null): Promise<Scenunderlag>
//                 valtBord är bordet som bolaget valde, null är scenens eget. Underlaget bär dealerns slag och formen
//                 på båda borden, lästa ur raderna. Är tx.lage 'skriv' tas dealerlåset delat innan underlaget läses.
//   ./kontroll  provaScen(underlag: Scenunderlag, krav: { handlingar; tider }): Scenprov & { brister: readonly string[] }
//                 dealer, bordsform och valtBordsform kommer ur underlaget, aldrig ur begäran.

// @scout/innehall-personer/lagring     taDealerlas(tx, dealerId, 'ensamt' | 'delat'). Inget annat i etapp 5
// @scout/innehall-dockor/lagring       skapaDealer(tx, { namn, slag, person, agare }). agare är alltid Scout i etapp 5 och 6
// @scout/innehall-rigg/lagring         raden i rigs, som en dockversion måste peka på

// @scout/innehall-rorelsescheman/format
//   Moment: { nr; handling; fran: Ankarnamn; till: Ankarnamn; tidigast; klar; kort?: { shoeDraw: number } }
//   shoeDraw och inte serial: händelserna bär bara dragnumret, och det dolda kortet har inget serial förrän det vänds
// @scout/spel-blackjack-klient/valj-rorelse
//   momentUr(presentation: Presentation, lage: Bordslage): readonly Moment[]
```

**Dealerlåset (5a, beställt av etapp 6, [dorrar-6.md](../etapp-6/dorrar-6.md) avsnitt 2).** Bolagets publicering tar det delat genom `lasScenunderlag`, så ingen ny väg till publicering kan glömma det. Funktionen tar ett `Tx`, som `grund/databas/LAS-MIG.md` kräver av den som tar ett lås, och tar låset när `tx.lage` är `'skriv'`. En stillbild har ingen dealer och tar inget lås. *Lägg ut*, klippvalen och raderingen i etapp 6 tar det ensamt. Annars kan ett klipp raderas medan ett spel läggs ut. Det är ett transaktionslås i koden och kräver ingen databasfil: `webb` och `dealerworker` får inte ändra i dealerns tabell och kan därför inte låsa raden. Bolagets lås tas alltid före dealerns. Låset är en ny låsklass. Klass 1 till 9 är upptagna, och ledaren delar ut numret vid merge.

| Mottagare | Får | Från PR |
|---|---|---:|
| 5.3 PR 1 (bolagets lista) | `lasScenval` | F7 |
| 5.3 PR 1, 2 (chefens lista) | `lasAllaScener` | F7 |
| 5.3 PR 3a (*Nytt spel*) och 5.2 PR 6b (spelets meny) | Läsningen av valen: dealers, bakgrunder och bord ur bolagets tilldelade scener, var för sig med bild (regel 3 och 5 om scen och bolag) | F7 |
| 5.2 PR 3 (bordssidan) | `lasPublikScen`, stillbild | F7 |
| 5.2 PR 2b (demospelet i lobbyn) | En låst scen av slaget *stillbild*: bord, bakgrundsfärg och ingen dealer i rörelse, och `lasScenunderlag` och `provaScen` för det slaget, med formen på bordet som bolaget valde | 3a |
| 5.3 PR 3a (publicera) | `lasScenunderlag`, `provaScen`, och **tre låsta scener** med samma docka men olika rum och filt | 5a |
| 5.2 PR 6 (dockan vid bordet) | `skapaUppspelare`, `valj-rorelse.ts`, startdockan | 6a |
| 5.2 PR 6b (spelarens val av bakgrund och bord) | Bakgrunderna, borden och de låsta scenernas filer i lagringen. Webben får redan läsa dem. Vilka som går att välja säger läsningen av valen (F7) | 3a |
| 5.2 PR 7 (filmen vid bordet) | Den neutrala filmdealern, som fjärde scen | 8 |
| Etapp 6 (6.1-2, 6.2-1, 6.3-3, 6.3-5, 6.7-1) | `taDealerlas`, `skapaDealer`, riggens lagring, och kartan med listan som argument | 5a, 5d |

### Ställen där planerna skilde sig

| Fråga | Avgörande här |
|---|---|
| 5.2 väntar sig `kontrakt/handlingar` från etapp 4 | Steg 2 lämnar filen till etapp 5. Den kommer i F6. Spelarens drag är `Atgard` i `kontrakt/lage` |
| Vem skapar paketet `spel/blackjack/klient` | F6 lägger ett paket med `package.json`, `tsconfig.json`, `LAS-MIG.md` och `index.ts` med dörrens typer, och tar bort raden i `vantar`. Utan en kodfil faller typkontrollen med TS18003 (mätt). Paketet får React, så det har egna typinställningar (`tsconfig.json` och skriptet `typer`) och står i rotens `exclude`, med `visning/utseende` som mönster. Sedan lägger 5.1 och 5.2 bara egna filer |
| 5.2 har en fil, `valj-rorelse.ts`, för fyra saker | Samma dörr, delad i tre filer. `klocka.ts` och `regler.ts` är 5.2:s |
| Tre planer startar webbläsarprovet | Ett paket, `prov/klick`. F3 skapar det med beroendet, provsidan och provdockan, F12 lägger CI-jobbet, 5.0 PR 2b lägger till webb, databas och fördelaren, 5.0 PR 4 studion och 5.2 PR 1 spelserver och kanal |
| 5.2 lämnade uppmätta tider till etapp 6 (rättat där) | Förvalet i kontraktet är bytt i F8. Egna tider per scen lämnas till etapp 6 |

### Ändringar i trädet, databasen och granser.json

| Var | Ändring |
|---|---|
| Trädet | Nionde slaget `innehall/filmklipp`, på plats 5. `scener` blir plats 6 |
| `granser.json`, `mappar` | `"innehall/filmklipp"` får läsa de sju slagen före sig |
| `granser.json`, `tabeller` | Fyra nya rader med ägare. `innehall/scener` får läsa dem, och vyn `studio.scene_files`, som i dag bara `grund/publicering` får läsa. `innehall/filmklipp` får läsa `studio.dealers`, `studio.motion_versions`, `studio.motion_schedules` |
| `granser.json`, nytt fält | `"aldrig_i_klient": { "spel/*/klient": ["innehall/rigg/figur", "innehall/rigg/baka.ts"], "ytor/webb": ["innehall/rigg/figur", "innehall/rigg/baka.ts"] }`. Studion får räkna rörelser i fliken, spelaren aldrig. Kontrollen följer hela kedjan. `verktyg/granser.ts` besöker varje fil en gång med den första klienten, så varje klientgrupp måste följas för sig. Provet har två klienter som når samma delade fil |
| `granser.json`, `aldrig_i_webblasaren` | Tre nya rader, var och en i den PR som skapar filen: `innehall/dockor/latt.ts` och `sharp` (F10), `grund/filer/pekare.ts` (3a) |
| `granser.json`, `tjanster/dealerworker` | `laser_aldrig`: `grund/konton`, `grund/bolag`, `grund/planbok`, `grund/publicering`, `grund/spelbord`, `spel/*/spelbord`. Typen `Scenprov` kommer genom `innehall/scener/kontroll`. I F4 |
| `granser.json`, `vantar` | F4 lägger en rad per del som inte är byggd, en på varje textrad och sorterade. Varje PR stryker bara sina egna. 5a stryker bara `lagring.ts` för `innehall/personer`; paketets tre andra rader står kvar till 6.3-F3 |
| Databasen, fil `060` | Tabellerna `film_dealer_versions`, `film_clips`, `film_dealer_clips` och `table_props`. `dealers.kind`. `table_designs` får pekare till filen och tappar `shoe` och `drawer`. `backgrounds` får slag, färg och **en mindre bild för telefon**. **Lämnat av F9:** bakgrundens vridning, spegling, oskärpa och ljus behöver kolumner. Tabellen har i dag `light` och `horizon`, och `light` är obligatorisk fast ljuset får vara tomt i formatet. Fixturen i etapp 4 ska gå igenom formatet i samma leverans: bordet får en riktig färg och formen halvcirkel, och bakgrundernas ljus blir tomt eller helt. Annars faller F7. `scene_versions` får dealerslag, filmdealer, sko och slask, och nekar allt utom exakt ett dealerslag. Scenversionen har ingen kolumn för ljus i baslinjen på `main`, så `060` rör den inte. **Klippens nya fält:** `motions` och `motion_schedule_items` får plats, hand, kort och riktning, och handlingen blir bara *ge kort*. Schemats rader får förval, variant eller bortvald, hur ofta, beskrivning, stämning och *får styras utifrån*. `film_clips` får metod, kvalitet, granskning och dealer. Rörelsens version och filmklippet får *gjord ur* (källklipp och sätt) och handbytets ruta. En variant får sitt slutord i ett eget fält; var fältet bor är inte bestämt. Fälten för metod läggs in nu. Köpt film är en metod bland andra (ägarens svar 30 december) och byggs sist i etapp 6. Beställningens nummer kommer i etapp 6. Stadiet är ingen kolumn. **Det låsta är fast (ledarens avgörande 30 december).** Det en låst scenversion pekar på ändras inte, inte heller raderna i dess rörelseschema och bakning. Bakningen har ett eget nummer, så dockan ändras inte. En ny rörelse läggs under samma nummer bara så länge ingen scenversion pekar på bakningen. Därefter nekar databasen en ny rad i schemat eller bakningen (databasfil `003`, en egen PR), och fler rörelser ger en ny version av schemat eller bakningen och en ny scenversion. **Krav på `060`:** detsamma gäller film. En låst scenversion pekar på en fast uppsättning klipp, ett nytt klipp eller en ny variant ger en ny version under huven, och varianter väljs bland den låsta versionens klipp. Ett klipp som en låst scenversion använder raderas inte: det dras tillbaka, väljs inte i nya versioner, och filen tas bort först när inget spel använder en scenversion som pekar på det. **Scheman och dealrar går ändå att utöka:** *Lägg ut* gör de nya versionerna av sig självt (etapp 6), ingen ser dem (regel 6) och spelen följer med vid nästa runda (regel 4). **Tredje slaget, *stillbild*:** dealer, bakning, schema och stol är tomma, och stillbilden får saknas tills fillagret finns. I grundfilen är alla fem obligatoriska (läst), så lobbyn hade annars väntat på dockan. Vyn `studio.scene_files` får de nya filerna: film, kortspår, sko, slask, bordets 3D-fil och telefonens bakgrund. Webben har ingen annan väg till en fil |
| Antal tabeller | 50 blir 54, och 51 när steg 8 tagit bort utkorgens tre (räknat: 49 i grundfilen, en i steg 5, fyra här). `scenytan.md` skrev 45 till 49, före `publish.game_addresses`, utkorgen och `studio.upload_permits` |
| Rättigheter i databasen | Webben läser filmklipp och tillbehör i publicerade scener, aldrig personen |

Telefonens bakgrundsbild är ny jämfört med `scenytan.md`. En bild på 4096 × 2048 tar omkring 43 MB grafikminne, en på 2048 × 1024 omkring 11 MB (räknat).

## 5. Prov

**Utan webbläsare**

| Prov | Plats | Så kan det falla |
|---|---|---|
| Måtten finns på ett ställe. 7 platser × 4 händer: inga kort över varandra, dealern med tolv kort får plats (KRAV 12) | `innehall/bord/prov` | Grannar som båda delar till fyra. Känd risk, se avsnitt 7 |
| Varje slags kontroll: en giltig post och en per fel | Slagets egen `prov/` | Fel som släpps igenom |
| Bilder: SVG nekas, plats och kamera i bilden tas bort (KRAV 3, 4) | `grund/filer/prov` | Position kvar i en egen bild |
| Bakningen på **provdockan**: inga skarvar, ingen hand under filten, också mellan rutorna | `innehall/rigg/prov` | I telefonprovet gick handen under i 224 av 524 poser före rättning och 1 efter (mätt) |
| Täckning: varje handling som krävs har en väg i standard-1. Provet räknar mot den intagna listan, inte mot ett utskrivet tal | `spel/blackjack/prov` | Ett steg utan rörelse |
| Hela rundor genom standard-1: varje klipp börjar i det ankare och den ankarversion där det förra slutade. En tabell lägger varje klipp i ett stadium, och inget saknar ett | `innehall/rorelsescheman/prov` | Dealern hoppar mellan två klipp, fast varje handling har en väg |
| Ett kort ur ett annat (kort 2 till 7 ur kort 1), med båda vägarna hem: kortet ligger på sin plats i `matt.ts`, och handen slutar i handbytet eller vid skon | `innehall/rorelser/prov` | Handen släpper kortet på fel ställe, eller vägen hem till skon hoppar |
| Den läsbara raden: fälten går till rad och tillbaka | `innehall/rorelsescheman/prov` | Raden säger något annat än fälten |
| Slumpen bland varianter: lika för två skärmar, också för den som ansluter mitt i en runda. Aldrig två gånger i rad. En påhittad regissör ändrar bara varianter som får styras | `visning/scen3d/prov`, `spel/blackjack/klient/prov` | Två vid samma bord ser olika klipp |
| Alla kortplatser i den intagna listan (124 vid frysningen, räknat) mot en påhittad uppspelare: rätt väg, rätt hörn, inget kastar | `spel/blackjack/klient/prov` | En plats utan väg |
| Samma händelser genom en påhittad docka och en påhittad film ger samma moment | `spel/blackjack/klient/prov` | Dealerslaget påverkar ordningen |
| Färdiga moment genom båda uppspelarna | `visning/scen3d/prov` | Uppspelarna skiljer sig |
| En hel hand med alla klipp borttagna går klart | `spel/blackjack/klient/prov` | Bilden stoppar utfallet (regel 8) |
| Provrundans svar innehåller aldrig det dolda kortet. Klippvalet är lika för två olika dolda kort | `spel/blackjack/prov`, `klient/prov` | Kortet läcker (regel 7) |
| `provaScen`: en scen per brist, också en raderad fil och en rörelse som inte är bakad. Dealerns slag och bordens form i `Scenprov` kommer ur raderna | `innehall/scener/prov` | Bolaget kan lägga ut en ofärdig scen, eller en film vid fel bord |
| Dealerlåset med två anslutningar: en skrivande transaktion som har läst med `lasScenunderlag` håller den som vill ta låset ensamt, och tvärtom. Två publiceringar väntar inte på varandra | `innehall/scener/prov`, mot PostgreSQL | Ett klipp raderas medan ett spel läggs ut |
| `lasScenval` med en tom lista ger ett tomt svar | `innehall/scener/prov` | Ett bolag ser andras scener |
| Läsningen av valen ger bara dealers, bakgrunder och bord ur bolagets tilldelade scener, och inga nya val ur en återkallad scen | `innehall/scener/prov` | Ett bolag väljer ur en scen det inte har, eller ur en återkallad |
| En påhittad klient når figurmodellen eller bakningen genom en delad fil och ska fällas. Dealerworkern läser konton och ska fällas | `verktyg/granser.test.ts` | Förbuden fungerar inte |
| `060` mot tom databas och mot en från etapp 4. Negativt prov: ett nytt klipp i en uppsättning som en låst scenversion pekar på nekas | `prov/databas` | Körd fil ändrad, två dealerslag i en scen, eller en låst scen som får ett klipp till |
| Ingen media, ingen fil över 1 MB i Git | `verktyg/repo.test.ts` | – |

Målbildens rad om kvalitetskravet lägger provet av samma händelser i `visning/scen3d/prov`. Den mappen får inte läsa `spel` (regel 1), så raden rättas i F4.

**Vad proven har att visa.** CI får aldrig en riktig docka: `repo.ts` nekar 3D-filer och bilder i Git, och CI läser inga hemligheter. F3 skriver därför en liten **provdocka** i kod när provet startar, med standardens leder, ett bord och tre provspår. Filmen är ett ritat test som webbläsaren kodar själv.

| Bara på utvecklarens dator, med ett kommando | Talen står i PR:en |
|---|---:|
| Den riktiga dockan: bakningen högst 0,1 mm från figurmodellen, 100 000 trianglar, bilder 2048, 3 MB | F10, 2 |
| Alla spår i standard-1: ankare och hand mot filt | 5a |
| Kedjan dra kort, ge kort och hem till skon ur rörelsepaketet, för ett kort 1 och ett kort 2, på den riktiga dockan | F10 |

**Med webbläsare i CI.** Datorerna där saknar grafikkort. Proven kontrollerar logik och bild, aldrig fart. En lätt scen gav 1 till 4 bilder/s utan grafikkort (mätt). **Tak för hela webbläsarjobbet: 5 minuter, och det faller om taket spräcks.** Alla 124 platser vid frysningen hade i egen takt tagit 9,1 minuter (räknat), och jobbets gräns är 10.

| Prov | PR |
|---|---:|
| Bordet ritas. Varje filt ger olika färg på en känd punkt | 1 |
| Provdockan står rätt, en rörelse går klart, kortet hamnar på sin plats | 2 |
| Välj, byt, ladda om, öppna länken i ett nytt fönster: valen är kvar, den egna filen är borta och sidan säger det. Tangentbord och 320 px | 3b |
| Filmen är genomskinlig där masken är svart | 4b |
| `play()` nekas, filen är trasig, fliken är dold: kortet ligger ändå | 4a, 6b |
| Klicka plats 1, 4 och 7 och hoppa till sista rutan. Inget fel i konsolen, inget blockerat | 5b |
| Kartan ritas mot en känd lista: stadiernas summor, ett hål, en ruta med flera vägar. Tangentbord och 320 px | 5d |
| Ett klipp och dess grannar spelas på kartan. Konsolen är tom under säkerhetsregeln | 5e |
| Hel hand med docka och med film. Samma kort på samma plats i slutet | 6b |
| De fem beskeden för en egen docka | 7 |

Webbläsaren är datorns installerade Chrome, eftersom den fria varianten saknar H.264 (känt, inte provat här). Till F12 är inne körs proven i PR 1, 2 och 2b på utvecklarens dator.

**På en riktig telefon** (iPhone och en enkel Android)

| Prov | Godkänt när | Före |
|---|---|---|
| A: film med mask, två videoelement, bakgrund, bord och kort i 20 s. Sidan är klar; ägaren öppnar den på en iPhone och en enkel Android | Genomskinlig, utan svart blink, högst 2 % tappade rutor, skarv högst 200 ms, första bilden inom 3 s | PR 4b |
| Dockan i Telefon och Enkel | Minst 30 bilder/s i Enkel. Klarar den inte det visas stillbild | PR 5a |
| En hel hand, 10 minuter | Ingen omstart, ingen tydlig värme, minnet stabilt | 5.2 PR 6 |
| Filmdealern med strömsparläge på | Spelar, eller lägger korten direkt | PR 8 |

Filmen på dator (mätt i Edge): 0 av omkring 490 rutor tappade, skarv 42 till 43 ms, första bilden efter 0,9 till 1,1 s.

Dockan på dator: 82 302 trianglar, 2,13 MB, 74 bilder/s på en dator med sex gånger strypt processor. Grafikkortet var inte strypt. En enkel telefon är **skattad** till 9 till 27 bilder/s med skugga och över 30 utan.

## 6. Leveranser i ordning

**Förarbeten. De syns inte, men reglerna kräver dem för sig.** Ledaren tar dem. *Inne* betyder att leveransen ligger på `main` (30 december 2026).

| | Innehåll | Skäl |
|---|---|---|
| A | Telefonprovet av film, utanför repot. Klart på dator och på en iPhone i det största formatet. Kvar: de två mindre formaten och en enkel Android (fråga 9 i målbildens avsnitt 14) | Faller formatet på telefon väljs ett annat innan koden i PR 4b skrivs |
| F1 (inne) | `three` med typer | Nytt beroende går för sig |
| F2 (inne) | `@gltf-transform/*`, `meshoptimizer`, `sharp`. Bara för verktygen, utom avkodaren | Samma |
| F3 (inne) | Paketet `prov/klick` med `playwright-core`, provsidan och provdockan i kod. `verktyg/prov.ts` hoppar över mappen när den körs utan mapp, annars kör jobbet `kod` webbläsarproven utan startad app | Delas med 5.0, 5.2 och 5.3 |
| F4 (inne) | `granser.json`: nionde slaget, förbuden per klient och för dealerworkern med prov, och `vantar`. Kräver inget av etapp 4 | Ett ändrat kontrakt går in före koden |
| F9 | Måtten: format och kontroll för bord, bakgrund och scen, `innehall/bord/matt.ts`. **Inne på `main` (#1353):** 2 700 rader med prov (räknat), över riktmärket på 1 500 rader. Korten i hand 3 och 4 har storleken 0,6 av full storlek, omkring 38 × 53 mm, och ägaren får se det i PR 2b. Lämnat till F6: kolumner för bakgrundens vridning, spegling, oskärpa och ljus, och en fixtur som går igenom formatet. Kortplatser heter alltid med hand, till exempel `P2H1C1`, också för hand 1 (underlaget om studion och korten, ägarens skrivsätt). Kortens platser tas ur games `placering.ts`, `kortlagen.ts` och `level-2.ts:47-57`, inte ur `LIVE.cards`. Hand 3 och 4 räknas om med casinos sökregel, annars krockar 13 av 83 lägen (räknat, underlaget om klippmetoden). Prov: talen står utskrivna, och inget kort ligger på ett annat. Ägaren arbetar vidare i games, och nivåerna och kortplatserna är inte låsta (29 december): talen ska gå att ta in på nytt ur games utan att koden skrivs om. Efter F4 | Både bordet och figurmodellen läser måtten. Då går PR 1 och F5 samtidigt |
| F5 (inne) | Figurmodellen speglad ur games på `4819a13` med sina prov, namntvättad, utan nytt beteende: de tolv filerna och fyra till (`handmatt.ts`, `sarg.ts`, `hand.ts`, `rigg.ts`). Ett kommando för intag gör speglingen och skriver ett kvitto med avtryck, så att nästa frysning tas in på samma sätt (omkring 200 nya rader, skattat). Efter F9 | Omkring 2 640 rader utan prov (räknat) som annars gömmer det nya. Flyttad kod räknas inte mot gränsen på 1 500 rader |
| F13 (inne) | Härledningen, `innehall/rorelser/harled.ts`: ett kort räknas fram ur ett annat, med båda vägarna hem, till handbytet och till skon, och marker in är marker ut baklänges. Eget prov. Får platser och rörelse som argument och läser inget ur `spel`. Talen 60 filmade och 87 framräknade av standardens 161 (54 %) gäller games vid frysningen, före rörelsepaketet, och står aldrig i kod eller prov. Paketet har egna rörelser för korten till alla fyra händerna (PR 5c), så härledningen behövs bara för det paketet saknar | Vägen hem till skon saknades i games nivåer och skrevs som ny kod. Paketet har den för hand 1 och 2. Ett framräknat kort provas på dockan innan det används |
| F10 (inne) | Bakningen: `innehall/rigg/baka.ts` och `innehall/dockor/latt.ts`, med två lägen, docka och person. Källan till spåren är rörelsepaketet genom `lasSpar` (F14), inte spår kopierade ur games. Första provet är kedjan dra kort, ge kort och hem till skon för ett kort 1 och ett kort 2. Bakningen nekar en basdocka med ett annat avtryck än kvittots, och jämför mot paketets ankarbild. Bakningen fyller raden i `motion_bakes` (omkring 1 050 rader, skattat). **Beställt av etapp 6:** båda är funktioner, filer in och filer ut, och numret på bakningen är ett argument, så att de blir jobb utan att skrivas om (6.3-3 och 6.4-1). **Inne på `main` (#1389), prövad mot beställningen:** filer in och filer ut, men numret sätts av lagringen i 5a och är inget argument. Femton rörelser är bakade på den riktiga dockan, alla inom gränserna (mätt). Kvar: lednamnen följer med i den bakade filen, och det löses före den första dockan av en verklig person. Efter F2, F5, F5b, F13 och F14 | Verktygen granskas för sig, inte ihop med dockspelaren |
| F12 (inne) | CI-jobbet för webbläsarprov, med taket 5 minuter. Slutjobbet `CI` kräver det. Efter F3 och jobbet `databas` i etapp 4 steg 1 | Två PR:er ska inte skriva i `ci.yml` samtidigt |
| F6 (inne) | Databasfil `060` med tabellraderna i `granser.json` och klippens nya fält (se Ändringar i trädet), `handlingar.ts` med stadium och mål, `hand.ts`, typen `Moment`, klientpaketet med `index.ts`. En tabell lägger varje klipp i ett stadium; tomma stadier stryks, utom TILLBAKA, som står kvar tills ägaren har svarat (fråga 7 i målbildens avsnitt 14). **Kravet att det låsta är fast:** en låst scenversion pekar på en fast uppsättning klipp, med ett negativt prov. **Lämnat av F9:** kolumner för bakgrundens vridning, spegling, oskärpa och ljus, och fixturen rättad så att den går igenom formatet. Omkring 190 rader till för fälten och tabellen (skattat; kravet och det F9 lämnade är inte inräknade). Efter etapp 4 steg 1 och 2, som är inne | Som F4 |
| F7 (inne) | Scenlistan: `innehall/scener/lagring.ts` med `lasScenval`, `lasAllaScener` och `lasPublikScen`, och läsningen av valen bredvid `lasPublikScen`: dealers, bakgrunder och bord ur bolagets tilldelade scener, var för sig med bild (ledarens avgörande 30 december). En återkallad scen ger inga nya val. Provad mot fixturens två scener som rollen `webb`. Efter F9 och F6 | Bolagets lista och *Nytt spel* (5.3 PR 1 och 3a), spelets meny (5.2 PR 6b) och bordssidan (5.2 PR 3) skulle annars vänta på hela studiosidan |
| F8 (inne) | Bordets tider: `kontrakt/tider.ts` och provet mot listan, inget annat. Väntan innan ett drag är 4 700 ms, tiden per kort 2 500 ms och tiden per kort med överlapp 1 700 ms. Tiderna räknas ur paketets lista med F15:s kedjor, inte ur ett klipp per kort: hel giv 2,07 till 2,50 s, och överlapp högst 1,70 s (räknat). Provet blir rött om listan får en längre kedja. **Inne på `main` (#1393).** Efter F15 och etapp 4 steg 2 | Ett ändrat kontrakt går in för sig, och före 5.3 PR 3a, som fryser tiderna i varje utlagt spel |
| F11 | `@vercel/blob`. Efter etapp 4 steg 5. Ägarens ja till fillagren finns | Nytt beroende går för sig. Behövs bara i molnet |
| F14a (inne) | En rad i `json_i_innehall` i `granser.json` för `innehall/rorelser/paket/lista.json`, och den här planens rad om var nya rader får komma. Inget annat | Ett ändrat kontrakt går in före koden |
| F14 (inne) | Paketintaget: `node innehall/rorelser/ta-in.ts <mapp med uppackat paket> [--namnlista <fil utanför Git>] [--skriv]`. Läser ett uppackat rörelsepaket, prövar det med egen kod och skriver `paket/lista.json` och `paket/kvitto.ts`. `lasSpar` ger ett klipps rutor som F13:s `Spar` och sätter ihop kedjan till en hel giv. Inget antal står i kod eller prov, nyckeln är filens avtryck, och inga id:n, filnamn eller fri text ur paketet skrivs i Git eller i en utskrift ([rorelsepaketet.md](rorelsepaketet.md), avsnitt 3). **Inne på `main` (#1382):** omkring 2 900 rader med prov, utöver den skrivna listan och kvittot, över riktmärket på 1 500 rader. Granskningens åtta små fynd är rättade i F14b | Rörelsernas källa är paketet. Listan och kvittot går in före koden som läser dem |
| F15a (inne) | Kontraktet: `kravs` sant för `dra-kort`. Ankarets namn i `innehall/rorelsescheman/format.ts` är fri text och heter `Ankarnamn`. `prov/klipplista.ts` och `klipplista.json` i `spel/blackjack` är ersatta av F14:s lista, med `@scout/innehall-rorelser` som utvecklingsberoende. **Inne på `main` (#1384).** Efter F6 och F14 | Ett ändrat kontrakt går in för sig |
| F14b (inne) | Uppföljningen av paketintaget: granskarens åtta små fynd på F14 och ett nionde ur F15. `helGiv` prövar att kedjan börjar och slutar vid skon och kapar det sista klippet vid en inre skarv, så att dealerns kort 3 till 7 blir hela givar från skon till skon. `--skriv` kräver `--namnlista`, och namnlistan prövas också utan prickar. En rad med mål måste landa på just den kortplatsen. Spåret har gränser för storlek och radlängd. Kvittot bär ett avtryck av bordets mått, och provet blir rött om de ändras utan ett nytt intag. **Inne på `main` (#1394):** 634 rader med prov (räknat), och listan är oförändrad byte för byte. Efter F14 | Fynden rättas innan 5a läser hela givar |
| F15 (inne) | Vägarna: en ren graf över listan i `innehall/rorelser/paket/graf.ts`. Hela filmer kapas vid inre skarvar, lika rutavtryck räknas som ett segment, och kortaste kedjan mellan två ankare räknas fram. Prov i `spel/blackjack/prov`: varje handling finns i `HANDLINGAR`, hela rundor går att spela, täckning, luckor och minsta spelbara mängd räknas, och varje handling som provrundorna behöver har `kravs` sant. Ingen ny rad i `granser.json`. **Inne på `main` (#1385):** 889 rader med prov (räknat). Efter F14 och F15a | F8, 4a, 5a, 5d och 6a läser kedjorna |
| F15b (inne) | Kontraktet: `kravs` falskt för `fran-skon`, vägen från skon hem till vilan. Grundrundorna går att spela utan den filmen, eftersom handen kommer hem från skon i slutet av andra filmer. Därför krävs 86 klipp och inte 87 ur games vid frysningen. **Inne på `main` (#1393, samma PR som F8).** Efter F15 | Ett ändrat kontrakt går in för sig |
| F5b (inne) | Figurmodellen tas in på nytt på games `dbeffa6`, paketets ursprung: tre nya filer i `regler.ts`, och facit görs om. Omkring 120 nya rader och speglad kod (skattat). Efter F5 | F10 jämför mot paketets ankarbild, och då ska figurmodellen vara samma games som paketet |
| F16 | Paketet i fillagret: originalen fil för fil, och spåret per klipp som JSON. Ingen ny filtyp. Omkring 200 rader (skattat). Efter F11 och 3a, och först när en leverans behöver filerna i molnet | Paketmappen på egna datorn räcker till dess |

**Leveranser**

| PR | Namn | Innehåll | Kräver | Rader (skattat) |
|---:|---|---|---|---:|
| 1 (inne) | Bordet | Scenens grund, lätt bord, *Grön*, *Studio* och färg, provsidan | F1, F2, F3, F9 | 1 200 |
| 2 (byggs) | Dealern | Dockspelaren, tre lägen, uppmätta tal på den riktiga dockan. Två klipp i följd med olika ankarversion nekas | 1, F10 | 1 140 |
| 2b (inne) | Korten | Kortlagret: kort, baksida, vändning, insamling | 1 | 400 |
| 3a (inne) | Lagringen | Lagring för bord, bakgrunder och scener, `bildform`, `pekare`, den lokala filklienten, startinnehållet med rollen `studio`, alla rum, en låst scen av slaget *stillbild*. Syns inte i sig | F7 och etapp 4 steg 5, som är inne | 1 100, blev omkring 2 680 (räknat, #1390) |
| 3b | Grå studion | Sidan i studion med sju platser, valen i adressen, rum, *Lägg till*, och sko och slask under *Fler val* | 1, 3a, 5.0 PR 4 | 1 000 |
| 4a (inne) | Paketfilmen | `visning/scen3d/filmspelare.ts`: en bildkälla med två videoelement, bilden i samma rityta i kamerans siktlinjer, en grön nyckel som kalibreras mot paketets skarvbilder utan fast färg, ruta 1-regeln, och kortlagret tar över efter listans `tar` och `lagger`. En scen på provsidan spelar en rundkedja ur F15. Scenen startar utan paket, med en ritad bildkälla, eftersom CI öppnar varje scen. Med `--paket <mapp>` spelas paketets filmer, bara på en dator som har mappen | 2b, F14, F15 | 900, blev omkring 2 040 (räknat, #1392) |
| 4b | Filmen | Formatet för filmklipp med de nya fälten, mask, *Prova egna filmklipp*. Bildfrekvens, storlek, utsnitt och sätt för genomskinlighet läses per klipp, och klipp med olika generation blandas inte | 3b, A, 4a | 950 |
| 5a | Scenerna | standard-1 ur rörelsepaketets lista (F14), inte ur games `rorelseschema.json`. Ett kort är en kedja av upp till tre segment, inte ett klipp, och går från skon till skon. Dealerns kort 3 till 7 går förbi skon till vilan, och `helGiv` kapar dem vid skon (F14b, inne). `required` fylls ur `HANDLINGAR.kravs`. Parkerade klipp får nivå 4. Minsta spelbara mängd räknas av F15. Provet som spelar hela rundor. Den läsbara raden med prov. Förval i standard-1. Resten av lagringen. `provaScen` för docka, som nekar en scen med raderad fil eller obakad rörelse. Tre låsta scener. **Beställt av etapp 6:** `innehall/personer/lagring.ts` med bara `taDealerlas`, `lasScenunderlag` som tar dealerlåset delat när transaktionen skriver, `skapaDealer(tx, { namn, slag, person, agare })` i `innehall/dockor/lagring.ts` (startinnehållet använder den) och `innehall/rigg/lagring.ts` (avsnitt 4) | 2, 3a, F14, F15 | 1 750. Beställningen är omkring 320 av dem |
| 5b | Klicka ett kort | Rutnätet och det som saknas. En ruta visar så många vägar som listan har, till exempel hel giv och överlapp | 2b, 3b, 5a | 940 |
| 5c (inne) | Hand 3 och 4 | Ägarens paket har egna rörelser för korten, delningarna och vägarna hem i hand 3 och 4, så inget räknas fram i förväg och casinos rörelser tas inte in. Reglerna som sade att de saknas är borta: i täckningsprovet, *Beställ ett klipp* och steg 4, där alla fyra händerna går att trycka på. En delning från en annan hand än den närmast före säger källhanden i momentet. Den har ingen rad i schemat än, så där gäller trappan, tills databasen får ett fält för källhanden (5.1-5c-dorrar). Dealern gör delningen i studion. Vid spelbordet väljs ingen delning, inte heller den till hand 2, så länge `dela` står i `BYTER_KORT` (`klient/scenplanen.ts`) | 5a, F13, F14 | 520 (inte omräknat) |
| 5d (inne) | Kartan | Kartan i steg 3, bara läsning: stadier, rutnät, hål och högerruta. **Beställt av etapp 6:** kartan får listan med lägen som argument, och högerrutan är delad i en fil per del | 5a, 5.0 PR 4 | 750 |
| 5e (inne) | Spela på kartan | Klippet och dess grannar spelas på kartan. Säkerhetsregeln för 3D får steg 3. Bara docka, film kommer med PR 8 | 2, 3a, 5d | 400 |
| 6a | Ordningen | Händelser till moment, klippval, reservtrappa, provrundans dörr. Slumpen bland varianter. Av regissören byggs bara sömmen: valet av variant är en funktion med slumpen som förval och ett frivilligt argument. Överlapp väljs bara när nästa kort är säkert, annars hel giv. Syns på provsidan: en inspelad hand spelas | 2b, 5a, F8, 5.2 PR 0, etapp 4 steg 6 | 1 360 |
| 6b | En hel hand | *Spela en hel hand* i studion, högerspalten, ljud, provrundans rutt | 4b, 5b, 6a, och `synligtLage` och `synligPresentation` ur etapp 4 steg 7 del A (ren kod, väntar inte på spelservern) | 700 |
| 7 | Egen docka | *Prova egen docka* med fem besked, också *Handprofil saknas*: dockan visas stilla men delar inte, och scenen går inte att låsa. Eget bord, sko och slask | 5b (hela handen: 6b) | 1 130 |
| 8 | Filma dockan | Kommandot som filmar den neutrala dockan med mask. Först en hel tagning i ett svep, kort 1 till plats 1 till 4 med hem till skon varje gång (T1 i klippmetoden), kapad vid ankarna, i stället för fem lösa klipp. Metoden skrivs på varje klipp. Tiden mäts på en maskin utan grafikkort. Neutral filmdealer och låst filmscen. **Beställt av etapp 6:** kommandot behåller hela tagningens film och skriver snitten som en lista, som 6.4-3 gör en tagning av i 6.5:s format | 4b, 6a | 1 200 |

Summa omkring 14 700 rader med prov, utöver förarbetena (skattat). Av dem kommer 1 900 ur underlagen 30 december: 1 100 för kartan (5d och 5e) och 800 i leveranser som redan fanns. Rörelsepaketet lägger till omkring 300 rader i leveranserna (4a och 4b i stället för PR 4), alltså omkring 15 000, och omkring 2 150 rader i förarbetena (F14a, F14, F15a, F15, F5b och F16; F14b och F15b kom sedan och är inte med i skattningen). Beställningen från etapp 6 lägger till omkring 430 (320 i 5a, 50 i 5d och 60 i 8), alltså omkring 15 400 (skattat).

**5a gick in i tre delar** (#1472, #1480 och #1499) och räknas som en rad. Riktmärket på 1 500 rader är ersatt 31 december, se [protokollet](../PROTOKOLL.md), Beslut.

**Ändrat av rörelsepaketet (30 december).** PR 4 är delad i 4a och 4b, och raderna för 5a till 5c är omskrivna. För tre rader till gäller dessutom det här ([rorelsepaketet.md](rorelsepaketet.md), avsnitt 4):

| PR | Ändring |
|---:|---|
| 5d | Kartan läser listan: parkerade klipp visas som bortvalda, och otolkade rader syns |
| 6a | Ett kort är upp till tre moment. Vägen hem väljs i A3: till A2M bara när nästa kort är säkert, annars till skon. Trappan är vardag för marker, försäkring och hand 3 och 4, som paketet saknar |
| 8 | Rörelserna kommer ur paketets spår. Paketets filmer är facit: samma ruta ska visa samma pos |

**Samtidigt**

| När | Vad |
|---|---|
| Direkt, medan etapp 4 byggs | F1 till F10, F5b, F12, F13, F14a, F14, F14b, F15a, F15, F15b, 1, 2b och 4a är inne. 2 byggs. A |
| Efter etapp 4 steg 1 och 2, som är inne (30 december) | F7 och F8 är inne |
| Efter etapp 4 steg 5, som är inne (30 december) | 3a är inne. 5a när också 2 är inne, sedan 5c. Inget av dem väntar på inloggningen |
| Efter 5.0 PR 4 | 3b, sedan 4b och 5b på en gång, och 7. Kartan 5d när också 5a är inne, sedan 5e |
| Efter etapp 4 steg 6 | 6a, sedan 6b och 8, och 5.2 PR 6 |

Längsta kedjan till dockan vid spelarens bord: 2 → 5a → 6a → 5.2 PR 6. F10, F5b och F14 är inne. PR 2 väntar inte på etapp 4. Kortaste vägen till en hel runda med paketets filmer på egna datorn, F15 → 4a, är klar.

**Så krockar de inte**

| Delad fil | Regel |
|---|---|
| `page.tsx` i steg 4 | PR 3b lägger sju platser. Varje PR fyller sin egen fil |
| `page.tsx` i steg 3 | 5.0 PR 4 lägger den tomma sidan. PR 5d fyller den, och PR 5e lägger spelaren i en egen fil |
| `startinnehall.ts` | En fil per slag i `jobb/startinnehall/`. PR 3a skapar listan |
| `visning/scen3d/index.ts` | Dörren `skapaUppspelare` finns från PR 1 med bara bordet. Docka och film kopplas in på var sin rad |
| `granser.json` | Nya rader bara i F4, F6 och F14a (listan i `json_i_innehall`), och de namngivna raderna i `aldrig_i_webblasaren`. En byggare får stryka sin egen rad i `vantar`. Krockar två går den sista in med båda strukna |
| `package-lock.json` | Den som mergar sist kör om låsfilen |

**Bordets tider, räknade ur rörelsepaketets lista (5.1 F8, inne).** Budget = väntan 4,7 s + antal kort × 2,5 s. Med överlapp är tiden per kort 1,7 s. Provtalen var 4,0 och 3,0 s.

| Händelse | Rörelserna | Bordet väntar | Fart | Rörelserna med överlapp | Väntan med tiden för överlapp | Fart |
|---|---:|---:|---:|---:|---:|---:|
| Giv, 1 plats | 8,40 s | 14,7 s | 0,57 | 7,53 s | 11,5 s | 0,66 |
| Giv, 3 platser | 17,33 s | 24,7 s | 0,70 | 13,60 s | 18,3 s | 0,74 |
| Giv, 7 platser | 33,93 s | 44,7 s | 0,76 | 24,17 s | 31,9 s | 0,76 |
| Ett kort till | 3,33 s | 7,2 s | 0,46 | 3,33 s | 6,4 s | 0,52 |
| Delning och två kort | 6,43 s | 9,7 s | 0,66 | 5,57 s | 8,1 s | 0,69 |
| Vändning och fem dealerkort | 12,67 s | 17,2 s | 0,74 | 12,67 s | 13,2 s | 0,96 |
| Giv till 1 plats, titt och vändning | 15,03 s | 14,7 s | 1,02 | 14,17 s | 11,5 s | 1,23 |
| Titt och vändning, inget kort | 5,83 s | 4,7 s | 1,24 | 5,83 s | 4,7 s | 1,24 |
| Kort och vändning | 7,97 s | 7,2 s | 1,11 | 7,97 s | 6,4 s | 1,24 |
| Kort, vändning och ett dealerkort | 10,40 s | 9,7 s | 1,07 | 10,40 s | 8,1 s | 1,28 |
| Delning och vändning | 11,07 s | 9,7 s | 1,14 | 10,20 s | 8,1 s | 1,26 |

- **Så är talen valda:** de längsta kedjorna är 4,67 s (vändningen, från vilan till skon), 2,50 s per kort och 1,70 s per kort med överlapp, avrundade uppåt till hela hundratal ms.
- **De fem sista händelserna är längre än väntan**, för väntan rymmer den längsta av sakerna och inte två i rad. Dealern spelar dem fortare, högst 1,24 gånger (1,28 med tiden för överlapp). Gränsen är 1,5. Ska allt rymmas i vanlig fart behövs en väntan på omkring 6,1 s.
- **Överlapp är inget krav.** Tiden för överlapp (`KORT_MED_OVERLAPP_MS`) används först av ordningen (6a), bara för kort som har en sådan film, och den fryses inte i spelversionen. I dagens lista saknar alla dealerns kort film med överlapp.
- **Svep, försäkring och insamling är inte med.** Räknade för sig når de högst 1,12 gånger farten, och 1,38 med tiden för överlapp. 6a avgör om svepet ligger i samma väntan som given.

Ett spel som lades ut före bytet behåller de gamla tiderna tills någon publicerar om det. Ser farten konstig ut när hela handen går att titta på (6b) höjs tiden, inte farten, i ännu en liten PR.

**Klart när**

| Krav | PR |
|---|---:|
| Samma kort ger samma moment med docka och film | 6a |
| Rundan går klart med alla klipp borttagna | 6a |
| Två grannar delar till fyra händer, och inget liggande kort byter plats | 5c, 6a |
| Kartan visar varje klippkort i den intagna listan, och varje hål har ett skäl | 5d |
| En hel runda spelas i ordning utan att ett klipp slutar där nästa inte börjar | 5a |
| Samma hand går med film vid spelarens bord | 8 och 5.2 PR 7 |

**Kan strykas utan att etappen faller, i den här ordningen:** ljudet i 6b, eget bord, sko och slask i PR 7, stega och halv fart, uppspelningen på kartan (5e). **Bara ägaren kan stryka** *Prova egna filmklipp* (PR 4b), *Prova egen docka* (PR 7) och filmdealern (PR 8), eftersom han bad om dem.

## 7. Risker, och det som lämnas till etapp 6

Sannolikhet (S) och påverkan (P) 1 till 5, **skattat**.

| Risk | S | P | Vad planen gör |
|---|---:|---:|---|
| Etapp 4 steg 6 byggs utan delning, dubbling, titt, försäkring och handnummer, fast förplanen har dem | 2 | 4 | Ledaren jämför dörren innan steg 6 går in. PR 1 till 5c går ändå |
| Filmdealern saknar klipp för många handlingar | 4 | 4 | Trappan lägger kortet ändå. Startdealern filmas av dockan, som har allt |
| Telefonens grafik räcker inte | 3 | 5 | Läget Enkel, sedan stillbild. Provas efter PR 2, inte sist |
| Film med mask eller två videor fungerar inte på iPhone | 3 | 5 | Prov A före PR 4b. Faller det väljs ett annat format. *Prova egna filmklipp* byggs ändå, eftersom studion körs på en dator. Dockan bär etappen |
| Kort för hand 3 och 4 överlappar grannens | 4 | 3 | Räknat i F9, som är byggd: korten ryms utan krock när de har storleken 0,6. Ägaren får se storleken i PR 2b |
| Kedjan från games docka till bakad fil är prövad i F10 på femton rörelser och i sidoprovet på 72 klipp (mätt), men inte på hela listan | 2 | 4 | 5a bakar hela listan. Marginalen är liten på ett par kort: handen ligger som lägst under 0,01 mm över filten |
| Delningen till hand 3 och 4 saknar rörelse | 3 | 3 | Trappan gäller tills ledaren har avgjort hur delningen får sin rörelse |
| Vägen hem till skon ser fel ut på dockan. Rörelsepaketet har den för hand 1 och 2, men för ett framräknat kort är den ny kod i `harled.ts` | 3 | 4 | F13 är inne, med prov på kort 2 till 7 och båda vägarna hem. F10 är inne och har bakat kedjan dra kort, ge kort och hem till skon ur paketet, för ett kort 1 och ett kort 2 |
| Kartan blir svår att överblicka | 3 | 2 | Ett rutnät per stadium, ett mål per ruta, högerrutan först vid klick. Antalet läses ur den intagna listan |
| Ägaren ser över nivåer och klipp utöver nivå 1 till 3, och listan ändras | 4 | 2 | Inget tal är skrivet i kod eller prov. Nästa intag räknar om |
| Rörelser i upp till 1,24 gånger farten (1,28 med tiden för överlapp) ser stressade ut | 3 | 3 | Titta i 6b. Talen kan justeras i en liten PR |
| Säkerhetshuvudena eller fillagrets regler stoppar film i 3D | 3 | 3 | Provas mot det riktiga lagret så fort F11 är inne |
| Fillagren är inte skapade när en leverans behöver dem | 2 | 3 | Ägarens ja finns. Ledaren säger till när F11 behöver dem. Lokal mapp bakom samma dörr till dess, och på webben syns bord och kort utan docka |
| Ett personnamn hamnar i det publika repot, i en kommentar eller ett id | 3 | 5 | Namntvätten före första committen, namnlistan mot hela ändringen, granskaren intygar. Repoprovet nekar media |
| Två dealers rörelser ligger till grund för 148 av 215 spår, och för dockans mått (mätt), och rättigheterna är oklara | 4 | 3 | Märket sitter på scenen. Publiceringen spärrar skarp drift, och chefen och utvecklaren ser varför |
| Kortens framsidor har en annan licens än väntat | 2 | 3 | Licens per fil läses före PR 2b. Reserv: egna ritade kort |
| Webbläsarprovet blir långsamt utan grafikkort | 3 | 2 | Tak 5 minuter, liten yta, ingen fart mäts, alla kortplatser i Node |

**Lämnas till etapp 6**

| Vad | Skäl |
|---|---|
| Spara, ångra, låsa och lägga ut i studion (KRAV 20) | Etapp 5 sparar inget i steg 4. Valen följer med i adressen |
| *Lägg till* i biblioteket, uppladdning, *Bygg som docka* | Kräver jobb och molnlager |
| Förarbete före `skyddad`:s transaktion, och de tre gamla fallen i `studio-admin-api` (rad 285, 302, 316) | Etapp 4 lämnar dem till "den första uppladdningen". Etapp 5 laddar inte upp något: *Prova egen docka* och *Prova egna filmklipp* stannar i webbläsaren |
| Film och dockor av personer | Kräver samtycke och full radering |
| Köpt genererad film. Något förbud har aldrig funnits: det är en metod bland andra (ägarens svar 30 december). Fälten för metod finns från PR 4b och fil `060` | Köpet kommer sist i etapp 6. Varje köp kräver ägarens ja när det är dags, med skattad kostnad, och samtycke och full radering. Det första som köps är skarvprovet, T1 och T2. Före första köpet görs ett lokalt prov utan kostnad, först i 6.8: samma giv delas på person A:s docka i gamla och nya versionen av games, eftersom handledens väg bär den gamla grunddockans mått |
| Kartan som skrivbar: beställa ett klipp som saknas, och ta emot en färdig docka | Etapp 5 läser bara. Bakningen av rörelser körs som jobb från Studion, inte i games (ägarens ja 30 december) |
| Verktygen som jobb i dealerworkern | Körs som kommandon till dess |
| Jobbet som raderar filer | Etapp 6 steg 3 |
| Resten av casinos skor och slaskar, och val av stol | De målade syns rätt bara från en kamera, och det finns en stol |
| Egna tider per scen | Förvalet räcker |

**Inte kontrollerat:** bildernas licens mot originalen (registret har källa och licens för alla 20), om det publika lagret svarar rätt på delhämtning av video, och hur en riktig telefon klarar scenen. Sidoprovet för games är klart: den neutrala dockan går att baka och spela, och hela nivå 1 blev 0,85 MB med 81 leder (mätt). Tre av telefonprovets sju klipp kommer från en annan version av games, så klipp ur de två får inte blandas. Sidoprovet för film är klart på dator: riktig telefon, ljud, sju platser och mer än tre kort är inte provade. **Inte lästa** är fyra saker i [klippmetoden](../malbild/klippmetoden.md): delning, hand 2:s kort 2 och nivå 3:s gester i köpt film, och insamling av delade händer i games. Ingen har letat efter dem, och planen räknar inte med dem.
