# Scen, bolag och spel: sex regler

**Slutsats.** Det gamla var svårt för att samma sak gick att bestämma i sju lager, och för att varje ändring krävde rätt sida och en ny publicering per bord. Den nya planen hade tagit bort lagren. Den var ändå inte kortare första gången, och en ändrad scen krävde ett tryck per spel. Sex regler gäller därför från 30 december 2026. De är ledarens avgörande efter ägarens ord om det gamla repot: "en väldigt bökig, krånglig, svårförstådd och ointuitiv lösning". "Det går att göra tusen gånger lättare, och jag hoppas att du försöker se till att det blir mycket lättare." Regel 3 och 5 fick ny lydelse samma dag, efter ägarens svar: bolaget väljer dealer, bakgrund och bord var för sig, och scenen är förvalet.

Läst 29 december 2026, inte kört. Gamla koden är scoutgaming på `09a3002b`. `guide` = `apps/admin/docs/README.md`, `A/` = `apps/admin/`, `ord` = `docs/TERMINOLOGI.md`, `vers` = `docs/findings/2026-11-07-versioner-for-material-och-dealers.md` och `bolag-ui` = `docs/plans/BOLAG-SCEN-UI.md`. Den nya planens filer räknas från `nystart/` och pekas ut med avsnitt eller radens första ord, eftersom radnumren flyttar sig. *Baslinjen* är `grund/databas/schema/001-baslinje.sql`. **Räknat** är räknat ur text och kod. Alla radantal är skattningar.

| Mått (räknat) | Gammalt | Planen före reglerna | Med reglerna |
|---|---:|---:|---:|
| Steg första gången, Scout ensam | 2 | 2 | 2 |
| Steg första gången, när bolaget får välja själv | 3 | 4, av tre roller | 3, av två roller |
| Steg när en scen som visas i N spel ändras | 1 + N | 2 + N, och bolagen gör N | 2 |
| Lager som kan bestämma bakgrunden | 7 | 1 | 3: scenen, bolagets val för spelet, spelarens eget val |
| Knappar som publicerar | 4 | 2 | 2: studion och bolaget |
| Ord att kunna | 7 grundord och sju sorters version (`ord:17`, `vers:7`) | 6 för bolaget | 6 |

Ett steg är ett besök på en sida där något sparas.

## 1. Gamla lösningen

Elva tabeller och åtta sidor var inblandade: Material, Scener, Bordets plats, bolagets sida, Får använda, Inställningar, dealerns sida och Partnerportalen. En människa gick fem steg: ladda upp bakgrunden, sätta dealern vid ett bord, bocka i vad bolaget får välja, ändra på scenens sida och sist trycka *Publicera* en gång per spelbord (`guide:122, 299-301, 511-518, 21-28, 326-327`).

| Vad som var krångligt | Så var det | Belägg |
|---|---|---|
| Kopplingen låg i JSON-text | Databasen kunde inte vakta den. Ett rum stod på tre ställen. | `ops/neon-studio/005-operators.sql:4, 48-51`, `ord:35` |
| Sju lager för samma bakgrund | Scenens förval, bolagets listor, bolagets standard, spelbordets eget val, standard för nya spel, bakgrundens händelser och spelarens val | `packages/presentation/contracts/appearance-options.mjs:3-12`, `packages/operators/contracts/branding.mjs:52-53`, `ord:39`, `guide:346` |
| Val som försvann tyst | Bolagets standard gällde bara en utpekad scen och ströks på andra | `branding.mjs:52`, `bolag-ui:18` |
| Listor med två källor | Antingen angivna eller härledda ur scenerna | `A/lib/partner-assignment.mjs:6-12, 95` |
| Sju sorters version | Ingen räknade upp bilden. V2 och V3 betydde vägen in, inte ålder. Samma bord låg tre gånger i biblioteket. | `vers:7-15, 68` |
| Samma ord, olika betydelse | "Följer standarden" betydde en sak på Material och en annan på Scener | `vers:206` |
| Dolda kopior | När ett bord skapades kunde systemet låsa eller kopiera scenen åt en | `A/components/admin/lib/room-quick-create.mjs:88-106` |
| Fyra publiceringsknappar | Olika räckvidd, och tre sidor som bara sparade | `guide:541-548` |
| Interna ord läckte | Kortet översatte 20 fasta fraser till begripligt språk | `A/components/admin/table-publish.mjs:7-28` |
| Ny bakgrund krävde ny scen | Och ett nytt spelbord, tills spelbordets kort fick egna val 11 november. Bordet måste också vara uppmätt för dealerns film. | `bolag-ui:15, 23, 33` |
| Ett val som inte var ett val | *Nytt spelbord* lät en välja dealer och scen, men för blackjack nekades allt utom en förvald scen. Den ställdes in under ett bolag men gällde alla. | `room-quick-create.mjs:14, 149-164` (läst, inte kört) |
| Ändringen syntes sent | Först efter rundan, och ett bord som någon höll behöll sin gamla version | `services/game/games/blackjack/table/coordinator.mjs:481-488` |

