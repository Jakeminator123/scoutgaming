# Nystart: protokoll

Scoutgaming byggs om från en ren stomme i samma repo. Protokollet säger var vi är, vad som körs härnäst och vilka reglage Jakob ställer. [Körfilerna](korfiler/) kör agenterna, en fil per etapp eller delsteg. Protokollet och körfilerna uppdateras när en etapp blir klar, och hela mappen `nystart/` raderas i sista etappen.

**Läge 29 december 2026: 22,5 % totalt. Etapp 0 och 1 är klara. Etapp 2 är skriven och kontrollerad: [MALBILD.md](MALBILD.md) väntar på Jakobs ja till trädet (avsnitt 2) och reglerna (avsnitt 4). Ett ja betyder också att etapp 3 raderar all gammal kod från `main`.**

## Läge

| Etapp | Vad | Vikt | Klart | Klart när |
|---|---|---:|---:|---|
| 0 | Ren arbetsyta | 3 % | 100 % | Lokal klon är lika med GitHubs `main` och kopian på D: är provläst |
| 1 | Inventering | 10 % | 100 % | Varje spårad fil har en dom, casino och games är kartlagda och domarna är motgranskade |
| 2 | Målbild | 10 % | 95 % | Jakob har sett det nya mappträdet och de nya reglerna och sagt ja |
| 3 | Ny stomme på `main` | 7 % | 0 % | `main` innehåller bara stommen: regler, CI, verktyg och tomma ytor |
| 4 | Kärnan in | 25 % | 0 % | Spelmotor, konton, plånbok och bolagsgränser ligger i nya strukturen i TypeScript med gröna beteendeprov |
| 5 | Ytorna in | 25 % | 0 % | Inloggning med rollval, entré, lobby, spelbord, spelbolagets yta och chefens översikt fungerar, med casinos utseende |
| 6 | Studion | 10 % | 0 % | En dealer kan skapas från input till publicerat spel i den nya studion |
| 7 | Drift | 7 % | 0 % | Vercel och Render bygger från de nya sökvägarna och en hand är spelad online |
| 8 | Slutstädning | 3 % | 0 % | `nystart/` är raderad och inga undantag finns kvar |

Vikterna är en skattning av arbetsmängd. Totalen är summan av vikt gånger klart.

## Reglage

Jakob ställer Ultracode och sin egen nivå. Ledaren sätter modell och nivå på underagenterna.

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

Ledaren säger till i sin rapport när ett reglage ska ändras. Arbetsflödenas storlek är satt till `large` (upp till 50 agenter) med `workflowSizeGuideline` i `.claude/settings.local.json` och kan stå kvar.

## Beslut

Jakob, 29 december 2026:

- Scoutgaming är huvudplattformen. Casino och games är källor.
- Arbetet levereras mot `main`.
- Radera utan att tveka: bakgrunder, prov, tester, dealrar, bord och allt som är dött, tomt eller dåligt. Strukturera om och gruppera resten.
- TypeScript är standard. JavaScript blir kvar bara där det inte går att undvika.
- UX från scoutgaming behålls. Utseendet hämtas från casino.
- Dealrar skapas i en egen yta vid sidan av, byggd från games.
- Alla regler, `AGENTS.md` inräknad, skrivs om från grunden.
- Inga worktrees i projektmappen.

Produkten Jakob vill se, samma dag:

- **Inloggningen väljer roll: chef eller utvecklare.** Chefen ser främst ekonomi och översikter över spelbolagen. Utvecklaren styr studion.
- **Studion bygger en dealer i fem steg.** Den hör ihop med en egen mapp eller ett delvis eget repo som har mycket gemensamt med games.
  1. Input på tre sätt: skanning, film, eller bilder och annan media.
  2. En GLB-docka skapas och riggas.
  3. Dockan får rörelser ur samma repo, ordnade i tre eller fyra nivåer ("levels") med olika slags klipp. Klippen efterarbetas så att extra klipp kan läggas in längs vägen.
  4. Dockan sätts in som förval i den grå studion, som utgår från casinos grå studio. Där väljs också bord och bakgrund.
  5. Konfigurationen dealer, bord och bakgrund sparas och läggs ut som ett spel.
