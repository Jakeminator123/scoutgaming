# Frysning av produktionen och omställning av driften

**Slutsats.** Två tjänster bygger `main` av sig själva i dag: Vercel (hela webbplatsen) och jobbworkern `scoutgaming-studio-worker` på Render. Båda måste stoppas innan stommen mergas. Spelmotorn och de två OpenClaw-tjänsterna rullas ut för hand enligt repot och påverkas inte av mergen. Produktionen fortsätter att köra det gamla bygget och den gamla databasen tills etapp 7. Den bygger inte från `main` under tiden, så `main` får vara tom.

Underlaget är filer i repot på commit `09a3002b`. Ingen tjänst är läst. Uppgifter om paneler kommer från dokument som är upp till två månader gamla och måste kontrolleras i steg 1. "Ja krävs" betyder ägarens eget ja.

## 1. Vad som bygger av sig självt när `main` ändras

### 1.1 Tjänster som måste stoppas

| Tjänst | Var det står | Om stommen mergas utan åtgärd | Vad som ändras | Ja krävs |
|---|---|---|---|---|
| Vercel, projekt `scoutgaming` (www.scoutgaming.tech) | `vercel.json:7` (`"main": true`), `START-HERE.md:64` | Pekar `vercel.json` på mappar som är borta faller bygget, och förra versionen ligger kvar (`docs/operations/CLOUD-DELIVERY.md:54`). Pekar den på tomma ytor lyckas bygget, och den publika sajten blir ett tomt skal. | Lås 1 i panelen före mergen och lås 2 i stommens `vercel.json`, se 1.2. | Ja, för panelen |
| Render, `scoutgaming-studio-worker` (`srv-dbmgohdbedkc73e2lc90`) | `services/studio-worker/render.yaml:16` (`autoDeployTrigger: commit`), byggfilter rad 53–78 | Stommen raderar filer i nästan hela filtret, så ett bygge startar. Dockerfilen på rad 13 finns inte längre. Bedömning: bygget faller och gamla imagen kör vidare. Hinner ett bygge igenom avbryts ett pågående betalt steg (`services/studio-worker/README.md:189`). | Inställningen Auto-Deploy till Off i Renders panel. Filen i repot styr inte tjänsten: den är skapad via API och `render.yaml` är bara referens (rad 1–3). | Ja |

### 1.2 De två låsen på Vercel

Använd båda. De är oberoende: panelens lås håller om filen blir fel, och filens lås håller om panelen ändras.

