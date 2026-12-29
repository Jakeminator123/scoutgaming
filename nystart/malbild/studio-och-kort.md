# Studion och korten: förslag
Läst 29 december 2026, rättat efter tre granskningar. *Schemat* och *rättigheterna* är databasfilerna i arbetskopian för etapp 4 steg 1 (`grund/databas/schema/001-baslinje.sql` och `grund/databas/roller/03-rattigheter.sql`). De ligger inte på `main` än, så radnumren kan flytta sig. Filer utan prefix ligger i `nystart/`. Inget är provkört. **Inget här är beslutat förrän det står i målbilden.** Sökvägar i det nya trädet, till exempel `innehall/dockor/latt.ts`, finns inte än.

## 1. Slutsats
**En app med två avdelningar: *Skapa dealer* och *Studion*.** Games steg 1 blir *Skapa dealer*. Games steg 2, rörelserna, flyttar till *Studion*. Games steg 3 byggs aldrig där.

| Du sa | Så blir det | När du ser det |
|---|---|---|
| Två ytor som hänger ihop | Två avdelningar med var sin meny. De går att dela till två projekt senare (fråga 1) | Etapp 5, först som klickbar visning |
| Dockan kommer in i studion | En godkänd docka lämnas över. Klippen väljer du först efteråt | Etapp 5: prova en egen docka, inget sparas. Etapp 6: ta emot den på riktigt |
| Välja nivå, sekvens, kvalitet och metod | Sex steg, med pris och tid innan du trycker | Etapp 6. Köpt film sist, efter ditt ja |
| Finlira före publicering | Justera händer, armbågar och blick, och spara som ny variant | Etapp 6 |
| Mycket snyggare intern vy | Nytt utseende från grunden. Chefens sidor väntar på ditt ord | Etapp 5, i visningen på telefonen |
| Kort med stadium, ankare och sträng | Kartan. Hål syns. Du kan dra ett klipp till sitt klippkort | Etapp 5 för att läsa, etapp 6 för att ändra |
| Radera, och på sikt punktbeställa | Radera kommer före beställning | Etapp 6 |
| Varianter som slumpas eller styrs | Slump, lika för alla vid bordet. En öppning för en regissör utifrån | Slump i etapp 5. Regissören senare |

- **Studion väntar inte på Skapa dealer.** Den får en egen dörr: *Ta emot en färdig docka* från games. Den saknas i planerna i dag.
- **Inget som byggs just nu görs om.** Cirka 60 rader i dokumenten och 180 rader kod måste in tidigt (skattning).

## 2. Två ytor som hänger ihop
### Valet: en app med två avdelningar
| | En app, två avdelningar (**förval**) | Två projekt |
|---|---|---|
| Molnprojekt hos Vercel | Ett för studion. Ditt ja finns sedan 29 december (PROTOKOLL.md, Beslut), och projektet skapas när 5.0 PR 4 behöver det. Målbilden säger samma projekt som webben (MALBILD.md:283) | Ett till |
| Databasroll | `studio`, som aldrig ser saldon (MALBILD.md:210) | En roll till, med egna prov |
| Extra arbete | Cirka 50 rader i 5.0 PR 4 (skattning) | 3–5 PR:er (skattning) |
| Mot det som är bestämt | Ryms i trädet | Ändrar trädet. "Två appar" är ledarens avgörande (MALBILD.md:503), inte ditt |

- Avdelningarna blir två mappar i utvecklarens app, `ytor/studio`: `(skapa-dealer)/` och `(studion)/`. Adresserna ändras inte. Appen är redan "semi-egen", med egen mapp och egen databasroll (MALBILD.md:27-29, :210). *Studion* betyder här alltid avdelningen.

### Vem äger vad
| | Skapa dealer | Studion |
|---|---|---|
| Fråga | Hur ser dealern ut? | Vad kan dealern göra, och var? |
| Äger | Person, samtycke, underlag, 3D-yta (köps av Meshy), skelett, ansikte, händer, de lätta varianterna, porträttet | Rörelser och filmklipp, kartan, beställningar, ankarbilder, bord, bakgrund, scen, utläggning. Köp av film kommer sist, efter ditt ja |
| Slutar med | En docka eller en filmdealer som en namngiven person har godkänt | Ett spel i ett bolags lobby |
| Rör aldrig | Klipp och scener | **Ändrar aldrig person eller samtycke.** Prövar samtycket före varje beställning som gäller en person |

### Det som lämnas över
- **Docka:** en godkänd rad i `dealer_versions` (schemat:199-221). Raden är fast när den är skriven, utom granskningen (schemat:833-834). De lätta varianterna måste därför vara klara först.
- **Filmdealer utan docka:** namn, person och samtycke. Klippen läggs in i studion. Planen låter redan en filmdealer hoppa över dockan (malbild/scenytan.md:199).

