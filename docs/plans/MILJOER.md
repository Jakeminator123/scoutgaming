# Tre miljöer: main, preview och dev

Plan för Jakobs beslut 3 november 2026: ett repo, ett Vercel-projekt och tre brancher som
spårar tre miljöer. Planen bygger på den läsande miljögenomgången samma dag
(`C:/Users/jakob/dev/scoutgaming-recovery/2026-11-03/miljogenomgang-1103/MILJOGENOMGANG.md`, 45
bekräftade och 7 ifrågasatta rader) och Blob-inventeringen (`.../blob-inventering/README.md`).
Ingenting här är genomfört i molnet. Dagens drift beskrivs i [START-HERE](../../START-HERE.md#identiteter)
och gäller tills ett steg nedan är utfört och dokumentationen uppdaterad i samma leverans.

Jakobs ja krävs för allt som rör produktion, DNS/domäner, radering, betalda tjänster och databaser.
Varje sådant steg är märkt **Jakob: ja**. Hemligheter skrivs aldrig i Git, chatt eller kvitton;
kommandona nedan läser `RENDER_API_KEY`, Vercel-token och databasadresser ur gitignorerad `.env.local`
eller Jakobs nyckelhanterare och skriver aldrig ut dem.

## Målbild

Samma ord i alla fem system: miljöns namn är branchens namn.

| | `main` (produktion) | `preview` | `dev` |
| --- | --- | --- | --- |
| GitHub | `main`, PR-krav som i dag | `preview`, PR-krav (nytt) | `dev` (ny branch), PR-krav |
| Vercel | projekt `scoutgaming`, miljön Production, www.scoutgaming.tech | samma projekt, miljön Preview med branchvariabler, branchdomän preview.scoutgaming.tech | samma projekt, miljön Preview med branchvariabler, branchdomän dev.scoutgaming.tech |
| Render spelmotor | `croupier-v3` (`srv-dbd6nfon74is73aiblf0`), visningsnamn `scoutgaming-main-engine`; adressen `croupier-v3.onrender.com` behålls | ny tjänst `scoutgaming-preview-engine` (adress `scoutgaming-preview-engine.onrender.com`); dagens `srv-dbf61l0m7kps73ft7mk0` döps om till `scoutgaming-preview-engine-old` och raderas sist | ny tjänst `scoutgaming-dev-engine`, suspenderad mellan prov |
| Render Director | `croupier-lab-director` (`srv-danhlpjtqb8s73bv530g`), visningsnamn `scoutgaming-main-director` | ny `scoutgaming-preview-director` | ny `scoutgaming-dev-director` |
| Render Gateway | `croupier-lab-openclaw` (`srv-danhiv3tqb8s73burkq0`), visningsnamn `scoutgaming-main-gateway` | ny `scoutgaming-preview-gateway` | ny `scoutgaming-dev-gateway` |
| Neon | projekt `croupier-production` (`wandering-hill-60561912`), visningsnamn `scoutgaming-main`; databas `croupier_game` och roll `croupier_game` behålls | projekt `scoutgaming-preview` (`red-violet-36066351`), ny databas `scoutgaming_preview`, roller `scoutgaming_preview_migrator`, `_app`, `_readonly` | nytt projekt `scoutgaming-dev`, databas `scoutgaming_dev`, roller `scoutgaming_dev_migrator`, `_app`, `_readonly` |
| Blob | nytt lager `scoutgaming-main-media` med bara refererat spelmaterial; `croupier-media-private` frikopplas och raderas aldrig utan Jakobs ja | nytt lager `scoutgaming-preview-media`; `scoutgaming-preview-blob` frikopplas | nytt lager `scoutgaming-dev-media` |
| `CROUPIER_STUDIO_ENVIRONMENT_ID` | `production` (behålls: värdet är produktionsdatans scope) | `preview` | `dev` |
| GitHub-secret för readiness | `CROUPIER_GAME_DATABASE_URL` (läsroll enligt behörighetsuppdraget) | `CROUPIER_PREVIEW_DATABASE_URL` (ny databas, läsroll) | `CROUPIER_DEV_DATABASE_URL` (ny) |
| OpenClaw-minne och modellnyckel | Gatewayns disk `/data/openclaw` och egen `OPENCLAW_MODEL_API_KEY` | egen disk och egen modellnyckel | egen disk och egen modellnyckel |

**Vad som inte kan döpas om, och varför det får stå kvar:**

- Render-adresser (`*.onrender.com`) sätts vid skapandet. `croupier-v3.onrender.com` behålls: adressen är `RENDER_EXTERNAL_URL`, som `CROUPIER_MOVING_SPEECH_WORKER_ORIGIN` och `CROUPIER_VERCEL_TRANSPORT_ORIGIN` måste vara lika med (`ops/cloud/config.mjs`, raden med `WORKER_ORIGIN`), och RunPod-mallen `5dkkc3wolw` har den som callback. En egen domän löser inte det, eftersom `RENDER_EXTERNAL_URL` ändå är onrender-adressen. Visningsnamnet byts fritt (`PATCH /v1/services/{id}` med `name`). Previews adress `croupier-k06-k07-staging.onrender.com` försvinner i stället genom att tjänsten ersätts, vilket ändå behövs för den nya databasen, det nya lagret och den egna Directorn.
- Renders interna värdnamn för en privat tjänst (Gatewayn nås som `croupier-lab-openclaw:18789`) följer tjänstens ursprungliga slug. Efter ett namnbyte kontrolleras värdnamnet i panelen innan `OPENCLAW_HOSTPORT` röres.
- Neons projekt-ID:n (`wandering-hill-60561912`, `red-violet-36066351`) och endpoint-värdnamn är fasta; projektets visningsnamn byts fritt och ändrar inga anslutningar. Produktionens databas- och rollnamn `croupier_game` behålls: ett byte ändrar varje anslutningssträng (Vercel, Render, GitHub-secret, Kevins läsroll) och kräver nedtid.
- Vercels miljönamn Production och Preview är fasta. Preview- och dev-miljön skiljs på branch (branchdomän och branchbundna variabler), inte på miljönamn. Ett "custom environment" (konto­gräns 1) räcker inte till två och används inte.
- Blob-lager kan inte döpas om i panelen; därför ersätts de med nya lager som bara innehåller refererat material.
- `kevin_migration_readonly` i produktionens Neon, Kevins brancher och deras skydd rörs inte.

## Principer

1. En miljö lånar inget från en annan: inga produktionshemligheter, ingen produktions-Director, inget delat OpenClaw-minne. Spelchatten är en produktfunktion och ska svara i varje miljö från miljöns egen Director och Gateway.
2. Flödet är featurebranch → PR till `dev` → PR `dev` → `preview` → PR `preview` → `main`. Varje PR granskas och mergas av merge-agenten med `node tools/merge-pr.mjs`. Hotfix direkt från `jakob/*` till `preview` eller `main` är fortsatt tillåtet, och `main` får mergas nedåt (synk) till `preview` och `dev`. Omläggningen ligger i repot bakom policyflaggan `promotionChain` i `tools/repository-policy.json`, som är av tills molnet är klart.
3. Varje ändring i molnet följs av dokumentation i samma leverans: [START-HERE](../../START-HERE.md#identiteter), [CLOUD-DELIVERY](../operations/CLOUD-DELIVERY.md), [ENVIRONMENT-VARIABLES](../operations/ENVIRONMENT-VARIABLES.md) med registret `docs/environment-variables.json`, [ENVIRONMENT-RESTORATION](../operations/ENVIRONMENT-RESTORATION.md), Atlas (`tools/system-map/relations.json`) och kontrollverktygets manifest.
4. Neon: ett projekt per miljö, inte grenar i ett projekt. Grenar i samma projekt ärver förälderns roller och lösenord, delar projektets compute-kvot och inställningar, och en återställning eller "reset from parent" i konsolen riktar sig mot en syskongren. Separata projekt ger egna endpoints, roller och lösenord per miljö, egen compute-mätning (inventeringen visar redan 34 h mot 22,5 h per projekt) och samma mönster som produktion och preview redan har. Nackdelen är att data inte kan kopieras med ett grenklick, men miljöerna ska ändå bara innehålla eget material. Kontrollera projektgränsen i Neons Launch-plan innan `scoutgaming-dev` skapas.
5. Render för dev: egen motor `scoutgaming-dev-engine` på minsta plan, suspenderad när inget prov pågår. dev.scoutgaming.tech behöver en nåbar motor för att spela; en lokal motor nås inte från Vercel. När Jakob kör lokalt startar han motorn lokalt mot samma dev-databas och dev-lager (`CROUPIER_GAME_DATABASE_URL`, `BLOB_READ_WRITE_TOKEN` och scope `dev`/`croupier` i gitignorerad env-fil). Suspenderade Render-tjänster debiteras inte för compute; diskar debiteras per GB.
6. Director och Gateway per miljö skapas från en Render-Blueprint per miljö (en kopia av `services/openclaw/lab/render.yaml` med miljöns namn och `branch`), med egna `LAB_API_TOKEN`, `OPENCLAW_API_KEY`, `OPENCLAW_PRODUCT_SPEECH_TOKEN`, `OPENCLAW_STUDIO_ADMIN_DEVICE_KEY` och egen `OPENCLAW_MODEL_API_KEY` (eget OpenAI-projekt per miljö, så budget och loggar skiljs). Talet är fortsatt pausat: talflaggorna förblir av i preview och dev; Director och Gateway finns för chatten.

## Beslut och rekommendationer

Inventeringens punkter under "Jakob behöver besluta om", plus de val som den här planen tillför.

| Fråga | Rekommendation | Varför |
| --- | --- | --- |
| Spelchatten i preview | Egen Director och Gateway för preview (och dev). Det lånade paret `OPENCLAW_PRODUCT_SPEECH_URL`/`_TOKEN` i previewmotorn tas bort först när previews egna tjänster svarar. | Chatten är produktfunktion; previews samtal får inte gå via produktionens Director eller dess minne. Jakobs precisering 2026-11-03. |
| Produktionens tal och kamera (flaggor `=1`, 20 USD/dygn) när talet är "pausat" | Behåll som i dag och skriv i NEXT-AGENT att produktionens strömmade tal och kamera är live inom budgeten; "pausat" gäller utvecklingen. Vill Jakob stänga av: sätt `CROUPIER_GENERATED_SPEECH`, `CROUPIER_CLOUD_GENERATED_SPEECH`, `CROUPIER_GENERATED_SPEECH_STREAMING`, `CROUPIER_DEALER_SPEECH_PROFILES` (och ev. `CROUPIER_ASTRID_CAMERA`) till `0` tillsammans, med tomma bord, annars startar motorn degraderad (`config.mjs` speechFail). | Ingen produktionsändring utan produktskäl; budgeten är begränsad. **Jakob: ja** om flaggorna ska ändras. |
| Neon- och Blob-urkoppling i produktionens Vercel-projekt (16 `CROUPIER_NEON_*`, `CROUPIER_MEDIA_STORE_ID`) | Ja: koppla loss resurserna från projektet `scoutgaming`, radera aldrig resurserna. Görs mellan två main-deployer, efter läsprovet av produktionens Blob. | Ingen kod läser posterna; databasen väljs bara av `CROUPIER_GAME_DATABASE_URL`. Återställning: koppla på igen. **Jakob: ja.** |
| Migreringar och raderingar i Neon | Previews ledger behöver inte komma ikapp i `croupier_staging`: den nya databasen får hela schemat. Kör `013-ledger-backfill` i produktionen (DML, idempotent) via `tools/prepare-ledger-backfill.mjs`. Restore-databaserna raderas tillsammans med `croupier_staging` i sista fasen. | Arbete på en databas som ska raderas är bortkastat. **Jakob: ja** per databasåtgärd. |
| Separata app- och CI-läsroller | Ja. Nya miljöer får `_migrator`, `_app` och `_readonly` från start. Produktionens approll i stället för ägarroll och läsroller för CI tas fram i det separata behörighetsuppdraget (Jakob har sagt ja; en annan agent levererar SQL och steg). Den här planen återanvänder dess skript för preview och dev och duplicerar det inte. | Publikt repo med skrivande roll i CI är onödig exponering. |
| Serverspärr på `preview` | Ja, som del av flödet: rulesets för `preview` och `dev` kräver PR, `CI` och `Foreign branch guard`, med Admin-bypass. | Ersätter förslaget "Restrict updates"; samma skydd som `main`. **Jakob: ja.** |
| Repo privat | Ja, enligt [övergångsplanen](../incidents/2026-10-31-clean-repository-plan.md); separat beslut, blockerar inte miljöerna. | Minskar risken med CI-hemligheter och fork-PR:er. |
| Resend och Runway i preview och dev | Av och dokumenterat: syntetiska konton, inga riktiga mejl, inget materialskapande på betald tjänst. Behövs mejlflödet i preview: egen Resend-nyckel med sändrätt för en egen avsändardomän, aldrig produktionens. | Kostnad och risk utan produktvärde. |
| Byggmaskin | Med ett projekt gäller projektets fasta byggmaskin alla brancher; previews elastiska maskin och `enableAffectedProjectsDeployments` försvinner med det projektet. | Ingen separat inställning kvar att välja. |
| Neon: grenar eller projekt | Projekt per miljö (princip 4). | Egna roller och lösenord per miljö. |
| Render för dev | Egen motor, suspenderad mellan prov (princip 5). | Nåbar från dev.scoutgaming.tech. |
| Previews innehåll i den nya databasen | Återställ `croupier_staging` till `scoutgaming_preview` med `pg_dump`/`pg_restore` och byt scopet `staging_k06_k07` → `preview` i dumpen. Alternativet är en tom databas där Kevins uppladdning och övrigt material läggs upp igen via produktens API:er. | Restore är den dokumenterade, provade vägen (O02/O03) och bevarar Blob-sökvägarna, så lagerkopian kan verifieras hash för hash. **Jakob: ja** (val). |
| Devs innehåll | Återställ från den nya previewdatabasen med scope `dev`, eller börja tomt med bootstrap-admin (`CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER/PASSWORD` vid första start, tas bort efteråt). | Spelbart innehåll från dag ett; Jakob väljer. **Jakob: ja** (val). |
| Jakobs speglade inloggningar | Följer med restoren till preview och dev. Lösenord byts aldrig av planen. | Beslut 2026-10-28 gäller. |
| OpenAI-nycklar | Ett OpenAI-projekt per miljö: Gatewayns modellnyckel, Studios `OPENAI_API_KEY` (AI-bilder, klippassistent) och ev. `CROUPIER_ASTRID_TRANSLATION_KEY`. Produktionens nyckel förekommer bara i produktion. | Egen budget och egna loggar per miljö. |
| GitHub-miljöer | De sex inaktuella raderas; Vercel skapar nya "Preview – scoutgaming"-poster när projektets GitHub-deployments är på. | Enbart städning. |
| Klassiskt branchskydd på `main` | Ta bort den klassiska regeln och behåll rulesetet `24642403`. | En sanning. **Jakob: ja** (säkerhetsändring). |

## Ofarliga preview-rättelser som kan köras direkt

Inga produktionsändringar, inga raderingar av data, inga kostnader. Jakob godkände exakt dessa fem
steg 2026-11-03 (uppdragsbriefen), så de behöver inget nytt ja; steg 3 tar bort en domän på
Vercel-projektet, ingen DNS-post. Kör dem när Kevin-agentens uppladdning till preview är klar, så
att en omdeploy inte stör pågående arbete. Variabler:
`TEAM=team_Scxorb9qtZHjNae1YEQnFCaT`, `PRJ=prj_7dgyvW5zakx1qJ8YaH5pueVTVi14`,
`SRV=srv-dbf61l0m7kps73ft7mk0`; `$VERCEL_TOKEN` och `$RENDER_API_KEY` läses in utan echo.

| Steg | Kommando | Förväntat | Kontroll | Återställning |
| --- | --- | --- | --- | --- |
| 1. Framework preset Services | `curl -s -X PATCH "https://api.vercel.com/v9/projects/$PRJ?teamId=$TEAM" -H "Authorization: Bearer $VERCEL_TOKEN" -H "Content-Type: application/json" -d '{"framework":"services"}'` | 200, svaret har `"framework":"services"` | `curl -s "https://api.vercel.com/v9/projects/$PRJ?teamId=$TEAM" -H "Authorization: Bearer $VERCEL_TOKEN" \| jq -r .framework` → `services`; nästa push till `preview` bygger samma tre tjänster | Samma PATCH med `{"framework":null}` |
| 2. Inga brusdeployer från andra brancher | `curl -s -X PATCH "https://api.vercel.com/v9/projects/$PRJ?teamId=$TEAM" -H "Authorization: Bearer $VERCEL_TOKEN" -H "Content-Type: application/json" -d '{"previewDeploymentsDisabled":true}'`; nekar API:t fältet: Project → Settings → Git i panelen. Projektets `productionBranch` är `preview` (inventeringen, `GET /v9/projects`), så inställningen rör bara andra brancher | `previewDeploymentsDisabled: true`; produktionsbranchen `preview` påverkas inte | GET som ovan, `jq .previewDeploymentsDisabled` → `true`; `GET /v6/deployments?projectId=$PRJ&limit=20` visar inga nya `main`-/`kevin-staging`-poster efter nästa push dit | PATCH med `false` |
| 3. Aliaset `croupier-k06-k07-staging.vercel.app` bort | `curl -s -X DELETE "https://api.vercel.com/v9/projects/$PRJ/domains/croupier-k06-k07-staging.vercel.app?teamId=$TEAM" -H "Authorization: Bearer $VERCEL_TOKEN"` | 200; domänlistan saknar aliaset | `curl -sI https://croupier-k06-k07-staging.vercel.app/` ger Vercels 404, inte 200; `git grep -F croupier-k06-k07-staging.vercel.app origin/main` träffar bara dokument som rättas i samma leverans | `curl -s -X POST "https://api.vercel.com/v10/projects/$PRJ/domains?teamId=$TEAM" ... -d '{"name":"croupier-k06-k07-staging.vercel.app"}'` |
| 4. `ELEVENLABS_API_KEY` bort ur previewmotorn | `curl -s -X DELETE "https://api.render.com/v1/services/$SRV/env-vars/ELEVENLABS_API_KEY" -H "Authorization: Bearer $RENDER_API_KEY"` | 204; ingen deploy startas av REST, så värdet gäller till nästa deploy | `curl -s "https://api.render.com/v1/services/$SRV/env-vars" -H "Authorization: Bearer $RENDER_API_KEY" \| jq -r '.[].envVar.key'` saknar namnet (bara namn skrivs ut); efter nästa deploy `curl -s https://croupier-k06-k07-staging.onrender.com/__cloud/health` → ok. Talet är av (`CROUPIER_GENERATED_SPEECH=0`, inga dealerprofiler), så ingen läsare finns | Ingen: värdet var produktionens nyckel och ska inte tillbaka. Behöver preview tal får den en egen nyckel enligt [TALKEDJA-RUNPOD](../media/TALKEDJA-RUNPOD.md#aktivera) |
| 5. `preview` i kapp med `main` | På `main` i huvudcheckouten: `git fetch origin && git switch main && git pull --ff-only && node tools/push-github-work.mjs --environment preview` | Fast-forward; Vercel och Render bygger samma träd som `main` | `git ls-remote origin refs/heads/main refs/heads/preview` lika; `/__cloud/version` på previewmotorn visar samma SHA | Ingen (framåt enligt leveransreglerna) |

Steg 4 startar ingen deploy; steg 5 (eller en PR mot `preview`) gör det. Det lånade Director-paret
`OPENCLAW_PRODUCT_SPEECH_URL`/`_TOKEN` tas **inte** bort nu (fas 3 nedan). Övriga låg-risk-rader i
inventeringen (pooler-värd, `CROUPIER_DEALER_IMPORT_AI=1`, Plain-typ på AI-bildflaggorna, Sensitive
på Blob-token) ersätts av de nya resurserna och görs rätt från start där.

## Stegordning

Varje steg: kommando, förväntat resultat, verifiering, återställning och om det kräver Jakobs ja.
Faserna körs i ordning; inom en fas kan steg köras parallellt där inget annat sägs.

### Fas 0: repo-förberedelser utan molnändring

| Steg | Innehåll | Verifiering |
| --- | --- | --- |
| 0.1 | Denna plan, rättad START-HERE (aliaset är publikt), NEXT-AGENT och CLOUD-DELIVERY. | `node tools/check-documentation.mjs` |
| 0.2 | `dev` som miljöbranch i `tools/repository-policy.json` och promoteringskedjan bakom `promotionChain` (`enabled: false`) i `merge-pr.mjs`, `check-push-target.mjs`, `foreign-branch-guard.mjs` och `push-github-work.mjs`, med prov för både av och på. Inga rulesets ändras. | `node --test test/delivery/merge-pr.mjs test/delivery/github-workflow.mjs` |
| 0.3 | Läsande kontrollverktyg `tools/check-environments.mjs` med manifestet `tools/environments.json`, nattlig workflow som bara varnar, och Atlas-vyn "Miljöer" i `tools/system-map/relations.json`. | `node tools/check-environments.mjs --environment preview` lokalt; `python tools/atlas.py` |

### Fas 1: ofarliga preview-rättelser

Tabellen ovan, steg 1–5. Kräver inte Jakobs ja. Dokumentera i START-HERE och ENVIRONMENT-VARIABLES i samma leverans.

### Fas 2: Jakobs beslut

Tabellen under "Beslut och rekommendationer". Minsta uppsättning ja för att gå vidare: nya Neon-databaser
och projektet `scoutgaming-dev`, nya Blob-lager, nya Render-tjänster (Blueprint per miljö), OpenAI-projekt per
miljö, previews innehåll via restore, och flytten av preview.scoutgaming.tech till projektet `scoutgaming`.

### Fas 3: nya resurser per miljö (Jakob: ja)

| Steg | Kommando | Förväntat | Verifiering | Återställning |
| --- | --- | --- | --- | --- |
| 3.1 Neon preview: databas och roller | Konsolen: projekt `scoutgaming-preview` → gren `main` (`br-plain-voice-b9yu49xi`) → Roles: `scoutgaming_preview_migrator` → Databases: `scoutgaming_preview` med ägare migratorn. App- och läsroll med behörighetsuppdragets SQL (`CREATE ROLE ... LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE`, `GRANT CONNECT`, `USAGE`, DML respektive `SELECT`, default privileges från migratorn). API-alternativ: `POST https://console.neon.tech/api/v2/projects/red-violet-36066351/branches/br-plain-voice-b9yu49xi/roles` och `.../databases` med `NEON_API_KEY` (Jakob skapar nyckeln). | Tom databas med tre roller på samma endpoint `ep-billowing-surf-b93x7p3c` | `psql` som läsroll: `SELECT current_database(), current_user` och `\dn` tomt utom `public`; `has_schema_privilege` visar inga CREATE-rättigheter för app och readonly | `DROP DATABASE scoutgaming_preview`; `DROP ROLE` ×3 (bara så länge inget pekar dit) |
| 3.2 Neon dev: projekt | Konsolen: New project `scoutgaming-dev`, region `aws-eu-central-1`, Postgres 18 (samma som preview). API: `POST https://console.neon.tech/api/v2/projects` med `{"project":{"name":"scoutgaming-dev","region_id":"aws-eu-central-1","pg_version":18}}`. Sedan databas `scoutgaming_dev` och roller `scoutgaming_dev_*` som i 3.1. Marketplace-standarden `neondb`/`neondb_owner` lämnas orörd. | Nytt projekt-ID, egen endpoint | Som 3.1; kontrollera att projektet ligger i orgen `org-green-butterfly-00780270` | Radera projektet (bara så länge inget pekar dit) |
| 3.3 Blob: tre lager | `vercel blob store add scoutgaming-preview-media --region fra1 --scope scoutgaming`, samma för `scoutgaming-dev-media` och, efter Jakobs ja för produktion, `scoutgaming-main-media --region arn1`. Läs-/skrivtoken per lager hämtas i panelen (Storage → lagret; token skapas när lagret kopplas till projektet `scoutgaming`: koppla med prefix `PREVIEW_MEDIA_`, `DEV_MEDIA_` respektive `MAIN_MEDIA_` i rätt scope, kopiera värdet till de handsatta Sensitive-posterna i steg 5.3 och Render, koppla sedan loss). Varje lager är privat. | Tre tomma privata lager | `vercel blob list-stores --scope scoutgaming` visar fem lager (tre nya, två gamla); `vercel blob list --limit 1` med respektive token (kort session, filen raderas) ger tom lista | `vercel blob store remove <id>` så länge lagret är tomt |
| 3.4 Render-Blueprint per miljö (PR) | Nya filer `ops/cloud/render/scoutgaming-preview.yaml` och `ops/cloud/render/scoutgaming-dev.yaml`: spelmotorn (`type: web`, `runtime: docker`, `dockerfilePath: ./ops/cloud/Dockerfile.game`, `dockerContext: .`, `branch: preview`/`dev`, `autoDeployTrigger: commit` för preview och `off` för dev, `healthCheckPath: /__cloud/health`, `plan` som dagens previewmotor respektive `starter`), Director och Gateway kopierade från `services/openclaw/lab/render.yaml` med namnen `scoutgaming-<miljö>-director`/`-gateway`, `branch` satt och `fromService` omskrivna till de nya namnen. Hemligheter med `sync: false` eller `generateValue: true`; inga värden i filen. Registrera filerna i `docs/environment-variables.json` (`blueprint`-fält per tjänst). | Mergad PR | CI grön; `node tools/check-environment-variables.mjs` | Revert-PR |
| 3.5 Render preview: skapa tjänsterna | Render → Blueprints → New Blueprint Instance → repot, fil `ops/cloud/render/scoutgaming-preview.yaml`. Döp dessförinnan om dagens motor: `curl -s -X PATCH https://api.render.com/v1/services/srv-dbf61l0m7kps73ft7mk0 -H "Authorization: Bearer $RENDER_API_KEY" -H "Content-Type: application/json" -d '{"name":"scoutgaming-preview-engine-old"}'` så att namnet är fritt. REST-alternativ utan Blueprint: `POST /v1/services` per tjänst med samma fält. | Tre nya tjänster; motorns adress `https://scoutgaming-preview-engine.onrender.com` (får Render-suffix om sluggen är upptagen globalt; då används den adressen konsekvent) | `GET /v1/services?limit=50` listar namnen; Directorn svarar `{"ok":true}` på `/healthz` när env är satt (3.7) | Radera de nya tjänsterna; döp tillbaka den gamla |
| 3.6 Render dev: skapa tjänsterna | Som 3.5 med `ops/cloud/render/scoutgaming-dev.yaml`; suspendera motorn direkt efter första lyckade deploy: `POST /v1/services/{id}/suspend`. | Tre tjänster, motorn suspenderad | `GET /v1/services/{id}` → `suspended: suspended` | Radera |
| 3.7 Env för previews motor | Skript (lokalt, körs av Jakob eller agent med `RENDER_API_KEY`): läs `GET /v1/services/srv-dbf61l0m7kps73ft7mk0/env-vars` i minnet, skriv `PUT /v1/services/<ny-motor>/env-vars` med samma namn utom `ELEVENLABS_API_KEY`, `OPENCLAW_PRODUCT_SPEECH_URL`, `OPENCLAW_PRODUCT_SPEECH_TOKEN`, och med nya värden för `CROUPIER_GAME_DATABASE_URL` (pooler-värd `ep-billowing-surf-b93x7p3c-pooler.c-7.eu-central-1.aws.neon.tech`, databas `scoutgaming_preview`, roll `scoutgaming_preview_app`, `sslmode=verify-full`), `BLOB_READ_WRITE_TOKEN` (nya lagret), `CROUPIER_VERCEL_TRANSPORT_ORIGIN` och `CROUPIER_MOVING_SPEECH_WORKER_ORIGIN` (nya motorns adress), `CROUPIER_VERCEL_INGRESS_SECRET` (nytt, `openssl rand -hex 32`, samma värde till Vercel i 5.3), `CROUPIER_STUDIO_ENVIRONMENT_ID=preview`, nya `CROUPIER_SPEECH_STREAM_TICKET_SECRET`, `CROUPIER_SPEECH_STREAM_WORKER_SECRET`, `CROUPIER_MOVING_SPEECH_TICKET_SECRET`, samt `OPENCLAW_PRODUCT_SPEECH_URL=https://scoutgaming-preview-director.onrender.com` och `OPENCLAW_PRODUCT_SPEECH_TOKEN` = previews Directors token. Skriptet skriver inga värden ut. | Namnen är satta; motorn startar degraderat tills databasen fyllts i 4.1 (tom databas är väntat här) | `GET .../env-vars` ger exakt de avsedda namnen; `node tools/check-environments.mjs --environment preview` visar inga namnavvikelser mot registret. Health och version kontrolleras i 4.4 | Den gamla motorn, `croupier_staging` och det gamla lagret lämnas körbara och oförändrade till fas 9 och är återgångsvägen fram till dess (5.6 omvänt plus `RESET` i 4.1) |
| 3.8 Env för Director och Gateway (preview, dev) | I panelen eller via REST: Gateway `OPENCLAW_API_KEY` (nytt), `OPENCLAW_MODEL_API_KEY` (miljöns OpenAI-projekt), `OPENCLAW_DASHBOARD_ORIGIN` = miljöns Directors HTTPS-origin, `CROUPIER_SPEECH_VISION=1`; Director `LAB_API_TOKEN` (genererat), `OPENCLAW_PRODUCT_SPEECH_TOKEN` (nytt, samma som motorn), `OPENCLAW_STUDIO_ADMIN_DEVICE_KEY` (ny Ed25519-nyckel). Alla andra namn följer Blueprinten. | Director `/healthz` → `{"ok":true}`; Gatewayn nås internt | Deploya motorn; spela en hand i preview och skriv i spelchatten: svaret kommer från previews Director (Directorns loggar visar anropet, produktionens Director visar inget) | Stäng av tjänsterna (suspend); motorn utan paret svarar "inte konfigurerad" i chatten |
| 3.9 Lånat Director-par bort från den gamla motorn | Först när 5.6 är verifierat och den gamla motorn inte längre är återgångsväg: `DELETE /v1/services/srv-dbf61l0m7kps73ft7mk0/env-vars/OPENCLAW_PRODUCT_SPEECH_URL` och `.../OPENCLAW_PRODUCT_SPEECH_TOKEN`. Den gamla motorn lever sedan bara till 9.1. | 204 ×2 | Namnlistan saknar paret; produktionens Director har inga previewanrop | Ingen: produktionens värden hör inte hemma i preview |

### Fas 4: previews innehåll (Jakob: ja)

| Steg | Kommando | Förväntat | Verifiering | Återställning |
| --- | --- | --- | --- | --- |
| 4.1 Restore av `croupier_staging` till `scoutgaming_preview` | Fas 4 och 5.3–5.6 körs i ett sammanhängande fönster, så att preview bara är pausat några timmar. Förkontroll: `SELECT DISTINCT environment_id, workspace_id FROM croupier_studio.documents` (och `operators`, `media_records`) ska bara ge `staging_k06_k07`/`croupier`; andra scope beslutas var för sig före dumpen. Frys skrivarna utan att stänga något: som migratorn `ALTER ROLE croupier_staging_app SET default_transaction_read_only = on` följt av `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = 'croupier_staging_app'`, så att varken Vercel-Studio, motorn eller Kevin-agenten (informeras) skriver under fönstret; den gamla motorn körs vidare. PostgreSQL-klient 18 mot direkta endpointen: `pg_dump --format=plain --no-owner --no-privileges "<croupier_staging, migratorrollen>" \| sed 's/staging_k06_k07/preview/g' > <privat>/scoutgaming_preview.sql` och `psql "<scoutgaming_preview, migratorrollen>" -v ON_ERROR_STOP=1 --single-transaction -f <privat>/scoutgaming_preview.sql`. Därefter behörighetsuppdragets GRANT-skript för `_app` och `_readonly`. Scope-bytet görs i dumpen eftersom `environment_id` ingår i primärnycklar med främmande nycklar i `croupier_studio`; byt medvetet även inuti JSON-fält. | Samma tabeller, rader och ledger som källan, scope `preview` | `node tools/db-snapshot.mjs` mot källa och mål, jämför (radantal och innehållshash skiljer sig bara i scope-kolumnerna, kontrollera avvikelselistan); `node tools/check-migration-readiness.mjs` mot målet (`CROUPIER_GAME_DATABASE_URL` = `_readonly`) → `ready: true`, `database: scoutgaming_preview`; `SELECT count(*) FROM croupier_studio.documents WHERE environment_id <> 'preview'` → 0 (givet förkontrollen) | `DROP DATABASE scoutgaming_preview` och börja om; källan är orörd. Avbryts fönstret: `ALTER ROLE croupier_staging_app RESET default_transaction_read_only` ger gamla preview tillbaka direkt |
| 4.2 Kopiera refererat material till `scoutgaming-preview-media` | Nytt läsande/skrivande verktyg `tools/blob-copy-referenced.mjs` (byggs i fas 0.3:s uppföljning, körs av Jakob): referensmängden = Neon-referenser i `scoutgaming_preview` (samma frågor som inventeringens `neon-blob-join`) ∪ alla 447 sökvägar i `media/blob-index.json`. Källor: `scoutgaming-preview-blob` för miljöns media och `croupier-media-private` för registrets objekt (som preview saknar i dag; läsning med produktionens token kräver Jakobs ja). Varje objekt: `get` → `put` med samma `pathname`, `addRandomSuffix: false`, privat åtkomst → separat `GET` av målet → SHA-256 jämförs med källans bytes och med hashen i sökvägen. Kvitto (sökväg, SHA, byte, status) till `C:/Users/jakob/dev/scoutgaming-recovery/<datum>/blob-kopia-preview/`. Idempotent: ett mål med samma sökväg och SHA hoppas över. Inga raderingar. | Nya lagret innehåller exakt referensmängden, bevarade sökvägar och hashar | Kvittot har 0 avvikelser; `vercel blob list` räknar lika många objekt som referensmängden; Admin i preview visar dealerklipp, bakgrunder och bord efter 5.4 | Lagret töms och kopian körs om; källorna är orörda |
| 4.3 Kevins material | Ingår i 4.1 och 4.2 (restore och kopia). Saknas något körs uppladdningen om enligt kvittona i `C:/Users/jakob/dev/scoutgaming-recovery/2026-11-03/kevin-blue-upload-1103/` mot den nya previewn. | | Admin → Dealers visar `kevin-v3` | |
| 4.4 Nya motorn mot den nya databasen | `POST /v1/services/<ny-motor>/deploys` med `{"clearCache":"do_not_clear"}` (eller vänta på autodeploy). | Motorn startar mot `scoutgaming_preview` och `scoutgaming-preview-media` | `curl -s https://<ny-motor>/__cloud/health` → ok; `/__cloud/version` = `preview`-head; motorns logg visar `database: scoutgaming_preview` | Återgångsvägen är den gamla miljön (3.7) |

### Fas 5: Vercel, ett projekt och tre brancher (Jakob: ja för domäner och Production-scope)

`PROD=prj_VwxGpN2kOJ5gXStgM9wMWE0EbULD`.

| Steg | Kommando | Förväntat | Verifiering | Återställning |
| --- | --- | --- | --- | --- |
| 5.1 Städa `scoutgaming`s Preview- och Development-scope före omläggningen | `vercel env rm OPENAI_API_KEY preview --scope scoutgaming --project scoutgaming` och samma för `development`; `vercel env rm CROUPIER_DEALER_IMPORT_AI preview` och `development`. Behåll röst-ID:n och AI-bildflaggorna (Jakobs beslut 2026-10-29/30, ofarliga värden). | Inga produktionshemligheter i Preview-/Development-scope | `vercel env ls --scope scoutgaming --project scoutgaming` visar `OPENAI_API_KEY` bara i Production | `vercel env add` igen med värde från nyckelhanteraren |
| 5.2 `vercel.json` (PR) | `git.deploymentEnabled` får `"dev": true` bredvid `main` och `preview`. | Mergad PR | CI grön | Revert |
| 5.3 Branchbundna variabler | För `preview` (värden från fas 3): `vercel env add BLOB_READ_WRITE_TOKEN preview preview --sensitive --scope scoutgaming --project scoutgaming`, likaså `CROUPIER_GAME_DATABASE_URL` (pooler, `_app`), `CROUPIER_VERCEL_INGRESS_SECRET`, `OPENAI_API_KEY` (previews OpenAI-projekt), `OPENCLAW_API_KEY` (previews Gateway); Plain: `CROUPIER_PUBLIC_ORIGIN=https://preview.scoutgaming.tech`, `CROUPIER_BACKEND_ORIGIN=<nya motorns adress>`, `CROUPIER_STUDIO_ENVIRONMENT_ID=preview`, `CROUPIER_STUDIO_WORKSPACE_ID=croupier`, `CROUPIER_AI_IMAGE_ENABLED=1`, `CROUPIER_AI_IMAGE_DAILY_LIMIT=20`, `CROUPIER_DEALER_IMPORT_AI=1`. Samma namn för `dev` med devs värden (`https://dev.scoutgaming.tech`, devs motor, scope `dev`). REST: `POST /v10/projects/$PROD/env?teamId=$TEAM` med `{"key":..,"value":..,"type":"sensitive","target":["preview"],"gitBranch":"preview"}`. Listan är exakt dagens tio namn i `scoutgaming-preview` plus `CROUPIER_DEALER_IMPORT_AI` och `OPENCLAW_API_KEY`; produktionens övriga namn (CARTESIA, RESEND och `CROUPIER_STUDIO_MAIL_FROM`, RUNWAY, `CROUPIER_STUDIO_MOVING_DRIFT_*`, röst-ID:n, `CROUPIER_NEON_*`, `CROUPIER_MEDIA_STORE_ID`) saknas avsiktligt i preview och dev, och Production-scopets poster når aldrig en preview-deploy. | 12 poster per branch | `vercel env ls` visar varje post med rätt branch; ingen branchlös Preview-post med hemlighet (kontrollera efter 5.1 med `node tools/check-environments.mjs`) | `vercel env rm <namn> preview <branch>` |
| 5.4 Ignored Build Step och preview-deployer | `curl -s -X PATCH "https://api.vercel.com/v9/projects/$PROD?teamId=$TEAM" ... -d '{"commandForIgnoringBuildStep":"case \"$VERCEL_GIT_COMMIT_REF\" in main\|preview\|dev) exit 1;; *) exit 0;; esac"}'`; sedan `previewDeploymentsDisabled: false` (PATCH eller Settings → Git). Push till `preview` (fas 1 steg 5 eller en PR) ger projektets första preview-deploy. | Deploy av `preview` i projektet `scoutgaming`, alias `scoutgaming-git-preview-scoutgaming.vercel.app` (SSO-skyddat) | Inloggad Jakob öppnar aliaset: `/admin` → login, inloggning mot `scoutgaming_preview`, lobby visar previews rum, `/game?game=blackjack` spelar en hand mot nya motorn (`/__cloud/version` lika) | PATCH tillbaka till `main`-filtret och `previewDeploymentsDisabled: true` |
| 5.5 dev.scoutgaming.tech → branch `dev` | Efter fas 6.1 (branchen finns): `curl -s -X POST "https://api.vercel.com/v10/projects/$PROD/domains?teamId=$TEAM" ... -d '{"name":"dev.scoutgaming.tech","gitBranch":"dev"}'`. DNS-zonen ligger på Vercel med wildcard-ALIAS, så ingen ny DNS-post behövs. **Jakob: ja** (domän). | Domänen pekar på senaste `dev`-deploy | `curl -sI https://dev.scoutgaming.tech/admin` → 307 till login; `GET /v9/projects/$PROD/domains` visar `gitBranch: dev` | `DELETE /v9/projects/$PROD/domains/dev.scoutgaming.tech` |
| 5.6 preview.scoutgaming.tech flyttas | Kort avbrott (sekunder till minuter). `curl -s -X DELETE "https://api.vercel.com/v9/projects/$PRJ/domains/preview.scoutgaming.tech?teamId=$TEAM"` och direkt `POST /v10/projects/$PROD/domains` med `{"name":"preview.scoutgaming.tech","gitBranch":"preview"}`. **Jakob: ja** (domän). Förutsätter att 5.4 är verifierat på aliaset. | preview.scoutgaming.tech serveras av projektet `scoutgaming`, branch `preview` | `curl -sI https://preview.scoutgaming.tech/` → 200; `x-vercel-id`-headern och `GET /v9/projects/$PROD/domains` bekräftar projektet; spela en hand | Ta bort domänen från `$PROD` och lägg tillbaka i `$PRJ` |
| 5.7 GitHub-deployments | Projektets `createDeployments` är på: Vercel skapar GitHub-miljön "Preview – scoutgaming". De sex inaktuella raderas: `gh api -X DELETE repos/Jakeminator123/scoutgaming/environments/<namn>` för `Production`, `Preview`, `Preview – scoutgaming` (om den återskapas lämnas den), `Production – croupier-frontend`, `Production – croupier-lab-ui`, `Production – github-work-vercel-entry`. | | `gh api repos/Jakeminator123/scoutgaming/environments \| jq -r '.environments[].name'` | Ingen (poster återskapas av Vercel vid behov) |

### Fas 6: GitHub-flödet (Jakob: ja för rulesets och secrets)

| Steg | Kommando | Förväntat | Verifiering | Återställning |
| --- | --- | --- | --- | --- |
| 6.1 Branchen `dev` | På `main`: `node tools/push-github-work.mjs --environment dev` (policyn från fas 0.2 tillåter skapandet). | `dev` = `main` | `git ls-remote origin refs/heads/dev refs/heads/main` lika | Radering kräver Jakob (hooken nekar) |
| 6.2 Workflows (PR, `--allow-workflow-change`) | `.github/workflows/croupier.yml`: `branches: [main, preview, dev]` för push och pull_request; readiness-steget väljer ledger `dev` (`CROUPIER_DEV_DATABASE_URL`) för push/PR mot `dev` på samma sätt som preview; `tools/ci-changes.mjs` `LONG_LIVED_REFS` får `refs/heads/dev` och push till `dev` klassas som integration (PR-CI har redan kört). `.github/workflows/foreign-branch-guard.yml`: `branches: [main, preview, dev]`. Proven i `test/delivery/github-workflow.mjs` och `test/delivery/merge-pr.mjs` följer med. | Mergad PR | CI på en test-PR mot `dev` ger kontrollerna `CI` och `Foreign branch guard` | Revert |
| 6.3 Secrets | Jakob sätter `CROUPIER_PREVIEW_DATABASE_URL` till `scoutgaming_preview` med `scoutgaming_preview_readonly` och `CROUPIER_DEV_DATABASE_URL` till `scoutgaming_dev` med `scoutgaming_dev_readonly` (Settings → Secrets, eller `gh secret set NAME` med värdet från stdin, aldrig som argument). | | Readiness-jobbet på en PR mot `preview`/`dev` loggar rätt `database`/`role` | Tidigare värde från nyckelhanteraren |
| 6.4 Rulesets | `gh api -X PUT repos/Jakeminator123/scoutgaming/rulesets/26090808 --input preview-ruleset.json` där filen behåller `deletion` och `non_fast_forward` och lägger till `pull_request` (0 godkännanden, merge och squash) och `required_status_checks` med `CI` och `Foreign branch guard` (`integration_id: 15368`, `strict: false`), `bypass_actors` RepositoryRole 5 (Admin) `always`. `gh api -X POST repos/Jakeminator123/scoutgaming/rulesets --input dev-ruleset.json` med samma regler för `refs/heads/dev`, namn "dev: pull requests only". Den klassiska regeln på `main` tas bort: `gh api -X DELETE repos/Jakeminator123/scoutgaming/branches/main/protection`. **Jakob: ja.** | Tre rulesets med samma mönster | `gh api repos/Jakeminator123/scoutgaming/rules/branches/preview` och `.../dev` listar `pull_request` och `required_status_checks`; en direkt push till `preview` från en icke-admin nekas | `PUT` med den sparade tidigare JSON:en (`gh api .../rulesets/26090808 > before.json` före ändringen) |
| 6.5 Flaggan på (PR) | `tools/repository-policy.json`: `promotionChain.enabled: true`. Samma PR uppdaterar [AGENTS](../../AGENTS.md#leverans-och-merge) och [START-HERE](../../START-HERE.md#identiteter) med flödet, miljöidentiteterna och adresserna, rättar gamla identiteter (`tools/shared-room-f11-observer.mjs`, `docs/media/PAOW-BANK-KORNING.md`, ordlistan, Atlas-README:ns exempel, fixturscope i `test/storage/check-migration-readiness.mjs`), registret `docs/environment-variables.json` och manifestet `tools/environments.json`. | Merge-agenten kan merga `preview` → `main` och `dev` → `preview`; hooken nekar direkt push till miljöbrancher | `node tools/merge-pr.mjs <nr> --head <sha> --dry-run` på en promoterings-PR visar `ok branch`; `node tools/check-environments.mjs` utan avvikelser | Sätt `enabled: false` i en PR |

### Fas 7: dev fylls (Jakob: ja, val)

| Steg | Kommando | Verifiering |
| --- | --- | --- |
| 7.1 Innehåll | Antingen restore från samma dump av `croupier_staging` som i 4.1 med `sed 's/staging_k06_k07/dev/g'` (det gamla scope-ordet är unikt; ordet `preview` byts aldrig, eftersom det förekommer i adresser och namn), eller tom databas med `product-schema.sql`, spelmigreringarna och `node tools/check-migration-readiness.mjs --apply` som migratorn, följt av bootstrap-admin vid första start. Blob: `tools/blob-copy-referenced.mjs` med devs referensmängd (vid restore: previews objekt; annars bara registrets 447). | Readiness `ready: true`, `database: scoutgaming_dev`; Admin-login; en spelad hand mot `scoutgaming-dev-engine` (startas för provet, suspenderas efteråt) |
| 7.2 Lokalt | Jakobs gitignorerade env-fil pekar på `scoutgaming_dev` (`_app`), devs Blob-token, scope `dev`/`croupier` och devs Director. Motorn startas lokalt med samma namn som Render-tjänsten. | Lokalt spel och dev.scoutgaming.tech ser samma rum och saldo |

### Fas 8: produktion (Jakob: ja per steg)

| Steg | Kommando | Förväntat | Verifiering | Återställning |
| --- | --- | --- | --- | --- |
| 8.1 Visningsnamn | Render: `PATCH /v1/services/srv-dbd6nfon74is73aiblf0 {"name":"scoutgaming-main-engine"}`, `srv-danhlpjtqb8s73bv530g` → `scoutgaming-main-director`, `srv-danhiv3tqb8s73burkq0` → `scoutgaming-main-gateway`. Neon: projektets namn `croupier-production` → `scoutgaming-main` (Settings → General, eller `PATCH /projects/wandering-hill-60561912`). Adresser, ID:n och anslutningar ändras inte. | Nya namn i panelerna | Directorns `OPENCLAW_HOSTPORT` fungerar fortfarande (Gatewayns interna värdnamn kontrolleras i panelen); `/__cloud/health` ok; Admin-login ok | PATCH tillbaka |
| 8.2 Läsprov av produktionens Blob | Öppna ett befintligt dealerklipp och en miniatyr i `/admin`. | 200 från medie-API:t | Studios logg visar läsning ur `store_AqwvebTbBHarOjvG` | Ingen |
| 8.3 `scoutgaming-main-media` | `tools/blob-copy-referenced.mjs` från `croupier-media-private` till det nya lagret: referensmängden = Neon-referenser i `croupier_game` (251 refererade dealervideor, 13 bakgrunder, 9 bord, 22 bilder, 7 sajt-/spelvideor, 1 refererat manifest, 1 ljud enligt inventeringen) ∪ registrets 447. Dragans tre talbanker (594 MB), Astrids 59 väntande klipp, de 4 GLB-filerna och de 452 orefererade manifesten kopieras inte. Verifiering GET + SHA per objekt, kvitto till återställningsmappen. Tomma bord krävs inte för kopian. | Nya lagret ≈ 0,5 GB med bara refererat | Kvittot utan avvikelser; `vercel blob list` räknar referensmängden; HEAD på tio slumpade sökvägar ur `media/blob-index.json` svarar 200 | Lagret töms; källan orörd |
| 8.4 Byt token i produktionen | Mellan två main-pushar: `vercel env rm BLOB_READ_WRITE_TOKEN production` + `vercel env add BLOB_READ_WRITE_TOKEN production --sensitive` (nya lagret), Render `PUT /v1/services/srv-dbd6nfon74is73aiblf0/env-vars/BLOB_READ_WRITE_TOKEN` (ingen deploy) och låst deploy av samma SHA (`POST /v1/services/.../deploys {"commitId": "<main>"}`). Vercel: redeploy av aktuell produktionsdeploy. | Båda tjänsterna läser ur det nya lagret | Admin öppnar klipp, lobby visar bilder, en spelad hand; `node tools/check-environments.mjs --environment main` visar nya lagret kopplat | Byt tillbaka token (gamla lagret är orört) |
| 8.5 Koppla loss integrationer | Vercel Storage → `croupier-production` (Neon) → Connected Projects → ta bort `scoutgaming`; samma för Blob-storen `croupier-media-private`. Radera aldrig resurserna. | 16 `CROUPIER_NEON_*` och `CROUPIER_MEDIA_STORE_ID` försvinner ur projektet | Nästa main-deploy: Admin-login, lobby, media; `vercel env ls` utan de namnen | Koppla på igen |
| 8.6 Övriga produktionsrader från inventeringen | `vercel env rm CARTESIA_API_KEY production` (Studio läser den inte); `CROUPIER_BACKEND_ORIGIN` återskapas Plain med samma värde mellan två main-pushar; domänen `croupier-lab-ui.vercel.app` får 308 till www (eller tas bort); `013-ledger-backfill` i produktionen; talflaggorna enligt beslutet. | | En rad i taget med egen kontroll (`vercel env ls`, `curl -sI`, readiness) | Per rad |
| 8.7 Behörighet | Approll i stället för ägarroll och läsroller för CI enligt det separata behörighetsuppdraget. Denna plan väntar bara in resultatet för `CROUPIER_GAME_DATABASE_URL` i GitHub. | | | |

### Fas 9: avveckling, allra sist (Jakob: ja)

Ordning: först när allt ovan är verifierat och minst en veckas användning har gått utan återgång.

| Steg | Kommando | Kontroll före | Kontroll efter |
| --- | --- | --- | --- |
| 9.1 Gamla previewmotorn | Först `POST /v1/services/srv-dbf61l0m7kps73ft7mk0/suspend` efter 5.6 och en veckas drift, sedan `DELETE /v1/services/srv-dbf61l0m7kps73ft7mk0` | Suspenderad utan återgång; ingen Vercel-variabel pekar på `croupier-k06-k07-staging.onrender.com` (`vercel env ls`, `git grep` i `main`) | `GET /v1/services` saknar tjänsten |
| 9.2 Vercel-projektet `scoutgaming-preview` | Panelen: Settings → Delete Project (API: `DELETE /v9/projects/$PRJ`) | Inga domäner kvar på projektet; dess Blob-koppling borttagen | `GET /v10/projects` listar bara `scoutgaming` |
| 9.3 Neon | Konsolen: radera databaserna `croupier_staging`, `croupier_staging_restore`, `croupier_staging_restore_o02` i `scoutgaming-preview`, därefter rollerna `croupier_staging_migrator` och `croupier_staging_app`. `neondb` lämnas om Marketplace-integrationen kräver den. Produktionens backupgrenar och QA-roller enligt [återställningsguiden](../operations/ENVIRONMENT-RESTORATION.md#kvar-att-bedöma-för-gallring). | `pg_stat_activity` tomt för databaserna; readiness mot `scoutgaming_preview` grön | `\l` saknar dem |
| 9.4 Blob | `scoutgaming-preview-blob` raderas när 4.2:s kvitto är godkänt. `croupier-media-private` frikopplas i 8.5 och behålls tills Jakob uttryckligen säger ja till radering av Dragan-bankerna, Astrid-resterna och de gamla manifesten; raderingen följer [lagringsguidens avvecklingsordning](../storage/BLOB-NEON.md#avveckling-av-produktdata-och-original). | Inget token i Vercel/Render pekar på lagret | `vercel blob list-stores` |
| 9.5 Dokument | Alla rader om `croupier-k06-k07-staging`, `croupier_staging`, `staging_k06_k07` och `scoutgaming-preview-blob` tas bort ur sakguiderna; denna plan raderas när inget återstår. | `git grep` | `node tools/check-documentation.mjs` |

## Blob: börja om per miljö med enbart spelmaterial

Varje miljös nya lager innehåller exakt det som blackjack (och roulette) använder: miljöns Neon-referenser plus
repots `media/blob-index.json`. Inventeringen av produktionen (1 130 objekt, 1,3 GB) visar varför: 46 % är
tre Dragan-talbanker (594 MB) för ett pausat talpass, 59 av 310 dealervideor är Astrid som väntar på radering,
4 GLB-filer och 452 av 728 JSON-manifest är orefererade staging-rester från september. Preview har 160–240 objekt,
varav 133 med samma bytes som produktionen, men inget av registrets 447 objekt.

Metod (steg 4.2, 7.1 och 8.3): kopiera med bevarade sökvägar och hashar (`croupier/media/<roll>/<id>/<sha256>.<format>`,
se [sökvägskontraktet](../storage/BLOB-NEON.md#sökvägar-i-blob)), verifiera varje objekt med separat GET och SHA-256,
byt token i miljöns tjänster, frikoppla det gamla lagret. Radera aldrig förrän Jakob sagt ja; Dragan-banker,
Astrid-rester och gammal JSON lämnas i det gamla lagret. Preview först, produktionen efter Jakobs ja.

### Vad som låser Blob-innehåll eller sökvägar, och hur det hålls grönt

| Kontroll | Vad den låser | Konsekvens av kopian | Åtgärd |
| --- | --- | --- | --- |
| `media/blob-index.json` (447 poster, `verification: readback-sha256`) | Sökväg och SHA-256 per publikt spelobjekt; inga lager-URL:er eller lager-ID:n | Oförändrad: sökvägar och hashar bevaras. Men registret finns i dag bara i produktionens lager; preview och dev måste få alla 447 objekt, annars 404 när filfallbacken är borta (#906). | Registrets sökvägar ingår i referensmängden för varje miljö. `tools/check-environments.mjs` kan HEAD-kontrollera ett urval per miljö med miljöns token (läsande, aldrig värden). |
| `test/media/studio-media-runtime.mjs`, `test/fixtures/runtime-media-catalog.mjs`, `apps/studio/test/media/registry/*.test.mjs` | Registrets format och runtimeläsarens beteende mot syntetiska objekt i minnet | Ingen: proven läser inte lagret | Ingen. De speglar inte lagrets innehåll och ger inga falska positiv. |
| `test/storage/check-migration-readiness.mjs` (scope `staging_k06_k07` i PGlite-fixtur) | Bara fixturtext | Ingen | Byt fixturscopet till `preview` i identitets-PR:en (6.5), kosmetiskt. |
| `tools/shared-room-f11-observer.mjs` (`croupier_staging`, `staging_k06_k07`) | Ett läsverktygs förväntade databasidentitet | Fel identitet efter 4.1 | Uppdatera till `scoutgaming_preview`/`preview` i 6.5 eller läs identiteten ur `tools/environments.json`. |
| `tools/system-map/README.md` (exempel med `croupier_staging`), `docs/media/PAOW-BANK-KORNING.md`, ordlistan | Dokumentexempel | Inaktuella | Rättas i 6.5. |
| Levande kontroll av lagrets innehåll | Finns inte i dag som test, och ska inte bli ett test | | `tools/check-environments.mjs` rapporterar lager ↔ projekt och ett sökvägsurval som varning. Ett prov som bara speglar vad som råkar ligga i lagret skrivs inte. |

`git grep` på lager-ID:n (`store_AqwvebTbBHarOjvG`, `store_7E06N1P4w9Mu1dZD`) och lagernamn i `test/`, `apps/studio/test/`
och `ops/cloud/test/` ger inga träffar: ingen spårad test läser ett lager live.

## Automatisk kontroll att miljöerna hänger ihop

`tools/check-environments.mjs` (fas 0.3) är läsande och jämför per miljö mot manifestet `tools/environments.json`:

- Git-branchens head (`git ls-remote`) mot deployad commit på Vercel (`GET /v6/deployments` för projekt och branch) och Render (`GET /v1/services/{id}/deploys?limit=1` och publika `/__cloud/version`).
- Migreringsledgern i varje databas mot `ops/neon-*` genom att köra `tools/check-migration-readiness.mjs` med miljöns `*_DATABASE_URL` som `CROUPIER_GAME_DATABASE_URL` (läsroll), och kontrollera att `database`/`role` i svaret är manifestets.
- Miljövariabelnamn per tjänst (Render REST, Vercel `GET /v9/projects/{id}/env` utan `decrypt`, bara `key`, `target` och `gitBranch`) mot `docs/environment-variables.json`.
- Blob-lager kopplat till rätt projekt (`GET /v1/storage/stores`) och ett urval sökvägar ur `media/blob-index.json` med HEAD.
- Domän → projekt → branch (`GET /v9/projects/{id}/domains`, fältet `gitBranch`).

Avvikelser skrivs som varningar (exit 0; exit 2 bara vid ogiltigt manifest), inget skrivs någonstans,
hemligheter används bara för anslutning och skrivs aldrig ut. Saknas en nyckel hoppas den kontrollen
över med en varning. Körs manuellt (`node tools/check-environments.mjs [--environment <namn>] [--json]`) och
nattligen i CI från `.github/workflows/environments.yml` (kräver `--allow-workflow-change` vid merge) när Jakob lagt
`VERCEL_TOKEN`, `RENDER_API_KEY` och läsrollernas adresser som repository secrets.

Atlas får vyn "Miljöer" (`tools/system-map/relations.json`, graf `environments`): per miljö noderna branch,
Vercel, Render-motor, Director, Gateway, Neon och Blob med pilarna deploy, SQL, Media och HTTP, förankrade i
`tools/environments.json`, och en länk till kontrollverktyget. Kartan visar manifestet, inte en körning.

## Dokumentation och städning av gamla identiteter

| När | Dokument |
| --- | --- |
| Fas 1 | START-HERE (Identiteter: aliaset borttaget, framework), ENVIRONMENT-VARIABLES Preview-avsnittet och registrets `revisionNote` (ElevenLabs bort) |
| Fas 3–5 | START-HERE Identiteter och Preview, CLOUD-DELIVERY (Ytor och datalagring, Från merge till produktion), ENVIRONMENT-VARIABLES (nya tjänster, branchbundna Vercel-poster, Director per miljö), `docs/environment-variables.json` (tjänstposter `render-preview-*`, `render-dev-*`), ENVIRONMENT-RESTORATION (Preview, nya identiteter, backup av Director-/Gateway-diskar per miljö), BLOB-NEON (lager per miljö), `tools/environments.json`, Atlas |
| Fas 6 | AGENTS Leverans och merge (promoteringskedjan, miljöbrancher PR-only), START-HERE Leverera och Preview, docs/README (regelfiler), `tools/shared-room-f11-observer.mjs`, PAOW-BANK-KORNING, ordlistan (`staging_k06_k07` bort), Atlas-README:ns exempel |
| Fas 9 | Alla kvarvarande rader om gamla identiteter; denna plan raderas |

## Separata uppdrag som planen hänvisar till

- **Behörighet i Neon** (Jakob har sagt ja): approll i stället för ägarroll i produktionen, läsroller för CI, GRANT-skript som återanvänds för preview och dev. Levereras av en annan agent; denna plan duplicerar inte SQL:en.
- **Repo privat** och historikplanen: [övergångsplanen](../incidents/2026-10-31-clean-repository-plan.md).
- **Tal (PAOW)**: när talet återupptas slås flaggorna på i preview först, mot previews egna Director, Gateway och RunPod-/ElevenLabs-konton enligt [TALKEDJA-RUNPOD](../media/TALKEDJA-RUNPOD.md#aktivera); produktionens nyckel kopieras aldrig.
