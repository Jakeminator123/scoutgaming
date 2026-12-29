# Kritik: målbilden mot Jakobs beslut och ord

**Slutsats.** Trädet och de flesta besluten håller. Tre saker är fel: studions steg 5 lägger inte ut något spel, lobbyn bygger på ett val som inte finns, och rättighetsfrågan motsäger datamodellen. Den största luckan är att Jakob inte får veta vad som inte följer med. Han kan då inte säga nej till det.

Prövat mot `PROTOKOLL.md` (förkortas P), ledarens avgöranden A till N, underlagen och koden. M betyder `MALBILD.md`, siffran är raden. Inga prov är körda. 43 prövade påståenden höll; de listas sist.

## Fel

**1. Studions steg 5 lägger inte ut ett spel.**
- Jakob: konfigurationen "sparas och läggs ut som ett spel" (P 61).
- M 244 säger "Låst scenversion, kontroll av allt som krävs och tilldelning till bolag". M 192 låter studion skriva bara tilldelningen, medan spel och spelversion skrivs av webben. M 413 kräver att ett bolag publicerar.
- Alla tre förslagen hade det rätt: `forslag-produkten.md:125, 166`, `forslag-driften.md:167`, `forslag-granserna.md:160`. Avvikelsen står inte i M avsnitt 14.
- I stället: steg 5 låser scenversionen, väljer bolag (Scout är förval), namn, språk och gräns, och publicerar med samma funktion i `grund/publicering` som bolaget använder. Rollen `studio` får skriva `games` och `game_versions`, eller så anropar studion webben. Ändra M 192, 244 och 413.

**2. Lobbyn har ett bolagssteg som ingen kan använda, och vägen in för ett bolags spelare saknas.**
- M 141: "Lobbyn får två steg, bolag och spelbord. En inloggad spelare ser sitt eget bolags spel." Med ett enda bolag är första steget tomt.
- Avgörande E säger att ett bolag får spelare genom registrering på bolagets egen lobbyadress. Det står inte i M (sökt på "registrer", inga träffar).
- Dagens lobby har tre steg: bolag, rum, dealer (`apps/admin/client/lobby/components/header.tsx:22`), och är öppen utan inloggning. Jakob vill behålla UX från scoutgaming (P 48). Att stegen ändras sägs inte.
- I stället: ett bolag har en egen lobbyadress. Den som registrerar sig där blir bolagets spelare. Skriv vad en utloggad besökare ser på den gemensamma adressen, och vilka steg i dagens lobby som behålls, slås ihop eller försvinner.

**3. Rörelser med oklar rättighet: målbilden och datamodellen säger olika.**
- M 477: tills Jakob svarar används de i demo. M 428: fältet spärrar "när det behövs".
- `datamodell.md:249`: ett spel med sådana klipp "kan byggas men inte publiceras". M 184 pekar på datamodellen, och ändringstabellen (M 202 till 210) nämner inte skillnaden.
- Det gäller cirka 159 av 215 spår. Med datamodellens regel kan etapp 5 inte bli klar, eftersom M 410 kräver ett publicerat spel.
- I stället, i ändringstabellen: "`unclear` får publiceras så länge allt är demokrediter, och bolaget ser märkningen. `blocked` får aldrig publiceras. Före skarp drift krävs `cleared`."

**4. Ordlistan lovar ett ord per sak, men *rigg* och *spel* betyder två.**
- M 93: "Ett ord betyder samma sak i mappar, kod, databas och på skärmen."
- *Rigg* är dockans skelett (M 101, `innehall/rigg`) och startprogrammet för provdatabasen (M 78, 316, 353, 358, `prov/rigg`).
- *Spel* är speltypen blackjack (M 36, `spel/`) och bolagets utlagda spel (M 192, tabellen `games`). Ordet saknar egen rad i ordlistan.
- I stället: `prov/databas` för provdatabasen. Två rader till: **speltyp** (blackjack, mappen `spel/`) och **spel** (det ett bolag lagt ut, `games`; det Jakob också kallar rum).

**5. Personnamnet sitter i fler fält än målbilden säger.**
- M 251 talar om "flera id:n" i `games: spel/blackjack/rorelseschema.json`.
- Räknat på `c639131`: 9 av 215 `id`, men 148 av 215 värden i fältet `standard`. Också `rorelser/bank.json` har namnet på 148 rader, och det finns i `serier.json`, `varv.ts`, `level-3.ts` och tre filer i `referenser/`.
- Jakobs krav är att standarden är fristående till namnet (P 107). Byts bara `id` följer namnet med i 148 rader.
- I stället: intaget ger nya id:n i alla fält och filer, och ett lokalt prov med namnlistan utanför Git kräver noll träffar i det som ska in.

## Luckor

