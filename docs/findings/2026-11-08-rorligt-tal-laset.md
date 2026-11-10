# Rörligt tal i produktion: låset sedan 7 november 11:28Z

8 november 2026. Diagnosen bygger på tre läsningar: Render-loggarna för `croupier-v3`, schemat `croupier_studio` läst i en transaktion med READ ONLY, och RunPods health för de tre endpointerna. Jag skrev inget i produktionen. Rättningen finns på samma gren som det här dokumentet. Koden hänvisas till grenens bas, `origin/main` `1c25cb3e0`.

## Fråga

Varför fungerade inte rörligt tal via RunPod i produktion 7 november, och varför fungerar det fortfarande inte?

## Läge vid läsningen (7 november 23:35Z)

- **Motorn:** kör `e93ab42e6`.
- **Påslaget:** `CROUPIER_MOVING_SPEECH_ENABLED`, `CROUPIER_GENERATED_SPEECH`, `CROUPIER_GENERATED_SPEECH_STREAMING` och `CROUPIER_STUDIO_MOVING_DRIFT_API` är alla 1.
- **Budget:** sessionsreserven är 18 USD och dygnsbudgeten 80 USD.
- **Profiler:** tre profiler finns, var och en med egen endpoint och egen bank:

  | Dealer | Endpoint |
  | --- | --- |
  | `vera-v1` | `1pt07624s5iqfg` |
  | `kevin-v3` | `7rc53e1qr8cefa` |
  | `photo-2b6f3f97bacb` | `xdtgzndix4mcyb` |

- **Workerimage:** `ghcr.io/jakeminator123/moving-gpu-worker@sha256:92b7562c…` med release `0452…`. Endpointerna har min 0 och max 1 worker, 60 s tomgång och 180 s exekveringstid.
- **Health per endpoint:**
  - Vera: 3 klara jobb och 0 misslyckade.
  - Kevin: `throttled=1`. RunPod har inget GPU ledigt.
  - Mannen i blått: 0 jobb.
- **Talsessioner:** nio GPU-sessioner finns i `gpu_sessions`, alla på Veras endpoint.

## Felkedjan

| Tid (UTC, 7 nov) | Fas | Felkod | Orsak | Läge |
| --- | --- | --- | --- | --- |
| 06:35–07:21 | drift/bank | `drift_observation_missing` → `moving_bank_rejected` `drift_not_admitting` 403 → workerns `bank_http_rejected` | Observatören var för sträng: `drift_observation_unverified` 390 gånger, `drift_executor_busy` 274 gånger vid deploy (`moving-drift-controller.mjs:67-70`). Fyra av fem sessioner avbröts efter 15–80 s. | Rättat i #1167 (07:49Z). Felet syns ännu ibland, till exempel 23:09. |
| 10:04–10:05 | worker-ready | `stale_round_revision` | Rundan bytte under GPU:ns kallstart, cirka 52 s (`shared-room-chat.mjs:252, 332`). | Rättat 10 nov: talet är bordets efter textsvaret ([talkedjan](../media/TALKEDJA-RUNPOD.md)) |
| 10:20–11:07 | publication | `moving_speech_unavailable` (10 gånger) | Beviset för den publicerade scenen kunde inte läsas, troligen under ompublicering. | Inte utrett vidare |
| 11:21 | bank/worker | `moving_bank_rejected` `rejected`, `moving_worker_closed` | Okänd | Inte utrett vidare |
| 11:26:51–11:27:53 | – | – | Session `3157b7ee` slutade `COMPLETED` efter 62 s utan fel. Det finns ingen logghändelse för lyckad uppspelning, så det är inte bevisat att svaret spelades. | Troligen lyckat |
| 11:28:12 | admission | `stale_round_revision` | Session `4a21e686` reserverades och föll innan något jobb skickades till RunPod. | **Låset**, se nedan |

## Låset

Session `4a21e686` ligger kvar med `state='reserved'`. Den har varken `job_id` eller `released_at_ms`. I `speech_requests` står fence 9 som `reserved`. RunPod fick aldrig jobbet: endpointen visade 0 i kö och 0 pågående.