| Fält | Finns i tabellen | Finns från games i dag |
|---|---|---|
| Tung docka, filen ur games steg 1 | Ja | Ja, `06-rigg/grundperson.glb` (games: motor/bygg.py:189-207) |
| Två lätta varianter, dator och telefon | Ja | Nej. Görs av `innehall/dockor/latt.ts` (MALBILD.md:257) |
| Skelettets version, och kontroll av leder och ansiktsformer | Ja, `rig_id`. Kontrollen läggs i jobbets svar | Bara ett märke (games: motor/bygge/grundperson/export.py:208). Kontrollen finns i kvittona |
| Handprofil med version. Längd och fotstöd | Ja | Delvis. Handprofilens godkännande är inte klart (games: motor/handprofil.py:61). Saknas längden används ett förval (games: produktion/scenprofil.ts:20-26) |
| Granskning, vem och när. Samtycke, om det är en person | Ja. Samtycket ligger i `person_consents` | Nej. Vem saknas (games: motor/bygg.py:206), och fältet `medgivande` gäller köpet (games: motor/forlagor/flode.py:367) |
| **Godkänt porträtt, frivilligt** | Som fil, i `assets` | Inte läst. Krävs för ankarbilder, för porträttet styr utseendet (casino: personen/README.md:77) |

- **Före godkännandet kör du ett kort rörelseprov:** dockan vilar, ger ett kort och går hem.
- **Lämna över filen ur games steg 1, inte exporten ur games steg 2.** Exporten har tre långa animationer och 77 av 183 klipp (räknat; games: produktion/dealerglb.ts:35-90). Då finns lite kvar att välja.
- **Bakningen av rörelser flyttar till studion**, efter ditt val. Den har ett eget nummer (schemat:252-271), så en ny bakning ändrar inte dockan.
- **Docka eller film av en person tas inte emot** förrän samtycke och full radering finns (MALBILD.md:449). Den neutrala dockan får komma före.

### Vad som händer med games steg 3
- Det heter "3. Produktion (befintligt)" (games: README.md:65) och täcker cirka 30 % av det du beskriver (skattning). Val av klipp, kvalitet, metod, beställning och utläggning saknas där.
- **Förlagor där:** klippning vid exakta bildrutor (games: produktion/klipp.ts:65-80) och film av dockan utan bakgrund. Filmen är ett stort arbetsformat ur webbläsaren (games: studio/server/film.ts:8-11). Kodningen till spelarens format är ny.

### Målbildens tabell efter ändringen (MALBILD.md:251-260)
| Avdelning | Målbildens steg | Du gör | Finns i dag | Måste skrivas |
|---|---|---|---|---|
| **Skapa dealer** | 1. Input | Skannar huvudet, laddar upp film eller bilder. Eller skapar en filmdealer | Mätning i `games: motor/` | Samtycke, uppladdning, full radering |
| | 2. Docka | Startar bygget, ser rörelseprovet, godkänner ansikte, händer och ögon | Kedjan i games, på Windows | Jobb, kvitto, köpspärr. **Ingen bakning här** |
| | 2b. Lätt docka | Inget | `casino: studion/entre/verktyg/dealer.mjs` | Två varianter |
| *Överlämning* | | *Godkänner dockan, eller tar emot en färdig* | *Tabellen* | ***Ta emot en färdig docka*** |
| **Studion** | 3. Rörelser | Öppnar kartan. Väljer klipp, metod och kvalitet. Beställer det som saknas. **Justerar händer, armbågar och blick** | 215 spår i games (MALBILD.md:258), 83 till i casino (malbild/scenytan.md:129) | Kartan, beställning, justering, en fil per klipp |
| | 4. Grå studio | **Väljer bord och bakgrund.** Spelar en hel hand med docka eller film | Casinos scen, för en lokal användare | Scenytan (5.1) |
| | 5. Lägg ut | Väljer scen, bolag, namn, språk och gräns | Finns inte | Låsning, kontroll, publicering |

## 3. Beställa klipp i studion
### Så går det till
1. **Välj dealer:** en docka eller en filmdealer.
2. **Välj vad.** Förvalet är *Det som krävs*, 87 klipp. Du kan också ta en nivå, ett stadium, ett klippkort, en variant eller *En följd*: klicka på klippkort i ordning, till exempel skon, plats 1 till 3 och hem. Studion visar om de hänger ihop och vad de kostar som en tagning (förlaga: casino: filmen/setfilm.ts:17-19). Nivå 1 räcker inte för en runda (MALBILD.md:263).
3. **Välj metod.** Förval för en docka är *Ren 3D* och för en filmdealer *Docka filmad med mask*. Köpt film väljs aldrig av sig själv.
4. **Välj kvalitet**, bara när metoden har fler än en: *Prov* eller *Slutlig*.
5. **Är det en person prövas samtycket** när du beställer, och en gång till när jobbet startar, genom en funktion i `innehall/personer`. Utan giltigt samtycke görs inget köp (malbild/datamodell.md:105).
6. **Läs planen med pris och tid.** Tryck *Beställ*.

### Metoderna
| Metod | Kräver | Kvalitet | Per klipp | Finns | Måste skrivas |
|---|---|---|---|---|---|
| **Ren 3D** (bakade rörelser) | En godkänd docka | Samma alltid. Telefonen får en lättare docka av sig själv | 0 kr. Tid inte mätt | Rörelserna och provad bakning (etapp-5/plan-5-1.md:490) | En fil per klipp (5.1) |
| **Docka filmad med mask** | En godkänd docka | En. Spelarens format har en enda storlek (malbild/scenytan.md:173) | 0 krediter. Cirka 20 s på en dator med grafikkort (räknat ur casino: dokument/kedjan.md:168). Inte mätt med mask eller i molnet | Förlaga i games | Bild och mask i samma fil (5.1 PR 8) |
| **Genererad, med dockans film** | Dockans film och ankarbilder | Slutlig 1080p (**förval**) eller Prov 720p | 46 eller 31 krediter i snitt (räknat). Tid inte mätt | Kedjan i casino. En film med två givar fick 5 av 5 (casino: .claude/skills/runway/SKILL.md:78-79). **Enskilda klipp i handbytet är inte godkända** | Ankarbilder, tagningsplan, köp. Friläggning, mask, kortspår |
| **Genererad, bara ankarbilder** | Ankarbilder | Samma | Cirka 17 % billigare per sekund (räknat ur casino: filmen/fullmakt.json:35-37) | Casino. Bara för vilor och små gester, inte för givar (casino: filmen/METODEN.md:311-313) | Samma |
| **Filmad person** | Fast kamera, grön bakgrund, stilla i varje ankare | Som inspelat | 0 krediter. Inspelningstid inte mätt | Rättning mot ankaret i gamla (gamla: services/studio-worker/pipelines/snabblage/lib/ankare.mjs:37-49) | Uppladdning, snitt vid ankare. Friläggning, mask, kortspår |