1. **Panelen, före mergen.** Projektet `scoutgaming` har en "Ignored Build Step" som i dag släpper igenom bara `main` (`START-HERE.md:64`). Skriv av dagens kommando ordagrant och byt det mot `exit 0`, som betyder "bygg inte" (`docs/plans/MILJOER.md:157` använder samma regel).
2. **Repot, i stommens PR.** Stommens `vercel.json` får bara detta innehåll. `services`, `rewrites` och `routes` tas bort, liksom `apps/web/vercel.json`.

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "git": { "deploymentEnabled": { "**": false, "*": false, "main": false, "preview": false } }
}
```

Lägg aldrig in `ignoreCommand` i filen. Den går före panelens kommando (`docs/plans/REN-PRODUKTION.md:64`) och skulle göra det första låset verkningslöst.

### 1.3 GitHub Actions på `main`

Ingen av dessa rullar ut något, men de blir röda eller slutar fungera. Allt ändras i stommens PR.

| Flöde | Var | Utan åtgärd | Åtgärd |
|---|---|---|---|
| `croupier.yml`, vid PR, push och söndagar | rad 28–36, checken `CI` på rad 490–491 | Letar efter raderade filer. Checken `CI` blir röd eller uteblir, och `CI` är obligatorisk. | Ersätts av den nya lilla filen med ett jobb som heter exakt `CI`. |
| `foreign-branch-guard.yml` | rad 25, 31–39 och 45 | Stommens egen PR prövas med gamla `main` och går igenom. Nästa PR hämtar `tools/`, `inbox/people.json` och `apps/admin/package.json` från stommen och faller om de saknas. Då kan ingen PR mergas. | Jobbnamnet `Foreign branch guard` behålls. Skript, personlista och Node-version får nya sökvägar i samma PR. |
| `environments.yml`, varje natt 03:00 UTC | rad 31–33 | Blir röd de nätter `main` har rört sig. | Raderas. |
| `kretslopp.yml`, varje natt 03:30 UTC och vid push | rad 23–30 | Blir röd vid nästan varje merge. | Raderas. |
| `product-container-check.yml`, `studio-worker-container.yml` | sökvägsfilter rad 10–15 respektive 11–16 | Kan starta vid stommens push om filerna ligger kvar, och faller. | Raderas. |
| Fyra `moving-gpu-*.yml` | bara manuell start, prep-bygget även via PR-etikett | Går inte att köra utan `services/moving-gpu-*`. | Raderas. |

### 1.4 Tjänster som inte följer `main`

| Tjänst | Var det står | Följd av mergen |
|---|---|---|
| Render `croupier-v3`, spelmotorn (`srv-dbd6nfon74is73aiblf0`) | `ops/cloud/RENDER-V3.md:15`: auto-deploy av | Ingen. **Fälla:** Renders `trigger_deploy` tar grenens senaste commit, alltså stommen (`docs/operations/ENVIRONMENT-RESTORATION.md:27`). En ändrad miljövariabel via Render MCP startar också en deploy direkt (samma fil rad 40). |
| Render `croupier-lab-director` och `croupier-lab-openclaw` | `services/openclaw/lab/render.yaml:12` och `:76`: `autoDeployTrigger: "off"` | Ingen utrullning. Om filen är kopplad som Blueprint kan synken klaga när den raderas. Kopplingen måste läsas i panelen. |
| Vercel `scoutgaming-preview` | `START-HERE.md:69`, `vercel.json:8` | Ingen, den bygger bara grenen `preview`. |
| Render `scoutgaming-preview-engine` (`srv-dbf61l0m7kps73ft7mk0`) | `START-HERE.md:70`: byggs automatiskt från `preview` | Ingen, så länge ingen för över stommen till `preview`. Dokumenten är oense om automatiken: `RENDER-V3.md:19` skriver "om auto-deploy är av". |
| RunPod, Neon, Blob | – | Ingen. De läser inte GitHub. |

## 2. Ordningen

### Före stommens merge

| Steg | Vad | Kontroll som visar att det tog | Ja krävs |
|---|---|---|---|
| 1 | **Skriv ett kvitto över dagens läge** utanför repot: `main`-SHA, Vercels produktionsdeploy (`dpl_…` och commit), motorns commit, dagens Ignored Build Step, auto-deploy per Render-tjänst, namnen på miljövariablerna per tjänst och alla RunPod-platser. | `https://croupier-v3.onrender.com/__cloud/version` ger en commit och `/__cloud/health` ger ok. Alla fält i avsnitt 6 är ifyllda. | Nej, bara läsning |
| 2 | **Se till att motorn och webben kör samma produktkod.** Repot säger att motorn körde `3216f874c` den 11 november (`docs/NEXT-AGENT.md:24`). Sedan dess har #1331 och #1332 ändrat fem filer under `services/game`. Om motorn är äldre: rulla ut `09a3002b` med `tools/render-deploy.mjs` medan verktyget finns på `main`. | `/__cloud/version` visar `09a3002b…`. En hand är spelad på www. | Ledaren avgör inom ägarens stående ja för motorn |
| 3 | **Spara en verktygslåda.** Behåll en klon låst på `09a3002b` utanför projektmappen. `render-deploy`, `tal-status`, `saldo`, `backup-render-state` och `check-environments` behövs under frysningen men försvinner från `main`. | `node tools/render-deploy.mjs --service croupier-v3 --commit <fryst SHA> --production --dry-run` går igenom från klonen. Det läser bara, men kräver Renders nyckel i klonens egen `.env.local`. | Nej |
| 4 | **Kontrollera att inget betalt studiojobb kör:** köade och körande rader i `croupier_studio.studio_jobs`. | Noll rader. Annars väntar steget. | Nej |
| 5 | **Stäng av workerns Auto-Deploy** i Renders panel. Alternativet är att pausa hela tjänsten, se avsnitt 3. | Tjänsten visar Off. `/healthz` svarar som förut, eller tjänsten står som pausad. | **Ja** |
| 6 | **Sätt Vercels Ignored Build Step till `exit 0`** i `scoutgaming`. | Nästa merge till `main`, till exempel målbilden, ger ingen ny produktionsdeploy, eller en som står som avbruten. Domänen visar samma `dpl_…` som i steg 1. Det är generalprovet, och det görs innan stommen finns. | **Ja** |
| 7 | **Säg till ägarna.** Öppna PR:er #1333, #1334 och #1319 går inte att merga efter stommen (`luckor.json`, `otackt`). Ingen för över `main` till `preview`. | Ägarna har svarat eller PR:erna är stängda. | Ja, för att kontakta andra |

