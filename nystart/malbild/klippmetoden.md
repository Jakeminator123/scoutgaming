# Klippmetoden: från tre bilder till klipp i korten
Läst 29 december 2026: games `4819a13`, casino `27cce132d`, gamla `09a3002b` och mappen med det bra klippet (förlagan). Rättad efter tre granskningar. Införd 30 december med ledarens avgöranden och dina svar samma dag. Inget är beställt. Av följderna i avsnitt 9 ligger F5, F6, F9 och F13 på `main`. **Ditt rörelsepaket från 30 december har ersatt en del:** dockans rörelser kommer ur paketet, det har vägen hem till skon och egna rörelser för korten till hand 1 och 2, och ankarna läses ur dess lista. Säger ett stycke här annat gäller paketet ([rorelsepaketet](../etapp-5/rorelsepaketet.md)). **Så läses talen:** *uppmätt* står i ett kvitto eller en mätning. *Räknat* är en skattning som är uträknad ur källornas filer. Alla andra tal om tid, krediter, pengar, rader, avstånd och risk är *skattning*. **Antal klipp, klippkort och givar gäller games vid frysningen (`4819a13`) och räknas om vid nästa intag.** Filer utan prefix ligger i `nystart/`, med radnummer från commit `b03180c42`. Studion och klippkorten står i [studio-och-kort](studio-och-kort.md), och hur en scen läggs ut till ett bolag i [scen-och-bolag](scen-och-bolag.md).

## 1. Slutsats för ägaren
1. **Din idé håller.** Nästan exakt så gjordes ditt bra klipp.
2. **Nivå 1–3 i games är grunden** (ditt svar 30 december). Ingen grunddocka tas från casino: dockan och rörelserna kommer ur games. Fler nivåer och klipp är öppet och ditt att se över.
3. **Dockan spelar först alla rörelser i 3D.** Det kostar inget. Där tittar du och säger ja.
4. **Tre bilder av personen blir verklighetstrogna ankarbilder.** Tretton, räknat före rörelsepaketet. De sparas och används varje gång.
5. **Hela sekvenser filmas, aldrig halva givar.** Datorn räknar fram var varje klipp ska kapas, och du ser snittet.
6. **Första kortet till varje plats filmas. Kort 2–7 görs ur det.** Handen måste flyttas med kortet, annars släpper den på fel ställe. I film är det visat för en enda dealer.
7. **Split filmas för sig:** en rörelse och ett kort per plats.
8. **Vägen hem till skon** när inget nytt kort ska delas saknades i nivåerna. Utan den hoppar dealern så fort en spelare tar ett kort. Den finns i ditt rörelsepaket.
9. **En filmad person kostar cirka 45–56 USD i 1080p** (skattning). Rörelserna till en 3D-docka kostar 0, och själva dockan 1–2 USD (skattning). **Köpt film är en metod bland andra:** något förbud har aldrig funnits (ditt svar 30 december). Varje köp kräver ditt ja när det är dags, med skattad kostnad. Fälten för metod läggs in nu, och köpen kommer sist i etapp 6. Först ser du metoden på den neutrala dockan i etapp 5.
10. **Säg till om något är fel.** Du låste games till en äldre kopia, och 29 december sen natt sa du att den bästa logiken finns i games. Ledaren läser det som ett byte till den nyare kopian (`4819a13`) och dess kortplatser. Det är en tolkning (målbilden avsnitt 14, fråga 8). Ditt bra klipp är förlaga för metoden men kan inte blandas med de nya klippen: handen vid skon står 16 cm bort (uppmätt, games: rorelser/README.md:43).

### Läget 30 december
Dina svar och ledarens avgöranden 30 december. Två frågor är öppna (avsnitt 11), och ingen av dem stoppar arbetet.

| Sak | Så gäller det |
|---|---|
| Nivåerna | Nivå 1–3 i games är grunden (ditt svar). Fler nivåer och klipp är öppet: vilka de blir och hur de sätts samman ser du över |
| Antal | Inga fasta antal. Planer och prov räknar mot den intagna listan, som nu är rörelsepaketets, inte mot ett utskrivet tal |
| Kort 2–7 | Logiken som räknar fram klipp ur redan filmade klipp ska vara med (ditt svar, avsnitt 7). Regeln med båda vägarna hem, `harled.ts`, är 5.1 F13 (inne). För dockan behövs den bara för kort som rörelsepaketet saknar, först hand 3 och 4 |
| Casinos grunddocka | Tas inte in (ditt svar). Dockan och rörelserna kommer ur games. Ur casino tas utseendet, bordet med kameran och ringarna, och filmspelaren |
| Bakningen | Körs som jobb från Studion, inte i games (ditt ja) |
| Skrivsättet | `<STADIUM> <ingångsankare>-<placering>-<utgångsankare>[-<ord>]`, ledarens avgörande efter ditt förslag (avsnitt 4) |
| TILLBAKA och klipp som slutar vid kortet | Står kvar tills du har svarat (målbilden avsnitt 14, fråga 7). Att stryka dem ändrar ditt beslut 2 december |
| Överlapp | Inget krav. Förslaget om högst 25 s för ett fullt bord gäller dealrar med överlapp. Utan överlapp tar ett fullt bord cirka 34 s (räknat) |
| Köpt, genererad film | En metod bland andra: något förbud har aldrig funnits (ditt svar). Varje köp kräver ditt ja när det är dags, med skattad kostnad. Fälten för metod läggs in nu. Köpen kommer sist i etapp 6, efter samtycke och full radering. Skarvprovet är T1 och T2, det första som köps: omkring 508 krediter i 1080p (skattning). Resten köps efter det (avsnitt 6) |
| Prov före första köpet | Samma giv på person A:s docka i gammal och ny version av games, lokalt och utan kostnad. Det provar handledens väg, som bär den gamla grunddockans mått, och står först i 6.8 i listan för etapp 6 |
| Det låsta är fast | En låst scenversion pekar på en fast uppsättning klipp. Ett nytt klipp eller en ny variant ger en ny version under huven, så scheman får växa (avsnitt 8) |
| `kortfoljd.ts` | Följer med från casino, för 6.5 behöver den för att räkna fram kort 2–7 ur film |
| Inte läst | Fyra saker: delning, hand 2:s kort 2 och nivå 3:s gester i köpt film, och insamling av delade händer i games. Ingen har letat efter dem, och de står kvar som inte lästa |

