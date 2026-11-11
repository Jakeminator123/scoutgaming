# Gemensam rörlig talworker

Status: byggd och provad för Dragans rörliga tal; rörligt tal är av i produktionen (`CROUPIER_MOVING_SPEECH_ENABLED=0`). Spelmotorn tar en bank per dealer.

RunPod-worker som renderar tal under rörelse för hashbundna dealerbanker. Renderaren är Emils granskade `rorlig-9` med avgränsade protokollpatchar för rutantal och vilorutans identitet; `source.json` bevarar originalhasharna och beskriver avvikelserna. Modell-, blandnings- och kodningsreceptet är oförändrat. Workern innehåller ingen TTS, textmodell eller produktdatabas.

## Bygga och verifiera

Från denna katalog:

```sh
python -B -m unittest discover -s tests -v
python build.py --target runtime --tag croupier-moving-worker:local
python build.py --target serverless --tag croupier-moving-worker:serverless
```

Bygget använder pinnad Ubuntu-digest och snapshot, Python 3.12.3, låsta paket och SDK-tillägg samt MuseTalk-commit `0a89dec45a0192b824e3cf4daf96c239440c5ed8`. Modellfiler hämtas från fasta revisioner och avvisas vid avvikande storlek eller SHA-256. Ett hashbundet Ubuntu-CA-paket hämtas före HTTPS-apt; ingen TLS- eller signaturkontroll stängs av, och `apt-get update` avbryter vid varje hämtningsfel. Inga bankfilmer eller nycklar byggs in, och bygget gör aldrig push eller deploy. Samma image förbereder banker (`op:"prep"`, se nedan).

`release.json` binder runtimekällor, recept och låsfiler. Efter granskade ändringar: kör proven, `python seal_release.py` och kontrollera igen. Det är kodens releaseidentitet; kontrollplanet verifierar dessutom den driftsatta imagens digest. GPU-, spel- och bild/ljudkvitton krävs separat enligt `verificationRequirements` i `build-contract.json`; CPU-prov startar ingen GPU och verifierar ingen läppsynk.

## Privat publicering

`.github/workflows/moving-gpu-publish.yml` publicerar `ghcr.io/jakeminator123/moving-gpu-worker` vid manuell dispatch från `main` med exakt mål, granskad full commit-SHA och release-SHA. Lokala kontrakt och den byggda serverless-imagen provas före registry-inloggning; `packages:write` finns bara på publiceringsjobbet och `GITHUB_TOKEN` når aldrig Dockerbygget. Paketet måste vara privat, vilket kontrolleras igen efter push. Konfigurera RunPod med kvittots `@sha256:`-referens. Publicering skapar ingen endpoint och kör ingen GPU.

## Bank

Montera `/banks` read-only med `<avatarSha256>.tar` och `<bankReceiptSha256>.json` från den förberedda banken. Alla filer, källmanifest, ägare, karta och ansiktsmetadata kontrolleras innan Torch läser latentfilen. Alternativt tillför servern `bankDownload` i jobbinput:

```json
{
  "schemaVersion": 1,
  "archive": {"url": "https://approved-origin/bank/archive?cap=<one-use>", "sha256": "<avatarSha256>", "bytes": 594432000},
  "receipt": {"url": "https://approved-origin/bank/receipt?cap=<one-use>", "sha256": "<bankReceiptSha256>", "bytes": 1045}
}
```

