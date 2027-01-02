# Verktyg

Här ligger bara det som CI, hooken, en leverans eller en utrullning startar. Verktygen har inga egna beroenden och körs direkt av Node.

| Fil | Gör | Startas med |
|---|---|---|
| `granser.ts` | Läser alla importer och jämför med `granser.json` i roten: läsriktning, paketens dörrar, vem som får läsa en enskild dörr (`dorrar`), ren kod, egen slump runt spelkärnan, tabellernas ägare, vad webbläsaren och spelservern når och vad spelarens sidor och dealerworkern aldrig når. `spelservernNar` ger filerna i spelserverns kedja, för provet av avbilden | `npm run granser` |
| `form.ts` | Prövar det som inte är importer: att varje rutt är `skyddad()` eller `oppen()` ur `grund/konton`, också varje post i spelserverns lista `tjanster/spelserver/rutter.ts`, att bara `tjanster/spelserver/server.ts` skapar spelserverns server, att `'use server'` och Nexts `pages/` inte används, att varje sida i en yta är `skyddadSida()` eller `oppenSida()` ur ytans `sida.ts`, att ramar och felsidor inte läser `sida.ts`, `miljo.ts` eller `grund/`, att ingen kod som `sitemap.ts` eller `icon.tsx` svarar själv, att `proxy.ts` bara skickar vidare och att `middleware.ts` inte används, att varje mapp har sina delar, att det som Vercel bygger säger sin Node-version, att tjänsterna i `vercel.json` har samma `installCommand` med `--include-workspace-root` och varje tjänsts paket efter `--workspace`, och att ett paket som rotens `tsconfig.json` hoppar över har egen `tsconfig.json` och eget `typer` | `npm run form` |
| `prov.ts` | Kör alla filer som slutar på `.test.ts`. Det är ett fel om en fil inte kör något prov, om ett prov hoppas över, om en `prov/` saknar provfil och om en fil har prov men fel filslut. Undantagen står i `FAR_HOPPAS_OVER`. Utan mapp hoppar den över paketen i `harEgenKorare`: de som använder `@scout/prov-databas` körs av `prov/databas/kor.ts`. Utan mapp körs inte heller proven i `prov/klick/startat`, eftersom de behöver Chrome eller FFmpeg. De nämns, och körs med `node verktyg/prov.ts prov/klick`, i CI av jobben `klick-bordet-1`, `klick-bordet-2`, `klick-sidan-1` till `klick-sidan-5`, `klick-studion-1` till `klick-studion-4` och `klick-film`. Kommandot tar högst en mapp, eller en eller flera provfiler med hela sökvägen. Hela körningen får ta 8 minuter i CI utan mapp, 4 med mapp (klickjobben, som har taket 5) och 25 på en egen dator. Ett prov i `ci.test.ts` kräver att gränsen är kortare än taket för jobbet som kör den | `npm run prov` |
| `ciplan.ts` | Säger vilka jobb i CI som en ändring behöver, och vilka mappar databasjobben kör, se nedan. Listan `JOBB` är jobben och deras kommandon. Skriver ett skäl per jobb i loggen. Ett fel ger alltid alla jobb | Jobbet `plan` i CI |
| `repo.ts` | Säger vad som får ligga i Git: högst 1 MB per fil, inga dockor, spår, medier eller andra binära filer, inga nyckelfiler, inga brutna länkar i Markdown och ingen ny JavaScript | Hooken, och `repo.test.ts` |
| `ci.test.ts` | Prövar att arbetsflödena har rätt checknamn, exakt de steg de ska ha, inga hemligheter och låsta versioner. Ett nytt steg i `ci.yml` läggs till här också. Den prövar även att `npm run kontroll` kör samma kommandon som jobbet `kod` och databasjobben, att planen, jobben och deras villkor hör ihop, att slutjobbet bara godkänner det som lyckades eller som planen inte har med, att skydden kring pengar, utfall och behörighet alltid ger rätt jobb, att delarna av samma kommando tillsammans tar varje fil en gång, att klickjobben har taket 5 minuter, att studions klickprov ryms i sin budget, och att inget paket får köra sitt installationsskript | `npm run prov` |
| `grenvakt.test.ts` | Kör grenvaktens regel ur arbetsflödet med rätt gren, fel gren, fel konto, en push från ett annat konto och en kopia av repot | `npm run prov` |
| `merga.ts` | Mergar en PR när checkarna `CI` och `Foreign branch guard` är gröna och den automatiska granskaren har granskat just den commiten utan olösta fynd. Väntar i upp till 30 minuter, och ber själv om en granskning med `@codex review` om ingen har börjat efter 45 sekunder, samtidigt som checkarna går. Det ber högst en gång per körning, och bara om ingen har bett sedan commiten pushades: en obesvarad begäran på en äldre commit räknas inte. Slutkod 0: mergad. 1: röd check, ny commit, krock eller stängd PR. 2: olösta fynd. 3: tiden tog slut | `node verktyg/merga.ts <nr> <hela commit-id:t>` |
| `avbild.ts` | Jobbet `spelserver`: bygger spelserverns avbild och provar den, se nedan. Överst står reglerna för `tjanster/spelserver/Dockerfile`, `.dockerignore` och avbildens fillista, som `avbild.test.ts` prövar utan docker | `node verktyg/avbild.ts` i CI. Utan docker: `node verktyg/avbild.ts --utan-docker` |
| `utrullning.ts` | Rullar ut spelservern på Render, låst till en commit på `main`. Nekar om databasen inte är klar, eller om tjänsten inte heter `spelserver` och är en `web_service`. Med `--vanta` är den klar först när spelservern svarar med commiten och `/halsa` säger `klar`. Miljön ska ha `RENDER_API_KEY`, `RENDER_ARBETSYTA_ID`, `RENDER_SPELSERVER_ID`, `SPELSERVER_ADRESS`, `SPELSERVER_DATABAS_VARD`, `SPELSERVER_DATABAS_NAMN` och `SCOUT_MIGRATOR_ADRESS` | `node verktyg/utrullning.ts --tjanst spelserver --commit <sha> --produktion`, efter ägarens ja |

