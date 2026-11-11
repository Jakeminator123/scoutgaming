# GPU-images i GitHub (GHCR)

Den här sidan bokför de färdigpackade program (Docker-images) som våra GPU-maskiner kör, och var de används. Tabellen nedan skrivs av ett verktyg och stämmer med datafilen [images.json](images.json).

## Vad det är

- **GHCR** (GitHub Container Registry) är GitHubs lager för Docker-images. En image är ett färdigpackat program med allt det behöver: Linux, Python, MuseTalk-modellen och vår kod. Vår är ungefär 8 GB nedpackad och 20 GB uppackad.
- **Varför den ligger där:** RunPod hämtar imagen från GHCR varje gång en GPU-maskin startar. Paketet `ghcr.io/jakeminator123/moving-gpu-worker` är privat; RunPod loggar in med en läsnyckel.
- **En image för alla dealers.** Det som skiljer dealers åt är talbanken i Blob (dealerns förberedda ansikte och munrutor), som workern hämtar när ett jobb börjar. En ny dealer kräver ingen ny image.
- Samma image gör strömmat rörligt tal i spelet, bakade talklipp och bankförberedelsen. Bankförberedelsen har dessutom en egen image som byggs ovanpå en äldre version (`services/moving-gpu-prep`).
- Varje publicering lägger till en ny version. De gamla ligger kvar tills någon raderar dem.

## Versionerna

<!-- image-inventory:start (genereras ur images.json av node tools/image-inventory.mjs --write; ändra inte för hand) -->
Mätt 2026-11-11: 6 versioner i GHCR, varav 5 i bruk, 40,8 GB sammanlagt (lager som versionerna delar räknas en gång).

| Version | Digest | Publicerad | Storlek | Status | Vad den är | Används av |
| --- | --- | --- | --- | --- | --- | --- |
| `1540392238` | `f4008bbf811d` | 2026-11-11 | 8,2 GB | i bruk | Produktionens image sedan 11 november 2026 (release 8b1386c2…): bankens uppladdning tål ett långsamt svar och görs om, avbryt före start är ett ordnat avslut. | `services/studio-worker/dealer-factory/dealer_factory/speech_series.py`; RunPod Jakob: endpoint 1pt07624s5iqfg (scoutgaming-moving-vera-v1); RunPod Jakob: endpoint bo8xu23swg5cmr (scoutgaming-moving-maud); RunPod Jakob: mall g6fxpfjog4 (scoutgaming-moving-maud); RunPod Jakob: mall u9s97qja8c (scoutgaming-moving-vera-v1) |
| `1537979105` | `e9bf463565cd` | 2026-11-10 | 8,2 GB | oanvänd | Förra produktionsimagen (release 747dad83…, 10 till 11 november 2026) och återgångsvägen sedan 11 november: varmt jobb utan omkontroller, motorn hålls vid liv vid avbrott, bake kan hämta banken. | – |
| `1526644668` | `268daf1aa037` | 2026-11-09 | 8,2 GB | i bruk | Förra produktionsimagen (release ff4c8151…, 9 till 10 november 2026) och återgångsvägen om den nya releasen måste backas. | RunPod Kevin: mall o0cw9jqfzx (scoutgaming-moving-maud); RunPod Kevin: mall pqack7vusq (scoutgaming-moving-vera-v1) |
| `1517022548` | `92b7562c35ab` | 2026-11-06 | 8,1 GB | i bruk | Förra workerimagen (release 0452…), före 9 november; kvar på kevin-v3- och fotoendpointsen. | RunPod Jakob: endpoint 7rc53e1qr8cefa (scoutgaming-moving-kevin-v3); RunPod Jakob: endpoint xdtgzndix4mcyb (scoutgaming-moving-photo-2b6f3f97bacb); RunPod Jakob: mall 5lnbc7d172 (scoutgaming-moving-photo-2b6f3f97bacb); RunPod Jakob: mall smtrv35r4l (scoutgaming-moving-kevin-v3); RunPod Kevin: endpoint 15pxc6kruz33wi (scoutgaming-moving-kevin-v3); RunPod Kevin: mall yrymssunb5 (scoutgaming-moving-kevin-v3) |
| `1473904119` | `da4b1dde2e33` | 2026-10-30 | 8,2 GB | i bruk | Bankförberedelsens image (services/moving-gpu-prep, byggd ovanpå 18 oktober-versionen); förberedde Veras talbank 6 november. | `services/studio-worker/dealer-factory/dealer_factory/speech_series.py` |
| `1405718867` | `eb5a6b4707ea` | 2026-10-18 | 8,1 GB | i bruk | Workerimage från 18 oktober; grunden som bankförberedelsens image byggs på, och kvar på Kevins paow-endpoint. | `services/moving-gpu-prep/Dockerfile`; `services/moving-gpu-prep/contracts.py`; `services/moving-gpu-prep/release.json`; RunPod Kevin: endpoint e5wtxltr3yjtuk (scoutgaming-moving-paow) |
| `1404603488` | `178c34594609` | 2026-10-18 | 8,1 GB | raderad 2026-11-10 | Äldre workerimage från 18 oktober (mellanversion), ersatt samma dag. | – |
| `1404343638` | `3ede7d24fd78` | 2026-10-18 | 8,1 GB | raderad 2026-11-10 | Äldre workerimage från 18 oktober (mellanversion), ersatt samma dag. | – |
| `1401501221` | `56b779142cad` | 2026-10-17 | 8,1 GB | raderad 2026-11-10 | Första publicerade workerimagen (17 oktober). | – |
<!-- image-inventory:end -->

