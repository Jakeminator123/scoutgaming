# Verktyg

Här ligger bara det som CI, hooken, en leverans eller en utrullning startar. Verktygen har inga egna beroenden och körs direkt av Node.

| Fil | Gör | Startas med |
|---|---|---|
| `granser.ts` | Läser alla importer och jämför med `granser.json` i roten: läsriktning, paketens dörrar, vem som får läsa en enskild dörr (`dorrar`), ren kod, egen slump runt spelkärnan, tabellernas ägare, vad webbläsaren och spelservern når och vad spelarens sidor och dealerworkern aldrig når | `npm run granser` |
| `form.ts` | Prövar det som inte är importer: att varje rutt är `skyddad()` eller `oppen()` ur `grund/konton`, att `'use server'` och Nexts `pages/` inte används, att varje sida i en yta är `skyddadSida()` eller `oppenSida()` ur ytans `sida.ts`, att ramar och felsidor inte läser `sida.ts`, `miljo.ts` eller `grund/`, att ingen kod som `sitemap.ts` eller `icon.tsx` svarar själv, att `proxy.ts` bara skickar vidare och att `middleware.ts` inte används, att varje mapp har sina delar, att det som Vercel bygger säger sin Node-version, att tjänsterna i `vercel.json` har samma `installCommand` med `--include-workspace-root` och varje tjänsts paket efter `--workspace`, och att ett paket som rotens `tsconfig.json` hoppar över har egen `tsconfig.json` och eget `typer` | `npm run form` |
| `prov.ts` | Kör alla filer som slutar på `.test.ts`. Det är ett fel om en fil inte kör något prov, om ett prov hoppas över, om en `prov/` saknar provfil och om en fil har prov men fel filslut. Undantagen står i `FAR_HOPPAS_OVER`. Utan mapp hoppar den över paketen i `harEgenKorare`: de som använder `@scout/prov-databas` körs av `prov/databas/kor.ts`. Utan mapp körs inte heller proven i `prov/klick/startat`, eftersom de behöver Chrome eller FFmpeg. De nämns, och körs med `node verktyg/prov.ts prov/klick`, i CI av jobben `klick-bordet`, `klick-sidan` och `klick-film`. Kommandot tar högst en mapp. Hela körningen får ta 8 minuter i CI utan mapp, 4 med mapp (klickjobben, som har taket 5) och 25 på en egen dator. Ett prov i `ci.test.ts` kräver att gränsen är kortare än taket för jobbet som kör den | `npm run prov` |
| `bara-dokument.ts` | Svarar med slutkod 0 när en PR bara ändrar filer under `nystart/`. Då kör de tunga jobben i CI inte sina prov. Allt annat, också ett fel, ger slutkod 1 | Första ledet i de tunga jobbens provsteg |
| `repo.ts` | Säger vad som får ligga i Git: högst 1 MB per fil, inga dockor, spår, medier eller andra binära filer, inga nyckelfiler, inga brutna länkar i Markdown och ingen ny JavaScript | Hooken, och `repo.test.ts` |
| `ci.test.ts` | Prövar att arbetsflödena har rätt checknamn, exakt de steg de ska ha, inga hemligheter och låsta versioner. Ett nytt steg i `ci.yml` läggs till här också. Den prövar även att `npm run kontroll` kör samma kommandon som jobbet `kod` och databasjobben, att de tunga jobben är precis de i listan `TUNGA` och att delarna av samma kommando tillsammans tar varje fil en gång, att klickjobben har taket 5 minuter, och att inget paket får köra sitt installationsskript | `npm run prov` |
| `grenvakt.test.ts` | Kör grenvaktens regel ur arbetsflödet med rätt gren, fel gren, fel konto, en push från ett annat konto och en kopia av repot | `npm run prov` |
| `merga.ts` | Mergar en PR när checkarna `CI` och `Foreign branch guard` är gröna och den automatiska granskaren har granskat just den commiten utan olösta fynd. Väntar i upp till 30 minuter, och ber själv om en granskning med `@codex review` om ingen har börjat efter 45 sekunder, samtidigt som checkarna går. Slutkod 0: mergad. 1: röd check, ny commit, krock eller stängd PR. 2: olösta fynd. 3: tiden tog slut | `node verktyg/merga.ts <nr> <hela commit-id:t>` |
| `utrullning.ts` | Rullar ut spelservern på Render, låst till en commit på `main`. Nekar om databasen inte är klar, eller om tjänsten inte heter `spelserver` och är en `web_service`. Miljön ska ha `RENDER_API_KEY`, `RENDER_ARBETSYTA_ID`, `RENDER_SPELSERVER_ID`, `SPELSERVER_ADRESS`, `SPELSERVER_DATABAS_VARD`, `SPELSERVER_DATABAS_NAMN` och `SCOUT_MIGRATOR_ADRESS` | `node verktyg/utrullning.ts --tjanst spelserver --commit <sha> --produktion`, efter ägarens ja |