`granser.ts`, `form.ts`, `prov.ts`, `ciplan.ts`, `repo.ts`, `merga.ts`, `avbild.ts` och `utrullning.ts` har var sitt prov bredvid sig med samma namn och slutet `.test.ts`.

## Jobben i CI

| Jobb | Kör | Ingår i `npm run kontroll` |
|---|---|---|
| `plan` | `node verktyg/ciplan.ts`: väljer bland jobben under `kod` | Nej |
| `kod` | Typer, lint, gränser, form och proven. Körs alltid, och väntar inte på planen | Ja |
| `bygg` | `npm run bygg`, och startar realtidskanalen | Nej |
| `databas-1` till `databas-4` | `node prov/databas/kor.ts --del 1/4` och så vidare: var fjärde provfil i varje jobb | Ja, som en hel körning utan `--del` |
| `klick-bordet-1` och `klick-bordet-2` | Webbläsarproven av bordet och korten, i maskinens egen Chrome, varannan fil i varje jobb | Nej, det kräver Chrome på datorn |
| `klick-sidan-1` till `klick-sidan-5` | Resten av webbläsarproven, och starten, spelarens väg och rundorna vid bordet genom den startade webben, var femte fil i varje jobb | Nej, det kräver Chrome på datorn |
| `klick-studion-1` till `klick-studion-4` | Studion i Chrome. Den grå studion och proven av studions rutter mot en databas går i det andra, dockan, rörelserna och filmen i det tredje, och egna filer i den grå studion i det fjärde. Filerna räknas upp i jobben | Nej, det kräver Chrome på datorn |
| `klick-film` | Filmproven. Installerar först FFmpeg i låst version | Nej, det kräver FFmpeg på datorn |
| `spelserver` | `node verktyg/avbild.ts`: bygger spelserverns avbild och startar den, i maskinens egen docker | Nej, det kräver docker på datorn |
| `dealerworker` | `node tjanster/dealerworker/prov/avbild.ts`: bygger [dealerworkerns](../tjanster/dealerworker/LAS-MIG.md) avbild, provar FFmpeg i den, startar den och mäter minnet för en tung docka | Nej, det kräver docker på datorn |
| `pythonkedjan` | `node tjanster/dealerworker/python/prov/kedjan.ts`: bygger samma avbild och kör [byggkedjan i Python](../tjanster/dealerworker/LAS-MIG.md#byggkedjan-i-python) i den, utan nät, på en påhittad docka. Körs bara när kedjan, containern eller det som kedjan läser ändras: listan är `PYTHONKEDJAN` i `ciplan.ts` | Nej, det kräver docker på datorn |

Checken `CI` är grön när `plan`, `kod` och alla jobb som planen har med lyckas. Ett överhoppat jobb godkänns bara om planen inte har med det. Jobben går samtidigt, så en körning tar så lång tid som planen och det långsammaste av dem.

### Vad som körs när

| Ändring | Jobb |
|---|---|
| Bara filer under `nystart/`, eller dokument utanför paketen som inget jobb läser | `kod` |
| En fil i ett paket | `kod` och de jobb som når paketet |
| `granser.json` | `kod` och de jobb vars kod namnger filen |
| `package-lock.json`, när bara raderna för våra egna paket är ändrade | `kod` och de jobb som når de paketen |
| Något annat utanför paketen: `verktyg/`, `.github/`, `tsconfig.json`, ett paket utifrån i låsfilen | Alla |
| En PR mot en annan gren än `main`, eller en körning för hand | Alla |
| `main`: en mergad PR | Samma som i PR:en, räknat mot `main` före mergen |
| `main`: en vanlig commit, flera commits i samma push eller fler än två föräldrar | Alla |
| Ett fel i planen | Alla |

- **Så räknas det:** `ciplan.ts` börjar i jobbets provfiler och följer varje sträng som namnger en fil, en mapp eller ett paket i repot. Ett paket som nås räknas helt, med sina `dependencies` i alla led. Ett nytt paket kommer därför med av sig självt. `devDependencies` räknas bara när en fil som jobbet når namnger paketet. Av ett paket i `prov/` som bara har egna dörrar, som `@scout/prov-klick/provdocka`, räknas dörren och det den läser, inte hela paketet.
- **Det planen inte ser** är en sökväg som räknas ut när koden körs, som `join(rot, namn)`. Skriv hela sökvägen i en sträng: `'../../grund/bolag/index.ts'`. Ett prov i `ciplan.test.ts` fäller en ny fil som går upp ur sitt paket utan att säga vart.
- **Databasproven:** berörs högst hälften av provfilerna körs bara mapparna de ligger i. Annars körs alla. Ett databasjobb utan någon fil startar inte.
- **Skydden:** `ci.test.ts` kräver att varje fil utom proven i paketen för pengar, utfall, behörighet och databasen ger alla databasjobb och varje klickjobb som startar allt. Tillkommer ett sådant paket: lägg det i `SKYDDAT` där.
- **Varför kördes jobbet?** Loggen för `plan` har filen som avgjorde, per jobb. Lokalt på en sammanslagning: `GITHUB_EVENT_NAME=pull_request GITHUB_BASE_REF=main node verktyg/ciplan.ts`.
- **Kör allt:** starta `CI` för hand på grenen (*Run workflow*). Gör det på `main` före en utrullning av spelservern: en grön `main` säger bara att det som den senaste mergen berör är grönt.

### När en körning startar

- **En ny push till en PR** avbryter PR:ens gamla körning. På `main` avbryts inget: varje merge får sin egen körning, och den räknar bara sin egen ändring. Är en äldre körning på `main` röd kan felet alltså finnas kvar, fast nästa är grön.
- **En ändrad text i PR:en** startar inget och rör inte checken.
- **Byter PR:en basgren till `main`** är `CI` röd tills PR:en stängs och öppnas igen eller får en ny commit. En PR mot en annan gren provas helt men blir aldrig grön, eftersom den är provad ihop med den grenens kod.

### Ändra jobben

- **Ett nytt jobb:** lägg det i `ci.yml` med `needs: plan` och samma slags `if` som de andra, i `needs` på slutjobbet, och i `JOBB` i `ciplan.ts` med sitt kommando. Saknas något av det blir `ci.test.ts` rött. Ett nytt slags kommando behöver en rad i `starten` i `ciplan.ts`.
- **Delningen:** `--del 2/4` väljer var fjärde fil ur den sorterade listan. En ny provfil hamnar i en del av sig själv. Blir ett jobb för långsamt: lägg till en del.
- **Är något av klickjobben rött:** se [prov/klick](../prov/klick/LAS-MIG.md).

## Avbilden för spelservern

`avbild.test.ts` håller [Dockerfilen](../tjanster/spelserver/Dockerfile) och `.dockerignore` i roten mot det spelservern når, utan docker:

- Dockerfilen jämförs rad för rad med `vantadDockerfil` i `avbild.ts`. Paketen i den kommer ur `spelservernNar`. Når spelservern ett nytt paket säger provet vilka två `COPY` som saknas, och en rad för något den inte når fälls.
- Node i `FROM` är versionen i `engines` i rotens `package.json`, låst med summa. Byts versionen där slås den nya summan upp och skrivs i Dockerfilen.
- `.dockerignore` har raderna i `IGNORERAS`, tar bort varje prov och nyckel, och tar aldrig bort något som spelservern når eller som `karnsumma.ts` räknar.

Jobbet `spelserver` kör `avbild.ts`, som gör resten med docker:

1. Bygger avbilden med en påhittad commit som byggargument.
2. Läser avbilden utan nät: användaren är inte root och kan inte ändra koden, Node är rätt version, och filerna är precis de som Dockerfilen kopierar in ur repot och det `npm ci` installerar. Inga prov, fixturer, medier, `.env` eller mappar som spelservern inte når.
3. Startar den utan nät med `--prova`: slutkod 0 med en hel påhittad miljö, och 1 med variabelns namn utan miljö.
4. Startar `prov/databas/starta.ts --tom`, en PostgreSQL med TLS och en tom databas, och installerar schemat med `grund/databas/installera.ts --kor`.
5. Startar avbilden mot databasen och frågar `/halsa` tills `klar` är sann. `commit` ska vara byggargumentet och `coreSha` en summa, aldrig `null`. `/version` ska svara 200 med samma två.
6. Stoppar containern med `SIGTERM`. Slutkoden ska vara 0 och loggen sluta med `stopp`, `allt`, `klar`.

- Alla värden är påhittade i skriptet. Jobbet har inga miljövariabler, och barnen får bara en rensad miljö.
- Containern delar värdens nät i steg 5, eftersom provdatabasen bara lyssnar på 127.0.0.1 och certifikatet gäller den adressen.
- Skriptet stannar själv efter nio minuter och säger vilket steg som hängde.
- `--utan-docker` kör steg 3 till 5 mot koden i arbetskopian. Det prövar skriptet och starten, inte avbilden.

## Lägga till en regel

1. Välj plats. Handlar regeln om vem som läser vem räcker det ofta med en rad i `granser.json`. Annars hör importer till `granser.ts`, mappar och rutter till `form.ts` och filer i Git till `repo.ts`. Finns regeln redan i Oxlint slås den på i `oxlint.config.ts` i roten.
2. Skriv först provet: ett litet träd i en tillfällig mapp som bryter mot regeln. Se att provet faller.
3. Skriv regeln. Felet ska säga vilken fil det gäller och vad man gör i stället.
4. Kör `npm run kontroll`. Det riktiga repot ska ge noll brott.

Ett undantag skrivs i den lista som regeln redan har, med ett skäl. Stäng aldrig av en regel för att få en PR grön.

`nystart/` undantas från reglerna om storlek, filtyper och JavaScript till etapp 8, men inte från länkkontrollen.
