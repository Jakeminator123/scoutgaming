# Verktyg

Här ligger bara det som CI, hooken, en leverans eller en utrullning startar. Verktygen har inga egna beroenden och körs direkt av Node.

| Fil | Gör | Startas med |
|---|---|---|
| `granser.ts` | Läser alla importer och jämför med `granser.json` i roten: läsriktning, paketens dörrar, vem som får läsa en enskild dörr (`dorrar`), ren kod, egen slump runt spelkärnan, tabellernas ägare, vad webbläsaren och spelservern når och vad spelarens sidor och dealerworkern aldrig når. `spelservernNar` ger filerna i spelserverns kedja, för provet av avbilden | `npm run granser` |
| `form.ts` | Prövar det som inte är importer: att varje rutt är `skyddad()` eller `oppen()` ur `grund/konton`, också varje post i spelserverns lista `tjanster/spelserver/rutter.ts`, att bara `tjanster/spelserver/server.ts` skapar spelserverns server, att `'use server'` och Nexts `pages/` inte används, att varje sida i en yta är `skyddadSida()` eller `oppenSida()` ur ytans `sida.ts`, att ramar och felsidor inte läser `sida.ts`, `miljo.ts` eller `grund/`, att ingen kod som `sitemap.ts` eller `icon.tsx` svarar själv, att `proxy.ts` bara skickar vidare och att `middleware.ts` inte används, att varje mapp har sina delar, att det som Vercel bygger säger sin Node-version, att tjänsterna i `vercel.json` har samma `installCommand` med `--include-workspace-root` och varje tjänsts paket efter `--workspace`, och att ett paket som rotens `tsconfig.json` hoppar över har egen `tsconfig.json` och eget `typer` | `npm run form` |
| `prov.ts` | Kör alla filer som slutar på `.test.ts`. Det är ett fel om en fil inte kör något prov, om ett prov hoppas över, om en `prov/` saknar provfil och om en fil har prov men fel filslut. Undantagen står i `FAR_HOPPAS_OVER`. Utan mapp hoppar den över paketen i `harEgenKorare`: de som använder `@scout/prov-databas` körs av `prov/databas/kor.ts`. Utan mapp körs inte heller proven i `prov/klick/startat`, eftersom de behöver Chrome eller FFmpeg. De nämns, och körs med `node verktyg/prov.ts prov/klick`, i CI av jobben `klick-bordet`, `klick-sidan` och `klick-film`. Kommandot tar högst en mapp. Hela körningen får ta 8 minuter i CI utan mapp, 4 med mapp (klickjobben, som har taket 5) och 25 på en egen dator. Ett prov i `ci.test.ts` kräver att gränsen är kortare än taket för jobbet som kör den | `npm run prov` |
| `bara-dokument.ts` | Svarar med slutkod 0 när en PR bara ändrar filer under `nystart/`. Då kör de tunga jobben i CI inte sina prov. Allt annat, också ett fel, ger slutkod 1 | Första ledet i de tunga jobbens provsteg |
| `repo.ts` | Säger vad som får ligga i Git: högst 1 MB per fil, inga dockor, spår, medier eller andra binära filer, inga nyckelfiler, inga brutna länkar i Markdown och ingen ny JavaScript | Hooken, och `repo.test.ts` |
| `ci.test.ts` | Prövar att arbetsflödena har rätt checknamn, exakt de steg de ska ha, inga hemligheter och låsta versioner. Ett nytt steg i `ci.yml` läggs till här också. Den prövar även att `npm run kontroll` kör samma kommandon som jobbet `kod` och databasjobben, att de tunga jobben är precis de i listan `TUNGA` och att delarna av samma kommando tillsammans tar varje fil en gång, att klickjobben har taket 5 minuter, och att inget paket får köra sitt installationsskript | `npm run prov` |
| `grenvakt.test.ts` | Kör grenvaktens regel ur arbetsflödet med rätt gren, fel gren, fel konto, en push från ett annat konto och en kopia av repot | `npm run prov` |
| `merga.ts` | Mergar en PR när checkarna `CI` och `Foreign branch guard` är gröna och den automatiska granskaren har granskat just den commiten utan olösta fynd. Väntar i upp till 30 minuter, och ber själv om en granskning med `@codex review` om ingen har börjat efter 45 sekunder, samtidigt som checkarna går. Det ber högst en gång per körning, och bara om ingen har bett sedan commiten pushades: en obesvarad begäran på en äldre commit räknas inte. Slutkod 0: mergad. 1: röd check, ny commit, krock eller stängd PR. 2: olösta fynd. 3: tiden tog slut | `node verktyg/merga.ts <nr> <hela commit-id:t>` |
| `avbild.ts` | Jobbet `spelserver`: bygger spelserverns avbild och provar den, se nedan. Överst står reglerna för `tjanster/spelserver/Dockerfile`, `.dockerignore` och avbildens fillista, som `avbild.test.ts` prövar utan docker | `node verktyg/avbild.ts` i CI. Utan docker: `node verktyg/avbild.ts --utan-docker` |
| `utrullning.ts` | Rullar ut spelservern på Render, låst till en commit på `main`. Nekar om databasen inte är klar, eller om tjänsten inte heter `spelserver` och är en `web_service`. Med `--vanta` är den klar först när spelservern svarar med commiten och `/halsa` säger `klar`. Miljön ska ha `RENDER_API_KEY`, `RENDER_ARBETSYTA_ID`, `RENDER_SPELSERVER_ID`, `SPELSERVER_ADRESS`, `SPELSERVER_DATABAS_VARD`, `SPELSERVER_DATABAS_NAMN` och `SCOUT_MIGRATOR_ADRESS` | `node verktyg/utrullning.ts --tjanst spelserver --commit <sha> --produktion`, efter ägarens ja |