## 2. Kedjan
| Steg | In | Ut, sparas | Var | Vem avgör | Koden i dag | Kostnad (skattning) |
|---|---|---|---|---|---|---|
| 1. Referensbilder | Skanning, film eller foton. **Samtycke först** | Porträtt, halvfigur, helfigur | Skapa dealer | Du, varje bild | casino: personen/ny_dealer.py | 30 krediter (uppmätt) |
| 2. Docka | Bilderna och mått | En 3D-fil med skelett | Skapa dealer | Du | games: motor/bygg.py | 1–2 USD |
| 3. Ankarvarv | Dockan | En kort 3D-film förbi alla ankare | Studion | Maskinen | casino: personen/ny_dealer.py:127 | 0 |
| 4. Ankarbilder | Steg 1 och dockans ruta i varje ankare | 13 bilder | Studion | **Du, varje bild** | casino: filmen/inspelning/setbilder.ts:48-70 | Cirka 111 krediter |
| 5. Hela sekvenser i 3D | Rörelserna i nivå 1–3 | Dockans film, och rutan för varje ankare | Studion | **Du ser dem i spelets vy och säger ja** | casino: filmen/setfilm.ts:203-209, games: studio/server/film.ts | 0 |
| 6. Köp | Steg 4, steg 5 och en text | En tagning, i original | Studion | Ditt ja per beställning, med högsta pris | casino: filmen/setfilm.ts, filmen/runway-api.ts | 28,2 krediter/s i 1080p, 65,8 i 4K |
| 7. Kapning | Tagningen och rutorna | Ett klipp per rörelse | Studion | Maskinen räknar. **Du ser snitten** | casino: lagret/filmregister.ts:304-311, games: produktion/klipp.ts:65-83 | 0 |
| 8. Räkna fram | Klippet med första kortet | Kort 2–7 | Studion | Maskinen, sedan du | Docka: games: studio/level-1/giv.ts. Film: casino: filmen/efterarbete/ och filmen/giv/ | 0 |
| 9. In i klippkortet | Klippet | *Ny, inte granskad* | Studion | Det lägger sig självt. Du väljer bara om kortet redan har ett förval | Finns inte (studio-och-kort.md, *Lägga ett klipp i ett klippkort*) | 0 |

- En kredit är 0,01 USD. Priset per sekund: casino: filmen/fullmakt.json:35-36. **En docka utan köpt film** hoppar över steg 3, 4, 6 och 7. Varje rörelse bakas direkt till ett klipp. Bakningen körs som jobb från Studion, inte i games (ditt ja 30 december).
- **Rätta felen i steg 5.** Där kostar det inget, och "dockans fel blir filmens" (casino: filmen/METODEN.md:294).
- **Dockans film spelas in ur de uträknade spåren, aldrig direkt ur banken.** I banken ligger kort 1 upp till 61 mm fel på plats 1, 2, 6 och 7 (räknat). Prov före köp: kort 1 ligger på sin plats i `matt.ts`.

### Din bild mot hur förlagan gjordes
| Du sa | Svar | Så är det |
|---|---|---|
| Nivå 1, 2 och 3 innehåller ungefär alla klipp som behövs | Ja, nästan | Vägen hem till skon saknades. Den finns i rörelsepaketet (avsnitt 3) |
| "Här kanske jag i stället vill använda rörelsefilerna" | Ja | Nio rörelsefiler i följd styrde dockan i förlagan (förlagan: 8-kvitton/planen.json) |
| Vi spelar in 3D-klipp och märker exakt när de passerar ankarna | Nästan | Ingen märker. Sista rutan i varje rörelse *är* ankaret, och datorn lägger ihop längderna |
| Dockan ställs vid 10–15 ankarbilder | Ja, nästan | Dockan spelar en kort 3D-film förbi ankarna, och rutorna tas ur den. Fyra av förlagans sex bilder gjordes så |
| Tre referensbilder ger ankarbilderna, och de sparas | Ja | Bilden vid skon görs ur de tre. De andra görs ur den, så att ansikte och kläder blir lika |
| Hela sekvenser, så att vi inte stannar mitt i | Ja | En film på 11 s blev tio klipp (uppmätt) |
| P1H1C1–P7H1C1 blir resten av korten | Ja | Det är metodens kärna (avsnitt 7) |
| "Bara flytta upp korten lite mot dealen" | Nästan | Handen måste med. På plats 1, 2, 6 och 7 går kort 2 och 3 först åt sidan |
| Vid split spelas rörelsen in | Ja | En egen rörelse per plats |
| Första utdelningsklippet blir en ny uppsättning | Ja för dockan, delvis för film | Den delade handen ligger för långt bort i film. Ett kort per plats filmas där |

### Bra att veta om förlagan
- **Pris:** filmen kostade 724 krediter, med bilder 805 och med ett första prov 1 077 (uppmätt, förlagan: 8-kvitton/bestallningar-och-krediter.json). Den är i 4K. Ledarens förval är 1080p, och du får jämföra samma sekund i båda först.
- **Filmen vet inte när ankaret kommer.** Den får bara bildernas ordning. Rutan räknas efteråt, och alla låg inom 2 rutor (uppmätt, grovt och på en enda film).
- **Den klipptes också vid kortet.** Sex av tio klipp börjar eller slutar där. Ny köpt film kapas som hela givar, så att ingen skarv hamnar när handen ligger på kortet.

## 3. Grunden: nivåerna och rörelserna
- **Rörelserna är grunden, inte dockan.** Du såg rätt: vaden på person A är 5,8 cm kortare än grunddockans och höften 3,9 cm lägre (räknat). Rörelsen bar grunddockans mått.
- **Ingen grunddocka tas från casino** (ditt svar 30 december). Dockan och rörelserna kommer ur games, nivå 1–3. Ur casino tas utseendet, bordet med kameran och ringarna, och filmspelaren.
- **Det mesta är rättat i games `4819a13`:** ben, bål, armbågar och fingrar följer personen. Handledens väg är fortfarande grunddockans. **Ingen har sett en riktig person i den versionen än.**
- **Prov före första köpet:** samma giv på person A:s docka i gammal och ny version av games, bredvid varandra. Lokalt, 0 krediter. Det provar handledens väg och står först i 6.8 i listan för etapp 6 (studio-och-kort.md).
- **Nivå 1–3 är grunden (ditt svar 30 december).** Fler nivåer och klipp, kanske de resterande eller andra, är öppet: vilka de blir och hur de sätts samman ser du över. Därför tas listan in som data, och inget prov räknar mot ett utskrivet tal.