**6. Det som inte följer med visas inte för Jakob.**
- P 96 räknar upp det som väljs bort: bolagens API-nycklar, startlänkar och demolänkar, bordsmusik, valutabyte, bolagets eget tema, spelarens val av bakgrund, betald AI-generering av bakgrunder och previewmiljön. Inget av det står i M.
- Spelarens bakgrundsval ville Jakob själv bygga ut den 7 november (P 96).
- M 9 och 445 nämner bara film, tal, AI-dealer, paketkedja, solobord och att blackjack går först.
- I stället: ett kort avsnitt "Inte med i första versionen" direkt efter slutsatsen. Bakgrundsvalet står först, med orden "du ville ha det, det kommer tillbaka när stommen står".

**7. Jakob får inte veta vad hans ja sätter igång.**
- M 11 ber om ja till trädet och reglerna. M 348 raderar sedan allt gammalt på `main` i en PR.
- I stället, i M 11: "Ett ja betyder också att etapp 3 raderar all gammal kod från `main`. Den finns kvar på `09a3002b` och på D:." Lägg till de slutliga antalen när de finns.

**8. Chefens rättigheter och översikt saknar innehåll.**
- P 92: chefen kan öppna, pausa och ta bort ett bolags spel, men inte ändra dem. P 55: ekonomi och översikter över spelbolagen.
- M 138 säger bara att belopp visas per bolag och valuta. Att chefen kan pausa något står inte i målbilden.
- I stället: insats, utbetalning, resultat, rundor och aktiva spelare per bolag och valuta för vald period, bolagets spel och status, och knapparna öppna, pausa och ta bort. Underlag: `krav-scout-roller-publicering-ekonomi.md`, avsnitt 4 och 6.

**9. Fyra av ledarens val som Jakob kan säga nej till är borta ur avsnitt 14.**
- *Bolaget publicerar utan att Scout godkänner.* P 92 säger att det delvis går emot Jakobs ord 10 november och att "han får säga nej". M 443 för upp "publicerar själv" som Jakobs eget beslut, utan förbehållet.
- *Ingen spärr mellan chef och utvecklare* (P 95).
- *Studion ligger i scoutgaming.* Jakob talade om en egen mapp eller ett delvis eget repo (P 56, valet i P 93).
- *Riggkedjan får vara kvar i Python*, cirka 14 000 rader (P 93), trots att TypeScript är standard.
- I stället: fyra rader i tabellen över ledarens avgöranden. Den första blir också en fråga till Jakob.

**10. Nivåerna förklaras aldrig, och "extra klipp längs vägen" är borttappat.**
- Jakob: nivåer med olika slags klipp, efterarbetade "så att extra klipp kan läggas in längs vägen" (P 59). Nivå 4 är dagens Extramaterial (P 97).
- M 104 säger bara "1 till 4". M 246 säger vad som saknas i nivå 1, inte vad nivåerna är.
- I stället, i avsnitt 8, ur `studio-kontrakt.md` 1.5: nivå 1 vila, skon och korten 1 till 7 till varje plats samt dealerns två första (72 klipp); nivå 2 dela par, vända det dolda kortet, dealerns kort 3 till 7 och insamling (64); nivå 3 peka, titta, försäkring och marker (39); nivå 4 extra klipp (8). Skriv också hur ett extra klipp läggs in mellan två andra.

**11. Etapp 5 behöver en scen, men scenen görs först i etapp 6.**
- M 410 kräver att ett bolag publicerar ett spel med en scen och en 3D-dealer. Docka, bord, bakgrund, scen och tilldelning skrivs av studion (M 192, 194), som byggs i etapp 6 (M 412).
- Startinnehållet är beslutat men saknas i M: casinos grå studiobord, dealerstolen och de åtta rummen (P 90). `start/` nämns på M 47 utan förklaring.
- I stället, i etapp 5: ett kommando läser in startinnehållet (en neutral docka, bordet, stolen, åtta rum, standard-1) och tilldelar en scen till Scout och ett provbolag. Förklara `start/` i avsnitt 2.

**12. Studiosteg 1 och 4 saknar Jakobs innehåll.**
- Steg 1: "skanning, film, eller bilder och annan media" (P 57). M 239 nämner inte de tre sätten och M 165 tappar "annan media". Att skanning betyder huvudet med webbkamera, med genererad kropp, och att bara Scouts utvecklare skannar (P 97) står ingenstans. Jakob kan tro att hela kroppen skannas.
- Steg 4: dockan "sätts in som förval i den grå studion" (P 60). M 243 säger bara att bord och bakgrund väljs.
- I stället: skriv ut de fem stegen med Jakobs ord före tabellen i avsnitt 8, med en mening om vad utvecklaren gör i varje steg.

**13. Två av de vanligaste sysslorna saknas i avsnitt 6.**
- Där finns spel, dealer, bord, bakgrund och rörelse, men inte *en ny scen* (steg 4 och 5) och inte *en ny rörelsestandard*. Jakob: "Det är den första standarden; fler kan komma" (P 107). M 448 upprepar löftet utan att säga hur.
- I stället: två recept. För standard-2: ny mapp `innehall/rorelsescheman/blackjack/standard-2/` med samma delar, och scener som använder standard-1 påverkas inte.