`granser.ts`, `form.ts`, `prov.ts`, `bara-dokument.ts`, `repo.ts`, `merga.ts` och `utrullning.ts` har var sitt prov bredvid sig med samma namn och slutet `.test.ts`.

## Jobben i CI

| Jobb | Kör | Ingår i `npm run kontroll` |
|---|---|---|
| `kod` | Typer, lint, gränser, form och proven | Ja |
| `bygg` | `npm run bygg`, och startar realtidskanalen | Nej |
| `databas-1` till `databas-4` | `node prov/databas/kor.ts --del 1/4` och så vidare: var fjärde provfil i varje jobb | Ja, som en hel körning utan `--del` |
| `klick-bordet` | Webbläsarproven av bordet och korten, i maskinens egen Chrome | Nej, det kräver Chrome på datorn |
| `klick-sidan-1` och `klick-sidan-2` | Resten av webbläsarproven och startprovet, varannan fil i varje jobb | Nej, det kräver Chrome på datorn |
| `klick-film` | Filmproven. Installerar först FFmpeg i låst version | Nej, det kräver FFmpeg på datorn |

Checken `CI` är grön bara när alla tio lyckas. Jobben går samtidigt, så en körning tar så lång tid som det långsammaste av dem.

- **Delningen:** `--del 2/4` väljer var fjärde fil ur den sorterade listan. En ny provfil hamnar i en del av sig själv. Blir ett jobb för långsamt: lägg till en del i `ci.yml` och i `TUNGA` i `ci.test.ts`.
- **Bara dokument:** ändrar en PR bara filer under `nystart/` körs inte proven i de åtta tunga jobben. De blir gröna på några sekunder, `klick-film` efter installationen, och jobbet `kod` prövar dokumenten. Det gäller bara en PR mot `main`: på `main` och i en PR mot en annan gren körs alltid allt. Är något av klickjobben rött: se [prov/klick](../prov/klick/LAS-MIG.md).

## Lägga till en regel

1. Välj plats. Handlar regeln om vem som läser vem räcker det ofta med en rad i `granser.json`. Annars hör importer till `granser.ts`, mappar och rutter till `form.ts` och filer i Git till `repo.ts`. Finns regeln redan i Oxlint slås den på i `oxlint.config.ts` i roten.
2. Skriv först provet: ett litet träd i en tillfällig mapp som bryter mot regeln. Se att provet faller.
3. Skriv regeln. Felet ska säga vilken fil det gäller och vad man gör i stället.
4. Kör `npm run kontroll`. Det riktiga repot ska ge noll brott.

Ett undantag skrivs i den lista som regeln redan har, med ett skäl. Stäng aldrig av en regel för att få en PR grön.

`nystart/` undantas från reglerna om storlek, filtyper och JavaScript till etapp 8, men inte från länkkontrollen.