| Ur games | Rader (räknat) | Blir | Leverans |
|---|---:|---|---|
| Rörelserna: ditt rörelsepaket, i stället för `rorelser/bank.json` | – | En lista och ett kvitto i `innehall/rorelser/paket/`. Filmer och spår stannar utanför Git | F14 (inne) |
| Listorna: paketets lista, i stället för `level-1.ts`, `level-2.ts` och `level-3.ts` | – | `standard-1.ts` | PR 5a |
| Kortens platser: `placering.ts`, `kortlagen.ts`, dealerns rad i `level-2.ts:47-57` | 163 | `innehall/bord/matt.ts` | F9 (inne) |
| Kort 2–7 ur kort 1: `studio/level-1/giv.ts` | 143 | `innehall/rorelser/harled.ts`, med vägen hem | **F13** (inne) |
| Kroppen: figurmodellen, `handmatt.ts`, `sarg.ts`, `hand.ts`, `rigg.ts` | 2 640 | `innehall/rigg/` | F5 (inne) |

### Vad nivåerna täcker
Antalen gäller games vid frysningen, före rörelsepaketet (räknat). Maskinen räknar dem ur paketets lista, så de ändras när du lämnar ett nytt paket.

| Händelse | Nivå | Klipp i games | Klipp i standarden | Krävs |
|---|---:|---:|---:|---:|
| Vila: 17 slingor, 1 övergång | 1 | 18 | 18 | 18 |
| Till skon, dra kort, hem till vila | 1 | 3 | 3 | 2 |
| Kort till spelare, **från skon till skon** | 1 | **0** | 49 | 49 |
| Kort till spelare, överlapp: nästa kort dras samtidigt | 1 | 49 | 14 (kort 1 och 2) | – |
| Dealerns kort 1 och 2 | 1 | 2 | 2 | 2 |
| Vända dolda kortet | 2 | 1 | 1 | 1 |
| Dela, ett per plats | 2 | 7 | 7 | – |
| Hand 2, kort 2–7 | 2 | 42 | 42, från skon till skon | – |
| Dealerns kort 3–7 | 2 | 5 | 5, kapade vid skon | 5 |
| Insamling, ett svep i nio delar | 2 | 9 | 9 | 9 |
| Svep, erbjud försäkring, titta, sjunk ner, peka på plats 1–7 | 3 | 11 | 11 | – |
| Försäkring och marker, ut och in | 3 | 28 | 28 | – |
| **Summa** | | **175** | **189** | **86** |

- **Vid frysningen är kravet 86 klipp på 71 klippkort.** Det var 87 och 72 tills 5.1 F15b (30 december): vägen från skon hem till vilan krävs inte, eftersom handen kommer hem i slutet av andra klipp. Det nya är att de 49 korten slutar vid skon. En filmad dealer klarar kravet med 72 klipp: tre viloslingor räcker, och de andra 14 är varianter.
- **Därför måste vägen hem in.** Motorn ger ett kort i taget när spelaren tar kort (gamla: services/game/games/blackjack/round.mjs:192-211). Då får inget nytt kort ligga i handen medan dealern väntar.
- **Games vet om det:** "Saknas besked går dealern till redo vid skon" (games: rorelser/README.md:29). Banken har 89 hela givar från skon till skon (räknat), men de lägger kortet på casinos platser. Rörelsepaketet har vägen hem på games platser, för varje givet kort till hand 1 och 2.
- **Överlapp är ett snabbspår, inget krav.** Det väljs när nästa kort är säkert och sparar 0,8 s per kort: cirka 11 s vid fullt bord, knappt 2 s för en spelare (räknat). Utan det tar fullt bord cirka 34 s (räknat). Förslaget om högst 25 s (malbild/scenytan.md:140) gäller dealrar med överlapp.
- **Hand 3 och 4** saknas i rörelsepaketet. Om givarna dit räknas fram med F13 (PR 5c) eller kommer i ett senare paket är fråga 13 i målbilden. Casinos rörelser till hand 3 och 4 är gjorda på casinos grunddocka och tas inte in. Hur delningen dit får sin rörelse är inte avgjort, och till dess gäller trappan (malbild/scenytan.md, avsnitt 4, regel 9). Den tar också 21 ovanliga delningar, som saknar rörelse även i casino. En filmad dealer delar till två händer, och sedan tonas korten fram. De 14 delningarna i film kostar minst 12 USD till (skattning) och ingår inte i priset. **Saknas också:** kort 8 och senare (tonas fram), insamling av delade händer (inte läst) och blandning (inget klipp). Dubbling är ett vanligt nästa kort.

### Så tas det in medan games rör sig
1. **Frys en commit.** Kroppen speglas med ett kommando: samma filnamn, inga personnamn, kvitto med avtryck. Dina nyare ändringar tas in med samma kommando, när du säger till.
2. **Rörelserna tas in som ett paket av färdiga resultat**, med ett kommando (F14, inne). Vila, tempo och gester är redan inräknade. Bara regeln för kort 2–7 är flyttad som kod.
3. **Paketets lista är listan över nivåer och klipp.** Antalen räknas ur den vid varje intag.

**Så lägger du till ett klipp:** 1. Gör rörelsen i games. 2. Låt den börja och sluta i ett ankare som finns. 3. Låt den följa med i nästa rörelsepaket. Har den ett nytt slags id får det en rad i `paket/tolka.ts`, annars kommer den in utan handling. 4. Vill du ha den i film: en egen tagning från vila till vila. Ett nytt klipp ändrar aldrig en scen som redan är utlagd: det kommer med i en ny version under huven nästa gång du trycker *Lägg ut* (avsnitt 8).

