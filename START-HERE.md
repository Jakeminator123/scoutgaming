# Scoutgaming: börja här

Live-dealer blackjack för spelbolag: Admin publicerar dealer, material och spelbord, lobbyn startar spelet och spelmotorn äger kort, sko och saldo. Den här filen är ingången för människor och agenter; Jakobs aktuella beslut gäller före allt annat.

Läsordning:

1. **START-HERE** (den här filen): produktväg, identiteter, publiceringsordning, hur man kör, testar och levererar.
2. **[docs/NEXT-AGENT.md](docs/NEXT-AGENT.md)**: aktuellt läge, återstående aktiviteter och vem som agerar.

Kartan över koden och dokumenten är **Atlas**: `python tools/atlas.py` bygger och öppnar den lokalt. Fliken **Börja här** ger en översikt per yta (spelet, Admin, Studio, jobbmotorn, tal, presentation, drift) med länkar till README och sakguider ([Atlas-guiden](tools/system-map/README.md)). Utan webbläsare läser du samma översikt direkt i [overview.json](tools/system-map/overview.json) eller [docs/README](docs/README.md).

Reglerna står i [AGENTS.md](AGENTS.md). [Ordlistan](docs/TERMINOLOGI.md) förklarar produktens identiteter och deras kodnamn. Dokument och historiska planer beskriver arbetet; de fryser inte UX, mappar eller implementationer.

## En produktväg

| Del | Kod | Drift |
| --- | --- | --- |
| Admin, lobby, partner | `apps/admin` (basePath `/admin-app`; publika vägar `/admin`, `/lobby`, `/partner`; API `/admin-app/api/…`) | Vercel, team `scoutgaming`, projekt `scoutgaming` → www.scoutgaming.tech |
| Studio, skapandeytan: Ny dealer `/studio/snabb` (kort adress `/snabb`); `/skapa` och Admins gamla vägar under `/studio` leder vidare | `apps/studio` (basePath `/studio`) | Vercel, samma projekt (tjänsten `studio`) |
| Startsida och spelstart `/game?game=…` | `apps/web`; äldre `/play/blackjack` omdirigeras hit | Vercel, samma projekt (`vercel.json` styr tjänsterna) |
| Tal | `apps/speech` | Vercel |
| Spelbackend: regelkärna, saldo, sessioner och spel-API:er | `services/game` | Render `croupier-v3` |
| Talkedjan i drift | `packages/director` (Director-biblioteket) och `services/openclaw/lab` (Director-tjänsten; Gateway-image och deploy i `deploy/`) | Render `croupier-lab-director`, `croupier-lab-openclaw` |
| Produktregister och konton | Neon Postgres, scheman `croupier_game`, `croupier_auth`, `croupier_studio` (SQL i `ops/neon-game`, `ops/neon-studio`) | Neon |
| Media | Vercel Blob | Blob |
| Delade tjänster | `packages/*` (`presentation`, `storage`, `studio-registry`, `operators`, `navigation` …) | Byggs in i båda apparna |

Beslut (Jakob 2026-10-27): Vercel + Render + Neon + Blob är den enda vägen, och `main` är den enda produktvägen. Ingen SQLite, inga lokala produktregister, inga parallella QA-ytor. `/control` och `/lab` svarar bara med redirect till `/admin`; `/bo` är borta. PGlite är ett dev-beroende för tester, inte en produktväg. Kvarvarande rester är avvecklingsobjekt, inte bevarandekrav.