- **Spelbolaget har en enklare variant.** Ett spelbolag loggar in och publicerar ett spel eller rum för sina spelare.
- Jakob fortsätter arbeta lokalt i casino och games. Kartorna gäller den commit de lästes på och läses om innan något flyttas in.

Ledarens val, gäller tills Jakob säger annat:

- **Ren stomme i samma repo, inget nytt GitHub-repo.** Historiken, PR:erna och kopplingarna till Vercel, Render och GitHub finns kvar.
- **Standard är att radera.** En fil kommer in i den nya strukturen bara om den har en levande läsare och en plats i målprodukten. Den skrivs i TypeScript när den flyttas in.
- **Det gamla finns kvar i historiken** på commit `09a3002b` och i säkerhetskopian `Scoutgaming-sakerhetskopia-20261229` på den stationära datorns D:-disk. Ingen mapp med gammal kod ligger kvar i trädet.
- *(Överspelad 29 december, se [målbilden](MALBILD.md) avsnitt 14.)* **Produktionen fryses på dagens bygge från etapp 3 till etapp 7.** Annars visar den publika sajten en tom stomme så fort den hamnar på `main`. Vercels automatiska produktionsbygge stängs av i stommens första ändring och slås på igen i etapp 7. Spelmotorn på Render har redan automatiken avstängd. Jobbworkern `scoutgaming-studio-worker` på Render bygger `main` av sig själv; den automatiken stängs av före stommens merge, efter Jakobs ja.
- **Stommens första PR behåller checkarna `CI` och `Foreign branch guard`,** som är obligatoriska på `main`, och tar bort de schemalagda flödena som annars blir röda varje natt.
- **Skyddsnätet behålls.** Prov för spelregler, pengar, behörighet, bolagsisolering, samtidighet och sparning flyttas in med koden de provar. Övriga prov raderas.
- **Molndata rörs inte.** Rader i Neon och objekt i Blob raderas först efter Jakobs eget ja, i ett eget steg.
- **Arbetskopior ligger utanför projektmappen** och tas bort när etappens PR är mergad. Dagens hook kräver en arbetskopia för varje commit på `jakob/*`; i den nya stommen försvinner det kravet.
- **Andras arbete rörs inte.** Öppna PR:er och grenar som inte är Jakobs lämnas, men ägarna behöver veta att stommen byts.

Jakob, 29 december 2026 på kvällen, efter inventeringens första siffror:

- **Dagens dealerkedja raderas helt.** Filmade klipp, Runway, jobbworkern, klippkartan och filmbankerna ersätts av GLB-ytan från games.
- **Tal, läppsynk och AI-dealerchatt är inte med i stommen.** OpenClaw, Director och talbanken raderas. Tal kan komma tillbaka senare som en egen modul. Det delade bordets realtidskanal, som i dag ligger i `apps/speech`, behålls.
- **Blackjack först.** Roulette är inte med i första stommen men får sin plats i strukturen.
- **Solobordet raderas.** Delat bord är enda flödet.
- **Ett spel per mapp, med samma inre form:** `spel/blackjack`, `spel/roulette` och så vidare. Spelkärnan och spelets övriga logik ligger på samma ställe i varje spel.
- **Samma tanke för studions innehåll.** Dockor (GLB), rigg, bord och rörelsescheman får var sin fasta plats och sitt fasta format, så att nästa dealer, bord eller rörelse läggs in på samma sätt som den förra.
- **Nästan alla prov och hela CI på GitHub görs om.** Kvar blir skyddsnätet (se ledarens val), flyttat med koden och skrivet i TypeScript, och en liten CI.