- **Ankarbilder** görs i studion ur det godkända porträttet, som ett eget jobb. Casino gör dem en gång per person och kamera (casino: personen/README.md:141). De kostar 6–13 krediter styck (casino: .claude/skills/runway/SKILL.md:62) och ingår inte i tabellen nedan. Saknas porträttet är metoden grå och säger varför.
- **Friläggningen är det tyngsta.** Filmen har grön bakgrund. Dealern ska klippas ut och få en mask, och kortets läge behövs i varje bildruta. Casinos kod för det följer inte med (malbild/scenytan.md:232).

### Kostnad och tid
| Val | Klipp | Längd | Ren 3D | Docka filmad | Genererad 720p | Genererad 1080p |
|---|---:|---:|---|---:|---:|---:|
| **Det som krävs** | 87 | 143 s | 0 kr | 30 min | 27–60 USD | 40–90 USD |
| Nivå 1 | 72 | 121 s | 0 kr | 25 min | 23–50 USD | 34–75 USD |
| Nivå 2 | 64 | 93 s | 0 kr | 20 min | 18–40 USD | 26–60 USD |
| Nivå 3 | 39 | 60 s | 0 kr | 15 min | 11–25 USD | 17–40 USD |
| Extra | 8 | 24 s | 0 kr | 3 min | 5–10 USD | 7–15 USD |
| **Ett ensamt klipp** | 1 | – | 0 kr | 20 s | minst 0,57 USD | minst 0,85 USD |

- **Klipp och längd är räknade** (games: material/bas/grunddocka.json). Priserna är skattningar. Det lägre är ren klipplängd med dockans film, det högre har utfyllnad och omtagningar. En kredit är 0,01 USD. Leverantören tar betalt för minst 3 sekunder (casino: filmen/planering/tagningsplan.ts:28, :39).
- **Ett prov blir aldrig samma film som den slutliga**, och du betalar båda: minst 67 USD för det som krävs. Prova hellre en enda tagning i 1080p först. **4K finns inte i listan:** det kostar 2,3 gånger 1080p (räknat), och spelarens format är mindre.
- **Flera klipp i en tagning är billigare**, men det är inte bevisat för handbytet. En provfilm med fem klipp kostade 141 krediter mot 425, men handen låg 3 cm fel vid skon (casino: .claude/skills/runway/SKILL.md:131-136).
- **I molnet kostar servern pengar varje månad**, och det kräver ditt ja. En lätt scen gav 1–4 bilder per sekund utan grafikkort (etapp-5/plan-5-1.md:342). Fem klipp mäts i 5.1 PR 8 innan jobben planeras.

### Det du ser innan du trycker
> *Exempel:* **12 klipp, genererade med dockans film, Slutlig.** 3 tagningar.
> Uppskattat pris 8 USD. Högst 12 USD. Kvar av dagens tak: 28 USD. 4 klipp finns redan och görs inte om.
> [ ] Jag godkänner just den här planen.   [ Beställ ]

- Ändras planen måste du godkänna igen (förlaga: games: motor/forlagor/flode.py:365-371). Högsta priset sparas före köpet, och dagens tak finns som en rad (schemat:401-425). **En omtagning är ett nytt köp som du godkänner.** Arbetaren kan inte köpa själv (rättigheterna:175-179).

### Så sparas en beställning
- **Ett jobb per tagning, med ett gemensamt beställningsnummer.** Ett fel stoppar då en tagning, inte alla 87 klipp. Ett jobb rymmer högst 16 384 tecken (schemat:367).
- **Receptet pekar på versioner** av klippkort, ankare, rörelse, docka och kamera, och resultatet skrivs på klippet. Text och bilder om en person ligger som filer märkta med personen, för jobb raderas aldrig (schemat:362).
- **Går att göra om exakt:** ren 3D och docka filmad. **Går inte:** genererad film, eftersom leverantören inte får något frö (casino: filmen/anrop/fullmakt.ts:101-107).

## 4. Korten och kartan
*Kort* betyder redan spelkort (malbild/scenytan.md:9). Rutan heter därför **klippkort**, och ytan heter **kartan**. **Ett klippkort är en sak dealern gör, mellan två ankare, i ett stadium.** I klippkortet ligger ett förval och noll eller flera varianter.

| Förr | Nu |
|---|---|
| Gamla kortet *Dela till spelare* (gamla: apps/admin/components/admin/lib/clip-layout.mjs:89-95) | Stadiet GIV |
| Gamla facket *plats 3* | Raden plats 3, med ett klippkort per kort |
| Casinos *nod* och casinos *sekvens* | Ankaret, och klippkortet med sina varianter |
| Gamla kortet *Talade repliker* | Följer inte med. Tal ingår inte (PROTOKOLL.md:132) |