### I stommens PR

8. Ny `vercel.json` enligt 1.2, och `apps/web/vercel.json` raderas i samma ändring.
9. Nya `.github/workflows` med jobben `CI` och `Foreign branch guard`. De gamla flödena i 1.3 raderas.
10. Ny CI läser inte `CROUPIER_GAME_DATABASE_URL`. Hemligheten ligger kvar i GitHub, eftersom en återgång behöver den (avsnitt 4).
11. Tjänste-id:n, projekt-id:n och domäner ur `tools/environments.json` och `tools/render-services.json` förs över till ett enda nytt driftregister innan filerna raderas.
12. Listan över GPU-platser i avsnitt 3 sparas i samma register. I repot finns den bara i filer som raderas.

Kontroll före merge: båda checkarna är gröna på PR:ens senaste commit. `git show <PR-head>:vercel.json` visar `"main": false`. Ingen fil under `.github/workflows` har `schedule:`.

### Efter stommens merge

| Steg | Kontroll |
|---|---|
| 13. Vercel | Deploylistan har ingen ny produktionsdeploy för merge-SHA:n, eller så står den som avbruten. www visar samma `dpl_…` som i steg 1. |
| 14. Render | Ingen ny deploy på någon av de fem tjänsterna. `/__cloud/version` är oförändrad. |
| 15. Spelet | En demohand är spelad på www. Inloggning, lobby och bord fungerar som före mergen. |
| 16. GitHub | En liten prov-PR får båda checkarna gröna. Det visar att grenvakten hittar sina filer i stommen. |
| 17. Nästa morgon | Inga schemalagda körningar har startat. |

### Regler under frysningen

- Ingen kör `trigger_deploy`, "Deploy latest commit" eller "Rebuild" på en Render-tjänst.
- Ingen ändrar miljövariabler på `croupier-v3` via MCP. Måste ett värde ändras används REST, som inte startar någon deploy (`ENVIRONMENT-RESTORATION.md:32`), och sedan en utrullning låst till den frysta SHA:n från verktygslådan.
- Ingen kör SQL från stommen mot `scoutgaming_main`. Motorn och Admin nekar en migrering de inte känner (`ops/neon-game/migrations.mjs:75`), så en enda ny rad kan stoppa nästa omstart.
- Produktionens nycklar byts inte ut. Bedömning: en Vercel-deploy behåller värdena den byggdes med, så ett byte bryter den utan att den kan byggas om från `main`.
- **Den gamla produkten går inte att rätta på vanligt sätt.** En rättning kräver återgång enligt avsnitt 4 eller ett manuellt bygge från verktygslådan. Ägaren bör veta det innan han säger ja.

## 3. Vad som kostar under frysningen

**Slutsats.** Det fasta som kan stängas direkt är workern och previewmiljön. Den största rörliga kostnaden är talets GPU, och den stängs av per dealer i Admin utan utrullning.

Belopp står bara där repot har dem. Renders planpriser kommer från `services/studio-worker/README.md:188`, som själv säger att listan gäller till och med 2025.