**Det nya schemat har lika många tabeller, elva** (utan bolag och rörelser). Skillnaden är att varje uppgift står på ett ställe och att databasen vaktar kopplingen. Människan möter två av dem: scen och spel. Inget bord behöver mätas in mot en docka, eftersom rörelserna ligger i bordets koordinater. Film är fortfarande låst till bordets form ([scenytan](scenytan.md), avsnitt 3).

## 2. De sex reglerna

| Nr | Regel | Det planen sa förut |
|---:|---|---|
| 1 | **En scen är ett färdigt paket: dealer, bord och bakgrund, med namn och bild.** Allt annat är förval. Rörelseschemat visas inte som val förrän det finns två. Sko och slask ligger under *Fler val*. Ljuset står bara på bakgrunden: scenversionen har ingen egen kolumn för ljus. | Rörelseschemat var ett val fast det bara finns ett. Ljuset stod på två ställen. |
| 2 | **Utvecklaren trycker *Lägg ut* en gång** i studions steg 5 och väljer ett eller flera bolag, med Scout förvalt. Låsning och tilldelning sker av sig själva. Hos Scout öppnas ett spel direkt, och hos andra bolag hamnar scenen i deras lista. Chefens lista över tilldelningar visar och tar bort; den är inget eget steg. Listan har *Lägg till* tills studions steg 5 finns (etapp 6): utan knappen kan inget nytt bolag publicera i etapp 5. Utvecklarens vy har rätten att tilldela, och chefens vy behåller den för *Lägg till* och för återkallandet. | Steg 5 tog ett bolag i taget och frågade efter namn, språk och gräns. Tilldelningen var ett eget steg hos chefen. |
| 3 | **Bolaget väljer dealer, bakgrund och bord var för sig, med bild, och trycker *Publicera*.** Scenen är förvalet: den som väljer en dealer får scenens bakgrund och bord tills valet ändras. Namn, språk och gräns är ifyllda. Valen räknas ur de scener som bolaget har tilldelats. Bolagets valuta visas inte som val så länge allt är demokrediter. En återkallad scen stoppar bara nya val: ett spel som redan använder dealern, bakgrunden eller bordet fortsätter och kan få nya versioner. | Bolaget valde en hel scen, också i reglernas första lydelse 30 december på morgonen, innan ägaren svarade. En återkallad scen hindrade dessutom spelets nästa version, och valutan var ett val där fel svar stängde ute Scouts spelare. |
| 4 | **Ändras scenen följer alla spel som använder den med vid nästa runda.** Ingen trycker en gång till. | Varje bolag fick trycka *Publicera* en gång per spel. |
| 5 | **Spelaren får byta bakgrund och bord i spelets meny,** bland det som finns i bolagets tilldelade scener. Förvalet är det bolaget valde för spelet. Dealern är bordets och byts aldrig där. | Valet var uppskjutet, och bara bakgrund nämndes. |
| 6 | **Inga versioner, id:n eller filnamn syns** för bolaget, chefen eller spelaren. Adressen bildas ur namnet. Ordet *version* står i listan över ord som inte får synas. | Sant för bolaget och lobbyn. Ordet stod inte i listan. |