Hasharna måste matcha jobbets binding. Bara HTTPS mot samma värd och port som callback, utan redirects, komprimering eller proxy. Svaret är status 200 med exakt `Content-Length` eller `Transfer-Encoding: chunked` ([RFC 9112 §7.1](https://www.rfc-editor.org/rfc/rfc9112.html#section-7.1)); båda kräver exakt samma verifierade bytes, och motstridiga längder, andra kodningar, avbrutna eller för stora svar avvisas. Kvittot hämtas före arkivet, med 15 s I/O-gräns och 180 s totalt (`DOWNLOAD_SECONDS`, 10 november 2026, förut 60 s, som fällde Mauds 342 MB-bank på 58 s från en avlägsen worker); jobbets egen `ttlSeconds` (högst 180 för en session) begränsar hela jobbet runt hämtningen. Motorns hämtbiljett lever sessionens återstående livstid, högst 480 s (`ttlMs` till `issue` i `moving-speech-bank-artifacts.mjs`, `lifetimeMs` i `moving-speech-limits.mjs`), alltså längre. Högst 1 GiB arkiv och 128 KiB kvitto. Bytes hashkontrolleras före atomisk lagring under `/tmp/croupier-moving-banks`, varje cacheträff återverifieras och korrupta filer skrivs aldrig över automatiskt.

## Bank per dealer i spelmotorn

Spelmotorn läser `CROUPIER_MOVING_SPEECH_BANK_RECORDS`, ett JSON-objekt med dealer-ID som nyckel och bankens privata manifest som värde:

```json
{"dragan": {"provider": "vercel-blob", "pathname": "croupier/media/dealers/dragan/runtime/moving-bank/<uuid>/<sha256>.json", "contentType": "application/json", "size": 1045, "sha256": "<sha256>"}}
```

Varje manifest ligger under dealerns egen `croupier/media/dealers/<dealerId>/runtime/moving-bank/`, och bankens källor måste tillhöra samma dealer. Varje dealer har exakt en driftprofil med en egen endpoint: dealerns rad i projektet (`dealers[].movingEndpoint`, utan release och bankhash) eller, för en dealer utan fältet, en profil i `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES` med `dealerId`, endpointen och `bankHash` lika med bankarkivets SHA-256 ([GPU-platsen i dealerns rad](../../docs/media/TAL-KALLOR.md#gpu-platsen-i-dealerns-rad)); alla använder samma image och `CROUPIER_MOVING_SPEECH_RELEASE_SHA256`. En ny dealer behöver alltså en egen endpoint med samma mall: [`endpoint.json`](endpoint.json) (GPU-pooler, EU-datacenter, tomgång, tidsgräns, skalning, flashboot, disk, portar och namnet på kontots registry-inloggning hos RunPod, aldrig dess id), som Studio-workerns jobb `talplats` skapar den ur med imagen för `release.json`, motorns adress och min 0, max 1. Mallen ingår inte i den förseglade releasen. Budgeten är per dealer (`<dealerId>-test-20261017`). Se [ENVIRONMENT-VARIABLES](../../docs/operations/ENVIRONMENT-VARIABLES.md#driftväljarens-api).

## Session och protokoll

Sätt `MOVING_CALLBACK_ORIGIN` till spelmotorns exakta HTTPS-origin. Jobbinput:

```json
{
  "schemaVersion": 1,
  "callbackUrl": "wss://approved-origin/lipsync-moving/<48-hex>?token=<64-hex>&avatar=dragan",
  "ttlSeconds": 180,
  "binding": {
    "schemaVersion": 1,
    "releaseSha256": "<64-hex>",
    "dealerId": "dragan",
    "workerAvatar": "dragan",
    "profileRevision": "<64-hex>",
    "sourceSetSha256": "<64-hex>",
    "avatarSha256": "<64-hex>",
    "bankReceiptSha256": "<64-hex>",
    "sessionId": "<owned-session>",
    "attemptId": "<reserved-attempt>",
    "nonce": "<64-random-hex>"
  }
}
```

Callbackadressen är en engångskapabilitet som aldrig loggas eller når webbläsaren. Workern skickar `pong` plus `attestation = {...binding, jobId}`. Servern jämför med ägare, profil, bank, fryst publicering, budgetreservation, accepterat jobb och verifierad image och svarar `{t:"bind", attestation}` med exakt samma objekt före start och PCM; fel bindning stoppar försöket. Därefter gäller start, PCM, end, lapp och done.

PCM är 24 kHz mono s16le. Antal planrutor är `(pcmBytes / 2 + 18000) // 1000` för jämnt byteantal, högst 600 (26000 byte ger 31 rutor, 64000 ger 50). En vilosekvens refererar alltid till ruta 0. `pong` annonserar `fps:24`, `ljud_fore_s:0.22`, `pad_after_s:0.53`, `del_rutor:12` och `chunk_ack:true`. Varje metadata/binär-par kräver `{t:"ack",id:<start.id>,del:<chunk.del>}` innan nästa skickas; saknad kvittens stoppar försöket inom 15 s, och `avbryt` fungerar även under kvittensväntan. Implicit loop eller fryst sista ruta accepteras inte, och minst 30 uppmätta rutor/s krävs.

`avbryt` i stället för `start` (11 november 2026: motorn avslutar så en förladdning eller ett svar som avbryts före första ljudet, `{"t":"avbryt"}` utan id; ett id godtas också, det finns ingen start att jämföra med) avslutar sessionen ordnat: motorn släpps som vid `avbryt` under ett svar, `done` med `aborted` (med id om `avbryt` hade ett) och utfallet `cancelled`. Förut var det `invalid_start` och ett misslyckat jobb. Motorn stänger kanalen direkt efter `avbryt` och läser inget mer, så en kvittens som inte längre når fram fäller inte ett ordnat avbrott (gäller alla `avbryt`); jobbets eget avbrott och tidsgräns gör det fortfarande.

## Bakat talklipp (fil-operation)

Ett jobb med `op: "bake"` gör ett sparat talklipp i stället för en ström ([`bake.py`](bake.py)). Samma renderare och recept som strömmen (`Motor.utterance`, `engine.RENDER_ENVIRONMENT`); i bakprocessen byts bara de två sista stegen: munrutan behålls i full storlek i stället för 256 px-lappen, och den skrivs in i bankrutan i stället för att kodas som lapp. Allt utanför munmasken är bankens egna rutor.

```json
{
  "schemaVersion": 1, "op": "bake", "ttlSeconds": 600,
  "binding": {"schemaVersion": 1, "releaseSha256": "<64-hex>", "dealerId": "vera-v1", "workerAvatar": "vera-v1",
              "sourceSetSha256": "<64-hex>", "avatarSha256": "<64-hex>", "bankReceiptSha256": "<64-hex>", "requestId": "<opak>"},
  "karta": [["clip-<videoId>", 0, 23], ["clip-<videoId>", 22, 1], "…"],
  "audio": {"encoding": "s16le", "rate": 24000, "channels": 1, "sha256": "<64-hex>", "base64": "…"},
  "bankDownload": {"schemaVersion": 1,
    "archive": {"url": "https://<store>.private.blob.vercel-storage.com/croupier/media/dealers/vera-v1/runtime/moving-bank/<uuid>/<avatarSha256>.bin?vercel-blob-delegation=…&vercel-blob-signature=…", "sha256": "<avatarSha256>", "bytes": "<manifest.archive.size>"},
    "receipt": {"url": "https://<store>.private.blob.vercel-storage.com/…/<bankReceiptSha256>.json?…&vercel-blob-signature=…", "sha256": "<bankReceiptSha256>", "bytes": "<manifest.receipt.size>"}}
}
```

- **Talbasen** är kartan: rutor ur bankens egna tagningar (`clip-<videoId>` eller `vila`). Första och sista rutan måste vara bankens viloruta (`bake_edges_not_rest`), och längden måste vara exakt `(pcmBytes / 2 + 18000) // 1000` rutor (`frame_plan_length_mismatch`): inget kapas, loopas eller fryses. Renderaren rör inte de två första och den sista rutan, så klippet börjar och slutar exakt på vilorutan. En egen talbasvideo måste först in i banken (registrerad som klipp och banken omberedd); workern läppsynkar bara förberedda bankrutor.
- **Banken** läses ur `MOVING_BANK_STORE` (`<avatarSha256>.tar` och `<bankReceiptSha256>.json`, Dealer Factorys monterade bank), eller, utan monterad bank (en bakning i molnet), ur jobbets valfria `bankDownload` (10 november 2026): en presignerad GET var för exakt bankens arkiv och kvitto i dealerns privata Blob, värd `<store>.private.blob.vercel-storage.com` port 443 med `vercel-blob-signature`, sökväg under `/croupier/media/dealers/<binding.dealerId>/runtime/moving-bank/` (samma mapp som motorns manifestkontroll godtar), `sha256` lika med bindingens `avatarSha256` respektive `bankReceiptSha256`, högst 1 GiB respektive 128 KiB. Hämtningen är sessionens (`bank_download.py`: kvitto före arkiv, samma ramning, cache och återverifiering) inom bakjobbets egen `ttlSeconds`, och därefter gör `verify_bank` samma fulla kontroll som för en monterad bank. Ingen callback och ingen nyckel.
- **Svaret**: `{status:"complete", attestation:{...binding, jobId, pcmSha256, planSha256, frameCount}, video:{schemaVersion, frameCount, fps:24, width:1080, height:1920, videoTrackId:1, audioTrackId:2, audioSampleRate:48000, sha256, bytes, base64}}`. Video H.264 (CRF 16) som spår 1 och PCM:en som AAC 48 kHz mono spår 2, med renderarens 0,22 s före och resten av 0,53 s efter, exakt lika lång som videon. Klippet kontrolleras med ffprobe före svar; högst 10 MiB. Fel har fasta koder (`bake.FAILURE_CODES`).
- **Start**: serverless-handlern känner igen `op:"bake"`, stänger en kvarhållen strömmotor och kör bakningen i en egen process (dödas vid tidsgräns, högst 900 s). En bakning på en dealers talendpoint kostar därför nästa replik en kallstart. Studio-workerns molnjobb (talbanken och replikerna) kör på dealerns egen GPU-plats, som Admin svarar med när jobbet körs; det finns ingen förvald endpoint, så en dealer utan plats får inget jobb kört. Utan RunPod-SDK: `python bake.py` läser `{id, input}` på stdin (högst 4 MiB) och skriver svaret på stdout.
- **Molnjobbet** (till exempel ett Render-jobb bakom en knapp i Admin): `binding` fylls ur dealerns bankmanifest (`releaseSha256` = workerns `release.json`, `workerAvatar` och `sourceSetSha256` ur `manifest.sourceSet`, `avatarSha256` = `manifest.archive.sha256`, `bankReceiptSha256` = `manifest.receipt.sha256`), `bankDownload` med `@vercel/blob` `issueSignedToken` + `presignUrl` (GET) för `manifest.archive.pathname` och `manifest.receipt.pathname` med `bytes` = `size`, giltiga minst `ttlSeconds`; `/run` med `policy.executionTimeout` ≥ ttl + nedladdning (som `op:"prep"`).

Anroparen är Dealer Factorys `cli.py speech-runpod` (en replik) och `cli.py speech-series` (alla repliker i talfacken för en dealer och ett språk, lokalt i Docker eller mot en endpoint; [`runpod_bake.py`](../studio-worker/dealer-factory/dealer_factory/runpod_bake.py), [`speech_series.py`](../studio-worker/dealer-factory/dealer_factory/speech_series.py)): ElevenLabs-ljud, talbas ur viloklippet (fram och tillbaka från vilorutan), jobbet, kontroll av svaret och `recordedSpeech`-deklarationen. Anroparen skriver om svarets behållare (stream copy, filmklocka 48 000): imagens ffmpeg avrundar ljudspårets längd så att Admins Mät speltid annars nekar klippet (`studio_media_timing_unsupported`, uppmätt på Veras `placebets` 6 nov); rutor, ljud och spår-ID är oförändrade, men SHA-256 i deklarationen gäller den omskrivna filen. CPU-proven (`tests/test_bake.py`, och anroparens prov i `services/studio-worker/test/python`) kör den riktiga `Motor.utterance` med stubbad modell; de visar inte läppsynk, GPU-tid eller RunPods storleksgränser.

## Bankförberedelse på GPU (op "prep")

Ett jobb med `op: "prep"` gör en dealers GPU-förberedda bank av CPU-poolen ([`prep.py`](prep.py)), i samma image som talet och bakningen. Byggaren är `prep/build-moving-speech-bank.py` och hjälparen `vendor/preprocessing_mp.py`, bytekopior av `tools/build-moving-speech-bank.py` och `services/moving-gpu-prep/sources/preprocessing_mp.py` (`prep-sources.lock.json`; proven jämför med originalen). MediaPipe-överlägget (`prep-wheels.lock`, `--no-deps` + `pip check`) och prep-modellerna (`prep-models.lock.json`, hämtas med `fetch_models.py <dir> prep-models.lock.json` vid bygget) är desamma som i den separata prep-imagen, som ligger kvar orörd för den lokala Docker-vägen.

```json
{
  "schemaVersion": 1, "op": "prep", "ttlSeconds": 900,
  "binding": {"schemaVersion": 1, "releaseSha256": "<64-hex>", "dealerId": "maud-v1", "workerAvatar": "maud-v1",
              "sourceSetSha256": "<64-hex>", "poolReceiptSha256": "<CPU-poolens bank-receipt.json>", "requestId": "<opak>"},
  "pool": {"url": "https://<store>.private.blob.vercel-storage.com/…?vercel-blob-delegation=…&vercel-blob-signature=…", "sha256": "<64-hex>", "bytes": 52428800},
  "upload": {"storeId": "<store>",
             "archive": {"url": "https://vercel.com/api/blob/?pathname=<exakt>&vercel-blob-allow-overwrite=false&vercel-blob-add-random-suffix=false&…", "pathname": "<exakt>", "contentType": "application/octet-stream"},
             "receipt": {"url": "…", "pathname": "<exakt>", "contentType": "application/json"}}
}
```

- **Kapabiliteter, ingen nyckel**: anroparen (Dealer Factory, `cli.py speech-bank --endpoint`) lägger poolen privat i Blob och gör med `@vercel/blob` `issueSignedToken` + `presignUrl` en GET för exakt poolen och en PUT för exakt arkivet och kvittot, giltiga ttl + 1 h. Workern godtar bara `*.private.blob.vercel-storage.com` för poolen och `vercel.com/api/blob/` med samma `pathname`, `allow-overwrite=false` och `add-random-suffix=false` för uppladdningen, under `croupier/media/dealers/<dealerId>/runtime/`; inga redirects eller proxy (`http.client`, standard-TLS). Poolen är högst 1 GiB, arkivet 1 GiB och kvittot 128 KiB. Varje PUT är ett enda anrop med `Content-Length` och `x-content-length` och skickas i block om 1 MiB: `@vercel/blob` 2.8.0 har ingen klientgräns för en enkel `put` (multipart där är parallellism och omförsök per del, inte ett storlekskrav; README:ns 4,5 MB gäller serveruppladdning genom en Vercel Function), och den signerade tokenens `maximumSizeInBytes` är 1 GiB. En presignerad PUT ger bara exakt ett namn, så multipart skulle kräva fler kapabiliteter.
- **Poolen** är en tar med exakt `bank-receipt.json` och `<avatar>/{pool.mp4,takes.json,sources.json}`, vanliga filer. Bytes hashkontrolleras före uppackning, kvittots sha256 ska vara `poolReceiptSha256`, och status, dealer, avatar och source-set ska stämma.
- **Uppladdningen** (11 november 2026): lagret svarar på en hel kropp först när det skrivit den, för ett arkiv på cirka 350 MB efter mer än 30 s, och 10–11 november föll två av tio bankbyggen med färdig bank på det (`bankUploadMs` 34,8 och 40,5 s, `moving_worker_timeout`). Svaret har nu en egen väntan på 180 s (`UPLOAD_ANSWER_SECONDS`; anslutning och varje skickat block har kvar 30 s). Inget svar, bruten anslutning eller lagrets 5xx/429 görs om med samma signerade adress, högst tre försök med 5 och 15 s paus (`UPLOAD_ATTEMPTS`, `UPLOAD_PAUSE_SECONDS`), allt inom jobbets `ttlSeconds`. Samma adress får användas igen: den är giltig ttl + 1 h och gäller exakt ett namn, och `@vercel/blob` gör själv om samma anrop upp till tio gånger. Nekar lagret efter ett sådant försök att skriva över (`allow-overwrite=false`), räknas arkivet som sparat av det tidigare försöket: namnet är nytt per jobb och bara jobbet har adressen, en enkel PUT sparas hel eller inte alls, och anroparen läser ändå tillbaka båda filerna och jämför sha256 och storlek innan någon bank finns (`moving-bank-blob.mjs finish`). Ett svar som inte känns igen är ett nej (`prep_upload_rejected`); inga svar alls ger `prep_upload_unanswered`. Kvittot laddas upp först när arkivet är sparat. Diagnostiken räknar försöken (`bankUploadAttempts`, 2 utan omförsök).
- **Avbrott**: hämtning och uppladdning går i en tråd vars socket stängs (`shutdown`) när jobbets `ttlSeconds` eller ett avbrott slår till, och pausen mellan försöken bryts; tråden väntas in innan jobbets tillfälliga mapp tas bort, så inget skrivs eller skickas efter `moving_worker_timeout`, och jobbets slut görs aldrig om.
- **Förberedelsen** kör byggarens `--pool --expected-receipt-sha256 --prepare-with vendor/` i en egen processgrupp (dödas vid tidsgräns och avbrott). Den nya banken ska ha status prepared, `visualApproval:false`, rätt `inputReceiptSha256` och arkivhash, och den passerar `verify_bank`, samma kontroll som talet och bakningen gör på varje jobb. Först därefter laddas arkivet och sist kvittot upp.
- **Svaret**: `{status:"complete", attestation:{...binding, jobId, avatarSha256, bankReceiptSha256, archiveBytes, receiptBytes, poolFrames}, uploads:{archive:{pathname,bytes}, receipt:{pathname,bytes}}, receipt:{sha256, bytes, base64}}`, utan adresser. Anroparen läser tillbaka båda filerna, jämför sha256 och storlek, kopierar dem till `croupier/media/dealers/<dealerId>/runtime/moving-bank/<uuid>/<sha256>.bin|.json` och skriver manifestet efter motorns `validateMovingBankArtifacts`. Först därefter blir den lokala banken med bankposten för `CROUPIER_MOVING_SPEECH_BANK_RECORDS` (`moving-bank-record.json`) synlig i ett enda namnbyte; miljön ändras inte. Misslyckas jobbet, svaret eller kontrollen innan manifestet finns raderas pool, arkiv och kvitto under `moving-bank-input/` och `moving-bank-prep/`; när manifestet finns raderas ingenting mer. Fel har fasta koder (`prep.FAILURE_CODES`).
- **Release**: `release.json` bär repots release (`build-contract.json` ingår i den förseglade releasen och kan därför inte själv bära hashen). Repots release är `8b1386c2cd4a3b5ff3edb3cece09c15cc0c88a9ed72614d84733d210d628e43c` (11 november: uppladdningen väntar på lagrets svar och försöker igen, `avbryt` före `start` är ett ordnat avslut), publicerad som image `@sha256:f4008bbf…` och utrullad 11 november 03:07–03:11Z. Förra releasen `747dad8352dbbba306738955dd0624c2735ada884f12434a201b76d8013121dd` (image `@sha256:e9bf4635…`, utrullad 10 november: varmt jobb utan omkontroller, avbrott behåller motorn, `bankDownload` för bakning) är återgångsvägen. Mellan merge och utrullning binder Bygg tal, molnbakningen och Dealer Factory repots release och nekas av den gamla imagen (`release_mismatch`); bygg ingen talbank då. En talbank är inte bunden till releasen som förberedde den (kvittot saknar release, `verify_bank` jämför bara bankens egna hashar och id:n), så Mauds och Veras banker gäller oförändrade.
- **Körtid**: endpointens 180 s gäller det rörliga talet. Anroparen ger bankjobbet en egen `policy.executionTimeout` (ttl + 120 s) i `/run`. Maud (120 rutor) tog ungefär en minut på en RTX 3060 lokalt; på RunPod är tiden inte uppmätt.
- **Prov**: `tests/test_prep.py` (kontrakt, adressomfång, tar-medlemmar, utdatakontroll, uppladdningsordning, svarsväntan och omförsök, routning) och anroparens `services/studio-worker/test/python/test_bank_runpod.py`, som kör hela kedjan genom `prep.run` med stubbad byggare och stubbat nät. De visar inte CUDA, MediaPipe på GPU, Blobs svar på presignerade PUT (inte heller hur lagrets nej till överskrivning är formulerat: koden godtar koden `already_exists` eller "already exists" i meddelandet, enligt rapporter om SDK:ns fel, inte uppmätt) eller RunPods policy.

## Startformer och cache

`runtime` läser en JSON-rad `{id, input}` från stdin och avslutas efter ett jobb. `serverless` startar RunPod SDK 1.12.0 med asynkron handler och högst en aktiv admission. Endpointen konfigureras separat: min 0 och max 1 worker, 180 s execution timeout och avgränsad idle-policy. Bank- och modellhashning och uppvärmning sker före callbackanslutningen. Inget stycke och inget `done` går ut efter ett avbrott förrän renderingen har stoppats. Journalen slutför alltid sin reservation och kontrollerar providerjobbet även om workern försvinner.

`EngineCache` ger en exklusiv lease och högst en motorprocess, med nyckel bunden till release, dealer, profilrevision, bankarkiv, bankkvitto och source-set. Från 10 november 2026 gäller för ett varmt jobb (samma nyckel, levande process):

- **Release** kontrolleras som förut på varje jobb (`verify_release`, ändrad release ger ny nyckel).
- **Bank och modeller (memo):** motorn startas bara efter att processen hashat bankens arkiv och kvitto, packat upp och hashat varje fil, kontrollerat källor och geometri och hashat modellfilerna, och den läser allt detta till minnet en gång (`Avatar` och `R.models()` i `vendor/motor.py`). Ett jobb med samma nyckel återanvänder därför den kontrollen och bankens tabell i stället för att hasha diskkopior som motorn aldrig läser igen (`bankVerify`/`modelsVerify` `memo`; förut 2,3 s modeller + 0,2 s cachearkiv + 0,5 s uppackning per jobb). Ny nyckel, död process eller motorfel tar bort motorn och memot tillsammans, och nästa jobb kontrollerar allt från början.
- **Uppvärmning:** direkt efter varje avslutat eller avbrutet jobb mäter motorn samma syntetiska tresekundersplan i bakgrunden. Nästa jobb återanvänder mätningen om den är högst 300 s gammal (`WARMUP_REUSE_SECONDS`) och minst 30 rutor/s, efter ett livstecken från samma process: en liten CUDA-operation med synkronisering och ett tomt uppdrag i kompositionspoolen (`engineProbeMs`, millisekunder). Annars mäts den igen före jobbet, som förut (cirka 1,5 s). Ett uteblivet livstecken är ett motorfel före `pong`: motorn stoppas, ingen bindning görs och inga rutor skickas. Detsamma gäller en GPU som hänger i stället för att fela: väntan på mätningen mellan jobben och på livstecknet har var sin gräns på 10 s (`READY_SECONDS` i `engine.py`; bara den första starten, som laddar modell och bank, begränsas enbart av jobbets tidsgräns), och över gränsen räknas motorn som död.
- **Avbrott behåller motorn:** `avbryt`, en callback som stängs eller tar för lång tid och protokollfel från spelet avbryter renderingen (stopphändelsen, som motorn själv läser vid nästa ruta och stycke), läser bort styckena som redan ligger i röret och väntar in renderingens GPU-tråd och kompositioner (högst 2 s i motorn, 3 s totalt, `ABORT_SECONDS`; spelet väntar 4 s innan det avbryter jobbet). Först därefter kvitteras avbrottet. Kommer motorns `done` samtidigt med spelets `avbryt` ligger det redan lästa meddelandet kvar åt avbrottet (`ProcessEngine._receive` släpper läsaren först när resultatet lästs), så avbrottet väntar inte på något som aldrig kommer. Sessionens PCM, plan, stycken och attestering följer med generationen; modellen och banken stannar kvar (`engineAfterJob` `kept`). Motorfel, ett avbrott som inte blir klart i tid, providerns avbrott och jobbets tidsgräns stoppar processen som förut, även när tidsgränsen slår till efter förberedelsen men innan callbacken öppnats. En förberedd motor vars callback nekas eller når sin egen `open_timeout` (15 s) före jobbets tidsgräns behålls. Återanvändning efter fullt svar kräver som förut normal `done`, alla kvittenser och stängd callback.

En ny eller nedskalad container är kall. Bakning och bankförberedelse stänger en kvarhållen motor.

## Diagnostik

`diagnostics.py` samlar ett fast, sanerat schema per jobb, i providerresultatets `diagnostics` och som stderr-händelsen `moving_worker_diagnostics`. Det innehåller inga URL:er, tokens, taltexter, PCM eller godtyckliga undantag; saknade värden är `null`. Faserna skiljer bankcache, verifiering, modellhashning, uppvärmning, callback, PCM, rendering, överföring, kvittensväntan och städning, samt GPU-namn, RSS och högsta VRAM. Fasvärden överlappar och summeras inte. Providerkö och webbläsarens ljud och bild mäts utanför workern. Tillagt 10 november 2026 (bakåtkompatibelt; motorn och driften läser inte schemat, bara RunPods `executionTime`/`delayTime`): `bankVerify` och `modelsVerify` (`verified`/`memo`; vid `memo` är `bankExtractVerifyMs`, `modelsVerifyMs` och bankcachens fält `null`), `warmupCheck` (`measured`/`reused`) med `warmupAgeMs` och `engineProbeMs`, `idleWarmupMs` (mätningen mellan jobben, inte på jobbets väg), `engineAbortMs` och `engineAfterJob` (`kept`/`stopped`).

MuseTalks MIT-licens följer med dess pinnade checkout. Emils privata snapshot saknar separat licensfil; se källkvittot före extern distribution.