### Stadierna
- Casinos katalog har tio stadier, och varje rörelse har exakt ett (räknat i casino: dockan/rorelsekatalog.json): VILA, INSATSER, REDO (till och från skon), GIV, TILLBAKA (tar hem handen), DELNING, SPELARENS TUR (pekar), DEALERNS TUR (vänder sitt kort), FÖRSÄKRING, AVSLUT (betalar och samlar in).
- De 87 klippen fördelar sig så: VILA 18, REDO 2, GIV 57, DEALERNS TUR 1, AVSLUT 9 (min indelning, räknad i games: material/bas/grunddocka.json). TILLBAKA blir nästan tomt, för games givar går ut och hem i samma klipp. Listan prövas mot alla klipp i 5.1 F6, och tomma stadier stryks.
- **Stadiet är en egenskap hos handlingen** i `spel/blackjack/kontrakt/handlingar.ts`, inte en egen kolumn. Då kan de två aldrig säga olika.

### Klippets direktiv, fält för fält
| Fält | Exempel | Var det bor | Läge |
|---|---|---|---|
| Handling | ge kort | `motions.action`, `film_clips` | **Ändras:** målet flyttar ut ur ordet (MALBILD.md:114) |
| Plats, hand, kort, riktning | 2, 1, 1, tomt | `film_clips` (malbild/scenytan.md:164) | **Nytt** i `motions` och `motion_schedule_items` (schemat:223-228, :284-298) |
| Stadium | GIV | `handlingar.ts` | **Nytt** |
| Från- och tillankare med version | A2M, A2M | `motion_versions` (schemat:232-249), `film_clips` | Finns i planen |
| Förval, variant eller bortvald. Hur ofta | variant, Ibland | `film_dealer_clips`, `motion_schedule_items` | Delvis **nytt** |
| Beskrivning, stämning, *får styras utifrån* | "ler mot spelaren", glad, nej | Samma rad som förvalet | **Nytt**. Styrning är av från början. *Lugn* finns redan i planen (malbild/scenytan.md:181) |
| Tagning | ur tagning 3, ruta 120–157 | Original samt första och sista rutan (malbild/scenytan.md:165) | Finns i planen, **visas** på kartan |
| Metod, kvalitet, beställning, granskning, dealer | docka filmad, jobb, *Ny* | `film_clips` | **Nytt** |
| Längd, ursprung i tre led, rättighet | 1,3 s, tre filer, inte klarlagd | `motion_versions`, `film_clips` | Finns i planen |

### Den läsbara raden
```
STADIUM      FRÅN-MÅL-TILL  [ut|in]  [överlapp]
FRÅN, TILL   A1 vila · A1.2 avslappnad · A2.3 vid skon · A2M handbytet · S1 insamling · A3+MÅL handen vid kortet
MÅL          P1–P7 H1–H4 C1 och uppåt  ·  DC1 och uppåt  ·  P1–P7  ·  tomt
```

| Rad | Betyder |
|---|---|
| Din: `A2.3-P2H1C1-A2.3overlapp` | Kort 1 till plats 2, hand 1. Ur skon, tillbaka till skon |
| Casinos, ditt beslut 2 december 2026: `GIV A2M>A3P2C1` | Samma kort, ut till bordet. Hemvägen är ett eget klipp (casino: dockan/rorelsekatalog.json:10) |
| **Den nya:** `GIV A2M-P2H1C1-A2M` *överlapp* | Samma kort. Vänster hand har redan nästa kort. Så är games givar byggda (games: dokumentation/rorelser/RORELSESCHEMA.md:15-21) |
| `GIV A2.3-P2H1C1-A2.3` | Din form utan överlapp. Finns inte i dag, men går att beställa |
| `GIV A2.3-A2M` | Drar första kortet ur skon. **Inget överlapp**, för inget kort läggs |
| `DELNING A1-P4H2C1-A2.3` | Delar paret på plats 4 till hand 2 |

- **Det som skiljer från din sträng (fråga 3):** stadiet står först, och båda ankarna är A2M i stället för A2.3. Vid överlapp är handen redan i handbytet med nästa kort när klippet slutar, inte vid skon. Därför börjar också nästa giv där.
- **Överlapp gäller bara när ett kort läggs och klippet slutar i A2M.** Nästan alla givar till spelarna har det, så märket visas bara i högerrutan.
- **Raden byggs alltid ur fälten.** Den skrivs aldrig för hand och används aldrig som nyckel, för två vilor kan få samma rad. Klippkortets namn står alltid bredvid. Provet kräver bara att radens egna fält går fram och tillbaka.
- **Handen skrivs alltid ut**, också hand 1. Casino skriver bara hand 2–4 (casino: dockan/rorelseschema.ts:54-58). Casinos A1S finns bara för äldre filmer och skrivs A1 (casino: dockan/README.md:247, casino: dockan/rorelseschema.ts:16).

### Så ritas kartan
Kartan bor i steg 3, `/studio/3-rorelser`, och är samma för docka och film. Skissen räknar klippkort som krävs: 87 klipp blir 72 klippkort, för vilans 17 slingor är varianter på två av dem (min räkning). Hålen är påhittade.