**Köp ingen film av en nivå förrän du säger att dess rörelser är klara.** Ändras vilan eller skon efteråt görs bilder och film om, upp till hela priset i avsnitt 6.

## 4. Ankarna
**Fem ankare där klipp möts, och en landning, A3, för varje kort som ges till en spelare.** Rörelsepaketets lista gäller (ditt ord 30 december): den har 96 skarvposer, de fem och 91 landningar (räknat vid intaget). Antalet är inte låst, och ett nytt paket kan ha andra ankare.

| Namn | Ställning | Sort | Bär plats, hand, kort |
|---|---|---|---|
| A1 | Vila, båda händerna på filten | Ankare | Nej |
| A1.2 | Avslappnad vila | Ankare | Nej |
| A2.3 | Redo vid skon | Ankare | Nej |
| A2M | Handbytet, ett kort i händerna | Ankare | Nej |
| S1 | Mellan två platser i insamlingen | Ankare | Nej |
| A3 | Ett kort till en spelare har just lagts | Landning | Plats, hand och kort |

- **Landningen heter A3 och bär kortet som mål.** Paketet har den för korten till hand 1 och 2. Hand 2:s kort 1 läggs av delningen och har ingen egen landning där, och det har inte dealerns kort heller.
- **Ankarbilderna till köpt film** var räknade till 13 före paketet: de fem, första kortet på varje plats och dealerns första kort. Avsnitt 2, 5 och 6 räknar med dem. Antalet räknas om när köpet planeras (6.8).
- **Bort:** A1S, A1V, A4D, A4Pn, och tecknen `:` och `@`. De beskriver äldre filmer eller vems rörelse som härmats.
- **A2.3 är games version.** Klipp med casinos A2.3 får aldrig blandas in. Därför görs alla ankarbilder om. **Versionen räknas ur ställningen**, vid intaget. Ändras ställningen blir det en ny version, och studion visar vilka klipp som berörs.

### Stadierna och vägarna
Tio stadier, som i casinos katalog. Förslaget är att TILLBAKA stryks, för hemvägen ingår i given. **Det ändrar ditt beslut 2 december**, då ett klipp fick börja och sluta vid kortet (casino: dockan/rorelsekatalog.json:6, :10). Därför står stadiet och sådana klipp kvar tills du har svarat på frågan om TILLBAKA (målbilden avsnitt 14, fråga 7). Metoden gör inga nya i köpt film. Rörelsepaketet har sådana klipp.

| Stadium | Tillåtna vägar |
|---|---|
| VILA | A1–A1, A1–A1.2, A1.2–A1.2, A1.2–A1 |
| REDO | A1–A2.3, A1.2–A2.3, A2.3–A1 |
| INSATSER | A1–A2.3 (svepet) |
| GIV | **A2.3–kort–A2.3 (hel giv)**. A2M–kort–A2M (överlapp). A2.3–A2M (dra). A1–A1 (titta). I rörelsepaketet är ett kort till en spelare en kedja: A2.3–A2M (dra), A2M–kort, och hem till A2.3, A2M eller A1. Dealerns kort 3–7 går A2M–kort–A1, förbi skon |
| TILLBAKA | Efter en giv som slutar vid kortet: från landningen hem till A2.3, A2M eller A1, eller kvar vid samma landning för att rätta kortet. Så står stadiet i casinos katalog, med fyra rörelser (räknat, casino: dockan/rorelsekatalog.json). Rörelsepaketet har de tre vägarna hem från varje givet kort till hand 1 och 2. Båda står kvar tills fråga 7 i målbilden är besvarad |
| DELNING | A1–hand 2, 3 eller 4–A2.3 |
| SPELARENS TUR | A1–plats–A1 (peka) |
| FÖRSÄKRING | A1–A1 (erbjuda), A1–plats–A1 ut eller in |
| DEALERNS TUR | A1–dealerns dolda–A1 (vända) |
| AVSLUT | A1–S1, S1–plats–S1, S1–A1. A1–plats–A1 ut eller in (marker) |

- **Efter ett överlapp börjar nästa hela giv mitt i, vid handbytet.** Så gör casino (casino: studion/tester/givflode.test.ts:381). Klippet bär därför handbytets ruta.
- **Dealerns kort 3–7** går i games från handbytet ända hem till vilan (games: spel/blackjack/level-2.ts:58-69). När `standard-1` byggs (PR 5a) läggs draget framför och klippet kapas vid skon. Hemgången finns redan som eget klipp. Intaget kapar inget: listan säger var skarvarna är.

### Strängen
`<STADIUM> <ingångsankare>-<placering>-<utgångsankare>[-<ord>]`. Skrivsättet är ledarens avgörande 30 december, efter ditt förslag: stadium, ingångsankare, placering, utgångsankare och vid behov bindestreck och ett ord. **Din sträng gäller som ett helt klipp.** Du skrev `A2.3-P2H1C1-A2.3overlapp`. Med överlapp är handen redan i handbytet när klippet slutar, så båda ankarna blir A2M, och ordet *överlapp* skrivs inte ut.

- **Utan slutord är klippet grundklippet.** Slutordet säger vad som skiljer en variant, till exempel `-tappa-kort`. Det är små bokstäver a–z, siffror och bindestreck, utan å, ä och ö.
- **Strängen räknas ur klippets fält** och skrivs aldrig för hand. Den är ett namn för människor, inte en nyckel.
- **Formen med A2.3 är grundformen**, och formen med A2M är snabbspåret med överlapp.
- **En variant slumpas in eller väljs av regissören utifrån**, alltid bland klippen i den låsta scenversionen (studio-och-kort.md, avsnitt 5).

| Sträng | Betyder |
|---|---|
| `GIV A2.3-P2H1C1-A2.3` | **Grundklippet.** Kort 1 till plats 2, från skon till skon |
| `GIV A2.3-P2H1C1-A2.3-tappa-kort` | **En variant** av samma klipp |
| `GIV A2M-P2H1C1-A2M` | **Snabbspåret.** Samma kort, men nästa kort dras på hemvägen |
| `DELNING A1-P4H2C1-A2.3` | Paret på plats 4 delas till hand 2 |
| `FÖRSÄKRING A1-P3-A1 ut` | Försäkringen betalas på plats 3. Riktningen, *ut* eller *in*, har ingen egen plats i skrivsättet. Här står den efter strängen, och hur den skrivs är inte avgjort |