Ledarens val inför målbilden, 29 december 2026 på kvällen. De svarar på frågorna ur `krav-*.md` och gäller tills Jakob säger annat:

- **Dealern visas i 3D direkt i spelarens webbläsare, inte som film.** Det kräver en lätt spelvariant av dockan; dagens väger 54 till 81 MB.
- **Den grå studion är casinos dockstudio i 3D.** En bordsform; valen gäller filt, yta, sko och låda. Start med casinos grå studiobord, dealerstolen och de åtta rum webben redan använder.
- **Ett publicerat spel sparas som egna versioner i databasen** (scenversion, spel, spelversion) i stället för dagens frysta paket per bolag. Hela paketkedjan raderas. En pågående runda byter aldrig regler.
- **Spelbolaget väljer en färdig scen ur en lista det tilldelats** och anger namn, språk och gräns. Det publicerar utan att Scout godkänner varje spel. Chefen kan öppna, pausa och ta bort ett bolags spel, inte ändra dem. Det går emot Jakobs ord 10 november om att bolag väljer ur listor i Admin bara till en del; han får säga nej.
- **Studion ligger i scoutgaming,** som egen app och egna paket, inte i ett eget repo. Riggkedjan (cirka 14 000 rader Python) får vara kvar i Python, men bara i en avgränsad worker.
- **Ny, tom databas med ett rent grundschema.** Konton, saldon och historik flyttas inte; alla belopp är demokrediter. Varje spelare tillhör exakt ett bolag, med Scout som eget bolag för den gemensamma lobbyn. Kräver Jakobs ja innan etapp 3.
- **Chef och utvecklare är ett konto med två vyer,** utan spärr mellan dem i första versionen, men schemat har plats för fler roller. Ekonomi visas per bolag och valuta, aldrig hopräknat över valutor.
- **Inte med i första stommen:** bolagens API-nycklar, startlänkar och demolänkar, bordsmusik, valutabyte, bolagets eget tema, spelarens val av bakgrund, betald AI-generering av bakgrunder och previewmiljön. Spelarens bakgrundsval ville Jakob 7 november bygga ut; det får komma tillbaka när stommen står.
- **Skanning betyder huvudet med webbkamera,** med genererad kropp som i games i dag. Bara Scouts utvecklare skannar, med sparat samtycke och full radering per person. Nya rörelser och extra klipp kommer från casinos rörelseeditor (överspelat 29 december: de kommer som uppladdade spår och justeringar i studion, se [målbilden](MALBILD.md) avsnitt 14); dagens Extramaterial blir nivå 4.
- **Entré, lobby och spelbord ligger i samma webbapp.** `packages/presentation` ersätts av smala kontrakt för spelhändelse, scen och publicerat spel.

Avgörs i etapp 2, med inventeringen som underlag:

- Mappträdet i detalj, med Jakobs uppdelning per spel och per innehållsslag som grund.
- Datamodellen för den nya databasen, TypeScript-kedjan, den lilla CI:n, formaten för studions innehåll, skyddsnätets prov och den exakta frysningsplanen.

Jakob, 29 december 2026 sent på kvällen, som svar på ledarens fem frågor:

- **Rörelsestandarden är nivåerna.** Grunden för alla rörelser är det som ligger i de tre till fyra nivåerna ("Levels"). Standarden är fristående till namnet: inga personnamn och ingen koppling till tidigare dockor i casino. Det är den första standarden; fler kan komma.
- **Ny, tom databas: ja.** Allt är demo och allt får rensas.
- **Jobbworkerns automatiska bygge på Render stängs av: ja.** Gjort samma kväll, se loggen.
- **Inget besked behövs** till ägaren av PR #1333 och #1334.
- **Neon och Blob raderas och töms helt.**

Jakob, samma kväll: "Du får tömma neon och blob. ingen spelar i alla fall."

