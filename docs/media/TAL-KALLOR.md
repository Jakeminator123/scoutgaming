# Tal: så får en dealer tal, och en källa per sak

Sidan säger hur en dealer får tal, var varje del av talet bestäms och vad en ändring kräver. Hur talet fungerar och felsöks står i [Rörligt tal](RORLIGT-TAL-FELSOKNING.md), läget och det som återstår i [NEXT-AGENT](../NEXT-AGENT.md). Jobben bakom knapparna beskrivs fält för fält i jobbmotorns guide: [Talbank](../../services/studio-worker/README.md#talbank), [Repliker](../../services/studio-worker/README.md#repliker) och [GPU-plats](../../services/studio-worker/README.md#gpu-plats).

Tre kommandon läser läget utan att ändra något: `node tools/tal-status.mjs [--dealer <id>]` (OK eller AVVIKER per sak), `node tools/tal-budget.mjs` (talbudgeten per dealer) och `node tools/saldo.mjs` (vilket RunPod- och ElevenLabs-konto varje nyckel tillhör, saldo och kvot; [ENV-FILES](../operations/ENV-FILES.md#prova-nycklarna-med-env-ping)).

## Två sorters tal och talbanken

**Inspelade repliker** är färdiga klipp med ljud och mun: tio fasta repliker per språk och "Smet slut". **Rörligt tal** är svaren i chatten och öppningsrepliken under given: texten kommer från OpenClaw via Director, rösten från ElevenLabs eller Cartesia, och dealerns GPU-plats hos RunPod ritar munnen över det klipp hon spelar just då. **Talbanken** är förberedelsen för båda: ansiktet i varje bildruta av vilan, skoövergångarna och givklippen, ett arkiv på cirka 350 MB i Blob.

| | Inspelade repliker | Rörligt tal | Talbanken |
|---|---|---|---|
| Görs | En gång, med Sätt upp tal eller Bygg tal | Vid varje fråga och vid rundans första insats | Med Sätt upp tal eller Bygg tal, och igen när klippen ändras |
| Kostar | Cirka 4 kr för alla, inget när de spelas | GPU-tid per svar (minst 0,05 USD) och varmhållning, cirka 1,10 USD i timmen medan bordet används | Cirka 10 kr tillsammans med replikerna |
| Tid | Spelas direkt | 6–15 s till ljud med varm worker, 50–120 s kallt | 10–20 minuter |
| Kräver | En röst från ElevenLabs, en talbank, publicering | Talbank, GPU-plats, påslagen talprofil, Sparläge, publicering | Vila och givklipp |

## Så får en dealer tal

Gäller en ny dealer, när hon är klar i Ny dealer (`/snabb`), och en som redan finns.

1. **Röst.** Admin › dealern › Röst och persona › Röst: välj en röst från ElevenLabs och tryck Spara rösten. Replikerna (svenska eller engelska) kräver ElevenLabs; en röst från Cartesia räcker bara för rörligt tal.
2. **Sätt upp tal** på kortet Tal, för en dealer utan GPU-plats: ett klick, cirka 10 kr och 40 minuter. `POST /admin-app/api/jobs/tal/<dealer>` med `{"omfang": "allt"}` ([`tal-route.mjs`](../../apps/admin/lib/tal-route.mjs)) köar i en transaktion `talplats` (dealerns egen endpoint, [nedan](#gpu-platsen-i-dealerns-rad)), `talbank` och `repliker`, vart och ett efter det förra. I `talbank` hämtar jobbmotorn klippen och mäter dem (steget klipp: 1080×1920, 24 bilder/s, högst 600 rutor), bygger CPU-poolen med `tools/build-moving-speech-bank.py`, och sedan förbereder dealerns endpoint banken (`op: "prep"`, med en kopia av samma skript i `services/moving-gpu-worker/prep/`). I `repliker` läser ElevenLabs de tio och Smet slut med dealerns röst, och samma endpoint bakar munnen (`op: "bake"`). Jobben frågar Admin om dealerns plats när de körs och använder aldrig en annan dealers. Faller ett steg säger kortet vilket, med en knapp som försöker igen därifrån. Knappen är avstängd med en rad om vad som saknas (`uppsattPlan` i [`talplats-route.mjs`](../../apps/admin/lib/talplats-route.mjs)): röst, vila eller givklipp, ägarens tak ("Fyra dealers har redan GPU-plats"), driftstyrningen, motorns adress eller förlagan. Klippens format prövas inte där, utan först i jobbet. En dealer som redan har en plats har i stället **Bygg tal**: Rörligt tal och repliker, eller Bara repliker (kräver en talbank som är på).
   Med `{"omfang": "allt", "klipp": "vila"}` (bara via API, inte knappen) byggs talbanken av bara vilan, utan givklipp och skoövergångar, för en dealer som bara talar över vilan med inspelade repliker; utan `klipp` krävs givklippen som förut.
3. **Påslaget.** När talbanken sparas slår Admin på talprofilen (bankens vila som referens) och, när motorn läst in banken inom någon minut, driftläget Sparläge ([`rorligt-tal.mjs`](../../apps/admin/lib/dealers/rorligt-tal.mjs)). **Regeln om Av:** bara ett driftläge som aldrig ställts slås på av sig självt; efter Stäng av gäller bara Slå på. Står Sparläge på en profil som inte längre är dealerns (Veras `vera` blev `vera-v1` i raden) skriver Slå på om läget.
4. **Publicera** dealerns spelbord. Replikerna hörs först då.

Raden **Rörligt tal** på kortet visar På, Av, Slås på …, Väntar på talbanken eller Dealern har ingen GPU-plats än, med Slå på eller Stäng av (samma adress med `{"rorligt": "pa" | "av"}`). **Ta bort GPU-plats** tar bort platsen ur raden (inte medan talet byggs); talbanken och replikerna finns kvar. En dealer med profil i miljövariabeln (Maud, Vera) går då tillbaka till den, med driftläget Av. Endpointen raderas bara enligt [regeln nedan](#ta-bort-gpu-plats); lämnas den kvar stannar nästa Sätt upp tal vid dealerns namn (`talplats_namn_finns`) tills den raderats för hand.

**Så ser du att det blev rätt:** `node tools/tal-status.mjs --dealer <id>` ger OK för röst, repliker, talbank ("en talbank som är på"), plats ("står i dealerns rad") och driftläge ("Sparläge: motorn tar emot tal"). Prova sedan talet (Röst och persona › Prova talet) och läs utfallet med `node tools/tal-logg.mjs --minutes 30 --dealer <id>`.

## GPU-platsen i dealerns rad

Fältet `dealers[].movingEndpoint` säger vilken endpoint som är dealerns: `endpointId`, `templateId` (eller `null`), `jobId` och `createdAtMs` ([kontraktet](../../packages/studio-registry/server/moving-speech-registration.mjs)). Det är serverägt som talbanken: Admins klient kan inte skriva det, och det publiceras aldrig. Endpointen heter `scoutgaming-moving-<dealer>` på Jakobs RunPod-konto, med förlagans GPU-typer och europeiska datacenter, 0 workers i vila (1 medan bordet hålls varmt) och högst 1.

- **Raden gäller före miljövariabeln, och hel.** En dealer med fältet använder bara raden, aldrig sin profil i `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES`. En rad som inte går att använda (oläslig, en annan dealers endpoint, över taket) ger ingen profil alls. Samma läsare i motorn, Admin och `tal-status` ([`moving-speech-endpoints.mjs`](../../packages/presentation/server/moving-speech-endpoints.mjs)).
- **Ingen release i raden.** Motorn kräver sin egen release (`CROUPIER_MOVING_SPEECH_RELEASE_SHA256`) och kontrollerar endpointens image vid varje läsning; Admin ger radens profil releasen i `services/moving-gpu-worker/release.json`. Skiljer de sig nekas Sparläge (`tal-status` jämför dem). En ny workerrelease ändrar ingen rad.
- **Taken.** Motorns tak är åtta dealers med plats, rader och variabelns profiler sammanlagt (`MOVING_DRIFT_MAX_PROFILES`); driftraden i Neon har ett fack per dealer under samma tak. Ägarens tak (Jakobs beslut 11 november 2026) är fyra (`TALPLATS_MAX_DEALERS`), prövat bara av kön: rader, variabelns profiler och dealers med ett köat eller körande `talplats`-jobb.
- **Kön och skrivvägen.** `talplats` köas (Sätt upp tal, eller `POST /admin-app/api/jobs/talplats/<dealer>`) för en dealer utan fältet när inget annat taljobb för henne och inget annat `talplats`-jobb i miljön pågår. Dealerns endpoint i variabeln tas över; annars skapas en kopia av Mauds (`TALPLATS_REFERENCE_DEALER`). `GET` på samma adress ger kortets läge. Jobbet lämnar platsen till `POST /admin-app/api/jobs/<id>/talplats`, där Admin nekar en annan dealers endpoint, ett byte av dealerns endpoint och en plats över motorns tak.
- <a id="ta-bort-gpu-plats"></a>**Ta bort GPU-plats** raderar endpointen hos RunPod bara när (`talplatsRemoval`) radens `jobId` pekar på ett lyckat `talplats`-jobb för dealern som självt skapade just den endpointen (stegen `skapa` och `skapad.<endpointId>`), ingen profil i variabeln och ingen annan dealers rad har den, och den inte är förlagan eller skyddad (`STUDIO_TALPLATS_SKYDDADE`: `bo8xu23swg5cmr` Maud, `1pt07624s5iqfg` Vera, `xdtgzndix4mcyb`, `7rc53e1qr8cefa`). Workern väntar 90 s så att motorn stängt dealerns bana och raderar först när endpointen är tom; annars faller jobbet (`talplats_radering_upptagen`) och endpointen står kvar. En endpoint som raderas under en öppen GPU-session stoppar allt rörligt tal i miljön. Dealerns fack i driftraden tas inte bort.
- **Motorn** läser raden med projektet var 30:e sekund (`moving-speech-registry.mjs`): en ny plats ger en bana utan omstart, ett byte stänger den gamla. Loggen: `moving_speech_endpoint_differs` (raden och variabeln säger olika; raden gäller) och `moving_speech_endpoint_rejected` (raden används inte, med orsak).
- **Variabeln får vara tom** (`[]`) när alla dealers har sin plats i raden, men den ska finnas och `CROUPIER_STUDIO_MOVING_DRIFT_API` vara `1`; annars läser motorn inga rader.

## Dealerna i dag

Jakobs besked 11 november 2026: inga fler dealers kopplas in nu; Maud, Vera och Blankurius räcker, och Blankurius publiceras inte utan hans ord. Samma dag satte han ändå upp Pamela (Dealer V2.0) med talet Av. Alla utom Pamela har klipp nog för en full talbank (38: vilan, två skoövergångar och 35 givklipp); Pamelas bank är byggd på bara vilan. Läget just nu ger `tal-status`.

| Dealer | Inspelade repliker | Rörligt tal | Saknas |
|---|---|---|---|
| Maud (`maud`) | 10 med hennes röst | Talbank, plats `bo8xu23swg5cmr` i raden, Sparläge | Smet slut (Bygg tal, Bara repliker) |
| Vera (`vera-v1`) | 10 med hennes röst | Talbank, plats `1pt07624s5iqfg` i raden, Sparläge | Smet slut |
| Blankurius (`blankurius`) | 11 med hennes röst, Smet slut inräknad, inte publicerade | Talbank, plats `aitw3igocyrcf4` skapad av `talplats`, Sparläge | Publicering. Öppningsrepliken avbryts i klienten 1,2 s efter givens start, troligen för att bordets `goodluck` är tyst tills hon publicerats med replikerna |
| `kevin-v3`, `photo-2b6f3f97bacb` | Gamla, ingen spelas | Ingen talbank. Endpoints med deras namn finns utanför produktionen: `7rc53e1qr8cefa` (Jakobs beslut) och `xdtgzndix4mcyb` (ett labbs, rörs aldrig) | Sätt upp tal stannar vid namnet |
| Pamela (`pamela-v2`) | 11 med rösten Lily, inte publicerade | Talbank av bara vilan, plats `52zzvr5p1nbi6h` (plats 4 av 4), **Av**: hon svarar bara i text | Publicering (Jakobs ja). Rörligt tal ska förbli Av |
| `robot`, `astrid-6`, `arga-clownen` | Inga | Inget | Sätt upp tal (inte nu). `astrid-6` behöver en röst från ElevenLabs; Arga Clownens sparade röst finns inte där |

## Vilka klipp talet ligger över

- **Svar i chatten:** över vilan, så många varv som svaret behöver (`moving-speech-idle-plan.mjs`). Svaret börjar när ingen giv spelas eller väntar; börjar en giv mitt i ett svar landar korten utan film.
- **Öppningsrepliken:** över rundans första giv vid delat bord (rörelsen mot skon, givklippen och dealerns dolda kort, `moving-speech-deal-plan.mjs`), och över frågarens första giv vid solobordet.
- **Inspelade repliker:** bakade över vilan, fram och tillbaka så länge repliken räcker (`services/studio-worker/lib/talbas.mjs`).

Talet ligger **inte** över reaktionsklipp, gester, kort efter den första given, dealerns vändning och dragningar, blandning eller andra repliker. Mer kräver klippen i talbanken (`talbank-sources.mjs`, högst 128 klipp och 1 GiB), en plan i motorn per sorts klipp och att bordet låter talet gå över dem.

## Källan för varje sak

| Sak | Källan | Kopior | Ändras så här | Kräver |
|---|---|---|---|---|
| Röst | `dealers[].speechProfile.voice` (Admin, Röst och persona) | Anteckningen på varje inspelad replik | Spara rösten | Rörligt tal följer direkt; replikerna görs om med Bygg tal |
| Inspelade repliker | Mediaposterna i Neon och filerna i Blob, standard i talfacken. Texterna: `packages/presentation/contracts/recorded-line-texts.mjs` | Inga | Sätt upp tal eller Bygg tal (talfacket `nofunds` är Smet slut). Talköraren på en dator med GPU ([Tal](../../services/studio-worker/README.md#tal)) finns kvar men gör inte Smet slut | Tecken hos ElevenLabs och GPU-tid; publicering |
| Talbanken | `dealers[].movingSpeech` och arkivet i Blob ([talbanken i projektet](RORLIGT-TAL-FELSOKNING.md#talbanken-i-projektet)) | `CROUPIER_MOVING_SPEECH_BANK_RECORDS` på Render är `{}` | Sätt upp tal eller Bygg tal | GPU-tid; ingen deploy |
| GPU-platsen | `dealers[].movingEndpoint`; för en dealer utan fältet `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES` på Render `croupier-v3` | Variabeln: samma JSON i Vercel, där Admin läser den | Raden: `talplats` och Ta bort GPU-plats. Variabeln: för hand på båda ställena | Raden: inget (motorn läser inom 30 s). Variabeln: motordeploy och ny Vercel-deploy |
| Workerns release och image | `services/moving-gpu-worker/release.json` och `docs/operations/images.json` ([IMAGES](../operations/IMAGES.md)) | Renders `CROUPIER_MOVING_SPEECH_IMAGE` och `_RELEASE_SHA256`, `releaseDigest` i variabelns profiler, imagen på varje endpoint, Dealer Factorys lås | `moving-gpu-publish.yml` (för hand från `main`) bygger imagen; digesten förs in i varje kopia för hand | En build bara när `services/moving-gpu-worker/` ändras |
| Talprofilen påslagen | `dealers[].speechProfile.state` och referensen | Inga | Av sig själv efter talbanken, eller Slå på | Att motorn tjänar talbanken |
| Driftläget (Av, Sparläge) | `moving_drift_control` i Neon: en rad per miljö med ett fack per dealer | Inga | Av sig självt efter talbanken (bara om aldrig ställt), Slå på och Stäng av | Att motorn läst in talbanken |
| Talbudgeten | Journalen i Neon: `<dealer>-test-20261017` och dess tillägg | Inga | `node tools/tal-budget.mjs --raise <dealer> --to <usd>`, med `--apply` ([talbudgeten](RORLIGT-TAL-FELSOKNING.md#talbudgeten-reservation-och-avräkning)) | Ingen GPU-session öppen och dealerns worker stängd |
| Texten dealern säger | OpenClaw via Director (Render) | Inga | Admin, Roller | Inget |

## Behövs en build?

En build betyder att GPU-workerns image byggs om, och den behövs bara när `services/moving-gpu-worker/` ändras: inte för ett röstbyte, nya repliker, en ny talbank eller ändrad kod i motorn eller klienten. Klienten deployas av Vercel efter merge, motorn med `tools/render-deploy.mjs`. Produkten, workern och imagen (`ghcr.io/jakeminator123/moving-gpu-worker`) hör till `Jakeminator123/scoutgaming`; `Jakeminator123/dealer` och `Jakeminator123/scout-dealerlab` är fristående labb som inte matar produktionen.

## Det som inte hänger ihop i dag

- Maud och Vera har sin plats både i raden och i miljövariabeln (samma endpoint, Render och Vercel). Raden gäller; variabeln kan bli `[]` när deras profiler tagits bort.
- En ny plats kopierar Mauds endpoint; det finns ingen fristående mall.
- Blankurius plats skapades innan jobbet bokförde `skapad.<id>`: Ta bort GPU-plats lämnar hennes endpoint hos RunPod.
- Workerns digest står på flera ställen, och utrullningen av en ny image görs för hand.
- Driftraden i Neon behåller ett fack för varje dealer som haft plats; inget tar bort ett fack, så efter åtta olika dealers tar den inga fler.
- Journalen tillåter en GPU-session åt gången i hela miljön (`postgres-speech-journal.mjs`): medan en dealer talar får en annan dealers svar bara text.
- Stillbildstalet (`services/game/speech/generated/`) finns kvar i koden utan endpoint, och env-vägen för talbanker finns kvar bredvid projektets talbanker.
- RunPod pensionerar REST v1 15 november 2026; motorn använder v2 och v1 är bara en reserv (`CROUPIER_MOVING_SPEECH_RUNPOD_API=v1`, inte satt). `tal-status`, `saldo` och `env-ping` läser RunPod med GraphQL, som pensioneras tidigt 2027.