`granser.ts`, `form.ts`, `prov.ts`, `bara-dokument.ts`, `repo.ts`, `merga.ts`, `avbild.ts` och `utrullning.ts` har var sitt prov bredvid sig med samma namn och slutet `.test.ts`.

## Jobben i CI

| Jobb | Kör | Ingår i `npm run kontroll` |
|---|---|---|
| `kod` | Typer, lint, gränser, form och proven | Ja |
| `bygg` | `npm run bygg`, och startar realtidskanalen | Nej |
| `databas-1` till `databas-4` | `node prov/databas/kor.ts --del 1/4` och så vidare: var fjärde provfil i varje jobb | Ja, som en hel körning utan `--del` |
| `klick-bordet` | Webbläsarproven av bordet och korten, i maskinens egen Chrome | Nej, det kräver Chrome på datorn |
| `klick-sidan-1` till `klick-sidan-4` | Resten av webbläsarproven och startprovet, var fjärde fil i varje jobb | Nej, det kräver Chrome på datorn |
| `klick-film` | Filmproven. Installerar först FFmpeg i låst version | Nej, det kräver FFmpeg på datorn |
| `spelserver` | `node verktyg/avbild.ts`: bygger spelserverns avbild och startar den, i maskinens egen docker | Nej, det kräver docker på datorn |

Checken `CI` är grön bara när alla elva lyckas. Jobben går samtidigt, så en körning tar så lång tid som det långsammaste av dem.

- **Delningen:** `--del 2/4` väljer var fjärde fil ur den sorterade listan. En ny provfil hamnar i en del av sig själv. Blir ett jobb för långsamt: lägg till en del i `ci.yml` och i `TUNGA` i `ci.test.ts`.
- **Bara dokument:** ändrar en PR bara filer under `nystart/` körs inte proven i de nio tunga jobben. De blir gröna på några sekunder, `klick-film` efter installationen, och jobbet `kod` prövar dokumenten. Det gäller bara en PR mot `main`: på `main` och i en PR mot en annan gren körs alltid allt. Är något av klickjobben rött: se [prov/klick](../prov/klick/LAS-MIG.md).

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