| Kostnad | Belopp i repot | Behövs av den frysta sajten? | Kan stängas när ägaren säger ja |
|---|---|---|---|
| Vercel-teamet `scoutgaming` | Okänt | Ja | Nej |
| Render `croupier-v3`, plan `1c-2g` | Okänt | Ja | Nej, först efter etapp 7 |
| Render `scoutgaming-studio-worker`, Standard | 25 USD i månaden | Nej, `services/game` har ingen hänvisning till den | **Direkt.** Pausa tjänsten. Studions jobb (ny dealer, talbank, repliker) slutar fungera. |
| Disken `studio-worker-data`, 25 GB | 0,25 USD per GB och månad, alltså 6,25 USD | Nej | När tjänsten raderas. Innehållet försvinner med den. |
| Render `croupier-lab-director`, Starter, och 1 GB disk | 7 USD och 0,25 USD i månaden | Bara chatt och tal | Direkt om ägaren godtar en dealer utan chattsvar och nytt tal. |
| Render `croupier-lab-openclaw`, Standard, och 1 GB disk | 25 USD och 0,25 USD i månaden | Bara chatt och tal | Samtidigt som Director. |
| Render `scoutgaming-preview-engine` | Okänt | Nej | **Direkt.** Pausa den. |
| Neon `croupier-production` | Okänt | Ja | Nej. Motorns frågor höll databasen vaken dygnet runt i november (`docs/plans/PRESTANDA-1106.md:66`). #1331 låter tomma bord vila, vilket är ett skäl till steg 2. |
| Neon `scoutgaming-preview` | Okänt | Nej | Med previewmotorn. Radering är ett eget steg. |
| Blob `scoutgaming-main-media` | Okänt | Ja | Nej |
| Blob `scoutgaming-preview-blob` och gamla `croupier-media-private` (1,28 GB) | Okänt | Nej | Molndata: eget steg och eget ja, med kontrollerad kopia först. |
| GPU hos RunPod, varm dealer | 1,10 USD i timmen och minst 0,05 USD per svar. Tak: 10 USD varm tid per dygn och 80 USD per dygn totalt (`docs/media/RORLIGT-TAL-FELSOKNING.md:24, 66`) | Bara rörligt tal | **Direkt:** Stäng av på dealerns kort i Admin. Kostar bara när någon spelar. |
| OpenAI och ElevenLabs per anrop | Okänt | Bara chatt och tal | Följer Director och talet. |
| GitHub: paketet `moving-gpu-worker`, 40,8 GB unika lager (`docs/operations/images.json:6`) | Okänt | Så länge en GPU-plats använder imagen | Sist, efter GPU-platserna. |

Workern, Director och Gateway kostar alltså 57 USD i månaden i planer och 6,75 USD i disk enligt repots priser. Om Render tar betalt för disken på en pausad tjänst är okänt.

**GPU-platserna som ska sparas i listan** (`docs/NEXT-AGENT.md:22-23, 32`, `docs/operations/images.json:21-22, 70-74`):

| Plats | Id | Åtgärd |
|---|---|---|
| Dealerplats 1, 2 och 3 | `bo8xu23swg5cmr`, `1pt07624s5iqfg`, `aitw3igocyrcf4` | Stäng av i Admin nu. Radera efter etapp 7. |
| Dealerplats 4 | `52zzvr5p1nbi6h` | Talet är redan av. Kan raderas när ägaren säger ja. |
| Dealerplats 5, äldre, på ägarens konto | `7rc53e1qr8cefa` | Ägarens beslut är öppet sedan november. |
| En plats med samma namn på ett annat konto | står i `docs/operations/images.json` | Inte scoutgamings. Rörs inte. |
| Ett labbs plats | står i `docs/operations/images.json` | **Får aldrig röras.** |

*29 december sen natt: ägaren behåller GPU-workern och platserna tills vidare, se [driftregistret](../drift.md).*

Knappen Ta bort GPU-plats körs av workern och nekar dessutom Mauds och Veras platser (`packages/studio-registry/server/studio-jobs-contract.mjs:271, 295`). När workern är pausad raderas platserna direkt hos RunPod.

**Stäng i denna ordning:** talet av i Admin, sedan kontroll hos RunPod att `workersMin` är 0 på de tre platserna, sedan Director och Gateway. Motorn är den som sätter `workersMin` till 0. Dör eller pausas motorn med en varm plats fortsätter GPU:n att kosta tills någon stänger den (`RORLIGT-TAL-FELSOKNING.md:25`). Samma kontroll görs innan `croupier-v3` pausas i etapp 7.

