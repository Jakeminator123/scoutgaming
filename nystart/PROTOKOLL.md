# Nystart: protokoll

Scoutgaming byggs om från en ren stomme i samma repo. Protokollet säger var vi är, vad som körs härnäst och vilka reglage Jakob ställer. [Körfilerna](korfiler/) kör agenterna, en fil per etapp eller delsteg. Protokollet och körfilerna uppdateras när en etapp blir klar, och hela mappen `nystart/` raderas i sista etappen.

**Läge 29 december 2026, natt: 31 % totalt på `main`. Etapp 0 till 3 är klara. Etapp 4 och 5 byggs samtidigt i egna arbetskopior. Av kärnan är databasen (steg 1) och spelkärnan (steg 2) byggda, granskade eller under granskning, och omlagda på `main`; dörrarnas ändringar förs in innan de går in. Signeringen och realtidskanalen (steg 7 del 0a, B och C) är byggda och granskas. Av ytorna ligger tre av 54 PR:er på `main` (beroendena för scenen i 3D och för utseendet), och tre led byggs: utseendet med entrén, provsidan, och gränserna med måtten. Före etapp 6 är ett underlag klart, om studion och korten, och ett skrivs, om hur klippen tillverkas.**

## Läge

| Etapp | Vad | Vikt | Klart | Klart när |
|---|---|---:|---:|---|
| 0 | Ren arbetsyta | 3 % | 100 % | Lokal klon är lika med GitHubs `main` och kopian på D: är provläst |
| 1 | Inventering | 10 % | 100 % | Varje spårad fil har en dom, casino och games är kartlagda och domarna är motgranskade |
| 2 | Målbild | 10 % | 100 % | Jakob har sett det nya mappträdet och de nya reglerna och sagt ja |
| 3 | Ny stomme på `main` | 7 % | 100 % | `main` innehåller bara stommen: regler, CI, verktyg och tomma ytor |
| 4 | Kärnan in | 25 % | 0 % | Spelmotor, konton, plånbok och bolagsgränser ligger i nya strukturen i TypeScript med gröna beteendeprov |
| 5 | Ytorna in | 25 % | 6 % | Inloggning med rollval, entré, lobby, spelbord, spelbolagets yta och chefens översikt fungerar, med casinos utseende |
| 6 | Studion | 10 % | 0 % | En dealer kan skapas från input till publicerat spel i den nya studion |
| 7 | Drift | 7 % | 0 % | Vercel och Render bygger från de nya sökvägarna och en hand är spelad online |
| 8 | Slutstädning | 3 % | 0 % | `nystart/` är raderad och inga undantag finns kvar |

Vikterna är en skattning av arbetsmängd. Totalen är summan av vikt gånger klart. Klart räknar bara det som ligger på `main`. Etapp 5 räknas i PR:er: 3 av 54 är inne. Byggt i arbetskopior men inte inne: omkring 40 % av etapp 4 (skattning).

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

- **Dealern visas i 3D direkt i spelarens webbläsare, inte som film.** Det kräver en lätt spelvariant av dockan; dagens väger 54 till 81 MB. *Överspelat sent 29 december: scenen stöder både docka och filmklipp, och den publicerade scenversionen avgör.*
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
- *(Ändrad 29 december sen natt, se längre ned: koden läses nu ur en ny fryst kopia på `4819a13`, och `material/` ur den här kopian.)* **Games hämtas ur kopian på D:,** `Games-sakerhetskopior\Games-20261229-ef1210e\games` (commit `ef1210e`, med mappen `material`). Det är samma commit som kartan och kravrapporten lästes på. Jakob arbetar vidare med småförbättringar i games, och de läggs in efteråt. Ingen arbetar i kopian; den läses bara.
- **Bara Jakob ändrar `main`** i nuläget. Grenvakten släpper bara in hans konto.
- **Scouts spelare får spela vid andra bolags bord.** Scouts lobby är den gemensamma. Ledarens tolkning, tills Jakob säger annat: ett bolags egna spelare spelar bara hos sitt bolag, avräkningen sparar både spelarens och spelets bolag, och chefens siffror räknas på spelets bolag.

Jakob, sent samma kväll, på listan över det som väntade på honom: "ja", "ja", "ja".