Kedjan:

1. `finalize` i `services/game/speech/moving/moving-speech-session.mjs` (basens rader 131-139) lämnar en reserverad session utan jobb öppen som `submission_unresolved`.
2. Nästa begäran tar lease. Då ser journalen den öppna sessionen och kräver återhämtning för hela miljön, inte bara för Vera (`postgres-speech-journal.mjs:342-343`, `generated_speech_recovery_required`).
3. Återhämtningen vid start löser aldrig en session utan `job_id`. Loggen visar `moving_speech_recovery` `vera-v1` `unresolved:1` 22:03:50 och 23:07:34 (`server.mjs:1120`).
4. Driftraden räknar den öppna sessionen som upptagen (`moving-drift-executor.mjs:80`).
5. Följden: alla tio försök efter 11:28 föll i fasen `guard`, det sista 12:40. Sedan dess har ingen begäran gjorts.

## RunPod-nyckeln

`RUNPOD_API_KEY` i rotens `.env.local` hör till ett annat RunPod-konto. Den får 404 och 401 mot alla tre endpointerna. Det hindrade bara den lokala diagnosen. Motorn använder sin egen `CROUPIER_MOVING_SPEECH_RUNPOD_API_KEY` i Render och når endpointerna. Nyckeln förklarar alltså inte felen i produktionen.

## Rättningen (denna gren)

Grundregeln: en session som fortfarande är `reserved` har bevisligen aldrig skickats. `markSubmissionStarted` committas före den enda POST:en, så journalen kan släppa en sådan session.

- **Ny journaloperation:** `releaseUnsubmittedMovingSession` (`postgres-speech-journal.mjs:627`).
  - Den gör samma lease- och fence-kontroll som grannarna.
  - Den kräver `state='reserved'` och att `job_id` saknas.
  - Sessionen blir `terminal` med status `CANCELLED`.
  - Talbegäran blir `failed` med koden `generated_speech_moving_not_submitted`.
- **`finalize`:** släpper en reserverad session som inget jobb har setts för. Svaret blir `released:true, reason:'not_submitted'` (`moving-speech-session.mjs:147-155`).
- **Återhämtningen:** släpper en egen `reserved`-session utan jobb under en återhämtningslease. En sådan lease går bara att få när ägarens lease har gått ut (`moving-speech-session.mjs:67-74`). Produktionens rad bör därför låsa upp sig själv vid nästa motordeploy, utan någon manuell skrivning i databasen.
- **Orörda rader:** `submission_started` och `submission_uncertain` utan jobb kan ha nått RunPod. De behandlas som förut och förblir olösta.
- **Budgeten:** ingen återbetalning. `gpu_reservations` är append-only, så den reserverade summan, cirka 1,2 USD per session, räknas fortfarande mot dygnet.
- **Lagrad orsak:** schemat (migrering 002) har inget värde för "aldrig skickad". Därför lagras `terminal_reason='expired_missing_status'`. En sådan session känns igen på att `job_id IS NULL`.

Granskningen av #1164 (rörligt tal parallellt, nu på main) gav tre fynd till, och produktionen ett fjärde. Radnumren nedan gäller grenen efter sammanslagningen med `origin/main` `10b647a7a`.