## 4. Så backar man

**Slutsats.** Den publika sajten behöver inte backas, eftersom den aldrig lämnar det frysta bygget. Återgång gäller `main`. Den är möjlig så länge den gamla databasen, Blob-lagret, tjänsterna och GitHub-hemligheterna är orörda. Därför raderas inget av det före etapp 7.

1. **Visar www fel sida ändå:** välj Instant Rollback i Vercels panel till `dpl_…` från steg 1. Efter det får nya `main`-byggen inte domänen förrän någon befordrar ett bygge för hand (`ENVIRONMENT-RESTORATION.md:27`). Det måste hävas i etapp 7.
2. **Har motorn fått fel kod:** kör `render-deploy.mjs` med den frysta SHA:n från verktygslådan. Verktyget kräver att commiten finns i `origin/main` (rad 176). Det gör den, eftersom stommen är en vanlig merge och inte skriver om historiken.
3. **Ska dagens kod tillbaka på `main`:** gör en PR från `jakob/*` med `git revert -m 1 <stommens merge-commit>`. Använd aldrig force-push. En fristående kopia finns på D: enligt protokollet.

Fyra saker som annars stoppar den återgången:

- **Gamla CI nekar två filer.** Revert-PR:en kör den gamla CI-filen, och `tools/check-repo-limits.mjs` nekar nya binärer under `media/` (rad 89). `media/game/runtime/assets/cardback.png` och `media/game/runtime/audio/ambience.mp3` räknas som nya när de kommer tillbaka. Revert-PR:en måste därför innehålla ett undantag för just de två sökvägarna. Bedömning efter läsning, inte provkört.
- **Gamla CI läser produktionens databas** (`croupier.yml:476-480`). `CROUPIER_GAME_DATABASE_URL` måste finnas kvar i GitHub och databasen ha samma migreringar som i dag.
- **Vercel bygger igen.** Den gamla `vercel.json` har `"main": true`. Lägg tillbaka det sparade Ignored Build Step-kommandot först när bygget ska släppas fram.
- **Stommen kan inte mergas om rakt av.** Git ser den som redan inmergad. Vägen framåt är en revert av reverten.

Kontroll: `git diff 09a3002b origin/main` visar bara undantaget och det som avsiktligt lagts till efteråt, till exempel `nystart/`. Checkarna `CI` och `Foreign branch guard` är gröna, och en hand går att spela på www.

**Punkten utan återvändo** är när den gamla databasen, Blob-innehållet eller Render-tjänsterna raderas. Det kräver ett eget ja, tidigast när den nya produktionen är provad.

## 5. Etapp 7: ställ om driften

**Slutsats.** Bygg det nya bredvid det gamla och flytta domänen sist. Ändra inte `croupier-v3` och den gamla databasen på plats: då försvinner återgången i samma ögonblick. `<…>` är namn som mappträdet i målbilden bestämmer.

### 5.1 Det som ställs in på nytt

| Tjänst | Dagens värde | Nytt värde |
|---|---|---|
| Vercel, tjänster i `vercel.json` | `apps/web`, `apps/admin`, `apps/studio`, `apps/speech` | `<spelarens webbapp>`, `<chefens och bolagets yta>`, `<studion>`, `<realtidskanalen>`. Rotmapp, installations- och byggkommando per tjänst. |
| Vercel, adresser | `/shared-room/*` till `speech`; `/admin`, `/partner` och `/lobby` till `admin` under `/admin-app` (`vercel.json:41-85`) | Skrivs på nytt. `/shared-room/*` ska fortsatt nå realtidskanalen, med 600 sekunders gräns som i dag (rad 18). Lobbyn går till spelarens webbapp. |
| Vercel, låsen | `exit 0` i panelen, `"main": false` i filen | `"main": true` i filen, och det sparade kommandot tillbaka i panelen. |
| Render, spelmotorn | `croupier-v3`, `ops/cloud/Dockerfile.game`, kontext `.`, hälsa `/__cloud/health` | **Ny tjänst** i Frankfurt med `<motorns Dockerfile>`, `<hälsoväg>`, eget byggfilter och auto-deploy av. |
| Render, dealerworkern | `services/studio-worker/Dockerfile` | **Ny tjänst** med `<dealerworkerns Dockerfile>` (Python, MediaPipe, Blender). Plan och disk är okända tills minnet är uppmätt. |
| Blob | `scoutgaming-main-media`, prefix `croupier/…` | Nytt prefix eller nytt lager. Dockor från games och casino läggs in utan gamla sökvägar. |
| GitHub | `CROUPIER_GAME_DATABASE_URL`, `CROUPIER_PREVIEW_DATABASE_URL`, `VERCEL_TOKEN` i miljön `kretslopp-moln` | Tas bort efter omställningen. Bedömning: låt nya CI köra mot en egen tillfällig Postgres och inte ha någon produktionsnyckel, eftersom repot är publikt (`environments.yml:11-12`). |