- **Ja till trädet och de tio reglerna** i målbildens avsnitt 2 och 4. Etapp 2 är klar, och etapp 3 raderar all gammal kod från `main`.
- De två andra ja:na gäller sådant som redan är gjort: Neon och Blob är tömda, och Render-workern bygger inte längre av sig själv.
- **En yta som binder ihop studion med scenen.** Jakobs ord: "en yta som sammanbinder typ som det som är 'studio' i casino idag, men med det som typ är 'scenen'. Men du får ganska fria händer faktiskt." I ytan ska man kunna lägga in den gröna bordsbakgrunden, studiobakgrunden och alla andra bakgrunder, och på samma sätt bord, sko och slask. "Framförallt vill jag att man ska kunna spela videoklipp som sätts samman såklart enligt det som idag har med eller som heter 'korten', som ska få en utökad logik. Men att kunna sätta in sin glb som spelas där skulle vara väldigt bra om man är utvecklare på Scoutgaming, utan tvekan."

Ledarens tolkning av det sista, tills Jakob säger annat:

- Ytan är steg 4 i studion, den grå studion. Den byggs ur casinos `studion/` och `scenen/`: bakgrund, bord, sko och slask väljs var för sig, och en runda kan spelas upp i scenen.
- Scenen spelar två slags dealer. Den ena är filmklipp som sätts ihop efter kortens logik, som i casino i dag: spelets händelser blir steg mellan ankare, en väljare tar personens klipp, och korten ritas som ett eget lager under filmen, så att handen täcker kortet (`casino: filmen/spel/spelordnare.ts`, `filmen/spel/vagvaljare.ts`, `studion/sidor/components/spelet/SpelView.tsx`). Den andra är utvecklarens GLB-docka med sina rörelser.
- Frågan om dealern visas som 3D direkt eller som film får alltså svaret båda. Scenen säger vilket slag den har.
- Beslutet att film inte är med ändras så här: scoutgamings gamla filmkedja raderas som planerat, men filmklipp kommer tillbaka på casinos sätt. Tal och AI-dealer är fortfarande inte med.
- Stommen och kärnan ändras inte. Målbildens avsnitt 8 har fått ett tillägg, och ett eget underlag om scenytan skrivs före etapp 5.

Jakob, senare samma kväll, efter att ha läst tolkningen:

- **Tolkningen av scenytan är rätt.** Bakgrund, bord, sko och slask väljs var för sig. Scenen stöder både filmklipp och GLB. **Den publicerade scenversionen avgör vilket format spelaren möter.** Båda formaten använder samma spelhändelser, kortlogik, rörelseschema och ankare. Scoutgamings gamla filmkedja raderas fortfarande.
- **Rörelser och rättigheter.** Rörelserna är bearbetade data på en egen docka. Målet är att inga ursprungliga filmsekvenser, röster, igenkännliga utseenden eller personliga ansiktsuttryck återges. Ursprunget sparas för spårbarhet, i tre led som hålls isär: referensmaterial, bearbetade rörelsedata och det egna slutresultatet. Det här ska inte bromsa bygget. Kommersiella rättigheter bedöms för sig inför skarp publicering.
- **Git-historiken skrivs inte om** i det här skedet. Den nya namnstandarden gäller framåt.
- **Kvalitetskrav:** film och GLB ska gå på samma rörelseschema. Omsplit till fyra händer per spelarplats ska provas. En rörelse som saknas får aldrig påverka spelets utfall eller saldot.
- **Ett isolerat prov på Vercel görs före stommens merge,** eftersom strukturen ändras så mycket.
- Arbetssätt, etapper och ledarens självständighet står kvar.

Jakob, 29 december kväll, medan stommen granskades:

- **"Det går segt i mellanlägena."** Ledaren lät därför etapp 4 börja på en ögonblicksbild av stommen medan stommen granskas (se Ledarens avgöranden under Etapper).
- **Ja till en Actions-policy för grenvakten.** GitHub spärrar `pull_request_target` i publika repon. Policyn släpper fram bara filen `.github/workflows/foreign-branch-guard.yml` och bara den händelsen. Inlagd och provad samma kväll: vakten blev grön på PR #1336.
- **CI och tester får lösas upp så som ledaren vill, så att arbetet inte segas ned.** Ledarens tillämpning: provgrenen hos GitHub med tre avsiktliga fel stryks, eftersom felen redan fälls lokalt och 24 trasiga versioner av arbetsflödena fälls av provet. CI har två snabba jobb och grenvakten. En PR får en granskningsomgång. Tre granskare och mutationsprov används bara där det rör pengar, spelutfall och behörighet, och de skydden behålls.
- Jakob frågade vad Director och OpenClaw är. Svaret: de bär bara chatt och tal, som inte finns i första versionen. Ledaren rekommenderade att pausa båda nu; Jakob har inte svarat.

En utomstående granskning av PR #1335, som Jakob skickade vidare samma kväll, lade till tre saker. Alla tre förs in i målbilden:

- **Raderingsdomar som kom genom gruppbeslut kontrolleras före radering.** Gjort i etapp 2d: efter slutdomarna vilade 1 484 av de 2 264 raderingsdomarna bara på ett gruppbeslut, och varje sådan fil öppnades (se Etapper, 2d).
- **Det delade bordets beroende av filmens tidsberäkning löses innan filmkedjan raderas.** `services/game/games/blackjack/table/coordinator.mjs:12` läser i dag `native-room-game-budget.mjs`.
- *(Överspelad 29 december, se [målbilden](MALBILD.md) avsnitt 14.)* **Frysningen provas innan stommen mergas,** på en ofarlig merge, och en fungerande återgång behålls till etapp 7.

Jakob, 29 december natt, på listan över det som behöver hans ja i molnet, och med tankar om studion:

- **"Det du föreslår låter rimligt och bra."** Ledarens tillämpning: ja till ett eget Vercel-projekt för studion, till provkonton och två demospel i molndatabasen, till två fillager och till ett konto hos en mejltjänst. Var och en görs först när en leverans behöver den, och ledaren säger till då. Spelservern på Render väntar tills han har sett månadskostnaden.
- **Två ytor som hänger ihop.** Han kallar det själv en tanke och inget beslut: studion som ett eget projekt i en undermapp, och en yta till där en dealer skapas som GLB eller 3D-docka. Steg 1 och 2 i games ska aldrig bygga sitt tänkta steg 3. Den färdiga dockan kommer in i studion. Först där väljer man nivåer eller klippsekvenser, kvalitet och metod (till exempel ankarbilder och 3D-docka), finlirar och publicerar.
- **Den interna vyn ska bli mycket snyggare** än gamla `/admin`. Det här och nästa punkt är enligt honom "bra att ta fasta på".
- **Korten.** Klipp ska kunna läggas i kort på ett smart och logiskt sätt. Varje klipp har tydliga direktiv: ankaret det går från och slutar vid, stadiet, och ofta en läsbar sträng. Klipp ska kunna raderas och på sikt punktbeställas, också som varianter som slumpas in eller styrs av en regissör utifrån.

Ledarens tillämpning: ett underlag skrivs med `korfiler/underlag-studio-kort.mjs` och förs in i målbilden när det är klart. Mycket finns redan i [scenytan](malbild/scenytan.md): ankare med version, förval, variant och bortvald, och trappan när ett klipp saknas. Inget som byggs just nu ändras. Klippets fält och kartan hör till leveranser i 5.1 som inte är påbörjade, och beställningen av klipp hör till etapp 6.

Jakob, 29 december sen natt, om hur klippen tillverkas och om GPU-workern. Om klippen säger han själv att det är rörligt och inte hugget i sten:

- **Nivåerna är grunden.** Nivå 1, 2 och 3 i games innehåller ungefär alla klipp som behövs för en standard där allt flyter. Fler varianter kommer längs vägen. Han arbetar själv vidare i games och säger att det är rörligt.
- **Inte casinos grunddocka som måttstock.** Den är bra, men nya dockor blir konstigt anpassade efter den. Han vill kanske hellre utgå från rörelsefilerna i games, som numera kanske bättre motsvarar det som får dealern att röra sig.
- **Metoden, som han minns den.** En grunddealer som GLB ställs i 10 till 15 ankare. Tre bilder av personen ger verklighetstrogna ankarbilder, som sparas. Sedan spelas hela sekvenser in med dockan, så att ingen tagning stannar mitt i en giv, och klippen kapas vid ankarna. Han är inte säker på hur ankarpassagerna märks. Given till första kortet på plats 1 till 7 spelas in, och övriga kort görs genom efterarbete där kortet hamnar lite högre upp. Split kräver en egen inspelad rörelse. Det första utdelningsklippet ska kunna bli förlaga för en hel ny uppsättning. "Gräv djupt i detta utan att göra det onödigt komplicerat."
- **Var logiken finns.** I games, och i en mapp hos honom med ett bra klipp och allt som gjorde det.
- **`moving-gpu-worker` raderas inte.** Den hålls uppe tills vidare, eftersom den kan komma att användas.