**14. Personnamn i filer som målbilden länkar till.**
- `MALBILD.md` är ren. Men en verklig dealers namn står i `studio-kontrakt.md:66, 274`, `dom-jakob.md:79` och `forslag-produkten.md:182`, och fler personers namn i `studio-kontrakt.md:49, 50, 124, 144, 168, 188, 209`.
- De filerna ligger i en lokal commit (`e3aabf839`) som inte är pushad. Etapp 1 är redan på det publika `main` med samma sak: `inventering/games.json:145`, `casino-ovrigt.json:39, 305`, `luckor.json:75`, `krav-games-dealerkedja.md:107, 219`, `krav-casino-gra-studio.md:50, 83, 88, 156, 193, 194`.
- I stället: byt till "en verklig dealer" och skriv om den lokala commiten före push, så att namnen inte hamnar i historiken. Rätta etapp 1:s filer i samma PR. Historiken på `main` har dem kvar; säg det till Jakob.

**15. Bolagets yta är mindre i avsnitt 5 än i flyttplanen.**
- M 140: välja scen, namn, språk, gräns, publicera. M 369 och 377 flyttar också bolagets rapport och team, och dagens portal kan pausa ett bord (`krav-scout-roller-publicering-ekonomi.md`, avsnitt 2).
- I stället: "Bolaget väljer scen, publicerar, pausar, ser sin rapport och sköter sitt team."

## Oklart

**16. Är en ny rörelse data eller kod?**
- M 156: den görs "utan kodändring". Men nivå 1 till 4 och `kravs` ligger i Git (M 57, 230), medan databasen har versionerna. M 180 säger att "ett nytt schema får en ny version" men inte var.
- I stället: Git har standardens handlingar, ankare och `kravs`. Vilket klipp som fyller en handling, och extra klipp i nivå 4, är rader i databasen. En ny handling är en kodändring.

**17. Ord som Jakob inte kan slå upp.**
- *Ankare* (M 57, 179, 209, 249), *facit* (M 313, 346, 353), *fixtur* (M 77, 315), *port* (M 44, 382), *utkorg* och *revisionskedja* (M 218, 388, 467), *ingress* (M 74), *typprofil* (M 120) och *bakning* (M 53) används utan förklaring. Ankare och bakning behövs för att förstå steg 3.
- I stället: ankare, bakning, fixtur och facit in i ordlistan. Skriv i M 3 vad Jakob behöver läsa (avsnitt 1 till 3, 5, 6, 8 och 14) och att resten är för den som bygger.

**18. Två platser utan svar.**
- `bibliotek` i studion (M 25) får aldrig en förklaring, fast bord och bakgrunder läggs in där (M 170, 174).
- Driftregistret ska till "sin slutliga plats" (M 418), men trädet har ingen. Det blir en lös fil i roten eller hamnar i `verktyg/`.
- I stället: "bibliotek: alla sparade dockor, bord, bakgrunder, rörelser och scener", och `tjanster/DRIFT.md` för registret.

**19. Hänvisningen till hela beslutslistan leder till överspelade beslut.**
- M 439 skickar läsaren till `PROTOKOLL.md`. Där står fortfarande att produktionen fryses till etapp 7 (P 70), att nya rörelser kommer från casinos rörelseeditor (P 97) och att en återgång behålls (P 123).
- I stället: märk de tre raderna "överspelad 29 december, se målbilden avsnitt 14".

## Diversehylla eller kvarleva

Ingen mapp i trädet är en ren diversehylla. `verktyg/` och `grund/` har var sin regel som håller dem små. Det som skaver är `prov/rigg` (fynd 4), `start/` (fynd 11) och `bibliotek` (fynd 18), alla för att namnet inte förklaras.

## Det som höll (43)

- **Jakobs beslut (26):** huvudplattform, `main`, radering, TypeScript, casinos utseende, egen yta för studion, nya regler, inga arbetskopior i projektmappen, rollvalet, fem numrerade steg, bolagets enklare yta, film bort, tal bort med realtidskanalen kvar, blackjack först, solobordet bort, ett spel per mapp, ett slag per mapp, prov och CI görs om, nivåerna som neutral standard, tom databas, tömningen, jobbworkern avstängd, 3D i webbläsaren, grå studion i 3D, spelversioner i databasen, games på ny commit.
- **Ledarens avgöranden (13):** A till D och F till N följs i sak, med fynden ovan som undantag. E följs bara till hälften (fynd 2).
- **Räkning (3):** 45 tabeller, 170 prov (63, 70 och 37) och egna rader för de 19 filerna i bordets kanal och klient.
- **Namn (1):** inga namn på filmade eller skannade personer i `MALBILD.md`.