**Så görs regel 3**
- `publish.game_versions` får två kolumner som får vara tomma: `background_id` och `table_design_id`. Tomt betyder scenens egen. `scene_id` och `scene_version` står kvar och bär dealern, rörelseschemat och placeringen. Ingen ny tabell.
- Kolumnerna kommer i databasfil `032`, i etapp 4 steg 5 del D (Publicera).
- Dörren som publicerar prövar att bakgrunden och bordet finns i någon scen som bolaget är tilldelat och som inte är återkallad. Ett spel som redan använder dem får behålla dem. Bordets form prövas som i regel 5.
- En läsning räknar upp dealers, bakgrunder och bord ur bolagets tilldelade scener. Den ligger bredvid `lasPublikScen` i `innehall/scener/lagring.ts` (5.1 F7) och tjänar både *Nytt spel* (5.3) och spelets meny (5.2 PR 6b).
- I etapp 5 visar *Nytt spel* tre rader med bilder: dealer, bakgrund och bord.

**Följd av regel 4:** ett spel kan gå från 3D till film vid nästa runda utan att bolaget har tryckt. Bolaget ser märket *3D* eller *Film* på kortet. En pågående runda byter fortfarande aldrig scen.

**Så görs regel 4:** när en scen får en ny version (*Lägg ut* igen) skriver samma transaktion en ny spelversion för varje spel som använder scenen: en kopia av spelets nuvarande version med den nya scenversionen. Bolagets egna val (bakgrund, bord, namn, språk och gränser) följer med oförändrade. Ett undantag från 30 december: kräver en ny film en annan form på bordet byts bolagets bord till scenens. Bolaget ser det på spelkortet, och valet sparas. Spelversionen är fortfarande fryst och pekar på en exakt scenversion, så det går alltid att se vilken scenversion en runda spelades med. Bordet byter vid nästa runda, som för varje ny spelversion, och en journalrad skrivs per spel. Det byggs i etapp 6 tillsammans med *Lägg ut*, och inga dörrar i etapp 4 ändras. Undantag 30 december: 6.1-F3 låter publiceringens dörr öppna ett nytt spel och lägger till en kolumn för bolagets eget bord.

**Så görs regel 5 enklast**
- Valen räknas ur de scener som spelets bolag har tilldelats, med samma läsning som regel 3. Ingen bockar i något, och det finns bara en källa. Det gamla hade två.
- Förvalet är det bolaget valde för spelet: spelets bakgrund och bord, eller scenens egna där bolaget inte har valt.
- Valet sparas i webbläsaren, som i det gamla spelet (`services/game/public/shared-room-presentation.mjs:85`), inte i profilen. Spelarens val behöver därför ingen ny kolumn.
- Finns det sparade valet inte hos bolaget visas det bolaget valde för spelet.
- Med filmdealer går bara bord i samma form att välja.
- Webben får redan läsa bakgrunder och bord, och filerna i låsta scener.

## 3. Vad som ändras i planerna