## 5. Ankarbilderna
| Fråga | Svar |
|---|---|
| Vem gör dem? | Studion. Skapa dealer lämnar över de tre godkända referensbilderna. Råfotona stannar där |
| Vad går in? | En färdig bild av personen, dockans ruta ur samma kamera och en text om vad som får ändras |
| I vilken ordning? | A2.3 ur de tre bilderna. A1 ur A2.3 och porträttet. A2M, S1 och korten ur A2.3. A1.2 ur A1 |
| Kort och marker på bordet? | Läggs på första och sista bilden ur dockans ruta, utan kostnad (casino: filmen/METODEN.md:133-134) |
| När görs en ny? | När person, kläder, ankarets version, kamera eller ljus ändras. Annars tas den sparade |

- **Så granskar du:** bilden och dockans ruta växlar på samma plats. Titta på händerna, kortet och huvudet, fem fingrar per hand, och samma färg som i A1. Någon maskinell mätning byggs bara om fel ändå slinker igenom. I förlagan satt handbytet 1–3 cm fel (skattning). **Texten får bara nämna det som syns i dockans ruta.** Förlagans två rosa märken på ett kort kom av texten.
- **Din idé från 14 december:** när T1 och T2 är godkända tas bilden av vilan och skon ur dem och används i alla senare tagningar (casino: dokument/oppna.md:17, filmen/GRUNDSERIEN.md:51-54). Då hoppar dealern mindre.

## 6. Tagningarna
**Först alla sekvenser i 3D. Sedan T1 och T2, för cirka 5 USD (skattning).** De ger kort 1 till alla platser, och därmed kort 2–7. **T1 och T2 är också skarvprovet**, i stället för casinos särskilda prov: den första frågan är om snittet vid skon håller. De är det första som köps, omkring 508 krediter i 1080p (skattning), och köpet kräver ditt ja. Resten köps efter det.

- **Börjar och slutar** stilla i A1, A1.2 eller A2.3. Aldrig i handbytet, vid ett kort eller i S1.
- **Längd:** korta tagningar, så att alla ankare får en bild. Filmtjänsten tar första och sista bilden och högst åtta däremellan (casino: filmen/planering/tagningsplan.ts:28-30). En film på 21 s med sju givar har också fungerat, med bilder bara av vilan, skon och handbytet (casino: filmen/METODEN.md:67-68, :298-299). De två sätten är inte jämförda.
- **Källorna säger emot varandra om skon.** Casinos regel: "En film går att klippa i vilan och när kortet ligger, inte vid skon" (casino: filmen/METODEN.md:292-293). En senare tagning i 4K klipptes ändå där (casino: filmen/giv/{dealer}-k4/README.md:138). Därför får skon egna bilder i T1 och T2, och **snittet vid skon är det första provet**.

| Nr | Tagning | Nivå | Rörelse (räknat) | Betalas (räknat) | Krediter i 1080p (skattning) | Krediter i 4K (skattning) |
|---|---|---:|---:|---:|---:|---:|
| T1 | Kort 1 till plats 1–4, hem till skon varje gång | 1 | 8,4 s | 9 s | 254 | 593 |
| T2 | Till skon, kort 1 till plats 5–7, hem till skon, vila | 1 | 8,6 s | 9 s | 254 | 593 |
| T3 | Två vilor, sjunker ner, avslappnad, reser sig | 1 | 13,9 s | 14 s | 395 | 922 |
| T4 | Dealerns kort 1, 2, 3 och 6 (svår) | 1–2 | 5,8 s | 6 s | 170 | 395 |
| T5 | Överlapp till plats 1–7, dealerns kort 1, hem (**valfri**) | 1 | 12,9 s | 13 s | 367 | 856 |
| T6 | Vänder dolda kortet | 2 | 3,8 s | 4 s | 113 | 264 |
| T7–T13 | Delar och ger hand 2 sitt kort, en per plats | 2 | 25,8 s | 29 s | 819 | 1 913 |
| T14 | Insamling, ett svep, med S1 som bild åtta gånger | 2 | 8,8 s | 9 s | 254 | 593 |
| T15 | Svep, hem, peka på plats 1–7 | 3 | 9,5 s | 10 s | 282 | 658 |
| T16 | Erbjuder försäkring, tittar | 3 | 3,9 s | 4 s | 113 | 264 |
| T17, T18 | Försäkring ut och marker ut, plats 1–7, var sin | 3 | 22,0 s | 22 s | 622 | 1 448 |
| | **18 tagningar** | | **123 s** | **129 s** | **3 643** | **8 499** |

**Uträkningen:** hela sekunder gånger 28,2 eller 65,8 krediter. Kontroll: 11 s i 4K blir 724, samma som förlagans kvitto. Allt är räknat i nivå 1:s tempo. Tempot på vägen hem är antaget, för den fanns inte i nivån vid frysningen. Tagningarna följer listan vid frysningen och planeras om när listan ändras.

| Per dealer (skattning) | 1080p | 4K |
|---|---:|---:|
| Nivå 1 / 2 / 3 | 1 440 / 1 186 / 1 017 | 3 359 / 2 770 / 2 370 |
| Tre referensbilder och tretton ankarbilder | 141 | 141 |
| Omtagningar, 20–50 % av filmen | 730–1 820 | 1 700–4 250 |
| **Räkna med** | **4 500–5 600 krediter** | **10 300–12 900 krediter** |
| Bara det som krävs: T1–T4, T6 och T14, 51 s | 1 440 | 3 360 |
| Tillval: de 14 andra vilorna, 33 s | 940 | 2 200 |

- **T4 är svår.** Dealerns kort 1 och 2 har fallit en gång, och du strök dem (casino: dokument/oppna.md:9). I en egen tagning lyckades de för en annan dealer (casino: filmen/giv/{dealer}-k4/README.md:18-25). Faller T4: bordets egna kort tills vidare.
- **T5 köps bara om det behövs.** Casino gjorde överlappet i efterarbete ur vanliga givar, för plats 1–6 (samma README:60-65, :178). Pröva det först.
- **Ett ja per beställning**, också när den har flera tagningar. En omtagning är ett nytt ja. I 1080p ligger ingen enskild tagning över casinos spärr på 500 krediter i ett köp (casino: filmen/fullmakt.json:8).

