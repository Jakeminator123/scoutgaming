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

Hasharna måste matcha jobbets binding. Bara HTTPS mot samma värd och port som callback, utan redirects, komprimering eller proxy. Svaret är status 200 med exakt `Content-Length` eller `Transfer-Encoding: chunked` ([RFC 9112 §7.1](https://www.rfc-editor.org/rfc/rfc9112.html#section-7.1)); båda kräver exakt samma verifierade bytes, och motstridiga längder, andra kodningar, avbrutna eller för stora svar avvisas. Kvittot hämtas före arkivet, med 15 s I/O-gräns och 60 s totalt; högst 1 GiB arkiv och 128 KiB kvitto. Bytes hashkontrolleras före atomisk lagring under `/tmp/croupier-moving-banks`, varje cacheträff återverifieras och korrupta filer skrivs aldrig över automatiskt.

## Bank per dealer i spelmotorn

Spelmotorn läser `CROUPIER_MOVING_SPEECH_BANK_RECORDS`, ett JSON-objekt med dealer-ID som nyckel och bankens privata manifest som värde:

```json
{"dragan": {"provider": "vercel-blob", "pathname": "croupier/media/dealers/dragan/runtime/moving-bank/<uuid>/<sha256>.json", "contentType": "application/json", "size": 1045, "sha256": "<sha256>"}}
```

Varje manifest ligger under dealerns egen `croupier/media/dealers/<dealerId>/runtime/moving-bank/`, och bankens källor måste tillhöra samma dealer. Varje dealer har exakt en driftprofil i `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES` med `dealerId`, en egen endpoint och `bankHash` lika med bankarkivets SHA-256; alla använder samma image och `CROUPIER_MOVING_SPEECH_RELEASE_SHA256`. En ny dealer behöver alltså en egen endpoint med samma mall (min 0, max 1). Budgeten är per dealer (`<dealerId>-test-20261017`). Se [ENVIRONMENT-VARIABLES](../../docs/operations/ENVIRONMENT-VARIABLES.md#driftväljarens-api).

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

## Bakat talklipp (fil-operation)

Ett jobb med `op: "bake"` gör ett sparat talklipp i stället för en ström ([`bake.py`](bake.py)). Samma renderare och recept som strömmen (`Motor.utterance`, `engine.RENDER_ENVIRONMENT`); i bakprocessen byts bara de två sista stegen: munrutan behålls i full storlek i stället för 256 px-lappen, och den skrivs in i bankrutan i stället för att kodas som lapp. Allt utanför munmasken är bankens egna rutor.

```json
{
  "schemaVersion": 1, "op": "bake", "ttlSeconds": 600,
  "binding": {"schemaVersion": 1, "releaseSha256": "<64-hex>", "dealerId": "vera-v1", "workerAvatar": "vera-v1",
              "sourceSetSha256": "<64-hex>", "avatarSha256": "<64-hex>", "bankReceiptSha256": "<64-hex>", "requestId": "<opak>"},
  "karta": [["clip-<videoId>", 0, 23], ["clip-<videoId>", 22, 1], "…"],
  "audio": {"encoding": "s16le", "rate": 24000, "channels": 1, "sha256": "<64-hex>", "base64": "…"}
}
```

- **Talbasen** är kartan: rutor ur bankens egna tagningar (`clip-<videoId>` eller `vila`). Första och sista rutan måste vara bankens viloruta (`bake_edges_not_rest`), och längden måste vara exakt `(pcmBytes / 2 + 18000) // 1000` rutor (`frame_plan_length_mismatch`): inget kapas, loopas eller fryses. Renderaren rör inte de två första och den sista rutan, så klippet börjar och slutar exakt på vilorutan. En egen talbasvideo måste först in i banken (registrerad som klipp och banken omberedd); workern läppsynkar bara förberedda bankrutor.
- **Banken** läses bara ur `MOVING_BANK_STORE` (`<avatarSha256>.tar` och `<bankReceiptSha256>.json`, samma kontroll som strömmen); ingen `bankDownload` och ingen callback.
- **Svaret**: `{status:"complete", attestation:{...binding, jobId, pcmSha256, planSha256, frameCount}, video:{schemaVersion, frameCount, fps:24, width:1080, height:1920, videoTrackId:1, audioTrackId:2, audioSampleRate:48000, sha256, bytes, base64}}`. Video H.264 (CRF 16) som spår 1 och PCM:en som AAC 48 kHz mono spår 2, med renderarens 0,22 s före och resten av 0,53 s efter, exakt lika lång som videon. Klippet kontrolleras med ffprobe före svar; högst 10 MiB. Fel har fasta koder (`bake.FAILURE_CODES`).
- **Start**: serverless-handlern känner igen `op:"bake"`, stänger en kvarhållen strömmotor och kör bakningen i en egen process (dödas vid tidsgräns, högst 900 s). Utan RunPod-SDK: `python bake.py` läser `{id, input}` på stdin (högst 4 MiB) och skriver svaret på stdout.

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
- **Avbrott**: hämtning och uppladdning går i en tråd vars socket stängs (`shutdown`) när jobbets `ttlSeconds` eller ett avbrott slår till; tråden väntas in innan jobbets tillfälliga mapp tas bort, så inget skrivs eller skickas efter `moving_worker_timeout`.
- **Förberedelsen** kör byggarens `--pool --expected-receipt-sha256 --prepare-with vendor/` i en egen processgrupp (dödas vid tidsgräns och avbrott). Den nya banken ska ha status prepared, `visualApproval:false`, rätt `inputReceiptSha256` och arkivhash, och den passerar `verify_bank`, samma kontroll som talet och bakningen gör på varje jobb. Först därefter laddas arkivet och sist kvittot upp.
- **Svaret**: `{status:"complete", attestation:{...binding, jobId, avatarSha256, bankReceiptSha256, archiveBytes, receiptBytes, poolFrames}, uploads:{archive:{pathname,bytes}, receipt:{pathname,bytes}}, receipt:{sha256, bytes, base64}}`, utan adresser. Anroparen läser tillbaka båda filerna, jämför sha256 och storlek, kopierar dem till `croupier/media/dealers/<dealerId>/runtime/moving-bank/<uuid>/<sha256>.bin|.json` och skriver manifestet efter motorns `validateMovingBankArtifacts`. Först därefter blir den lokala banken med bankposten för `CROUPIER_MOVING_SPEECH_BANK_RECORDS` (`moving-bank-record.json`) synlig i ett enda namnbyte; miljön ändras inte. Misslyckas jobbet, svaret eller kontrollen innan manifestet finns raderas pool, arkiv och kvitto under `moving-bank-input/` och `moving-bank-prep/`; när manifestet finns raderas ingenting mer. Fel har fasta koder (`prep.FAILURE_CODES`).
- **Release** med `op:"prep"` (efter granskningsrättelserna 8 nov): `releaseSha256` `ff4c815129d8d1a72063da05a66a48bb31a6d159001aac6af97fc34e148e7da9` (`release.json`; `build-contract.json` ingår i den förseglade releasen och kan därför inte själv bära hashen).
- **Körtid**: endpointens 180 s gäller det rörliga talet. Anroparen ger bankjobbet en egen `policy.executionTimeout` (ttl + 120 s) i `/run`. Maud (120 rutor) tog ungefär en minut på en RTX 3060 lokalt; på RunPod är tiden inte uppmätt.
- **Prov**: `tests/test_prep.py` (kontrakt, adressomfång, tar-medlemmar, utdatakontroll, uppladdningsordning, routning) och anroparens `services/studio-worker/test/python/test_bank_runpod.py`, som kör hela kedjan genom `prep.run` med stubbad byggare och stubbat nät. De visar inte CUDA, MediaPipe på GPU, Blobs svar på presignerade PUT eller RunPods policy.

## Startformer och cache

`runtime` läser en JSON-rad `{id, input}` från stdin och avslutas efter ett jobb. `serverless` startar RunPod SDK 1.12.0 med asynkron handler och högst en aktiv admission. Endpointen konfigureras separat: min 0 och max 1 worker, 180 s execution timeout och avgränsad idle-policy. Bank- och modellhashning och kall uppvärmning sker före callbackanslutningen; avbrott, frånkoppling, långsam mottagare och timeout stoppar motorprocessen innan avbrottet kvitteras. Journalen slutför alltid sin reservation och kontrollerar providerjobbet även om workern försvinner.

`EngineCache` ger en exklusiv lease och högst en motorprocess, med nyckel bunden till release, dealer, profilrevision, bankarkiv, bankkvitto och source-set. Varje jobb verifierar fortfarande release, bank och modellhashar; en träff ersätter bara modellrekonstruktionen och provar 30-fps-grinden med en kort syntetisk plan. Återanvändning kräver normal `done`, alla kvittenser, stängd callback och processens generationsbundna `idle`; fel, avbrott eller ändrad identitet stoppar processen. En ny eller nedskalad container är kall.

## Diagnostik

`diagnostics.py` samlar ett fast, sanerat schema per jobb, i providerresultatets `diagnostics` och som stderr-händelsen `moving_worker_diagnostics`. Det innehåller inga URL:er, tokens, taltexter, PCM eller godtyckliga undantag; saknade värden är `null`. Faserna skiljer bankcache, verifiering, modellhashning, uppvärmning, callback, PCM, rendering, överföring, kvittensväntan och städning, samt GPU-namn, RSS och högsta VRAM. Fasvärden överlappar och summeras inte. Providerkö och webbläsarens ljud och bild mäts utanför workern.

MuseTalks MIT-licens följer med dess pinnade checkout. Emils privata snapshot saknar separat licensfil; se källkvittot före extern distribution.
