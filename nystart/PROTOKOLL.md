# Nystart: protokoll

Scoutgaming byggs om från en ren stomme i samma repo. Protokollet säger var vi är, vad som körs härnäst och vilka reglage ägaren ställer. [Körfilerna](korfiler/) kör agenterna, en fil per etapp eller delsteg. Protokollet och körfilerna uppdateras när en etapp blir klar, och hela mappen `nystart/` raderas i sista etappen.

**Läge 1 januari 2027, på kvällen, efter PR #1597: 81 % totalt på `main` (skattning). Etapp 0 till 4 är klara. Av ytorna ligger 65 av 67 PR:er på `main` (97 %) och av studion 50 av 79 (63 %). Stopp A i studion, *Lägg ut*, är nått, och av stopp B är 28 av 32 inne. Sist kom klippvalen på kartan (6.2-1, #1580), rörelseprovet med *Godkänn dealern* (6.3-4, #1597) och *Prova egen docka* (#1596, första delen av 5.1 PR 7, som inte räknas än). Alla 23 databasfiler på `main` är körda i molnets databas. Köp är avstängt. I etapp 7 är det gamla molnet raderat utom två pausade labbtjänster. Etappen räknas som 0 %, se Etapper, 7. Näst på tur står eget bord (resten av 5.1 PR 7) och resten av kartan (6.2-2 till 6.2-5).**

## Läge

| Etapp | Vad | Vikt | Klart | Klart när |
|---|---|---:|---:|---|
| 0 | Ren arbetsyta | 2 % | 100 % | Lokal klon är lika med GitHubs `main` och säkerhetskopian är provläst |
| 1 | Inventering | 8 % | 100 % | Varje spårad fil har en dom, casino och games är kartlagda och domarna är motgranskade |
| 2 | Målbild | 8 % | 100 % | Ägaren har sett det nya mappträdet och de nya reglerna och sagt ja |
| 3 | Ny stomme på `main` | 6 % | 100 % | `main` innehåller bara stommen: regler, CI, verktyg och tomma ytor |
| 4 | Kärnan in | 21 % | 100 % | Spelmotor, konton, plånbok och bolagsgränser ligger i nya strukturen i TypeScript med gröna beteendeprov |
| 5 | Ytorna in | 21 % | 97 % | Inloggning med rollval, entré, lobby, spelbord, spelbolagets yta och chefens översikt fungerar, med casinos utseende |
| 6 | Studion | 25 % | 63 % | En dealer kan skapas från input till publicerat spel i den nya studion |
| 7 | Drift | 6 % | 0 % | Vercel och Render bygger från de nya sökvägarna, en hand är spelad online och de gamla tjänsterna är raderade. Gjort 1 januari utom två pausade labbtjänster, som raderas sist |
| 8 | Slutstädning | 3 % | 0 % | `nystart/` är raderad och inga undantag finns kvar |

Vikterna är en skattning av arbetsmängd. Totalen är summan av vikt gånger klart, och klart räknar bara det som ligger på `main`: 24 + 21 × 1,00 + 21 × 65/67 + 25 × 50/79 = 81 % (skattning). Vikterna ändrades 30 december (se Beslut).

