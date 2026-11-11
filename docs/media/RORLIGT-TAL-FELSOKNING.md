# Rörligt tal: så fungerar det och så felsöker man

Sidan är till för den som ska förstå, följa upp eller felsöka dealerns rörliga tal (tal med läppsynk). Hur en dealer får tal och var varje sak bestäms står i [Tal: så får en dealer tal, och en källa per sak](TAL-KALLOR.md); läget i [NEXT-AGENT](../NEXT-AGENT.md).

## Kedjan, steg för steg

En fråga i chatten går genom sju led. Tiderna gäller en varm worker med laddad modell.

1. **Webbläsaren** skickar frågan till motorn (`croupier-v3` på Render).
2. **Motorn kontrollerar** att spelaren sitter vid bordet och läser bordets läge och spelarens minne (cirka 2 s).
3. **Texten** hämtas från OpenClaw via Director (2–4 s) och visas i chatten så fort den finns.
4. **Förvärmningen** startar samtidigt som steg 2: motorn kontrollerar röst, publicering, driftläge och budget och skickar ett jobb till dealerns GPU-plats hos RunPod (5–7 s).
5. **Workern**, en container med läppsynksmodellen, tar jobbet, kontrollerar modell och talbank och ringer upp motorn. Kallt tar containern 30–55 s att starta och modellen 31–52 s att ladda.
6. **Rösten** hämtas från ElevenLabs eller Cartesia när texten finns.
7. **Munrutorna** ritas i stycken om 12 rutor (0,5 s film) och går via motorn till alla webbläsare vid bordet. Webbläsaren startar ljudet när 24 rutor har kommit och lägger munnen ovanpå dealerns klipp.

Från fråga till ljud tar det 6–15 s varmt och 50–120 s kallt. Dealern har **en bana**, alltså en GPU-worker: två saker renderas aldrig samtidigt för samma dealer, och den som kommer tvåa får svaret som text. Medan rutorna strömmar kontrollerar motorn session, journal, publicering och bank i bakgrunden, högst en kontroll åt gången och tidigast 2 s efter den förra (`moving-speech-stream-checks.mjs`); en kontroll som faller avbryter svaret med sin egen kod.

**Vid delat bord är talet bordets när texten gått ut.** Före texten stoppas svaret om frågaren lämnar bordet eller byter session, bolag eller spelbord, eller om dealer, publicering eller persona byts (`stale_round_revision`); ett rundbyte stoppar det inte (`roundChanged: true` i `shared_room_chat_timing`). Efter texten stoppas talet bara av att frågarens session återkallas (`shared_room_chat_member_changed`), byte av dealer, publicering eller persona, att ingen lyssnar (`moving_speech_no_listeners`), en ny fråga från samma spelare och tidsgränserna. Vid solobordet gäller rundan som förut.

## Varm worker och förladdning

- **Varmhållningen** sätter endpointens `workersMin` till 1 och tillbaka till 0 (`setWorkersMin` i `moving-speech-runpod.mjs`, motorns enda skrivning mot RunPod; aldrig max, image eller mall). I Sparläge värms dealern när en spelare sitter vid ett delat bord med hennes rörliga tal, när ett solobord startar en runda och vid varje svar. Den hålls varm 15 minuter efter senaste aktivitet (`CROUPIER_MOVING_SPEECH_WARM_HOLD_MS`), och bara närvaro håller den varm högst en timme efter senaste svar (`_WARM_IDLE_MAX_MS`). Av värmer aldrig.
- **Kostnaden** (förval 1,10 USD i timmen) bokas före i block om 15 minuter plus 60 s, mot GPU-dygnstaket (80 USD, delat av alla dealers) och ett eget dygnstak för varm tid (`CROUPIER_MOVING_SPEECH_WARM_DAILY_BUDGET_USD`, förval 10 USD; `0` stänger av). Ett nekat block håller workern kall (`moving_speech_warm … refused`).
- **Avstängningen:** vid tidsgränsen, efter en omstart och vid nedstängning sätter motorn `workersMin` 0. En process som dör utan omstart lämnar workern varm till nästa start.
- **Förladdningen:** `workersMin` 1 startar containern, men modellen laddas först av dealerns första jobb. När varmhållningen beviljats och workern syns igång startar motorn därför ett jobb utan text och röst. När workern ringt upp med laddad modell skickar motorn `avbryt` och en stängningsram, och workern avslutar sitt jobb själv inom 4 s med modellen kvar. Hinner den inte avbryts jobbet hos RunPod och modellen laddas om vid nästa jobb (`code: provider_cancel`).
- En fråga eller öppningsreplik till samma dealer under förladdningen väntar på uppringningen och tar över jobbet (`adopted`). En annan dealers fråga blir bara text, eftersom journalen tillåter en GPU-session åt gången i hela miljön.
- En förladdning som nekas innan något betalats eller skickats provas igen: sex gånger med 10 s mellanrum, sedan var 30:e sekund, högst tolv gånger per varmhållningsperiod (`attempt` på raden). En osäker sändning, slut budget och dealerns eget stopp provas inte om. Den lyckas högst en gång per period och hoppas över när modellen redan är laddad (`skipped`, `loaded`).
- **Jobb som får ladda klart:** blir en öppningsreplik sen eller försvinner en fråga innan workern ringt upp, avbryts jobbet inte hos RunPod. Det avslutas ordnat som en förladdning (`mode: kept`, `reason: opening_dropped` eller `question_gone`), så att nästa runda möter en laddad modell. Gäller delat bord.
- Förladdningen kostar efter avräkning cirka 0,05–0,14 USD och dras från dealerns talbudget även när ingen frågar.