**När ett klipp blir dåligt**
1. Behåll de goda klippen i tagningen.
2. Flytta snittet, eller lägg på kortet i efterarbetet. Det kostar inget.
3. Räcker det inte: ta om minsta hela sekvens. En giv från skon till skon är 3 s: 85 krediter i 1080p, 198 i 4K.
4. Har rörelsen gjorts om sedan dockans film spelades in vägras köpet (casino: filmen/setfilm.ts:140-153).

## 7. Inspelat, härlett eller kortlager
**Hela regeln i fem meningar**
1. Varje kort har ett klipp från skon till skon.
2. Filma kort 1 per plats, och räkna fram kort 2–7.
3. Filma delningen och hand 2:s första egna kort.
4. Filma allt där handen gör något annat än lägger ett kort.
5. Dela tagningar bara där dealern står stilla.

| Klipp i standarden (räknat) | Antal | Filmas | Räknas fram | Baklänges | Visat i köpt film |
|---|---:|---:|---:|---:|---|
| Vila | 18 | 4 | – | – | Ja. 14 väntar som varianter |
| Till skon, dra, hem | 3 | 3 | – | – | Ja |
| Kort 1–7 från skon till skon | 49 | 7 | 42 | – | Ja, en dealer |
| Överlapp, kort 1 och 2 | 14 | 7 | 7 | – | I efterarbete, en dealer |
| Dealerns kort 1–7 | 7 | 4 | 3 | – | Kort 1–3 ja, 4–7 **nej** |
| Vända, dela, samla in | 17 | 17 | – | – | Insamling ja, hoppa över en tom plats **nej**. Delning inte läst |
| Hand 2, kort 2 | 7 | 7 | – | – | Inte läst |
| Hand 2, kort 3–7 | 35 | – | 35 | – | **Nej** |
| Svep, erbjud, titta, sjunk ner, peka | 11 | 11 | – | – | Inte läst |
| Försäkring och marker | 28 | 14 | – | 14 | Markerna ja, du sa "Bra" |
| **Summa** | **189** | **74** | **87** | **14** | 14 väntar |

- **Härledningen ska vara med** (ditt svar 30 december), och den är leveransen 5.1 F13 (`harled.ts`). Utan försäkring och marker har standarden 161 klipp vid frysningen: 60 filmas och 87 räknas fram, 54 % (räknat ur tabellen). Det var före rörelsepaketet, som har egna rörelser för korten till hand 1 och 2. För dockan behövs härledningen därför bara för det paketet saknar, medan tabellen gäller köpt film. För försäkring och marker är *in* samma klipp som *ut* baklänges.
- **Docka:** hand och kort flyttas ihop i 3D. Koden sköter armen och vägen runt insatsringen (games: studio/level-1/giv.ts:88-121). Dockan görs först, för den är enklast och gratis.
- **Köpt film:** hand och kort flyttas ihop i bilden, och flytten tonas ut längs ärmen. Casinos kod gör det på film med kortet i bilden, och `kortfoljd.ts` följer därför med från casino. Games kod kräver en person utan kort (games: verktyg/film/efterarbete.py:264).
- **Vägen hem för ett framräknat kort är ny kod.** Games regel tonar bort flytten till handbytet, inte till skon (giv.ts:88). Därför har `harled.ts` ett eget prov med båda vägarna.
- **Åt vilket håll:** på plats 3–5 flyttas varje kort mot dealern och lite i sidled. På plats 1, 2, 6 och 7 går kort 2 och 3 först snett åt sidan. Steget är 13–20 mm (räknat, games: spel/blackjack/placering.ts:10-24, :42-48).
- **Gränsen 145 bildpunkter i 4K är ett val, ingen mätning av vad ögat ser.** Games kortar stegen tills de ryms (games: spel/blackjack/kortlagen.ts:42-46). Titta därför först på kort 5–7 på plats 3–5, där flytten är störst: 98–144 (räknat).
- **Dealerns kort:** 1, 2, 3 och 6 filmas. 4 räknas ur 3, och 5 och 7 ur 6. Då är flytten högst 93 bildpunkter (räknat). Dockan räknar fram alla.
- **Split:** den gamla handens nya kort är det vanliga klippet. Hand 2:s första egna kort ligger 215–322 bildpunkter bort (räknat) och filmas därför. Resten räknas ur det.
- **Ny uppsättning ur första utdelningsklippet, tre sätt:** *alla kort på platsen* – ja. *Den delade handen* – ja för dockan, i film efter ett filmat kort per plats. *Nästa dealer* – dockans film, planen och texten används igen, aldrig den förra dealerns film.
- **Kortet ligger kvar i filmen tills handen nått nästa ankare**, som du bestämde (casino: domen/DOMAR.md:154-159). Spelets kort tar över på landningsrutan, och filmens kort blir ett hål. Dockan ritar aldrig ett kort som redan ligger. Kortlager ensamt räcker inte: det är reserven när ett klipp saknas.
- **Insamling:** ett svep över tom filt. Tomma platser hoppas över i S1. Går det inte i film spelas hela svepet. **"In" är "ut" baklänges** för marker och försäkring (casino: filmen/METODEN.md:216-220).

**Det sparar cirka 55 % av filmen, och 61 % med baklänges** (räknat). Det är 183 s kort som inte filmas: 5 170 krediter i 1080p, 12 050 i 4K. Det gäller först när raderna med *nej* är visade. Raderna med *inte läst* är inte lästa, och ingen har letat efter dem.

## 8. Vad som sparas
| Sak | Fält | Var | Läge |
|---|---|---|---|
| **Ankarbild** | Dealer, ankare eller landning med version, kamera, ljus, dockans ruta, bilden, jobb, godkänd | Ny tabell | **Nytt**, etapp 6 |
| **Tagning** | Dealer, kamera, rörelser i ordning, dockans film, dockans rutor, stilla rutor före och efter, originalfilm, jobb | Ny tabell | **Nytt**, etapp 6 |
| **Klipp** | Direktivet i studio-och-kort.md, *Klippets direktiv, fält för fält* | `motion_versions`, `film_clips` | Finns, med ändringarna nedan |