- **Etapp 4 räknas i steg.** Steg 1 till 6 väger 15 var (databas, spelkärna, plånbok, konton och bolag, publicering och filer, spelbord), och steg 7 (kanal och utrullning) väger 10. Alla sju är inne: 6 × 15 + 10 = 100 %. Sist kom rättningen av klockan (#1436), provet med en hel hand genom kanalen (#1437) och avbilden med CI-jobbet `spelserver` (#1438). Uppföljningarna efter granskningen 31 december har ingen egen rad och räknas inte (se Beslut).
- **Etapp 5 räknas i PR:er.** 65 av 67 är inne, 97 %. **Kvar är 2:** 5.1 PR 5c (hand 3 och 4, väntar på ägaren) och 5.1 PR 7 (*Prova egen docka* är inne, #1596, och eget bord är byggt men inte inne). Egen sko och slask, i samma rad, är inte byggda. Planen låter dem strykas utan att etappen faller ([plan-5-1](etapp-5/plan-5-1.md)), och ledaren har avgjort det 1 januari: raden räknas när eget bord är inne, och egen sko och slask stryks ur den. Sedan sist: 5.1 PR 5b (klicka ett kort i den grå studion, #1531), 5.2 PR 6 (dealern vid spelarens bord, #1532), 5.1 F11 (fillagrets översättning till leverantören, #1534, med beroendet i #1533), 5.1 PR 6b (en hel hand i den grå studion, #1537), 5.2 PR 6b (bakgrund och bord under *Mer*, #1538), 5.0 PR 3b (glömt och valt lösenord, #1541), 5.3 PR 7 (driftraden och *Kontrollera kortleken*, #1545), 5.1 PR 8 (filma dockan och en filmdealer, #1552), 5.2 PR 7 (filmen delar vid bordet, #1563) och 5.1 F16 (rörelsepaketets väg till det privata lagret, #1568). Kontrakten före 5.3 PR 7 (#1543) och 5.1 PR 7 (#1594), kortlekens del av kedjan (#1551), klickprovens tid (#1550) och spärren mot rörelsefiler i studions rutt (#1571) har ingen egen rad. Före det: 5.1 PR 5d (kartan över klippen, #1525) och 5.1 PR 5e (spela klipp på kartan, #1528). Kontraktet till dockan vid bordet (#1524) och delningen av klickjobben (#1526) har ingen egen rad. Före det: 5.3 PR 3b (bolaget ändrar och pausar ett spel, #1502), 5.1 PR 6a (ordningen från händelse till klipp, #1510), 5.3 PR 5 (chefens spelare och personal, #1511) och 5.3 PR 6 (chefens kontroll och journalen, #1512). Lägets kod (#1504), scenernas dörr med bolagets val (#1508 och #1509) och team med lobbyns status (#1515 och #1516) har ingen egen rad. Före det: 5.3 PR 4 (bolagets rapport och chefens översikt, #1498), hela 5.1 PR 5a (tredje delen, #1499: rörelsernas lagring, vägen för rummens bilder och tre låsta scener i startinnehållet; de två första delarna var #1472 och #1480) och 5.3 PR 3a (bolaget lägger ut ett spel, #1500). Villkoret att bara en klar dealer är ett nytt val (#1497), lägets nya fält (#1501) och dörren `lasSpelnamn` (#1474) har ingen egen rad. Före det: 5.2 PR 4b (hela spelet vid bordet, #1486), 5.2 PR 5 (spelarens profil och historik, #1482), 5.2 rad 3 (bordet syns, räknad när 3b gick in, #1461) och 4a (första handen, #1467), 5.1 PR 4b (filmen i studion, #1468) och 5.3 PR 2 (chefen tar in ett bolag, #1470). 3a (#1439) och förarbetet i ingressen (#1445) har ingen egen rad. En PR är en rad i planernas tabeller. Rörelsepaketet lade 30 december till nio: åtta förarbeten i 5.1 (F14a, F14, F14b, F15a, F15, F15b, F5b och F16), och 5.1 PR 4 delades i 4a och 4b. F14b och F15b kom sist och höjde talet från 65 till 67. F15b och F8 gick in i samma PR (#1393) men är två rader. En ren uppföljning utan egen rad (#1388, #1395, #1491, #1493, #1494, #1496) räknas inte.
- **Etapp 6 räknas i PR:er.** 50 av 79 är inne, 63 %: 6.1-F1 till F3, F5 och 6.1-1 till 6.1-4, 6.2-F1 till F3 och 6.2-1, 6.3-F1 till F5 och 6.3-1 till 6.3-5, 6.4-F1 till F5 och 6.4-1, 6.5-F1 till F5, 6.5-1 och 6.5-2, 6.6-F1 till F3 och 6.6-1, 6.7-0, 6.7-F1 till F3, F7, 6.7-8 och 6.7-10, 6.8-1, 6.8-3, 6.8-F1 och 6.8-F2. Sedan sist: 6.5-F3 (databasfilen för tagningar, #1535), 6.7-F2 (databasfilen för dockbyggen, #1539), 6.1-F5 (studions klickjobb, #1540), 6.1-1 (spara scenen, #1544), 6.4-F4 (dealerworkerns container, #1547), 6.5-1 (ladda upp en tagning, #1548), 6.7-8 (studions första sida, #1549), 6.6-1 (finlir, titta och prova, #1557), 6.5-2 (kapa vid ankarna, #1558), 6.1-2 (*Lägg ut*, #1560), 6.7-F7 (köp av vyer och yta mot en påhittad tjänst, #1561), 6.3-3 (ta emot en färdig docka, #1562 och #1566), 6.7-F3 (Blender och Python i containern, #1569), 6.1-3 och 6.1-4 (*Lägg till* borta hos chefen och riktiga bilder på scenerna, #1574), 6.4-1 (rörelserna görs klara från studion, #1583), 6.7-10 (dealrarna i biblioteket, #1592), 6.2-1 (klippvalen på kartan, #1580) och 6.3-4 (rörelseprovet och *Godkänn dealern*, #1597). Dörrar, kontrakt, databasfilerna `071` och `072`, molnets lager och rättningar har ingen egen rad och räknas inte. Före det: 6.3-5 (ny filmdealer utan docka, #1523), 6.8-F2 (filmtjänstens klient mot en påhittad tjänst, #1527) och 6.8-3 (tagningsplanen med pris, utan köp, #1529). Före det: 6.3-1 (personer och samtycke, #1506), 6.2-F1 (klippvalens databasfil, #1507), 6.8-F1 (ankarbildernas databasfil, #1513), 6.2-F3 (`lasAnvandning`, #1514), 6.2-F2 (klippvalens lagring och rutt, #1517) och 6.3-2 (radera allt om en person, #1521). Dörrarna före 6.3-1 (#1505) och före 6.3-2 (#1519, med databasfil `068`) har ingen egen rad i planernas tabeller och räknas inte. Före det: 6.3-F4 (städningen i dealerworkerns slinga, #1492) och 6.3-F5 (uppladdningen i studion, #1495). Före det: 6.4-F5 (#1488), 6.5-F5 (#1485), 6.5-F2 (#1473), 6.5-F4 (#1479) och 6.3-F3 (#1481, med låsen i #1465).
- **Byggt men inte inne räknas inte.** Byggt utan PR: eget bord, till raden 5.1 PR 7, där *Prova egen docka* är inne (#1596). Byggs nu i egna arbetskopior: 6.2-2 (direktivet på varje kort), dörrarna till 6.2-3 och 6.2-4, 6.5-3 (spelarens film) med sina dörrar och dörrarna till 6.5-4 och 6.5-6. Dörrarna till 6.4-2 är inne (#1598). En dörr räknas inte när den är inne.
- **Öppet hos ägaren:** svar om hand 3 och 4 (5.1 PR 5c, fråga 13 i [målbilden](MALBILD.md), avsnitt 14), att byggkedjan i games står still (6.7-F4 till F6; casino och games får en tagg som scoutgaming läser), ett ja per köp, nyckeln till mejltjänsten, vilka bord och rumsbilder som får laddas upp, en brevlåda hos Scout för samtyckets kontakt och ett ja till samtyckets text (se Beslut, nummer 14 och 18 från 31 december på kvällen). Dealerworkern i molnet har hans ja sedan 1 januari.
- **Etapp 7 är inte klar och räknas som 0 %.** Gjort 1 januari: de gamla projekten, lagren, databaserna och två av de fyra gamla tjänsterna är raderade, en återställning av databasen är provad och en hand är spelad online efteråt. Kvar: `croupier-lab-director` och `croupier-lab-openclaw`, pausade och med diskar som inte är lästa. De raderas sist. Etappen räknas när de är borta och de fyra raderna i koden är inne. Hela listan står under Etapper, 7.

## Reglage

Ägaren ställer Ultracode och sin egen nivå. Ledaren sätter modell och nivå på underagenterna.

| Inför etapp | Ultracode | Ledarens nivå (`/effort`) | Underagenter |
|---|---|---|---|
| 1 Inventering | på | hög | Läsare: Sonnet, medium. Granskare: Opus, hög |
| 2 Målbild | på | extra hög (`xhigh`) | Arkitekter och datamodell: Opus, extra hög. Övriga underlag och domare: Opus, hög |
| 3 Ny stomme | på | extra hög | Opus, hög |
| 4 Kärnan in | på | hög | Kod: Opus, hög. Spelkärna, pengar och behörighet: Opus, extra hög |
| 5 Ytorna in | på | hög | Kod: Opus, hög. Mekaniska kontroller: Haiku, låg |
| 6 Studion | på | extra hög under designen, sedan hög | Opus, hög |
| 7 Drift | av | hög | Inga svärmar |
| 8 Slutstädning | av | hög | Inga svärmar |

Från 31 december till första spelbara handen gäller i stället: Ultracode på och ledaren på hög. Vägen till handen är en kedja, men delarna bredvid den byggs samtidigt i egna arbetskopior: ägaren bad 31 december om högre fart. Ledaren säger antalet agenter och en sluttid innan antalet går upp.

Ägaren, 31 december: den som startar en underagent väljer modell och nivå efter uppgiften och anger båda i anropet. Fördelningen ska likna en klockkurva med Opus i mitten: Opus hög för vanliga uppgifter, Opus extra hög för svårare och för granskning av pengar och behörighet, och Sonnet för det enkla och den största modellen bara när uppgiften kräver det, båda sällan. Det går före tabellens kolumn där de säger olika.

Ledaren säger till i sin rapport när ett reglage ska ändras. Arbetsflödenas storlek är satt till `large` (upp till 50 agenter) med `workflowSizeGuideline` i `.claude/settings.local.json` och kan stå kvar.

Från 30 december är en granskare förvalet i körfilerna: utan argumentet `granskare` körs `en`. Pengar och behörighet får två: `['granser', 'beteende']` i `etapp-4-steg.mjs` och `['granser', 'kod']` i `etapp-5-led.mjs` och `etapp-6-led.mjs` (se Så körs körfilerna).

## Beslut

Ägaren, 29 december 2026:

- Scoutgaming är huvudplattformen. Casino och games är källor.
- Arbetet levereras mot `main`.
- Radera utan att tveka: bakgrunder, prov, tester, dealrar, bord och allt som är dött, tomt eller dåligt. Strukturera om och gruppera resten.
- TypeScript är standard. JavaScript blir kvar bara där det inte går att undvika.
- UX från scoutgaming behålls. Utseendet hämtas från casino. *(Preciserat 31 december: det gällde kopplingarna, inte navigeringen. Se Ägaren, 31 december.)*
- Dealrar skapas i en egen yta vid sidan av, byggd från games.
- Alla regler, `AGENTS.md` inräknad, skrivs om från grunden.
- Inga worktrees i projektmappen.

Produkten ägaren vill se, samma dag:

- **Inloggningen väljer roll: chef eller utvecklare.** Chefen ser främst ekonomi och översikter över spelbolagen. Utvecklaren styr studion.
- **Studion bygger en dealer i fem steg.** Den hör ihop med en egen mapp eller ett delvis eget repo som har mycket gemensamt med games.
  1. Input på tre sätt: skanning, film, eller bilder och annan media.
  2. En GLB-docka skapas och riggas.
  3. Dockan får rörelser ur samma repo, ordnade i tre eller fyra nivåer ("levels") med olika slags klipp. Klippen efterarbetas så att extra klipp kan läggas in längs vägen.
  4. Dockan sätts in som förval i den grå studion, som utgår från casinos grå studio. Där väljs också bord och bakgrund.
  5. Konfigurationen dealer, bord och bakgrund sparas och läggs ut som ett spel.
- **Spelbolaget har en enklare variant.** Ett spelbolag loggar in och publicerar ett spel eller rum för sina spelare.
- Ägaren fortsätter arbeta lokalt i casino och games. Kartorna gäller den commit de lästes på och läses om innan något flyttas in.

Ledarens val, gäller tills ägaren säger annat:

- **Ren stomme i samma repo, inget nytt GitHub-repo.** Historiken, PR:erna och kopplingarna till Vercel, Render och GitHub finns kvar.
- **Standard är att radera.** En fil kommer in i den nya strukturen bara om den har en levande läsare och en plats i målprodukten. Den skrivs i TypeScript när den flyttas in.
- **Det gamla finns kvar i historiken** på commit `09a3002b` och i säkerhetskopian `Scoutgaming-sakerhetskopia-20261229` på den stationära datorn. Ingen mapp med gammal kod ligger kvar i trädet.
- *(Överspelad 29 december, se [målbilden](MALBILD.md) avsnitt 14.)* **Produktionen fryses på dagens bygge från etapp 3 till etapp 7.** Annars visar den publika sajten en tom stomme så fort den hamnar på `main`. Vercels automatiska produktionsbygge stängs av i stommens första ändring och slås på igen i etapp 7. Spelmotorn på Render har redan automatiken avstängd. Jobbworkern `scoutgaming-studio-worker` på Render bygger `main` av sig själv; den automatiken stängs av före stommens merge, efter ägarens ja.
- **Stommens första PR behåller checkarna `CI` och `Foreign branch guard`,** som är obligatoriska på `main`, och tar bort de schemalagda flödena som annars blir röda varje natt.
- **Skyddsnätet behålls.** Prov för spelregler, pengar, behörighet, bolagsisolering, samtidighet och sparning flyttas in med koden de provar. Övriga prov raderas.
- **Molndata rörs inte.** Rader i Neon och objekt i Blob raderas först efter ägarens eget ja, i ett eget steg.
- **Arbetskopior ligger utanför projektmappen** och tas bort när etappens PR är mergad. Dagens hook kräver en arbetskopia för varje commit på `jakob/*`; i den nya stommen försvinner det kravet.
- **Andras arbete rörs inte.** Öppna PR:er och grenar som inte är ägarens lämnas, men de som äger dem behöver veta att stommen byts.

Ägaren, 29 december 2026 på kvällen, efter inventeringens första siffror:

- **Dagens dealerkedja raderas helt.** Filmade klipp, Runway, jobbworkern, klippkartan och filmbankerna ersätts av GLB-ytan från games. *(Tillägg 30 december: den gamla klippkartans kod raderas som planerat, men kartan byggs ny i Studion, se [studio-och-kort](malbild/studio-och-kort.md) avsnitt 4. Köpt film: se ägarens svar 30 december längre ned.)*
- **Tal, läppsynk och AI-dealerchatt är inte med i stommen.** OpenClaw, Director och talbanken raderas. Tal kan komma tillbaka senare som en egen modul. Det delade bordets realtidskanal, som i dag ligger i `apps/speech`, behålls.
- **Blackjack först.** Roulette är inte med i första stommen men får sin plats i strukturen.
- **Solobordet raderas.** Delat bord är enda flödet.
- **Ett spel per mapp, med samma inre form:** `spel/blackjack`, `spel/roulette` och så vidare. Spelkärnan och spelets övriga logik ligger på samma ställe i varje spel.
- **Samma tanke för studions innehåll.** Dockor (GLB), rigg, bord och rörelsescheman får var sin fasta plats och sitt fasta format, så att nästa dealer, bord eller rörelse läggs in på samma sätt som den förra.
- **Nästan alla prov och hela CI på GitHub görs om.** Kvar blir skyddsnätet (se ledarens val), flyttat med koden och skrivet i TypeScript, och en liten CI.

Ledarens val inför målbilden, 29 december 2026 på kvällen. De svarar på frågorna ur `krav-*.md` och gäller tills ägaren säger annat:

- **Dealern visas i 3D direkt i spelarens webbläsare, inte som film.** Det kräver en lätt spelvariant av dockan; dagens väger 54 till 81 MB. *Överspelat sent 29 december: scenen stöder både docka och filmklipp, och den publicerade scenversionen avgör.*
- **Den grå studion är casinos dockstudio i 3D.** En bordsform; valen gäller filt, yta, sko och låda. Start med casinos grå studiobord, dealerstolen och de åtta rum webben redan använder.
- **Ett publicerat spel sparas som egna versioner i databasen** (scenversion, spel, spelversion) i stället för dagens frysta paket per bolag. Hela paketkedjan raderas. En pågående runda byter aldrig regler.
- **Spelbolaget väljer dealer, bakgrund och bord var för sig ur de scener det har tilldelats** (regel 3 längre ned) och anger namn, språk och gräns. Det publicerar utan att Scout godkänner varje spel (ledarens förval). Chefen kan öppna, pausa och ta bort ett bolags spel, inte ändra dem. *(Ändrat 30 december efter ägarens svar: förut valde bolaget en hel scen.)*
- **Studion ligger i scoutgaming,** som egen app och egna paket, inte i ett eget repo. Riggkedjan (cirka 14 000 rader Python) får vara kvar i Python, men bara i en avgränsad worker.
- **Ny, tom databas med ett rent grundschema.** Konton, saldon och historik flyttas inte; alla belopp är demokrediter. Varje spelare tillhör exakt ett bolag, med Scout som eget bolag för den gemensamma lobbyn. Kräver ägarens ja innan etapp 3.
- **Chef och utvecklare är ett konto med två vyer,** utan spärr mellan dem i första versionen, men schemat har plats för fler roller. Ekonomi visas per bolag och valuta, aldrig hopräknat över valutor.
- **Inte med i första stommen:** bolagens API-nycklar, startlänkar och demolänkar, bordsmusik, valutabyte, bolagets eget tema, betald AI-generering av bakgrunder och previewmiljön. *(Ändrat 30 december: spelarens val av bakgrund stod också här. Det är nu med, tillsammans med valet av bord, som en egen PR efter 5.2 PR 6, se regel 5 längre ned. Ägaren ville 7 november bygga ut valet.)*
- **Skanning betyder huvudet med webbkamera,** med genererad kropp som i games i dag. Bara Scouts utvecklare skannar, med sparat samtycke och full radering per person. Nya rörelser och extra klipp kommer från casinos rörelseeditor (överspelat 29 december: de kommer som uppladdade spår och justeringar i studion, se [målbilden](MALBILD.md) avsnitt 14); dagens Extramaterial blir nivå 4.
- **Entré, lobby och spelbord ligger i samma webbapp.** `packages/presentation` ersätts av smala kontrakt för spelhändelse, scen och publicerat spel.

Avgörs i etapp 2, med inventeringen som underlag:

- Mappträdet i detalj, med ägarens uppdelning per spel och per innehållsslag som grund.
- Datamodellen för den nya databasen, TypeScript-kedjan, den lilla CI:n, formaten för studions innehåll, skyddsnätets prov och den exakta frysningsplanen.

Ägaren, 29 december 2026 sent på kvällen, som svar på ledarens fem frågor:

- **Rörelsestandarden är nivåerna.** Grunden för alla rörelser är det som ligger i de tre till fyra nivåerna ("Levels"). Standarden är fristående till namnet: inga personnamn och ingen koppling till tidigare dockor i casino. Det är den första standarden; fler kan komma.
- **Ny, tom databas: ja.** Allt är demo och allt får rensas.
- **Jobbworkerns automatiska bygge på Render stängs av: ja.** Gjort samma kväll, se loggen.
- **Inget besked behövs** till ägaren av PR #1333 och #1334.
- **Neon och Blob raderas och töms helt.**

Ägaren, samma kväll: "Du får tömma neon och blob. ingen spelar i alla fall."

- **Neon och Blob är tömda.** Kvittot står i [tomning.md](tomning.md). Spelmotorn på Render är pausad. Den gamla produkten går inte att starta igen; koden finns i historiken och i säkerhetskopian.
- **Följd för frysningen:** det finns ingen fungerande gammal sajt att skydda längre. Stommen kan därför visa en enkel sida på den publika adressen från etapp 3, och den nya databasen läggs i den tömda `scoutgaming_main`.
- *(Ändrad 29 december sen natt, se längre ned: koden läses nu ur en ny fryst kopia på `4819a13`, och `material/` ur den här kopian.)* **Games hämtas ur säkerhetskopian** (commit `ef1210e`, med mappen `material`). Det är samma commit som kartan och kravrapporten lästes på. Ägaren arbetar vidare med småförbättringar i games, och de läggs in efteråt. Ingen arbetar i kopian; den läses bara.
- **Bara ägaren ändrar `main`** i nuläget. Grenvakten släpper bara in hans konto.
- **Scouts spelare får spela vid andra bolags bord.** Scouts lobby är den gemensamma. Ledarens tolkning, tills ägaren säger annat: ett bolags egna spelare spelar bara hos sitt bolag, avräkningen sparar både spelarens och spelets bolag, och chefens siffror räknas på spelets bolag.

Ägaren, sent samma kväll, på listan över det som väntade på honom: "ja", "ja", "ja".

- **Ja till trädet och de tio reglerna** i målbildens avsnitt 2 och 4. Etapp 2 är klar, och etapp 3 raderar all gammal kod från `main`.
- De två andra ja:na gäller sådant som redan är gjort: Neon och Blob är tömda, och Render-workern bygger inte längre av sig själv.
- **En yta som binder ihop studion med scenen.** Ägarens ord: "en yta som sammanbinder typ som det som är 'studio' i casino idag, men med det som typ är 'scenen'. Men du får ganska fria händer faktiskt." I ytan ska man kunna lägga in den gröna bordsbakgrunden, studiobakgrunden och alla andra bakgrunder, och på samma sätt bord, sko och slask. "Framförallt vill jag att man ska kunna spela videoklipp som sätts samman såklart enligt det som idag har med eller som heter 'korten', som ska få en utökad logik. Men att kunna sätta in sin glb som spelas där skulle vara väldigt bra om man är utvecklare på Scoutgaming, utan tvekan."

Ledarens tolkning av det sista, tills ägaren säger annat:

- Ytan är steg 4 i studion, den grå studion. Den byggs ur casinos `studion/` och `scenen/`: bakgrund, bord, sko och slask väljs var för sig, och en runda kan spelas upp i scenen.
- Scenen spelar två slags dealer. Den ena är filmklipp som sätts ihop efter kortens logik, som i casino i dag: spelets händelser blir steg mellan ankare, en väljare tar personens klipp, och korten ritas som ett eget lager under filmen, så att handen täcker kortet (`casino: filmen/spel/spelordnare.ts`, `filmen/spel/vagvaljare.ts`, `studion/sidor/components/spelet/SpelView.tsx`). Den andra är utvecklarens GLB-docka med sina rörelser.
- Frågan om dealern visas som 3D direkt eller som film får alltså svaret båda. Scenen säger vilket slag den har.
- Beslutet att film inte är med ändras så här: scoutgamings gamla filmkedja raderas som planerat, men filmklipp kommer tillbaka på casinos sätt. Tal och AI-dealer är fortfarande inte med. *(Tillägg 30 december: köpt, genererad film är en metod bland andra, se ägarens svar 30 december längre ned.)*
- Stommen och kärnan ändras inte. Målbildens avsnitt 8 har fått ett tillägg, och ett eget underlag om scenytan skrivs före etapp 5.

Ägaren, senare samma kväll, efter att ha läst tolkningen:

- **Tolkningen av scenytan är rätt.** Bakgrund, bord, sko och slask väljs var för sig. Scenen stöder både filmklipp och GLB. **Den publicerade scenversionen avgör vilket format spelaren möter.** Båda formaten använder samma spelhändelser, kortlogik, rörelseschema och ankare. Scoutgamings gamla filmkedja raderas fortfarande.
- **Rörelser och rättigheter.** Rörelserna är bearbetade data på en egen docka. Målet är att inga ursprungliga filmsekvenser, röster, igenkännliga utseenden eller personliga ansiktsuttryck återges. Ursprunget sparas för spårbarhet, i tre led som hålls isär: referensmaterial, bearbetade rörelsedata och det egna slutresultatet. Det här ska inte bromsa bygget. Kommersiella rättigheter bedöms för sig inför skarp publicering.
- **Git-historiken skrivs inte om** i det här skedet. Den nya namnstandarden gäller framåt.
- **Kvalitetskrav:** film och GLB ska gå på samma rörelseschema. Omsplit till fyra händer per spelarplats ska provas. En rörelse som saknas får aldrig påverka spelets utfall eller saldot.
- **Ett isolerat prov på Vercel görs före stommens merge,** eftersom strukturen ändras så mycket.
- Arbetssätt, etapper och ledarens självständighet står kvar.

Ägaren, 29 december kväll, medan stommen granskades:

- **"Det går segt i mellanlägena."** Ledaren lät därför etapp 4 börja på en ögonblicksbild av stommen medan stommen granskas (se Ledarens avgöranden under Etapper).
- **Ja till en Actions-policy för grenvakten.** GitHub spärrar `pull_request_target` i publika repon. Policyn släpper fram bara filen `.github/workflows/foreign-branch-guard.yml` och bara den händelsen. Inlagd och provad samma kväll: vakten blev grön på PR #1336.
- **CI och tester får lösas upp så som ledaren vill, så att arbetet inte segas ned.** Ledarens tillämpning: provgrenen hos GitHub med tre avsiktliga fel stryks, eftersom felen redan fälls lokalt och 24 trasiga versioner av arbetsflödena fälls av provet. CI har två snabba jobb och grenvakten. En PR får en granskningsomgång. Mutationsprov används bara där det rör pengar, spelutfall och behörighet, och de skydden behålls. *(Ändrat 30 december: här stod tre granskare för pengar, spelutfall och behörighet. Nu är en granskare förval och två används för pengar och behörighet.)*
- Ägaren frågade vad Director och OpenClaw är. Svaret: de bär bara chatt och tal, som inte finns i första versionen. Ledaren rekommenderade att pausa båda nu; ägaren har inte svarat.

En utomstående granskning av PR #1335, som ägaren skickade vidare samma kväll, lade till tre saker. Alla tre förs in i målbilden:

- **Raderingsdomar som kom genom gruppbeslut kontrolleras före radering.** Gjort i etapp 2d: efter slutdomarna vilade 1 484 av de 2 264 raderingsdomarna bara på ett gruppbeslut, och varje sådan fil öppnades (se Etapper, 2d).
- **Det delade bordets beroende av filmens tidsberäkning löses innan filmkedjan raderas.** `services/game/games/blackjack/table/coordinator.mjs:12` läser i dag `native-room-game-budget.mjs`.
- *(Överspelad 29 december, se [målbilden](MALBILD.md) avsnitt 14.)* **Frysningen provas innan stommen mergas,** på en ofarlig merge, och en fungerande återgång behålls till etapp 7.

Ägaren, 29 december natt, på listan över det som behöver hans ja i molnet, och med tankar om studion:

- **"Det du föreslår låter rimligt och bra."** Ledarens tillämpning: ja till ett eget Vercel-projekt för studion, till provkonton och två demospel i molndatabasen och till två fillager. Var och en görs först när en leverans behöver den, och ledaren säger till då. *(Ändrat 30 december: här stod också ett konto hos en mejltjänst, och att spelservern på Render väntade på månadskostnaden. Mejl går troligen genom Resend, vilket inte är läst mot tjänsten, och spelservern har hans ja, se längre ned.)*
- **Två ytor som hänger ihop.** Han kallar det själv en tanke och inget beslut: studion som ett eget projekt i en undermapp, och en yta till där en dealer skapas som GLB eller 3D-docka. Steg 1 och 2 i games ska aldrig bygga sitt tänkta steg 3. Den färdiga dockan kommer in i studion. Först där väljer man nivåer eller klippsekvenser, kvalitet och metod (till exempel ankarbilder och 3D-docka), finlirar och publicerar.
- **Den interna vyn ska bli mycket snyggare** än gamla `/admin`. Det här och nästa punkt är enligt honom "bra att ta fasta på".
- **Korten.** Klipp ska kunna läggas i kort på ett smart och logiskt sätt. Varje klipp har tydliga direktiv: ankaret det går från och slutar vid, stadiet, och ofta en läsbar sträng. Klipp ska kunna raderas och på sikt punktbeställas, också som varianter som slumpas in eller styrs av en regissör utifrån.

Ledarens tillämpning: ett underlag skrevs med `korfiler/underlag-studio-kort.mjs`, se längre ned. Mycket finns redan i [scenytan](malbild/scenytan.md): ankare med version, förval, variant och bortvald, och trappan när ett klipp saknas. Inget som byggs just nu ändras. Klippets fält och kartan hör till leveranser i 5.1 som inte är påbörjade, och beställningen av klipp hör till etapp 6.

Ägaren, 29 december sen natt, om hur klippen tillverkas och om GPU-workern. Om klippen säger han själv att det är rörligt och inte hugget i sten:

- **Nivåerna är grunden.** Nivå 1, 2 och 3 i games innehåller ungefär alla klipp som behövs för en standard där allt flyter. Fler varianter kommer längs vägen. Han arbetar själv vidare i games och säger att det är rörligt.
- **Inte casinos grunddocka som måttstock.** Den är bra, men nya dockor blir konstigt anpassade efter den. Han vill kanske hellre utgå från rörelsefilerna i games, som numera kanske bättre motsvarar det som får dealern att röra sig.
- **Metoden, som han minns den.** En grunddealer som GLB ställs i 10 till 15 ankare. Tre bilder av personen ger verklighetstrogna ankarbilder, som sparas. Sedan spelas hela sekvenser in med dockan, så att ingen tagning stannar mitt i en giv, och klippen kapas vid ankarna. Han är inte säker på hur ankarpassagerna märks. Given till första kortet på plats 1 till 7 spelas in, och övriga kort görs genom efterarbete där kortet hamnar lite högre upp. Split kräver en egen inspelad rörelse. Det första utdelningsklippet ska kunna bli förlaga för en hel ny uppsättning. "Gräv djupt i detta utan att göra det onödigt komplicerat."
- **Var logiken finns.** I games, och i en mapp hos honom med ett bra klipp och allt som gjorde det.
- **`moving-gpu-worker` raderas inte.** Den hålls uppe tills vidare, eftersom den kan komma att användas.

Ledarens tillämpning: games är fryst på nytt vid `4819a13` (fem commits efter `ef1210e`, i riggen, händerna och måtten). Koden läses ur den kopian från och med nu, och `material/`, som ligger utanför Git, ur kopian på `ef1210e`. Det ändrar beslutet ovan om att games tas ur den första frysta kopian (`ef1210e`), och grunden är ägarens ord om var logiken finns. Bytet är ledarens tolkning och står som öppen fråga i [målbilden](MALBILD.md), avsnitt 14. Han arbetar vidare i games; nästa frysning görs när han säger till eller när ett underlag kräver det. Ledaren har läst mappen med det bra klippet: det gjordes med casinos filmkedja, i en tagning på 11 sekunder med tio bilder och dockans film som förlaga, och kapades vid ankarna till tio klipp. Underlaget om metoden skrevs med `korfiler/underlag-klippmetod.mjs` och är infört 30 december som [malbild/klippmetoden.md](malbild/klippmetoden.md), se Ledarens avgöranden 30 december under Etapper. Måtten (5.1 F9) utgår från den nya kopian. GPU-workern: paketet, GPU-platserna som kör det, deras mallar, läsnyckeln och nycklarna till RunPod står kvar. Han nämnde bara workern; att resten räknas dit är ledarens tolkning. Platserna har 0 som högsta antal arbetare, så de står kvar men kör inget förrän talet höjs. Paketets kostnad är inte kontrollerad. [Driftregistret](drift.md) och målbildens avsnitt 11 är ändrade. Inget av det raderas utan ett nytt ord från honom.

Underlaget om studion och korten blev klart samma natt: [studio-och-kort](malbild/studio-och-kort.md). Tre kritiker prövade det; 65 av deras fynd är införda och 1 är avvisat. Förslaget i korthet: en app för utvecklaren med två avdelningar, *Skapa dealer* och *Studion*. En godkänd docka lämnas över, och bakningen av rörelser flyttar till studion. Rutan heter *klippkort* och ytan *kartan*. Den läsbara raden byggs alltid ur klippets fält. Ett klipp som en låst scenversion använder raderas inte; det dras tillbaka. Ägaren sa 30 december ja till de två avdelningarna och till att bakningen flyttar, och lät ledaren bestämma skrivsättet (se nedan). Resten gäller som ledarens förval, och ändringarna i målbilden och planerna är införda 30 december tillsammans med klippmetoden. Kortplatser skrivs alltid med hand, till exempel `P2H1C1`, i måtten (5.1 F9).

Ägaren, 30 december (orden föll natten mellan 29 och 30 december). Ledarens tillämpning står under varje ord:

- **Kopplingen mellan bakgrund, bord, dealer och bolag ska bli mycket lättare.** Om det gamla repot: "en väldigt bökig, krånglig, svårförstådd och ointuitiv lösning". "Det går att göra tusen gånger lättare, och jag hoppas att du försöker se till att det blir mycket lättare."
  - Tillämpning: sex regler gäller från nu, se tabellen längre ned.
- **"Jag gillar dina förslag med en app med två avdelningar!"**
  - Tillämpning: ja till *Skapa dealer* och *Studion* som två avdelningar i en app. Frågan om två skilda projekt är därmed besvarad.
- **Granskningen:** "Du behöver inte vara så fruktansvärt noggrann så du har liksom 3 kritiker på saker och ting."
  - Tillämpning: en granskare är förvalet i körfilerna, `etapp-4-steg.mjs`, `etapp-5-led.mjs` och `etapp-6-led.mjs`. Pengar och behörighet får två (se Reglage).
- **Nivåerna lämnas öppna.** Han vill "lämna lite öppet" vilka grundklipp, sekvenser och nivåer som kommer in från games, och arbetar på det nu. "I stort sett" tror han att det blir de fyra nivåerna, "men med lite avvikelser".
  - Tillämpning: inga fasta antal. Planer och prov räknar mot listan som tas in från games som data, inte mot ett utskrivet tal (se Ledarens avgöranden 30 december).
- **Kostnaden för tjänsterna på Render:** "inga problem så länge saker blir bra". Han har själv stängt några gamla tjänster; vilka är inte läst mot Render.
  - Tillämpning: spelservern på Render har hans ja. Det täcker tjänsten, dess miljövariabler och den första utrullningen, som en åtgärd, och ledaren säger till innan den görs (steg 7). Senare ändringar kräver ett nytt ja. Tjänsten heter `spelserver` och är en web service. Orden om kostnaden gäller Render i stort, också dealerworkern i etapp 6, men att skapa den tjänsten kräver hans ja då.
- **Mejl finns troligen redan, genom Resend.**
  - Tillämpning: mejl går troligen genom Resend. Det är inte läst mot tjänsten; kontot läses före 5.0 PR 3b.
- **En tavla vid sidan av** som visar hur allt hänger ihop, där han kan fylla på.
  - Tillämpning: tavlan finns hos honom och ligger inte i repot.

Ägaren, 30 december, på tavlan, som svar på ledarens frågor. Alla sju är besvarade. Det som följer av svaren står i regeltabellen nedan och under Ledarens avgöranden 30 december (se Etapper):

| Fråga | Ägarens svar (i sak) | Följd |
|---|---|---|
| Nivåerna | Nivå 1 till 3, kanske de resterande eller andra klipp. Vilka, och hur de sätts samman, ska han se över. Logiken som ger omkring hälften fler klipp ur redan filmade klipp ska vara med. | Nivå 1 till 3 i games är grunden. Fler nivåer och klipp är öppet och hans att se över. Härledningen är leveransen 5.1 F13 (`harled.ts`): 60 klipp filmas och 87 räknas fram, 54 % av standardens 161, och marker in är marker ut baklänges. Inga fasta antal i planer och prov. |
| Köpt film | Något förbud har aldrig funnits. | Köpt film är en metod bland andra. Varje köp kostar pengar och kräver hans ja när det är dags, med skattad kostnad. |
| Skrivsättet för klipp | Ledaren bestämmer. Hans förslag: stadium, ingångsankare, placering, utgångsankare och vid behov bindestreck och ord, till exempel "-tappa-kort". | Ledaren har bestämt skrivsättet, se Ledarens avgöranden 30 december. |
| Bakningen flyttar till Studion | Ja. | Beslut. Bakningen körs som jobb från Studion, inte i games. |
| Sprites 2 | Kan komma att ta över, och blir då mycket lik det OpenClaw var: en personlighet för dealern som man chattar med, som minns spelare, ser saldon, ibland väljer variant av ett klipp och väljer repliker. | En dörr för en regissör utifrån, se Ledarens avgöranden 30 december. I etapp 5 byggs bara sömmen. |
| Bolagets val | I början väljer bolaget dealer, bakgrund och bord, kanske några småval. Inom kort ska bolaget också kunna skapa en egen dealer. | Regel 3 har ny lydelse, se tabellen nedan. Egen dealer kommer senare, inte i etapp 5. |
| Ägarens egen lapp: behövs casinos grunddocka? | Har inte games rörelsefiler som ger de flesta rörelserna billigare? | Ingen grunddocka tas från casino. Dockan och rörelserna kommer ur games (nivå 1 till 3). Ur casino tas utseendet, bordet med kameran och platsernas ringar, och filmspelaren. Kortens lägen för hand 1 och 2 kommer ur games (5.1 F9). Kvar att prova: handledens väg bär den gamla grunddockans mått. Ett lokalt prov utan kostnad görs före första köpet (först i 6.8). |

Ägaren, 30 december: "Koppla bort gitguardian".

- **GitGuardian är ingen obligatorisk check och stoppar ingen merge.** Den fäller också kod utan hemligheter: två tilldelningar efter varandra till fälten `username` och `password`, och en nyckel `password` med en variabel som värde. Två sådana rader föll i steg 1. Blir den röd läser ledaren raden och mergar om det inte är en riktig hemlighet. Kvar som skydd: GitHubs hemlighetsskanning med push-spärr och `verktyg/repo.ts`.

Ägaren, 30 december, om rörelserna: nivå 1 till 3 är så klara de kan bli och lämnades som ett paket. "Den här delen vill jag att vi försöker få ut från `repot` Games." Han kommer att göra "ganska brutala ändringar av vilka typer av rörelsefiler och annat som ska göras".

- **Rörelsepaketet tas in formatstyrt.** Ett kommando läser ett uppackat paket och skriver en lista och ett kvitto. Filmer, bilder och spår stannar utanför Git. Inget antal står i kod eller prov, så ett nytt paket med andra filer tas in på samma sätt ([etapp-5/rorelsepaketet.md](etapp-5/rorelsepaketet.md)).

Ägaren, 30 december, om läppsynkmotorn: "pausa just nedstängningen av de här grejerna".

- **Nedstängningen av läppsynkmotorn är pausad tills ägaren säger till.** Det gäller GPU-platserna, också platsen där munrörelserna provas, mallarna, paketet `moving-gpu-worker`, läsnyckeln och nycklarna till RunPod. Pausen är smal: resten av etapp 7 går enligt plan, med hans ja per radering.

Ägaren, 30 december, om lagringen: det som blir över ska raderas, eftersom disken på hans dator håller på att ta slut.

- **Arbetskopior, läskopior och loggar tas bort när de inte behövs längre**, och nytt arbete läggs på en annan disk än systemdisken.

Ägaren, 30 december, om granskningen och mergen:

- **En granskning per leverans, och den görs i ledet.** Vid intaget läggs ingen ny granskare på PR:en. En extra granskare läser i stället ett svep om fyra till sex mergade leveranser efter merge, och fynden blir en uppföljnings-PR. Ägaren lämnar ibland egna rapporter om öppna PR:er: de klaras av före merge. Själva mergen görs av en underagent, med exakt den commit som provades.

De sex reglerna för scen och bolag, i kort form. Regel 3 och 5 har ny lydelse efter ägarens svar 30 december. Underlaget står i [malbild/scen-och-bolag.md](malbild/scen-och-bolag.md):

| Nr | Regel |
|---:|---|
| 1 | **En scen är ett färdigt paket:** dealer, bord och bakgrund, med namn och bild. Allt annat är förval, och ljuset står bara på bakgrunden. Småval som sko och slask ligger under *Fler val*. |
| 2 | **Utvecklaren trycker *Lägg ut* en gång** i studions steg 5 och väljer ett eller flera bolag, med Scout förvalt. Låsning och tilldelning sker av sig själva. Hos Scout öppnas ett spel direkt, och hos andra bolag hamnar scenen i deras lista. Chefens lista över tilldelningar har *Lägg till* tills studions steg 5 finns (etapp 6). Utan knappen kan inget nytt bolag publicera i etapp 5. |
| 3 | **Bolaget väljer dealer, bakgrund och bord var för sig, med bild, och trycker *Publicera*.** Scenen är förvalet: den som väljer en dealer får scenens bakgrund och bord tills valet ändras. Namn, språk och gräns är ifyllda. Valen räknas ur de scener som bolaget har tilldelats. Bolagets valuta visas inte som val så länge allt är demokrediter. En återkallad scen stoppar bara nya val: ett spel som redan använder dealern, bakgrunden eller bordet fortsätter och kan få nya versioner. |
| 4 | **Ändras scenen följer alla spel som använder den med vid nästa runda.** Ingen trycker en gång till. Ett spel kan därför gå från 3D till film utan att bolaget har tryckt, och bolaget ser märket *3D* eller *Film* på kortet. |
| 5 | **Spelaren får byta bakgrund och bord i spelets meny,** bland det som finns i bolagets tilldelade scener. Förvalet är det bolaget valde för spelet. Dealern är bordets och byts aldrig där. Valet sparas i webbläsaren, inte i profilen. |
| 6 | **Inga versioner, id:n eller filnamn syns** för bolaget, chefen eller spelaren. Adressen bildas ur namnet. |

Hur reglerna byggs står under Ledarens avgöranden 30 december (se Etapper). Senare, inte i etapp 5: bolaget ska kunna skapa en egen dealer. *Skapa dealer* i Studion öppnas då för bolagets utvecklare, och en egen dealer blir en scen som bara det bolaget är tilldelat, så reglerna ändras inte.

Ledaren, 30 december, om vikterna. Ägaren kan ändra det:

- **Vikterna följer förplanen för etapp 6.** Studion är ungefär lika stor som ytorna: omkring 49 600 rader mot 47 300 (skattat). De gamla vikterna gav den 10 % mot ytornas 25 %.
  - Ändring: etapp 0 från 3 till 2 %, etapp 1 och 2 från 10 till 8 %, etapp 3 från 7 till 6 %, etapp 4 och 5 från 25 till 21 %, etapp 6 från 10 till 25 % och etapp 7 från 7 till 6 %. Etapp 8 står kvar på 3 %. Summan är 100. Läget blir 48 % i stället för 59 % (skattning). Loggens äldre tal räknar med de gamla vikterna.

Ledaren, 30 december, om förplanen för etapp 6 ([PLAN-6](etapp-6/PLAN-6.md) och [dorrar-6](etapp-6/dorrar-6.md)):

| Nr | Sak | Avgörande, och vad det ändrar |
|---:|---|---|
| 1 | De tolv beställningarna till etapp 4 och 5 ([dorrar-6](etapp-6/dorrar-6.md), avsnitt 2) | Nummer 4 till 7 (5.1 PR 5a), 9 (5.1 PR 5d) och 10 (5.1 PR 8) skrivs in i planen för 5.1 nu. Nummer 8 (5.1 F10) är inne och prövad: filer in och filer ut, och numret på bakningen sätts av lagringen i 5.1 PR 5a. Nummer 11 (5.0 PR 4) gäller en leverans som byggs: den är inskriven i planen, ledaren prövar den vid intaget, och det som saknas blir en liten uppföljning. Nummer 1 och 12 (etapp 4 steg 5 del D) kom för sent och tas av 6.1-F3: *Lägg ut* kan öppna ett nytt spel med rätten `spel.publicera`, och bolagets eget bord får en egen databasfil. Nummer 2 fanns redan i publiceringen: kontraktet `Scenprov` bär dealerns slag och bordets form, och `provaScen` fyller i dem (5.1 PR 3a och 5a). Nummer 3 (`provaRegler` som egen PR) kom för sent: spelbordet byggs som ett steg, och 6.1-2 väntar på hela steget. |
| 2 | En femte funktion med ägarens rätt, *äldre spelversioner i bruk* | Ja. Studion får köra den, och svaret är bara spel och version. Målbildens avsnitt 7 är ändrat. |
| 3 | Omfånget | 79 PR:er och omkring 49 600 rader (skattat), 2,8 gånger målbildens tal. Fyra stopp skrivs in: A *Lägg ut*, B minsta versionen, C allt utan köp och D allt. B saknar tre saker som ägaren har bett om: beställa ett klipp, varianter och bygga en dealer. De byggs direkt efter B och stryks bara av ägaren. |
| 4 | Databasfilernas nummer | Ledaren delar ut numret först när PR:en är nästa att merga, så att den sist inlagda filen har högst nummer. Upptagna 1 januari på kvällen, alla på `main`: 001 till 003, 010, 011, 030 till 033, 040 och 060 till 072. Sist kom 069 (*tagningar*, 6.5-F3), 070 (*dockbyggen*, 6.7-F2), 071 (raderingen lämnar utlagda scener i fred, #1546) och 072 (när en scen senast sparades, #1553). Nästa lediga är 073. |
| 5 | Två nya låsklasser, en person och en dealer | Ja. Klass 1 till 9 är upptagna. Ledaren delar ut numren vid merge, som för databasfilerna. |
| 6 | Bolagens spelnamn när en person raderas helt | Raderingen byter namn och adress på alla spel som visar eller har visat personen, hos alla bolag och utan kryssruta. *(Ändrat 31 december, se nummer 17 från den kvällen. Förvalet var de spel som kryssades i rutan.)* |
| 7 | Bolagets bord när en ny film kräver en annan form | Byts till scenens bord. Bolaget ser det på spelkortet, och valet sparas (6.1-F3 och 6.1-3). Det är ett undantag från att bolagets val följer med oförändrade. |
| 8 | Ändringar i `ci.yml` och `ci.test.ts` | Ja, i fyra PR:er (6.1-F5, 6.5-F1, 6.1-F4 och 6.7-F4), en i taget. |
| 9 | Nya rättigheter i databasen (6.3-F1) | Ja, med två granskare. |
| 10 | Livslängden på publika filer för en dealer med person | En timme, inte mätt. Talet skrivs i samtyckets text. |
| 11 | Grinden: dealerworkern i molnet, 25 till 85 USD i månaden (skattat) | Ägaren sa ja 1 januari (fråga 20), och dealerworkern körs i molnet sedan samma dag. Grinden är fortfarande stängd: den öppnas först när en påhittad person har raderats där. |
| 12 | Hand 3 och 4 | Målbildens förval gäller tills ägaren svarar (fråga 13). |
| 13 | Handmått ur två filmade förlagor | Ägarens fråga (fråga 19). Förval: de används, och byts utan ny kod om svaret är nej. |
| 14 | Vågen 0 | Väntar inte på etapp 4 och 5 och får börja nu: 18 PR:er, omkring 9 700 rader (skattat). De två som syns gick först och är inne: 6.8-1 (rörelseprovet, #1412) och 6.7-0 (den klickbara visningen av studion, #1391). |
| 15 | GPU-workern och läppsynkkedjan | Rörs inte av någon leverans i etapp 6, enligt ägarens ord 29 och 30 december. |
| 21 | Containern och minnesprovet (6.4-F4) | Är inte med i köns led (6.4-F1 till F3), eftersom datorn som bygger saknar ett containerprogram. **Avgjort 1 januari:** ett eget jobb i CI, `dealerworker`, bygger och provar containern. 6.4-F4 är inne (#1547). |

Nummer 16 till 20 står bara i [dorrar-6](etapp-6/dorrar-6.md), avsnitt 2.

Ägaren, 31 december 2026:

- **Kopplingsschemat behålls, navigeringen ritas nytt.** Det som var bra i gamla scoutgaming var kopplingarna till databaser, mejl och tjänster. Navigeringen för den som är inloggad, till exempel i gamla admin, var dålig och ska inte efterliknas. Det gamla repot är källa för data, regler och behörighet, aldrig förlaga för menyer och sidflöden (den sista meningen är ledarens tolkning).
- **Nya molnresurser får skapas** för databas, lagring och spelserver, i stället för att de gamla återanvänds. Ledaren säger till före, med kostnaden.
- **Fler spel:** Trettonkort och sten, sax, påse tas in som `spel/tretton` och `spel/sten` efter första handen. Båda är spelare mot spelare. Avräkningen mellan två spelare är ny pengalogik och får en egen plan med två granskare. `Speltyp` i `tjanster/spelserver/typer.ts` görs generell när den andra speltypen kommer.

Ledaren, 31 december, efter granskningen av spelservern. Två egna granskare och den automatiska läste hela tjänsten och hittade inget fel i pengar eller behörighet. Fyra fynd är kvar:

| Nr | Fynd | Allvar (1–5) | Avgörande |
|---:|---|---:|---|
| 1 | Tystnar nätet till databasen blir klockans varv aldrig klart, medan hälsan säger klar. Ingen runda avräknas förrän processen startas om. | 4 | Rättas före första utrullningen, i en egen PR. |
| 2 | Efter ett avbrott på över två minuter stänger första varvet fönstret och drar insatserna, och nästa märker alla som frånvarande. Handen spelas utan spelaren. Beloppen avräknas rätt. | 3 | Före riktiga spelare. Förslag: frånvaron hålls tillbaka i första varvet efter ett uppehåll och en kort frist efteråt, så att bara urvalet av händelser ändras. |
| 3 | Det finns inget tak för samtidiga kommandon per konto, och sexton konton kan fylla alla 128 platser för alla bolag. | 3 | Före riktiga spelare, tillsammans med taken 128 och 8. |
| 4 | När två servrar överlappar under en utrullning kan en spelare med två bord se ett gammalt saldo vid det ena. Inga pengar går fel. | 2 | Tas med det som planen för steg 7 lämnar till steg 8 ([plan-7](etapp-4/plan-7.md), avsnitt 9). |

Ledaren, 31 december, efter en utomstående granskning av hela repot (21 fynd och två beslut). Varje fynd prövades först med ett prov som faller. Bedömningen fynd för fynd står i [granskning-31-december](granskning-31-december/LAS-MIG.md).

| Nr | Avgörande | Skäl |
|---:|---|---|
| 5 | Fyndet om saldot vid ett annat bord (nr 4 ovan) är rättat i #1442 och väntar inte till steg 8. | Varvet ser redan vad en annan server har sparat, så det gick utan en ny databasfil. |
| 6 | Kvittot efter en runda bär spelarens händer och dealerns kort: `me.lastSettlement` har `hands` och `dealer` (#1441 kontraktet, #1444 koden). | Efter avräkningen är `round` null, och spelaren såg bara nettot. |
| 7 | Ingressen har ett lokalt läge, `lasLokalIngress` (#1445). Det väljs bara med `INGRESS_LAGE=lokalt`, nekas vid varje tecken på molnet och kräver en databas på den egna datorn. | Annars går webben, kanalen och spelservern inte att köra ihop lokalt. |
| 8 | 5.2 rad 3 är delad i 3a (logiken, #1439) och 3b (bordssidan och det som ritar). | Raden gick över planens gräns på 1 500 rader. |
| 9 | `kanAngra` i `me` väntar till 4b. Första handen visar *Ångra* när spelaren har en insats i fönstret, och servern nekar annars. | Det sparar en kontraktsändring på vägen till första handen. |
| 10 | Bryggan stänger en länk som inte svarar på ping (#1446). Prövat i produktionen 31 december: ett tyst bord höll i 85 sekunder, och kanalens pingar kom fram och besvarades. | Det är inte prövat i drift att lagren framför kanalen släpper igenom svaren. Gör de inte det stängs varje bord efter 50 sekunder. |
| 11 | Startscenen läggs i molnets databas av ett eget läge i dealerworkerns kommando för startinnehåll, utan filer (#1456): `--vard`, `--databas` och `--konto`. Kört mot molnet 31 december efter ägarens ja: rollen `studio` fick ett lösenord och kommandot lade in tio rader. | Demokommandot kräver scenen, och kommandot nekade förut varje annan värd än den egna datorn. |
| 12 | Det första kontots lösenord har minst 8 tecken, som annan personals (#1460). | Ägarens beslut 31 december: 16 tecken var för krångligt. Taken för inloggningsförsök gäller som förut. Ledarens råd: lösenordet byts före riktiga spelare. |

Ägaren och ledaren, 31 december på kvällen. Radgränsen är ägarens ord och ledarens tal, nummer 17 bygger på ägarens besked, och resten är ledarens avgöranden:

| Nr | Avgörande | Skäl |
|---:|---|---|
| 13 | **Radgränsen är inget tak längre.** Ägaren: gränsen 1 500 rader per PR får mjukas upp eller tas bort, och ledaren avgör. Riktmärket är 2 500 rader med prov. En leverans delas där det finns en naturlig skarv, inte för radantalets skull. Ett ändrat kontrakt går in före koden som använder det, och det som ändrar pengar, spelutfall eller behörighet hålls för sig och under 1 500 rader. Förplanernas mening om 1 500 rader per PR gäller inte längre. Körfilerna för etapp 5 och 6 säger detsamma från och med den här ändringen. Led som redan kör har kvar den gamla meningen. | Varje PR kostar ett intag, en CI-körning och en granskning, och delningar ger krockar mellan syskon-PR:er. Det som hålls under 1 500 rader ska granskarna hinna läsa helt. |
| 14 | **Samtyckets text (6.3-1) byggs som utkast.** Versionen börjar på `utkast-`, sidan säger att texten är ett utkast, och ett samtycke mot ett utkast räknas aldrig när en persons samtycke prövas. Ägaren läser texten när ledet är klart, och versionen byts i en liten PR. | Planen kräver ägarens godkännande av texten före leveransen. Så väntar inte bygget på det, och inget samtycke gäller före hans ja. |
| 15 | **Ett fynd ur granskningen av uppladdningen (6.3-F5, #1495) är rättat i 6.3-1 (#1505 och #1506):** en omärkt fil i en persons underlag lämnades ut efter att raderingen hade börjat. En dörr i `innehall/personer` säger filens personläge, och filreglerna i studion använder den. | Grinden för verkliga personers filer är stängd, så ingen sådan fil finns. |
| 16 | **Den automatiska granskarens fynd på #1500 är rättat (#1508 kontraktet, #1509 webben):** hade en dealer två tilldelade scener, och bara den senare klarade provet, valdes dealern bort på *Nytt spel* fast servern godtog scenen. | Rättningen krävde ett ändrat kontrakt i `innehall/scener`, som gick in först. |
| 17 | **Raderingen av en person byter namn och adress på varje spel som visar eller har visat personen,** hos alla bolag, alltid och utan kryssruta (databasfil `068`, #1519). Fråga 18 i målbilden är därmed avgjord, och undantaget för andra bolags spel är struket ur samtyckets text. | Ett bytt namn kostar lite, ett missat mycket. Rutan i studion får sin lista ur samma vy som raderingen läser, så den kan nämna precis de spel som byts. |
| 18 | **Kontakten i samtyckets text är en roll hos Scout,** aldrig en persons egen adress. Koden har en platshållare tills brevlådan finns, och ett prov fäller en godkänd text som har den kvar. Texten är nu `utkast-2` och är inte godkänd (se nummer 14). | Repot är publikt, och brevlådan finns inte än. |
| 19 | **Tiderna i samtyckets text är lästa:** publika filer som visar en person kan ligga kvar som kopia i upp till en timme (livslängden i `grund/filer/publikt.ts`), och namnet i upp till ett dygn i databasens historik. | Blir någon av tiderna längre ändras texten först. |
| 20 | **Den gamla speladressen spärras inte efter en radering.** Den raderas och blir ledig, och ett bolag kan skriva in den igen. | En spärr hade krävt att adressen, eller ett avtryck som går att gissa, sparades. |
| 21 | **En PR som ändrar en dörr mergas ensam.** De andra öppna får `main` inslagen och en ny CI innan de mergas. | #1517 och #1519 var gröna var för sig men gav tillsammans ett typfel på `main`, rättat i #1520. |

Ägaren, 1 januari 2027:

- **Ledaren gör det självklara i molnet utan att fråga, och säger till efteråt:** inställningar, utrullningar av det som ligger på `main` och prov mot det som är utrullat. Regeln står i [AGENTS.md](../AGENTS.md) (#1586).
- **Ledaren har befogenhet att göra all radering i etapp 7,** utan ja per resurs. Det ersätter orden *med hans ja per radering* längre upp och längre ned i det här dokumentet. GPU-kedjan är undantagen som förut.

Molnet, 31 december, efter ägarens ja: en ny databas (PostgreSQL 18, Frankfurt) med 19 databasfiler (`067`, `064`, `065` och `068` kördes på kvällen), spelservern som en egen tjänst hos Render, och fyra inställningar i webbens projekt. Lösenorden finns bara hos tjänsterna och krypterade hos ledaren. Kostnaden är omkring 26 USD i månaden (skattning). Spelservern rullades ut på nytt 31 december efter ägarens ja, på commiten efter #1450, och en gång till på kvällen på commiten för #1504. Samma dag städades molnet på ägarens uppdrag: 17 gamla inställningar togs bort ur webbens projekt, den gamla databasens koppling till projektet kopplades bort och tre oanvända hemligheter togs bort ur GitHub (se [driftregistret](drift.md)). Scouts första konto skapades 31 december med ägarens uppgifter, startscenen lades in efter hans ja och demospelet lades ut med samma steg som demokommandot. De tre kontona prövades mot produktionens inloggning, och lobbyn visar båda bolagen och borden. 1 januari kl. 01:02 kördes rättigheterna ur #1524: rollen `webb` får läsa fem kolumner till i `studio.motion_versions`.

Molnet, 1 januari på kvällen: Vercel har projekten `scoutgaming` (webben och realtidskanalen) och `scoutgaming-studio` (studion), som båda bygger `main`, och två nya fillager, ett privat och ett publikt. Render har `spelserver` och `dealerworker`, som båda rullades ut samma dag. Neon har projektet `scoutgaming-nystart`, där 23 databasfiler är körda. Det gamla är raderat, utom två pausade labbtjänster och GPU-kedjan. Rad för rad står det i [driftregistret](drift.md).

Öppna frågor till ägaren står i [målbilden](MALBILD.md), avsnitt 14, som äger listan. Ingen av dem stoppar arbetet, och förvalet byggs tills han svarar.

## Etapper

**0. Ren arbetsyta.** Klar. Den gamla lokala kopian är raderad, en färsk klon av `main` (`09a3002b`) ligger på samma plats och en provläst kopia ligger på en annan disk. Miljöfiler och annat som bara fanns lokalt ligger i kopians mapp `gamla-klonen-lokalt`.

**1. Inventering.** Körfilen startar 22 läsare, 6 granskare och ett sista led som letar luckor. De 18 områdena i scoutgaming täcker alla 2 764 spårade filer exakt en gång. Varje fil hamnar i en grupp med domen IN, RADERA eller OSAKER. Fyra kartor beskriver innehållet (dealrar, bord, bakgrunder), casinos frontend, resten av casino och games. Resultatet skrivs till `nystart/inventering/`, en JSON-fil per område. Ledaren räknar sedan om täckningen mot `git ls-files`.

Produktkraven ovan kom medan körfilen gick. Tre djupläsare (Opus, hög) startades därför vid sidan av och skriver `krav-*.md` i samma mapp: kedjan för dealrar i games, den grå studion i casino, och roller, publicering och ekonomi i scoutgaming.

Resultat, räknat med skript mot `09a3002b`:

| | IN | RADERA | OSAKER |
|---|---:|---:|---:|
| Läsarnas domar | 556 | 647 | 1 561 |
| Efter motgranskning | 590 | 978 | 1 196 |

- Alla 2 764 filer har exakt en dom. Domen per fil finns i historiken och är facit.
- Granskarna läste 250 stickprov. 78 av dem (31 %) höll inte, och 160 ändringsposter ändrade domen på 496 filer (18 %). Stickproven var riktade mot det som såg osäkert ut, men domar som ingen granskat ska läsas med det i minnet.
- IN betyder att beteendet ska överleva, inte att filen flyttas som den är. Av 219 IN-filer med kod och importer, prov borträknade, importerar 102 något som inte är IN.
- Cirka 700 av de osäkra är redan avgjorda av ägarens beslut på kvällen den 29 december (skattning). Resten hänger mest på ett val: egna spelversioner i databasen i stället för dagens frysta paket.
- Fyra filer binder ihop allt annat och skrivs på nytt i stället för att flyttas: `services/game/server.mjs`, `apps/admin/lib/studio-native-runtime.mjs`, `packages/studio-registry/server/repository.mjs` och `packages/operators/server/operator-store.mjs`.
- Spelkärnan, det delade bordets lagring, plånboken, spelarinloggningen och behörighetspolicyn har inga importer utanför IN och kan flyttas nästan ordagrant.
- [inventering/luckor.json](inventering/luckor.json) listar det som inte är läst, 30 motsägelser mellan domar, 29 beslut med förslag, 88 beteenden som måste överleva och 26 sökvägar och namn som molntjänsterna låser.
- Inte gjort i etapp 1: inga prov eller byggen är körda på `09a3002b`, och innehållet i Neon, Blob och Render är inte läst.

**2. Målbild.** Körfilen startar tre arkitekter som ritar var sitt mappträd ur olika utgångspunkter (produkten, driften, gränserna), fem läsare som skriver underlag (datamodell, TypeScript och CI, studions format, skyddsnät, frysning) och tre domare som poängsätter förslagen. Allt skrivs till `nystart/malbild/`. Ledaren väger sedan ihop det till `nystart/MALBILD.md`: trädet, gränsreglerna, kontrakten, datamodellen, kedjan, skyddsnätet, frysningen, flyttordningen och besluten. Därefter får varje osäker fil sin slutdom och varje IN-fil sin nya plats. Ägaren får trädet och reglerna att säga ja eller nej till.

Etapp 2b, slutdomarna: `importkoll.mjs` räknar vem som importerar vem och skriver läget per område till `nystart/slutdomar/lage/`. Körfilen startar sedan en agent per område, som ger varje osäker fil domen IN eller RADERA och säger hur varje IN-fil tas om hand (flytta, bind om eller skriv om), och en motläsare per område som försöker fälla domarna. Resultatet skrivs till `nystart/slutdomar/`.

Slutdomarna, räknade med skript:

| | IN | RADERA | OSAKER |
|---|---:|---:|---:|
| Efter motgranskningen i etapp 1 | 590 | 978 | 1 196 |
| Efter slutdomarna | 500 | 2 264 | 0 |

- Av de 500 som går in flyttas 84 nästan ordagrant, 263 binds om och 153 skrivs på nytt med den gamla filen som facit. 144 av de 500 är provfiler och 16 är fixturer till proven.
- 1 179 osäkra filer fick RADERA och 17 fick IN. 112 filer som stod som IN fick RADERA, de flesta för att deras uppgift hör till film, tal, solobordet eller paketkedjan. 5 gick från RADERA till IN.
- Motläsarna ändrade domen på 15 filer. Ledaren ändrade 3 till RADERA: de signerade kommandona från Admin till motorn ersätts av databasfunktioner. Ledaren bytte också sätt på 1 fil från flytta till bind om: revisionskedjan läser skons regler, som hör till spelet och inte till grunden.
- Importkontrollen efter slutdomarna: ingen fil med sättet flytta importerar en fil som raderas. 189 filer som ska in gör det (120 binds om, 69 skrivs om), i 667 importer mot 315 filer som raderas. 274 relativa importer gick inte att följa med maskin: 217 står i filer som raderas, 55 i filer som binds om och 2 i filer som skrivs om. De 57 löses när filen tas in.
- Lägesfilerna i `slutdomar/lage/` skrivs om varje gång importkontrollen körs. De visar därför läget efter slutdomarna, inte det läge som agenterna läste.

Etapp 2c, målbilden: ett eget arbetsflöde skrev [MALBILD.md](MALBILD.md). En skribent fick förslagen, underlagen, domarna och ledarens avgöranden, en läsare tog fram vad som ändrats i games ([malbild/games-delta.md](malbild/games-delta.md)), och fyra kritiker prövade utkastet mot koden, mot ägarens beslut, mot byggbarheten och mot underlagen (`malbild/kritik-*.md`). De lämnade 75 fynd, och 126 prövade påståenden höll. Skribenten förde in nästan alla, avvisade sex delar med skäl och lämnade femton punkter till ledaren, bland dem personnamnen, som ledaren rättade. Ledaren förde sedan in ägarens tre sista besked, de slutliga antalen och svaren på granskarens tre punkter.

- **Namn på verkliga personer** ur casino och games är bytta mot neutrala beteckningar i underlagen och i etapp 1:s filer.
- **Ledarens avgöranden** står i målbildens avsnitt 14, med vem som sa annat. Där målbilden och det här protokollet säger olika gäller målbilden.

En fristående granskning av etapp 2 (Opus, hög) lämnade 15 fynd: 4 fel, 6 luckor och 5 småsaker. Alla 15 är åtgärdade. De tyngsta var att svaret om raderingsdomarna lovade mer än som var gjort, att ingen lista sa var varje fil hamnar, och att två underlag sa emot beslutet om Scouts spelare.

Etapp 2d, raderingskontrollen och flyttlistan, kom ur de fynden:

- `sparkoll.mjs` räknar hur varje raderingsdom har prövats. Före etapp 2d var 780 av 2 264 prövade var för sig, och 1 484 vilade bara på ett gruppbeslut.
- Körfilen delade de 1 484 i 26 omgångar, och en agent per omgång öppnade varje fil. 22 raderingar fälldes. Två domare avgjorde dem: ingen fil ska in, 2 raderingar håller som de är, och 20 filer bar ett krav som inte fanns någon annanstans.
- De 20 kraven står i [slutdomar/KRAV.md](slutdomar/KRAV.md), med platsen där provet ska skrivas. Det som agenterna såg men som inte är krav finns i historiken.
- Tolv agenter skrev flyttlistan: ny plats, etapp och steg för var och en av de 500 filerna ([flyttlista/LISTA.md](flyttlista/LISTA.md)). `flyttkoll.mjs` kontrollerar att varje fil står exakt en gång, att platsen finns i trädet, att läsriktningen följer reglerna och att ingen fil tas in före det den läser.
- Kontrollen fann 59 importer som går åt fel håll på de nya platserna och 37 där ordningen är fel. Alla står i filer som binds om eller skrivs om, så importen byts när filen tas in. Ingen fil som flyttas oförändrad berörs.
- Agenternas 212 noter står i [flyttlista/NOTER.md](flyttlista/NOTER.md) och läses av den som tar in uppdragets filer.

Ledarens avgöranden efter flyttlistan:

| Fråga | Avgörande |
|---|---|
| `.gitguardian.yaml` står i stommens lista men har domen RADERA | Raderas. Filen är tom, och GitGuardian styrs i tjänsten. Den är struken ur listan. |
| `.githooks/pre-commit` står i stommens lista men har domen RADERA | Domen står. Stommen skriver en ny hook. |
| De 16 filer som flyttlistan lägger i etapp 3 | De är facit för stommens egna filer. Inget flyttas i etapp 3. |
| `apps/web/postcss.config.mjs` flyttas, men ny JavaScript är förbjuden | Filen blir `postcss.config.json` i etapp 5, steg 1. |
| Spelarens språk ligger i `play.players`, där webben inte får skriva | Språket flyttas till `accounts`, bredvid visningsnamnet. Saldot läses som förut ur `grund/planbok`. |
| Sidskyddet används av både webben och studion | Det läggs i `grund/konton`, och varje yta har sitt eget prov. |
| Ett eller två inloggningsformulär | Två formulär på samma sida. Bolagets formulär ger aldrig Scouts personal en session. |
| Undermapparna under `ytor/webb/app/chef` | `konton`, `bolag` och `drift`, samma namn i alla uppdrag. |
| RunPods mallar och GPU-platser saknas i underlagen till driftregistret | De skrivs in i `nystart/drift.md` ur `docs/operations/IMAGES.md` före raderingen (krav 10). |

**3. Ny stomme på `main`.** En PR ersätter trädet med stommen: nya regler, ny CI, verktyg och en enkel sida. Inget fryses, eftersom den gamla produkten redan är tömd. Ordningen för etapp 3 till 8 står i [målbilden](MALBILD.md), avsnitt 12.

**4. Kärnan in.** Spelmotorn flyttas in först, med sina beteendeprov: regler, slump, sko, utfall, konton, sessioner, plånbok och bolagsgränser. Klar 31 december (se Läge). Tabellen visar läget 30 december.

| Steg | Läge 30 december |
|---|---|
| 1, databasen | På `main` (#1344) |
| 2, slump och spelkärna | På `main` (#1352) |
| 7 del 0a, B och C, skelettet, signeringen och realtidskanalen | På `main` (#1349): `grund/ingress`, `tjanster/realtidskanal` och `verktyg/utrullning.ts` |
| 3, plånboken | På `main` (#1364) |
| 4, konton (del 0 och A till C) | På `main` (#1359) |
| 5, filerna (start, A och B) | På `main` (#1356) |
| Databasfil `003`, det låsta är fast | På `main` (#1361) |
| 4, bolagen (del D och E) | På `main` (#1369) |
| 5, publiceringen (del C till F) | På `main` (#1383) |
| 6, spelbordet | Byggs ovanpå publiceringen |

**5. Ytorna in.** Inloggning med rollval, entré, lobby och spelbord med casinos utseende, sedan spelbolagets yta och chefens översikt. En yta i taget, grupperad efter ansvar. Läge 1 januari, på kvällen: 65 av 67 PR:er på `main` (97 %). De 2 som är kvar står under Läge. Den nya entrén är startsidan i produktionen.

**6. Studion.** Utvecklarens yta byggs från games och casinos grå studio: input, GLB-docka, rigg, rörelser, val av bord och bakgrund, sparad konfiguration och publicering som spel. Läge 1 januari, på kvällen: 50 av 79 PR:er på `main` (63 %), uppräknade under Läge. Den klickbara visningen av studion (6.7-0) ligger ute på webben under `/visning/studio`, med två frågor till ägaren: Är ordningen rätt? Vad är för mycket? Förplanen är klar: [etapp-6/PLAN-6.md](etapp-6/PLAN-6.md), med anropen, databasfilerna och byggordningen i [etapp-6/dorrar-6.md](etapp-6/dorrar-6.md). Det finns fyra stopp som är hela i sig. Talen räknas från början av etappen, och raderna är skattade:

| Stopp | Vad ägaren kan göra | PR:er | Varav syns | Rader |
|---|---|---:|---:|---:|
| A. *Lägg ut* | Sätta ihop en scen, spara den och lägga ut den till Scout och bolagen | 5 | 2 | 3 950 |
| B. Minsta versionen | Också lämna in en färdig docka, välja, skriva direktiv och radera på kartan, ta bort en dealer och radera en person helt | 32 | 15 | 22 200 |
| C. Allt utan köp | Också beställa klipp och varianter, ladda upp film, finlira och bygga en dealer | 72 | 40 | 45 520 |
| D. Allt | Också köpa bilder, yta och film | 79 | 44 | 49 560 |

- **B saknar tre saker som ägaren har bett om:** beställa ett klipp, varianter och bygga en dealer. De byggs direkt efter B och stryks bara av ägaren. En dealer på film kommer i stopp C.
- **Vågen 0 är inne, alla 18 PR:er, och stopp A är nått** (#1560). Av stopp B är 28 av 32 inne. Kvar är 6.2-2, 6.2-4, 6.2-5 och sist 6.1-F4, klickprovet av hela vägen.
- **Införandet av games och casino har en egen plan:** [inforandet/PLAN.md](inforandet/PLAN.md). Den säger vem som äger vad i de tre repona, hur en tagg tas in och i vilken ordning stegen går. Stegen i kärnan har ingen rad i etappens räkning.

**7. Drift.** De gamla tjänsterna, lagren och hemligheterna raderas (GPU-workern och nycklarna till RunPod står kvar tills vidare), en återställning av databasen provas och en hand spelas online. Steget *databasen döps om* är struket: produkten fick 31 december en ny databas som redan heter `scoutgaming`, och den gamla är raderad. Läge 1 januari: det gamla är raderat utom de tre första raderna här.

**När etappen räknas:** när de två labbtjänsterna är borta och de fyra raderna i koden är inne: driftkontrollen, baslinjen, de tre fynden om webben och verktyget för ögonblicksbilder. Till dess är den 0 %. Mejlets gamla avsändarnamn, som kan tas bort, och leverantörernas nycklar, som väntar på ägaren, hindrar inte etappen. Avgjort av ledaren 1 januari.

Kvar i etapp 7:

| Vad | Läge |
|---|---|
| `croupier-lab-director` och `croupier-lab-openclaw` hos Render raderas, som sista steg | Pausade. Diskarna är inte lästa och går inte att få tillbaka. Ägaren vet det |
| Mejlets gamla avsändarnamn tas bort ur Vercel | Kan tas bort: avsändaren är satt under `MEJL_AVSANDARE`. Nyckelns gamla namn står kvar, för webben läser nyckeln under det: värdet går inte att läsa ut och namnet inte att byta. Nyckeln är ägarens |
| Nycklarna hos OpenAI, ElevenLabs, Cartesia och Runway återkallas ([driftregistret](drift.md), Övriga) | Inte återkallade. Om andra projekt använder dem är inte prövat |
| Driftkontrollen: `kontrolleraBocker` körs mot den riktiga databasen, som en del av raden *Drift* ([plan-5-3](etapp-5/plan-5-3.md)) | Koden är inne. Spelservern prövar alla spelare en gång i timmen, och chefens driftrad visar utfallet. Kvar: ledaren rullar ut spelservern. Till dess står det på driftraden att det inte går att se om bokföringen stämmer |
| Baslinjen, `001-baslinje.sql`, fryses ([LAS-MIG](../grund/databas/LAS-MIG.md)) | Gjort i #1608 |
| Tre fynd om webben ur #1388: lobbyn loggar inte en saknad inställning, bolagens adresser frågar databasen utan mellanlagring, och `/lobby` svarar 200 när den inte går att läsa | Gjorda i #1610. Lobbyn läser databasen vid varje besök: bara *Skapa konto* mellanlagrar, och bara ett öppet bolag |
| Verktyget för ögonblicksbilder av databasen och avsnittet om återställning ([flyttlistan](flyttlista/LISTA.md), etapp 7) | Gjorda i #1608. Ledaren har tagit de första bilderna av produktens databas |

**8. Slutstädning.** `nystart/` raderas. Reglerna och dokumenten får sin slutliga form.

Ledarens avgöranden 29 december, kväll (etapp 3 och 4 överlappar):

| Sak | Avgörande |
|---|---|
| Väntan mellan etapper | Nästa etapp byggs på en ögonblicksbild av den förra medan den granskas, i egna arbetskopior, och läggs om på den slutliga commiten före sin PR. Bara mergen till `main` går i tur och ordning. |
| Etapp 4, vad som går samtidigt | Steg 1 (databas) och steg 2 (slump och spelkärna) byggs samtidigt. Steg 3 till 7 planeras samtidigt och får en gemensam överenskommelse om paketens dörrar, så att steg 3, 4 och 5 kan byggas samtidigt när steg 1 finns. |
| Migreringarnas nummer | Baslinjen (steg 1) har 001 till 009 och innehåller hela schemat. Steg 3 har 010 till 019, steg 4 020 till 029, steg 5 030 till 039, steg 6 040 till 049. Steg 7 lägger inga filer, så 050 till 059 används inte, och etapp 5 börjar på 060. Kommandot kräver inte obrutna nummer. |
| Beroenden i etapp 4 | Ett steg får lägga till de beroenden som målbilden ger steget (till exempel `pg`, PGlite och PostgreSQL 18 för proven i steg 1) i stegets egen PR. Regeln om en egen PR per nytt beroende gäller efter etapp 4. |
| Scenytan | Underlaget ligger i [malbild/scenytan.md](malbild/scenytan.md). Mappen `innehall/filmklipp`, de fyra nya tabellerna, ändringarna i `dealers`, `backgrounds`, `scene_versions` och `table_designs` och förbudet per klient förs in i trädet, datamodellen och `granser.json` i början av etapp 5. Baslinjen får skrivas om till dess, eftersom den fryses först i etapp 7. Etapp 4 steg 6 tar händelserna för delning, titt, dubbling och försäkring och handens nummer. Telefonprovet av film görs före all annan filmkod. |
| Stommen i två PR:er | Den första PR:en är stommen så som hopsättningen lämnade den, grön i hela kontrollen och provad på Vercel. Granskningens 51 fynd rättas i PR:en direkt efter. Då syns bytet på `main` utan att vänta på rättningen, och den andra PR:en blir samtidigt första provet av den nya grenvakten, som bara kan köras från `main`. Fynden står i `stomme/granskning-*.json`. Inget av dem rör sidan som rullas ut. |
| Det första Scout-kontot | Skapas av en databasfunktion i `grund/databas/schema` som `installera.ts` anropar en enda gång. Den är det fjärde undantaget från rollerna i målbildens avsnitt 7. |
| Ren kod får en egen typprofil | Den läggs i samma PR som första filen i `spel/*/karna` (etapp 4 steg 2): `lib` es2024, tom `types` och en liten typfil för det kärnan får använda. Stommen kunde inte bära den, eftersom en profil utan filer nekas. |
| `proxy.ts` i en Next-app | Får skicka vidare och omdirigera men aldrig svara själv. Kontrollen läggs till med den första `proxy.ts` i etapp 5. |
| Skydd mot uppsåt | Checkarna skyddar mot misstag. Fyra konton utöver ägarens har skrivrätt och kan skapa en check med samma namn. Ledaren har föreslagit ägaren en regelsamling där bara ägaren får uppdatera `main`; tills ägaren svarat ändras ingenting. |
| Grenvakten | GitHub spärrar sedan 29 december `pull_request_target` i publika repon. Ägaren sa ja samma kväll, och en Actions-policy tillåter nu händelsen för just filen `.github/workflows/foreign-branch-guard.yml`. Byter filen namn måste policyn följa med, annars startar inte checken `Foreign branch guard` och ingen PR går in i `main`. Policyn står i [driftregistret](drift.md). |

Ledarens avgöranden 29 december, natt (etapp 4 och 5 överlappar):

| Sak | Avgörande |
|---|---|
| Planerna för etapp 4 och 5 | Slutversionerna ligger i [etapp-4/](etapp-4/PLAN.md) och [etapp-5/](etapp-5/PLAN-5.md). Paketens dörrar står i [etapp-4/dorrar.md](etapp-4/dorrar.md) och [etapp-5/dorrar-5.md](etapp-5/dorrar-5.md), och de gäller före förplanerna. Varje stegs och leverans kvitton hamnar i samma mappar. |
| Kvitton och äldre underlag | Kvitton i JSON för klara leveranser är borttagna ur Git, liksom underlaget från etapp 1 till 3 med dess körfiler och räkneskript. Planerna står kvar, och underlaget finns i historiken. |
| Etapp 5 väntar inte på etapp 4 | Ytorna byggs i led med `korfiler/etapp-5-led.mjs`: leveranser som bygger på varandra går i samma arbetskopia, en commit per leverans. Ledaren pushar varje commit som egen gren och öppnar en PR per commit. Först går det som inte behöver kärnan: 5.0 (beroenden, utseendet med entrén, visningen) och 5.1 (beroenden, `prov/klick`, gränserna, måtten, sedan bordet, figurmodellen, bakningen, dealern och korten). |
| Etapp 4, ordningen in i `main` | 1, 2, 3, 4 konton, 5 filer, 4 bolag, 5 publicering, 6, 7, 8. Steg 7 går in i flera delar: del 0a, B och C (skelettet, signeringen i `grund/ingress` och realtidskanalen) direkt efter steg 1, eftersom inloggningen i etapp 5 behöver signeringen. Körningen heter `steg-7-a` i kvittomappen. |
| Ändringar tillbaka i steg 1 och 2 | Förplanen kräver femton ändringar i steg 1 och fyra i steg 2 ([dorrar.md](etapp-4/dorrar.md), avsnitt 6). De förs in med `korfiler/etapp-4-in.mjs` efter hopsättningen och före granskningen, så att granskarna läser det som går in och steg 3, 4 och 5 kan grenas från det. |
| Skobeviset | Öppnas också för bolaget, som målbilden säger: ytan `operator` i kanalens krav läggs i etapp 5 (5.3 PR 7), med ett prov att ett annat bolags bord nekas. Planen för 5.3 och dörrarna är rättade efter det. |
| Påfyllningen av demokronor | Etapp 4 behåller dagens regel. En gräns på antalet tas upp med ägaren när bordet går att spela. |
| `ws` | Gick in i en egen liten PR (#1346) före realtidskanalen (steg 7 del C), enligt regeln om nya beroenden. Versionen är 8.23.4 i stället för planens 8.22.0, som har en känd sårbarhet. |
| Casino och games under bygget | Agenterna läser bara frysta kopior utanför repot: casino på commit `27cce132d` och games på `4819a13` (det som är spårat i Git; `material/` läses ur den återlästa kopian på `ef1210e`). Ägaren arbetar vidare i de levande mapparna, och det nyare tas in som egna uppdrag. |
| Film med mask | Sidoprovet på dator och på en iPhone säger att formatet håller: bilden blir genomskinlig, filmen startar själv och skarven mellan två klipp är 42 ms på dator och 100 ms på telefonen. Rapporterna ligger i [etapp-5/sidoprov/](etapp-5/sidoprov/telefon-resultat.md). Kvar att mäta: de två mindre formaten, 3D-proven och en enkel Android. |
| Namn ur games | 148 av de 215 spårens id:n bär ett personnamn (8 av de 72 klippen i nivå 1), eftersom spåren är lyfta från en filmad dealer. Namn finns också i spårfilnamn, som fält i en källfil och i kommentarer i tre till. Allt tvättas till neutrala beteckningar vid intaget, namnprovet gäller också bakade filer, och ursprunget behålls i tre led. |

Ledarens avgöranden 30 december (underlagen före etapp 6 är införda, och ägaren har svarat på sju frågor):

| Sak | Avgörande |
|---|---|
| Klippmetoden | Klar och införd som [malbild/klippmetoden.md](malbild/klippmetoden.md). Nivå 1 till 3 i games är grunden. Dockan spelar varje rörelse i 3D först. Tre bilder av personen ger tretton ankarbilder. Hela sekvenser filmas och kapas vid ankarna. Första kortet per plats filmas, och kort 2 till 7 räknas fram. Delning filmas för sig. Vägen hem till skon saknas i nivåerna och läggs till. |
| Regeln för kort 2 till 7 | `harled.ts`, med båda vägarna hem, är leveransen 5.1 F13: efter F9, bredvid F5 och före F10. 5.1 PR 5c beror på den. Omkring 250 rader (skattning). |
| Inga fasta antal | Nivå 1 till 3 i games är grunden. Fler nivåer och klipp är öppet och ägarens att se över. Planer och prov räknar mot listan som tas in från games som data, inte mot ett utskrivet tal. Där en plan säger 69 handlingar, 72 klippkort, 183 klipp eller 124 kortplatser gäller talet games vid frysningen och räknas om vid nästa intag. |
| Stadiet TILLBAKA | Stadiet och klipp som slutar vid kortet står kvar tills ägaren har svarat. Att stryka dem ändrar hans beslut 2 december. Frågan står i målbildens avsnitt 14. |
| Överlapp | Inget krav. Förslaget om högst 25 sekunder för ett fullt bord gäller dealrar med överlapp. Utan överlapp tar ett fullt bord omkring 34 sekunder (räknat). |
| Köpt, genererad film | En metod bland andra. Fälten för metod läggs in nu. Varje köp kräver ägarens ja när det är dags, med skattad kostnad. Skarvprovet, T1 och T2, är det första som köps: omkring 508 krediter i 1080p (skattning). Resten köps efter det, sist i etapp 6 (6.8), efter samtycke och full radering. |
| Prov före första köpet | Samma giv provas på person A:s docka i gammal och ny version av games, lokalt och utan kostnad. Provet står först i 6.8, utan eget nummer. |
| `kortfoljd.ts` | Följer med från casino, eftersom 6.5 behöver den för att räkna fram kort 2 till 7 ur film. |
| Inte läst i metoden | De fyra saker metoden märker som inte lästa står kvar som inte lästa: delning, hand 2 kort 2 och nivå 3:s gester i köpt film, och insamling av delade händer i games. |
| Skrivsättet för klipp | `<STADIUM> <ingångsankare>-<placering>-<utgångsankare>[-<ord>]`. Grundklipp: `GIV A2.3-P2H1C1-A2.3`. Variant: `GIV A2.3-P2H1C1-A2.3-tappa-kort`. Snabbspåret: `GIV A2M-P2H1C1-A2M`. Utan slutord är klippet grundklippet. Ordet är små bokstäver a–z, siffror och bindestreck, utan å, ä och ö. Strängen räknas ur klippets fält och skrivs aldrig för hand. Den är ett namn för människor, inte en nyckel. Klippmetodens uppdelning står kvar: formen med A2.3 är grundformen, och formen med A2M är snabbspåret med överlapp. |
| Regissören utifrån (Sprites 2 eller OpenClaw) | En dörr, "regissör utifrån". Den som sitter bakom dörren är dealerns personlighet i chatten: den minns spelare, ser det dörren visar (spelarens visningsnamn, saldo och bordets läge så som spelarna ser det), väljer ibland variant av ett klipp och väljer repliker. Den väljer bara bland varianterna och replikerna i den låsta scenversionen. Den påverkar aldrig utfall eller saldo och ser aldrig skon. En regissör som saknas eller är långsam försenar aldrig rundan: förvalet är en slumpad variant. I etapp 5 byggs bara sömmen: valet av variant är en funktion med slumpen som förval. Dörren och minnet byggs efter etapp 6, och då avgörs vilken tjänst som sitter bakom. |
| Sprites 2 bakom dörren (2 januari) | Ägarens besked: Sprites 2 sitter bakom dörren, och äger mer själv. Tjänsten heter Sprites och bor i en enda mapp, `tjanster/sprites`, med undermapparna `chatt`, `tal`, `mun`, `klipp` och `minne`. Den äger sitt eget på maskinens disk, också en egen bank av talklipp, och får säga egna meningar och spela egna talklipp i vilan, som ett lager ovanpå den låsta scenversionen. Bara spelservern frågar den, och den når aldrig databasen. I grundstrukturen bär frågan varken namn eller saldo; ägaren avgör om dörren ska visa mer. Raden ovan gäller i övrigt. |
| Scen och bolag i bygget | De sex reglerna står under Beslut. Scenversionens kolumn för ljus är borttagen ur baslinjen. Chefens lista över tilldelningar visar, tar bort och har *Lägg till* tills studions steg 5 finns (etapp 6). Chefens vy behåller därför rätten `scen.tilldela`, som också återkallandet använder; utvecklarens vy har den för *Lägg ut*. `tilldelaScen` med flera bolag låser i id-ordning och skriver en journalrad per bolag, och ett fel för ett bolag fäller hela anropet. Spelarens val av bakgrund och bord är 5.2 PR 6b, omkring 350 rader med prov (skattning), utan ny tabell. |
| Bolagets val i bygget (regel 3) | `publish.game_versions` får två kolumner som får vara tomma, `background_id` och `table_design_id`. Tomt betyder scenens egen. `scene_id` och `scene_version` står kvar och bär dealern, rörelseschemat och placeringen. Inga nya tabeller. Kolumnerna kommer i databasfil `032` och hör till steg 5 del D (Publicera). Dörren som publicerar prövar att bakgrunden och bordet finns i en scen som bolaget är tilldelat och som inte är återkallad, med samma villkor för bordets form som regel 5 har. Ett nytt val av en dealer, en bakgrund eller ett bord som bara finns i återkallade scener nekas, men ett spel som redan använder dem behåller dem och får nya versioner. En läsning räknar upp dealers, bakgrunder och bord ur bolagets tilldelade scener. Den läggs bredvid `lasPublikScen` i `innehall/scener/lagring.ts` (5.1 F7) och tjänar både *Nytt spel* (5.3) och spelets meny (5.2 PR 6b). I etapp 5 visar *Nytt spel* tre rader med bilder: dealer, bakgrund och bord. Ledet 5.0 (6a, F2 och 6b) byggs med att bolaget väljer en scen, och en liten uppföljning efter ledet gör de tre raderna. |
| Regel 4 i bygget | När en scen får en ny version (*Lägg ut* igen) skriver samma transaktion en ny spelversion för varje spel som använder scenen: en kopia av spelets nuvarande version med den nya scenversionen. Bolagets egna val (bakgrund, bord, namn, språk och gränser) följer med oförändrade. *(Undantag 30 december: kräver en ny film en annan form på bordet byts bolagets bord till scenens, se Beslut om förplanen, nummer 7.)* Spelversionen är fortfarande fryst och pekar på en exakt scenversion, så invariant 8 i datamodellen och raden `game_versions` ändras inte, och det går alltid att se vilken scenversion en runda spelades med. Bordet byter vid nästa runda, som för varje ny spelversion (provet N20 i steg 6), och varje spel får en journalrad. Det byggs i etapp 6 tillsammans med *Lägg ut*, omkring 80 rader med prov (skattning). *(Förplanen räknar mer: 6.1-F3 är 850 rader (skattat). Den ändrar publiceringens dörr och lägger till en kolumn, se Beslut om förplanen, nummer 1 och 7.)* Inga dörrar i etapp 4 ändras, och frågan i [etapp-4/dorrar.md](etapp-4/dorrar.md) avsnitt 2.9 är därmed avgjord. |
| Det låsta är fast | Det en låst scenversion pekar på är fast, också raderna i dess rörelseschema och i dess bakning. Databasfil `003` (egen PR) nekar en ny rad i ett schema eller en bakning som en scenversion redan pekar på. Scheman får ändå växa: den som vill lägga till rörelser eller klipp, eller baka fler rörelser, får en ny version av schemat eller bakningen och en ny scenversion. *Lägg ut* gör det av sig självt, ingen ser versionerna (regel 6), och spelen följer med vid nästa runda (regel 4). Samma sak gäller film: en låst scenversion pekar på en fast uppsättning klipp, och ett nytt klipp eller en ny variant ger en ny version under huven. Det är ett krav på databasfil `060` (5.1 F6). Ett klipp som en låst scenversion använder raderas inte. Det dras tillbaka: det väljs inte längre i nya versioner, och filen tas bort först när inget spel använder en scenversion som pekar på det. Varianter som slumpas eller väljs av regissören väljs bland den låsta versionens klipp. |
| Godkänner Scout ett bolags spel innan det syns? | Nej. Bolaget publicerar direkt, och Scout kan pausa (`paused_by`). Ledarens förval; ägaren kan ändra. |
| Filer och rättigheter i kärnan | `spelserver` har ingen rätt på `publish.game_addresses`: rollfilen och matrisen på `main` ger den inte, och `roller-matris.test.ts` låser det. Läser spelservern adressen i steg 6 läggs rätten till, med skälet i matrisen. Fixturens två stillbilder ligger i det publika lagret. `registreraFil` nekar en persons fil i det publika lagret. |
| Handprofilen saknas | Saknas handprofilen (5.1 PR 7) får dockan visas stilla men inte dela, och scenen går inte att låsa. Beskedet säger vad som saknas. |
| Frågor som bara fanns i underlagen | De fem avgörs som ledarens förval och står i tabellen Ledarens förval i målbildens avsnitt 14. De blir inga nya frågor till ägaren. |
| Etapp 5 i tal | 67 PR:er: 40 syns och 27 är förarbeten. Omkring 47 300 rader med prov (skattning, utan F14b och F15b; 46 900 före beställningen från etapp 6). Rörelsepaketet lade till åtta förarbeten i 5.1 (F14b och F15b sist) och delade 5.1 PR 4 i 4a (paketfilmen på provsidan) och 4b. Byggspärren ligger på 5.2 PR 4a och gäller spelserverns två inställningar. Ordet *version* läggs i listan över ord som inte får synas i 5.0 PR 2. |
| GPU-kedjan | Står kvar: paketet, alla GPU-platser, mallarna och nycklarna. Det gäller också platsen som munrörelserna provas på. Inget raderas utan ägarens nya ord. Flyttlistans rader som stryker GPU-platser och jobbtyper i etapp 6 väntar på ägarens ord. Ägaren sa 30 december att nedstängningen av det som talet använder är pausad tills han säger till. Pausen gäller bara den kedjan: resten av etapp 7 går enligt plan, med hans ja per radering. |
| Rörelsepaketet | Ägaren lämnade 30 december nivå 1 till 3 som ett paket ur games: filmer, skarvposer och rörelsespår. Det tas in med ett kommando i `innehall/rorelser`, och i Git ligger bara en lista och ett kvitto. Inget antal står i kod eller prov, nyckeln är filens avtryck, och inga id:n, filnamn eller fri text ur paketet skrivs i Git eller i en utskrift. Underlaget är [etapp-5/rorelsepaketet.md](etapp-5/rorelsepaketet.md). Fyra frågor till ägaren står i målbildens avsnitt 14 (11 till 14), alla med förval. |
| Paket med React | Får egna typinställningar (`tsconfig.json` och skriptet `typer`) och står i rotens `exclude`. `visning/utseende` är mönstret. |
| Commit-hooken | Kringgås aldrig, inte heller genom en annan `hooksPath`. Ledarens egen miss, redovisad för ägaren: en lokal commit gjordes en gång med en annan `hooksPath`. Hookens alla steg kördes på commiten före push och var gröna. |

## Så körs körfilerna

```
Workflow({
  scriptPath: "<arbetskopia>/nystart/korfiler/<fil>",
  args: { ... }
})
```

| Körfil | Gör | Argument |
|---|---|---|
| `etapp-4-steg.mjs` | ett steg i etapp 4 i en egen arbetskopia: plan, paketskelett, en byggare per del, hopsättning med mutationsprov, granskning och rättning. Utan `granskare` körs en enda granskare, `en` | `rot`, `gren`, `nystart`, `facit`, `sha`, `steg`, `namn`, `ledarord`, `underlag`, `del` (när ett steg går in i flera delar), `granskare` (lista av `beteende`, `granser`, `kod` och `en`; `en` är en enda granskare som tar alla tre uppdragen, gränserna först, och bara rapporterar fynd med allvar 3 eller högre; pengar och behörighet får två, `['granser', 'beteende']`; en tom lista eller ett okänt id stoppar körningen innan något byggs) |
| `etapp-5-led.mjs` | ett led av leveranser ur en förplan i etapp 5, en i taget i samma arbetskopia: plan, en byggare per del, hopsättning med skärmbilder, granskning, rättning och en lokal commit per leverans. Utan `granskare` körs en enda granskare, `en`; en liten leverans har alltid sin enda, `allt`. Ledaren pushar varje commit som egen gren och öppnar en PR per commit | `rot`, `gren`, `nystart`, `underlag`, `e4`, `casino`, `games`, `facit`, `sha`, `plan`, `port`, `led` (lista med `id`, `namn`, `liten`, `syns`, `extra_hog`, `ord` och `granskare`: en lista av `agaren` (bara när leveransen syns), `granser`, `kod` och `en`, där `en` tar alla uppdragen, gränserna först, och bara rapporterar fynd med allvar 3 eller högre; pengar och behörighet får två, `['granser', 'kod']`; en tom lista, ett okänt id eller en lista som inte ger någon granskare stoppar körningen innan något byggs), `ledarord`, `namnkoll` (ledarens lokala kontroll av namn och sökvägar, utanför repot) |
| `etapp-6-led.mjs` | samma led för studion, etapp 6: leveranserna står i förplanens avsnitt 7 och bär planens egna id:n (till exempel `6.8-1`), `dorrar-6.md` går före förplanen, och kvittona hamnar i `nystart/etapp-6/<plan>/<leverans>/` | som `etapp-5-led.mjs`, och därtill `e5` (mappen med etapp 5:s `dorrar-5.md`); `plan` är till exempel `6-3` |

Körfilerna för etapp 1 till 3, förplanerna och underlagen togs bort ur Git 31 december (#1478), tillsammans med räkneskripten. De finns i historiken.

Sökvägarna är absoluta och gäller den dator som kör. Agenterna läser huvudcheckouten eller den frysta commiten och skriver resultatet till arbetskopian som leveransen committas från. Arbetskopian ligger utanför projektmappen. Körfilen kan inte läsa filer själv, så listor skickas in som argument. Kvittona i JSON går inte in i Git: ledaren sparar dem utanför repot, och bara leveransens `plan.md` följer med in.

## Logg

- 29 dec 2026: Etapp 0 klar. Lokalt fanns inga opushade commits och inga stashar. En worktree och två gamla överlämningar från november försvann med den gamla kopian; grenen bakom worktreen ligger kvar på GitHub som PR #1319.
- 29 dec 2026: Etapp 1 startad med körfilen.
- 29 dec 2026: Sessionen startades om mitt i körningen. Körfilen återupptogs med samma körnings-id; 15 färdiga områden låg kvar i cachen och 7 kördes om. De tre djupläsarna återupptogs och skrev sina `krav-*.md`.
- 29 dec 2026: Alla 22 läsare klara. Ledarens egen räkning mot `git ls-tree` på `09a3002b`: 2 764 av 2 764 filer i exakt en grupp, inga dubbletter, inga okända sökvägar. Domar före motgranskning: IN 556, RADERA 647, OSAKER 1 561.
- 29 dec 2026: Ägaren sa ja till ledarens fyra val och lade till uppdelningen per spel och per innehållsslag (se Beslut).
- 29 dec 2026: Etapp 1 klar. 29 agenter, 0 fel. Sex granskare läste 250 stickprov och ändrade domen på 496 filer; två granskare var oense om en fil, som står kvar som OSAKER. En fristående granskning av PR:en räknade om alla domar med eget skript och fick samma svar. Mappen `material` i games (26 GB utanför Git, enda källan till rörelser och dockor) finns i ägarens säkerhetskopia från samma dag.
- 29 dec 2026: Etapp 1 mergad till `main` som PR #1335 (`84e9bc44f`). Ägaren lade till att nästan alla prov och hela CI görs om.
- 29 dec 2026: Etapp 2 startad med körfilen: 3 arkitekter, 5 underlag och 3 domare, 11 agenter.
- 29 dec 2026: Ägaren svarade på de fem frågorna (se Beslut). `scoutgaming-studio-worker` på Render har nu automatiskt bygge av (`autoDeploy=no`, läst tillbaka). Tjänsten var redan pausad, liksom `scoutgaming-preview-engine`; inga betalda studiojobb kan alltså köra i dag.
- 29 dec 2026: `main` har varit röd i CI vid varje push sedan 18 november (#1330): dokumentkontrollen pekar på en rad i `tools/ci-changes.mjs` som inte finns kvar. Lagas inte, eftersom kontrollen raderas i etapp 3. Vercels bygge är grönt.
- 29 dec 2026: Etapp 2, första delen klar: 11 agenter, 0 fel. Domarna gav förslaget driften 67 poäng, produkten 62 och gränserna 56; två av tre röstade på driften, den tredje på produktens skal med driftens lösningar.
- 29 dec 2026: Importkontrollen körd mot domarna: 663 importer går från en IN-fil till en fil som inte är IN, och 97 filer med domen RADERA läses av minst en IN-fil. Slutdomarna startade med 18 områden och 18 motläsare.
- 29 dec 2026: Neon och Blob tömda efter ägarens ja, se [tomning.md](tomning.md). Spelmotorn `croupier-v3` pausad på Render.
- 29 dec 2026: Målbilden skrivs av ett eget arbetsflöde: en skribent med ledarens avgöranden, en läsare som tar fram vad som ändrats i games, fyra kritiker och en slutversion. Två prov körs vid sidan av: facit (dagens skyddsprov körda på `09a3002b` i arbetskopian `scoutgaming-arbete/facit-09a3002b`, resultat i `nystart/facit/`) och telefonprovet (en lätt, bakad docka mätt i en telefons webbläsare, rapport i `nystart/malbild/telefonprov.md`).
- 29 dec 2026: Etapp 2b klar: 36 agenter, 0 fel. Slutdomar IN 503, RADERA 2 261, OSAKER 0. Ägaren svarade på två frågor ur slutdomarna och bestämde att games hämtas ur säkerhetskopian (se Beslut).
- 29 dec 2026: Målbilden skriven. Arbetsflödet körde 7 agenter utan fel: utkast, läsning av games, fyra kritiker och en slutversion. Ledaren läste hela målbilden, förde in ägarens besked (Scouts spelare vid andra bolags bord, bara ägaren ändrar `main`, games ur säkerhetskopian) och räknade om domarna: IN 500, RADERA 2 264.
- 29 dec 2026: Games-agenten meddelade genom ägaren att `c639131` är pushad och att ännu en ändring ligger lokalt. Målbilden står kvar vid säkerhetskopian (`ef1210e`); det nyare tas in som egna uppdrag.
- 29 dec 2026: De två sidoproven klara. Facit: 200 provfiler körda på `09a3002b`, alla gröna, 82 körningar med fasta frön identiska två gånger; ett fall som CI alltid hoppar över är rött (en stängd spelare som inte ska kunna öppnas igen har aldrig provats). Resultat och skript i [facit/](facit/LAS-MIG.md). Telefonprovet: 60 bilder per sekund med processorn strypt sex gånger och 2,1 MB hämtning, men grafikkortet ströps inte och en riktig telefon är omätt ([malbild/telefonprov.md](malbild/telefonprov.md)).
- 29 dec 2026: En fristående granskning av etapp 2 gav 15 fynd, alla åtgärdade. Körfilerna för etapp 1 till 2d ligger nu i `korfiler/`.
- 29 dec 2026: Etapp 2d klar: 40 agenter, 0 fel. 1 484 raderingsdomar öppnade, 22 fällda, 0 filer tillbaka och 20 krav sparade. Flyttlistan täcker alla 500 filer. Slutliga tal: IN 500 (flytta 84, bind om 263, skriv om 153), RADERA 2 264. Etapp 2 står på 95 % och väntar på ägarens ja.
- 29 dec 2026: Ägaren sa ja till trädet och de tio reglerna, och beskrev ytan som binder ihop studion med scenen (se Beslut). Etapp 2 är klar, 23 % totalt. Etapp 3 startad med körfilen `korfiler/etapp-3-stommen.mjs` i arbetskopian `scoutgaming-arbete/nystart-etapp-3`, där allt gammalt utom `nystart/` är borttaget.
- 29 dec 2026: Ägaren bekräftade tolkningen av scenytan och lade till: den publicerade scenversionen avgör film eller GLB, rörelsernas ursprung sparas i tre led, historiken skrivs inte om, tre kvalitetskrav och ett isolerat prov på Vercel före stommens merge (se Beslut).
- 29 dec 2026: Underlaget om scenytan klart (9 agenter, 54 fynd från tre kritiker, inget avvisat i sin helhet) och infört som [malbild/scenytan.md](malbild/scenytan.md).
- 29 dec 2026: Stommens hopsättning grön. Granskaren av CI fann att GitHub spärrar `pull_request_target` i publika repon; ledaren bekräftade det på körningens sida och bad ägaren om en Actions-policy.
- 29 dec 2026: Etapp 4 startad i förväg på en ögonblicksbild av stommen: steg 1 och 2 byggs i var sin arbetskopia med `korfiler/etapp-4-steg.mjs`, och steg 3 till 7 planeras med `korfiler/etapp-4-dorrar.mjs`.
- 29 dec 2026: Ägaren sa ja till Actions-policyn; den är inlagd och grenvakten startar igen. Det isolerade provet på Vercel är gjort: ett förhandsbygge av stommen i projektet `scoutgaming` byggde båda tjänsterna, sidan svarade och `/shared-room/halsa` gav 200. Den publika adressen rördes inte.
- 29 dec 2026: Två sidoprov före etapp 5 startade (`korfiler/sidoprov-etapp-5.mjs`) och förplanen för ytorna (`korfiler/etapp-5-forplan.mjs`). Sex arbetsflöden går samtidigt: stommens rättning, etapp 4 steg 1 och 2, förplanen för steg 3 till 7, sidoproven och förplanen för etapp 5.
- 29 dec 2026: Stommen delad i två PR:er, så att `main` byts utan att vänta på rättningen av de 51 fynden (se Ledarens avgöranden).
- 29 dec 2026: **Stommen mergad som PR #1337 klockan 19:44 UTC.** Checkarna var gröna på under en minut (69 prov, bygge, grenvakt). Vercel byggde `main`: den publika adressen visar sidan och `/shared-room/halsa` svarar med mergens commit. Huvudkopian är snabbspolad. PR #1336 (etapp 2) följde med och står som mergad. Ägaren har pausat Director och OpenClaw på Render; alla fem tjänster där är pausade.
- 29 dec 2026: Rättningen av stommens granskning klar: 51 fynd, 47 åtgärdade, 4 avvisade, 10 saker till ledaren (avgjorda under Ledarens avgöranden eller lagda på etapp 4 och 5). Går in som PR:en efter stommen, som också är första provet av den nya grenvakten från `main`. Etapp 3 är klar, 30 % totalt.
- 29 dec 2026: Huvudkopian städad: de gamla mapparna `apps`, `services`, `tools` och `.cache` innehöll bara installerade paket och byggrester och är borta. Arbetskopiorna för etapp 2 och stommen är borttagna. Förplanen för steg 3 till 7 kräver nio små ändringar i steg 1 och fyra i steg 2; de förs in med `korfiler/etapp-4-in.mjs` när stegen är byggda och omlagda på `main`.
- 29 dec 2026: Förplanen för steg 3 till 7 klar ([etapp-4/](etapp-4/PLAN.md)): fem planer, en gemensam överenskommelse om dörrarna och två kritiker med 33 fynd, varav 32 åtgärdade och 1 avvisat. Förplanen för ytorna klar ([etapp-5/](etapp-5/PLAN-5.md)). Sedan underlagen fördes in 30 december har den 58 PR:er, varav 39 syns för ägaren, och omkring 44 400 rader med prov (skattning).
- 29 dec 2026: De två sidoproven före etapp 5 klara ([etapp-5/sidoprov/](etapp-5/sidoprov/filmprov.md)). Kopian av games går att återläsa och baka, och film med mask är genomskinlig i webbläsaren. Ägaren körde filmprovet på en iPhone: allt utom första bilden i det största formatet klarar gränserna.
- 29 dec 2026: Datorn startades om mitt i fyra arbetsflöden, eftersom systemets kärnminne hade vuxit till 42 av 64 GB efter fem dagars drift. Flödena återupptogs med samma körnings-id och samma argument; bara de fyra avbrutna agenterna kördes om.
- 29 dec 2026: Rättningen av stommen mergad som PR #1338, första PR:en som den nya grenvakten prövade från `main`. Etapp 3 är klar.
- 29 dec 2026: Etapp 4 steg 1 hopsatt: 206 databasprov gröna tre gånger i rad, och nio medvetna fel i schemat, rollerna och poolen fälldes alla av proven. Grenen är omlagd på `main` utan krockar, och de femton ändringarna förs in av tre agenter med åtskilda filer. Steg 2 är hopsatt och granskas. Steg 7 del 0a, B och C byggs.
- 29 dec 2026: Etapp 5 startad med `korfiler/etapp-5-led.mjs` i två arbetskopior: led 5.0 (F1, PR 1, 6a, F2, 6b) och led 5.1 (F1 till F4 och F9).
- 29 dec 2026: En fristående granskning av PR:en med planerna gav 9 fynd, inget som stoppade. Rättat i samma PR: tre fel i `korfiler/etapp-5-led.mjs` (namnsökningen läste bara diffen och missade nya filer, en gammal commit kunde tas för en ny, och en leverans kunde committas ogranskad), fyra oklarheter i protokollet, skobeviset i planen för 5.3, och ett fullständigt personnamn som låg i inventeringen sedan etapp 1.
- 29 dec 2026: PR #1339 mergad: planerna för etapp 4 och 5, körfilerna och protokollet ligger på `main`. Ägaren sa ja till listan över det som behöver göras i molnet och lämnade tankar om studion, den interna vyn och korten (se Beslut). Underlaget om studion och korten startat med `korfiler/underlag-studio-kort.mjs`.
- 29 dec 2026: PR #1340 och #1341 mergade: beroendena för scenen i 3D (5.1 F1 och F2). Etapp 4 steg 2 är byggt, granskat och rättat (310 prov, 309 gröna, 0 röda, 1 överhoppat; mutationsprovet fällde alla ändringar) och omlagt på `main`, och dörrarnas ändringar förs in.
- 29 dec 2026: Ägaren beskrev hur klippen ska tillverkas och sa att `moving-gpu-worker` ska stå kvar (se Beslut). Games fryst på nytt vid `4819a13`. Underlaget om metoden startat med `korfiler/underlag-klippmetod.mjs`.
- 29 dec 2026: PR #1342 mergad: beroendena för utseendet (5.0 F1), den tredje av 58 PR:er i etapp 5. Underlaget om studion och korten klart (se Beslut). Etapp 4 steg 1: de femton ändringarna ur dörrarna är införda och prövade (19 av 19 punkter, 228 databasprov gröna). En fristående granskning av ledarens PR gav 13 fynd, alla rättade i samma PR.
- 29 dec 2026: Jobbet `databas` kördes för första gången i Actions, på kvällen (UTC), och var grönt.
- 30 dec 2026: PR #1343 mergad: ledarens dokument, med beskedet att GPU-kedjan står kvar.
- 30 dec 2026: PR #1345 (provsidan, 5.1 F3), #1346 (`ws` 8.23.4), #1347 (utseendet och entrén, 5.0 leverans 1) och #1348 (gränserna för scenen och dealerworkern, 5.1 F4) mergade. 6 av 58 PR:er i etapp 5 är inne, och den nya entrén är startsidan i produktionen. 33 % totalt.
- 30 dec 2026: GitGuardian fällde två rader utan hemligheter i PR:en för steg 1 (#1344).
- 30 dec 2026: Underlaget om klippmetoden klart: 57 fynd åtgärdade och 8 avvisade. Infört som [malbild/klippmetoden.md](malbild/klippmetoden.md). Underlaget om scen och bolag klart och infört som [malbild/scen-och-bolag.md](malbild/scen-och-bolag.md).
- 30 dec 2026: Tre steg i kärnan startade samtidigt med färre granskare: steg 3, steg 4 del 0 och A till C, och steg 5 start, A och B.
- 30 dec 2026: Ägarens ord natten mellan 29 och 30 december om de två avdelningarna, granskningen, nivåerna, kostnaden på Render, mejl, tavlan och kopplingen mellan scen och bolag står under Beslut.
- 30 dec 2026: PR #1349 (steg 7 del 0a, B och C: `grund/ingress`, `tjanster/realtidskanal` och `verktyg/utrullning.ts`), #1350 (verktygslapp: `prov.ts` tar högst en mapp, och en formregel för `exclude`), #1351 (samma `installCommand` på båda Vercel-tjänsterna), #1344 (steg 1, databasen) och #1352 (steg 2, slumpen och spelkärnan) mergade. Utrullningen av #1349 föll på Vercel: webbens `npm ci` tömde `node_modules` efter kanalens installation (`ENOENT` på ett arbetsytepaket), och produktionen låg kvar på förra commiten. #1351 rättade det. Efter #1351, #1344 och #1352 är utrullningen grön, och `/shared-room/halsa` visar rätt commit. På `main` ligger 35 % av etapp 4 och 6 av 58 PR:er i etapp 5: 41 % totalt (skattning).
- 30 dec 2026: Ägaren svarade på tavlan på sju frågor: nivåerna, köpt film, skrivsättet för klipp, bakningen, Sprites 2, bolagets val och casinos grunddocka (se Beslut). Regel 3 och 5 för scen och bolag fick ny lydelse. Ägaren: "Koppla bort gitguardian". GitGuardian är ingen obligatorisk check och stoppar ingen merge, och steg 1 gick in i samma PR, #1344.
- 30 dec 2026: En extern granskning gav arbetet 8,5 av 10 och fem punkter. (1) #1351 är kontrollerad mot Vercel efter merge, och ett prov för de två installationerna byggs som formregel i `verktyg/form.ts` (egen PR). (2) En runda kan inte peka på ett annat bords sko: `rounds_shoe`, `table_audit_round`, `table_audit_shoe`, `ledger_round` och `settlements_round` är sammansatta främmande nycklar som bär bordet, med negativa prov i `grund/databas/prov/schema-bord.test.ts` och `schema-planbok.test.ts`. Det låg redan i #1344. (3) Luckan fanns: nya rader gick att lägga i ett rörelseschema eller en bakning som en låst scenversion pekar på. Den stängs i databasfil `003` (egen PR), se Det låsta är fast under Ledarens avgöranden 30 december. (4) 3D-provet (`prov/klick/sida/provdockan.ts`) satte storlek och pixeltäthet varje bildruta. Det rättas i en egen liten PR. (5) Databas-PR:en är synkad med `main` och mergad med alla prov gröna.
- 30 dec 2026: PR #1353 (måtten för bord och scen, 5.1 F9), #1354 (visningen, 5.0 leverans 6a), #1355 (beroendena för dialog, rullista och tips, 5.0 F2), #1356 (filerna, första delen av etapp 4 steg 5) och #1357 (dialog, rullista och kvitto, 5.0 leverans 6b) mergade. På `main` ligger 39 % av etapp 4 och 10 av 58 PR:er i etapp 5: 44 % totalt (skattning). En andra granskning av konton (behörighet) gav ett fynd med allvar 3: en angripare kunde låsa ut ett konto utan slut. Rättat före PR:en: taket räknas per konto och nät, och ett nytt lösenord med länk släpper spärren.
- 30 dec 2026: PR #1358 (dokumenten efter ägarens svar), #1359 (konton, första delen av etapp 4 steg 4), #1360 (formregeln för de två installationerna på Vercel, och 3D-provets ritloop), #1361 (databasfil `003`: det låsta är fast), #1362 (provens tidstak på en egen dator), #1363 (bordet i 3D på provsidan, 5.1 PR 1) och #1364 (plånboken, etapp 4 steg 3) mergade. På `main` ligger 62 % av etapp 4 och 11 av 58 PR:er i etapp 5: 50 % totalt (skattning). De fem punkterna ur den externa granskningen är inne. Plånbokens två granskare hittade samma fel: rollen `webb` saknade körrätt på `play.create_player` och `play.set_player_status`, eftersom jämförelsen av roller kortade funktionsnamn vid 63 tecken. Rättat före PR:en, med ett prov som faller om rätten tas bort. Provens tidstak är 25 minuter på en egen dator, där flera arbetskopior går samtidigt, och oförändrat i CI. Spelbordet (steg 6) byggs mot minneslagret medan bolagen byggs; dess PR väntar på publiceringen.
- 30 dec 2026: PR #1365 (dokumenten efter plånboken, konton, databasfil `003` och bordet), #1366 (korten på bordet, 5.1 PR 2b), #1367 (sidorna och vakten, 5.0 PR 2) och #1368 (startprogrammet på den egna datorn, 5.0 PR 2b) mergade.
- 30 dec 2026: PR #1369 (bolagen, resten av etapp 4 steg 4), #1370 (figurmodellen, 5.1 F5), #1371 (hälsan svarar på varje adress: valet `varjeVard` i `oppen()`, bara för en öppen läsande rutt), #1372 (databasfil `060` och dealerns handlingar, 5.1 F6), #1373 (härledda rörelser, 5.1 F13), #1374 (webbläsarproven i CI, 5.1 F12, med jobben `klick-bordet` och `klick-sidan`) och #1375 (rörelsepaketet i förplanen, och 5.1 F14a) mergade. På `main` ligger 69 % av etapp 4 och 19 av 65 PR:er i etapp 5: 55 % totalt (skattning). Transaktionslåsens klasser 7, 8 och 9 är tagna (filmdealerns version, kontot och en fil i ett filmklipp), och nästa lediga är 10. Efter #1371 visar ett 200 från hälsan inte längre att den publika adressen är rätt inställd: första vanliga rutten i 5.0 PR 3a får ett prov genom Next av det.
- 30 dec 2026: Ägaren lämnade nivå 1 till 3 som ett rörelsepaket och sa att rörelsefilerna kommer att ändras mycket (se Beslut). Fem läsare och två granskare prövade paketet mot scoutgamings kontrakt: 46 påståenden, 37 höll och 9 rättades. Underlaget [etapp-5/rorelsepaketet.md](etapp-5/rorelsepaketet.md) är infört i förplanen för 5.1, med sex nya förarbeten och PR 4 delad i två. Ägaren pausade nedstängningen av läppsynkmotorn och bad att det som blir över raderas löpande.
- 30 dec 2026: PR #1376 (läget efter bolagen, figurmodellen, databasfil `060` och rörelsepaketet), #1377 (körarens tidsgräns är kortare än klickjobbens tak: fyra minuter med mapp, så att filen som hänger får ett namn), #1378 (scenlistan och bolagets val, 5.1 F7), #1379 (provbolaget och dess konto, resten av 5.0 PR 2b) och #1380 (figurmodellen på rörelsepaketets games, 5.1 F5b) mergade. På `main` ligger 69 % av etapp 4 och 21 av 65 PR:er i etapp 5: 55 % totalt (skattning). En ändrad PR-text startar om CI, eftersom jobbet lyssnar på `edited`: texten rättas före den sista körningen, inte efter. Ledarens avgörande efter granskningen av scenlistan: bara en dealer med status `ready` ska vara ett nytt val (inte `draft` eller `retired`), och villkoret läggs i `lasBolagsval` och i publiceringens dörr i samma leverans, före *Nytt spel* (5.3 PR 3a). Förplanen för etapp 6 är startad.
- 30 dec 2026: PR #1381 (läget i dokumenten, och körfilen för förplanen till etapp 6) och #1382 (paketintaget, 5.1 F14) mergade. På `main` ligger 69 % av etapp 4 och 22 av 65 PR:er i etapp 5: 56 % totalt (skattning). Granskaren av paketintaget hade två fynd på allvar 3, båda rättade före PR:en. Åtta små är kvar och tas i en uppföljning efter 5.1 F15 ([etapp-5/rorelsepaketet.md](etapp-5/rorelsepaketet.md), avsnitt 5). Bakningen (5.1 F10) är startad.
- 30 dec 2026: Publiceringen (etapp 4 steg 5) är byggd och ligger i PR #1383 med två granskare, eftersom den rör behörighet. Flödets granskare fann ett fel på allvar 3, rättat före PR:en: en återkallad scen släppte in nya val genom en ny version av scenen. Ledarens förval på planens fråga B4: bolaget får inga egna listor över insatsnivåer och språk, utan väljer fritt bland nivåerna i `provaRegler` och språken `en` och `sv`. Ägaren kan ändra det. Spelbordet (steg 6) byggs ovanpå publiceringen, och inloggningen (5.0 PR 3a), studions skal (5.0 PR 4) och lobbyn (5.2 PR 2) är startade.
- 30 dec 2026: PR #1383 (publiceringen, resten av etapp 4 steg 5) mergad efter två granskare. Båda fann samma fel, som CI inte fångade: en scen med filmad dealer eller stillbild gick inte att lägga ut, eftersom dörren bara läste dockans id. Det och ett fynd till (dealerns slag i beviset prövades inte mot scenens rad) rättades med prov på riktiga film- och stillbildsscener före merge. Steg 1 till 5 är hela, och på `main` ligger 79 % av etapp 4. Spelbordet (steg 6) byggs ovanpå.
- 30 dec 2026: PR #1384 (kontraktet efter rörelsepaketet, 5.1 F15a) mergad. På `main` ligger 23 av 65 PR:er i etapp 5 (35 %). Paketets vägar (5.1 F15), bakningen (5.1 F10) och lagringen (5.1 PR 3a) byggs.
- 30 dec 2026: Förplanen för etapp 6 är klar och ligger i [etapp-6/](etapp-6/PLAN-6.md): 79 PR:er, omkring 49 600 rader (skattning) och fyra stopp. 47 fynd från två kritiker är åtgärdade, fyra av dem delvis avvisade. Av de tolv beställningarna till etapp 4 och 5 är sex inskrivna i planen för 5.1 och två till prövas vid intaget. Två tas av 6.1-F3, en fanns redan i publiceringen, och en (`provaRegler`) kommer med hela spelbordet. Ledarens femton avgöranden står under Beslut, och sex nya frågor till ägaren står i målbildens avsnitt 14 (15 till 20). Vikterna är ändrade: 48 % totalt på den nya skalan, 59 % på den gamla (skattning).
- 30 dec 2026: Fem avgöranden till om etapp 6 (16 till 20 i [etapp-6/dorrar-6.md](etapp-6/dorrar-6.md), avsnitt 2): ett program i CI eller i en container är inget nytt beroende i reglernas mening, förplanernas förval byggs där inget eget beslut finns, 6.1-F3 får två granskare, vad beviset tillåter i `lasSpelnamn` avgörs före 5.3 PR 4, och 5.1 PR 5a delas först när den planeras. Körfilen `korfiler/etapp-6-led.mjs` är skriven, och vågen som inte väntar på kärnan börjar med den klickbara visningen (6.7-0). Rörelseprovet (6.8-1) får också börja nu, men ledaren bygger det direkt efter paketfilmen (5.1 PR 4a) i samma arbetskopia, så att de delar provsidans lokala filserver. Det är en ordning, inget nytt beroende i planen. Granskaren av paketets vägar (5.1 F15, PR #1385) hade fyra fynd på allvar 3, alla om nästa paket och provens styrka. De rättas före merge.
- 30 dec 2026: PR #1385 (paketets vägar, 5.1 F15) och #1386 (förplanen för etapp 6 och läget) mergade. Granskarens fyra fynd på allvar 3 rättades före merge.
- 30 dec 2026: PR #1387 (lobbyn, 5.2 PR 2) och #1388 (uppföljningen) mergade. Granskaren fann att visningens prov hade tappat ramen: språkväxlaren, beskedsidan och bordsbilden kunde falla utan att något blev rött. Det är rättat i #1388, och fem tillfälliga brott gav rött. Tre fynd om driften tas i etapp 7.
- 30 dec 2026: PR #1390 (lagringen, 5.1 PR 3a) mergad. Två fynd rättades: en raderad telefonbild stoppade hela startkommandot, och en privat stillbild eller 3D-fil till bordet räknades inte som en brist. `grund/filer` har fått dörrarna `./bildform` och `./pekare` ([etapp-4/dorrar.md](etapp-4/dorrar.md), avsnitt 2.8). Leveransen blev större än förplanen räknade med.
- 30 dec 2026: PR #1391 (den klickbara visningen av studion, 6.7-0) mergad. Det är den första leveransen i etapp 6, och den ligger ute på webben under `/visning/studio`. Åtta fynd på allvar 3 rättades före merge: bland annat blev ett flyttat klipp godkänt utan att någon hade tittat, *Gör om* följt av *Avbryt* tog bort klippet, och ett osparat direktiv försvann. Frågorna till ägaren: Är ordningen rätt? Vad är för mycket?
- 30 dec 2026: PR #1392 (paketfilmen spelar en hel runda på provsidan, 5.1 PR 4a) mergad. Ett varv tar 18,7 sekunder, och det längsta uppehållet är 33 ms (mätt). Sex fynd är åtgärdade: korten följer handen i insamlingen, och bakgrunden Studio är förvald. Sidan säger själv att filmens kort är vitt tills det ligger, och att ljusa streck syns vid skon och slasken tills 5.1 PR 3b.
- 30 dec 2026: PR #1389 (bakningen, 5.1 F10) mergad. Granskaren hade nio fynd, och åtta är rättade före merge. De två viktigaste: handen prövades bara i tre lägen per steg, och ett lednamn i en fil kunde skriva i alla objekt. Kvar är att lednamnen följer med i den bakade filen. Det löses före den första dockan av en verklig person.
- 30 dec 2026: PR #1393 (5.1 F15b och F8) mergad. Vägen från skon hem till vilan (`fran-skon`) krävs inte längre, för grundrundorna går att spela utan den. Bordets tider är räknade ur rörelsepaketets lista i stället för provtal: 4 700 ms innan ett drag och 2 500 ms per kort, och 1 700 ms per kort med överlapp. Ett fynd på F8 rättades före merge.
- 30 dec 2026: PR #1394 (uppföljningen av paketintaget, 5.1 F14b) mergad. De åtta små fynden från F14 och ett nionde är rättade, och listan är oförändrad byte för byte. `helGiv` kapar dealerns kort 3 till 7 vid skon, och en hel giv börjar och slutar alltid vid skon. PR #1395 (svensk namnordning i lobbyn och hos chefen) mergade också: en uppföljning i etapp 4, som inte räknas som en leverans. Lobbyns spel och bolagslistorna står nu med *Bord 2* före *Bord 10* och å, ä och ö sist. Kvar är bolagens ordning i chefens lista ur `grund/bolag`, som har samma brist.
- 30 dec 2026: Läget efter #1395: 79 % av etapp 4, 31 av 67 PR:er i etapp 5 (46 %) och 1 av 79 i etapp 6 (1 %), 51 % totalt (skattning). Spelbordet, dockspelaren, inloggningen, studions skal och fem led i etapp 6 byggs. Databasfilernas nummer 061 (*beställning*) och 033 (*bolagets bord*) är utdelade. Ägaren har ändrat hur leveranserna granskas och mergas, och 6.4-F4 är inte med i köns led (se Beslut).
- 30 dec 2026: PR #1396 (tre delar i utseendet, 6.7-F1) mergad: `Reglage`, `Prisruta` och `Jamfor` i `visning/utseende`. Etapp 6 har 2 av 79 PR:er (3 %), och totalen är fortfarande 51 % (skattning). Två fynd rättades i ledet: ett ja till ett köp överlevde ett byte av beställning med samma ord och pris, och inget prov föll om skyddet mot dubbla köp försvann. Köpvalet bär därför planens avtryck. Ingen sida visar delarna än. Finlirets förarbeten (6.6-F1 och F3) byggs, med databasfil 063.
- 30 dec 2026: Elva PR:er mergade under kvällen, alla med grön CI: #1420 (6.5-F1, programstarten och FFmpeg), #1424 (spelbordet del 3, rundan), #1419 (6.4-F2, kön), #1425 (pengaproven för spelbordet), #1426 (5.0 PR 5, registreringen), #1427 (5.3 PR 1, chefens och bolagets sidor), #1429 (6.4-F3, dealerworkerns skal), #1428 (5.2 PR 0, klientens rena filer), #1415 (5.1 PR 2, dockspelaren), #1431 (5.1 PR 3b, grå studion) och #1430 (6.3-F1, databasfil `062` med personen och raderingen). Granskaren hade fynd på #1419, #1428, #1415 och #1430, och alla rättades före merge. Jobbkoden i dealerworkern får fillagret utan rätten att radera.
- 31 dec 2026: Läget efter #1430: 94 % av etapp 4, 38 av 67 PR:er i etapp 5 (57 %) och 14 av 79 i etapp 6 (18 %), 60 % totalt (skattning). Arbetet är pausat vid ett rent läge på ägarens begäran: inga led kör och ledaren har inga öppna PR:er. Spelservern är byggd (269 prov gröna, tio fynd rättade i ledet) och ligger på en gren utan PR. Nästa steg är att dela den i tre PR:er (kontraktet, kanalen, processen) med två granskare, sedan avbilden och provet med en hel hand, och bordets klient. Databasfilernas nummer 064 (klippval) och 065 (ankarbilder) är utdelade men inte använda, och nästa lediga i etapp 6 är 067. Ett krav till 6.3-F3: databasen ska neka en dealer som pekar på en fil av slaget bord, bakgrund eller rigg, för annars kan raderingen av en person svara klart med dockfilen kvar.
- 31 dec 2026: Ny ledarsession efter ägarens byte av konto. Molnet lästes av: databasen är tom och Vercel saknar fyra inställningar (se läget överst). Spelservern lades ovanpå 44 nyare commits utan krockar och gick in i två PR:er i stället för tre, eftersom kanalens databasprov startar hela servern: #1433 (kontraktet) och #1434 (tjänsten). I #1434 rättades ett skört prov och granskarens fynd att en förbindelse som dog utan att stängas höll en plats och en närvaro: den som inte svarar på serverns ping stängs nu. Läget: 97 % av etapp 4 och 61 % totalt (skattning). Ägarens tre besked och de fyra fynd som är kvar står under Beslut.
- 31 dec 2026: Molnet är uppe efter ägarens ja: ny databas med hela installationen, spelservern hos Render och webbens fyra inställningar. Webbens och spelserverns hälsa säger `klar: true`, inloggningen når databasen och kanalens handslag når spelservern (401 utan session).
- 31 dec 2026: En utomstående granskning av repot gav 21 fynd och två beslut. Tio är rättade och inne: B01 (#1441, #1444), B02, B09 och B14 (#1443), B03 (#1440), B05, B07 och K04 (#1442), B06 (#1446) och K01 (#1436). Fem byggs. Bedömningen står i `nystart/granskning-31-december/`.
- 31 dec 2026: Läget efter #1448: etapp 4 är inne (100 %), 40 av 67 PR:er i etapp 5 (60 %) och 14 av 79 i etapp 6 (18 %), 62 % totalt (skattning). Startprogrammet startar databasen, webben, kanalen och spelservern på den egna datorn, och demokommandot lägger ut ett spelbord hos Scout och ett hos provbolaget. Bordssidan (3b) och första handen (4a) byggs i ett led.
- 31 dec 2026: Fem rättningar ur granskningen är inne: B04 (#1450, läget läser insatserna och pengarna ur samma ögonblick), B08 (#1451), B10 (#1452), B12 (#1453) och B13 (#1454). Femton av 21 fynd är rättade. Kvar: B11 och B15 (inte påbörjade), K02 och K03 (går med 6.3-F3 och 5.1 PR 5a) och F01 och F02 (mäts senare).
- 31 dec 2026: Spelservern rullades ut på nytt efter ägarens ja, på commiten efter #1450. Utrullningen väntade på `klar`. Städning i molnet på ägarens uppdrag: 17 gamla inställningar borta ur Vercel-projektet `scoutgaming`, kopplingen till den gamla databasen bortkopplad (resursen finns kvar) och tre oanvända hemligheter borta ur GitHub. De pausade tjänsterna hos Render och projektet `scoutgaming-preview` är orörda. Webben byggdes om utan de gamla inställningarna och svarar `klar: true`.
- 31 dec 2026: De två sista felen ur granskningen är inne: B11 (#1457, länkkopieringen visar länken när urklippet saknas) och B15 (#1458, filmspelaren fastnar inte vid låga takter). Alla 15 fel och två av de fyra riskerna är rättade, 17 av 21 fynd. Kvar: K02 och K03 (går med 6.3-F3 och 5.1 PR 5a) och F01 och F02 (mäts senare).
- 31 dec 2026: Kommandot för startinnehållet har ett läge för en databas som redan finns (#1456). Det lägger in borden, de fasta bakgrunderna och startscenen, tio rader, och inga filer. Det är inte kört mot molnet.
- 31 dec 2026: Det första kontots lösenord får ha 8 tecken (#1460, ägarens beslut). Scouts första konto är skapat, startinnehållet är kört mot molnet som rollen `studio` (tio rader) och demospelet är utlagt: Provbolaget, bolagets konto, Demobordet, Provbordet och en provspelare med startkredit. Inloggningen i produktionen ger rätt yta för alla tre kontona. Ägarens och provkontonas uppgifter ligger på hans uppdrag också i webbens projekt hos Vercel, i sju inställningar som ingen kod läser.
- 31 dec 2026: 5.2 PR 3b är inne (#1461): bordssidan prövar adressen, kontot, spelet, tillträdet och bordet på servern, och det platta bordet ritar rutor, kort, summor och klocka. Sidan spelar ingen hand än.
- 31 dec 2026: Det tysta bordet höll i produktionen. Provspelaren anslöt till Demobordet genom kanalen, läget kom efter en halv sekund, kanalens tre pingar besvarades och ingen stängde länken på 85 sekunder. Bryggans vakt ändras inte. Klienten var Node med `ws`, inte en webbläsare.
- 31 dec 2026: Den gamla jobbworkern hos Render är raderad med sin disk på 25 GB, efter att ägaren lät ledaren avgöra. De fyra andra pausade tjänsterna ligger kvar till etapp 7: två saknar disk och kostar inget, och labbets två diskar på 1 GB är inte lästa. Andra projekts tjänster i samma arbetsyta rörs inte. Resten av B09 är inne (#1463), och granskarens andra omgång är bedömd i [statusfilen](granskning-31-december/LAS-MIG.md).
- 31 dec 2026: Låsen för person och dealer är inne (#1465): paketet `innehall/personer` med `taPersonlas` och `taDealerlas`, som tar samma lås som spärrarna i databasfil 062. De är brutna ur 6.3-F3 och ur 5.1 PR 5a, så att scenerna och personerna kan byggas samtidigt. Handprovets dörr är inne (#1466, 6.6-F2): `./handprov`, och `visaPose` och `punkt` i uppspelaren. Armbågen mättes på påhittade rörelser och provdockan: en flyttad armbågspunkt ger 0,03 i median på en persons docka, mot gränsen 0,50, och 0,97 på den neutrala. Armbågen visas därför inte i 6.6-1.
- 31 dec 2026: **Första handen är inne (#1467, 5.2 PR 4a) och spelad i produktionen.** Provspelaren tog plats vid Demobordet, satsade 5 kr, tryckte *Redo* och *Stanna*. På dator: vinst, saldot 1 000,00 → 995,00 → 1 005,00 kr. I telefonens bredd: förlust, saldot tillbaka på 1 000,00 kr, och utfallet stod kvar efter en omladdning direkt efteråt. Fem kommandon per hand, alla med svaret 200, och inga fel i webbläsarens konsol. Planboken i molnets databas säger samma sak: startkredit, insats, utbetalning och insats, inget reserverat. Klienten räknar aldrig ett saldo: varje belopp kommer ur serverns läge. Spelservern behövde ingen ny utrullning. Inte prövat: en riktig telefon och en riktig skärmläsare.
- 31 dec 2026: Filmen i studion är inne (#1468, 5.1 PR 4b): *Prova egna filmklipp* i den grå studion, med det nya paketet `innehall/filmklipp`. Klippen stannar i webbläsaren, och en film som saknas eller hänger ändrar aldrig vilka kort som ligger på bordet.
- 31 dec 2026: Chefen tar in ett bolag (#1470, 5.3 PR 2): nytt bolag utan val av valuta, bolagets scener, och team i båda ytorna. Sex skrivande rutter, prövade för fel konto, fel bolag och dubbla tryck. Mejlet är inte kopplat (5.0 PR 3b): inbjudan sparas, och sidan säger att ingen länk går iväg. Kvar: teamets rader visar en maskerad adress bara för den som får läsa journalen, och en inbjudan med fel roll går inte att rätta före PR 6.
- 31 dec 2026: Klickproven för sidan går i fyra jobb i stället för två (#1469). Delen med startprovet tog ändå 218 av 240 sekunder på #1470, så startprovet delas i två filer. Taket höjs inte.
- 31 dec 2026: Läget efter #1470: 44 av 67 PR:er i etapp 5 (66 %) och 15 av 79 i etapp 6 (19 %), 64 % totalt (skattning).
- 31 dec 2026: Scenernas lagring är inne (#1472, 5.1 5a-1). `standard-1` med tre låsta scener (#1480, 5a-2) är byggd och under granskning: schemat räknas ur rörelsepaketets lista, `frysSchema` låser det, och scenerna prövas mot schemat. Scenerna är låsta bara i prov. För en riktig databas saknas dörren som sparar rörelser och en väg för rummens bilder, och det är den tredje delen. 5.1 PR 5a räknas när alla tre är inne.
- 31 dec 2026: Tagningens format (#1473, 6.5-F2) och friläggningens räkning (#1479, 6.5-F4) är inne i `innehall/filmklipp`. Friläggningen mäter det rena gröna, räknar bort rutans ljus och säger till om hål. Kvar att pröva mot den första riktiga filmen (6.5-3): spärren vid en arm som är suddig av fart, och en skärm i två gröna toner.
- 31 dec 2026: Dörren `lasSpelnamn` är inne (#1474). Provet av klientens kommandon väntar på låset på en egen anslutning (#1476): felet låg i provet, inte i pengarna. `visning/scen3d` har inte längre fyra byggberoenden som ingen kod läser (#1477).
- 31 dec 2026: Startprovet är delat i två filer som startar var sitt (#1475), `start.test.ts` och `spelaren.test.ts`. De ligger i var sitt klickjobb, på omkring 2 min 26 s och 2 min 12 s mot taket 4 min. Ett startprogram som dödas mitt i ett bygge lämnar byggets processer utan lås. Det är lämnat utan rättning och står i `prov/klick/LAS-MIG.md`.
- 31 dec 2026: Rensningen (#1478): 750 filer bort ur `nystart/`, underlaget för etapp 1 till 3 med körfiler och räkneskript och kvittona i JSON för klara leveranser. Kvitton går inte längre in i Git. Nyckeln för kretsloppet hos Vercel är återkallad på ägarens ord, sju gamla miljöer hos GitHub är borttagna och två gamla flöden är avstängda.
- 31 dec 2026: Personerna är inne (#1481, 6.3-F3) med databasfil 067: samtycke, bevis och radering i `innehall/personer`, och spärren mot att en dealer pekar på en delad fil. 067 är inte körd i molnet. Fyra kvitton för 6.3-F3a följde med in av misstag och togs bort i nästa PR.
- 31 dec 2026: Spelarens Profil och Historik är inne (#1482, 5.2 PR 5). Historiken läser plånbokens egna belopp med spelarens bevis, och rutten som sparar namn och språk tar kontot ur sessionen.
- 31 dec 2026: CI kör bara jobben som ändringen berör (#1483), i en PR och på `main`: jobbet `plan` räknar ur koden vilka jobb som behövs, och slutjobbet godkänner ett överhoppat jobb bara när planen inte har med det. Torrkörningen mot de tolv senaste PR:erna gav 37 % färre jobb och 51 % färre jobbminuter (skattning). `main` är inte längre ett fullt skyddsnät: före en utrullning av spelservern körs `CI` för hand på `main`.
- 31 dec 2026: Läget efter #1483: 45 av 67 PR:er i etapp 5 (67 %) och 18 av 79 i etapp 6 (23 %), 65 % totalt (skattning).
- 31 dec 2026: `standard-1` med tre låsta scener är inne (#1480, 5.1 5a-2). Tre fynd från granskaren rättades före merge: ett förval prövas mot ankarets version, kravet på en handling står i en egen lista som schemat prövas mot, och startinnehållet lägger scenerna i anroparens transaktion med en sparpunkt per scen. Kvar: ett förval för en handling som inte krävs prövas inte mot vägen hem. 5.1 PR 5a räknas fortfarande först när den tredje delen är inne.
- 31 dec 2026: Räkningen bakom kort ur film är inne (#1485, 6.5-F5) i `innehall/filmklipp`: kortspåret följer alla knutar i ett led, dörren `./kortfoljd` räknar vad som ska flyttas när samma film ska ge ett annat kort, och dörren `./flytta-hand` flyttar handen i en frilagd ruta. Jobbet som använder dem byggs i 6.5-5. Flytten är bara prövad på ritade rutor, och gränsen för den längsta flytten sätts mot riktig film.
- 31 dec 2026: Hela spelet vid bordet är inne (#1486, 5.2 PR 4b): dubbla, dela, försäkring, sidoinsats, *Fyll på*, paus efter en fråga och kö vid ett fullt bord. Bara klienten och proven ändrades, så spelservern behöver ingen ny utrullning. Inte gjort: den som laddar om efter *Rensa* ser inte *Ångra* (kräver kontrakt och en ny utrullning), ljudet under *Mer*, och fyra skönhetsfel på smala skärmar som står i PR:en.
- 31 dec 2026: Läget efter #1486: 46 av 67 PR:er i etapp 5 (69 %) och 19 av 79 i etapp 6 (24 %), 65 % totalt (skattning).
- 31 dec 2026: Köpspärren är inne (#1488, 6.4-F5) i `grund/jobb`: `godkannKop` skriver jobbet och köpet i en transaktion och räknar taket under lås, `skickaKop` sparar köpet före anropet och anropar en enda gång, och ett köp som inte går att veta något om blir oklart och spärrar sitt mål tills en människa har rett ut det. **Köp är avstängt med tre lås:** ingen prislista, ingen betald jobbtyp och ingen rad i tabellen för tak. `kop-avstangd.test.ts` faller om något öppnas. Databasfil 068 användes inte. Kvar till 6.4-5, 6.7-6 och 6.7-F7: jobbkoden som reder ut ett köp, kommandot som skriver taket (efter ägarens ja till ett belopp) och den första riktiga leverantören. Ett nummer som inte går att spara på tre försök finns bara hos leverantören.
- 31 dec 2026: Läget efter #1488: 46 av 67 PR:er i etapp 5 (69 %) och 20 av 79 i etapp 6 (25 %), 66 % totalt (skattning).
- 31 dec 2026: Databasfil `067` är körd i molnets databas. Installationens plan visade en fil att köra och inget hinder, och efteråt skiljer inga rättigheter. De tre provkontona loggar in som förut. Ägarens besked samma kväll: en ny databasfil som ligger på `main` kör ledaren utan att fråga och säger till efteråt. En fil som tar bort data kräver fortfarande hans ja. Regeln står i [AGENTS.md](../AGENTS.md).
- 31 dec 2026: Fyra rättningar ur granskarens lista från eftermiddagen är inne: #1491, #1493, #1494 och #1496. Bedömningen fynd för fynd står i [statusfilen](granskning-31-december/LAS-MIG.md). Regeln om nya databasfiler gick in med #1490.
- 31 dec 2026: Städningen i dealerworkerns slinga (#1492, 6.3-F4) och uppladdningen i studion (#1495, 6.3-F5) är inne. Uppladdningens rutter är bara provade på den egna datorn, bakom vidareskicket. Ett fynd står öppet, se Beslut, nummer 15 från 31 december.
- 31 dec 2026: Bolagets rapport och chefens översikt är inne (#1498, 5.3 PR 4). CI föll en gång på ett skört prov: det bytte den första 404 i en rad, och den slumpade porten bar siffrorna 404. Omkört grönt, och provet är rättat i #1500. Kl. 19:05 var historiken och chefens översikt sedda i produktionen med rätt belopp för händerna vid Demobordet (6 rundor, insats 30,00 kr, tillbaka 15,00 kr). Provbolagets rapport var tom, för ingen hand var spelad där än.
- 31 dec 2026: Scenernas tredje del är inne (#1499), och därmed hela 5.1 PR 5a. De två sista stegen mot molnet är inte gjorda: att ladda upp det publika och att köra startinnehållet mot molnets databas. De kräver ägarens ja, och att han har sett dockan först.
- 31 dec 2026: Bolaget lägger ut ett spel (#1500, 5.3 PR 3a), och bara en klar dealer är ett nytt val (#1497). Lägets kontrakt bär *Ångra* och försäkringen (#1501). Ingen skickar eller läser fälten än.
- 31 dec 2026: **Kvällens mål är nått i produktionen kl. 19:21,** med webben på `26e77e7bf` och spelservern oförändrad sedan första handen. Provbolagets konto lade ut spelet Kvällsbordet på sidan *Nytt spel* (svaret 200, och ett besked med länk till lobbyn). Spelet stod i provbolagets lobby och inte i Scouts. Provspelaren spelade en hand där: insats 5,00 kr, förlust, saldot 985,00 → 980,00 kr, och utfallet stod kvar efter en omladdning. Handen stod sedan med rätt belopp på tre ställen, se tabellen. Inga fel i webbläsarens konsol i något steg. Kvällsbordet ligger kvar i provbolaget tills ett spel går att pausa (5.3 PR 3b) eller ta bort (5.3 PR 6).

  | Var | Insats | Tillbaka eller utbetalning | Rundor |
  |---|---:|---:|---:|
  | Spelarens historik, totalt | 35,00 kr | 15,00 kr | 7 |
  | Spelarens historik, raden Kvällsbordet (förlust 5,00 kr) | 5,00 kr | – | – |
  | Bolagets rapport, Kvällsbordet (resultat 5,00 kr) | 5,00 kr | 0,00 kr | 1 |
  | Chefens översikt, totalt | 35,00 kr | 15,00 kr | 7 |
  | Chefens översikt, Scout | 30,00 kr | 15,00 kr | 6 |
  | Chefens översikt, provbolaget | 5,00 kr | 0,00 kr | 1 |

- 31 dec 2026: Läget efter #1501: 49 av 67 PR:er i etapp 5 (73 %) och 22 av 79 i etapp 6 (28 %), 67 % totalt (skattning).
- 31 dec 2026: **Kvällen efter #1501: 19 PR:er är inne.** Dokumentet om läget (#1503) är inte med här.
  - **Etapp 5:** bolaget ändrar och pausar ett spel (#1502, 5.3 PR 3b), ordningen från händelse till klipp i ett eget paket, `visning/klippvaljare` (#1510, 5.1 PR 6a), chefens spelare och personal (#1511, 5.3 PR 5) och chefens kontroll och journalen (#1512, 5.3 PR 6). *Ångra* finns kvar efter *Rensa* och en omladdning, och den egna försäkringen syns direkt (#1504). En dealer med två scener väljs rätt (#1508 och #1509). Två medlemmar utan namn går att skilja åt, och webbens hälsa svarar 503 när lobbyn inte går att läsa (#1515 och #1516).
  - **Etapp 6:** personer och samtycke i studions första steg (#1505 och #1506, 6.3-1), klippvalen (#1507, 6.2-F1 med databasfil `064`; #1517, 6.2-F2; #1514, 6.2-F3), ankarbilderna (#1513, 6.8-F1 med databasfil `065`) och raderingens dörrar (#1519, databasfil `068`).
  - **Radera allt om en person är inne (#1521, 6.3-2):** rutan och förloppet i studions första steg, jobbet i dealerworkern och bolagets kort. Raderingen är inte prövad i molnet, och grinden för verkliga personers filer är stängd.
  - **Provet av korten på provsidans bord var skört (#1518).** Handen gick vidare på klockan fast dockan fortfarande rörde sig på en långsam maskin. Vakten väntar nu på dockan, och provet läser bild och läge i samma stund.
  - **`main` hade ett typfel i några minuter (#1520).** #1517 anropade raderingen med en lista som #1519 hade tagit bort. Se Beslut, nummer 21 från kvällen.
  - **Molnet, enligt ledaren (går inte att läsa ur koden):** spelservern rullades ut kl. 20:17 på commiten för #1504, och *Ångra* efter en omladdning är prövad i produktionen. Försäkringen är inte prövad där. Databasfilerna `064`, `065` och `068` kördes kl. 20:25, 21:23 och 23:35. Efter var och en sade planen att inget är kvar att köra och att inga rättigheter skiljer, och en hand vid demobordet gick utan fel i konsolen.
- 31 dec 2026: Läget efter #1521: 53 av 67 PR:er i etapp 5 (79 %) och 28 av 79 i etapp 6 (35 %), 70 % totalt (skattning).
- 1 jan 2027: **Natten efter #1521: sju PR:er är inne.** Dokumentet om läget (#1522) är inte med här.
  - **Etapp 5:** kartan över klippen i studions steg 3 (#1525, 5.1 PR 5d) och att spela ett klipp och dess grannar på den (#1528, 5.1 PR 5e). Bara provdockan är prövad där, inte den riktiga dockan. Kontraktet till dockan vid spelarens bord (#1524): scenens form och `provaSpelscen` i `innehall/scener`, en väg ut ur `oppnaBordet` i `spel/blackjack/klient`, och fem kolumner till i `studio.motion_versions` som rollen `webb` får läsa. Inget ritas vid bordet än.
  - **Etapp 6:** ny filmdealer utan docka (#1523, 6.3-5), filmtjänstens klient mot en påhittad tjänst (#1527, 6.8-F2) och tagningsplanen med pris (#1529, 6.8-3). Inget går att köpa. Det som är kvar ur de två sista står i [plan-6-3](etapp-6/plan-6-3.md), avsnitt 7.
  - **Klickjobben i CI fick luft (#1526).** `klick-sidan-2` tog 228,8 av 240 sekunder. Startprovet är delat i `start.test.ts` och `studion.test.ts`, och `klick-bordet` i två jobb. De längsta klickjobben tog sedan 2 min 52 s som hela jobb i #1529 och 3 min 14 s på `main` efter den, mot gränsen 5 min. Regeln är oförändrad: taket höjs inte, proven delas. Tre filer startar allt (`start.test.ts`, `studion.test.ts` och `spelaren.test.ts`). Filerna i `prov/klick/startat/sidan` delas på fyra jobb i bokstavsordning, så en ny provfil där flyttar de andra.
  - **Molnet, enligt ledaren (går inte att läsa ur koden):** rättigheterna ur #1524 kördes 1 januari kl. 01:02, som en del av databasinstallationen. Spelservern är oförändrad sedan 31 december kl. 20:17.
- 1 jan 2027: **Lärdomar från natten:**
  - **En gren tas bort först när PR:ens läge är läst i ett eget steg.** Ledaren tog bort grenen till #1526 medan PR:en var öppen, och den stängdes. Grenen pushades igen på samma commit, och PR:en öppnades igen.
  - **Innan ett led startas prövas mot `git log` att leveransen inte redan är inne.** Ett led för 6.5-F4 och F5 stoppades efter tretton minuter: båda var inne sedan #1479 och #1485.
  - **Klickjobbens tid mäts i CI efter varje PR som lägger till ett klickfall, och filen delas före taket.** Taket nås av att flera led lägger fall i samma provfil samma kväll.
- 1 jan 2027: Läget efter #1529: 55 av 67 PR:er i etapp 5 (82 %) och 31 av 79 i etapp 6 (39 %), 72 % totalt (skattning).
- 1 jan 2027: **Dagen efter #1529: 68 PR:er är mergade,** #1530 till #1597. 30 av dem bär de 29 rader som har gått in. De andra 38 har ingen färdig egen rad: dörrar, kontrakt, rättningar, klickjobb, dokument och #1596 (*Prova egen docka*), som är första delen av raden 5.1 PR 7.
  - **Etapp 5, tio rader:** #1531 (5.1 PR 5b), #1532 (5.2 PR 6), #1533 och #1534 (5.1 F11), #1537 (5.1 PR 6b), #1538 (5.2 PR 6b), #1541 (5.0 PR 3b), #1545 (5.3 PR 7), #1552 (5.1 PR 8), #1563 (5.2 PR 7) och #1568 (5.1 F16).
  - **Etapp 6, nitton rader:** #1535 (6.5-F3), #1539 (6.7-F2), #1540 (6.1-F5), #1544 (6.1-1), #1547 (6.4-F4), #1548 (6.5-1), #1549 (6.7-8), #1557 (6.6-1), #1558 (6.5-2), #1560 (6.1-2, stopp A), #1561 (6.7-F7), #1562 och #1566 (6.3-3), #1569 (6.7-F3), #1574 (6.1-3 och 6.1-4), #1580 (6.2-1), #1583 (6.4-1), #1592 (6.7-10) och #1597 (6.3-4).
  - **Databasfilerna `069` till `072` är på `main` och körda i molnet,** enligt ledaren. Nästa lediga nummer är `073`.
  - **Inte gjort:** mejlet skickar inget förrän nyckeln och avsändaren är satta, och ingen påhittad person är raderad i molnet, så grinden för verkliga personers filer är stängd.
- 1 jan 2027: Läget efter #1597: 65 av 67 PR:er i etapp 5 (97 %) och 50 av 79 i etapp 6 (63 %), 81 % totalt (skattning).
- 1 jan 2027: **Det gamla molnet är raderat, utom två pausade labbtjänster.** Uppgifterna är ledarens, lästa mot tjänsterna samma kväll, och går inte att läsa ur koden.
  - **Raderat:** Vercel-projektet `scoutgaming-preview` med sin domän, adressen `croupier-lab-ui.vercel.app`, de tre gamla fillagren (0 filer, lästa samma minut) med sina tre inställningar, Neon-projekten `scoutgaming-preview` och `croupier-production` (lästa tomma), Render-tjänsterna `scoutgaming-preview-engine` och `croupier-v3`, och hos GitHub grenen `preview` med sin regelsamling och det äldre grenskyddet på `main`. Inställningarna i tjänsterna sparades först krypterade hos ledaren.
  - **Provat efteråt:** en hand på den publika adressen som provspelaren. Insats 5,00 kr, saldot 980,00 → 975,00 kr, utfallet stod kvar efter en omladdning, och inga fel i webbläsarens konsol.
  - **En återställning av databasen är provad:** en gren 13 minuter bakåt i tiden hade 65 tabeller, 23 databasfiler och 16 avräkningar mot 17 i nuet. Handen ovan spelades emellan. Historiken räcker 24 timmar.
  - **Kvar:** `croupier-lab-director` och `croupier-lab-openclaw`, med olästa diskar, mejlets två gamla namn och nycklarna hos OpenAI, ElevenLabs, Cartesia och Runway, som inte är återkallade. Etapp 7 räknas som 0 % tills labbtjänsterna är borta och de fyra raderna i koden är inne, så totalen står kvar på 81 % (skattning). GPU-kedjan är orörd, men minst en mall hos RunPod pekade på `croupier-v3`, så den adressen måste bytas innan talet kan gå igen.
