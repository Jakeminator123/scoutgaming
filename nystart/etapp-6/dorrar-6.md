# Dörrarna i etapp 6: studion mot kärnan och innehållet

**Slutsats**

- **Ingen dörr behöver göras om.** Av 67 rader i avsnitt 1, utom webbens, finns 17 på `main`, 16 kommer ur etapp 4 och 5, och 34 byggs i etapp 6 (räknat). Tolv saker beställdes av etapp 4 och 5 (avsnitt 2). Sex är inskrivna i planen för 5.1, två är inskrivna och prövas vid intaget, två tas av 6.1-F3, en fanns redan i publiceringen, och en blir ingen egen PR: 6.1-2 väntar på hela spelbordet.
- **Ledaren har avgjort tjugo saker 30 december.** De står sist i avsnitt 2 och är införda här och i planerna.
- **30 motsägelser och fel i de fyra planerna är avgjorda och rättade (avsnitt 3).** Sju hade gett fel i drift. De tre värsta: raderingen hade missat filerna i det publika lagret, två låsordningar hade kunnat låsa sig mot varandra, och utvecklaren hade inte fått öppna spelet som *Lägg ut* skapar.
- **Åtta databasfiler och två nya låsklasser** (avsnitt 4). Numren delas ut först när PR:en är nästa att merga.
- **79 PR:er: 44 som syns och 35 förarbeten, omkring 49 600 rader med prov** (skattat), och omkring 8 350 rader flyttad Python (mätt) med högst 3 001 rader prov. Målbildens tal är 17 900 (skattat där).
- **Minsta version som är ett helt stopp: 32 PR:er och 22 200 rader** (räknat på skattningar). Då går en docka från fil till utlagt spel utan kod, kartan överlever ett nytt rörelsepaket, och en person går att radera helt. **Den innehåller inte allt ägaren har bett om:** beställa, variant och bygga en dealer byggs direkt efter (avsnitt 5).
- **18 PR:er, omkring 9 700 rader, får börja nu** utan något ur etapp 4 eller 5 (räknat). Två av dem syns för ägaren och gick först och är inne: 6.8-1 och 6.7-0.
- **Kritiken:** 47 fynd är prövade. Svaret på vart och ett står i ett kvitto som finns i historiken. Talen där är de som gällde före ledarens avgöranden.

**Så läses det.** *Läst* är öppnat av mig på `main` (7aa5d8329) eller i planerna. *Antaget* är inte prövat. Tal är *mätta*, *räknade* eller *skattade*. Inget är kört. Den här filen går före de fyra planerna där de skiljer sig.