**Finns redan i planen:** personen med samtycke och referensbilder (malbild/datamodell.md:106), dockan (`dealer_versions`) och bakningen med handprofil, längd och versioner (`motion_bakes`, F10 fyller i raden). Text, modell, krediter och vem som godkände köpet står i jobbet och köpet (`studio.jobs`, `studio.purchases`). Inget av det sparas en gång till. En delning tar alltid från handen före (malbild/scenytan.md:138), så det behöver inget fält.

| Fält i klippet | Ändring |
|---|---|
| Från- och tillankare | Ny köpt film: bara A1, A1.2, A2.3, A2M eller S1, och kortet står i målet. En landning som från eller till står kvar som tillåten tills fråga 7 i målbilden är besvarad, och rörelsepaketet har sådana klipp |
| Första och sista ruta | Finns. I köpt film är det de rutor du har sett, inte de framräknade |
| **Gjord ur** | **Nytt.** Källklippet och sättet: *flyttat kort* eller *baklänges*. Tomt betyder inspelat, eller att källan inte säger hur klippet kom till, som i rörelsepaketet |
| **Handbytets ruta** | **Nytt**, bara för hela givar. Där börjar klippet efter ett överlapp |
| **Metod** | **Nytt**, läggs in nu, också för köpt film (studio-och-kort.md, *Klippets direktiv, fält för fält*) |
| **Slutord** | **Nytt**, bara på en variant. Strängen räknas ur fälten, så ordet står i ett eget fält. Var fältet bor är inte bestämt |

**Det låsta är fast** (ledarens avgörande 30 december). En låst scenversion pekar på en fast uppsättning klipp, och på fasta rader i sitt rörelseschema och sin bakning. Databasen nekar en ny rad i ett schema eller en bakning som en scenversion redan pekar på (databasfil `003`, egen PR). För film är samma sak ett krav på databasfil `060` (5.1 F6). Ett nytt klipp, en ny variant eller en ny bakad rörelse ger därför en ny version av schemat eller bakningen och en ny scenversion. *Lägg ut* gör det av sig självt, ingen ser versionerna, och spelen följer med vid nästa runda. Scheman får alltså växa. Ett klipp som en låst scenversion använder raderas inte: det dras tillbaka (studio-och-kort.md, *Välja bort, eller radera*).

**Ursprung i tre led:** *referensmaterial* (det rörelsen härmar, och personens bilder), *bearbetade rörelsedata* (spåret och dockans film) och *eget slutresultat* (klippet). Ett framräknat klipp ärver källklippets led. Det sämsta ledet gäller. För rörelserna i games och casino är ursprung och rättighet inte klarlagda.

## 9. Följder
För byggaren. **NU** = före leveransen som bygger formatet. **E5** och **E6** = i den etappen. Radantalen är skattningar. Antal klipp inom parentes gäller games vid frysningen: proven räknar mot listan.

| Vad | Var | Rader | När |
|---|---|---:|---|
| **F9, mest brådskande.** Hand 1 och 2 ur games `spel/blackjack/placering.ts` och `kortlagen.ts`, dealerns rad ur `level-2.ts:47-57`. **Inte `LIVE.cards` i games `table-live.ts`:** det är casinos platser. Hand 3 och 4 räknas om med casinos sökregel (casino: standarden/table-live.ts:430-496), för annars krockar 13 av 83 lägen (räknat). Prov: utskrivna tal, och inget kort ligger på ett annat | etapp-5/plan-5-1.md:117, :381 | +120 | **NU** |
| **F5:** `4819a13`, fyra filer till (`handmatt.ts`, `sarg.ts`, `hand.ts`, `rigg.ts`), kommando för intag | :193, :382 | +200 | **NU** |
| **F13**, efter F9, bredvid F5 och före F10: `innehall/rorelser/harled.ts`. Får platser och rörelse som argument och läser inget ur `spel` (MALBILD.md:140-142). Båda vägarna hem, med prov | – | +250 | **NU** |
| **F10:** två lägen, docka och person. Källan är rörelsepaketet. Första provet är kedjan dra kort, ge kort och hem till skon, för ett kort 1 och ett kort 2. Fyller `motion_bakes` | :196-199, :383 | +150 | **NU** |
| **F6:** *gjord ur*, *handbytets ruta* och variantens slutord. Fälten för metod, också för köpt film. Kravet att en låst scenversion pekar på en fast uppsättning klipp (avsnitt 8). TILLBAKA står kvar tills fråga 7 i målbilden är besvarad | :305, :385 | +20 | **NU** |
| **Dokumenten:** games version, kortplatserna, insamlingen 8,8 s och inte 6,3. Tre referensbilder, 13 bilder, strängen, stadierna, pris per hel tagning. De nya fälten. Casinos `kortfoljd.ts` följer med. Antal som gäller frysningen, inte som bestämda tal | MALBILD.md:5, :264-265, :443, :472, :489. PROTOKOLL.md:267. studio-och-kort.md (infört 30 december). malbild/datamodell.md:111-114. malbild/scenytan.md:19, :91, :127, :140, :160-168, :232 | 50 | **NU** |
| **F8:** hel giv 2,0–2,5 s, överlapp 1,2–1,7 s (räknat) | :387 | +10 | E5 |
| **PR 2:** neka två klipp med olika ankarversion. **PR 4b:** de nya fälten i filmklippets format | plan-5-1.md:395, :399 | +80 | E5 |
| **PR 5a:** `standard-1` ur rörelsepaketets lista. **Provet spelar hela rundor**, för att bara räkna handlingar visar inte att dealern hoppar | :52, :400 | +100 | E5 |
| **PR 5c:** givarna till hand 3 och 4 räknas fram med F13, om de inte kommer i ett senare paket (fråga 13 i målbilden). Casinos rörelser tas inte in, och hur delningen dit får sin rörelse är inte avgjort; till dess gäller trappan | :402 | +120 (inte omräknat) | E5 |
| **PR 5b:** flera vägar i samma ruta. **PR 6a:** överlapp bara när nästa kort är säkert, annars hel giv. **PR 7:** beskedet *handprofil saknas*. Dockan får då visas stilla men inte dela, och scenen går inte att låsa | :401, :403, :405 | +110 | E5 |
| **PR 8:** filma T1 i ett svep och kapa den, i stället för fem lösa klipp | :406 | +100 | E5 |
| 6.5: kort 2–7 ur köpt film med casinos `filmen/efterarbete/` och `filmen/giv/`. `kortfoljd.ts` följer med | studio-och-kort.md, listan för etapp 6 | 600 | E6 |
| 6.3: referensbilderna i överlämningen. 6.8: tabellerna, vyn där bild och docka växlar, köp i hela sekvenser | studio-och-kort.md, listan för etapp 6 | 350 | E6 |
| 6.8, först: provet med samma giv på person A:s docka i gammal och ny version av games. Lokalt och utan kostnad | studio-och-kort.md, listan för etapp 6 | – | E6 |