`services/game` innehåller mer än spelregler. Bara regelkärnan avgör kort och utfall; klient, presentation, tal och driftsadaptrar är ändringsbar kod runt den. Se [kodgränsen](services/game/README.md#vad-som-får-ändras).

## Systemkarta: vem äger vilket beslut?

```text
Admin / partner → behörighet + revision → Neon: utkast och publicerade paket
                                              ↓
Lobby → /game?game=… → spelarsession + publicerat rum → Render: spelmotor
                                              ↓               ↓
                                     Blob: mediebytes    Neon: spel och saldo
```

Ansvar nedan betyder kodens beslut, inte en fryst mapp eller en permanent agentägare. Vid varje ändring får berörda filer en ensam skrivare; uppdragets tilldelning avgör vem som samordnar integration och release. Aktuella uppdrag står i [körplanen](docs/plans/organisation/KORPLAN-v2.md).

| Produktväg / ansvar | Kod att börja i | Data och drift | Verifiering av gränsen |
| --- | --- | --- | --- |
| Admin: redigera valt bolag, team och material. HTTP-lagret äger session, origin och tillåtet scope. | [Sidorna](apps/admin/app/admin/page.tsx) och [vylogiken](apps/admin/components/admin/admin-menu.mjs) ([planen](docs/plans/ADMIN-NY.md), avsnittet Läget). [Rutten för katalogen, filerna och den interna lobbyn](apps/admin/app/admin/[...path]/route.ts). Verktygen som flyttades från gamla Admin (klippkartan, dialogerna, kitet) ligger i [components/admin](apps/admin/components/admin). Gemensamt: [runtime](apps/admin/lib/studio-native-runtime.mjs) och [behörighet](packages/studio-access/README.md) | Vercel (tjänsten `admin`) → Neon; runtime tillför pooler och obligatorisk schemakontroll. | [Bolags-API:s behörighets- och scopeprov](apps/admin/test/operators/operator-admin-api.test.mjs), revisionskonflikt, sista administratören och sparade utkast. |
| Bolag och publicering: medlemskap, paket, historik och atomisk audit. Ett spelbords inställning hålls skild från den delade mallen. | [Bolagslagring](packages/operators/server/operator-store.mjs), [publicerade spelbord](packages/operators/server/public-rooms.mjs), [materialval och `roomOverrides`](packages/operators/contracts/branding.mjs) | Neon: bolag, medlemskap och versionsbundna paket; apparna äger anrop och pooler. | [Bolagsprov](test/operators/operator-store.mjs), [spelbordets publiceringsauktoritet](test/operators/package-room-authority.mjs), scope/CAS och livscykelprov. |
| Register och media: exakt identitet, snapshot och läsbara bytes. Ett sparat projekt är inte automatiskt publicerat. | [Registerkontrakt](packages/studio-registry/README.md), [registerkärnan](packages/studio-registry/server/repository.mjs), [publicerad scen](packages/presentation/runtime/published-scene.mjs) | Neon bär register/revisioner; privat Blob bär bytes. Provideradaptrar: [Studio](apps/admin/lib/cloud-media-store.mjs) och [spelmotorn](services/game/storage/blob-media.mjs). | [Mediegränsens prov](test/media/studio-media-runtime.mjs), Hash/Range/origin, frysta snapshots och negativa referens-/behörighetsprov; AV-acceptans är separat. |
| Lobby och spelstart: välj publicerat spelbord och kontrollera spelarsession. | [Lobbykatalog](apps/admin/client/lobby/lib/catalog.mjs), [gemensamma adresser](packages/navigation/game-entry.mjs), [webbens start](apps/web/lib/server-ui.mjs) | Vercel → Render. `/game` väljer spel; motorns `/play/roulette` är ett internt dokumentsteg. `/play/blackjack` är en äldre redirect. | [Bolagsbunden start](test/access/game-entry-operator.mjs), [routing](test/rooms/platform-room-routing.mjs), okänt bolag/spel och saknad session. |
| Spel och pengar: servern avgör kort, sko, utfall och atomiska saldoförändringar. Klienten visar serverns tillstånd. | [Spelbackendens ansvar](services/game/README.md), [handregler](services/game/games/blackjack/round.mjs), [regelkärna](services/game/games/blackjack/core.mjs) och [bordsadaptrar](services/game/games/blackjack/table/) | Render → Neon. [Transaktionskärnan](packages/storage/README.md) får appens pool; den skapar ingen egen produktdatabas. | [Regelprov](test/blackjack/blackjack-core.mjs), [PostgreSQL-/walletprov](test/blackjack/postgres-shared-table.mjs), [rumsåtkomst](test/rooms/shared-room-access.mjs) och browserprov för klienten. Verklig PostgreSQL krävs för samtidighet. |
| Tal: generering, distribution och mediebunden uppspelning runt spelkärnan. | [Ingress](apps/speech/service.mjs), [talets journal-lease](packages/presentation/server/speech-journal-lease.mjs), [Director-kontrakt](packages/director/product-speech.mjs), [Director-tjänst](services/openclaw/lab/src/server.mjs) och [spelmotorns talval](services/game/speech/generated/generated-speech-chat.mjs) | Vercel-ingress, Render Director/Gateway och medielagring. | **Arbetet är pausat.** [Transportprov](test/speech/generated/platform-native-websocket.mjs) och [startprov](test/speech/generated/speech-startup.mjs) är inte godkänd rumsdistribution eller läppsynk; se [aktuellt läge](docs/NEXT-AGENT.md). |

Bolagsvyns adress väljer bolaget: Team-sidan (`app/admin/companies/[id]/team/page.tsx`) läser teamet på servern med [readAdminCompanyTeam](apps/admin/lib/admin-pages.ts) och visar det i [CompanyTeamPanel](apps/admin/components/admin/company-team-panel.tsx); workspace-API:t har samma [scopeade teamläsning](apps/admin/lib/admin-workspace-data.mjs) mot [bolags-API:t](apps/admin/lib/operator-admin-api.mjs). [Skapaformuläret](apps/admin/components/admin/company-new-form.tsx) använder API-svarets bolags-id. Team behöver inte läsa projekt eller video; schema, kontoåtkomst och signer måste fortfarande vara tillgängliga.

Tekniska ord som `operator`, `lane`, `studio` och `croupier` översätts i [ordlistan](docs/TERMINOLOGI.md). Namnet ensamt avgör inte om koden används.

Uppdatera och öppna den lokala, interaktiva **Atlas** med `python tools/atlas.py` (Python 3.10+ och Git). Skriptet genererar `.cache/system-map/index.html` och öppnar den i standardwebbläsaren; ingen server eller installation av paket behövs. Överblick, kodkedjor, sökbart kodnät och prov/luckor finns i samma karta. Välj en nod eller pil för konsumenter, kodankare och provreferenser. Ansvar kommer från tabellen ovan, handgranskade samband från kartans manifest och statiska JS/TS-referenser från spårad kod. Inget av detta bevisar runtimeanvändning eller godkända tester. [Kartans guide](tools/system-map/README.md) beskriver underhåll och begränsningar. Utdata är privat arbetsmaterial och ska inte publiceras som en produktvy.

## Identiteter

| Miljö | Tjänst | Identitet |
| --- | --- | --- |
| Produktion | GitHub | `Jakeminator123/scoutgaming`, repo-ID `1380630440`, målbranch `main` |
| Produktion | Vercel | team `scoutgaming` `team_Scxorb9qtZHjNae1YEQnFCaT`, projekt `scoutgaming` `prj_VwxGpN2kOJ5gXStgM9wMWE0EbULD`, www.scoutgaming.tech; deployar `main` automatiskt. Projektets "Ignored Build Step" släpper bara igenom `main` (`vercel.json` delas av båda projekten och tillåter `main` och `preview`; filtret per projekt får inte tas bort) |
| Produktion | Render, workspace `tea-d19jsa63jp1c73ch0sc0` | spelmotor `croupier-v3` `srv-dbd6nfon74is73aiblf0` (manuell deploy efter grön CI); Director `croupier-lab-director` `srv-danhlpjtqb8s73bv530g`; Gateway `croupier-lab-openclaw` `srv-danhiv3tqb8s73burkq0` (privat tjänst) |
| Produktion | Neon | org "Vercel: scoutgaming" `org-green-butterfly-00780270`, projekt `croupier-production` `wandering-hill-60561912`, branch `br-flat-fog-b161a6r8`, databas `scoutgaming_main` (sedan 2026-11-05) med scheman `public`, `croupier_auth`, `croupier_game`, `croupier_studio`; tjänsterna ansluter som `scoutgaming_main_app`, readiness och CI som `scoutgaming_main_readonly`, migreringar som `scoutgaming_main_migrator`. Den tidigare databasen `croupier_game` på samma branch ligger kvar orörd till [fas 5](docs/plans/REN-PRODUKTION.md#fas-5-säkerhet-och-avveckling) |
| Produktion | Blob | `scoutgaming-main-media` `store_2JzgrF9f6fNlHVTZ` (sedan 2026-11-05; arn1, privat, kopplat till `scoutgaming` bara för Production). Det tidigare lagret `croupier-media-private` `store_AqwvebTbBHarOjvG` ligger kvar orört, frånkopplat från `scoutgaming`, till fas 5 |
| Preview | GitHub | samma repo, långlivad branch `preview` (skapad 2026-10-29 från `main` a05917c3); tar emot push från `main`/`jakob/*` och PR:er med bas `preview`. Rulesetet "preview: no deletion, no force push" (`26090808`) är aktivt utan bypass och förbjuder radering och force-push; pre-push-hooken ger dessutom lokalt skydd |
| Preview | Vercel | projekt `scoutgaming-preview` `prj_7dgyvW5zakx1qJ8YaH5pueVTVi14` (bytte namn 2026-10-29); preview.scoutgaming.tech (`CROUPIER_PUBLIC_ORIGIN`) är projektets enda domän. Inloggningsskyddet (`all_except_custom_domains`) gäller deployernas automatiska adresser (`scoutgaming-preview-<hash>-scoutgaming.vercel.app`, `scoutgaming-preview-git-preview-scoutgaming.vercel.app`). Deployar branchen `preview` automatiskt; andra brancher byggs inte (`previewDeploymentsDisabled: true` sedan 2026-11-04). Projektets "Ignored Build Step" släpper bara igenom `preview` (samma `vercel.json` som produktionen; filtret per projekt får inte tas bort) |
| Preview | Render | spelmotor `scoutgaming-preview-engine` `srv-dbf61l0m7kps73ft7mk0` (bytte namn 2026-10-29; adressen är fortfarande `https://croupier-k06-k07-staging.onrender.com`), byggs automatiskt från branchen `preview`; `CROUPIER_SHARED_TABLE_ENABLED=1` sedan 2026-10-27 |
| Preview | Neon | projekt `scoutgaming-preview` `red-violet-36066351` (verifierat 2026-10-30), branch `br-plain-voice-b9yu49xi`, databas `croupier_staging` |
| Preview | Blob | `scoutgaming-preview-blob` `store_7E06N1P4w9Mu1dZD` (tidigare `croupier-k06-k07-staging`; riktigt, godkänt material får ligga här; aldrig produktionstoken eller riktiga spelardata) |
| Raderat | Render | `croupier-v2` och `croupier-vercel-preview-qa` raderades 2026-10-27 (Jakobs beslut). Äldre dokument som nämner dem beskriver historik. |

Andra tjänster i samma Render-workspace och Neon-orgen `org-lucky-cake-48388035` hör till andra projekt; rör dem inte. Kevin har läsrollen `kevin_migration_readonly` i produktionens Neon och sin GitHub-åtkomst (Jakobs beslut 2026-10-27). Hans brancher (`kevin*`, `codex/kevin-*`) rörs aldrig; bra beteenden skrivs om i mains moduler.

Git-gren, Vercel-projekt, Render-tjänst och Neon-projekt/branch är olika identiteter. Git `preview` använder det separata Neon-projektet `scoutgaming-preview`; en Neon-gren som heter `main` i det projektet betyder inte produktion. Följ projekt- och branch-ID:n i tabellen vid driftkontroll.

## Publiceringsordning

En godkänd leverans når produktion i denna ordning. Grön CI visar kodkontroller; ändringens uppdrag och relevanta driftvillkor avgör release:

1. Schemamigrering före kravhöjning: Jakob applicerar SQL i `ops/neon-*` som migratorrollen (`node tools/check-migration-readiness.mjs --apply`) innan kod som kräver schemat mergas. CI läser produktionens migreringsledger; secreten ska hålla läsrollen (gäller efter Jakobs rollbyte enligt [databasroller](docs/operations/DATABASE-ROLES.md#stegplan); till dess ägar-/approllen).
   Rättigheter före kravhöjning: en PR som vidgar matrisen kräver att grant-filen körts i preview och produktion före merge (`ops/neon-game/roles/03-grants.sql`, `ops/neon-studio/roles/01-grants.sql`; `--apply` kör dem inte). Readiness jämför matrisen med approllens rättigheter och är röd tills de finns ([releaseordning för rättigheter](docs/operations/DATABASE-ROLES.md#releaseordning-för-rättigheter)).
2. Merge till `main` efter grön full CI. Vercel deployar `main` automatiskt.
3. Render `croupier-v3` deployas manuellt efter varje grön merge, låst till merge-SHA:n: `node tools/render-deploy.mjs --service croupier-v3 --commit <40 hex> --production --wait` (förstahandsval; `--dry-run` visar planen). Verktyget avslutar 0 först när `https://croupier-v3.onrender.com/__cloud/version` visar samma SHA och `/__cloud/health` svarar 200; spärrarna står i [ENVIRONMENT-RESTORATION](docs/operations/ENVIRONMENT-RESTORATION.md#återställ-den-samlade-produkten). Render MCP `trigger_deploy` tar branchens senaste commit och är bara reserv. Director och Gateway deployas om med samma verktyg när deras kod ändras.
4. Admin-publicering (publiceringen och spelbordets spelinställningar) sist, när koden är live.

`CROUPIER_SHARED_TABLE_ENABLED` (delat bord) är `=1` i produktionen sedan O03 (satt 2026-10-28 13:52Z, deploy `dep-dbgvsc5g1s2s73cdoqkg` på `5f5bc88d`) och i preview. F11:s överlapp och återanslutning är [driftverifierade på e8d0b935](docs/plans/organisation/F11-DRIFTKVITTO.md). En kod- och schemakompatibel Render-release har därför ingen generell F11-spärr med tomma bord; flaggbyte och publicering följer fortfarande sina egna tomt-bord-krav ([ENVIRONMENT-RESTORATION](docs/operations/ENVIRONMENT-RESTORATION.md#återställ-den-samlade-produkten)). Se [ENVIRONMENT-VARIABLES.md](docs/operations/ENVIRONMENT-VARIABLES.md#delade-blackjackrum--avgränsad-inkoppling).

## Preview

I dag finns två miljöer: `main` är produktion och branchen `preview` är preview. Jakobs beslut 2026-11-03 är tre miljöer (`main`, `preview`, `dev`) i ett Vercel-projekt med egna Neon-databaser, Blob-lager och Render-tjänster per miljö; stegordningen står i [miljöplanen](docs/plans/MILJOER.md). Reglerna i detta avsnitt och i Identiteter gäller oförändrade tills respektive steg verkligen är genomfört och dokumenterat här i samma leverans; planen och PR:er som levererar dess steg ändrar inget förrän dess. Preview är den tidigare stagingen, som behålls efter O03 (Jakobs beslut D5, 2026-10-28); Vercel-projektet heter `scoutgaming-preview` och Render-tjänsten `scoutgaming-preview-engine` (adressen `croupier-k06-k07-staging.onrender.com` är oförändrad), Neon-projektet heter `scoutgaming-preview` och Blob-lagret heter `scoutgaming-preview-blob`. Källan är branchen `preview` på GitHub, inte längre en låst SHA via API: Vercel-projektet `scoutgaming-preview` deployar varje push till `preview` till preview.scoutgaming.tech, och Render-tjänsten byggs från samma branch. Till `preview` får bara `main` och `jakob/*` pushas (pre-push-hooken tillåter fast-forward, nekar radering, force-push och push från en lokal `kevin*`-checkout), aldrig Kevins arbete; `preview` är ingen featurebranch och mergas aldrig till `main`, inte heller indirekt: `origin/preview` mergas aldrig in i `main` eller en `jakob/*`-branch, och `merge-pr.mjs` nekar en PR mot `main` vars head bär previews historik. `preview` innehåller alltid `main`: så länge `preview` inte divergerat fast-forwardas den från `main` (`node tools/push-github-work.mjs --environment preview` på `main`), annars synkas den med en PR från `main` med bas `preview` som mergas med `node tools/merge-pr.mjs <nr> --head <full-sha> --base preview`. Preview är inget obligatoriskt steg före produktion: orkestratorn avgör när en visuell koll behövs. Jakob startar och stoppar Render-tjänsten; en agent startar den bara under ett prov och säger till när provet är klart. Testkonton är syntetiska, utöver Jakobs egna inloggningar (Admin och spelare) som speglats dit från produktionen (Jakobs beslut 2026-10-28). Previews Admin-inloggning ligger i gitignorerad `.env.local` under nycklarna `STAGING_ADMIN_LOGIN_UN` och `STAGING_ADMIN_LOGIN_PW`. Lösenord skrivs aldrig i Git eller chatt. Produktion och Johns Bet-demon rörs aldrig vid prov. Nödvändiga acceptanskvitton hör till sitt sakområde under `docs/`, med versions-, deploy- och databasidentiteter; behåll dem bara medan ett aktivt beslut använder bevisen.

## Köra och testa

1. En versionsmatris gäller alla appar och tjänster. `apps/admin/package.json` är källan och [versionsprovet](test/delivery/toolchain-versions.mjs) håller övriga manifest, Docker-images, CI och tabellen nedan lika:

   | Verktyg | Version | Var pinnen gäller |
   | --- | --- | --- |
   | Node | 24.22.2 | `volta.node` i `apps/admin/package.json`, som övriga paket ärver med `volta.extends`; `engines.node` `24.x`; Docker `node:24.22.2-bookworm-slim` för Render `croupier-v3`, Director och studio-workern; CI läser Volta-pinnen med `node-version-file: apps/admin/package.json` |
   | npm | Den som följer med Node | Enda pakethanteraren; varje installerat paket har `package-lock.json` |
   | Next | 16.4.5 | `apps/admin`, `apps/web` och `apps/studio`, alla med `--webpack` |
   | React, react-dom, `@types/react`, `@types/react-dom` | 19.3.0 | Admin, Admin-/lobbyklienten, webben och Studio (`apps/studio`) |
   | TypeScript | 7.0.2 | Admin, klienten, webben och Studio |
   | Tailwind, `@tailwindcss/postcss` | 4.3.3, postcss 8.5.28 | Klienten och webben |
   | esbuild | 0.28.2 | Admin, klienten och webbens prov |

   Vercel väljer bara major: `engines.node` `24.x` och projektets Node-inställning 24.x ger Vercels senaste 24-patch. Gateway `croupier-lab-openclaw` kör OpenClaws pinnade upstream-image med egen Node. CI:s klassificeringsjobb `changes` använder runnerns förinstallerade Node 24 och kontrollerar bara major. Uppgradera ett delat verktyg i alla berörda paket, Docker-images och tabellen i samma PR och förnya låsfilerna med `npm install --package-lock-only`.

   Installera låsta beroenden för det som provas: `npm ci` i `apps/admin` (även för Admin-/lobbyklienten i `apps/admin/client`, som hör till Admins paket), `services/game` (även talets transport och relä i `services/game/speech`), `npm ci --ignore-scripts` i `apps/web` och i `apps/speech` för taltransport, och `npm ci` i `apps/studio` för Studios prov och typer. Webben och talet kopierar `file:`-paketet `packages/server-transport` in i sitt träd (`install-links=true` i paketets `.npmrc`). Vid återanvändning av `node_modules` räcker därför inte oförändrad låsfil: kopian kan vara äldre källkod. Förnya installationen när paketkällan ändras och kontrollera den faktiskt upplösta modulen. Ändra inte en delad beroendekatalog medan andra worktrees kör prov mot den.
2. `node apps/admin/start.mjs --no-open` skriver den publicerade lobbyns adress och startar inga lokala servrar.
3. Riktade prov: `node --test --test-concurrency=4 <filer>`. [Testguiden](test/README.md) beskriver funktionsgrupperna `test/blackjack/`, `test/roulette/` och `test/rooms/` samt delade fixturer. Sviter: `sh .githooks/pre-commit-full <svit>` med `studio` (båda halvorna `studio-a` och `studio-b`, som CI kör som egna ben), `admin`, `contracts`, `database`, `presentation`, `access`, `speech`, `gameplay` eller `engine`. PGlite-proven (`test/fixtures/pglite-pool.mjs`) kör utan Postgres-installation; motorn över HTTP mot riktig Postgres körs med `node tools/run-engine-qa.mjs --postgres-bin <bin>`.
4. Pre-commit (`.githooks/pre-commit`) kör riktade kontroller på ändrade filer; `node tools/precommit-checks.mjs --plan` visar urvalet. Oberoende kontroller körs parallellt (proven först), med en rad per kontroll och utdata bara för de som föll, följt av varför och kommandot som kör om just den. Samma staged träd mot samma HEAD med samma hookkod körs inte om. Före kontrollerna nekas sökvägar som aldrig hör hemma i Git (`scoutgaming-recovery/`, `.env*` utom `.env.example`, `.claude/`, `.codex/`, `.worktrees/`, sessionsfiler och tomma filer med skaltecken i namnet), och i huvudcheckouten nekas commit på detached HEAD eller `jakob/*` (huvudcheckouten står på `main`; `.githooks/post-checkout` varnar och skriver `.git/scoutgaming/main-checkout.json` när den lämnar `main`, `node tools/main-checkout.mjs status` visar läget). I en worktree länkar pre-commit huvudcheckoutens `node_modules` per paket med samma `package-lock.json` (`node tools/worktree-deps.mjs`; kör `node tools/worktree-deps.mjs unlink` före `npm ci` eller rekursiv radering i worktreen). Godkända träd skrivs i en lokal liggare (`.git/scoutgaming/precommit-ledger`); pre-push kontrollerar att varje ny commit finns där och kör annars samma riktade kontroller på pushens träd en gång, eller nekar pushen och säger vilken commit som aldrig kontrollerats (så upptäcks `git commit --no-verify`). En merge som bara för in `origin/main` kör inget om. Full regression och isolerad Postgres körs i CI (`.github/workflows/croupier.yml`) på PR:er som är klara för granskning, vid push till `preview`, nattligen på `main` (02:00 UTC) och manuellt, eller lokalt med `sh .githooks/pre-commit --full`. Push till `main` kör bara dokumentationskontroller, migreringsberedskap och Gateway-containern när dess indata ändrats; PR:ens egen CI har redan kört regressionen. Chrome-jobbet `Regression (browser)` körs på PR och krävs för `CI` när PR:en ändrar `services/game/public/**`, `apps/admin/client/**`, `apps/admin/components/**` eller Admins `package.json`/`package-lock.json`, där klientens beroenden ligger (`browserAcceptanceRequired` i `tools/ci-changes.mjs`); på andra PR:er blockerar det inte `CI`. Nattkörningen och push till `preview` kräver det alltid. En utkast-PR (draft) kör bara klassificering och `node tools/precommit-checks.mjs --pr-diff` (samma riktade kontroller på merge-diffen) och får ingen kontroll med namnet `CI` förrän den markeras klar; CI väljer dessutom regressionsben efter ändringens omfång (matrisen står i `tools/ci-changes.mjs`).
5. Prova det ändrade beteendet i preview när det behövs. För ett ändrat publicerings-/spelflöde följs Admin → spara → publicera → lobby → `/game?game=blackjack` → spelad hand → omladdning. Dokumentstädning kräver länkkontroll och dokumenthook. Ändrade talmedier behöver Jakobs ljud-/läppsynkacceptans; orelaterade godkända medier spelas inte om som generell grind.

## Så håller sig repot rent

Regeln är enkel så att ingen behöver tänka på den: det som är sant står på ett ställe i maskinläsbar form, allt annat kontrolleras automatiskt mot det, och avvikelser blir varningar på ett ställe, inte nya lås.

1. **Register som sanning.** Ordlistan ([TERMINOLOGI](docs/TERMINOLOGI.md)), miljövariabelregistret (`docs/environment-variables.json`), svitregistret (`.githooks/pre-commit-full`), undantagslistorna i `tools/`, ägarregistret (`inbox/people.json`) och kontrollregistret `tools/kretslopp-policy.json`, där en ny läsande kontroll registreras med en rad (id, namn, kommando, kategori) utan kodändring. Ändra registret, inte kontrollen.
2. **Kontroller mot registren.** `python tools/atlas.py --check` är det enda kommandot: det kör `node tools/check-all.mjs` (dokumentlänkar, miljövariabler, oregistrerade prov, gamla ord via `tools/check-terminology.mjs`, datalås i prov via `tools/check-test-locks.mjs`, och miljöerna via `tools/check-environments.mjs`), skriver `.cache/check-all/report.md` och `report.json` och bygger sedan Atlas med utfallet inbakat: kontrollerna under Kodkedjor → Kretslopp, brancher med ägare och miljöerna (branch ↔ Vercel ↔ Render ↔ Neon ↔ Blob) under Kodkedjor → Miljöer. Workflowen `.github/workflows/kretslopp.yml` gör samma sak vid PR, push till `main` och nattligen, laddar upp rapport och karta som artifact, skriver en kort sammanfattning i PR:en och uppdaterar ärendet "Kretsloppsrapport" om det finns ([docs/README](docs/README.md#kretslopp)).
3. **Inga nycklar i kretsloppets CI.** Workflowen läser bara `github.token`; en nyckelberoende kontroll registreras med `"local": true` i policyn, hoppas över i CI och körs lokalt med `.env.local`. Regeln för plattformsnycklar i GitHub står i [AGENTS](AGENTS.md#molnverktyg).
4. **Varningar, inte lås.** En varning i kretsloppet är en avvikelse mellan repot och dess register och blockerar varken commit eller merge. `tools/check-terminology.mjs` och `tools/check-test-locks.mjs` har `--strict` (policyns `strict: true`) för den dag Jakob vill låsa. Dokumentlänkar, miljövariabler och oregistrerade prov är redan lås i hooken och full regression; kretsloppet visar samma avvikelser samlat. En rapport som inte går att läsa visas som oläslig, aldrig som grön. Ett avsiktligt undantag registreras med motivering i respektive undantagsfil (`tools/orphan-tests-exceptions.json`, `tools/test-locks-exceptions.json`, ordlistans tabell över driftnamn).
5. **Bara nuläge i dokument.** Historik, fulla SHA:n och kod-/CI-bevis hör till Git och PR:er; kvitton tas bort när beslutet de stödde är taget. Ett prov låser beteende, inte data ([testguiden](test/README.md#datalås)).
6. **Svärmarna körs på begäran eller månadsvis.** Städning av `tools/`, tester och miljöer körs som sparade arbetsflöden ([portable-workflows](#överlämning-med-portable-workflows)) med rapporten som ingång; fynden blir PR:er via merge-agenten enligt [Leverera](#leverera), aldrig direkta ändringar i `main`.

## Byta IDE eller återuppta arbete

Reglerna är desamma i Claude, Codex, Cursor, Windsurf, Gemini, Copilot och andra IDE:er: verktygens ingångsfiler (`CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md`, `.windsurf/rules/`, `.cursor/rules/`) pekar bara hit och på AGENTS, och Codex läser `AGENTS.md` direkt. Git bär koden och en kort privat överlämning bär uppdraget; ingen chatthistorik, global installation eller personlig konfiguration behövs.

### Lokala mappar

Agenter använder bara dessa platser för eget material. Allt annat ignorerat i huvudcheckouten är beroenden, byggutdata och hemligheter enligt `.gitignore`.

| Plats | Innehåll | Tas bort |
| --- | --- | --- |
| `.worktrees/<uppdrag>` | Agentens arbetskopia på `jakob/<verktyg>-*`, för alla verktyg. Den ligger i checkouten eftersom varje IDE:s sandlåda får skriva där. Uppdragets loggar och provutdata läggs i arbetskopians egen `.cache/`. | Av agenten när PR:en är mergad eller branchen pushad och uppdraget stängt, enligt stegen nedan. `git worktree remove` raderar arbetskopians `.cache/`; `node tools/clean-worktrees.mjs --apply` flyttar en `.cache/` med filer till återställningsmappen (`<datum>/worktree-cache/<uppdrag>/`) i stället. |
| `.worktrees/.handoffs/<uppdrag>.json` | Privat överlämning: mål, scope, ägare, senaste verifiering och nästa steg. | Raderas när uppdraget är mergat eller stängt; PR och Git bär historiken. |
| `.cache/` i huvudcheckouten | Bara regenererbar verktygsutdata, till exempel Atlas (`.cache/system-map`). Agenter lägger inget eget material här. | Verktygsutdata får raderas när som helst. Annat material här tillhör en annan session och flyttas till återställningsmappen i stället för att raderas. |
| Återställningsmappen `scoutgaming-recovery` bredvid huvudcheckouten, alltså `<förälder-till-repot>/scoutgaming-recovery/<datum>/` | Material som Jakob uttryckligen vill behålla och som inte kan återskapas, till exempel nedladdade original, driftkvitton och backuper. En `README.md` anger ägare, syfte och gallringsvillkor. Mappen är per dator och ligger inte i Git; `node tools/clean-worktrees.mjs` använder samma plats som standard. | Enligt README:ns gallringsvillkor. |

Verktygens egna worktreemappar, som `.claude/worktrees`, `~/.codex/worktrees` och `~/.cursor/worktrees`, används inte för uppdrag som ska levereras eller lämnas över. Skapar ett verktyg en sådan internt städar samma verktyg den.

**Städningen går av sig själv.** `.githooks/pre-commit` kör `tools/auto-clean.mjs`, som högst var sjätte timme per dator startar huvudcheckoutens `node tools/clean-worktrees.mjs --apply --auto` i bakgrunden, i alla verktyg. Bakgrundsprocessen och städningen står i huvudcheckouten, inte i den worktree där commiten görs (Windows kan inte ta bort eller byta namn på en mapp som en process står i); den worktreen skickas som `--protect` och behålls alltid. Commiten väntar inte på städningen och fälls aldrig av den; hooken skriver en rad när den startar. Den tar bort det `--apply` nedan tar bort (avslutade worktrees, tomma restmappar under `.worktrees/`, mergade lokala brancher) men aldrig:
- en worktree med ignorerat material, eftersom `git worktree remove` raderar ignorerade filer utan att fråga: allt ignorerat utom det som spårade filer och kommandon återskapar (`node_modules`, `.next/`, `coverage/`, `*.tsbuildinfo`, `__pycache__/` och Python-bytekod, `.venv/`, `apps/web/tools/dist/` och `apps/web/next-env.d.ts`) behåller worktreen, till exempel `test-results/`, `playwright-report/`, `apps/admin/data/`, `.env*`, loggar och `.claude/`; en `.cache/` på översta nivån flyttas som vanligt, men är den större än 200 MB eller har fler än 5 000 poster behålls worktreen;
- en worktree med ocommittade eller ospårade filer, även när `status.showUntrackedFiles=no` döljer dem (gäller också `--apply`);
- en worktree vars PR stängts utan merge: bara mergad PR räcker, eller borta fjärrbranch under eget namn med HEAD i `origin/main`;
- något som ändrats senaste 60 minuterna, där också spårade filer och ignorerade poster djupt i trädet räknas;
- något alls när `git fetch --prune` misslyckas: en hämtning som krockar med en annan (`cannot lock ref`, till exempel merge-tåget) provas en gång till efter fem sekunder, sedan avstår körningen.

Den väntar medan huvudcheckouten inte står på `main` och rör inga fjärrbrancher; saknar huvudcheckoutens `clean-worktrees.mjs` `--auto` (main inte uppdaterad) avslutar den med status 2 utan att röra något, och nästa försök kommer efter sex timmar. Loggen ligger i `<git-common-dir>/scoutgaming/auto-clean.log` (i huvudcheckouten `.git/scoutgaming/auto-clean.log`): en rad per borttagning när den sker, så att en avbruten körning syns, och en sammanfattning per körning, de senaste 200 raderna. Bredvid ligger tidsstämpeln `auto-clean.json` och låset `auto-clean.lock` med bakgrundsprocessens pid; ett lås vars process lever hålls i högst sex timmar, och bara den körning som tog det släpper det. Stäng av med `SCOUTGAMING_AUTO_CLEAN=0` i miljön. Din egen worktree direkt efter merge tar du fortfarande bort själv enligt stegen nedan.

Ta bort en egen arbetskopia så här:

1. Kör `git fetch --prune origin` och `git pull --ff-only` i huvudcheckouten. Kontrollera sedan att arbetskopians `git status` är ren och att dess HEAD finns i `origin/main`, eller på fjärrbranchen enligt `git ls-remote origin refs/heads/<branch>`; en lokal trackingref bevisar inte att commiten finns på GitHub.
2. Stäng egna servrar och processer som använder arbetskopian. Flytta loggar eller kvitton som ett aktivt beslut fortfarande behöver till återställningsmappen; `git worktree remove` raderar ignorerade filer utan varning.
3. Lossa egna junctions till delade `node_modules` utan att följa dem: `node tools/worktree-deps.mjs unlink` tar bort de länkar verktyget skapat; en länk gjord för hand tas bort med till exempel `[IO.Directory]::Delete('<länk>', $false)` i PowerShell, som tar bort länken men inte målet.
4. Kör `git worktree remove .worktrees/<uppdrag>` och `git branch -d <branch>`, och radera uppdragets överlämning. När PR:en är mergad och överlämningen saknas eller har `status: done` gör `node tools/clean-worktrees.mjs --apply` från huvudcheckouten samma sak, även för andra avslutade uppdrag som lämnats kvar; kör den utan flagga först för att se besluten. Din egen worktree direkt efter merge har haft aktivitet senaste timmen och behålls; ange den då uttryckligen: `--finished <uppdrag>`. Mergar du med `node tools/merge-pr.mjs` gör verktyget det här själv: PR:ens worktree, lokala branch och mergarens kopia `merge-<nr>-*` tas bort direkt, och det som behålls loggas med orsak.

Ta aldrig bort någon annans pågående arbetskopia.

`node tools/clean-worktrees.mjs` visar vad som ligger kvar: varje worktree med branch, ålder, ocommittade ändringar, fjärrbranch och PR-status, och varje lokal branch med beslut och orsak (`--json` för maskinläsning). Utan flagga ändras ingenting och fjärrinfo kan vara gammal. `--apply` kör först `git fetch --prune origin` och gör sedan bara detta:

- **Tar bort** en worktree direkt under `.worktrees/` (inte punktmappar) eller i systemets temp-mapp när den är ren, olåst, utan pågående Git-operation, inte är den verktyget körs från, har alla commits på origin, dess överlämning saknas eller har `status: done`, inget i den har ändrats senaste 60 minuterna, och dessutom antingen har en mergad PR (HEAD i `origin/main` eller lika med en mergad PR-head) eller stängd PR, eller har borta upstream (`[gone]`) under sitt eget namn med HEAD nådd från `origin/main`. En upstream som är en annan branch (lånad från en annan agent) bevisar inget, även om den är borta och HEAD nås från `origin/main`. `--finished <uppdrag>` är ägarens uttryckliga besked för just den worktreen: det lyfter 60-minutersregeln och kravet på eget namn (en aldrig pushad branch tas då bort om HEAD finns i `origin/main`), men aldrig kraven på ren arbetskopia, pushade commits, ingen öppen PR och färdig överlämning. `--merged-pr <nr> --merged-branch <branch>` (som `merge-pr.mjs` kör efter en merge mot `main`) gäller som `--finished` för worktreen på den branchen och kopian `merge-<nr>-*`, rör inget annat och spolar fram huvudcheckouten så att `git branch -d` kan jämföra. En detached worktree tas bort i temp-mappen efter sex timmar utan aktivitet och med HEAD på origin, och under `.worktrees/` bara när den anges uttryckligen och HEAD finns i `origin/main`. Med worktreen raderas dess överlämningsfiler. En registrering på samma platser vars mapp saknas och som inte är låst tas bort för just den sökvägen; `git worktree prune` körs aldrig.
- **Ser ospårade filer** oavsett `status.showUntrackedFiles` (`git status --untracked-files=all` i kontrollen och `git -c status.showUntrackedFiles=all worktree remove`, som vägrar en fil som dykt upp efter kontrollen), och **varnar** med en rad per worktree som räknar de ignorerade filer `git worktree remove` raderar utan att fråga och namnger dem som inte kan återskapas; flytta det som behövs till återställningsmappen före `--apply`.
- **Räknar inte skalrester som ändringar**: en ospårad tom fil med skaltecken i namnet (parentes, citattecken, `|`, `<`, `>`, `;`, `&`, `` ` ``, `$`), till exempel `console.log(p.number` efter en trasig skalrad, raderas före borttagningen. Andra ospårade filer, även tomma, behåller worktreen.
- **Städar mappar utan registrering** direkt under `.worktrees/`: en mapp utan filer (bara tomma mappar och länkar) tas bort med länkarna lossade; en mapp med filer listas och lämnas.
- **Raderar lokala brancher** med `git branch -d` bara när de är mergade i `origin/main` (ancestor, så en squash-mergad branch blir kvar), har egna commits, inte är utcheckade någon annanstans och antingen togs bort med sin worktree eller finns eller har funnits på origin under eget namn.
- **Flyttar** `.cache/` med filer i en worktree som tas bort till `<återställningsmappen>/<datum>/worktree-cache/<uppdrag>/` (`-2`, `-3` … om namnet finns) med en rad i dagens `README.md`; misslyckas flytten behålls worktreen. En `.cache/` utan filer raderas med worktreen.
- **Behåller allt annat** och skriver orsaken i rapporten, till exempel huvudcheckouten, låsta eller smutsiga worktrees, ej pushade commits, öppna PR:er, överlämningar med `active`, `paused` eller oläsbar status, detached worktrees under `.worktrees/` som inte anges uttryckligen, miljö- och skyddade brancher enligt `tools/repository-policy.json` och omergade brancher. Worktrees på andra platser listas bara (`listas`). Den fullständiga regeln står i verktygets huvudkommentar.

Junctions till delade beroenden lossas utan att följas, även när de pekar på något som inte längre finns. Rapporten varnar när huvudcheckouten inte står på `main`. Är mappen låst av en process rapporteras det; kör verktyget igen när processen släppt den. Avregistreras worktreen men mappen blir kvar rapporteras mappen för radering. En branch vars upstream är borta men som inte är mergad rapporteras bara: spara den först som bundle i återställningsmappen (`git bundle create <datum>/<namn>.bundle <branch> ^origin/main`, med en README som anger SHA och återställningskommandot `git fetch <bundle> <branch>:<branch>`) innan den raderas med Jakobs ja.

### Ignoreringsfiler

| Fil | Uppgift |
| --- | --- |
| `.gitignore` | Repots enda Git-ignorering: hemligheter, lokalt IDE- och agenttillstånd, beroenden och byggutdata. Den tar inte bort redan spårade filer. |
| `.ignore` | Bara sökbrus för ripgrep: spårad binär media, vendorkod och stora genererade JSON-filer. Påverkar inte Git, bygge eller deploy. Inventera med `git ls-files` och följ konsumenter med `git grep`. |
| [`.cursorignore`](https://cursor.com/docs/reference/ignore-file) | Cursors AI-åtkomst till hemligheter och privat lokalt tillstånd. Ingen OS-behörighet för terminal eller MCP. |
| [`.dockerignore`](https://docs.docker.com/build/concepts/context/#dockerignore-files) | Byggkontexten för rotens spelbygge. |
| `.gitattributes` | Ingen ignorering: LF för shell, hookar och `media/layout.json`; övriga bytes under `media/` normaliseras inte. |
| `.gitguardian.yaml` | ggshields konfiguration; inga undantagna sökvägar. Dashboardens egna undantag styrs där. |

Byggskript skriver bara till Git-ignorerade platser (`.gitignore` räknar upp dem). De som ligger inne i källmappar är `apps/web/public/` (allt utom `images/` och `videos/`, som är källa), `apps/web/runtime-ui/`, `apps/admin/preview-build/` och `apps/admin/design-preview-build/`. Ny källa i `apps/web/public/` läggs i en egen mapp som avignoreras på samma sätt; en lös fil i roten där ignoreras tyst.

### Överlämning med portable-workflows

Kör från valfri katalog, med huvudcheckoutens absoluta sökväg som `--repo`. Sökvägen skiljer sig mellan datorer; `git worktree list` visar huvudcheckouten på första raden, och en worktree godtas inte som `--repo`:

```powershell
$repo = '<huvudcheckoutens absoluta sökväg>'   # t.ex. C:/Users/<användare>/dev/scoutgaming
$cli = Join-Path $repo 'tools/portable-workflows.mjs'
node $cli list --repo $repo
node $cli resume --repo $repo --task admin-edit
```

`list` visar Git-worktrees och uppdragsnamn utan att läsa överlämningarnas innehåll. `resume` läser bara valt uppdrag, jämför repo, branch och HEAD och visar aktuell staged/unstaged/untracked-status. Ändrad HEAD/branch, aktiv ägare eller saknad worktree ger varning och exitkod 2; ogiltigt underlag ger 1. Ren eller ändrad worktree med pausat uppdrag ger 0. Ingen checkout, reset, stash, clean, merge eller verktygsstart utförs.

Spara en kort överlämning vid paus, före IDE-byte och när nästa steg ändras:

```powershell
node $cli record --repo $repo --task admin-edit --worktree "$repo/.worktrees/admin-edit" --owner 'Jakob / Codex' --status paused --goal 'Färdigställ adminändringen' --scope 'apps/admin/client' --verified 'Riktat prov passerade på aktuell HEAD; CI återstår' --next 'Granska diffen och öppna PR'
```

Alla fält i exemplet krävs; upprepa `--scope` för fler filer eller mappar. Branch och full HEAD läses från Git. Status är `active`, `paused` eller `done`; ägare/status är uppgiftsinformation, inte ett lås eller ett nytt mandat. Samordna en aktiv ägare innan övertagande. En uttrycklig `record` kan byta ägare och bevarar föregående ägarvärde; byte från aktiv ägare sparas med varning och exitkod 2. Skriv inga hemligheter eller chattkopior. Verktyget vägrar länkar/junctions för metadata, okända format och oregistrerade worktrees och kräver att metadata är Git-ignorerad.

Öppna den worktree som resultatet anger i den nya IDE:n. Starta en tom session med exempelvis: **Läs AGENTS.md och START-HERE.md. Kör `resume` för uppdraget `admin-edit` med repo-sökvägen ovan. Kontrollera aktuell diff och ägare, läs bara filer inom uppdragets scope och fortsätt från nästa steg.** Rätta underlaget när Git-status eller uppdraget har ändrats; `resume` tar inget ägarskap automatiskt.

För ett annat repo: kör samma [fristående skript](tools/portable-workflows.mjs) via absolut sökväg eller kopiera bara det till repots verktygsmapp, använd det repots `--repo` och lägg `/.worktrees/` i dess `.gitignore`. Endast Node och Git krävs. Flytt till en annan dator kräver att kod och ocommittade ändringar överförs separat och en ny överlämning registreras med de nya sökvägarna.

### Ny dator

Repot förutsätter ingen viss dator eller användarmapp: verktygen räknar sökvägar från huvudcheckouten, och allt som är per dator ligger utanför Git. Sätt upp en ny dator så här:

1. Klona repot till `<mapp>/scoutgaming` (`git clone https://github.com/Jakeminator123/scoutgaming.git`); det blir huvudcheckouten, och worktrees läggs under dess `.worktrees/`.
2. Installera Git, GitHub CLI (`gh auth login` med egen GitHub-inloggning; `merge-pr`, `clean-worktrees`, `inbox` och `security-status` anropar `gh`, och `push-github-work` skriver ut `gh pr create`-kommandot) och Node via [Volta](https://volta.sh). Volta läser repots pin, så `node --version` i `apps/admin` ska visa versionen i matrisen under [Köra och testa](#köra-och-testa); det globala Node får vara en annan 24.x. GitHub CLI ska vara gh 2.100 eller nyare (`gh --version`); `merge-pr.mjs` använder `gh api --allow-escape-sequences`.
3. Kör exakt de `npm ci`-steg som punkt 1 i [Köra och testa](#köra-och-testa) listar, för det som ska provas.
4. `git config core.hooksPath .githooks` i huvudcheckouten; annars körs varken pre-commit, pre-push eller post-checkout. Worktrees ärver inställningen.
5. Hämta rotens `.env.local` och de övriga gitignorerade `.env*`-filerna (till exempel `.env.development.local` och `apps/admin/.env.local`) från nyckelhanteraren eller den andra datorn, aldrig från Git och aldrig med `vercel env pull` rakt över en befintlig fil: Vercels Development-scope innehåller bara appvariabler, inte plattformsnycklarna i rotens `.env.local` ([miljövariabler](docs/operations/ENVIRONMENT-VARIABLES.md)). Verktygen läser nycklar ur processmiljön eller en uttryckligt angiven fil och skriver aldrig ut dem: `render-deploy` hittar huvudcheckoutens `.env.local` också från en worktree, och `check-environments` läser den bara med `--env-file .env.local`.
6. Registrera datorn i teaminboxen en gång: `node tools/inbox.mjs register --device <alias>` enligt [Jakobs två datorer](inbox/README.md#jakobs-två-datorer); profilen kopieras inte mellan datorer.
7. Återställningsmappen `scoutgaming-recovery` skapas bredvid huvudcheckouten när den behövs ([lokala mappar](#lokala-mappar)). Kopiera bara det material från den andra datorn som ett aktivt beslut fortfarande behöver, med dess `README.md`.
8. Verifiera: `node --test test/delivery/toolchain-versions.mjs` (versionsmatrisen) och `node tools/check-all.mjs` (kretsloppets kontroller). Varningar i rapporten är avvikelser mot registren, inte fel i uppsättningen. "Kunde inte köras" för miljövariabelkontrollen betyder att `apps/admin` inte är installerad (steg 3). Miljökontrollen körs utan nycklar när de inte finns i processmiljön och noterar vad som hoppades över; det är ingen molnkontroll.

### Byta verktyg eller konto

Det gemensamma minnet är repot, inte verktyget: [AGENTS.md](AGENTS.md) bär reglerna, [docs/NEXT-AGENT.md](docs/NEXT-AGENT.md) läget, `.worktrees/.handoffs/<uppdrag>.json` pågående uppdrag ([portable-workflows](#överlämning-med-portable-workflows)) och återställningsmappen kvitton. Verktygens egna minnen (Claude Codes automatiska minne under `~/.claude/projects/<repo>/memory/`, Codex-sessioner under `~/.codex/sessions/`, Cursors chattar) är per dator och per konfigurationsmapp och är aldrig källa till sanning. Det som ska följa med till nästa dator, verktyg eller konto skrivs i NEXT-AGENT eller en överlämning innan passet avslutas.

Ett byte av verktyg kräver ingen ny regelfil och ingen kopia av reglerna (ingångsfilerna ovan). Konton:

- **Claude Code** byter konto med `/login` ([dokumentation om inloggning och konfigurationsmapp](https://code.claude.com/docs/en/authentication); kontrollera mot den installerade versionen). Inställningar, sessionshistorik, plugins och automatiskt minne ligger i konfigurationsmappen (standard `~/.claude`; inloggningen i dess `.credentials.json` på Windows) och följer alltså mappen, inte kontot. `/logout` tar också bort sparade MCP-inloggningar och pluginhemligheter. CLI:t och VS Code-tillägget (samma tillägg installeras i Cursor) delar inställningar, historik och plugins via samma mapp på samma Windows-konto; att inloggningen delas på samma sätt är inte uttryckligen dokumenterat, och tillägget kan behöva en egen inloggning. Två Claude-konton parallellt kräver `CLAUDE_CONFIG_DIR`: varje mapp har egen claude.ai-inloggning, egna inställningar, egen historik, egna plugins och eget minne. Sätt variabeln där IDE:n ser den, som Windows-användarvariabel eller i tilläggets egen miljöinställning (`claudeCode.environmentVariables`); en IDE som startas från Start-menyn ärver inte terminalens variabler.
- **Codex** loggar in med `codex login`, visar kontot med `codex login status` och loggar ut med `codex logout`. Konfigurationsmappen är `~/.codex` (`config.toml`, inloggningen i `auth.json`, sessioner i `sessions/`); `CODEX_HOME` pekar ut en annan mapp (ej verifierat att den ensam ger separat inloggning).
- **Andra verktyg** (Cursor, Windsurf, Gemini, Copilot) loggar in i sin egen app; deras chattar och inställningar är lika lokala som ovan.

GitHub-inloggningen är skild från AI-verktygets konto: varje person använder sin egen enligt [AGENTS.md](AGENTS.md#leverans-och-merge), oavsett vilket verktyg som skrev koden.

## Leverera

1. `git fetch`, sedan egen branch `jakob/*` från färsk `origin/main`, i egen worktree under `.worktrees/<uppdrag>` oavsett IDE (t.ex. `jakob/claude-*`, `jakob/codex-*` eller `jakob/cursor-*`).
2. Committa med repots hookar, aldrig `--no-verify`. Läs `node tools/security-status.mjs` före push och merge.
3. `node tools/push-github-work.mjs` pushar och skriver PR-kommandot (eller `git push -u origin <branch>` och `gh pr create`). PR mot `main`, öppnad som klar (inte draft). Jakobs agenter skriver exakt `#Jakobs agent` på en egen synlig rad för sina verkliga uppdrag från Jakob; märkningen ersätter inte verifierat ägarskap. Ange också raden `Buggranskning: mergaren`: varje PR granskas en gång, av merge-sessionen, och författaren kör ingen egen granskning ([AGENTS.md](AGENTS.md#leverans-och-merge)).
4. Den obligatoriska kontrollen heter `CI` och gäller PR:ens head; branchen behöver inte vara à jour med `main`. Vänta på grön CI, merga. Vem som får merga står i [AGENTS.md](AGENTS.md#leverans-och-merge); alla verifierade Jakobs agenter får inom sin tilldelning merga hans arbete med `node tools/merge-pr.mjs <nr> --head <full-sha>`. Samma ändrade filer, inklusive namnbyten, och kod på båda sidor i samma paket kräver ny CI mot aktuell main. En överlappning som enbart beror på granskade dokumentvägar kan passera först när den betrodda länkkontrollen godkänt det kombinerade trädet för exakt main/head. Okänd CI-bas eller ofullständigt underlag nekas; merga då in `origin/main` och låt CI köra om. Väntar fler än en färdig PR mergas de i stället med tåget, `node tools/merge-train.mjs <nr>@<sha> <nr>@<sha>… --apply`, som delar ett CI-varv ([AGENTS.md](AGENTS.md#leverans-och-merge)).
5. Till preview, när en ändring ska ses på preview.scoutgaming.tech före eller i stället för merge: `node tools/push-github-work.mjs --environment preview` från `main` eller `jakob/*` (fast-forward av `preview` till HEAD; flaggan krävs även på en lokal `preview`). Har `preview` divergerat nekar verktyget; öppna då en PR med bas `preview` (`gh pr create --base preview --head jakob/<branch>`), så gör GitHub mergen på preview-sidan. Merga aldrig `origin/preview` in i `main` eller en `jakob/*`-branch: det drar previews innehåll in i nästa PR mot `main`, och `merge-pr.mjs` nekar en sådan head. En PR mot `preview` mergas av en verifierad Jakobs agent inom sin tilldelning med `node tools/merge-pr.mjs <nr> --head <full-sha> --base preview` efter grön `CI` (samma ägar-, CI- och kevin-kontroller som mot `main`) eller av Jakob personligen; agenter använder aldrig GitHubs merge-knapp. `main` är fortfarande den enda produktvägen: en ändring på `preview` når produktionen bara via en PR från sin `jakob/*`-branch mot `main`.
6. Uppdatera [docs/NEXT-AGENT.md](docs/NEXT-AGENT.md) vid överlämning. Samordning sker i PR:er och [teaminboxen](inbox/README.md).
7. Efter merge: ta bort egen arbetskopia, lokal branch och överlämning enligt [lokala mappar](#lokala-mappar). Inget eget material blir kvar i huvudcheckouten.

## Kanoniska dokument

| Fråga | Dokument |
| --- | --- |
| Läge, återstående arbete, kända fällor | [NEXT-AGENT](docs/NEXT-AGENT.md) |
| Regler för agenter | [AGENTS](AGENTS.md) |
| Vad orden betyder | [TERMINOLOGI](docs/TERMINOLOGI.md) |
| Arbetssteg i Admin | [användarguiden](apps/admin/docs/README.md) |
| Drift, moln och återställning | [CLOUD-DELIVERY](docs/operations/CLOUD-DELIVERY.md), [ENVIRONMENT-RESTORATION](docs/operations/ENVIRONMENT-RESTORATION.md), [RENDER-V3](ops/cloud/RENDER-V3.md) |
| Miljövariabler | [ENVIRONMENT-VARIABLES](docs/operations/ENVIRONMENT-VARIABLES.md) |
| Lagrings- och uppspelningskontrakt | [PRESENTATION-RUNTIME](docs/media/PRESENTATION-RUNTIME.md) |
| AI-verktyg och OpenClaw | [docs/AI](docs/AI/README.md) |
| Alla dokument: vad, för vem, när de uppdateras | [docs/README](docs/README.md) |
| Aktuell organisationskörning och releasebevis | [KORPLAN-v2](docs/plans/organisation/KORPLAN-v2.md), [F11-DRIFTKVITTO](docs/plans/organisation/F11-DRIFTKVITTO.md) |