- **Neon och Blob är tömda.** Kvittot står i [tomning.md](tomning.md). Spelmotorn på Render är pausad. Den gamla produkten går inte att starta igen; koden finns i historiken och i kopian på D:.
- **Följd för frysningen:** det finns ingen fungerande gammal sajt att skydda längre. Stommen kan därför visa en enkel sida på den publika adressen från etapp 3, och den nya databasen läggs i den tömda `scoutgaming_main`.
- **Games hämtas ur kopian på D:,** `Games-sakerhetskopior\Games-20261229-ef1210e\games` (commit `ef1210e`, med mappen `material`). Det är samma commit som kartan och kravrapporten lästes på. Jakob arbetar vidare med småförbättringar i games, och de läggs in efteråt. Ingen arbetar i kopian; den läses bara.
- **Bara Jakob ändrar `main`** i nuläget. Grenvakten släpper bara in hans konto.
- **Scouts spelare får spela vid andra bolags bord.** Scouts lobby är den gemensamma. Ledarens tolkning, tills Jakob säger annat: ett bolags egna spelare spelar bara hos sitt bolag, avräkningen sparar både spelarens och spelets bolag, och chefens siffror räknas på spelets bolag.

En utomstående granskning av PR #1335, som Jakob skickade vidare samma kväll, lade till tre saker. Alla tre förs in i målbilden:

- **Raderingsdomar som kom genom gruppbeslut kontrolleras före radering.** Gjort i etapp 2d: efter slutdomarna vilade 1 484 av de 2 264 raderingsdomarna bara på ett gruppbeslut, och varje sådan fil öppnades (se Etapper, 2d).
- **Det delade bordets beroende av filmens tidsberäkning löses innan filmkedjan raderas.** `services/game/games/blackjack/table/coordinator.mjs:12` läser i dag `native-room-game-budget.mjs`.
- *(Överspelad 29 december, se [målbilden](MALBILD.md) avsnitt 14.)* **Frysningen provas innan stommen mergas,** på en ofarlig merge, och en fungerande återgång behålls till etapp 7.

## Etapper

**0. Ren arbetsyta.** Klar. Den gamla lokala kopian är raderad, en färsk klon av `main` (`09a3002b`) ligger på samma plats och en provläst kopia ligger på D:. Miljöfiler och annat som bara fanns lokalt ligger i kopians mapp `gamla-klonen-lokalt`.

**1. Inventering.** Körfilen startar 22 läsare, 6 granskare och ett sista led som letar luckor. De 18 områdena i scoutgaming täcker alla 2 764 spårade filer exakt en gång. Varje fil hamnar i en grupp med domen IN, RADERA eller OSAKER. Fyra kartor beskriver innehållet (dealrar, bord, bakgrunder), casinos frontend, resten av casino och games. Resultatet skrivs till `nystart/inventering/`, en JSON-fil per område. Ledaren räknar sedan om täckningen mot `git ls-files`.

Produktkraven ovan kom medan körfilen gick. Tre djupläsare (Opus, hög) startades därför vid sidan av och skriver `krav-*.md` i samma mapp: kedjan för dealrar i games, den grå studion i casino, och roller, publicering och ekonomi i scoutgaming.

Resultat, räknat av [sammanstall.mjs](sammanstall.mjs) mot `09a3002b`:

| | IN | RADERA | OSAKER |
|---|---:|---:|---:|
| Läsarnas domar | 556 | 647 | 1 561 |
| Efter motgranskning | 590 | 978 | 1 196 |