## Öppningsrepliken: tal medan hon delar ut

- Vid rundans första insats prövar motorn först, utan kostnad, om dealerns publicerade material kan bära en replik över den giv bordet kommer att dela. Bara då begär den en kort lyckönskning (högst 10 ord) och förvärmer banan.
- Repliken planeras som bordet planerar sin giv, med skoövergången, grundtagningarna och hålkortet (`openingDealPlan` i `moving-speech-runtime.mjs`), och renderas mot just de klippen.
- Insatsfönstret är 20 s. Är repliken klar när given startar sägs den under given; annars spelas den inspelade `goodluck`. Given väntar aldrig. Går texten inte att säga säger hon svarets första mening eller "Lycka till, <namn>!".
- Klienten väntar på repliken till första täckta kortets start plus den tid bordet ger `goodluck`, minst 1,2 s och högst 4,5 s (`openingStartWait` i `shared-room-presentation.mjs`). Är `goodluck` en tyst gest finns ingen sådan tid. Strömmen behöver 1,5–2,5 s till första munlappen, så klienten avbryter då repliken (`player.fail Speech cancelled`).
- Material som inte kan bära repliken släpps före förvärmningen, utan GPU-jobb, och bordet pausas en timme: `moving_deal_source_mismatch` (talbanken saknar skoövergången: bygg om den), `moving_deal_exact_video_missing` och `moving_deal_geometry_changed` (skoövergången och givklippen har olika nyckel, inramning eller klippassning). Går publiceringen inte att läsa inom 4 s avgörs inget, och rundan fortsätter utan paus.
- Vid ett kallt bord hinner första rundans replik inte (`opening_line_late`): modellen behöver 40–50 s. Jobbet får ladda klart, så nästa runda möter en laddad modell. Spelarens blackjack avgörs direkt och bär ingen replik (`opening_line_plan_changed`).

## Smet slut: repliken när budgeten är slut