Ledarens tillämpning: games är fryst på nytt vid `4819a13` (fem commits efter `ef1210e`, i riggen, händerna och måtten). Koden läses ur den kopian från och med nu, och `material/`, som ligger utanför Git, ur kopian på `ef1210e`. Det ändrar beslutet ovan om att games tas ur kopian på D:, och grunden är hans ord om var logiken finns. Han arbetar vidare i games; nästa frysning görs när han säger till eller när ett underlag kräver det. Ledaren har läst mappen med det bra klippet: det gjordes med casinos filmkedja, i en tagning på 11 sekunder med tio bilder och dockans film som förlaga, och kapades vid ankarna till tio klipp. Ett underlag om metoden skrivs med `korfiler/underlag-klippmetod.mjs` och förs in i målbilden tillsammans med underlaget om studion och korten. Figurmodellen och bakningen (5.1 F5 och F10) väntar på underlaget, och måtten (F9) byggs mot den nya kopian. GPU-workern: paketet, GPU-platserna som kör det, deras mallar, läsnyckeln och nycklarna till RunPod står kvar. Han nämnde bara workern; att resten räknas dit är ledarens tolkning. Platserna har 0 som högsta antal arbetare, så de står kvar men kör inget förrän talet höjs. Paketets kostnad är inte kontrollerad. [Driftregistret](drift.md) och målbildens avsnitt 11 är ändrade. Inget av det raderas utan ett nytt ord från honom.

Underlaget om studion och korten blev klart samma natt: [studio-och-kort](malbild/studio-och-kort.md). Tre kritiker prövade det; 65 av deras fynd är införda och 1 är avvisat. Förslaget i korthet: en app för utvecklaren med två avdelningar, *Skapa dealer* och *Studion*. En godkänd docka lämnas över, och bakningen av rörelser flyttar till studion. Rutan heter *klippkort* och ytan *kartan*. Den läsbara raden byggs alltid ur klippets fält. Ett klipp kan inte raderas så länge ett spel använder det. Det är ett underlag och inget beslut: ändringarna i målbilden och planerna förs in i en egen PR tillsammans med klippmetoden, och dess sex frågor ställs till Jakob då. En sak är redan införd, eftersom den byggs nu: kortplatser skrivs alltid med hand, till exempel `P2H1C1`, i måtten (5.1 F9).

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