```
 Det som krävs: 64 av 72 klippkort    [Det som krävs v]  [Nivå v]  [Bara det som saknas]
 VILA 3/3   REDO 2/2   GIV 49/57   DEALERNS TUR 1/1   AVSLUT 9/9   | krävs inte: DELNING ...
 +-------------------------------------------------+  +-------------------------------+
 | GIV     [Hand 1]  Hand 2   Hand 3   Hand 4      |  | Kort 1 till plats 2           |
 | kort      1    2    3    4    5    6    7       |  | GIV A2M-P2H1C1-A2M   överlapp |
 | plats 1  [=2] [==] [==] [==] [==] [==] [--]     |  | [ klippet spelas här ]        |
 | plats 2  [##] [==] [==] [==] [==] [==] [--]     |  | Förval     1,3 s   dockan     |
 |   ...                                           |  | Variant 1  1,4 s   Ibland     |
 | plats 7  [==] [==] [==] [==] [==] [==] [--]     |  |   ur tagning 3, ruta 120-157  |
 | Dealern  [==] [==] [==] [==] [==] [==] [--]     |  | [Spela med grannarna]         |
 | Första kortet ur skon  [==]                     |  | [Justera]  [Beställ variant]  |
 |  före: plats 1  -->  VALD  -->  efter: plats 3  |  | [Välj bort]  [Radera]         |
 +-------------------------------------------------+  +-------------------------------+
   [==] finns    [--] saknas    [##] vald    siffra i rutan = flera vägar eller varianter
```

1. **Överst:** rundan från vänster till höger, ett stadium per ruta. Summan är alltid summan av rutorna.
2. **I mitten:** GIV är plats gånger kort, med en väljare för hand 1–4 och en rad för dealern. DELNING är plats gånger hand. Övriga stadier är en rad klippkort.
3. **En ruta är ett mål. En väg är ett klippkort.** 42 av 90 givar i games har två rader och 7 har tre (räknat i games: spel/blackjack/rorelseschema.json). Rutan visar då "2 vägar". Varianter finns bara inom samma väg, annars hoppar dealern.
4. **Hål syns alltid.** Casinos nodkarta visar dem inte (casino: studion/sidor/lib/nodkarta.ts:14-19). Kort 8 och senare är inget hål: "utan eget klipp, kortet tonas fram". Pilar ritas bara för det valda klippkortet, som i casino: studion/sidor/components/karta/Nodkarta.tsx:94, 141-142.

### Lägga ett klipp i ett klippkort
**Klippet föreslår själv sitt klippkort. Du kan också dra det dit.** Klippkort där det passar lyser. Passar det i flera, till exempel en gest från vila till vila, lyser alla och du väljer. Ett som inte passar säger varför:

| Nekas när | Det du läser |
|---|---|
| Fel ankare | Klippet börjar vid skon. Den här rutan börjar i vilan. |
| Fel ankarversion | Ställningen har ändrats sedan klippet gjordes. Gör om klippet. |
| **Dealern står fel i första eller sista bilden** | Klippet skulle hoppa vid skarven. Flytta snittet eller gör om klippet. *(Mätt gräns, och ändarna tonas. Gamla krävde likheten 0,82 och tonade 8 bildrutor, gamla: services/studio-worker/pipelines/snabblage/lib/ankare.mjs:38, :44)* |
| För långt | Klippet är 2,4 s. Bordet väntar högst 1,6 s. *(talen är exempel)* |
| Fel stadium eller mål | Det här är en betalning, inte en giv. |
| Annan bordsform eller kamera | Klippet är gjort för ett annat bord. |
| Rättigheten är spärrad | Klippet får inte användas. *(Inte klarlagd nekas inte, den märks)* |

### Från tagning till klipp, och finliret
- **Ladda upp en tagning.** Studion föreslår snitt vid ankarna. Du flyttar ett snitt en bildruta i taget och sparar klippen i sina klippkort.
- **Justera** ändrar händer, armbågar och blick på en rörelse. Du spelar den med grannarna och sparar den som ny variant. Originalet ligger kvar. En film går inte att justera: då flyttar du snittet, eller justerar rörelsen och filmar om.
- **En dealer får en egen kopia av standardlistan** första gången du väljer en variant. Annars ändras alla dockor samtidigt (schemat:284-298).

### Välja bort, eller radera
*Välj bort* går att ångra, och klippet ligger kvar nedtonat. *Radera* går inte att ångra. Klippkortet ligger kvar och visar *Raderat*.

| Fil | Det Radera gör |
|---|---|
| Dockans bakade klipp | Tas bort för den dealern. Går att göra om gratis |
| Rörelsen bakom, som alla dockor delar | Tas aldrig bort härifrån. Du väljer bort den (schemat:223-249) |
| Filmklipp | Visningsfilen och kortspåret tas bort. Originaltagningen ligger kvar, så klippet kan kapas om |
| Originaltagning | Går först när inget klipp använder den. Du ser vilka som kom ur den |
| Allt om en person | Full radering tar allt, också originalen och det som ligger hos leverantörerna. Den går före allt annat (MALBILD.md:270) |

