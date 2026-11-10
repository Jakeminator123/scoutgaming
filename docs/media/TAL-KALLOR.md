# Tal: en källa per sak

Sidan säger var varje del av dealerns tal bestäms, vilka kopior som finns och vad en ändring kräver. Hur talet fungerar och hur man felsöker det står i [Rörligt tal](RORLIGT-TAL-FELSOKNING.md). Läget just nu ger `node tools/tal-status.mjs`. Verktyget läser bara. Det jämför kopiorna med källan och skriver OK eller AVVIKER för varje sak. Talbudgeten per dealer ger `node tools/tal-budget.mjs`.

## Källan för varje sak

| Sak | Källan | Kopior i dag | Ändras så här | Kräver |
|---|---|---|---|---|
| Dealerns röst | `dealers[].speechProfile.voice` i projektet (Admin, Röst och persona) | Varje inspelad replik har en anteckning om vilken röst den gjordes med. Talkörarens förval `ELEVENLABS_VOICE_ID` gäller bara en dealer utan sparad röst | Spara i Admin | Rörligt tal följer direkt. Inspelade repliker måste göras om |
| Inspelade repliker | Mediaposterna i Neon och filerna i Blob, kopplade i talfacken (projektets rader). Texterna: `packages/presentation/contracts/recorded-line-texts.mjs` | Inga | Bygg tal i Admin (Röst och persona): spelbordets tio repliker och Smet slut (`nofunds`, sägs när budgeten för tal är slut, [Rörligt tal](RORLIGT-TAL-FELSOKNING.md#smet-slut-repliken-när-budgeten-är-slut)). Jobbet körs av Render-workern med rösten i talprofilen. Talköraren på en dator med GPU finns kvar men gör inte Smet slut | Tecken hos ElevenLabs och betald GPU-tid. Ingen build. Nya repliker når borden när dealern publiceras |
| Talbanken (läppsynk) | `dealers[].movingSpeech` i projektet, arkivet i Blob | Inga | Bygg talbank i Admin. Jobbet körs av Render-workern på RunPod | Betald GPU-tid. Ingen build och ingen deploy |
| Vilken endpoint en dealer har | `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES` på Render `croupier-v3` | Samma JSON i Vercel, där Admin läser den | Skrivs för hand på båda ställena | En motordeploy och en ny deploy i Vercel |
| Workerns release och image | `services/moving-gpu-worker/release.json` och `docs/operations/images.json` | Renders `CROUPIER_MOVING_SPEECH_IMAGE` och `CROUPIER_MOVING_SPEECH_RELEASE_SHA256`, profilernas `releaseDigest` (Render och Vercel), imagen på dealerns RunPod-endpoint och låset i Dealer Factory | Workflowen `moving-gpu-publish.yml` bygger imagen. Den startas för hand från `main`. Sedan förs den nya digesten in i varje kopia | En build bara när `services/moving-gpu-worker/` ändras |
| Driftläge (Av, Sparläge) | `moving_drift_control` i Neon, en rad per dealer | Inga | Admin, Taldrift | Inget |
| Dealerns talbudget (tak för rörligt tal) | Journalen i Neon: bindningarna och tilläggen per `<dealer>-test-20261017` | Inga | `node tools/tal-budget.mjs --raise <dealer> --to <usd>` visar tillägget och villkoren; med `--apply` skrivs det ([provbudgeten](TALKEDJA-RUNPOD.md#provbudgeten-reservation-och-avräkning)) | Ingen deploy. När det skrivs får ingen GPU-session vara öppen och dealerns worker ska vara stängd |
| Texten dealern säger | OpenClaw via Director (Render) | Inga | Admin, Roller | Inget |

## Behövs en build?

En build betyder här att GPU-workerns image byggs om. Den behövs bara när koden i `services/moving-gpu-worker/` ändras.

Den behövs inte för ett röstbyte, nya repliker, en ny talbank eller ändrad kod i motorn eller klienten. Klienten deployas av Vercel efter merge. Motorn deployas med `tools/render-deploy.mjs`.

## Var saker ligger på GitHub

- Produkten och GPU-workern ligger i `Jakeminator123/scoutgaming`. Imagen ligger i GHCR under samma konto (`ghcr.io/jakeminator123/moving-gpu-worker`) och är bokförd i [IMAGES](../operations/IMAGES.md).
- `Jakeminator123/dealer` och `Jakeminator123/scout-dealerlab` är fristående labb. De matar inte produktionen av sig själva.

## Det som inte hänger ihop i dag

Ur verktygets kontroller 10 november 2026:

- Mauds och Veras repliker som spelas saknar uppgift om vilken röst de gjordes med. Kontrollen räknar dem som avvikelser tills de görs om.
- Driftprofilerna står på två ställen, Render och Vercel, och skrivs för hand på båda.
- Workerns digest står på flera ställen: images.json, Render, profilerna, RunPod och Dealer Factory. Varje utrullning ändrar alla.
- En talbank för en dealer utan driftprofil byggs på workerns förval, som är Mauds endpoint. Medan en sådan talbank byggs kan Maud inte tala.
- Rösten i arga-clownens talprofil finns inte hos ElevenLabs.

Kör `node tools/tal-status.mjs` för läget just nu.

Saldo och konton: `node tools/saldo.mjs` (vilket RunPod- och ElevenLabs-konto varje nyckel tillhör, saldo, kvot och förbrukning; [ENV-FILES](../operations/ENV-FILES.md#prova-nycklarna-med-env-ping)).