- Alla 2 764 filer har exakt en dom. Domen per fil står i [inventering/domar.json](inventering/domar.json), som är facit.
- Granskarna läste 250 stickprov. 78 av dem (31 %) höll inte, och 160 ändringsposter ändrade domen på 496 filer (18 %). Stickproven var riktade mot det som såg osäkert ut, men domar som ingen granskat ska läsas med det i minnet.
- IN betyder att beteendet ska överleva, inte att filen flyttas som den är. Av 219 IN-filer med kod och importer, prov borträknade, importerar 102 något som inte är IN.
- Cirka 700 av de osäkra är redan avgjorda av Jakobs beslut på kvällen den 29 december (skattning). Resten hänger mest på ett val: egna spelversioner i databasen i stället för dagens frysta paket.
- Fyra filer binder ihop allt annat och skrivs på nytt i stället för att flyttas: `services/game/server.mjs`, `apps/admin/lib/studio-native-runtime.mjs`, `packages/studio-registry/server/repository.mjs` och `packages/operators/server/operator-store.mjs`.
- Spelkärnan, det delade bordets lagring, plånboken, spelarinloggningen och behörighetspolicyn har inga importer utanför IN och kan flyttas nästan ordagrant.
- [inventering/luckor.json](inventering/luckor.json) listar det som inte är läst, 30 motsägelser mellan domar, 29 beslut med förslag, 88 beteenden som måste överleva och 26 sökvägar och namn som molntjänsterna låser.
- Inte gjort i etapp 1: inga prov eller byggen är körda på `09a3002b`, och innehållet i Neon, Blob och Render är inte läst.

**2. Målbild.** Körfilen startar tre arkitekter som ritar var sitt mappträd ur olika utgångspunkter (produkten, driften, gränserna), fem läsare som skriver underlag (datamodell, TypeScript och CI, studions format, skyddsnät, frysning) och tre domare som poängsätter förslagen. Allt skrivs till `nystart/malbild/`. Ledaren väger sedan ihop det till `nystart/MALBILD.md`: trädet, gränsreglerna, kontrakten, datamodellen, kedjan, skyddsnätet, frysningen, flyttordningen och besluten. Därefter får varje osäker fil sin slutdom och varje IN-fil sin nya plats. Jakob får trädet och reglerna att säga ja eller nej till.

Etapp 2b, slutdomarna: [importkoll.mjs](importkoll.mjs) räknar vem som importerar vem och skriver läget per område till `nystart/slutdomar/lage/`. Körfilen startar sedan en agent per område, som ger varje osäker fil domen IN eller RADERA och säger hur varje IN-fil tas om hand (flytta, bind om eller skriv om), och en motläsare per område som försöker fälla domarna. Resultatet skrivs till `nystart/slutdomar/`.

Slutdomarna, räknade av [sammanstall.mjs](sammanstall.mjs):

| | IN | RADERA | OSAKER |
|---|---:|---:|---:|
| Efter motgranskningen i etapp 1 | 590 | 978 | 1 196 |
| Efter slutdomarna | 500 | 2 264 | 0 |

- Av de 500 som går in flyttas 84 nästan ordagrant, 263 binds om och 153 skrivs på nytt med den gamla filen som facit. 144 av de 500 är provfiler och 16 är fixturer till proven.
- 1 179 osäkra filer fick RADERA och 17 fick IN. 112 filer som stod som IN fick RADERA, de flesta för att deras uppgift hör till film, tal, solobordet eller paketkedjan. 5 gick från RADERA till IN.
- Motläsarna ändrade domen på 15 filer. Ledaren ändrade 3 till RADERA ([slutdomar/ledaren.json](slutdomar/ledaren.json)): de signerade kommandona från Admin till motorn ersätts av databasfunktioner. Ledaren bytte också sätt på 1 fil från flytta till bind om: revisionskedjan läser skons regler, som hör till spelet och inte till grunden.
- Importkontrollen efter slutdomarna: ingen fil med sättet flytta importerar en fil som raderas. 189 filer som ska in gör det (120 binds om, 69 skrivs om), i 667 importer mot 315 filer som raderas. 274 relativa importer gick inte att följa med maskin: 217 står i filer som raderas, 55 i filer som binds om och 2 i filer som skrivs om. De 57 står i [slutdomar/krockar.json](slutdomar/krockar.json) och löses när filen tas in.
- Lägesfilerna i `slutdomar/lage/` skrivs om varje gång importkontrollen körs. De visar därför läget efter slutdomarna, inte det läge som agenterna läste.