- När ett svars tal nekas för att budgeten är slut (`generated_speech_total_budget_exhausted` för dealerns talbudget, `generated_speech_daily_budget_exhausted` för dygnstaket) säger dealern en inspelad replik: "Sorry, smeten till RunPod är slut. Jag svarar i text så länge." Svaret står i text.
- Högst en gång per bord och fem minuter; spärren ligger i motorns minne. Andra fel ger bara text: RunPods saldo och ElevenLabs kvot har ingen egen kod.
- Repliken är talfacket `nofunds` och byggs med Sätt upp tal eller Bygg tal. Den hörs först när dealern publicerats, bara i en paus och aldrig över ett svar eller en giv ([runtimeguiden](PRESENTATION-RUNTIME.md#tal-på-delat-bord)).
- En motor äldre än `71f374bd4` kan inte läsa ett projekt där en dealer har en standard i `nofunds` (`invalid_speech_slot_binding`), och då faller både rörligt tal och presentationen.

## Talbanken i projektet

- Talbanken står i `dealers[].movingSpeech = {schemaVersion:1, record, bankHash, sourceSetSha256, enabled, jobId, builtAtMs}`. Bara servern skriver fältet (Admins mottagning efter jobbet `talbank`, som bygger poolen på jobbmotorn och låter dealerns endpoint förbereda banken med `op: "prep"`), och det publiceras aldrig. Prefixet `croupier/media/dealers/<id>/runtime/moving-bank/` kontrolleras som dealerns eget (`moving-speech-bank-record.mjs`).
- Motorn läser projektet efter start och sedan var 30:e sekund (`moving-speech-registry.mjs`). En ny eller ändrad bank kontrolleras (manifest, profil, kvitto, sedan arkivets bytes) och får en bana utan omstart (`moving_speech_bank` `ready`). Pågående svar avslutas på den gamla banan.
- En underkänd bank stänger bara sin dealer (`moving_speech_bank_rejected`) och prövas igen när fältet ändras. Tillfälliga fel prövas igen efter 30 s och sedan glesare, högst var 5:e minut (`moving_speech_bank_retry`); en tidigare bana tjänar under tiden. Utan GPU-plats är dealern av (`moving_speech_bank_no_endpoint`). Ett oväntat fel i kontrollen stänger rörligt tal för alla dealers till nästa omstart (`bank_verification_error`).
- Env-vägen finns kvar i koden: `CROUPIER_MOVING_SPEECH_BANK_RECORDS` är `{}` på Render, och en profil i `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES` anger `"bankHash":"document"`. Står en dealer i båda med olika `bankHash` är hon av (`moving_speech_bank_conflict`), och `{}` nekas före start så länge någon profil anger en 64-hex-hash (`ops/cloud/config.mjs`).

## RunPod: kontrollplanet och anropsbudgeten

- Motorn läser dealerns endpoint (gränser, image, workers) med RunPods management-API v2 (`https://api.runpod.io/v2`): `GET /v2/serverless/{id}/workers` vid varje läsning och `GET /v2/serverless/{id}` när workerlistans version ändrats eller efter högst 5 minuter. Jobben (`/run`, `/status`, `/cancel`, `/health` på `api.runpod.ai/v2`) har en egen kvot per endpoint. REST v1 pensioneras 15 november 2026 och finns bara som reserv bakom `CROUPIER_MOVING_SPEECH_RUNPOD_API=v1`.
- Kvoten är per nyckel och delas av alla processer med samma nyckel (v2: 180 per minut och 7 200 per timme). Motorn tar högst 90 läsningar per minut (v1 20): schemat får 48 (v1 12) och allt annat (antagning, kontrollen före `/run`, sändningen, observation på begäran) resten. En nekad läsning skickas aldrig.
- Varje profil observeras var 10:e sekund, och antagningen kräver en observation som är högst 15 s gammal. En observation som faller (`drift_observation_unverified`) görs om efter 3 s, högst två gånger i rad. Saknas en färsk observation görs högst en läsning per profil och 15 s; nekar taket den blir försöket `drift_busy`.
- Vid 429 väntar motorn `Retry-After` (annars fönstrets återställning eller 60 s) plus slumpad tid, utan omförsök i slinga. Loggen: `moving_runpod_rate_limited`, `moving_runpod_rate_backoff` och `moving_runpod_rate_budget`, aldrig nyckel eller adress.
- Workerlistan i v2 visar fler platser än health räknar. Health avgör hur många som är startade; de räknas mot max 1 och måste köra exakt motorns release. Övriga IDLE-, INITIALIZING- och THROTTLED-platser är vilande cacheplatser.

## Talbudgeten: reservation och avräkning

- Varje försök (svar, öppningsreplik, förladdning, Prova talet) reserverar i journalen mot dealerns kumulativa talbudget `<dealer>-test-20261017` (startbelopp 13,20 USD) och mot miljöns GPU-dygnstak (80 USD). Ett kallt försök reserverar 1,20 USD; ser antagningen dealerns worker igång reserveras `CROUPIER_MOVING_SPEECH_WARM_RESERVE_USD` (förval 0,25 USD).
- När försöket släppts avräknas reservationen (`settleMovingSession` i `postgres-speech-journal.mjs`) till minimiavgiften `CROUPIER_MOVING_SPEECH_MIN_CHARGE_USD` (0,05 USD) plus körtid × `CROUPIER_MOVING_SPEECH_GPU_RATE_USD_PER_SECOND` (0,00076 USD/s). Körtiden är RunPods `executionTime` plus `delayTime`, annars journalens egen tid. Ett försök som bevisligen aldrig skickades kostar bara minimiavgiften. Loggen `moving_speech_budget_settled` visar före och efter; faller avräkningen (`moving_speech_budget_settle_failed`) står hela reservationen kvar. Approllen behöver UPDATE på `croupier_studio.gpu_reservations` och `croupier_studio.moving_speech_bindings` (`ops/neon-studio/roles/01-grants.sql`).
- När talbudgeten är slut nekas dealerns tal och Smet slut spelas. Taket höjs bara med ett tillägg: `node tools/tal-budget.mjs --raise <dealer> --to <usd>` visar det fält för fält (torrkörning), och `--apply --environment <id> --beslut <beslut>` skriver det en gång. Journalen kräver ett underlag som är högst 5 minuter gammalt, ingen öppen GPU-session och en tom endpoint (dealern i Av, workern stängd), och summan ska rymmas i providertaket 250 USD. `node tools/moving-budget-settle.mjs` avräknar äldre försök i efterhand.

## Det som ofta går fel

| Symptom | Orsak | Så syns det | Åtgärd |
|---|---|---|---|
| Lång väntan på första svaret | Modellen laddas av dealerns första jobb, och en kall worker startar dessutom sin container | `tal-logg`: kall, eller varm med lång "worker redo" | Följ `moving_speech_preload`: `started` → `ready`. Saknas raden: varmhållningen nekades (`moving_speech_warm … refused`), driftläget är Av eller förladdningen hoppades över (`skipped` med orsak) |
| Förladdningen misslyckas | Banan tog inte emot (`reason` är steget, `code` orsaken, `detail` varför), eller avslutet krävde ett avbrott hos RunPod (`provider_cancel`) | `moving_speech_preload … failed` | En nekad förladdning provas igen av sig själv (följ `attempt`); efter tolv försök laddar nästa fråga modellen |
| Kallstart mitt i en session | Ett jobb avbröts hos RunPod (Av, nedstängning, ett jobb som själv föll), vilket startar om workern | `moving_speech_session_end … cancel: provider` följt av ett kallt svar | Vänta ut nästa laddning |
| Bara text, inget tal | Banan tar inte emot: workern startar, banan är upptagen, driftläget är Av, motorn deployades nyss, eller en annan dealers session håller miljöns GPU-session | `moving_speech_preparation_failed … cause`, `detail`; `shared_room_chat_timing … speechReason`, `speechDetail`; `opening_line_dropped … detail` | Läs `detail` ([nedan](#varför-banan-nekar)) och fråga igen när antagningen är öppen |
| Allt tal blir text i minuter | En osäker sändning väntar på att släppas | `moving_speech_submission_uncertain`, sedan `detail: submission_pending` | [Osäker sändning](#osäker-sändning): den släpps av sig själv |
| Talet klipps mitt i | Sidan stängdes eller doldes, återanslutningen gav upp, bordet publicerades om eller bytte dealer | `moving_speech_stream_interrupted … moving_speech_no_listeners`; i webbläsaren `Speech cancelled` | [Kända svagheter](#kända-svagheter) |
| Ljudet hackar eller pausar | Munrutorna kom för glest (ett stycke räcker 0,5 s) | `moving_speech_stream_timing … maxGapMs` över 1000 | Följ `maxGapMs` och workerns `renderFps` |
| Hon talar inte under given | Materialet kan inte bära repliken, texten gick inte att säga, repliken hann inte på 20 s, eller klienten avbröt den | `opening_line_dropped … reason`; i webbläsaren `player.fail Speech cancelled` | [Öppningsrepliken](#öppningsrepliken-tal-medan-hon-delar-ut) |
| Inget tal efter en ändring på RunPod | Endpointen ändrades medan en varm worker körde | `drift_observation_unverified`; `tal-status` säger att motorn inte tar emot tal | Sätt `workers.min` 0 och vänta ut workern |
| Replikerna har fel röst | De gjordes med en annan röst än talprofilens | `tal-status`: "… med en annan eller okänd röst" | Bygg tal, Bara repliker |
| Bygg tal faller med färdig bank | Lagret svarade för sent på det uppladdade arkivet (cirka 350 MB); dealern behåller sin gamla bank | `talbank_prep_misslyckades … moving_worker_timeout`, diagnostiken `firstFailedPhase: bankUploadMs` | Bygg igen. Workern väntar 180 s på svaret och försöker högst tre gånger (`bankUploadAttempts`) |
| Bygg tal nekas med `release_mismatch` | Repots workerrelease är mergad men imagen på dealerns endpoint inte bytt | `talbank_prep_misslyckades … release_mismatch` | Vänta tills utrullningen är klar ([workerns README](../../services/moving-gpu-worker/README.md)) |

## Varför banan nekar

`drift_not_admitting` har en underorsak: `detail` i `moving_speech_preload`, `moving_speech_preparation_failed` och `opening_line_dropped`, `speechDetail` i `shared_room_chat_timing`. Den är en fast kod som aldrig når en webbläsare.

| `detail` | Betyder |
|---|---|
| `worker_starting` | Den varmhållna workerns container startar; banan tar emot först när den kör (några sekunder till ett par minuter) |
| `worker_unknown` | Workern väntar på en GPU hos RunPod eller är ohälsosam |
| `session_open` | Ett jobb för dealern är öppet i journalen (ett svar, en förladdning eller ett jobb som avslutas) |
| `submission_pending` | En osäker sändning väntar på att släppas |
| `provider_busy`, `queued_jobs` | RunPod visar ett jobb på endpointen som journalen inte har |
| `off`, `draining`, `applying` | Driftläget är Av, banan töms efter Av, eller ett nytt läge har inte slagit igenom |
| `observation_stale`, `observation_missing` | Driftens avläsning är äldre än 15 s eller saknas (motorn startade nyss) |

Att banan nekar medan den varmhållna workern startar är avsett: ett jobb som skickas då skulle hålla miljöns enda GPU-session i minuter. Förladdningens omförsök väntar ut starten.

## Osäker sändning

- När anropet till RunPod (`/run`) inte ger ett jobb-id vet motorn inte om ett jobb skapades. Sessionen blir `submission_uncertain` och ligger kvar i journalen, och ingen dealer kan tala så länge. Raden `moving_speech_submission_uncertain` säger `stage`, svarets klass (`response`: `http_4xx`, `http_5xx`, `timeout`, `network`, `invalid_reply`, `cancelled`) och `status`, aldrig innehållet.
- Den levande motorn släpper sessionen själv, högst en gång i minuten, när den gått ut (12 minuter efter reservationen) och endpointens hälsa visar att inget kör eller står i kö (`moving_speech_submission_expired_released`). Under tiden hålls ingen worker varm (`moving_speech_warm … mode: cold, reason: submission_pending`). Släpps den ändå inte visar `tal-status` antagningen stängd; finns ingen worker igång och inget svar pågår, deploya om motorn när inget bord är aktivt.
- En sändning som bevisligen aldrig skickades (en kontroll föll efter journalens märke men före anropet) är inte osäker. Den släpps direkt (`moving_speech_submission_unsent` med `code` och, för kapacitetskontrollen, hälsans och workerlistans räknare), och förladdningen provas igen. Tar journalen inte emot beskedet blir sändningen osäker som förut (`stage: before_post`, `response: not_sent`).
- Ett uttryckligt nej från RunPod (4xx) behandlas fortfarande som osäkert.

## Kända svagheter

- **En GPU-session åt gången i hela miljön.** En förladdning eller ett jobb som får ladda klart håller den i ett par minuter, en osäker sändning i minst 12. Lås per dealer är inte byggt.
- **Första jobbet efter en ny image** tar minuter på en ny maskin, eftersom RunPod hämtar imagen; under tiden får rundorna ingen replik. En dealer kan värmas inför en spelkväll.
- **Bordets anslutning byts ungefär var tionde minut.** Den lever 590 s (Vercel-tjänstens `maxDuration` är 600 s), med ett livstecken var 25:e sekund. Ett svar eller en replik med biljett behåller sin egen ström under bytet, och motorn håller lyssnaren i 60 s (`listenerGraceMs`). Ett svar som skickas under sekunden utan anslutning når inte den spelaren, och "Anslutningen avbröts. Återansluter…" syns ett ögonblick. Talet avbryts när sidan stängs, återanslutningen ger upp, spelbordet eller inställningsversionen byts eller dealern byts.
- **Svar väntar på sin tur, högst 30 s.** Webbläsaren buffrar svaret och börjar när ingen giv spelas eller väntar och insatsfönstret rymmer den talade delen plus 1,5 s; annars blir svaret text (`speech_wait_timeout`). Startar en giv medan hon talar talar hon klart, och korten läggs utan film. Ett svar som buffrat och väntat länge kan nå strömmens gräns på 45 s (`speech_playback_failed`).
- **En dold flik** kan ge fel på ett svar som hördes klart (`moving_speech_sequence_incomplete`).
- **Webbläsaren rapporterar inte** pauser i talet; `stalls` syns bara i ett prov.

## Följa upp

- `node tools/tal-logg.mjs [--minutes 60] [--from <ISO> --to <ISO>] [--dealer <id>] [--json]` läser motorns rader ur Render-loggen för `croupier-v3` (`RENDER_API_KEY` ur `.env.local`) och skriver en rad per fråga, öppningsreplik, förladdning eller avbrott: väntan till första munruta, kall eller varm (kall när workern behövde över 25 s), var tiden gick och orsaken på svenska med koden inom parentes. `cancel:provider` betyder att RunPod avbröt jobbet, så nästa svar blir kallt; ett glapp över 1 000 ms mellan munrutor betyder troligen en paus i ljudet. Kör verktyget kort efter ett prov: Render sparar loggen en begränsad tid, och verktyget läser högst 60 sidor.
- `node tools/tal-status.mjs` visar om röst, repliker, talbank, GPU-plats, driftläge och image hänger ihop ([TAL-KALLOR](TAL-KALLOR.md)).
- **Motorns rader** i Render-loggen: `shared_room_chat_timing`, `moving_speech_start` (`workerState`, `textToFirstFrameMs` och antagningens faser i ms), `moving_speech_stream_timing`, `moving_speech_session_end`, `moving_speech_preparation_failed` och `moving_speech_stream_interrupted` (`cause` är den ursprungliga koden), `opening_line_*`, `moving_speech_warm*`, `moving_speech_preload` (`mode` started, ready, adopted, kept, skipped eller failed), `moving_speech_submission_*`, `moving_speech_bank*`, `moving_speech_budget_settled` och `moving_runpod_rate_*`. Raderna bär aldrig text, spelare eller spelbord, och de har tak per timme. Bordets anslutning syns i `shared_room_socket_closed` och `shared_room_read_timing`, en film som inte kunde spelas i `shared_room_film_failed` ([runtimeguiden](PRESENTATION-RUNTIME.md)).
- **Workerns diagnostik** (`modelCache`, `enginePrepareMs`, `renderFps`, `firstFailedPhase`) finns hos RunPod i cirka 30 minuter efter ett jobb (`/status/<jobb>`), och bara när jobbet inte avbröts via API ([workerns README](../../services/moving-gpu-worker/README.md#diagnostik)).
- **Prov vid bordet** görs i en Chrome med fönster: en fönsterlös ritar inga munrutor. Lägg en insats varje runda; en plats utan insats släpps efter cirka 90 s. Provets inspelning har inget ljud, så en film som bevis kräver att talströmmens PCM muxas in.

## Så hålls talet stabilt

- Ändra eller radera aldrig en endpoint medan en worker kör eller en session är öppen; sätt `workers.min` 0 och vänta ut workern först.
- Journalen och sändningen (`postgres-speech-journal.mjs`, `moving-speech-session.mjs`) är farligast att röra: en hängande session stoppar allt rörligt tal i miljön tills motorn startas om.
- Rulla aldrig motorn bakåt förbi `71f374bd4` (läser talfacket `nofunds`) eller `0bd73fa1b` (läser `dealers[].movingEndpoint`).
- Merga inget till `main` medan ett talbanks-, replik- eller platsjobb kör: varje merge startar om studio-workern.
- Bygg ingen talbank och inga repliker mellan merge av en ny workerrelease och utrullningen av imagen.
- Prova inte inom fem minuter efter en motordeploy eller direkt efter ett bankbygge på samma endpoint; vänta tills antagningen är öppen.
- Kalla inte talet klart förrän ett helt svar har spelats i en vanlig webbläsare.
- Byt inte röst- eller språkmodell för fartens skull; de står för under 4 s av väntan.