### 5.2 Miljövariabler vid namn

| Var | Behövs i den nya driften | Sätts inte igen |
|---|---|---|
| Vercel | `CROUPIER_PUBLIC_ORIGIN`, `CROUPIER_BACKEND_ORIGIN`, `CROUPIER_VERCEL_INGRESS_SECRET`, `CROUPIER_GAME_DATABASE_URL`, `BLOB_READ_WRITE_TOKEN`, `RESEND_API_KEY`, `CROUPIER_STUDIO_MAIL_FROM` | `RUNWAY_API_KEY`, `OPENAI_API_KEY`, `OPENCLAW_*`, `CROUPIER_AI_IMAGE_*`, `CROUPIER_AI_MOTION_*`, `CROUPIER_DEALER_IMPORT_AI`, `CROUPIER_STUDIO_MOVING_DRIFT_*`, `STUDIO_WORKER_ADMIN_TOKEN`, `ELEVENLABS_*_VOICE_ID` |
| Spelmotorn | `CROUPIER_CLOUD_LAUNCH`, `CROUPIER_GAME_DATABASE_URL`, `CROUPIER_PUBLIC_ORIGIN`, `PUBLIC_URL`, `CROUPIER_VERCEL_TRANSPORT_ORIGIN`, `CROUPIER_VERCEL_INGRESS_SECRET`, och `BLOB_READ_WRITE_TOKEN` om motorn läser media. Vid första start mot tom databas även `CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER` och `_PASSWORD`, som tas bort efteråt. | Alla `CROUPIER_*SPEECH*`, `OPENCLAW_*`, `RUNPOD_*`, `ELEVENLABS_API_KEY`, `CARTESIA_API_KEY`. `CROUPIER_SHARED_TABLE_ENABLED` när delat bord är enda flödet. |
| Dealerworkern | En egen databasadress, `BLOB_READ_WRITE_TOKEN`, en tjänstetoken och `MESHY_API_KEY` (namnet i games) | `RUNWAY_API_KEY`, `STUDIO_WORKER_RUNPOD_API_KEY`, `ELEVENLABS_API_KEY` |

- `CROUPIER_STUDIO_ENVIRONMENT_ID` och `CROUPIER_STUDIO_WORKSPACE_ID` krävs i dag på båda sidor. De faller bort om grundschemat inte har den uppdelningen.
- Motorn och Vercel måste ha samma nya `CROUPIER_VERCEL_INGRESS_SECRET`. Den gamla motorn behåller den gamla.
- Känsliga värden går inte att läsa tillbaka ur Vercel (`ENVIRONMENT-VARIABLES.md:24`). Den som byter dem behöver ha dem sparade.
- Om prefixet `CROUPIER_` ska bort är etapp 4 rätt tillfälle, när koden skrivs. Då gäller de nya namnen här.

### 5.3 Databas och roller

- Dagens rollfil nekar varje databas utom tre namngivna (`ops/neon-game/roles/01-roles.sql:28-37`). Den nya databasen behöver en egen rollfil.
- Fyra roller: `<databas>_migrator` äger schemat, `<databas>_app` läser och skriver utan att kunna ändra schemat, `<databas>_readonly` läser och `<databas>_worker` når bara jobbkön.
- App- och läsrollen skapas med SQL, aldrig i Neons konsol. Konsolen gör dem till medlemmar i `neon_superuser` (samma fil rad 18–19).
- Ordning: tom databas, roller, lösenord, grundschema som migrator, rättigheter, kontroll av rättigheterna, sist adresserna till tjänsterna.
- Bedömning: lägg databasen i ett eget Neon-projekt. En återställd gren skriver över alla databaser i den, och hela det gamla projektet kan då raderas för sig.