- **Nekas så länge ett spel använder klippet**, också ett pausat spel eller ett bord som spelar klart en äldre version (schemat:1048-1060). Du ser vilka spel. Före trycket ser du vad som spelas i stället och om filmen var köpt (förlaga: casino: lagret/radera.ts:414-420).
- **En gemensam spärr i databasen** gäller både när du raderar och när ett spel läggs ut eller öppnas igen. Annars kan ett spel läggas ut mitt i en radering. Studion får inte själv se vad borden spelar (rättigheterna:90, :131), så svaret kommer från en funktion i `grund/publicering`.
- **En scen med ett raderat klipp** märks *ofullständig* och kan inte läggas ut. Spelarens vy döljer filen så fort radering är begärd (schemat:792), så prövningen kommer först.
- **Målbildens regel behöver ändras.** I dag får en fil raderas först när ingen rad pekar på den (MALBILD.md:232). Raderna är fasta (schemat:817-839), så då går inget klipp att radera.

### Punktbeställning och variant
- **Saknas klippet:** tryck *Beställ*. Ankare, plats, hand, kort och högsta längd är ifyllda. **Finns klippet:** tryck *Beställ variant* och skriv vad som ska skilja, till exempel "lugnare". Texten blir klippets beskrivning.
- Det nya klippet märks *Ny, inte granskad* och spelas inte förrän du har valt det. Casino gör samma sak med kommandon (casino: filmen/inspelning/variantfilm.ts:51-52).
- **För genererad film köps alltid en hel tagning från vila till vila**, också när du ber om ett klipp. Det svåra är skarven: två tagningar står cirka 20 bildpunkter isär i samma ankare i 4K, och provet som avgör saken är inte gjort (casino: dokument/oppna.md:15-16).

## 5. Varianter, slump och styrning utifrån
Varje variant har ett av tre lägen. Gamla hade liknande val (gamla: apps/admin/components/admin/dealer-clip-rule.mjs:13-19).

- **Slumpas in** (förval): Sällan, Ibland eller Ofta. Talet bakom sparas men visas inte. Etapp 5.
- **Vid en händelse:** till exempel en gest när en spelare vinner. Bara händelser som alla vid bordet ser. Etapp 6.
- **Får styras utifrån:** en regissör får önska den. Av från början. Fältet kommer i etapp 5, tjänsten senare.

| Regel för slumpen | Så här |
|---|---|
| Under rundan | Räknas ur spelversion, rundans id, sändningens nummer och ordningen i den. Allt finns också hos den som kommer sent (etapp-4/dorrar.md:188-197, :228-229). Aldrig ur ett dolt kort, belopp, saldo eller namn. Ett prov ansluter mitt i en runda |
| I vilan | Räknas ur insatsfönstrets id och en tidslucka på serverns klocka. Väntan vid skon och paus är inte avgjord. Till dess får extra vilor skilja mellan två skärmar, för regeln om lika för alla gäller klippen som krävs (malbild/scenytan.md:118) |
| Upprepning | Förvalet får alltid upprepas. En variant kommer aldrig två gånger i rad i samma sändning, som i casino: filmen/spel/serieval.ts:20-28 |

### Dörren för en regissör utifrån
Den kan vara OpenClaw, "Sprites 2" eller något annat. "Sprites 2" finns inte i något av repona (sökt), så dörren är neutral.

| Fråga | Svar |
|---|---|
| Vad byggs i etapp 5? | Bara ett frivilligt argument till väljaren i webbläsaren, provat med en påhittad regissör. Ingen väg in, inget konto, ingen lagring |
| Vad får den skicka? | En stämning ur en fast lista: lugn, glad, spänd. Den påverkar bara varianter som har stämningen och *får styras utifrån*. Aldrig kort, utfall, tider, ordning eller ett klipp som inte passar ankaret |
| Vad får den se? | En egen vy, `synligtForRegissor`, som räknar upp varje tillåtet fält: skedet, antal spelare, öppna kort. Ett prov visar att dolt kort, belopp och id aldrig kommer ut. Vyn byggs med tjänsten |
| Vilken runda gäller den? | Nästa. Den knyts till insatsfönstrets id, för rundans id finns inte än (etapp-4/dorrar.md:188-189). Spelet väntar 0 sekunder. Vid sent eller inget svar gäller slumpen |
| Spärr | En önskan skrivs aldrig i samma steg som pengarna och låser aldrig bordet. Så var det i gamla (gamla: services/game/games/blackjack/table/coordinator.mjs:147-157) |

- **Plats i trädet:** `spel/blackjack/kontrakt/onskan.ts`. Det är ett val: formen stannar i blackjack tills ett andra spel finns. Spelets klient gör om önskan till en lista med vikter till väljaren i `visning/scen3d` (etapp-5/plan-5-1.md:150). En tjänst senare kostar 10–30 USD i månaden (skattning).

## 6. Den interna vyn
- **Troliga orsaker till att den var ful, lästa ur koden:** två utseenden sida vid sida (gamla: apps/admin/components/admin/tool-surface.tsx:1-17), liten text, likadana rutor (gamla: apps/admin/components/portal/portal.css:90) och klipp som textknappar utan bild. Ingen av läsarna har sett sidorna.
- **Vad planen redan lovar:** ett enda mörkt utseende med lime (etapp-5/plan-5-0.md:128-154), tre menyval i stället för åtta för bolaget (etapp-5/plan-5-3.md:9) och två skärmbilder bredvid varandra i varje PR (etapp-5/plan-5-0.md:54). Det är cirka 70 % av den här punkten (skattning).
- **Du godkänner utseendet i visningen på telefonen (5.0 PR 6a), innan chefens sidor byggs.** Två frågor räcker: *Är det här snyggt nog?* och *Vad är fulast?* Visningen ligger i våg 1 och chefens sidor i våg 4 (etapp-5/dorrar-5.md:218-227), så allt annat byggs under tiden.

