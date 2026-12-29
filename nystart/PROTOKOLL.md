# Nystart: protokoll

Scoutgaming byggs om från en ren stomme i samma repo. Protokollet säger var vi är, vad som körs härnäst och vilka reglage Jakob ställer. [Körfilen](korfil.mjs) kör agenterna för etappen. Båda uppdateras när en etapp blir klar, och hela mappen `nystart/` raderas i sista etappen.

**Läge 29 december 2026: 4 % totalt. Etapp 0 är klar, etapp 1 körs.**

## Läge

| Etapp | Vad | Vikt | Klart | Klart när |
|---|---|---:|---:|---|
| 0 | Ren arbetsyta | 3 % | 100 % | Lokal klon är lika med GitHubs `main` och kopian på D: är provläst |
| 1 | Inventering | 10 % | 10 % | Varje spårad fil har en dom, casino och games är kartlagda och domarna är motgranskade |
| 2 | Målbild | 10 % | 0 % | Jakob har sett det nya mappträdet och de nya reglerna och sagt ja |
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
| 2 Målbild | på | extra hög (`xhigh`) | Opus, hög |
| 3 Ny stomme | på | extra hög | Opus, hög |
| 4 Kärnan in | på | hög | Kod: Opus, hög. Spelkärna, pengar och behörighet: Opus, extra hög |
| 5 Ytorna in | på | hög | Kod: Opus, hög. Mekaniska kontroller: Haiku, låg |
| 6 Studion | på | extra hög under designen, sedan hög | Opus, hög |
| 7 Drift | av | hög | Inga svärmar |
| 8 Slutstädning | av | hög | Inga svärmar |

Ledaren säger till i sin rapport när ett reglage ska ändras. "Dynamic workflow size" i `/config` höjs över 10 inför etapp 1 och kan stå kvar.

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
- **Produktionen fryses på dagens bygge från etapp 3 till etapp 7.** Annars visar den publika sajten en tom stomme så fort den hamnar på `main`. Vercels automatiska produktionsbygge stängs av i stommens första ändring och slås på igen i etapp 7. Spelmotorn på Render har redan automatiken avstängd.
- **Skyddsnätet behålls.** Prov för spelregler, pengar, behörighet, bolagsisolering, samtidighet och sparning flyttas in med koden de provar. Övriga prov raderas.
- **Molndata rörs inte.** Rader i Neon och objekt i Blob raderas först efter Jakobs eget ja, i ett eget steg.
- **Arbetskopior ligger utanför projektmappen** och tas bort när etappens PR är mergad. Dagens hook kräver en arbetskopia för varje commit på `jakob/*`; i den nya stommen försvinner det kravet.
- **Andras arbete rörs inte.** Öppna PR:er och grenar som inte är Jakobs lämnas, men ägarna behöver veta att stommen byts.

Avgörs i etapp 2, med inventeringen som underlag:

- Ska roulette med? En annan person har en öppen PR på roulette.
- Vad av dagens kedja för att skapa dealrar (Studio, worker, GPU, tal) ersätts av den nya dealer-ytan?
- Ska dagens dealrar, bord och bakgrunder raderas även i Neon och Blob?

## Etapper

**0. Ren arbetsyta.** Klar. Den gamla lokala kopian är raderad, en färsk klon av `main` (`09a3002b`) ligger på samma plats och en provläst kopia ligger på D:. Miljöfiler och annat som bara fanns lokalt ligger i kopians mapp `gamla-klonen-lokalt`.

**1. Inventering.** Körfilen startar 22 läsare, 6 granskare och ett sista led som letar luckor. De 18 områdena i scoutgaming täcker alla 2 764 spårade filer exakt en gång. Varje fil hamnar i en grupp med domen IN, RADERA eller OSAKER. Fyra kartor beskriver innehållet (dealrar, bord, bakgrunder), casinos frontend, resten av casino och games. Resultatet skrivs till `nystart/inventering/`, en JSON-fil per område. Ledaren räknar sedan om täckningen mot `git ls-files`.

Produktkraven ovan kom medan körfilen gick. Tre djupläsare (Opus, hög) startades därför vid sidan av och skriver `krav-*.md` i samma mapp: kedjan för dealrar i games, den grå studion i casino, och roller, publicering och ekonomi i scoutgaming.

**2. Målbild.** Ledaren ritar det nya mappträdet, skriver de nya reglerna och väljer TypeScript-kedja och en liten CI. Jakob får trädet och reglerna att säga ja eller nej till. Utdata: `nystart/MALBILD.md`.

**3. Ny stomme på `main`.** En PR ersätter trädet med stommen: nya regler, ny CI, verktyg och tomma ytor. Produktionsbygget fryses i samma ändring.

**4. Kärnan in.** Spelmotorn flyttas in först, med sina beteendeprov: regler, slump, sko, utfall, konton, sessioner, plånbok och bolagsgränser.

**5. Ytorna in.** Inloggning med rollval, entré, lobby och spelbord med casinos utseende, sedan spelbolagets yta och chefens översikt. En yta i taget, grupperad efter ansvar.

**6. Studion.** Utvecklarens yta byggs från games och casinos grå studio: input, GLB-docka, rigg, rörelser, val av bord och bakgrund, sparad konfiguration och publicering som spel.

**7. Drift.** Vercel och Render ställs om till de nya sökvägarna, produktionsbygget slås på och en hand spelas online.

**8. Slutstädning.** `nystart/` raderas. Reglerna och dokumenten får sin slutliga form.

## Så körs körfilen

```
Workflow({
  scriptPath: "<arbetskopia>/nystart/korfil.mjs",
  args: { etapp: 1, scout: "<repo>", casino: "<casino>", games: "<games>", sha: "<fryst commit>", ut: "<arbetskopia>/nystart/inventering" }
})
```

Sökvägarna är absoluta och gäller den dator som kör. Agenterna läser huvudcheckouten, som står på `main`, och skriver resultatet till arbetskopian som etappen committas från. Arbetskopian ligger utanför projektmappen. Körfilen har en etapp inlagd åt gången; nästa läggs in när den föregående är klar. Formatet på inventeringens filer står i körfilens uppdragstexter.

## Logg

- 29 dec 2026: Etapp 0 klar. Lokalt fanns inga opushade commits och inga stashar. En worktree och två gamla överlämningar från november försvann med den gamla kopian; grenen bakom worktreen ligger kvar på GitHub som PR #1319.
- 29 dec 2026: Etapp 1 startad med körfilen.
