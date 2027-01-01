# TypeScript-kedjan och en liten CI

Förslag till etapp 2, läst 29 december 2026. Scoutgaming är läst på `09a3002b`, casino på `27cce132d` och games på `ef1210e` plus 16 ändringar som inte är committade. Mappnamn som `spel/`, `appar/`, `paket/` och `tjanster/` är exempel; mappträdet bestämmer namnen.

## 1. Rekommendation

1. **Paket och Node:** npm med arbetsytor och en enda låsfil i roten. Node 24.22.3 låst på ett ställe, rotens `package.json`.
2. **Så körs TypeScript:** webbappen byggs av Next. Spelservern, realtidskanalen, verktygen och proven körs direkt av Node (`node server.ts`), utan byggsteg och utan extra verktyg.
3. **Typkontroll:** TypeScript 7.0.2, `strict`, med regeln att bara skriva sådan TypeScript som Node kan köra (`erasableSyntaxOnly`).
4. **Lint:** Oxlint i stället för ESLint, plus ett eget litet prov som vaktar vilka paket som får importera varandra.
5. **Prov och CI:** Nodes inbyggda provkörare (`node --test`). Ett arbetsflöde, en obligatorisk check `CI`, mål under fem minuter, och prov mot riktig PostgreSQL i varje PR.

Versionerna nedan låses exakt i stommen och höjs senare, en i taget.

| Del | Förslag | Dagens scoutgaming | Casino | Games | Senaste på npm 29 dec |
|---|---|---|---|---|---|
| Node | 24.22.3 | 24.22.2 | 24.22.3 | 24.22.3 | inte kontrollerat |
| npm | 11.19.1 | inte låst | 11.19.1 (`studion/sidor`) | inte låst | inte kontrollerat |
| Next | 16.4.6 | 16.4.5 | 16.4.6 | 16.4.6 | 16.5.3 |
| React | 19.3.0 | 19.3.0 | 19.3.0 | 19.3.0 | inte kontrollerat |
| TypeScript | 7.0.2 | 7.0.2 | 5.9.3 | 5.9.3 | 7.1.2 |
| three | 0.180.0 | 0.187.0 (`apps/studio`) | 0.180.0 | 0.180.0 | inte kontrollerat |
| Oxlint | 1.100.0 | finns inte | finns inte | finns inte | 1.100.0 |

Källor: `package.json` och `package-lock.json` i respektive repo samt `npm view`. three följer casino och games, eftersom dockan, riggen och den grå studion kommer därifrån.

## 2. Skälen

### Node kör TypeScript direkt

**Slutsats: det är redan bevisat i ägarens egna repon, också i drift.**