- **(a) Askaren stänger fliken:** när `emitSpeech` har körts tillhör talet hela bordet. Askarens avbrott under reaktionsväntan avbryter det inte längre (`shared-room-chat.mjs:328`, `:378`). Bara en ny fråga från samma medlem, eller talets egna gränser, avslutar det.
- **(b) Långt request-id:** reservförsökets journalnyckel är nu alltid giltig och deterministisk. Den består av de första 80 tecknen, `:p:` och 32 hextecken sha256, högst 115 tecken (`moving-speech-runtime.mjs:82`). Förut föll `requestId + ':p'` bort tyst vid 127–128 tecken. Då återanvändes den förbrukade nyckeln och svaret blev bara text.
- **(c) Förbrukade markörer:** bara utgångna markörer gallras. Är kartan ändå full fördubblas taket, och då loggas `moving_speech_spent_markers_grown` med enbart antal (`moving-speech-runtime.mjs:115-119`). Förut gallrades levande markörer i insättningsordning, med samma tysta nedgradering som följd.
- **THROTTLED:** en listad v2-worker med status `THROTTLED` räknas nu som cachad plats (`scaled-down`), precis som IDLE och INITIALIZING (`moving-speech-runpod.mjs:76`). Health avgör fortfarande hur många platser som är startade. 8 november 00:25Z blev en sådan plats `unknown` på endpoint `swffj4peuk4i5p`, fast health sa idle=1 och throttled=0. Driftkontrollen nekade då med `drift_worker_unknown`. UNHEALTHY och okända statusar räknas fortfarande som upptagna.

Sammanslagarens granskning av #1193 gav fem fynd till, rättade på samma gren:

- **(1) `emitSpeech` som kastar:** talet räknas som bordets först när `emitSpeech` har återvänt (`shared-room-chat.mjs:338`). Förut sattes flaggan före anropet, och ett kast slukades. Då nådde talet aldrig bordet, men askarens städning var ändå avstängd och GPU-sessionen fortsatte för ingen.
- **(2) Ensam askare:** talet räknas som bordets bara om minst en socket från en annan session har fått en egen biljett (`shared-room-chat.mjs:331-338`). Askarens egen socket räknas inte. En ensam askare som stänger fliken stoppar nu sitt betalda tal igen (`:386`).
- **(3) THROTTLED i health:** så många listade THROTTLED-platser som health räknar som `throttled` blir startade (`active`, `starting`), på samma sätt som INITIALIZING via `initializing` (`moving-speech-runpod.mjs:269-271`, `:358-361`). En uppskalning som väntar på GPU räknas alltså inte som ledig plats. Annars kunde en andra session reserveras, och två debiterade workers överlappa när GPU:n blev ledig. Fallet från 00:25Z, en listad THROTTLED med health `throttled=0`, är fortfarande en cachad plats. Health utan räknaren `throttled` är inget kapacitetsbevis.
- **(4) Lease efter släppt session:** `finalize` försöker släppa stream-session-leasen tre gånger. Lyckas inget av försöken blir svaret `released:false, reason:'lease_release_unverified'`, aldrig `released:true` (`moving-speech-session.mjs:156-163`). Förut slukades felet, och leasen blockerade andra ägare med `generated_speech_lease_busy` i hela `GPU_RESERVATION_WINDOW_MS`. Att släppa leasen i samma journaltransaktion valdes bort: den lokala leasen i `speech-journal-lease.mjs` (`packages/presentation`) hade då också behövt glömmas, och det paketet deployar om workern.
- **(5) Återhämtningens lease:** en återhämtningslease släpps nu i `finally`, även när `releaseUnsubmittedMovingSession` kastar (`moving-speech-session.mjs:75`). Förut låg den kvar, och nästa admission förnyade den och nekades med `generated_speech_recovery_only`. Är sessionen fortfarande öppen vägrar journalen ändå att släppa leasen, precis som förut.
- **(7–8) Förbrukade markörer:** taket och loggraden `moving_speech_spent_markers_grown` är borttagna. Bara utgångna markörer gallras. Gallringen slutar vid första levande markör, eftersom insättningsordningen är utgångsordningen: en markör som sätts igen flyttas sist (`moving-speech-runtime.mjs:114-117`).

**Prov:** riktade prov för sessionen och journalen, där journalprovet körs mot PGlite med migreringarna 002, 004 och 013 och spelar upp produktionsläget med fence 9. Även drift-executorn, runtime och startprovet kördes. Alla 172 prov passerade lokalt. Full regression körs i CI.

**Driftkontroll efter deploy:**

1. `moving_speech_recovery` för `vera-v1` ska visa sessionen som återhämtad, inte `unresolved`.
2. Därefter görs ett chattprov vid Veras bord.

## Kvar efter rättningen