*Används av:* en sökväg är en fil i koden som låser versionen, `RunPod Jakob`/`RunPod Kevin` en endpoint, mall eller podd på det kontot. Spelmotorns inställning `CROUPIER_MOVING_SPEECH_IMAGE` på Render (croupier-v3 och preview) läses inte av verktyget.

## När en ny version publiceras

1. Workflowet `moving-gpu-publish.yml` (eller `moving-gpu-prep-publish.yml` för bankförberedelsen) körs för hand i GitHub Actions från `main` ([workerns README](../../services/moving-gpu-worker/README.md#privat-publicering)). Det bygger, provar och lägger en ny version i GHCR.
2. Den nya digesten (`sha256:…`) sätts där den ska användas: RunPod-endpoints och mallar, Render (`CROUPIER_MOVING_SPEECH_IMAGE` och `_RELEASE_SHA256`) och i koden där den är låst.
3. Bokför: `node tools/image-inventory.mjs --live --write`, skriv vad versionen är till för under `role` i [images.json](images.json) och, för en talworkerversion, `releaseSha256`: releasen i `services/moving-gpu-worker/release.json` vid versionens `commit` (`git show <commit>:services/moving-gpu-worker/release.json`). Committa datafilen och den här sidan, gärna i samma PR som kodbytet.

**`releaseSha256` styr nya GPU-platser.** Jobbet som skapar en dealers endpoint ([`kinds/talplats.mjs`](../../services/studio-worker/kinds/talplats.mjs)) ger den den enda versionen som inte är raderad och vars `releaseSha256` är repots release; ingen eller två sådana versioner stoppar jobbet innan något skapas, och kontrollen nekar två versioner som inte är raderade med samma release. Fältet skrivs för hand och behålls av `--write`. Byts releasen i repot innan den nya versionen är bokförd stoppas nya platser, och referensens endpoint (Mauds) ska ha samma image innan jobbet skapar något.

Pre-commit och CI kör `node tools/image-inventory.mjs --check` (utan nät) när en fil som låser en image, datafilen, sidan eller verktyget ändras. Kontrollen nekar en commit där koden låser en version som inte är bokförd, där en bokförd fil inte längre låser sin version eller där tabellen inte stämmer. RunPod syns bara när någon kör `--live`.

## Radera en gammal version

1. Kör `node tools/image-inventory.mjs --live --write` och committa, så att versionen står som `oanvänd`.
2. `node tools/image-inventory.mjs --delete <version-id> …` visar vad som skulle raderas och hur mycket som frigörs (inget raderas). Verktyget vägrar om versionen är låst i koden, används av en endpoint, mall eller podd på något av RunPod-kontona, eller inte står som `oanvänd`.
3. Kontrollera för hand att Renders `CROUPIER_MOVING_SPEECH_IMAGE` inte pekar på versionen.
4. Lägg till `--apply` för att radera. Det kräver att gh-inloggningen har rätten `delete:packages`: `gh auth refresh -h github.com -s delete:packages`. Verktyget skriver om datafilen och sidan; committa dem.

En raderad version går inte att få tillbaka. Den kan byggas om från samma commit, men får då en ny digest.

## Kostnad

Inte kontrollerad. Privata paket räknas mot kontots lagringskvot för GitHub Packages, och det som går över kvoten kostar. Fakturan syns under GitHub → Settings → Billing and licensing; agenternas gh-inloggning kan inte läsa den.