| Nr | Sak | Förlaga i casino | Leverans |
|---:|---|---|---|
| 1 | **Rollvalet är två stora val**, med ikon, stor text och en rad under | casino: studion/webb/publik.css:36-48 | 5.0 PR 6a |
| 2 | **Stora tal överst** på chefens översikt, 36–48 px, med ett ord under | casino: visningen/components/borden-vy.tsx:64-71 | 5.0 PR 6a, 5.3 PR 4 |
| 3 | **Varje spel och scen har en bild**, med läget i hörnet och en enda knapp | casino: visningen/components/borden-vy.tsx:86-125 | 5.3 PR 1 och 3a |
| 4 | **En knappform och en rubrikstorlek** överallt. En fylld knapp per vy | casino: studion/sidor/components/ui/ | 5.0 PR 6a och 6b |
| 5 | **Kartan ersätter listan med textknappar.** Finns är ljust, saknas är ihåligt, valt är lime | casino: studion/sidor/components/karta/Slingan.tsx:9-13 | 5.1 PR 5d |

## 7. Exakta ändringar
**NU** = före leveransen som bygger formatet. **E5** = resten av etapp 5. Alla radantal är skattningar. `plan-5-*.md` ligger i `nystart/etapp-5/`.

### Dokumenten (en PR, 62 rader)
| Fil och rad | Ändring, alla NU | Rader |
|---|---|---:|
| MALBILD.md:27-29, :96-119, :153, :283, :503, :517 | Trädet: de två avdelningarna, och studions molnprojekt, som har ditt ja. Ordlistan: *klippkort*, *kartan*, *stadium*, *beställning*. Handlingen är bara "ge kort" | 13 |
| MALBILD.md:178-186, :251-260, :449 | Bakningen i studion, rörelseprovet, *Ta emot en färdig docka*, filmdealer utan docka. Tabellen i avsnitt 2 och listan för etapp 6 | 23 |
| MALBILD.md:232, :270 | Regeln för radering. Full radering omfattar också filmleverantören | 5 |
| malbild/datamodell.md:111, :114 | De nya fälten på rörelser och på schemats rader | 3 |
| malbild/scenytan.md:19, :118, :160-168, :180-181, :199, :231, :237-243 | Regel 12 och vilan. Filmklippets nya fält. Klipp kan beställas i studion i etapp 6. Games film är en förlaga | 10 |
| PROTOKOLL.md:79, :132 | Tilläggsbeslut: gamla klippkartans kod raderas, kartan byggs ny. Köpt film, efter ditt svar på fråga 2 | 4 |
| etapp-5/dorrar-5.md | 5d och 5e. Ordlistan ändras i 5.0 PR 4 | 4 |

### Leveranserna i etapp 5
| Leverans | Ändring | När | Rader |
|---|---|---|---:|
| 5.0 PR 6a (plan-5-0.md:378) | De två avdelningarna, och kartan som bild med verkliga tal: 183 klipp och 124 kortplatser (plan-5-1.md:322) | E5 | 100 |
| 5.0 PR 4 (plan-5-0.md:384, :194) | Två avdelningar i meny och mappar. **Ordlistan får ett argument för ytan**, i dag är den en enda lista för alla. Studion får säga *ankare*, *stadium*, *överlapp* och *tagning* | E5 | 100 |
| 5.1 F9 (plan-5-1.md:381) | Kortplatser heter alltid med hand: `P2H1C1` | **NU** | 10 |
| **5.1 F6** (plan-5-1.md:385, :305) | Databasfil `060`: de nya fälten i avsnitt 4. Stadium och mål i `handlingar.ts`. Tabellen med 87 klipp mot stadium. **Regeln för bakning:** en ny rörelse läggs under samma nummer | **NU** | 170 |
| 5.1 PR 5a (plan-5-1.md:400) | Den läsbara raden med prov. Förval i standard-1. `provaScen` nekar en scen med raderad fil eller obakad rörelse | E5 | 130 |
| **5.1 PR 5d, ny** | **Kartan, bara läsning:** stadier, rutnät, hål, högerruta. Efter 5a och 5.0 PR 4 | E5 | 700 |
| **5.1 PR 5e, ny** | **Spela klippet och grannarna på kartan.** Efter 2, 3a och 5d. Säkerhetsregeln för 3D gäller i dag bara steg 4 och bordet (plan-5-0.md:308) och får steg 3. Bara docka, film kommer med PR 8 | E5 | 400 |
| 5.1 PR 6a (plan-5-1.md:403) | Slumpen enligt avsnitt 5, och argumentet för regissören | E5 | 120 |
| 5.1 PR 8 (plan-5-1.md:406) | Skriv metod på varje klipp. Mät fem klipp på en maskin utan grafikkort | E5 | 40 |

- **Summa:** 1 770 rader, varav 180 nu. 1 570 hör till 5.1, 12 % ovanpå dess 12 800 (plan-5-1.md:408). **Ingen ny tabell i etapp 5.** Fil `001` och 5.0 PR 1, som byggs nu, rörs inte.
- **Fyra tillägg till det som är bestämt:** regeln för radering, bakningen efter ditt val, kartan och köpt film. Kartan och köpt film strök du den 29 december (PROTOKOLL.md:79).