Etapp 2c, målbilden: ett eget arbetsflöde skrev [MALBILD.md](MALBILD.md). En skribent fick förslagen, underlagen, domarna och ledarens avgöranden, en läsare tog fram vad som ändrats i games ([malbild/games-delta.md](malbild/games-delta.md)), och fyra kritiker prövade utkastet mot koden, mot Jakobs beslut, mot byggbarheten och mot underlagen (`malbild/kritik-*.md`). De lämnade 75 fynd, och 126 prövade påståenden höll. Skribenten förde in nästan alla, avvisade sex delar med skäl och lämnade femton punkter till ledaren, bland dem personnamnen, som ledaren rättade. Ledaren förde sedan in Jakobs tre sista besked, de slutliga antalen och svaren på granskarens tre punkter.

- **Namn på verkliga personer** ur casino och games är bytta mot neutrala beteckningar i underlagen och i etapp 1:s filer.
- **Ledarens avgöranden** står i målbildens avsnitt 14, med vem som sa annat. Där målbilden och det här protokollet säger olika gäller målbilden.

En fristående granskning av etapp 2 (Opus, hög) lämnade 15 fynd: 4 fel, 6 luckor och 5 småsaker. Alla 15 är åtgärdade. De tyngsta var att svaret om raderingsdomarna lovade mer än som var gjort, att ingen lista sa var varje fil hamnar, och att två underlag sa emot beslutet om Scouts spelare.

Etapp 2d, raderingskontrollen och flyttlistan, kom ur de fynden:

- [sparkoll.mjs](sparkoll.mjs) räknar hur varje raderingsdom har prövats och skriver [slutdomar/spar.json](slutdomar/spar.json). Före etapp 2d var 780 av 2 264 prövade var för sig, och 1 484 vilade bara på ett gruppbeslut.
- Körfilen delade de 1 484 i 26 omgångar ([slutdomar/omgangar.json](slutdomar/omgangar.json)), och en agent per omgång öppnade varje fil. 22 raderingar fälldes. Två domare avgjorde dem: ingen fil ska in, 2 raderingar håller som de är, och 20 filer bar ett krav som inte fanns någon annanstans.
- De 20 kraven står i [slutdomar/KRAV.md](slutdomar/KRAV.md), med platsen där provet ska skrivas. Det som agenterna såg men som inte är krav står i [slutdomar/raderingskoll/IAKTTAGELSER.md](slutdomar/raderingskoll/IAKTTAGELSER.md).
- Tolv agenter skrev flyttlistan: ny plats, etapp och steg för var och en av de 500 filerna ([flyttlista/LISTA.md](flyttlista/LISTA.md)). [flyttkoll.mjs](flyttkoll.mjs) kontrollerar att varje fil står exakt en gång, att platsen finns i trädet, att läsriktningen följer reglerna och att ingen fil tas in före det den läser.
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

**4. Kärnan in.** Spelmotorn flyttas in först, med sina beteendeprov: regler, slump, sko, utfall, konton, sessioner, plånbok och bolagsgränser.

**5. Ytorna in.** Inloggning med rollval, entré, lobby och spelbord med casinos utseende, sedan spelbolagets yta och chefens översikt. En yta i taget, grupperad efter ansvar.

**6. Studion.** Utvecklarens yta byggs från games och casinos grå studio: input, GLB-docka, rigg, rörelser, val av bord och bakgrund, sparad konfiguration och publicering som spel.

**7. Drift.** Databasen döps om, de gamla tjänsterna, lagren, GPU-platserna och hemligheterna raderas efter Jakobs ja, och en hand spelas online.

**8. Slutstädning.** `nystart/` raderas. Reglerna och dokumenten får sin slutliga form.

## Så körs körfilerna