- Casino kör sin server med `node studion/docker/server.ts` i containern på Render (`studion/docker/webb.Dockerfile`, sista raden) och sina prov med `node --test` på `.ts`-filer (`package.json`). 767 av casinos kodfiler är `.ts`.
- Games gör likadant (`"test": "node --test --test-concurrency=4 tester/*.test.ts ..."`).
- Nodes dokumentation för version 24 kallar typstrippningen stabil sedan 24.12.0 ([nodejs.org](https://nodejs.org/docs/latest-v24.x/api/typescript.html)).
- Jag provade ett litet exempel i en tillfällig mapp med Node 24.22.3: ett paket under `node_modules/@scout/` som är en länk till en vanlig mapp fungerar som `.ts`. Ett försök att nå en fil som paketet inte exporterar stoppas av Node (`ERR_PACKAGE_PATH_NOT_EXPORTED`).

Det kostar fyra regler:

| Regel | Varför | Vad som fångar felet |
|---|---|---|
| Ingen `enum`, `namespace` med kod eller parameteregenskap i konstruktorn | Node tar bara bort typer och skriver inte om kod | `erasableSyntaxOnly`; provat, ger fel TS1294 |
| Importer skrivs med filändelse: `./sko.ts` | Node gissar inte filnamn | Typkontrollen i serverläget (`module: nodenext`) |
| Inga genvägar som `@/komponent` utanför webbappen | Node läser inte `tsconfig.json` | Typkontrollen och proven |
| `.tsx` kan inte köras av Node | Node stödjer inte JSX | Regler och logik ligger i `.ts`; vyerna provas via bygge och webbläsare |

Dagens `apps/admin` provar `.tsx` genom att översätta filen med Nexts kompilator inne i provet (till exempel `apps/admin/components/studio-login.test.mjs:11`). Det mönstret följer inte med.

### npm med arbetsytor

**Slutsats: en låsfil i stället för fem, utan nytt verktyg.** I dag finns fem låsfiler (`apps/admin`, `apps/speech`, `apps/studio`, `apps/web`, `services/game`) plus workerns, och samma paket står i olika versioner: `ws` är 8.21.3 i motorn och 8.22.0 i transporten.

- Alla tre repon använder redan npm. pnpm ger strängare isolering mellan paket, men då byter vi pakethanterare samtidigt som allt annat. Importprovet nedan ger samma skydd.
- Nackdel: npm lägger beroenden gemensamt i roten, så ett paket kan råka använda något det inte har deklarerat. Importprovet fångar det.
- Next översätter arbetsytornas TypeScript av sig själv (dokumentet om `transpilePackages` i Next 16.4.5). Inget paket behöver ett eget byggsteg.
- npm hittar rotens låsfil även när `npm ci` startas i en undermapp; då installeras den arbetsytans beroenden (npm 11.19.1, `docs/content/using-npm/workspaces.md` och `lib/arborist-cmd.js:18`). Det är så Vercel startar installationen per tjänst i dag.

**Okänt att kontrollera i etapp 7:** att Vercel hittar roten på samma sätt för varje tjänst, och att realtidskanalen kan ha en `.ts`-fil som ingång. Vercels dokumentation säger bara att ingången är en filsökväg. Reservväg: bygg den tjänsten till en enda JavaScript-fil med esbuild, som redan används i dag (0.28.2).

### TypeScript 7, inte 5.9.3

**Slutsats: behåll det scoutgaming redan har.**

- Hela typkontrollen av `apps/web` tog 0,8 sekunder i CI och `apps/studio` 1,1 sekunder (veckokörningen 13 december). Därför kan den köras före varje commit.
- Next 16.4.5 bygger med TypeScript 7 utan extra inställning (Nexts egen `02-typescript.md`, rad 14 till 41). Att 16.4.6 gör det är en Bedömning; stommens första bygge visar det.
- Emot: casino och games ligger på 5.9.3, så kod därifrån kan ge nya typfel vid flytten. Bedömning: få, eftersom båda redan kör `strict`.
- Ta inte 7.1.2 i samma steg. Den är inte provad i något av repona.

### Oxlint, inte ESLint

**Slutsats: ESLints TypeScript-stöd går inte ihop med TypeScript 7.** `typescript-eslint` 8.79.0, den senaste, kräver TypeScript under 6.1.0 (`npm view`). ESLint skulle alltså kräva en andra TypeScript-version bara för lint. Oxlint använder inte TypeScript-paketet.

- Scoutgaming har ingen fungerande lint i dag: `apps/web/package.json` har kommandot `eslint .` men inget ESLint-paket, och CI anropar det aldrig. Casino har ESLint 9 i `studion/sidor`, men inget av casinos arbetsflöden kör det.
- Emot: Oxlint är nytt i alla tre repona. Reglerna `no-restricted-imports`, `no-restricted-properties`, `import/no-cycle`, reglerna för React och tillgänglighet finns enligt Oxlints dokumentation, men jag har inte kört dem.

### Importgränser i tre lager

1. **Paketets `exports`.** Varje paket säger vilka filer andra får nå. Node och typkontrollen stoppar resten.
2. **Ett eget prov, `verktyg/granser.test.ts`** (skattning 100 rader). Det läser alla importer och kräver att varje paket bara använder paket som står i dess egen `package.json`, att ingen relativ import lämnar paketet och att riktningen mellan lagren följer en kort tabell i provet.
3. **Oxlint** för regler inne i ett paket: spelkärnan får inte använda `Math.random`, `fetch` eller databasen, och cirklar är förbjudna.

Tabellen provet vaktar (namnen följer mappträdet):

| Från | Får importera |
|---|---|
| Spelkärnan (`spel/<spel>`, regler och sko) | Bara sig själv och slumppaketet |
| Spelets serverdel (bord, lagring) | Spelkärnan, databas, plånbok, konton |
| Studion | Scen- och dockkontrakt, aldrig ett spels inre |
| Webbappen | Kontrakten och paketens publika ingångar, aldrig spelserverns kod |

Dagens `tools/core-boundary.mjs` gör det här för spelkärnan och räknar också fram `coreSha`, som motorn läser vid start. Behåll kravet, men flytta `coreSha` in i spelpaketet: det är produktkod, inte ett leveransverktyg.

### Turbopack, inte webpack

Bedömning: använd Nexts standard, Turbopack. Casinos två Next-appar och games bygger så, och casinos utseende kommer därifrån. Scoutgaming bygger i dag med `--webpack`; jag har inte hittat skälet i repot. Kontrollera en sak vid flytten: dagens webpack-inställning fäller bygget när en importerad funktion saknas (`apps/admin/next.config.mjs`, `exportsPresence: 'error'`). Typkontrollen ger samma skydd när allt är TypeScript.

Sätt också `agentRules: false` i Next-konfigurationen, som i dag. Annars skriver `next dev` en egen `AGENTS.md`.

## 3. Där JavaScript och Python blir kvar

**Slutsats: tre slags JavaScript-filer, och ingen av dem är produktkod.**

| Fil | Varför | Till när |
|---|---|---|
| `nystart/korfiler/` och andra Workflow-skript | Workflow-verktyget kör ren JavaScript | Etapp 8 |
| `postcss.config.mjs` | Casino har den så i två appar. Om verktyget kan läsa TypeScript är okänt att kontrollera | Tills det är provat |
| Bygg- eller workerfiler från tredje part, till exempel avkodare till three.js | Levereras färdiga | Så länge biblioteket kräver det |

Det här behöver däremot inte vara JavaScript: `next.config.ts` (games har det), `oxlint.config.ts` (stöds enligt Oxlints dokumentation), alla verktyg och alla prov. Importprovet får samtidigt vakta att ingen annan `.js`, `.mjs` eller `.cjs` checkas in. Listan över undantag står i provet och är kort.

### Python-workern för riggen

**Slutsats: egen mapp, egen container, två separata Python-miljöer och ett smalt kontrakt mot TypeScript.** Workern tar emot en jobbfil i JSON och lämnar en GLB och ett kvitto. Ingen TypeScript-fil importerar Python-kod, och provet av kontraktet läser samma exempelfil från båda hållen.

Fyra saker i dagens kod måste lösas:

- **Två miljöer krockar.** Games har `requirements.txt` (numpy 2.5.4, `opencv-contrib-python`) och `motor/bygge/requirements.txt` (numpy 2.4.4, scipy 1.17.1, `opencv-python`). De går inte att installera i samma miljö utan att välja version.
- **MediaPipe skiljer mellan Windows och Linux.** Casino kör 1.2.2 på Windows men 0.10.35 i sin container, eftersom 1.2.2 avbryter i Renders byggmiljö (`studion/docker/Dockerfile`, kommentaren ovanför `pip install`). Samma ansikte kan alltså ge olika mätpunkter lokalt och i molnet. Lås en version och jämför på ett känt ansikte innan riggen räknas som flyttad.
- **Blender är inte låst.** Casinos container tar det Blender som Debian levererar. Vilken version games riggar med har jag inte läst: okänt.
- **Riggkedjan är aldrig provad på Linux** enligt `inventering/luckor.json`.

Prov: Pythons egen `unittest`, som games redan använder (16 filer). Fyra av dem nämner `material/` eller den lokala miljön, och `material/` ligger utanför Git, så de behöver ett litet neutralt exempel för att köras i CI. Bygget av containern med Blender ligger i ett eget manuellt flöde, inte i den obligatoriska checken.

## 4. CI

### Så ser det ut i dag

**Slutsats: dagens CI är stor men skyddar inte en PR.** Tio arbetsflöden på 1 381 rader. En vanlig PR tar 1,1 till 1,5 minuter, men kör då inga spelprov: de körs bara varje söndag, om `main` har ändrats, eller för hand (`croupier.yml:10` till `28`). De fyra senaste schemalagda körningarna som verkligen provade något, från 14 november till 13 december, gav en grön och tre röda. Push till `main` har varit röd de fyra senaste gångerna; den senaste föll på kodkartan Atlas, inte på produkten.

De prov som ska överleva är däremot snabba. Uppmätt i veckokörningen 13 december:

| Provgrupp | Tid |
|---|---:|
| Blackjack: kärna, delat bord, fuzz, slump, kärngräns, resultat | 47 s |
| Motorn över HTTP mot riktig PostgreSQL | 31 s |
| Delat bord mot riktig PostgreSQL | 13 s |
| Inloggning, konton, lagring av spel | 50 s |
| Bolagsportal, databasroller, spelingång, rumsinställning | 78 s |
| Databaspool och återstart med TLS | 80 s |
| **Summa, en grupp i taget** | **cirka 5 min** |

Bedömning: det är en övre gräns. Grupperna innehåller också prov som raderas, och databasproven bygger upp dagens långa rad SQL-migreringar, som ersätts av ett grundschema.

### Den nya: `.github/workflows/ci.yml`

Körs på varje PR mot `main`, på push till `main` och för hand. Utkast kör samma sak som färdiga PR:er. Inget schema.

| Jobb | Vad det kör | Från etapp | Tid (skattning) | Gräns |
|---|---|---|---|---|
| `kod` | `npm ci`, typkontroll, Oxlint, importprov, filstorlek, alla prov mot PostgreSQL 18 | 3 | 1 min i stommen, 3 min med kärnan | 10 min |
| `bygg` | `next build` | 5 (tom app redan i 3 om mappträdet vill det) | 2 min | 10 min |
| `spelserver` | Bygger containern, startar den mot en tom databas och frågar hälsoadressen | 4 | 2 min | 10 min |
| `rigg` | Pythonproven, bara när riggens mapp ändrats | 6 | 2 min | 10 min |
| `CI` | Kräver att alla jobb ovan lyckades, eller att `rigg` hoppades över med avsikt | när jobben blir fler än ett | några sekunder | 5 min |

Jobben går parallellt, så hela checken ska ta under fem minuter. Går den över åtta minuter ska något bort eller delas.

Fyra regler som är lätta att missa:

- **`CI` måste ha `if: always()`.** GitHub räknar ett överhoppat jobb som godkänt. Utan raden kan en PR mergas fast ett prov föll ([GitHubs dokumentation](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks)).
- **Inget sökvägsfilter på hela flödet.** Då rapporteras checken aldrig, och PR:en blir stående.
- **Noll prov får inte vara grönt.** Jag provade: `node --test` med ett mönster som inte träffar någon fil avslutar med kod 0. Provkommandot ska därför räkna filerna och vägra vid noll. Det är viktigt just när prov flyttas mellan mappar.
- **Databasprov får inte hoppas över i CI.** Lokalt körs de på PGlite (0.5.9 finns i dag). Prov för samtidighet kräver flera anslutningar och körs bara mot riktig PostgreSQL. Saknas databasen i CI ska provet falla, inte hoppas över.

PostgreSQL 18 och inte 16: produktionen kör 18.6 (`docs/operations/ENVIRONMENT-RESTORATION.md:115`), men dagens CI provar på 16 (`croupier.yml`, steget med `/usr/lib/postgresql/16`). Använd en tjänstecontainer i GitHub Actions.

Inga hemligheter i CI. Repot är publikt, och dagens jobb `migration-readiness` läser produktionens databasadress. Med en ny databas provar CI i stället att grundschemat går att lägga på en tom PostgreSQL. Kontrollen mot den riktiga databasen hör till deploykommandot. Låsta commit-id för `actions/checkout` och `actions/setup-node` finns färdiga i casinos `kontroll.yml`.

### De två obligatoriska checkarna

| Check | Var namnet sätts i dag | Hur stommen behåller det |
|---|---|---|
| `CI` | `.github/workflows/croupier.yml:491`, `name: ${{ ... == 'true' && 'CI (utkast)' \|\| 'CI' }}` på jobbet `ci` | Jobbet får raden `name: CI`, utan villkor |
| `Foreign branch guard` | `.github/workflows/foreign-branch-guard.yml:25`, `name:` på jobbet `guard`. Rad 1 är bara flödets namn | Samma fil och samma jobbnamn, nytt innehåll |

Kravet på namnen ställs i GitHub, i regelsamlingen "main: pull requests only" (24642403). Den kräver dessutom att checkarna kommer från GitHub Actions (`integration_id` 15368). Jag läste den via GitHubs API 29 december.

- **Casinos arbetsflöde går inte att kopiera rakt av:** dess jobb heter `Casino`, inte `CI`.
- **Stommens PR prövas av den gamla grenvakten från `main`** och av den nya `CI`. Den måste alltså komma från en gren `jakob/*` och öppnas av ägarens konto.
- **Dagens `tools/merge-pr.mjs` kan inte merga stommen.** Verktyget kräver att `CI` kommer från ett flöde med namnet "Croupier GitHub checks" (rad 98 till 103). Merga med `gh pr merge <nr> --merge --match-head-commit <sha>`.
- **Reglerna binder inte ägarens konto.** Regelsamlingen låter administratörsrollen gå förbi den. En agent som kör med hans inloggning kan alltså också göra det. Regeln "aldrig `--admin`" behöver stå i nya AGENTS.md.

### Flöden som tas bort

Schemalagda, som annars blir röda på en tom stomme:

| Fil | Schema | Vad |
|---|---|---|
| `croupier.yml:35` | söndag 02:00 UTC | Full regression |
| `environments.yml:32` | varje natt 03:00 UTC | Miljöjämförelse |
| `kretslopp.yml:29` | varje natt 03:30 UTC | Rapport och kodkarta |

`product-container-check.yml` och `studio-worker-container.yml` körs vid push till `main` och tas också bort; containerprovet kommer tillbaka som jobbet `spelserver`. De fyra `moving-gpu-*.yml` och mappen `.github/actions/` försvinner med talet och filmen.

### Lokalt före commit

En hook, `.githooks/pre-commit`: typkontroll, Oxlint och importprovet. Skattning under tio sekunder. Inga prov, inget bygge och inget krav på arbetskopia. CI provar resten, enligt ägarens tidigare önskemål om snabba agenter. Ett kommando kör allt för den som vill: `npm run kontroll`. Hooksökvägen är redan `.githooks` i den här klonen; en ny klon sätter den med ett kommando i README.

## 5. Dagens leveransverktyg

**Slutsats: behåll sex saker i sak, skrivna om till små filer. Resten försvinner.** Dagens `tools/`, hookar och arbetsflöden är 31 498 rader i 141 filer.

| Behåll i sak | I dag | I stommen |
|---|---|---|
| Grenvakt | `foreign-branch-guard.mjs` plus två policyfiler, hämtade med checkout | Några rader direkt i arbetsflödet, utan checkout: PR:en ska komma från repots ägare, från samma repo och från en gren `jakob/*` |
| Merge av exakt den commit som provats | `merge-pr.mjs` | `gh pr merge --match-head-commit <sha>` som regel i AGENTS.md, inget eget verktyg |
| Filstorlek | `check-repo-limits.mjs`, 1 MB och ingen media | Ett prov i `verktyg/`, samma gräns. GLB, film och stora bilder ligger i Blob |
| Skydd mot hemligheter | `security-status.mjs` tolkar GitGuardians svar | GitGuardians egen check på PR:en, läst med `gh pr checks`. `.gitguardian.yaml` följer med |
| Dokumentlänkar | `check-documentation.mjs` | Ett kort prov: relativa länkar i Markdown ska leda till en fil |
| Låst deploy av motorn | `render-deploy.mjs` och `render-services.json` | Skrivs om i etapp 7. Exakt commit, som måste finnas på `main` |

Varför grenvakten är kvar fast ägaren är ensam leverantör: en medarbetare har skrivrätt i repot (`inbox/people.json`), och regelsamlingen kräver noll godkännanden. Utan vakten kan han merga sin egen PR. Den dag bara ägaren har skrivrätt kan vakten tas bort, tillsammans med kravet i GitHub.

Försvinner: merge-tåget, push-omslaget, `pre-commit-full`, liggaren över provade commits, självstädningen, vakten över huvudcheckouten, hookarna `pre-push` och `post-checkout`, urvalet `ci-changes.mjs`, kretsloppet, Atlas, terminologi- och designkontrollerna, registret över miljövariabler, vakterna över föräldralösa och hoppade prov, lagposten i `inbox/`, PR-mallen och `CODEOWNERS`. GitHub kräver inte kodägarens granskning i dag, så den sista filen har ingen verkan. Miljövariabler läses i stället av en typad konfigurationsfil per tjänst, som vägrar starta när ett värde saknas.

## 6. Stommens första innehåll

**Slutsats: 17 filer räcker för en grön stomme, och mappar utan innehåll skapas inte.** Git sparar inte tomma mappar, och en platshållarfil är en fil utan läsare. Trädet beskrivs i README tills koden kommer.

| Fil | Innehåll |
|---|---|
| `package.json` | Privat, `type: module`, Node och npm låsta, `engines` 24.x, arbetsytor, kommandona `typer`, `lint`, `prov`, `kontroll` |
| `package-lock.json` | Den enda låsfilen |
| `tsconfig.bas.json` | Gemensamma regler: `strict`, `noEmit`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `allowImportingTsExtensions`, `noUncheckedIndexedAccess` |
| `tsconfig.json` | All kod som Node kör, `module: nodenext`. Webbappen får en egen när den kommer |
| `oxlint.config.ts` | Lintregler |
| `verktyg/prov.ts` | Startar `node --test`, räknar provfilerna och vägrar vid noll |
| `verktyg/granser.test.ts` | Importgränser och förbud mot ny JavaScript |
| `verktyg/repo.test.ts` | Filstorlek och dokumentlänkar |
| `.github/workflows/ci.yml` | Ett jobb med namnet `CI` |
| `.github/workflows/foreign-branch-guard.yml` | Samma jobbnamn, regeln direkt i filen |
| `.githooks/pre-commit` | Den korta lokala kontrollen |
| `vercel.json` | Bara `"git": {"deploymentEnabled": false}` |
| `.gitignore` | Kortad version av dagens |
| `.gitattributes` | LF för skript och hookar |
| `AGENTS.md` | De nya reglerna |
| `CLAUDE.md` | En rad som pekar på AGENTS.md |
| `README.md` | Vad det är, trädet och hur man startar |

Till det kommer `nystart/` tills etapp 8, och `.gitguardian.yaml`, som är dagens fil oförändrad. `tsconfig.json` och `oxlint.config.ts` måste undanta `nystart/`, vars filer är JavaScript.

**`vercel.json` får inte bara raderas.** Vercel bygger varje gren som filen inte stänger av, så utan den skulle den tomma stommen byggas mot den publika sajten ([Vercels dokumentation](https://vercel.com/docs/project-configuration/git-configuration)). Den gäller bara Vercel: jobbworkern på Render bygger `main` av sig själv (`services/studio-worker/render.yaml:16`) och stängs av i Render före merge.

Först in i etapp 4, i samma PR som spelkärnan: jobbet `spelserver`, databastjänsten i CI, grundschemat och en neutral exempeluppsättning av bolag, spel och scen.

Så här vet vi att stommen är klar: båda checkarna är gröna på PR:en, `npm run kontroll` är grön på ägarens dator, och ett avsiktligt typfel, en förbjuden import och en tom provmapp gör var sitt `CI` rött på en provgren.

## Invändningar

- **Punkt 10, prov skrivna i TypeScript: ja, men inte i samma commit som flytten.** Bedömning: flytta provet och koden, se att det är grönt och skriv sedan om dem. Annars vet ingen om ett rött prov beror på koden eller på översättningen. Mellansteget stannar inom samma PR.
- **Punkt 15, Python bara i en worker: håller, men "får vara kvar" döljer arbete.** De två Python-miljöerna, MediaPipe-versionen och Blender måste låsas innan kedjan kan köras i molnet.
- Övriga förutsättningar har jag inget emot.

## Okänt

- Inget av förslaget är kört som helhet. Provat är bara typstrippning, länkade paket, `exports`, `erasableSyntaxOnly` och tom provsökning.
- Hur Vercel installerar arbetsytor för en tjänst i en undermapp, och om realtidskanalens ingång kan vara `.ts`.
- Vilka filer `npm ci` för en enskild arbetsyta kräver i spelserverns container. Det avgörs när containern skrivs i etapp 4.
- Alla tider för den nya CI:n är skattningar tills första körningen.