**Läget 30 december.** Efter 7aa5d8329 har publiceringen (etapp 4 steg 5, hela, #1383), paketintaget (5.1 F14, #1382) och kontraktet efter rörelsepaketet (5.1 F15a, #1384) gått in. Sedan dess har också paketets vägar (5.1 F15, #1385), lobbyn (5.2 PR 2, #1387), lagringen (5.1 PR 3a, #1390), paketfilmen (5.1 PR 4a, #1392), bakningen (5.1 F10, #1389), bordets tider med F15b (5.1 F8, #1393) och uppföljningen av paketintaget (5.1 F14b, #1394) gått in. Etapp 4 är 79 % (steg 1 till 5 hela, och steg 7 del 0a, B och C), och etapp 5 har 31 av 67 PR:er på `main` (46 %). Etapp 6 har 2 av 79: den klickbara visningen (6.7-0, #1391) och tre delar i utseendet (6.7-F1, #1396). Spelbordet (etapp 4 steg 6), dockspelaren (5.1 PR 2), inloggningen (5.0 PR 3a) och studions skal (5.0 PR 4) byggs. I etapp 6 byggs 6.4-F1 till F3, 6.1-F1 till F3, 6.8-1, 6.3-F2 och 6.6-F1 och F3. Det som är läst i publiceringen är märkt #1383.

**PR-namnen är nya och gemensamma.** `6.3-1` syns, `6.3-F1` är ett förarbete. Förut hette olika leveranser samma sak i två planer (S1 till S4, F1 till F3).

| Plan | Förut | Nu |
|---|---|---|
| plan-6-1 | F1, F2, F3 · F4 · S1 till S4 · K1 till K5 | 6.1-F1, F2, F3 · 6.2-F1 · 6.1-1 till 4 · 6.2-1 till 5. **Nya:** 6.1-5, 6.1-F4, och efter kritiken 6.1-F5, 6.2-F2, 6.2-F3 |
| plan-6-2 | G6, G7, G8, G10 · G2, G3, G4, G5, G9 · S1 till S5 · J1 till J5 | 6.3-F1 till F4 · 6.4-F1 till F5 · 6.3-1 till 5 · 6.4-1 till 5. **Ny:** 6.3-F5. **Borta:** G1, som blev 6.1-F1 och F2 |
| plan-6-3 | 6.5-F1 till F5, 6.5-1 till 6, 6.8-F1, F2, 6.8-1 till 4 | Oförändrade |
| plan-6-4 | F0a, F0b, F0c · F1 till F3 · Y0, D0, P0, P1 till P3, K0 · D1 till D7 · Y1, Y2 | 6.6-F1, F2, F3 · 6.6-1 till 3 · 6.7-F1, F2, F3, F4 till F6, F7 · 6.7-1 till 7 · 6.7-8, 6.7-9. **Nya efter kritiken:** 6.7-0, 6.7-10 |

---

## 1. Anropen

**Läge:** *Inne* finns på `main` (läst). *Etapp 4* och *Etapp 5* är planerat där. *6.x* byggs här. **Beställt** betyder att raden också står i avsnitt 2 och är inskriven i planen för etapp 5.

### Från studion (`ytor/studio`)

| Paket | Funktion | Används i | Läge |
|---|---|---|---|
| `grund-konton` | `skapaApp`, `skyddad`, `provaSida`, `filsvar`, `svar` | Alla sidor och rutter | Inne |
| `grund-konton` | `skyddad` med `forarbete` | 6.3-F5, 6.1-4 och alla uppladdningar | 6.1-F2 |
| `grund-konton/regler` | `person.radera`, i vyn Utvecklare | 6.3-2, 6.7-10 | Inne |
| `grund-konton/regler` | `jobb.kopa` bara för `admin` | 6.7-6, 6.8-2, 6.8-4 | 6.1-F1. I dag har hela vyn Utvecklare rätten (läst) |
| `grund-bolag` | `lasBolagen`, `lasBolagEnsam`, `kravBehorighet`, `skrivJournal` | 6.1-2, 6.2-4, 6.3-1 till 6.3-4 | Inne |
| `grund-bolag` | Sexton nya journalord, listade i plan-6-1 avsnitt 5. `dealer.person_denied` säger vem som svarade att en dealer inte är en verklig person | 6.1 till 6.8 | 6.1-F1, alla på en gång |
| `grund-filer` | `bestallTillstand`, `hamtaNyckel`, `lasTillstand`, `provaUppladdning`, `slutforUppladdning`, `sistaTillstand` | 6.3-F5 | Inne |
| `grund-filer` | `registreraFil`, `lasFil`, `skapaPrivatLager`, `skapaPubliktLager` | 6.1-4, 6.1-5, 6.3-F5, 6.4-4, 6.6-2 | Inne |
| `grund-filer` | `begarRadering(tx, { ids })` | 6.2-4, 6.5-2, 6.7-10 | 6.3-F2 |
| `grund-filer/bildform`, `/pekare` | Bildkontrollen, och att en raderad fil inte får en ny pekare | 6.1-4, 6.1-5, 6.3-3 | Inne (5.1 PR 3a, #1390) |
| `grund-publicering` | `skapaSpel`, `publiceraVersion`, `tilldelaScen`, `lasTilldelade` | 6.1-2 | Inne (#1383) |
| `grund-publicering` | Öppna ett spel som aldrig varit öppet, med `spel.publicera` | 6.1-2 | 6.1-F3. I dag öppnar publiceringen aldrig ett spel (läst i #1383) |
| `grund-publicering` | `lasSpelMedScen`, `foljScenen` | 6.1-2 | 6.1-F3 |
| `grund-publicering` | `lasAnvandning` | 6.2-4, 6.3-2, 6.7-10 | 6.2-F3, på funktionen i 6.2-F1. Före grinden |
| `spel-blackjack/spelbord` | `provaRegler` | 6.1-2 | Etapp 4 steg 6, hela |
| `spel-blackjack/kontrakt/handlingar` | Handlingarna med stadium, mål och `kravs` | 6.1-2, 6.2-3, 6.5-1 | Inne |
| `spel-blackjack/klient` | `valj-rorelse` med frivilliga vikter | 6.7-9 | Etapp 5: 5.1 PR 6a |
| `innehall-scener/lagring` | `lasAllaScener`, `lasBolagsval`, `lasPublikScen` | 6.1-1, 6.1-2 | Inne |
| `innehall-scener/lagring` | `lasScenunderlag`, med bordet som bolaget valde | 6.1-2 | Stillbild inne (5.1 PR 3a). Docka i 5a. **Beställt i 5a:** tar dealerlåset själv |
| `innehall-scener/kontroll` | `provaScen` | 6.1-2 | Stillbild inne (5.1 PR 3a). Docka i 5a |
| `innehall-scener/lagring` | `skapaScen`, `sparaUtkast`, `lasScenposter`, `sattScenlage`, `sparaScenversion` | 6.1-1, 6.1-2 | 6.1-1 och 6.1-2. En enkel `skapaScen` (id, namn och vem som skapade) är inne sedan 5.1 PR 3a |
| `innehall-bord`, `-bakgrunder` | Lagringen: läsa och spara en rad | 6.1-1, 6.1-5 | Inne (5.1 PR 3a) |
| `innehall-personer/lagring` | `taDealerlas(tx, dealerId, 'ensamt' \| 'delat')` | 6.1-2, 6.2-1 till 5, 6.3-2 | **Inne** (#1465), bruten ur 5.1 PR 5a och 6.3-F3 |
| `innehall-personer/lagring` | `skapaPerson`, `lamnaSamtycke`, `draTillbaka`, `kravPerson`, `raderingsfoljd`, `borjaRadera`, `knytPerson`, `taPersonlas` | 6.3-1, 6.3-2, 6.3-3, 6.3-F5, 6.4-2, 6.7-4, 6.8-2 | 6.3-F3. `taPersonlas` är inne (#1465) |
| `innehall-dockor/lagring` | `skapaDealer`, med en ägare som alltid är Scout | 6.3-3, 6.3-5, 6.7-1 | **Beställt**, 5.1 PR 5a |
| `innehall-dockor/lagring` | Godkänn en version med tre kontroller | 6.3-4, 6.7-2 | 6.3-4 |
| `innehall-dockor/lagring` | `sattDealerlage`: ta ur listan, ta tillbaka, radera | 6.7-10 | 6.7-10 |
| `innehall-dockor/byggformat` | Dockbygget: steg, filer och val | 6.7-1, 6.7-4 | 6.7-F2 |
| `innehall-rorelsescheman` | Standardlistan, den läsbara raden | 6.2-1, 6.2-2 | Etapp 5: 5.1 PR 5a |
| `innehall-rorelsescheman/lagring` | `lasKlippval`, `sparaKlippval`, `sparaDirektiv`, `frysSchema` | 6.2-1 till 5, 6.1-2 | 6.2-F2. 6.1-2 fryser bara standardlistan, 6.2-1 valen |
| `innehall-rorelsescheman/kontroll` | `passar(uppgift, kort)`, `nyttVal`, med en neutral uppgift | 6.2-1, 6.2-3 | 6.2-F2 |
| `innehall-filmklipp` | `somUppgift(klipp)`: rutten gör om filmklippet, för `rorelsescheman` får inte läsa `filmklipp` | 6.2-1, 6.2-3 | 6.2-F2 |
| `innehall-rorelser` | `provaRorelse`, `flyttaKort`, `baklanges` | 6.4-4, 6.5-5, 6.6-2 | Inne |
| `innehall-rorelser` | Paketets lista, `lasSpar` | 6.2-1, 6.4-4, 6.5-1, 6.6-1 | Inne (5.1 F14) |
| `innehall-rorelser` | Graf, vägar och täckning | 6.8-3 | Inne (5.1 F15) |
| `innehall-rorelser` | `justera` och receptet | 6.6-1, 6.6-2 | 6.6-F1, F3 |
| `innehall-rigg/figur` | `loadFigure`, `poseOfFrame` | 6.6-1, 6.7-2 | Inne |
| `innehall-rigg` | `matJustering`, `./handprov` | 6.6-1 | 6.6-F3, F2 |
| `innehall-filmklipp` | Format, kontroll, kortspår, lagring | 6.2-1, 6.5 | Etapp 5: 5.1 PR 4b och 5a |
| `innehall-filmklipp/lagring` | `frysFilmdealer` | 6.2-1 | 6.2-1 |
| `innehall-filmklipp/tagning` | `foreslaSnitt`, `provaSnitt`, `lageMotListan` | 6.5-1, 6.5-2 | 6.5-F2 |
| `grund-jobb` | `bestall`, `koa`, `begarAvbrott`, `lasJobb`, `lasBestallningar` | 6.3-2 och framåt | 6.4-F2 |
| `grund-jobb` | `planera`, `godkannKop`, `kopLage` | 6.4-5, 6.7-6, 6.8-3, 6.8-4 | 6.4-F5 |
| `visning-scen3d` | `skapaUppspelare` med bord, bakgrund och kort | 6.1-1 | Inne |
| `visning-scen3d` | `skapaUppspelare` med docka, och med film | 6.2-1, 6.3-4, 6.5-2, 6.6-1 | Etapp 5: 5.1 PR 2 och 4b |
| `visning-scen3d` | `stillbild` · `visaPose` (tar en färdig pose), `punkt` | 6.1-4 · 6.6-1 | 6.1-4 · 6.6-F2 |
| `visning-utseende` | `Bildkort`, `Valkort`, `Segment`, `Bekrafta`, `Dialog`, `Stegrad`, kvittot | Alla sidor | Inne |
| `visning-utseende` | `Reglage`, `Prisruta`, `Jamfor` | 6.4-5, 6.6-1, 6.7, 6.8-3 | 6.7-F1 |

### Från dealerworkern (`tjanster/dealerworker`)

Den får aldrig nå konton, bolag, plånbok, publicering, spelbord eller spel, inte ens genom en annan fil (`granser.json`, läst). Det är skälet till att varken journalen eller `lasAnvandning` anropas härifrån.

| Paket | Funktion | Används i | Läge |
|---|---|---|---|
| `grund-databas` | `skapaPool`, `transaktion`, `kravSchema` | Skalet | Inne |
| `grund-jobb` | `hamta`, `livstecken`, `vanta`, `klart`, `farRullasUt` | 6.4-F3, 6.4-F4 | 6.4-F2 |
| `grund-jobb` | `markeraSkickat`, `sparaUppgift`, `avslutaKop` | 6.7-F7, 6.8-F2 | 6.4-F5 |
| `grund-filer` | `registreraFil`, `skapaPrivatLager`, `skapaPubliktLager` | Alla jobb | Inne |
| `grund-filer` | `taBort`, `kvarAttRadera`, `markeraRaderad`, `sistaTillstandForPerson`, `foraldralosa` | 6.3-2, 6.3-F4 (städningen i slingan) | 6.3-F2 |
| `innehall-personer/lagring` | `korRadering(tx, { personId, jobbId })`, enda anropet av `studio.erase_person`. SQL får bara ligga i `lagring.ts` (läst) | 6.3-2 | 6.3-F3, på funktionen i 6.3-F1 |
| `innehall-personer/lagring` | `kravPerson`, när jobbet startar och före varje sparad fil | 6.3-3 och framåt | 6.3-F3 |
| `innehall-personer/lagring` | `taDealerlas` | 6.3-3, 6.4-1, 6.7-1 | **Inne** (#1465) |
| `innehall-rigg/kontroll` | `kontrolleraLeder`, `kontrolleraHud` | 6.3-3, 6.7-1 | Inne |
| `innehall/rigg/baka.ts` | Baka en rörelse på en docka | 6.3-3, 6.4-1, 6.6-2 | Inne (5.1 F10, #1389) |
| `innehall/dockor/latt.ts` | De två lätta varianterna | 6.3-3, 6.7-1 | Inne (5.1 F10, #1389) |
| `innehall-dockor/lagring` | `sparaDockversion` | 6.3-3, 6.7-1 | 6.3-3 |
| `innehall-dockor/lagring` | `oppenBakning` | 6.3-3, 6.4-1, 6.6-2 | 6.3-3 |
| `innehall-rorelser` | `lasSpar` mot fillagret | 6.4-1, 6.4-3 | Etapp 5: 5.1 F16. `lasSpar` mot en mapp är inne (F14) |
| `innehall-bord` | `tillBild`, `kortHorn`, `kortplats`, `MATT` | 6.4-3, 6.5-3 | Inne |
| `innehall-filmklipp` | Friläggning, kortspår, kortföljd, mätning | 6.5-3 till 6.5-6 | 6.5-F4, F5, 6.5-6 |
| `innehall-filmklipp/lagring` | Spara tagning, snitt och klipp | 6.4-3, 6.5-1, 6.5-3 | 6.5-F3 |
| Egen mapp | `steg.ts`, `film/ffmpeg.ts` | 6.4-3, 6.5, 6.7 | 6.5-F1 |
| Egen mapp | `leverantor/{film,modell}.ts` bakom ett gränssnitt: `skicka`, `hamta`, `radera` | 6.7-F7, 6.8-F2 | Gränssnittet i 6.4-F5 |

### Från webben, som etapp 6 ändrar

| Vem | Vad | Läge |
|---|---|---|
| Bolagets *Nytt spel* (5.3 PR 3a) | Går genom `lasScenunderlag`, som då tar dealerlåset delat | **Beställt**, 5.1 PR 5a |
| Bolagets val | Bara en dealer med status `ready` är ett nytt val. En egen scen ligger överst | Statusen före 5.3 PR 3a (ledarens avgörande i [protokollet](../PROTOKOLL.md)). Sorteringen i 6.1-2. Båda i `lasBolagsval` |
| Bolagets yta | Texten *Pausat: dealern är borttagen* | 6.3-2, på `pausadAv: 'erasure'`, som är inne (#1383) |
| Bolagets spelkort | *Bordet är bytt för att passa den nya dealern. Välj bord.* | 6.1-3 |
| Chefens bolagssida | *Lägg till* tas bort | 6.1-3 |

**Rutterna för filer:** `GET /studio/api/fil/[id]` kommer med 5.1 PR 7 och släpper bara ut rörelser. 6.3-F5 lägger till dockor, personer och filmklipp, med prövning av personen. Den som går in först skapar rutten. Alla rutter med rätt och PR står i plan-6-1 (avsnitt 2), plan-6-2 (avsnitt 5) och plan-6-4 (avsnitt 1).

---

## 2. Det som saknas, och vem som bör ta det

### För in i etapp 4 och 5 innan leveransen byggs

Planen för 5.1 är [plan-5-1.md](../etapp-5/plan-5-1.md), och för 5.0 [plan-5-0.md](../etapp-5/plan-5-0.md). Ledaren prövar det som står som *prövas vid intaget*, och det som saknas då läggs i en liten uppföljning.

| # | Leverans | Vad | Varför | Om det inte görs | Läge |
|---:|---|---|---|---|---|
| 1 | Etapp 4 steg 5 del D | `publiceraVersion` kan öppna ett spel som aldrig har varit öppet, med rätten `spel.publicera`. Att pausa och öppna igen kräver `spel.lage` som i dag | *Lägg ut* öppnar Scouts nya spel, men vyn Utvecklare saknar `spel.lage` (läst). Att ge vyn hela rätten hade låtit en utvecklare pausa alla bolags spel | 6.1-F3 bygger det, omkring 50 rader (skattat) | **Tas av 6.1-F3.** Publiceringen är byggd |
| 2 | Etapp 4 steg 5 del D | `Scenprov` bär dealerns slag och bordets form | Dörren ska neka ett bord i fel form när dealern är film. Frågan stod öppen i etapp 4:s [dorrar.md](../etapp-4/dorrar.md) | 6.1-F3 ändrar kontraktet | **Fanns redan (#1383).** `Scenprov` bär `dealer`, `bordsform` och `valtBordsform`. Dörren prövar slaget mot scenens rad och nekar en film vid ett bord i en annan form (läst). `provaScen` fyller i fälten (5.1 PR 3a och 5a). `foljScenen` i 6.1-F3 får formen per bord från ytan |
| 3 | Etapp 4 steg 6 | `provaRegler` som egen liten PR först i steget | Redan beställt i [dorrar-5.md](../etapp-5/dorrar-5.md), rad 8. *Lägg ut* behöver samma sak | 6.1-2 väntar på hela steget | **Kom för sent.** Spelbordet byggs som ett steg, och 6.1-2 väntar på det |
| 4 | **5.1 PR 5a** | **`innehall/personer/lagring.ts` med bara `taDealerlas`.** Resten av paketet står kvar i `vantar` till 6.3-F3 | Bolagets publicering måste ta låset. Mappen nås av `dockor`, `rorelsescheman`, `filmklipp`, webben och dealerworkern (läst) | 6.1-2 bygger det och ändrar 5.1:s och 5.3:s kod | Inskriven i planen |
| 5 | **5.1 PR 5a** | **`lasScenunderlag` tar dealerlåset delat, när transaktionen skriver, innan den läser.** Den tar ett `Tx` och ser på `tx.lage` | Då kan ingen ny väg till publicering glömma det | Ett klipp kan raderas medan ett spel läggs ut | Inskriven i planen |
| 6 | 5.1 PR 5a | `skapaDealer(tx, { namn, slag, person, agare })` i `innehall/dockor/lagring.ts` | Startinnehållet behöver den ändå. Tre leveranser här använder den | 6.3-5 bygger den | Inskriven i planen |
| 7 | 5.1 PR 5a | `innehall/rigg/lagring.ts` | En dockversion måste peka på en rad i `rigs`. Ingen plan i etapp 6 skriver filen, och `vantar` ska bli tom | 6.3-3 bygger den | Inskriven i planen |
| 8 | 5.1 F10 | `baka.ts` och `latt.ts` som funktioner: filer in, filer ut, och numret på bakningen som argument | De ska bli jobb utan att skrivas om | 6.3-3 och 6.4-1 blir större | **Inne (#1389), prövad.** Filer in och filer ut. Numret på bakningen är inget argument: lagringen sätter det (5.1 PR 5a) |
| 9 | **5.1 PR 5d** | **Kartan får listan med lägen som argument**, och högerrutan är delad i en fil per del | 6.2-1 lägger dealerns egna val ovanpå standardlistan. Fem leveranser fyller sedan högerrutan | 6.2-1 skriver om kartan | Inskriven i planen |
| 10 | 5.1 PR 8 | Kommandot behåller hela tagningens film och skriver snitten som en lista | 6.4-3 gör en tagning av dem i 6.5:s format | Två snittformat | Inskriven i planen |
| 11 | 5.0 PR 4 | Säkerhetsregeln för 3D är en rad per sida. *Lägg till* i 5.3 PR 2 är en egen fil | 6.3-3 slår på 3D i steg 1 och 2, 6.1-4 i steg 5, 6.5-2 och 6.8-2 på sina sidor. 6.1-3 tar bort en fil och inget annat | Små ändringar i delade filer | Inskriven i planen. Byggs nu, prövas vid intaget |
| 12 | **Etapp 4 steg 5 del D** | Databasfil `032` får en kolumn till: bolagets eget bord, när scenens används i stället. Tom annars | Bolagets val ska komma tillbaka när bordsformen passar igen, och spelkortet ska kunna säga att bordet är bytt | 6.1-F3 får en egen databasfil | **Tas av 6.1-F3**, med databasfilen *bolagets bord* (avsnitt 4). `032` är inne utan kolumnen |

### Luckor mellan de fyra planerna, och vilken leverans som tog dem

| Lucka | Varför den fanns | Nu |
|---|---|---|
| *Lägg till* en bakgrund eller ett bord i biblioteket | Målbilden avsnitt 6 lovar det, 5.1 lämnade det hit, ingen plan tog det | **6.1-5**, 500 rader (skattat) |
| *Ladda upp en rörelse* | Målbilden avsnitt 6 lovar det. plan-6-1 skickade det till 6.4, som inte tog det | I **6.4-2**. Ett hål utan rörelse hade annars en knapp som inte gav något |
| *Beställ variant* för en docka gav samma rörelse en gång till | En text ändrar ingen rörelse. Köpt film kommer i 6.8 | 6.4-4 visar vägarna som finns: ladda upp, *Justera* och senare köp. Texten blir beskrivningen |
| Uppladdningens skärm och rutter fanns inuti 6.3 *Ta emot en docka* | Fyra andra leveranser väntade på hela den | Eget förarbete, **6.3-F5** |
| Provet av hela vägen, och den tomma listan `vantar` | Varje plan provar sin del | **6.1-F4**, 400 rader (skattat) |
| Vem raderar filen som 6.2-4 har begärt bort | plan-6-1 sade raderingsjobbet, som bara tar personer | Städningen i dealerworkerns slinga, 6.3-F4. Den ligger i minsta versionen |
| Ett tillbakadraget klipp som blir fritt | plan-6-1 sade att 6.3 raderar det av sig självt | Varje *Lägg ut* och *Radera* prövar dem och begär bort de fria. Filtret *Väntar på radering* visar resten (6.2-4) |
| Ta bort en dealer, och en tagning | Ingen plan hade en knapp | **6.7-10** och **6.5-2** |
| Klickjobb i CI för studion | Ingen plan nämnde taket på fem minuter | **6.1-F5**, 250 rader (skattat) |
| Rörelserna till rörelseprovet i 6.3-4 | Provet kom före bakningen som jobb | `ta-emot-docka` bakar just dem |

### Ledarens avgöranden (30 december)

Svaren på det som bara ledaren kan ta, också punkterna under `till_ledaren` i kvittot, som finns i historiken.

| # | Sak | Avgörande |
|---:|---|---|
| 1 | De tolv beställningarna | Läget står per rad i tabellen ovan. Nummer 1 och 12 tas av 6.1-F3, och nummer 2 fanns redan |
| 2 | En femte funktion med ägarens rätt, *äldre spelversioner i bruk* (6.2-F1) | Ja. Studion får köra den, och svaret är bara spel och version |
| 3 | Omfånget | 79 PR:er, 2,8 gånger målbildens tal. De fyra stoppen i avsnitt 5 gäller. Det B saknar byggs direkt efter B och stryks bara av ägaren |
| 4 | Databasfilernas nummer | Delas ut först när PR:en är nästa att merga. Upptagna 1 januari, alla på `main`: `001` till `003`, `010`, `011`, `030` till `033`, `040` och `060` till `068`. Utdelade: `069` till *tagningar* (6.5-F3, byggs), `070` till *dockbyggen* (6.7-F2, startas när `069` är inne) och `071` till 6.1-1, om den behöver en fil |
| 5 | Två nya låsklasser, en person och en dealer | Ja. Klass 1 till 9 är upptagna, och numren delas ut vid merge, som för databasfilerna |
| 6 | Bolagens spelnamn när en person raderas helt | Raderingen byter namn och adress på alla spel som visar eller har visat personen, hos alla bolag och utan kryssruta. Avgjort 31 december (databasfil `068`) |
| 7 | Bolagets bord byts till scenens när en ny film kräver en annan form | Godkänt, eftersom bolaget ser det och valet sparas (nummer 12, i 6.1-F3) |
| 8 | Ändringar i `ci.yml` och `ci.test.ts` i fyra PR:er: 6.1-F5, 6.5-F1, 6.1-F4 och 6.7-F4 | Ja, en PR i taget |
| 9 | Nya rättigheter i databasen (6.3-F1) | Ja, med två granskare |
| 10 | Livslängden på publika filer för en dealer med person | En timme. Talet skrivs i samtyckets text. Det är inte mätt |
| 11 | Grinden: dealerworkern i molnet, 25 till 85 USD i månaden (skattat) | Ägaren sa ja 1 januari, och dealerworkern körs i molnet sedan samma dag. 6.3-2 är inne. Grinden är fortfarande stängd: den öppnas först när en påhittad person har raderats där |
| 12 | Hand 3 och 4 (fråga 13 i [målbildens](../MALBILD.md) avsnitt 14) | Målbildens förval gäller tills ägaren svarar: dealern står kvar och visningen gör resten |
| 13 | Handmått ur två filmade förlagor | Ägarens fråga. Förval: de används, och byts utan ny kod om svaret är nej |
| 14 | Våg 0 | Väntar inte på etapp 4 och 5 och får börja nu. 6.7-0 (#1391) och 6.8-1 (#1412) gick först och är inne |
| 15 | GPU-workern och läppsynkkedjan | Rörs inte av någon leverans (ägarens ord 29 och 30 december) |
| 16 | Ett program i CI eller i en container (FFmpeg i 6.5-F1 och 6.4-F4) | Inget nytt beroende i `AGENTS.md`:s mening: regeln gäller paket i `package.json`. PR:en delas inte. Versionen låses, PR-texten nämner programmet, och granskaren prövar raden. Blender och de två låsta Pythonmiljöerna (6.7-F3) är paket med egna låsfiler och går in i en egen PR, som planen säger. 79 PR:er står kvar |
| 17 | Avvikelser i förplanerna som saknar ett eget beslut, bland dem de fyra i [plan-6-1](plan-6-1.md) | Planens förval byggs |
| 18 | Två granskare på 6.1-F3 | Ja. Den bär en databasfil och bolagets val |
| 19 | `lasSpelnamn` | Inte byggd i etapp 4 steg 5. Vad beviset tillåter för en spelare, ett bolag och Scout avgörs av ledaren före 5.3 PR 4 |
| 20 | 5.1 PR 5a, skattad över riktmärket 1 500 rader | Avgörs när leveransen planeras. Delas den går de fyra beställda delarna in först, och etapp 5 räknas då som en PR till: 68 i stället för 67 |
| 21 | Containern och minnesprovet (6.4-F4) | Är inte med i köns led (6.4-F1 till F3), eftersom datorn som bygger saknar ett containerprogram. **Avgjort 1 januari:** ett eget jobb i CI, `dealerworker`, bygger och provar containern. 6.4-F4 är inne (#1547). 79 PR:er står kvar |

---

## 3. Motsägelserna, och hur de är lösta

Alla rader är införda i planerna.

### Hade gett fel i drift

| # | Sak | Så stod det | Så är det nu |
|---:|---|---|---|
| 1 | **Personens filer i det publika lagret** | plan-6-2: en dealers alla filer ska bära samma person. plan-6-3: en publik fil kan aldrig bära en person | Databasen nekar en publik fil med person (läst). Spärren gäller därför bara privata filer. Vyerna `studio.dealer_files` och `studio.person_files` (6.3-F1) hittar resten genom dealern: lätta dockor, bakningar, egna rörelser, film och stillbilder. Varje ny tabell med dealer och fil läggs in i `dealer_files` |
| 2 | **Låset per dealer** | plan-6-1: ett transaktionslås. plan-6-2: ett eget lås för dockans versioner. plan-6-4: ett radlås på `dealers` | Ett lås för allt. Radlås går inte: dealerworkern och webben får inte ändra i `dealers` (läst) |
| 3 | **Låsens ordning** | Tre olika. Raderingen pausade spel utan bolagens lås | En ordning (avsnitt 4). `erase_person` tar bolag, person och dealer, som *Lägg ut* |
| 4 | **Öppna Scouts spel** | plan-6-1 anropar `sattLage`, som kräver `spel.lage` | 6.1-F3 låter publiceringen öppna ett nytt spel (nummer 1 i avsnitt 2) |
| 5 | **Film utan person gick inte att köpa** | plan-6-2 och plan-6-4: `purchases.person_id` krävs alltid. plan-6-3: får vara tom | `dealer_id` krävs. `person_id` får vara tom bara när dealern saknar person. Allt i 6.4-F1 |
| 6 | Klippets beskrivning efter en radering | Ingen spärr släppte fältet, och klippvalen saknades i listan | 6.3-F1 byter spärren så att just det fältet får tömmas. 6.2-F1 lägger in klippvalen i `erase_person` |
| 7 | Nästa nummer på en bakning | Tre jobb och *Lägg ut* räknade var för sig | `oppenBakning`, under dealerlåset: den högsta som ingen scen pekar på, annars en ny |

### Samma sak på två ställen

| # | Sak | Fanns i | Byggs nu en gång i |
|---:|---|---|---|
| 8 | Förarbetet i `skyddad` | plan-6-1 och plan-6-2 | 6.1-F2 |
| 9 | Journalens nya ord | Alla fyra | 6.1-F1 |
| 10 | `begarRadering`, två former | plan-6-1 och plan-6-2 | 6.3-F2, `{ ids }` |
| 11 | Dealerworkerns rätt att lägga till filmklipp | plan-6-2 och plan-6-3 | 6.4-F1 |
| 12 | Starten av program: `steg.ts`, `pythonsteg.ts`, `film/ffmpeg.ts` | Tre planer | 6.5-F1: `steg.ts`, med `film/ffmpeg.ts` ovanpå |
| 13 | Skärmen för godkännande: `godkann.tsx` och `granska.tsx` | plan-6-2 och plan-6-4 | `granska.tsx` i 6.3-4, med tre bockar från början. 6.7-2 bygger vidare |
| 14 | Tabellen `dealer_version_checks` | Bara i 6.7, men behövs i 6.3-4 | 6.3-F1 |
| 15 | `Jobbrad` och jobbrutterna | 6.4-1, men behövs i 6.3-2 | 6.3-2 |
| 16 | `Prisruta` | 6.7, men behövs i 6.4-5 och 6.8-3 | 6.7-F1, som inte väntar på något |
| 17 | *Godkänn* och *Underkänn* på ett nytt klipp | plan-6-3 och 6.4 | `granska-klipp.tsx` i 6.2-1 |
| 18 | *Passar inte längre* | 6.2-5 och 6.6-2 | Ett läge på valet. 6.2-5 visar listan |
| 19 | Studions första sida | plan-6-1 och plan-6-4 | Bara 6.7-8 |
| 20 | `skapaDealer`, och kontrollen som avslutar ett dockbygge | 6.3 och 6.7 | `skapaDealer` och `sparaDockversion` i `innehall/dockor/lagring.ts` |
| 21 | Snittformatet: dockans film och uppladdad film | 6.4-3 och 6.5 | `film_takes` och snitten i 6.5-F3. 6.4-3 väntar på den |
| 22 | Tredje samtyckesändamålet, *skicka till en leverantör* | 6.7 och 6.8 | 6.4-5, som är porten till alla köp |
| 23 | Tre rader ur flyttlistan: bildprovet, pekarna och dockans kontroll | plan-6-2 och förplan 5.1 | 5.1. Här läggs bara det till som saknas |

### Olika namn, eller fel mapp

| # | Sak | Nu |
|---:|---|---|
| 24 | `provaSamtycke`, `begarKop`, `mittJobb` i plan-6-3 | `kravPerson`, `godkannKop`, `klart` |
| 25 | `matJustering` låg i `innehall/rorelser`, som inte får läsa `rigg` (läst) | `innehall/rigg/matjustering.ts` |
| 26 | Raderingens SQL låg i `innehall/personer/radering.ts` | `lagring.ts`. SQL får bara ligga där i `innehall` (läst) |
| 27 | `innehall/personer/underlag.json` | `underlag.ts`. En ny JSON-fil kräver en rad i `granser.json` (läst) |
| 28 | Journalen skrevs av `innehall/personer` | Rutten skriver den. Dealerworkern läser samma fil och får inte nå `grund/bolag` |
| 29 | Taken: 100 och 400 i 6.7, 300 och 700 i 6.8 | Ingen krock. Taket är en rad per leverantör (läst) |
| 30 | Funktionerna med ägarens rätt kallades *tredje* och *fjärde* | De nämns vid namn. Avgörande 2 i avsnitt 2 |

### Delade filer: vem som skriver vad

| Fil | Regel |
|---|---|
| `ytor/studio/sidor.ts` | En rad per sida, av den PR som skapar sidan. Krockar två går den sista in med båda |
| `(skapa-dealer)/1-input/page.tsx` | 6.3-1 skriver sidan med en lista över sätt. 6.3-3, 6.3-5, 6.7-1 och 6.7-4 lägger var sin fil och rad |
| `(studion)/3-rorelser/` | `hogerruta` (6.2-1) äger ordningen och vad som visas i vilket läge. En fil per del: `klippval` och `granska-klipp` (6.2-1), `direktiv` (6.2-2), `dra` (6.2-3), `radera` (6.2-4), `vilande` (6.2-5), `bestall` (6.4-2, sedan 6.4-3 och 6.4-4), `justera` (6.6-1) |
| `(skapa-dealer)/2-docka/granska.tsx` | 6.3-4, sedan 6.7-2 och 6.7-3, efter varandra |
| `ytor/studio/delar/` | `filmottagning` 6.3-F5, `jobbrad` 6.3-2 |
| `ytor/studio/lagg-ut/` | En fil per steg: `spelen` och `frys` (6.1-2, 6.2-1 fyller `frys`), `stillbild` (6.1-4), `frigor` (6.2-4) |
| `innehall/rorelsescheman/lagring.ts`, `kontroll.ts` och `PUT klippval` | Byggs hela i 6.2-F2. 6.2-1 lägger bara till frysningen |
| Säkerhetsregeln per sida (`csp.ts`) | Den PR som först visar 3D eller film på sidan, med ett klickprov med tom konsol |
| Startprogrammet i `prov/klick` | 5.0 PR 4 (studion), sedan 6.4-F3 (dealerworkern med lokal filklient) |
| `grund/jobb/jobbtyper.ts` | En rad per typ. 6.4-F2 skapar tabellen |
| `granser.json` | 6.1-F1 för dörrarna. Varje databasfil för sina tabeller. **Den PR som först läser en tabell som redan finns lägger till läsaren:** `innehall/personer` av `studio.dealers` (6.3-F3), `innehall/dockor` av `studio.scene_versions` (6.3-3). `grund/jobb` i `aldrig_i_webblasaren`, fil för fil (6.4-F2). En byggare stryker sin egen rad i `vantar` |
| `03-rattigheter.sql` och `matris.ts` | Bara PR:er med en databasfil, en i taget |
| `erase_person`, `dealer_files` och raderingens lista | Ersätts i sin helhet av varje senare databasfil med dealer och fil. Därför har den som går in sist också högst nummer (avsnitt 4) |
| Dealerworkerns container | 6.4-F4 (Node, FFmpeg), sedan 6.7-F3 (Blender, Python) |
| `ci.yml`, `ci.test.ts` och `verktyg/LAS-MIG.md` | En PR i taget (avgörande 8): 6.1-F5 (klickjobb för studion), 6.5-F1 (FFmpeg), 6.1-F4 (hela vägen, eget jobb), 6.7-F4 (Pythonproven, ett jobb som alltid startar) |
| `package-lock.json` | Den som mergar sist kör om låsfilen |

---

## 4. Databasfiler och låsklasser, i byggordning

**Ledaren delar ut numret när PR:en är nästa att merga, inte tidigare.** Upptagna och utdelade nummer står i avgörande 4 (avsnitt 2) och i kolumnen *Fil*. En fil utan nummer får sitt när det är dags. En ny databas kör filerna i nummerordning (läst), och flera av dem ersätter `erase_person` och `dealer_files` i sin helhet. Går en fil med högre nummer in före en med lägre får en ny databas en äldre funktion än den som redan kör, utan de sist tillagda tabellerna. Rättigheterna, `matris.ts`, kontrollsumman och raderna i `granser.json` går in i samma PR som filen.

**Två prov (6.3-F1):** den fil med högst nummer som ersätter `erase_person` och `dealer_files` har med varje tabell i raderingens lista, och en databas som byggts fil för fil i den ordning de mergades har samma funktioner som en ny.

| Ordning | Fil | PR | Innehåll | Kräver |
|---:|---|---|---|---|
| – | *Ur etapp 4* | Steg 5 och 6 (inne) | `032`: bolagets val av bakgrund och bord i spelversionen. `040`: bordets rad | `040` före 6.1-2 |
| 1 | *beställning*, `061` | 6.4-F1 (inne) | `orders`. Beställning, person och mål på `jobs`. `job_workdirs`. `film_clips.order_id` och dealerworkerns rätt att lägga till klipp. `purchases` med `dealer_id`, frivillig person och bevis för radering. Konto som får köpa i `purchase_limits`, som bara ett kommando ändrar | Inget |
| 2 | *person*, `062` | 6.3-F1 (inne) | Textens version och sätt på samtycket. Spärrarna *person följer dealer* och *bara aktiv person*. `motions.dealer_id`. Vyerna `dealer_files` och `person_files`. Dealerworkerns rätt till `person_inputs`. Tom `person_id` går att fylla. `dealer_version_checks`. `erase_person`, också spelens namn och adresser. Raderingens lista med prov | 1 |
| 3 | *klippval*, `064` | 6.2-F1 (inne) | Klippkorten med direktivet och klippvalen, `calm` på schemats rader, nivån blir *minst 1*, funktionen *äldre spelversioner i bruk* | 2 |
| 4 | *ankarbilder*, `065` | 6.8-F1 (inne) | `film_anchor_images` | 1, 2 |
| 5 | *justerad*, `063` | 6.6-F1 (inne) | Ordet `justerad` i `motion_versions.derived_by` | 5.1 F15a, som är inne |
| 6 | *bolagets bord*, `033` | 6.1-F3 (inne) | En kolumn i `publish.game_versions`: bolagets eget bord, när scenens används i stället. Tom annars. Rättigheterna räcker: `webb` och `studio` får redan läsa och lägga till rader där (läst i #1383) | `032`, som är inne |
| 7 | *tagningar*, `069` | 6.5-F3 (byggs) | `film_takes`, `film_take_stills`, `film_take_cuts`, klippets pekare till snittet | 1, 2 |
| 8 | *dockbyggen*, `070` | 6.7-F2 | `doll_builds`, `doll_build_files` | 2 |

- **3, 4, 7 och 8 är oberoende av varandra**, men alla skriver om `erase_person` eller vyn. Den som går in sist tar med de andras tabeller och får högst nummer. Ordningen ovan är vågornas. Byts den byts numren med.
- **5 och 6 rör varken `erase_person` eller vyn**, så deras nummer får ligga före eller efter de andras. 6 är den enda filen i 6.1. Alla andra tabeller där finns (läst).
- En fil som ligger på `main` körs i molnets databas av ledaren, som säger till efteråt (ägaren 31 december). En fil som tar bort data kräver ägarens ja. Regeln står i [AGENTS.md](../../AGENTS.md).

### Låsklasser

På `main` och i planerna används 1 till 9 (läst). Två nya behövs, och ledaren delar ut numren vid merge (avgörande 5):

| Klass | Tas ensamt av | Tas delat av | Var |
|---|---|---|---|
| *En person* | `borjaRadera`, `erase_person` | Alla som sparar något om personen | `taPersonlas`, 6.3-F3 |
| *En dealer* | *Lägg ut*, klippvalen, radera klipp, ny dockversion, ny bakning, `erase_person` | Bolagets publicering, genom `lasScenunderlag` | `taDealerlas`, 5.1 PR 5a |

**En ordning för alla:** bolagen i id-ordning → personen → dealrarna i id-ordning → raden för bygget → raden för köptaket → jobbets rad → innehållets rader i ordningen i `grund/databas/LAS-MIG.md` (schemats rader, bakningar, filmklipp, filmdealerns rader, scenversionen).

- Bygget och köptaket är radlås, inga klasser: studion får ändra i båda tabellerna.
- Den som upptäcker ett nytt bolag efter låset rullar tillbaka och börjar om. Det gäller *Lägg ut* och `erase_person`.
- Alla skriver i READ COMMITTED. En ögonblicksbild nekas av spärrarna (läst).
- **Prov med två anslutningar:** radera klipp mot publicering, *Lägg ut* mot publicering, *Lägg ut* mot `erase_person`, två bakningar av samma docka. Åt båda hållen.

---

## 5. Byggordningen

### Räkningen

| Del | Syns | Rader | Förarbeten | Rader | Summa rader |
|---|---:|---:|---:|---:|---:|
| 6.1 Spara, lägg ut, biblioteket | 5 | 3 850 | 5 | 2 100 | 5 950 |
| 6.2 Kartan skrivbar | 5 | 4 250 | 3 | 1 500 | 5 750 |
| 6.3 Samtycke, radering, ta emot | 5 | 4 350 | 5 | 3 250 | 7 600 |
| 6.4 Jobb och beställning | 5 | 4 450 | 5 | 3 700 | 8 150 |
| 6.5 Film | 6 | 3 220 | 5 | 2 270 | 5 490 |
| 6.6 Finlir | 3 | 2 150 | 3 | 1 400 | 3 550 |
| 6.7 Skapa dealer och studions yta | 11 | 7 900 | 7 | 2 150 | 10 050 |
| 6.8 Prov, ankarbilder, köp | 4 | 1 860 | 2 | 660 | 2 520 |
| Påslag för rättningar (ur plan-6-4) | – | – | – | – | 500 |
| **Totalt** | **44** | **32 030** | **35** | **17 030** | **49 560** |

- Antalen är räknade i planernas tabeller. Raderna är skattade och räknar prov. Flyttad Python, omkring 8 350 rader (mätt) och högst 3 001 rader prov, ligger utanför och går in i tre av förarbetena.
- **Talet är 2,8 gånger målbildens 17 900** (räknat på två skattningar). 6.1-F3 är omräknad från 600 till 850 rader (skattat) efter avgörande 1, så summan är 250 rader högre än i förplanen. Kritiken lade till 3 290 rader (räknat), mest för radering, för att valen ska överleva ett nytt paket och för klickjobben. Mest är nytt i förarbetena: kön, raderingen, köpspärren och filmens räkning. Därför finns minsta versionen nedan.

### Fyra stopp som är hela i sig

| Stopp | Vad ägaren kan göra | PR:er | Rader (räknat på skattningar) |
|---|---|---:|---:|
| **A. Lägg ut** | Sätta ihop en scen av det som finns, spara och lägga ut till Scout och bolag | 5: 6.1-F1, F3, F5, 6.1-1, 6.1-2 | 3 950 |
| **B. Minsta versionen** | Ta emot en docka, göra klar rörelserna, välja, direktiv och radera på kartan, byta rörelsepaket utan att valen försvinner, lägga ut. Ta bort en dealer, och radera en person helt. Studions första sida | 32, varav 15 syns | 22 200 |
| **C. Allt utan köp** | Också beställa, ladda upp film, finlira och bygga en dealer ur en färdig yta eller egna bilder | 72, varav 40 syns | 45 520 med påslaget |
| **D. Allt** | Också köpa film, vyer och yta | 79, varav 44 syns | 49 560 |

**B är:** 6.1-F1 till F5, 6.1-1, 2, 3 · 6.2-F1 till F3, 6.2-1, 2, 4, 5 · 6.3-F1 till F5, 6.3-1 till 4 · 6.4-F1 till F4, 6.4-1 · 6.7-0, 8, 10.

**Tre av ägarens krav ligger inte i B och byggs direkt efter:**

| Krav | Kommer i | Rader efter B (skattat) |
|---|---|---:|
| Punktbeställa ett klipp | 6.4-2, först av allt efter B | 1 450 |
| Beställa en variant | 6.4-4 | 650 |
| Bygga en dealer i studion. B börjar med en färdig docka ur games | 6.7-F2 till F5, 6.7-1, 6.7-2 | 2 950 och Python |

En dealer på film (6.3-5 och 6.5, 5 940 rader, skattat) kommer i stopp C. Styrningen av varianter utifrån, regissörens dörr och minne, byggs efter etapp 6. I etappen slumpas varianterna, och en stämning går att prova för hand (6.7-9).

B är alltså ett stopp att stå på, inte etappens mål: målbildens *från underlag till ett utlagt spel* är uppfyllt först med 6.7-1 och 6.7-2. **Det ägaren själv har bett om stryks bara av honom.** Det gäller alla fyra planerna.

### Vågorna

| Våg | Öppnas av | Vad som går samtidigt |
|---:|---|---|
| **0** | **Inget. Får börja nu** (avgörande 14) | **Syns: 6.8-1 och 6.7-0 först, båda inne** (*ägarens första titt*). Kön: 6.4-F1 → F2 → F3. 6.4-F4 är inne (avgörande 21). Personen: 6.3-F2, och 6.3-F1 → F3 efter 6.4-F1 (F3 väntar också på 6.4-F2). Fristående: 6.1-F1, 6.1-F2, 6.5-F1, 6.7-F1 (inne). Sedan 6.2-F1, 6.3-F4, 6.4-F5, 6.8-F1, 6.8-F2 (inne) |
| 1 | 5.1 F15a, som är inne, så 6.6-F1 och F3 kan också börja. 6.6-F2 väntar på 5.1 PR 2 | 6.6-F1 → F3 · 6.6-F2 |
| 2 | Etapp 4 steg 5, som är inne: 6.1-F3 och 6.2-F3 väntar bara på våg 0. Resten: 5.0 PR 4, 5.1 PR 3b, 5.3 PR 1. 5.1 PR 3a är inne | 6.1-F5 → 6.1-1 → 6.7-8 · 6.1-F3 → 6.2-F3 · 6.3-1 → 6.3-2 (efter 6.2-F3) · 6.3-F5 |
| 3 | 5.1 PR 4b och 5a, 5.3 PR 3a, hela etapp 4 steg 6. 5.1 F15 är inne | **6.1-2 (stopp A)** → 6.1-3, 6.1-4 · 6.2-F2 · 6.3-5 (inne) · 6.5-F2 → F3, 6.5-F4, 6.5-F5 · 6.7-F2 · 6.8-3 (inne) |
| – | ***Grinden:*** ägarens ja till dealerworkern i molnet, som kom 1 januari, och en påhittad person raderad där, som är kvar. 6.3-2 är inne, och tjänsten körs | Den neutrala dockan får gå före, för den har ingen person. **Servern nekar varje fil om en verklig person tills grinden är öppnad** (6.3-F5), så ingen merge kan öppna den av misstag. Den gäller 6.3-3 och 6.5-1 |
| 4 | Grinden. 5.1 F11, F16, PR 5d och PR 7 | 6.3-3 → 6.3-4, 6.4-1 och 6.7-10 · 6.2-1 (*ägarens andra titt*) → 6.2-2, 6.2-3, 6.2-4 → 6.2-5 · 6.5-1 → 6.5-2 · 6.1-5 · **6.1-F4 (stopp B)** |
| 5 | 5.1 PR 5e, 6b och 8. Byggkedjan i games står still | **6.4-2 → 6.4-4 först**, och 6.4-3, 6.4-5 · 6.5-3 → 6.5-4 → 6.5-5, och 6.5-6 · 6.6-1 → 6.6-2 → 6.6-3 · 6.7-F3 → F4 → F5 → F6 → 6.7-1 → 6.7-2 → 6.7-3, och 6.7-4 → 6.7-5 · 6.7-9 **(stopp C)** |
| 6 | Ägarens ja per köp, med skattad kostnad | 6.7-F7 → 6.7-6 → 6.7-7 · 6.8-2 → 6.8-4 **(stopp D)** |

### Kan börja innan etapp 5 är klar, och mot vad

| PR | Mot vad den byggs och provas |
|---|---|
| 6.4-F1, F2, F3, F5 och 6.3-F1, F2, F3, F4 | Provdatabasen, den lokala filklienten och en påhittad leverantör. Allt utom `grund/jobb` finns på `main` (läst) |
| 6.4-F4 | En container. Inget skapas i molnet. Datorn saknar ett containerprogram, så den provas av jobbet `dealerworker` i CI (avgörande 21). Inne (#1547) |
| 6.1-F1, 6.1-F2 | `grund/konton` och `grund/bolag` på `main`. Etapp 4 steg 5 är inne. Skriver en annan öppen PR också i `granser.json` tar den som går in sist med båda |
| 6.2-F1, 6.8-F1 | Tabellerna i databasfil `060`, som är inne. Funktionen i 6.2-F1 läser bord och rundor, så den provas om när bordets rad ur etapp 4 steg 6 är inne |
| 6.5-F1 | En ritad film |
| 6.7-F1, **6.7-0** (båda inne) | `visning/utseende` och webbens visning, som är inne |
| **6.8-1** | `prov/klick`, som är inne, och två lokala filmer. Bygg den först: svaret behövs innan rörelserna görs om |
| 6.6-F1, F3 | 5.1 F15a, som är inne. 6.6-F2 efter 5.1 PR 2 |
| 6.1-F3, sedan 6.2-F3 | Publiceringen på `main`. 6.1-F3 går efter 6.1-F1, och 6.2-F3 också efter 6.2-F1 |
| 6.8-F2 (inne) | En påhittad tjänst |

**18 PR:er och 9 730 rader i våg 0** (räknat på skattningar). Flytten av Python (6.7-F3 till F6) väntar inte heller på etapp 5, men på att byggkedjan i games står still.

**Måste vänta:** allt som visar en sida (5.0 PR 4), *Lägg ut* (5.1 PR 5a, 5.3 PR 3a, hela etapp 4 steg 6), kartan (5.1 PR 5d), filmens räkning (5.1 PR 4b) och *Docka filmad* (5.1 PR 8).

### De längsta kedjorna

| Till | Kedjan | PR:er | Rader (räknat) |
|---|---|---:|---:|
| **Köpt yta** (längst i rader) | 6.4-F1 → 6.3-F1 → 6.3-F3 → 6.3-1 → 6.3-2 → *grinden* → 6.3-3 → 6.4-1 → 6.4-2 → 6.4-5 → 6.7-6 → 6.7-7 | 11 | 9 950 |
| Köpt film | Samma till 6.4-5 → 6.8-2 → 6.8-4 | 11 | 9 230 |
| Fler kort ur film | 6.4-F1 → 6.3-F1 → 6.3-F3 → 6.3-1 → 6.3-2 → *grinden, för en verklig person* → 6.5-1 → 6.5-2 → 6.5-3 → 6.5-4 → 6.5-5 | 10 | 7 270 |
| Egna bilder till docka | 6.4-F1 → F2 → F3 → F4 → 6.7-F3 → F4 → F5 → F6 → 6.7-4 | 9 | 4 800 och Python |
| **Stopp B genom etapp 5** | 5.1 F14 (inne) → F10 (inne) → PR 2 (byggs) → PR 5a → 5.3 PR 3a → 6.1-2 → 6.2-1 → 6.2-4 → 6.2-5 | 9, varav 5 i etapp 5 | 4 300 i etapp 6 |
| Stopp B genom kön | 6.4-F1 → 6.3-F1 → 6.3-F3 → 6.3-1 → 6.3-2 → *grinden* → 6.3-3 → 6.4-1 → 6.1-F4 | 8 | 6 400 |

- **Kön och personen styr allt.** De tre första i de flesta kedjor (6.4-F1, 6.3-F1, 6.3-F3) och 6.4-F2 kan byggas nu. Börja där.
- **5.1 PR 5a är den viktigaste i etapp 5 för studion.** Fyra av de tolv beställningarna gäller den.
- **Kan strykas utan att något annat faller:** 6.6-3, 6.7-3, 6.5-6, 6.1-4, 6.7-9, i den ordningen. Sedan hela 6.8 utom 6.8-1. Aldrig utan ägarens ord: radera, direktiv, 6.4-2, 6.4-4, 6.7-1, 6.7-2, underlaget ur bilder, film och kamera (6.7-4 och 6.7-5) och de två tittarna.

### Granskning och ägarens ja

| Vad | Vilka |
|---|---|
| Två granskare | 6.3-F1, 6.3-2, 6.7-F2 (personuppgifter och rättigheter), 6.4-F5, 6.7-F7, 6.7-6, 6.7-7, 6.8-4 (pengar), 6.1-F2 och 6.1-F3 (behörighet: publiceringen får öppna ett nytt spel) |
| Ägarens ja före | En databasfil som tar bort data. Samtyckets text, innan ett samtycke gäller (6.3-1 byggs med ett utkast, se [protokollet](../PROTOKOLL.md), Beslut, nummer 14 från 31 december på kvällen). Dealerworkern i molnet, 25 till 85 USD i månaden (skattat, grinden). Nycklar till lagren (6.1-4, 6.3-3). Nycklar och tak hos leverantörerna (6.7-6, 6.8-2). Varje köp, i USD på skärmen. Att en verklig person skickas till en leverantör, när en påhittad figur har raderats där |
| Rörs aldrig | GPU-workern och läppsynkkedjan (avgörande 15). Ingen leverans stänger, raderar eller ändrar något där |
| Aldrig fast i kod, databas eller prov | Antal klipp, listor av id:n och filtyper för rörelser. Allt läses ur formatet i paketets lista |