```
Workflow({
  scriptPath: "<arbetskopia>/nystart/korfiler/<fil>",
  args: { ... }
})
```

| Körfil | Gör | Argument |
|---|---|---|
| `etapp-1-inventering.mjs` | 22 läsare, 6 granskare och ett sista led | `etapp`, `scout`, `casino`, `games`, `sha`, `ut` |
| `etapp-2a-underlag.mjs` | 3 förslag, 5 underlag och 3 domare | `etapp`, `scout`, `casino`, `games`, `nystart`, `sha`, `ut` |
| `etapp-2b-slutdomar.mjs` | en slutdom och en motläsare per område | `etapp` (`'2b'`), `scout`, `casino`, `games`, `nystart`, `sha` |
| `etapp-2c-malbild.mjs` | skribent, läsare av games, fyra kritiker och slutversion | `scout`, `casino`, `games`, `nystart`, `sha` |
| `etapp-2c-sidoprov.mjs` | facit och telefonprov | `scout`, `casino`, `games`, `nystart`, `sha`, `arbete` |
| `etapp-2d-raderingskoll-flyttlista.mjs` | raderingskontroll, flyttlista och två domare | `rot`, `sha`, `omgangar`, `uppdrag` |

Sökvägarna är absoluta och gäller den dator som kör. Agenterna läser huvudcheckouten eller den frysta commiten och skriver resultatet till arbetskopian som etappen committas från. Arbetskopian ligger utanför projektmappen. Körfilen kan inte läsa filer själv, så listor skickas in som argument: `omgangar` skrivs av `node nystart/sparkoll.mjs --omgangar` och `uppdrag` av `node nystart/flyttkoll.mjs --uppdrag`. Formatet på etappens filer står i körfilens uppdragstexter.

Efter en körning räknar ledaren om med fyra skript, i den här ordningen, från arbetskopians rot:

```
node nystart/sammanstall.mjs <fryst commit>
node nystart/importkoll.mjs <arbetskopians rot>
node nystart/sparkoll.mjs
node nystart/flyttkoll.mjs
```

## Logg