- **#1164 (förvärmning, TTS samtidigt som workern startar):** kortar fönstret där rundan hinner byta under kallstarten.
- **Avbrott vid rundbyte:** rättat 10 november. Efter textsvaret är talet bordets: en ny runda, ett nytt insatsfönster eller en släppt plats stoppar det inte längre (regeln står i [talkedjan](../media/TALKEDJA-RUNPOD.md)).
- **Kevin `throttled`:** fler GPU-pooler på endpointen är en inställningsändring och kräver Jakobs ja.
- **`CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID`:** pekar på stillbildsendpointen `zsudl8tmzcmiv1`, som har max 0 workers. Kontrollera dess läsare innan variabeln tas bort.
- **Felen 10:20–11:07 (bevis för publicerad scen) och 11:21 (banken nekad):** inte utredda.
- **8 november 02:39Z, nytt lås (rättat på grenen `jakob/claude-tal-osaker-1108`, PR #1218):** POST:en till RunPod föll tvetydigt (`generated_speech_moving_submission_unknown`). Sessionen blev `submission_uncertain` utan `job_id`, och `acquireLease` krävde återhämtning för hela miljön (`generated_speech_recovery_required`). Health visade 0 pågående och 0 i kö, alltså fanns inget jobb. Återhämtningen (`reconcile`, vid start och vid drift-avstängning) släpper nu en sådan session när två villkor gäller. Det första är att sessionen är äldre än `GPU_RESERVATION_WINDOW_MS` (720 s). POST:en startar senast 105 s efter admission (`assertSubmissionWindow`), och RunPod kastar ett jobb senast `jobTtlMs` (540 s) efter att det tagits emot. Det andra är att en färsk health-läsning av sessionens egen endpoint visar samma tömning som `confirmWorkerDrained` kräver: `workers=0`, `busy=0` och `available=0`, och dessutom `inProgress=0` och `inQueue=0` (`moving-speech-session.mjs:92`). En startad worker kan annars fortfarande debitera för det tappade jobbet. Läsningen har en egen gräns på `EXPIRED_HEALTH_MS` (5 s). Vid motorstart körs den i bakgrunden efter `reconcile`, så den fördröjer aldrig `server.listen` (`speech-startup.mjs:91`, `reconcile({deferExpiredRelease:true})`). Under tiden är sessionen olöst (`submission_release_deferred`) och admission upptagen. Journaloperationen `releaseExpiredSubmissionMovingSession` (`postgres-speech-journal.mjs:675`) får hela råa health-ögonblicksbilden och kontrollerar den själv, med worker-id och alla räknare. Schemat har ingen kolumn för beviset, så den kontrollerade kopian returneras som `evidence` och loggas i `moving_speech_submission_expired_released`. Båda släppen utan jobb, alltså detta och #1193:s `releaseUnsubmittedMovingSession`, går genom samma hjälpfunktion `releaseMovingWithoutJob` (`postgres-speech-journal.mjs:235`). Den kontrollerar lease och fence, tillstånd, att `job_id` saknas och, för utgångna sessioner, åldern först. Ett upprepat anrop godtas bara för en session som samma operation själv släppte: `CANCELLED`/`expired_missing_status` utan jobb och en `failed` begäran med operationens egen `safe_error`. Sessionen blir `CANCELLED`/`expired_missing_status`, och talbegäran blir `failed` med sin `safe_error` kvar. Reservationerna ligger kvar. I sessionslagret släpps leasen i ett eget steg (`releaseWithoutJob`, `moving-speech-session.mjs:73`), med tre försök. Ett genomfört journalsläpp rapporteras därför aldrig som overifierat, och ett fel lämnar aldrig kvar en lease på 720 s utan att det loggas (`moving_speech_recovery_lease_unverified`). En session med jobb, en yngre session, en startad eller ohälsosam worker, ett jobb i kö eller pågående och en misslyckad health-läsning lämnas olösta som förut. Låset släpps vid nästa motorstart, för den löpande driftrundan anropar `reconcile` bara vid Off eller drain. Den parallella bankkontrollen flyttades till en egen PR.