- **Summa (skattning):** cirka 790 rader nu, 520 i resten av etapp 5 och 950 i etapp 6. Av dem ligger 510 i leveranserna i 5.1 och ingår i dess summa, omkring 14 700 rader (etapp-5/plan-5-1.md, avsnitt 6). Förarbetena räknas utanför den summan. **Ändras inte:** F1–F4, 5.0, etapp 4, PR 2b, 3a, 3b och 6b.

## 10. Risker
Skala 1–5 (skattning).

| Risk | Sannolikhet | Påverkan | Vad som dämpar |
|---|---:|---:|---|
| Handen är fel vid skon mitt i en film. Ett prov missade med 3 cm (uppmätt, casino: .claude/skills/runway/SKILL.md:131-136) | 3 | 5 | Egen bild av skon varje gång. T1 är provet. Annars ett kort stopp vid skon |
| Dealern hoppar mellan två tagningar | 4 | 4 | Ankarbilden ur din första godkända film. Mätt gräns och kort toning |
| Två listor med kortplatser byggs in | 5 till F9 rättas, sedan 1 | 5 | En lista i `innehall/bord/matt.ts`, med prov |
| Vägen hem ser fel ut. Rörelsepaketet har den för hand 1 och 2, men för ett framräknat kort är den ny | 3 | 4 | Provas på dockan, innan något köps |
| Ärm eller skugga avslöjar framräknade kort | 3 | 3 | Kort 5–7 på plats 3–5 granskas först. Annars filmas de, 3 s styck |
| Handbytet ritas fel, en till fyra rutor (casino: filmen/METODEN.md:300) | 4 | 3 | Hela givar har ingen skarv där. Egen bild av A2M |
| En person ser ändå konstigt anpassad ut | 3 | 4 | Provet i avsnitt 3, gratis och före köp |
| Games ändras efter att filmen är köpt | 4 | 4 | Köp först när du säger att nivån är klar |
| Listan ur rörelsepaketet ändras, och planer med utskrivna tal slutar stämma | 4 | 2 | Listan tas in som data. Prov och planer räknar mot den |
| Ursprung och rättighet är inte klarlagda | 4 | 5 | Märks i tre led. Bedöms före skarp publicering |
| Ett personnamn följer med i ett filnamn eller id | 3 | 5 | Namntvätt i intaget, med prov som fäller |

## 11. Frågor till dig
Två frågor är öppna, och ingen av dem stoppar arbetet. Förvalet byggs tills du säger annat. Numren är [målbildens](../MALBILD.md), avsnitt 14. Frågorna om nivåerna och om köpt film är besvarade 30 december, och svaren står i avsnitt 1.

| Nr | Fråga | Byggs om du inte svarar |
|---:|---|---|
| 7 | Får stadiet TILLBAKA och klipp som slutar vid kortet strykas? Det ändrar ditt beslut 2 december. Förslaget är ja: då syns ingen skarv när handen ligger på kortet. Ditt rörelsepaket från 30 december använder båda | De står kvar. Ny köpt film görs ändå som hela givar |
| 8 | Läste ledaren dig rätt: ska vi byta från den låsta kopian av games till den nyare (`4819a13`)? Bytet är en tolkning av dina ord om var logiken finns | Ja, från F5. Kortplatserna är lika i båda |

Tre saker som bara stod här är inga frågor till dig längre. De är ledarens förval, står i målbildens tabell *Ledarens förval*, och du kan ändra dem:

- **Korten ligger som i games.** De ligger tätare, och bara då räcker ett filmat kort per plats. Bordet, kameran och ringarna är casinos.
- **Film köps i 1080p.** Spelaren ser en mindre bild, och 4K kostar 2,3 gånger så mycket. Ditt bra klipp är 4K, och du har tidigare valt 4K för en dealer (casino: filmen/fullmakt.json:36).
- **"Ny uppsättning" betyder alla tre:** alla kort på platsen, den delade handen och nästa dealer, som i avsnitt 7.

## Avvisad kritik
| Fynd | Vad kritikern ville | Varför texten står kvar |
|---|---|---|
| Enkelhet 19, en del | Flytta avsnitt 9 till en bilaga | Ordningen i dokumentet är bestämd i uppdraget. Avsnittet är märkt för byggaren. De fem meningarna är införda |
| Ägaren 1, enkelhet 2 och sanning 3, en del | Sänk kravet från 94 till 80 klipp, eller skriv 175 klipp i stället för 189 | Felet är rättat, men på ett annat sätt. När överlapp inte krävs blir kravet 87, som i målbilden. Dockan behåller alla 189 |
| Enkelhet 16, en siffra | Tolv bilder | Det blir tretton. S1 får en egen bild efter sanning 11 |
| Sanning 12, två bevis | GRUNDSERIEN.md:42-43 och FILMMETOD.md:33 | Fel rader. Rätt är :37-38 och :22. Slutsatsen håller och är införd |

Ägaren 2, en del, stod här som avvisad: kritikern ville att klipp vid kortet och TILLBAKA skulle stå kvar. Ledaren avgjorde 30 december att de står kvar tills du har svarat (fråga 7 i målbilden). Enkelhet 18 stod också här: kritikern ville stryka ordet *överlapp* ur strängen. Skrivsättet 30 december har inget sådant ord, för A2M säger snabbspåret.