- 29 dec 2026: Etapp 0 klar. Lokalt fanns inga opushade commits och inga stashar. En worktree och två gamla överlämningar från november försvann med den gamla kopian; grenen bakom worktreen ligger kvar på GitHub som PR #1319.
- 29 dec 2026: Etapp 1 startad med körfilen.
- 29 dec 2026: Sessionen startades om mitt i körningen. Körfilen återupptogs med samma körnings-id; 15 färdiga områden låg kvar i cachen och 7 kördes om. De tre djupläsarna återupptogs och skrev sina `krav-*.md`.
- 29 dec 2026: Alla 22 läsare klara. Ledarens egen räkning mot `git ls-tree` på `09a3002b`: 2 764 av 2 764 filer i exakt en grupp, inga dubbletter, inga okända sökvägar. Domar före motgranskning: IN 556, RADERA 647, OSAKER 1 561.
- 29 dec 2026: Jakob sa ja till ledarens fyra val och lade till uppdelningen per spel och per innehållsslag (se Beslut).
- 29 dec 2026: Etapp 1 klar. 29 agenter, 0 fel. Sex granskare läste 250 stickprov och ändrade domen på 496 filer; två granskare var oense om en fil, som står kvar som OSAKER. En fristående granskning av PR:en räknade om alla domar med eget skript och fick samma svar. Mappen `material` i games (26 GB utanför Git, enda källan till rörelser och dockor) finns i Jakobs kopia på D: från samma dag.
- 29 dec 2026: Etapp 1 mergad till `main` som PR #1335 (`84e9bc44f`). Jakob lade till att nästan alla prov och hela CI görs om.
- 29 dec 2026: Etapp 2 startad med körfilen: 3 arkitekter, 5 underlag och 3 domare, 11 agenter.
- 29 dec 2026: Jakob svarade på de fem frågorna (se Beslut). `scoutgaming-studio-worker` på Render har nu automatiskt bygge av (`autoDeploy=no`, läst tillbaka). Tjänsten var redan pausad, liksom `scoutgaming-preview-engine`; inga betalda studiojobb kan alltså köra i dag.
- 29 dec 2026: `main` har varit röd i CI vid varje push sedan 18 november (#1330): dokumentkontrollen pekar på en rad i `tools/ci-changes.mjs` som inte finns kvar. Lagas inte, eftersom kontrollen raderas i etapp 3. Vercels bygge är grönt.
- 29 dec 2026: Etapp 2, första delen klar: 11 agenter, 0 fel. Domarna gav förslaget driften 67 poäng, produkten 62 och gränserna 56; två av tre röstade på driften, den tredje på produktens skal med driftens lösningar.
- 29 dec 2026: Importkontrollen körd mot domarna: 663 importer går från en IN-fil till en fil som inte är IN, och 97 filer med domen RADERA läses av minst en IN-fil. Slutdomarna startade med 18 områden och 18 motläsare.
- 29 dec 2026: Neon och Blob tömda efter Jakobs ja, se [tomning.md](tomning.md). Spelmotorn `croupier-v3` pausad på Render.
- 29 dec 2026: Målbilden skrivs av ett eget arbetsflöde: en skribent med ledarens avgöranden, en läsare som tar fram vad som ändrats i games, fyra kritiker och en slutversion. Två prov körs vid sidan av: facit (dagens skyddsprov körda på `09a3002b` i arbetskopian `scoutgaming-arbete/facit-09a3002b`, resultat i `nystart/facit/`) och telefonprovet (en lätt, bakad docka mätt i en telefons webbläsare, rapport i `nystart/malbild/telefonprov.md`).
- 29 dec 2026: Etapp 2b klar: 36 agenter, 0 fel. Slutdomar IN 503, RADERA 2 261, OSAKER 0. Jakob svarade på två frågor ur slutdomarna och bestämde att games hämtas ur kopian på D: (se Beslut).
- 29 dec 2026: Målbilden skriven. Arbetsflödet körde 7 agenter utan fel: utkast, läsning av games, fyra kritiker och en slutversion. Ledaren läste hela målbilden, förde in Jakobs besked (Scouts spelare vid andra bolags bord, bara Jakob ändrar `main`, games ur kopian på D:) och räknade om domarna: IN 500, RADERA 2 264.
- 29 dec 2026: Games-agenten meddelade genom Jakob att `c639131` är pushad och att ännu en ändring ligger lokalt. Målbilden står kvar vid kopian på D: (`ef1210e`); det nyare tas in som egna uppdrag.
- 29 dec 2026: De två sidoproven klara. Facit: 200 provfiler körda på `09a3002b`, alla gröna, 82 körningar med fasta frön identiska två gånger; ett fall som CI alltid hoppar över är rött (en stängd spelare som inte ska kunna öppnas igen har aldrig provats). Resultat och skript i [facit/](facit/LAS-MIG.md). Telefonprovet: 60 bilder per sekund med processorn strypt sex gånger och 2,1 MB hämtning, men grafikkortet ströps inte och en riktig telefon är omätt ([malbild/telefonprov.md](malbild/telefonprov.md)).
- 29 dec 2026: En fristående granskning av etapp 2 gav 15 fynd, alla åtgärdade. Körfilerna för etapp 1 till 2d ligger nu i `korfiler/`.
- 29 dec 2026: Etapp 2d klar: 40 agenter, 0 fel. 1 484 raderingsdomar öppnade, 22 fällda, 0 filer tillbaka och 20 krav sparade. Flyttlistan täcker alla 500 filer. Slutliga tal: IN 500 (flytta 84, bind om 263, skriv om 153), RADERA 2 264. Etapp 2 står på 95 % och väntar på Jakobs ja.
