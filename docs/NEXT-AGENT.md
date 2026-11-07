# Nästa agent

Aktuellt restarbete, uppdaterat natten 6 november 2026.
Kanonisk checkout: huvudcheckouten på den dator du kör på (`<mapp>/scoutgaming`; Jakob har två
datorer, se [Ny dator](../START-HERE.md#ny-dator)). Börja i [START-HERE](../START-HERE.md)
och [AGENTS](../AGENTS.md); kontrollera färsk branch, HEAD och uppdragsägare.
Kör först `node tools/clean-worktrees.mjs` (läsande): varje arbetskopia med ocommittade ändringar,
ej pushade commits eller öppen PR är ett avbrutet eller pågående uppdrag. Läs dess diff och
överlämning (`node tools/portable-workflows.mjs list --repo <huvudcheckout>`) innan du börjar något nytt.
En daterad uppgift här är inte aktuell molnacceptans.

## Läget

- Jakobs beslut 2026-11-04: **allt arbete sker i produktionen på `main` med en nystart av
  produktdata**; preprod och dev är uppskjutna. Ordningen står i
  [REN-PRODUKTION](plans/REN-PRODUKTION.md) och gäller före [MILJOER](plans/MILJOER.md).
- Ren produktion: fas 0–3 är klara. Produktionen kör på databasen `scoutgaming_main` och lagret
  `scoutgaming-main-media` ([identiteter](../START-HERE.md#identiteter)), och media är importerat.
  Fas 4 (UI/UX och ord) pågår. Fas 5 är inte påbörjad: gamla `croupier_game` och
  `croupier-media-private` ligger kvar orörda; snapshot, spegling och kvitton finns i
  `<återställningsmappen>/2026-11-04/ren-produktion/`.
- Motorn på Render `croupier-v3` kör `17e395e2b` (= `origin/main` 00:40Z 6 november, deployad av
  INFRA-agenten); Vercel kör samma commit. Läs `/__cloud/version` mot `origin/main` före nästa deploy.
- Admin heter `apps/admin` (till 7 november `apps/studio`) med den tekniska basvägen `/admin-app`;
  API:ernas adress är `/admin-app/api/…`. Studio, skapandeytan, heter `apps/studio` (till 7 november
  `apps/video-studio`) och har adressen `/studio` (`/studio/snabb` är Ny dealer); `/skapa` och `/snabb` leder
  dit, och Admins gamla vägar under `/studio` leder till `/admin-app` från Studio-appen. Deployordningen
  (Vercel, motorn, jobbmotorn) och jobbmotorns `buildFilter` i Render står i
  [CLOUD-DELIVERY](operations/CLOUD-DELIVERY.md#admins-adresser-admin-app-och-den-gamla-studio).
- Studio-migreringarna 025 och 026 är applicerade i produktionen. Studio-workern
  (`scoutgaming-studio-worker`, [guide](../services/studio-worker/README.md)) är i drift, men imagen kan
  ännu bara snabblägets `plan` och `status`; PR:en för media pågår.
- Arbetsfördelningen (Jakobs ord 2026-11-05) står i [ARBETSFÖRDELNING](plans/ARBETSFÖRDELNING.md):
  Jakob spelbackend och drift, Emil klipplogik, Kevin gränssnitt och allt annat.
- `.env.local` på stationära har `RENDER_API_KEY`, `VERCEL_TOKEN_SCOUTGAMING`, `NEON_API_KEY` och
  rollernas adresser till `scoutgaming_main` (namnen i
  [registret](operations/ENVIRONMENT-VARIABLES.md#övriga-poster-i-registret)).
- `merge-pr.mjs` kräver gh 2.100 eller nyare (`gh api --allow-escape-sequences`). Stationära har
  2.103.3 sedan 2026-11-05; kontrollera `gh --version` på bärbara.
- Branchen `preview` står på `439e8d64a` och är parkerad.
- Ordlistan [TERMINOLOGI](TERMINOLOGI.md) vinner vid ordval. Efter ordtvätten (#942, #954, #957, #977)
  och ordlistans driftnamn (#978) ger `node tools/check-terminology.mjs` 288 varningar i dokument och
  63 i UI. [Designguiden](design/README.md) är UI-reglernas enda hem; reglerna är standard att utgå
  från, R3, R5 och R10 gäller alltid. Av [UI/UX-planen](plans/UI-UX.md) återstår PR 4c och Jakobs öppna beslut.
- Kretslopp: `node tools/check-all.mjs` ger rapporten; `node tools/check-environments.mjs` är den
  läsande miljökontrollen (Vercel-, Blob- och ledger-delarna hoppas över utan lokala nycklar;
  `.env.local` har Vercel-token under namnet `VERCEL_TOKEN_SCOUTGAMING`). Atlas har vyerna
  Kretslopp och Miljöer ([Atlas-guiden](../tools/system-map/README.md#kretslopp)).
  `node tools/clean-worktrees.mjs` rapporterar; `--apply` städar bara bevisat avslutat.

## Mergat 5–6 november

Natten, Ren produktion fas 0–2 och följder: #935 (START-HERE: ny dator), #936 (planen Ren produktion),
#937 (alla Blob-lager i miljökontrollen och Atlas), #938 (fas 0 och 1 i dokumenten), #939 (rollfiler
för `scoutgaming_main`), #940 (spegling av Blob-lagret), #941 (uppföljningar, `CROUPIER_CLOUD_LAYOUT`
läses inte), #942 (ordtvätt i dokumenten), #943 (webbens ljusa läge), #944 (blob-mirror efter
granskningen), #945 (småfix), #946 (repot följer omkopplingen), #948 (Nexts agentfiler av), #949
(webbens prov utan Studio) och #950 (sår registrets grunddokument i en ny databas).

| PR | Vad |
| --- | --- |
| #947 | PR 8 server: Ta bort i ett steg enligt Q7 |
| #953 | OpenClaw i Admin: svarslängd, regler för bordet och klippkartan för Adminroboten |
| #954 | PR 3 och ordtvätt: Miljöer och Material visar V3 först |
| #955 | Prov: public-lobby-hänget och tysta sökvägslås (PR 1) |
| #956 | Lobbymedia: den lagrade posten inspekteras med provider |
| #957 | Ordtvätt lager 2b: serverns texter, partnerportalen och G5-editorn |
| #959 | PR 4a: Skapa med AI för stol och Skapa bakgrundsloop i Admin |
| #960 | Spelvy: bottenkontrollerna täcker inte längre insatsrutorna |
| #961 | Lobbyns bilder via Blob-katalogen, publika spelbordsbilder, inga teaserkort |
| #952 | B: Admin- och lobbyklienten blir en del av Studios npm-paket |
| #973 | Samling: #958 (PR 8 klient), #962 (spelarregistrering med timbudget per nät), #963 (spelvyn läser om spelbordets konfiguration efter 502/503/504), #966 (klipp och lager läses utan spelbordets lås inom sessionens läsrätt), #967 (dealerns miljöversioner: stegen och status Kandidat), #968 (Miljöer-sidan), #969 (spelbordets utsnitt behåller dealerns lobbymedia, 503 vid `publish-room`) och #970 (tillvalstemat Skapa) |
| #965 | Rotprovens källås blir beteende och runtimekopian härleds (PR 2 i provstädningen) |
| #976 | Samling 2: #972 (V3-korten i Miljöer), #974 (klippassningens dödzon mot mätbruset) och #975 (`dealerSplit`, kapabilitet v48) |
| #977 | Ordtvätt i Admin och en ordkontroll som ser UI-texten |
| #978 | Ordlistan: driftnamn efter Ren produktion, miljöversion och underlag, Ta bort |
| #971 | Videostudion på `/skapa`: studio, Runway-recept, export, Admin-session och Blob (VIDEO) |
| #980 | Admin nivå 1: en sidmall och en kortmall |
| #979 | Next 16.4.1 till 16.4.5 i Studio och webben |
| #982 | Lobbymedia skapas automatiskt ur grundloopen |
| #986 | Planen [MOTORKARNA](plans/MOTORKARNA.md): liten, certifierbar motorkärna |
| #987 | Runway-generering på webben i `/skapa`, med journalen i lagret |
| #991 | Slumppaketet `packages/game-rng` |
| #992 | Klippkarta och namngivning à jour; standardvilan andas bara |
| #995 | CI: Studios prov i två parallella ben (`studio-a`, `studio-b`) |
| #984 | Spelvy: planbudget efter innehåll, `select` inom läsrätten, öppna platser under placebets |
| #985 | Admin nivå 2, PR B: dealerns Spara och publicera i ett steg, V3:s statusord på ett ställe |
| #993 | Videostudion: nordisk miljö, och Vera i den (`nordisk-vera`) |
| #994 | Videostudion: media strömmas direkt ur Blob |
| #951 | Radera `services/astrid-gpu-worker` och allt som bara fanns för den |
| #964 | G: lösa moduler i `services/game`-roten till 13 funktionsmappar |
| #981 | OpenClaw som förval, inget AI-anrop utan kandidater, automatisk persona |
| #983 | Admin nivå 2, PR C: spelbord, bolag och material |
| #988 | Videostudion: Orbit i Jakobs bod, entré och utgång, Vera vid olivbordet, `bord-3d-v2` |
| #989 | Panorering av bakgrunden (kapabilitet v49) |
| #990 | Videostudion: export till MP4 i webbläsaren |
| #996 | Dealerbyte i `/skapa` |
| #997 | Klippassning: skalans dödzon 2 % till 2,5 % |
| #998 | Dokument: läge kväll 5 november, arbetsfördelning, miljöregister |
| #999 | Standardbord per filmbank: bordets V3-manifest bär placeringen, Admin förifyller nya miljöer |
| #1000 | Delat bord: tomt fönster binds om till publicerad version vid join |
| #1001 | Videostudion: loggrad per mediesvar, `Content-Length` på HEAD i prov |
| #1002 | Studio-workern: jobbkö i Studios Postgres och worker för Render (echo, snabbläge) |
| #1003 | Den frysta presentationen: komprimerad upplevelse och felkod vid för stort paket |
| #1004 | Videostudion: robotens REDO-sömmar, 20 klipp pekar på `_v2` |
| #1005 | Den frysta presentationen: större gräns med migrering och annonserad kapabilitet |
| #1006 | Astrid tas bort: kamera, transkribering och basdealer, tal per dealer med persona |
| #1007 | Spelkärnan: all slump via `game-rng`, importgräns i CI och `coreSha` i versionen |
| #1008 | Videostudion: robotens VILA-sömmar (omgång 2), 13 klipp till slutfilerna |
| #1009 | Standardbord: Återställ visas bara när något skiljer, förifyllning tar alltid bankens standard |
| #1010 | Infra-natt: Studio-workern i drift (Render, 025, roll) och prestandarapport |
| #1011 | Admin och lobbyn: radering av död kod och namn som följer koden |
| #1014 | Ta bort papperskorgens rester efter Q7: arkivrutter och robotens arkivera/återställ |

## Öppna PR:er

Lästa natten 6 november. Läs färsk status före merge.

| PR | Vad | Väntar på |
| --- | --- | --- |
| #1016 | Studio-workern: nedstängningsbudget, avbrytbar väntan och kasserad anslutning | Grön CI och merge |
| #1015 | Lobbyn: radera död kod och dölj personaltext i den publika lobbyn | Grön CI och merge |
| #1013 | Atlas: klickbar V3-karta med kontrollerade kodkopplingar | Grön CI och merge |
| #1012 | Plan: generellt rörligt tal och skapa talklipp i Admin | Grön CI och merge |
| #830 | Utkast (Codex): avslut av reservationer som aldrig skickats | Utkast; produktionsresolver och migrering saknas, ingen merge |

## Astrid (Jakobs beslut 2026-11-05)

- Astrid är inte längre basdealer. Kamera, mikrofon och transkribering tas bort helt.
- Faktaminne blir individuellt per dealer som har persona (solobordet: personaregistret Paow, Dragan och
  Jakob; delat bord: varje dealer med persona i statusen, även sparad i Admin); övriga dealers får det generiska. Helfilstalet är
  borttaget (det tjänade bara Astrid) och det strömmade stillbildstalet är pausat.
- Render-variablerna `CROUPIER_ASTRID_CAMERA`, `CROUPIER_ASTRID_TRANSLATION_KEY` och
  `CROUPIER_SPEECH_FULLFILE_RESERVE_USD` togs bort ur `croupier-v3` 2026-11-06 (API, efter deploy av #1006);
  previews motor har kvar `CROUPIER_ASTRID_CAMERA`. Jakob återkallar OpenAI-nyckeln. Materialet är
  arkiverat lokalt hos Jakob.
- Borttagnings-PR:en (kamera, transkribering, basdealer, tal per dealer med persona) är mergad (#1006), och #951 har tagit bort GPU-workern.

## Leveranser i produktion 5 november

Underlaget ligger i Jakobs lokala leveransmapp.

- Vera: loungen och olivbordet, med T2 som förval.
- Orbit (roboten): Palma-boden med 12 zoner, T2, entré och utgång.
- Det nordiska materialpaketet är klart att applicera.
- jakob-3 väntar på foto.

## Väntar på Jakob

- Neon-integrationen i Vercel (16 `CROUPIER_NEON_*`) kopplas bort: Storage → `croupier-production` →
  Connected Projects ([MILJOER](plans/MILJOER.md) steg 8.5). Blob-delen är gjord.
- Astrids Render-variabler efter deploy, se ovan.
- Lobbymedias livscykel: gamla lobbybilder arkiveras i dag direkt vid omskapning, så publicerade
  spelbord visar namnet till nästa publicering. Alternativet är att de ligger kvar tills de nya publicerats.
- Ja per resurs i fas 5, tidigast en vecka efter omkopplingen.
- GitHub-miljön `kretslopp-moln` enligt [CLOUD-DELIVERY](operations/CLOUD-DELIVERY.md#miljökontroll): required reviewer Jakob, admin-bypass av, enda secret `VERCEL_TOKEN`.
- Kling-loopprovet (0,45 USD) körs av Jakob själv; `CROUPIER_AI_MOTION_MODEL` krävs när bakgrundsloopen slås på.
- RunPod: active workers (min) = 0 på endpointen.
- Talbudgeten 18 USD per session och 80 USD per dag (Jakob 2026-11-07): efter merge och Render-deploy
  applicerar Jakobs agent Studio-migrering 027 med `node tools/check-migration-readiness.mjs --apply --only 027`
  (migratorns URL, `CROUPIER_MIGRATION_CONFIRM=apply-pending`), höjer policyraden med
  `UPDATE croupier_studio.gpu_budget_policies SET daily_budget_micro_usd = 80000000 WHERE environment_id = 'production' AND version = 1`
  och sätter sist `CROUPIER_SPEECH_RUNPOD_SESSION_RESERVE_USD=18` och `CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD=80` i `croupier-v3`.
- `.env.local`: byt `RUNWAY_API_KEY_DESKTOP` till `RUNWAY_API_KEY`.
- Kvar från #918: `--strict` i hooken, etiketten och ärendet "Kretsloppsrapport", och om `paket` ska få förbehåll i ordlistan.

## Verkligt restarbete

| Område | Kvar och nästa underlag |
| --- | --- |
| Ren produktion | [REN-PRODUKTION](plans/REN-PRODUKTION.md): fas 0–3 klara, fas 4 (UI/UX och ord) pågår, fas 5 (säkerhet och avveckling) är inte påbörjad. Bootstrap-variablerna `CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER/PASSWORD` tas bort ur `croupier-v3` efter första inloggningen. Kvitton i `<återställningsmappen>/<datum>/ren-produktion/`. |
| Motorkärna | [MOTORKARNA](plans/MOTORKARNA.md): #964 mergad; importgränsen i CI, all spelslump via `packages/game-rng` med kvitton per dragning, utfallslogg per runda och `coreSha` i `/__cloud/version` är gjorda ([Fasstatus](plans/MOTORKARNA.md#fasstatus), [RNG](games/RNG.md)). Kvar i fas 0: död kod och lat laddning (#951 är klar). Nio öppna beslut för Jakob. |
| Dealerflöde | Lobbymedia skapas automatiskt ur grundloopen (#982). Kvar: provspelsyta (grön bakgrund), mobilgeometri med låsta fältnamn (`seat {x,y}`, `bet`, `marker`/`betBox`) och bord och stol i V3. Ompubliceringen efter klippmätningen (#928) faller bort, eftersom spelborden publicerades nya i fas 3. |
| UI/UX | PR 3 (#954), 4a (#959) och 8 (#947, #958) är mergade, liksom Admin nivå 1 (#980). Kvar: 4c (egen biljettnyckel, server och env; se [planen](plans/UI-UX.md#4-pr-ordning)) och Admin nivå 2 PR C (#983); PR B är mergad (#985). Webbens Om oss har kvar egna hårdkodade färger och är mörk även i ljust läge. |
| Ord | Dokumenten (#942), serverns texter (#957) och Admin-UI (#954, #977) är tvättade; kvar är kodens identifierare, bara när modulen ändå rörs. |
| Mappstruktur | Studios interna assistentkluster finns i `apps/admin/lib/assistant/`; publik guide och OpenClaw-admin är separata ingångar. Bolagets livscykelnyckel hör till `packages/operators/contracts/`. `services/game`-roten flyttas till funktionsmappar i #964. Fortsatt funktionsgranskning av Admins `lib`, `components` och `tools` återstår; följ verkliga konsumenter. |
| Kod, release och lås | Ny radering följer granskad plan/revision → låst pending-tombstone → exakt Blob-objekt → återvaliderad deleted-markering. Referensgrinden får inte kringgås. Se [Atlas](../tools/system-map/README.md#aktuella-läsarvägar-och-livscykellås). |
| Spelkärna och tjänstelager | Motorn byggs utan Astrid-gateway och talet resolveras ur `services/game/speech` (#919, #922). Bevara betreglage, serverauktoritet och aktiv outbox/återleverans; övriga lagerflyttar följer [MOTORKARNA](plans/MOTORKARNA.md). |
| Tal och Jakob-2 | **Pausat enligt Jakob.** Ingen GPU-, bank- eller talaktivering ingår. Se [TALKEDJA](plans/TALKEDJA.md) och [RunPod-underlaget](media/TALKEDJA-RUNPOD.md); konton och endpointägarskap verifieras före byte. |
| Bolagsbindning | Game-012/014 och samtliga skap-/startvägar är ännu inte fullt kravhöjda. [Körplanen](plans/organisation/KORPLAN-v2.md#bolagsbindning-kvarvarande-leverans) bär ordning och beslut; [Partner-API](games/partner-api.md#company-binding) bär kontraktet. Extern partnerwallet saknar real-money-acceptans. |
| Data och media | Den granskade raderingen stoppades kontrollerat den 2 november: 53 objekt raderade och kvitterade, 446 väntar med beständiga spärrar. **Återkör aldrig initialapply**, och kör inte de väntande raderingarna. Nystarten ersätter fortsättningen: gamla `croupier_game` och `croupier-media-private` rörs inte förrän planens fas 5. Den okända Dragan-reservationen och dess 50 referenser bevaras. Se [lagringsguiden](storage/BLOB-NEON.md#beständiga-spärrar-för-katalogobjekt). |
| Materialersättning | Materialbyte, standardpekare, scen- och dealeravveckling är levererade; dealeravvecklingen kräver uttrycklig ersättare för berörda spelbord. Kontrollera aktuell motorrelease före skrivning. |
| OpenClaw/Slack | `files:read` och ominstallation är godkända men inte utförda. Koppling till samtliga spelares namn/utbetalningar är inte verifierad. Privat underlag finns i återställningsmappen (`2026-11-03/.cache/agent-tva-openclaw`, på Jakobs bärbara). **Till Kevin-agenten:** Forge-prislistan i `apps/admin/lib/dealers/dealer-forge-catalog.mjs` behöver uppdateras enligt #931:s PR-text (Runway läst 2026-11-04): `gen4_image_turbo` 2 credits per bild finns som billigare stillbild, `gen4.5` 12/s om Forge ska erbjuda den, `avatar_videos` kostar `max(2, ceil(s/3))` plus `ceil(tecken/50)` vid textmanus i stället för sessionspriset, och `PRICE_CHECKED` blir `'2026-11-04'`. Övriga modeller är oförändrade. |
| Miljöer | Tre miljöer enligt [MILJOER](plans/MILJOER.md) är parkerade; promoteringskedjan ligger bakom policyflaggan `promotionChain` (av). Inga plattformsnycklar läggs som repository secrets ([AGENTS](../AGENTS.md#molnverktyg)). |
| Databasbehörighet | Rollfiler, verifiering och prov finns ([DATABASE-ROLES](operations/DATABASE-ROLES.md)) för `croupier_game`, `croupier_staging` och `scoutgaming_main`. Produktionens tjänster och CI ansluter sedan 2026-11-05 som `scoutgaming_main_app` respektive `scoutgaming_main_readonly`. |
| Säkerhet och repo | GitGuardian-incident 39534753 avfärdades som falsk träff 2026-11-04. Noll öppna incidenter bevisar inte historisk täckning (skanningen stod som `too_large`); läs färsk status före push/merge. [Historikmätning](incidents/2026-10-31-repository-history.md) och [övergångsplan](incidents/2026-10-31-clean-repository-plan.md) är separat beslutsunderlag. |
| Lounge/prototyper | `local-test/bordmall` och `local-test/lounge` finns som worktrees på Jakobs bärbara (`dev/worktrees/scoutgaming/`); loungen har ocommittade ändringar i studiofiler, sparade som diff i räddningen 2026-11-04. Jakob avgör om de och `fable-organisation-1031` ska behållas; merga inte en gammal prototypbranch som hel produkt. |

## Studio-workern

- `services/studio-worker` ([guide](../services/studio-worker/README.md)) kör Studio-jobb ur kön `croupier_studio.studio_jobs` (Studio 025, valfri) med journal och artefakter under `croupier/jobs/<id>/` och filmbanken under `croupier/bank/<bank>/`. I drift sedan 2026-11-06: Studio 025, rollen `scoutgaming_main_worker` och Render-tjänsten `scoutgaming-studio-worker` (`srv-dbmgohdbedkc73e2lc90`, Starter, autodeploy från `main` via `buildFilter`); eko-jobbet gick igenom. Filmbanken och materialbanken är uppladdade och kontrollerade (2026-11-06, Jakobs ja), `RUNWAY_API_KEY` är satt och planen/`status`/`bord` gick igenom som jobb. Imagen kör snabblägets steg utom `entre` och `lobbymedia` (kräver videostudions server och Chromium) från PR:en `jakob/claude-studio-worker-media-1106`; disken `/var/data` och planen Standard läggs till i Render av INFRA (README:ns kravtabell och Drift). `/studio/snabb` (kort adress `/snabb`, till 2026-11-07 `/skapa/snabb`) gör en dealer ur foto och/eller beskrivning som en kedja av jobb av typen `snabb` (workerns README, *Snabbjobbet*); sista steget lägger in dealern i Admin via `POST /admin-app/api/jobs/<id>/import`, som kräver `STUDIO_WORKER_ADMIN_TOKEN` i Vercel `scoutgaming` och i workern samt `CROUPIER_PUBLIC_ORIGIN` i workern (inte satta 2026-11-06; planen visar dem som saknade). En jobblista i Admin är en egen PR.

## Uppföljningar

- Registreringsbudgetens kapplöpning: skapade konton räknas först efter skrivningen, så samtidiga anrop
  från ett nät kan nå anropstaket 60 i stället för 20 konton per timme, och e-postvägen
  `/api/auth/register` saknar budget (`services/game/storage/async-player-auth.mjs`, #962).
- Legacy `e.message` läcker i felsvar: `services/game/presentation/presentation-api.mjs:370` svarar med `error.message`.
- Läsrätten i #966 kan i högst 60 s servera ett nyss borttaget klipp eller lager, eller ett pausat
  spelbord; efter Blob-rensning blir svaret 503 i stället för 410 (`withRoomMedia` i
  `services/game/shared-room/shared-room-service.mjs`).
- Den frysta presentationens gräns 122 880 tecken (motorn annonserar `packageLimit` i v50, Studio-migrering
  026 höjer CHECK på `branding` till 131 072): efter merge och Render-deploy applicerar Jakob 026 med
  `node tools/check-migration-readiness.mjs --apply --only 026`; till dess räknar Admin mot 30 720, som
  tidigare stoppade Palmas vattenloop. 413 har koden `studio_presentation_package_too_large` med storlek
  och gräns, och nya eller redigerade bakgrundsupplevelser fryses kompakt
  ([utrullningen](media/PRESENTATION-RUNTIME.md#publicerad-version-och-presentationskuvert)).
- Användarguidens punkt "Dealers i den gemensamma miljön" (`apps/admin/docs/README.md`, rad 462 när #968
  skrevs) byter namn till "Dealers som spelborden får välja".
- Render-rotens omdirigering: `croupier-v3.onrender.com/` svarar 307 till www.scoutgaming.tech/game,
  som leder vidare till `/lobby` (läst 2026-11-05); texten om roten ska säga det
  (`gameEntryRedirect` i `packages/navigation/game-entry.mjs`).
- Snabbläge och `services/studio-worker`: Postgres-kön `studio_jobs`, Blob-journalen
  `croupier/jobs/<id>/`, `POST/GET /admin-app/api/jobs` och variabeln `STUDIO_WORKER_TOKEN` (förs in i
  miljövariabelregistret när koden läser den). Byggs av VIDEO-sessionen.
- Studio (`apps/studio`, `/studio`) efter rivningen av den manuella videostudion (7 november): sidan Ny dealer och exportläget för snabblägets skript är kvar. Utkasten under `croupier/skapa/` i Blob (prefixet behåller det gamla namnet) har ingen skrivare längre och gallras med eget mandat. Omdirigeringarna från `/skapa`, `/snabb` och Admins gamla vägar under `/studio` är tillfälliga; när inget anropar dem längre tas de bort.
- Motorkärnan efter RNG-integreringen: presentationsporten och vetot (MOTORKARNA steg 5–6), hashkedjad spellogg för
  nativebordet och rouletten efter Jakobs beslut 1 och CI-krav på kärnversion när `coreSha` ändras ([Fasstatus](plans/MOTORKARNA.md#fasstatus)).
- Fas 0 i [MOTORKARNA](plans/MOTORKARNA.md#det-som-raderas-nu): död kod raderas i en egen PR efter #964.
- CI: studiosviten låg redan på 530–583 s av 600 s på en normal maskin, och CI-maskinerna varierar
  1,5–2 gånger i fart (samma oförändrade prov tar 19 s på en snabb och 39 s på en långsam körning).
  Det gav kvällens röda "Regression (studio)" med `timed-out 602.0s, fail 0, cancelled 57`; #982
  (lobbymediats timers) och Next 16.4.5 orsakade det inte. #995 (två ben) är åtgärden. Förslag: en
  `nproc`/`lscpu`-rad i benens loggar för att se variationen, och varje ben under cirka 400 s.
- Kretsloppets miljökontroll 5 nov kväll: previewlagret `scoutgaming-preview-blob` saknar registrets
  `game/runtime/assets/cardback.png` och `game/runtime/audio/ambience.mp3`, och `CROUPIER_PREVIEW_DATABASE_URL`
  saknas i `.env.local`, så previewns migreringsledger hoppas över. Åtgärd: kopiera de två objekten till
  previewlagret och lägg variabeln i `.env.local` på båda datorerna (`node tools/check-environments.mjs`).
- #913, när kedjan slås på: isolation mot preview räknar mains hotfix-commits som dev-historik; `push-github-work` skapar kedjebranch via SHA, vilket pre-push vägrar.
- v45: gest utan språk under Övriga filer, kvittot tagning→gest på två rader, förladdning av alla gester, intaget kontrollerar inte talfack. `native_material_source_fit_mismatch` är död kod.
- #941 lämnade: kontraktstexten i `packages/presentation/contracts/engine-signals.json` (`rehearsal.rule`, `select.speakRule`) har kvar mönstret `^[a-z]{2,40}$`.
- Lobbymedia: biblioteket kan nå taket 128, materialborttagningen räknar inte `dealers[].lobby`, skapningen låser klippkartan i upp till cirka 110 s, och Admin-rutten kontrollerar inte måtten.
- `CROUPIER_CLOUD_LAYOUT` ska tas bort i Render-panelen (`croupier-v3`, enligt registret även `scoutgaming-preview-engine`) nu när #941 är deployad; därefter tas posten under `panelRemovals` och raden i panelborttagningstabellen bort. `CROUPIER_VERCEL_FRONTEND_ORIGIN` har levande läsare och kräver eget beslut (#941).
- `tools/blob-mirror.mjs` efter #944:s granskning: kvittot byggs bara av körningens klara rader (misslyckade eller nykolliderande objekt kan tappas), ingen override för `receipt_would_shrink` vid ändrat lager, kapplöpning mellan käll- och skrivfel i `download`, "upp till fyra gånger" betyder fyra försök totalt, dubblerad omförsökslogik, Render-omdirigering försöks om i cirka 14 s och `mkdir` per objekt.
- `check-test-locks` läser bara hooken som svitregister; prov som bara körs via `package.json` skannas inte.
- #934 lämnade: `room-game-publication.mjs` (Publicera utan nyinfångning) nekar fortfarande med 422 efter en ommätt passning; **Publicera spelbordet** fångar om och fungerar.

## Aktiva gränser

- VIDEO var ett eget uppdrag: videostudion på `/skapa` mergades i #971 och den manuella delen revs 7 november; kvar är Studio (`apps/studio` på `/studio`; `/skapa` leder dit) med Ny dealer (`/studio/snabb`), snabblägets bibliotek och exportläget. Tal och GPU är fortsatt pausade.
- [F11-kvittot](plans/organisation/F11-DRIFTKVITTO.md) verifierar överlapp och återanslutning på `e8d0b935`. Kompatibla releaser har ingen generell F11-spärr; flaggbyte och publicering följer egna tomt-bord-villkor. Det är inte generell last-, real-money- eller AV-acceptans.
- Native-, partner- och Provspelsadaptrar har aktiva konsumenter. `game-013` är separat schemaefterregistrering, inte bevis på saknade pengaposter. Se [spelbackendens gräns](../services/game/README.md#vad-som-får-ändras).
- Sakguider finns i [dokumentindexet](README.md), testgrupper i [testguiden](../test/README.md) och kod-/provrelationer i [Atlas-guiden](../tools/system-map/README.md). Aktuell körordning finns i [körplanen](plans/organisation/KORPLAN-v2.md).
- Kretsloppet står i [START-HERE](../START-HERE.md#så-håller-sig-repot-rent).
- Uppdatera bara aktuellt restarbete och nästa steg här. Avslutade leveranser, fulla SHA:n och kod-/CI-bevis hör till PR/Git; behåll särskilda driftbevis endast medan ett aktivt beslut behöver dem.