### 5.4 Ordning och kontroller

| Steg | Kontroll | Ja krävs |
|---|---|---|
| 1. Skapa databas, roller och grundschema. | Approllen kan inte skapa en tabell. Läsrollen kan inte skriva. | Ja, ny resurs |
| 2. Skapa den nya motorn och rulla ut en låst SHA. | Hälsan är ok, versionen visar rätt SHA och ett osignerat anrop nekas. | Ja, ny kostnad |
| 3. Skapa första kontot med bootstrap-paret och ta bort paret. | Inloggning fungerar efter en ny utrullning utan paret. | Nej |
| 4. Bygg webben på en provadress (se Invändningar). | Chef, spelbolag och spelare loggar in. En hand är spelad, avräknad och kvar efter omladdning. | Ja |
| 5. Lägg in de nya värdena i Vercel `scoutgaming` och slå på bygget igen. Häv en eventuell Instant Rollback. | `main` ger en ny deploy med de nya tjänsterna. | **Ja**, publikt byte |
| 6. Peka www.scoutgaming.tech på den nya deployen. | En hand är spelad på www. Webben och motorn visar samma SHA. | Samma ja |
| 7. Ha kvar den gamla motorn och databasen under en tid ägaren bestämmer. | Instant Rollback till det frysta bygget är möjlig hela tiden. | – |
| 8. Tal av, `workersMin` 0, pausa gamla tjänster, radera sist. | Ingen kostnad hos RunPod. Inga anrop till gamla adresser i loggen. | **Ja, per resurs** |

Domänen `www.scoutgaming.tech` ligger kvar i samma Vercel-projekt, så ingen DNS-ändring behövs för själva bytet.

## 6. Måste läsas i panelerna

| Var | Vad som är okänt |
|---|---|
| Vercel | Exakt Ignored Build Step i båda projekten. Produktionens `dpl_…` och commit. Om en Instant Rollback redan ligger kvar. Hur länge gamla deployer sparas, eftersom den frysta inte får gallras. Alla domäner och omdirigeringar i `scoutgaming`. Plan och kostnad. |
| Render | Faktisk auto-deploy, gren, Dockerfile-sökväg och byggfilter per tjänst. Vilken commit varje tjänst kör. Om OpenClaw-filen är kopplad som Blueprint med synk. Pris per plan och för disk på pausad tjänst. |
| Neon | Vilka migreringar som är körda. Backupgrenar och ögonblicksbilder som finns kvar. Hur länge historiken räcker (sex timmar enligt `ENVIRONMENT-RESTORATION.md:44`). Kostnad. |
| Blob | Storlek per lager. Om fler projekt använder samma lager. |
| RunPod, båda kontona | Vilka platser som finns i dag, `workersMin` på var och en, saldo och kostnad per timme. Listan ovan är från 11 november. |
| GitHub | Om checken `CI` i rulesetet är låst till en viss app. Vilka hemligheter som finns. Om fler konton kan ändra rulesetet. |
| Produktionens databas | Om ett betalt studiojobb kör. Vilka dealrar som har talet på. Om riktiga personer utanför teamet spelar. |

## Invändningar mot förutsättningarna

1. **Punkt 18, ingen previewmiljö.** Utan någon provadress möter den nya webben, motorn och databasen varandra för första gången på www. Förslag: ställ om projektet `scoutgaming-preview` och domänen preview.scoutgaming.tech till en tillfällig provadress för etapp 7, och radera dem efteråt. Vercels automatiska adresser räcker inte, eftersom servern bara godtar den exakta publika adressen (`docs/plans/MILJOER.md:157`).
2. **Protokollets frysning i en enda ändring.** Protokollet stänger av Vercels bygge i stommens PR. Det räcker troligen, men provas då först när det gäller. Panellåset i steg 6 är oberoende av filen och går att prova på en ofarlig merge.