**7. Drift.** Databasen döps om, de gamla tjänsterna, lagren och hemligheterna raderas efter Jakobs ja (GPU-workern och nycklarna till RunPod står kvar tills vidare), och en hand spelas online.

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
| Etapp 5 väntar inte på etapp 4 | Ytorna byggs i led med `korfiler/etapp-5-led.mjs`: leveranser som bygger på varandra går i samma arbetskopia, en commit och en PR var. Först går det som inte behöver kärnan: 5.0 (beroenden, utseendet med entrén, visningen) och 5.1 (beroenden, `prov/klick`, gränserna, måtten, sedan bordet, figurmodellen, bakningen, dealern och korten). |
| Etapp 4, ordningen in i `main` | 1, 2, 3, 4 konton, 5 filer, 4 bolag, 5 publicering, 6, 7, 8. Steg 7 går in i flera delar: del 0a, B och C (skelettet, signeringen i `grund/ingress` och realtidskanalen) direkt efter steg 1, eftersom inloggningen i etapp 5 behöver signeringen. Körningen heter `steg-7-a` i kvittomappen. |
| Ändringar tillbaka i steg 1 och 2 | Förplanen kräver femton ändringar i steg 1 och fyra i steg 2 ([dorrar.md](etapp-4/dorrar.md), avsnitt 6). De förs in med `korfiler/etapp-4-in.mjs` efter hopsättningen och före granskningen, så att granskarna läser det som går in och steg 3, 4 och 5 kan grenas från det. |
| Skobeviset | Öppnas också för bolaget, som målbilden säger: ytan `operator` i kanalens krav läggs i etapp 5 (5.3 PR 7), med ett prov att ett annat bolags bord nekas. Planen för 5.3 och dörrarna är rättade efter det. |
| Påfyllningen av demokronor | Etapp 4 behåller dagens regel. En gräns på antalet tas upp med ägaren när bordet går att spela. |
| `ws` | Går in i en egen liten PR före realtidskanalen (steg 7 del C), enligt regeln om nya beroenden. |
| Casino och games under bygget | Agenterna läser bara frysta kopior utanför repot: casino på commit `27cce132d` och games på `4819a13` (det som är spårat i Git; `material/` läses ur den återlästa kopian på `ef1210e`). Ägaren arbetar vidare i de levande mapparna, och det nyare tas in som egna uppdrag. |
| Film med mask | Sidoprovet på dator och på en iPhone säger att formatet håller: bilden blir genomskinlig, filmen startar själv och skarven mellan två klipp är 42 ms på dator och 100 ms på telefonen. Rapporterna ligger i [etapp-5/sidoprov/](etapp-5/sidoprov/telefon-resultat.md). Kvar att mäta: de två mindre formaten, 3D-proven och en enkel Android. |
| Namn ur games | 148 av de 215 spårens id:n bär ett personnamn (8 av de 72 klippen i nivå 1), eftersom spåren är lyfta från en filmad dealer. Namn finns också i spårfilnamn, som fält i en källfil och i kommentarer i tre till. Allt tvättas till neutrala beteckningar vid intaget, namnprovet gäller också bakade filer, och ursprunget behålls i tre led. |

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
| `etapp-3-stommen.mjs` | kedja, sex delar, hopsättning, fyra granskare och rättning | `rot`, `sha`, `casino` |
| `underlag-scenytan.mjs` | fyra läsare, förslag, tre kritiker och slutversion | `nystart`, `casino`, `games`, `ut` |
| `etapp-4-steg.mjs` | ett steg i etapp 4 i en egen arbetskopia: plan, paketskelett, en byggare per del, hopsättning med mutationsprov, tre granskare och rättning | `rot`, `gren`, `nystart`, `facit`, `sha`, `steg`, `namn`, `ledarord`, `underlag`, `del` (när ett steg går in i flera delar) |
| `etapp-4-dorrar.mjs` | förplan för steg 3 till 7: fem planerare, en som jämkar ihop paketens dörrar, två kritiker och slutversion | `nystart`, `facit`, `sha`, `stomme`, `steg1`, `steg2`, `ut` |
| `etapp-4-in.mjs` | gör byggda steg klara för `main` när ledaren lagt om grenen: en agent per steg, eller en per del med åtskilda filer och sedan en som sätter ihop, för in dörrarnas ändringar och ledarens avgöranden och rättar det stommens kontroller fäller, och en annan prövar varje punkt | `nystart`, `underlag`, `steg` (lista med `nr`, `namn`, `rot`, `gren`, `punkter`, `ledarord`, `extra_hog`, `delar`) |
| `sidoprov-etapp-5.mjs` | två sidoprov utanför repot: provsida för film med mask på telefon, och återläsning av games-kopian med egna prov och en bakad docka; en kontrollant per prov | `arbete`, `nystart`, `casino`, `games`, `telefonprov`, `ut` |
| `etapp-5-forplan.mjs` | förplan för ytorna: sex läsare, fyra planerare, en som jämkar ihop dörrarna mot etapp 4, tre kritiker och slutversion | `nystart`, `facit`, `sha`, `casino`, `games`, `stomme`, `e4`, `ut` |
| `underlag-studio-kort.mjs` | underlag före etapp 6 om hur dealerbygget lämnar över till studion och hur klipp läggs i kort, raderas, beställs och styrs: sex läsare, förslag, tre kritiker och slutversion | `nystart`, `casino`, `games`, `facit`, `ut` |
| `underlag-klippmetod.mjs` | underlag före etapp 6 om hur en dealers klipp tillverkas: ankare, ankarbilder, hela sekvenser, kapning, och vad som spelas in och vad som härleds. Sju läsare, metod, tre kritiker och slutversion | `nystart`, `casino`, `games`, `gamesGammal`, `forlaga`, `studiokort`, `ut` |
| `etapp-5-led.mjs` | ett led av leveranser ur en förplan i etapp 5, en i taget i samma arbetskopia: plan, en byggare per del, hopsättning med skärmbilder, granskare (ägarens ögon, gränser, kod), rättning och en lokal commit per leverans. Ledaren öppnar en PR per commit | `rot`, `gren`, `nystart`, `underlag`, `e4`, `casino`, `games`, `facit`, `sha`, `plan`, `port`, `led` (lista med `id`, `namn`, `liten`, `syns`, `extra_hog`, `ord`), `ledarord`, `namnkoll` (ledarens lokala kontroll av namn och sökvägar, utanför repot) |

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
- 29 dec 2026: Jakob sa ja till trädet och de tio reglerna, och beskrev ytan som binder ihop studion med scenen (se Beslut). Etapp 2 är klar, 23 % totalt. Etapp 3 startad med körfilen `korfiler/etapp-3-stommen.mjs` i arbetskopian `scoutgaming-arbete/nystart-etapp-3`, där allt gammalt utom `nystart/` är borttaget.
- 29 dec 2026: Jakob bekräftade tolkningen av scenytan och lade till: den publicerade scenversionen avgör film eller GLB, rörelsernas ursprung sparas i tre led, historiken skrivs inte om, tre kvalitetskrav och ett isolerat prov på Vercel före stommens merge (se Beslut).
- 29 dec 2026: Underlaget om scenytan klart (9 agenter, 54 fynd från tre kritiker, inget avvisat i sin helhet) och infört som [malbild/scenytan.md](malbild/scenytan.md).
- 29 dec 2026: Stommens hopsättning grön. Granskaren av CI fann att GitHub spärrar `pull_request_target` i publika repon; ledaren bekräftade det på körningens sida och bad Jakob om en Actions-policy.
- 29 dec 2026: Etapp 4 startad i förväg på en ögonblicksbild av stommen: steg 1 och 2 byggs i var sin arbetskopia med `korfiler/etapp-4-steg.mjs`, och steg 3 till 7 planeras med `korfiler/etapp-4-dorrar.mjs`.
- 29 dec 2026: Jakob sa ja till Actions-policyn; den är inlagd och grenvakten startar igen. Det isolerade provet på Vercel är gjort: ett förhandsbygge av stommen i projektet `scoutgaming` byggde båda tjänsterna, sidan svarade och `/shared-room/halsa` gav 200. Den publika adressen rördes inte.
- 29 dec 2026: Två sidoprov före etapp 5 startade (`korfiler/sidoprov-etapp-5.mjs`) och förplanen för ytorna (`korfiler/etapp-5-forplan.mjs`). Sex arbetsflöden går samtidigt: stommens rättning, etapp 4 steg 1 och 2, förplanen för steg 3 till 7, sidoproven och förplanen för etapp 5.
- 29 dec 2026: Stommen delad i två PR:er, så att `main` byts utan att vänta på rättningen av de 51 fynden (se Ledarens avgöranden).
- 29 dec 2026: **Stommen mergad som PR #1337 klockan 19:44 UTC.** Checkarna var gröna på under en minut (69 prov, bygge, grenvakt). Vercel byggde `main`: den publika adressen visar sidan och `/shared-room/halsa` svarar med mergens commit. Huvudkopian är snabbspolad. PR #1336 (etapp 2) följde med och står som mergad. Jakob har pausat Director och OpenClaw på Render; alla fem tjänster där är pausade.
- 29 dec 2026: Rättningen av stommens granskning klar: 51 fynd, 47 åtgärdade, 4 avvisade, 10 saker till ledaren (avgjorda under Ledarens avgöranden eller lagda på etapp 4 och 5). Går in som PR:en efter stommen, som också är första provet av den nya grenvakten från `main`. Etapp 3 är klar, 30 % totalt.
- 29 dec 2026: Huvudkopian städad: de gamla mapparna `apps`, `services`, `tools` och `.cache` innehöll bara installerade paket och byggrester och är borta. Arbetskopiorna för etapp 2 och stommen är borttagna. Förplanen för steg 3 till 7 kräver nio små ändringar i steg 1 och fyra i steg 2; de förs in med `korfiler/etapp-4-in.mjs` när stegen är byggda och omlagda på `main`.
- 29 dec 2026: Förplanen för steg 3 till 7 klar ([etapp-4/](etapp-4/PLAN.md)): fem planer, en gemensam överenskommelse om dörrarna och två kritiker med 33 fynd, varav 32 åtgärdade och 1 avvisat. Förplanen för ytorna klar ([etapp-5/](etapp-5/PLAN-5.md)): 54 PR:er, varav 36 syns för ägaren, och omkring 41 000 rader med prov (skattat).
- 29 dec 2026: De två sidoproven före etapp 5 klara ([etapp-5/sidoprov/](etapp-5/sidoprov/filmprov.md)). Kopian av games går att återläsa och baka, och film med mask är genomskinlig i webbläsaren. Ägaren körde filmprovet på en iPhone: allt utom första bilden i det största formatet klarar gränserna.
- 29 dec 2026: Datorn startades om mitt i fyra arbetsflöden, eftersom systemets kärnminne hade vuxit till 42 av 64 GB efter fem dagars drift. Flödena återupptogs med samma körnings-id och samma argument; bara de fyra avbrutna agenterna kördes om.
- 29 dec 2026: Rättningen av stommen mergad som PR #1338, första PR:en som den nya grenvakten prövade från `main`. Etapp 3 är klar.
- 29 dec 2026: Etapp 4 steg 1 hopsatt: 206 databasprov gröna tre gånger i rad, och nio medvetna fel i schemat, rollerna och poolen fälldes alla av proven. Grenen är omlagd på `main` utan krockar, och de femton ändringarna förs in av tre agenter med åtskilda filer. Steg 2 är hopsatt och granskas. Steg 7 del 0a, B och C byggs.
- 29 dec 2026: Etapp 5 startad med `korfiler/etapp-5-led.mjs` i två arbetskopior: led 5.0 (F1, PR 1, 6a, F2, 6b) och led 5.1 (F1 till F4 och F9).
- 29 dec 2026: En fristående granskning av PR:en med planerna gav 9 fynd, inget som stoppade. Rättat i samma PR: tre fel i `korfiler/etapp-5-led.mjs` (namnsökningen läste bara diffen och missade nya filer, en gammal commit kunde tas för en ny, och en leverans kunde committas ogranskad), fyra oklarheter i protokollet, skobeviset i planen för 5.3, och ett fullständigt personnamn som låg i inventeringen sedan etapp 1.
- 29 dec 2026: PR #1339 mergad: planerna för etapp 4 och 5, körfilerna och protokollet ligger på `main`. Jakob sa ja till listan över det som behöver göras i molnet och lämnade tankar om studion, den interna vyn och korten (se Beslut). Underlaget om studion och korten startat med `korfiler/underlag-studio-kort.mjs`.
- 29 dec 2026: PR #1340 och #1341 mergade: beroendena för scenen i 3D (5.1 F1 och F2). Etapp 4 steg 2 är byggt, granskat och rättat (310 prov, 309 gröna, 0 röda, 1 överhoppat; mutationsprovet fällde alla ändringar) och omlagt på `main`, och dörrarnas ändringar förs in.
- 29 dec 2026: Jakob beskrev hur klippen ska tillverkas och sa att `moving-gpu-worker` ska stå kvar (se Beslut). Games fryst på nytt vid `4819a13`. Underlaget om metoden startat med `korfiler/underlag-klippmetod.mjs`.
- 29 dec 2026: PR #1342 mergad: beroendena för utseendet (5.0 F1), den tredje av 54 PR:er i etapp 5. Underlaget om studion och korten klart (se Beslut). Etapp 4 steg 1: de femton ändringarna ur dörrarna är införda och prövade (19 av 19 punkter, 228 databasprov gröna). En fristående granskning av ledarens PR gav 13 fynd, alla rättade i samma PR.