### Listan för etapp 6
| Nr | Vad | Rader | Varav nya |
|---:|---|---:|---:|
| 6.1 | Spara, låsa och lägga ut en scen | 2 000 | 0 |
| 6.2 | Kartan skrivbar: förval, välj bort, dra klipp, **radera** med gemensam spärr. Avgör var osparade val ligger, förslagsvis i `scenes.draft` (schemat:330) | 2 000 | 1 400 |
| 6.3 | **Samtycke och full radering.** Sedan ta emot en färdig docka, och filmdealer utan docka. Kontrollen ur *Prova egen docka* (5.1 PR 7, plan-5-1.md:405) och kommandot för lätta varianter återanvänds | 1 700 | 900 |
| 6.4 | Jobb: lätta varianter, bakning, filma dockan, **punktbeställning**, variant. Beställningsnumret | 2 200 | 700 |
| 6.5 | **Ladda upp en tagning och kapa vid ankare.** Grön film till spelarens format: friläggning, mask, kortspår | 2 500 | 2 300 |
| 6.6 | **Finlira:** justera händer, armbågar och blick (redan i MALBILD.md:184, :258) | 1 000 | 0 |
| 6.7 | Skapa dealer: skelett av en färdig 3D-yta först, sedan underlag och köp | 5 000 | 0 |
| 6.8 | Ankarbilder och köp av genererad film. Efter ditt ja och ett skarvprov. `purchases.person_id` (schemat:405) får vara tomt bara när dealern saknar person | 1 500 | 1 500 |

Summa 17 900 rader, varav 6 800 nya. Därefter kommer varianter vid en händelse, och regissören som egen tjänst. 6.8 är det enda i listan som kan vänta utan att något annat stannar.

## 8. Risker
| Risk | Sannolikhet | Påverkan | Vad som dämpar |
|---|---:|---:|---|
| **Nytt klipp träffar inte ankaret i bild, och dealern hoppar** | 4 | 4 | Mätt gräns och toning. Hel tagning från vila till vila. Skarvprov före 6.8, cirka 13 USD, efter ditt ja |
| Genererade klipp blir dyrare än planen | 4 | 3 | Högsta pris och dagens tak före köpet. Prova en tagning först. Köp byggs sist |
| Ursprung och rättighet är inte klarlagda | 4 | 5 | Märks på varje klipp, i tre led. Spärrat klipp nekas. Bedöms före skarp publicering |
| Radering tar bort något ett spel behöver | 3 | 5 | Den gemensamma spärren. Risken sjunker till 2 när den finns och är provad |
| Kartan blir svår att överblicka | 3 | 3 | Tre lager, förvalt filter, automatiskt förval. Provas med 183 klipp i visningen |
| Ett ankare ändras, och många klipp slutar passa | 3 | 4 | Version på varje ankare. Studion visar hur många klipp som berörs |
| Filmning i molnet blir för långsam eller dyr | 3 | 3 | Mäts i 5.1 PR 8. Till dess körs den på en utvecklares dator |
| Etapp 6 växer med cirka 60 % (skattning) | 4 | 3 | 6.8 är fristående. Varje leverans går att använda för sig |
| Dockan från games saknar godkännande eller mått | 4 | 3 | Kontroll i dörren, med besked om vad som saknas |

## 9. Frågor till dig
| Nr | Fråga | Byggs om du inte svarar |
|---:|---|---|
| 1 | Räcker en app med två tydliga avdelningar, eller vill du ha två skilda projekt? | En app. Den går att dela senare. Studions eget molnprojekt har redan ditt ja |
| 2 | Du strök köpt film den 29 december, och samma natt ville du kunna välja ankarbilder som metod. Ska köpt film tillbaka? | Fälten läggs in nu. Köpet byggs sist, och bara efter ditt ja |
| 3 | Är skrivsättet `GIV A2M-P2H1C1-A2M` rätt? | Ja. Det går att ändra utan att röra klippen, för raden räknas ur fälten |
| 4 | Är visningen snygg nog, och vad är fulast? | Chefens sidor väntar. Allt annat byggs |
| 5 | Ska ett klipp gå att radera medan ett spel använder det? | Nej. Du ser vilka spel, och byter klippet först |
| 6 | Vad är "Sprites 2"? | En neutral dörr. Inget kopplas in |
| 7 | Bakningen av rörelser flyttar från *Skapa dealer* till *Studion*, efter ditt val av klipp. Är det rätt? | Ja. Dockan godkänns efter ett kort rörelseprov, och resten bakas i studion |

## Avvisad kritik
| Fynd | Vad kritikern ville | Varför texten står kvar |
|---|---|---|
| Reglerna 22 | Behåll *Studion* för hela appen, och döp den andra avdelningen till *Klipp och scen* | Du kallar själv den delen "studion". Dubbelheten är sann, men löst åt andra hållet: hela appen heter *utvecklarens app* |
| Ägaren 21, en del | Låt skissen summera till 87 | Två andra fynd (reglerna 23, bygge 13) kräver en enda enhet. Skissen räknar klippkort, 72 stycken, och säger att de rymmer 87 klipp. Resten av fyndet är infört |
| Bygge 3, en del | Lägg beställningsnumret i databasfil `060` nu | Inget jobb körs i etapp 5, så tabellen är tom. Kolumnen läggs till i 6.4. Resten av fyndet är infört |
| Bygge 5, ett bevis | Filen `filmen/anrop/runway-api.ts` | Den finns inte. Rätt fil är casino: filmen/runway-api.ts, 752 rader (mätt). Slutsatsen håller och är införd |