| Regel | Fil och ställe | Ändring | Rader |
|---:|---|---|---:|
| 1 | `MALBILD.md` avsnitt 3 (scen), 6 (Scen och spel) och 8 (formaten). `malbild/datamodell.md`, `scene_versions` | Infört 30 december | – |
| 1 | Baslinjen, `scene_versions.light` | Gjort: baslinjen på `main` har ingen sådan kolumn | – |
| 2 | `MALBILD.md` avsnitt 5, 6 och 8 (steg 5) | Infört 30 december | – |
| 2 | `etapp-5/plan-5-0.md`, raden `/studio/5-lagg-ut` ("De fyra valen") | Ett val: vilka bolag. Resten är förval | 1 |
| 2 | `etapp-5/plan-5-3.md`, avgörande 4 ("Chefen tilldelar scener"), och `etapp-4/plan-5.md`, "Vem får vad" | Tilldelningen följer av *Lägg ut*. Chefens lista visar och tar bort, och har *Lägg till* tills *Lägg ut* finns (etapp 6). Utvecklarens vy tilldelar, och chefens vy behåller rätten `scen.tilldela` | 3 |
| 2 | Kod i etapp 6, runt `tilldelaScen` (`etapp-4/dorrar.md`) | *Lägg ut* tilldelar och låser. Flera bolag i ett anrop: lås i id-ordning, en journalrad per bolag, och ett fel för ett bolag fäller hela anropet | 30 |
| 3 | `MALBILD.md` avsnitt 1, 3, 5, 6 och 7. `malbild/datamodell.md`, `game_versions` och `operator_scenes` | Infört 30 december | – |
| 3 | `etapp-4/plan-5.md`, del D (Publicera): databasfil `032` | `publish.game_versions` får `background_id` och `table_design_id`, som får vara tomma. Ingen ny tabell | inte skattat |
| 3 | `etapp-4/dorrar.md`, dörren som publicerar | Prövar att bakgrunden och bordet finns i en tilldelad scen som inte är återkallad, och bordets form som i regel 5 | inte skattat |
| 3 | `etapp-4/plan-5.md`, "Spelbart" | En återkallad tilldelning hindrar bara nya val: publiceringen nekar en dealer, en bakgrund eller ett bord som bara finns i återkallade scener. Ett spel som redan använder dem får nya versioner | 1, och 15 rader kod med prov |
| 3 | `etapp-5/plan-5-1.md`, F7, `innehall/scener/lagring.ts` | Ny läsning bredvid `lasPublikScen`: dealers, bakgrunder och bord ur bolagets tilldelade scener. Samma läsning tjänar *Nytt spel* (5.3) och spelets meny (5.2 PR 6b) | inte skattat |
| 3 | `etapp-5/plan-5-3.md`, *Nytt spel*, en egen rad | Tre rader med bilder: dealer, bakgrund och bord. En liten uppföljning efter led 5.0 [6a, F2, 6b], som byggs med "bolaget väljer en scen" | inte skattat |
| 3 | `etapp-5/plan-5-3.md`, raden "Nytt bolag" | Valutan visas inte så länge allt är demokrediter | 1 |
| 4 | `etapp-5/plan-5-3.md`, "Scenen är uppdaterad. Publicera för att visa den", och PR 3b | Stryks. PR 3b blir omkring 30 rader mindre | 2 |
| 4 | Kod i etapp 6, tillsammans med *Lägg ut* | Samma transaktion skriver en ny spelversion för varje spel som använder scenen. Spelen följer scenen vid nästa runda | 80, med prov |
| 5 | `MALBILD.md` avsnitt 1 och 5 | Infört 30 december | – |
| 5 | `PROTOKOLL.md`, "Inte med i första stommen", och `etapp-5/plan-5-2.md`, raden "Spelarens eget val av bakgrund" | Valet är med, gäller också bord och sparas i webbläsaren. Förvalet är det bolaget valde för spelet | 2 |
| 5 | 5.2 PR 6b | Menyn i spelet. Ingen ny tabell | 350, med prov |
| 6 | `etapp-5/plan-5-0.md`, "En enda ordlista", och `visning/utseende/ordlista.ts` | Ordet *version* läggs i listan | 1, och 1 ord |

## 4. Mot ägarens tidigare ord

| Ägarens ord | Krock med reglerna? |
|---|---|
| Spelaren väljer bakgrund och bord, och dealern är gemensam | Nej. Regel 5 säger det. Planen sköt upp valet och glömde bordet. |
| Scouts spelare får spela vid andra bolags bord | Nej. Valen räknas på spelets bolag, inte spelarens. Olika valuta stänger fortfarande ute dem. |
| Den publicerade scenversionen avgör film eller 3D | Nej. Spelarens val rör aldrig dealerslaget. Se följden av regel 4. |
| 10 november: bolaget ska få listor med dealers, bakgrunder, bord och nivåer, inte färdiga scener (`bolag-ui:3-8`) | Nej, regel 3 säger det nu: bolaget väljer dealer, bakgrund och bord var för sig. Nivåer är inget val för bolaget i reglerna. |

**Frågan är besvarad** (fråga 6 i [målbilden](../MALBILD.md), avsnitt 14). Ägaren svarade 30 december: i början väljer bolaget dealer, bakgrund och bord, kanske några småval. Bolaget sätter alltså ihop sin egen kombination, och regel 3 och 5 är ändrade efter det. Småvalen (sko och slask) ligger under *Fler val*, som regel 1 redan säger.

**Senare, inte i etapp 5:** bolaget ska kunna skapa en egen dealer. *Skapa dealer* i Studion öppnas då för bolagets utvecklare. En egen dealer blir en scen som bara det bolaget är tilldelat, så reglerna ändras inte.

**Inte belagt:** hur studions steg 5 ser ut i detalj. Det finns som en rad i planerna och som leverans 6.1 i listan för etapp 6.
