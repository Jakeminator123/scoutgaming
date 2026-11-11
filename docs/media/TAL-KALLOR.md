# Tal: en källa per sak

Sidan säger hur en dealer får tal, var varje del av talet bestäms, vilka kopior som finns och vad en ändring kräver. Hur talet fungerar och hur man felsöker det står i [Rörligt tal](RORLIGT-TAL-FELSOKNING.md). Läget just nu ger `node tools/tal-status.mjs`. Verktyget läser bara. Det jämför kopiorna med källan och skriver OK eller AVVIKER för varje sak. Talbudgeten per dealer ger `node tools/tal-budget.mjs`.

## Två sorters tal och talbanken

Dealern talar på två sätt. **Inspelade repliker** är färdiga klipp där ljudet och munnen redan är inbakade: tio fasta repliker per dealer och "Smet slut". **Rörligt tal** är svaren i chatten och öppningsrepliken under given: texten kommer från språkmodellen, rösten från ElevenLabs, och GPU:n på RunPod ritar munnen över det klipp dealern spelar just då.

**Talbanken** är dealerns förberedelse för båda: ansiktet i varje bildruta av vilan, skoövergångarna och givklippen. Rörligt tal behöver den varje gång, och replikerna bakas på den när de görs.

| | Inspelade repliker | Rörligt tal | Talbanken |
|---|---|---|---|
| Vad det är | Ett färdigt klipp med ljud och mun | Ett svar som sägs i stunden, med munnen över dealerns klipp | Ansiktsdata per bildruta för dealerns klipp, ett arkiv på cirka 350 MB i Blob |
| När det görs | En gång, med Bygg tal | Vid varje fråga och vid rundans första insats | En gång, med Bygg tal, och igen när klippen ändras |
| Vad det kostar | Ungefär 4 kr för alla när de görs (tecken hos ElevenLabs och cirka 60 s GPU per replik). Inget när de spelas | GPU-tid per svar (minst 0,05 USD) och varmhållning, cirka 1,2 USD i timmen per dealer medan bordet används | Ungefär 10 kr tillsammans med replikerna |
| Hur snabbt | Spelas direkt | 6–15 s från fråga till ljud med varm worker, 50–120 s kallt (mätt 10–11 november 2026) | Bygget tar 9–19 minuter (mätt 9–11 november 2026) |
| Vad det kräver | En röst från ElevenLabs i talprofilen, en talbank, publicering | Talbank, egen GPU-plats (endpoint), påslagen talprofil, driftläget Sparläge, publicering | Publicerad vila och givklipp |

## Så får en dealer tal

Gäller en dealer som redan finns och en ny dealer på samma sätt. En ny dealer görs först klar i Ny dealer (`/snabb`) och publiceras med sin vila och sina givklipp; sedan följer den samma steg.

**Inspelade repliker** (det knappen klarar själv, utom rösten och publiceringen):

1. **Röst.** Admin › dealern › Röst och persona › Röst: välj en röst från ElevenLabs och tryck Spara rösten. Bygg tal nekar en röst från Cartesia. En röst som inte finns hos ElevenLabs ger inga repliker: jobbet stannar vid den första. Replikerna finns på svenska och engelska.
2. **Klipp.** Dealern behöver en vila och givklipp, 1080×1920, 24 bilder/s och högst 600 rutor per klipp; skoövergångarna tas med när de finns. Servern väljer klippen själv (`apps/admin/lib/dealers/talbank-sources.mjs`). Kortet Tal visar hur många klipp banken får, eller vad som saknas.
3. **Bygg tal.** Kortet Tal › Bygg tal › Rörligt tal och repliker. Jobbmotorn bygger talbanken på RunPod (`services/studio-worker/kinds/talbank.mjs`), sparar den i dealerns rad i projektet och bakar sedan replikerna med dealerns röst (`kinds/repliker.mjs`). Replikerna blir standard i talfacken. Bara repliker går först när dealern har en talbank. Ett bygge per dealer åt gången.
4. **Publicera.** Spara och publicera dealerns spelbord. Replikerna hörs först då.

**Rörligt tal** kräver dessutom fyra steg. Steg 5 och 6 är ett jobb, Skapa GPU-plats, som körs före Bygg tal: annars byggs banken på Mauds endpoint, och medan det pågår kan Maud inte tala. Knappen på kortet Tal kommer i nästa steg; till dess köas jobbet med Admins väg nedan. Steg 7 och 8 sker av sig självt efter Bygg tal (`apps/admin/lib/dealers/rorligt-tal.mjs`).

5. **Endpoint.** En egen serverless-endpoint för dealern på Jakobs RunPod-konto, `scoutgaming-moving-<dealer>`. Jobbet `talplats` ([`kinds/talplats.mjs`](../../services/studio-worker/kinds/talplats.mjs)) skapar den som en kopia av Mauds endpoint (GPU-pooler, datacenter i EU, disk, registerinloggningen för GHCR, flashboot, skalning, tidsgräns och tomgång) med 0 workers i vila och högst 1, produktionens image (den enda versionen i [`images.json`](../operations/images.json) som är bokförd för repots release i `services/moving-gpu-worker/release.json`) och motorns adress (`CROUPIER_BACKEND_ORIGIN` i Admin) i `MOVING_CALLBACK_ORIGIN`. Finns redan en endpoint med namnet (också med ett tillägg som ` -fb`) faller jobbet innan något skapas, med texten "Det finns redan en GPU-plats med dealerns namn som inte hör till raden (<id>); ledaren får avgöra" i `lastError`, och rör den inte: den tas inte över, ändras inte och raderas inte. Så är det i dag för `kevin-v3` (`7rc53e1qr8cefa`) och `photo-2b6f3f97bacb` (`xdtgzndix4mcyb`, ett labbs, får aldrig raderas). Har dealern redan en endpoint i miljövariabeln (Maud, Vera) skapas inget: den endpointen tas över. Jobbet läser tillbaka konfigurationen, workerlistan och hälsan och lämnar bara en endpoint som uppfyller det motorn kräver. Att skapa den kostar inget; GPU-tid betalas först när ett jobb körs på den. Kontots kvot på workers sätter ett tak till; den går inte att läsa i RunPods API, och RunPod nekar då skapandet, och felet står i jobbets `lastError` (som `GET` nedan visar).
6. **GPU-platsen.** Motorn och Admin behöver veta vilken endpoint som är dealerns. Den står på ett av två ställen ([GPU-platsen i dealerns rad](#gpu-platsen-i-dealerns-rad)):
   - **I dealerns rad i projektet** (`dealers[].movingEndpoint`). Jobbet lämnar endpointen dit genom Admins mottagning. Det kräver ingen deploy: motorn läser raden inom 30 sekunder och Admin vid varje anrop.
   - **I miljövariabeln** `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES` (reserven): en rad med dealerns id, endpointen, workerns release och `"bankHash":"document"`, skriven för hand på Render `croupier-v3` (startar en deploy) och i Vercel `scoutgaming` (gäller efter nästa deploy).

   Utan plats har dealern inget rörligt tal, även med en talbank. Ägarens tak är fyra dealers med plats (Maud och Vera inräknade); motorns eget tak är åtta.

   **Köa jobbet:** `POST /admin-app/api/jobs/talplats/<dealer>` med Admin-sessionen, utan kropp (samma behörighet som Bygg tal), till exempel från webbläsarens konsol i Admin: `await (await fetch('/admin-app/api/jobs/talplats/<dealer>', {method: 'POST'})).json()`. Svaret är `202` med jobbet och `mode` (`skapa` eller `overta`) och, när ett övertagande byter driftprofilens namn (Vera), en mening i `notice` (som också `GET` ger före köningen), eller en mening som säger varför inte: dealern har redan en plats i raden, taket är nått, förlagan (Mauds plats) saknas, driftstyrningen eller motorns adress saknas, dealerns tal byggs, eller en annan dealers plats skapas just nu (en åt gången i miljön). `GET` på samma adress ger läget för kortet Tal: `saknas`, `variabel`, `skapas`, `klar` eller `misslyckades`, med platsen och senaste jobbet.
7. **Talprofilen påslagen.** Motorn talar bara när dealerns talprofil är påslagen med en rörlig referens i talbanken (`services/game/speech/dealer-speech-runtime.mjs`). När talbanken sparas för en dealer med GPU-plats slår Admin på talprofilen med bankens vila som referens, med samma spärrar som en sparning av projektet: rösten finns, vilan går att tala över (grön) och motorn tjänar banken. Kortet Tal säger vad som saknas.
8. **Driftläge.** En ny dealer står på Av, som nekar allt tal. Sparläge sätts av sig självt när motorn har läst in talbanken, inom någon minut; till dess står det "Slås på …" på kortet Tal, och kortet tar steget så snart det går. **Regeln om Av:** bara ett driftläge som aldrig har ställts slås på av sig självt. Har någon tryckt Stäng av, eller ställt Av med `POST /admin-app/api/admin/moving-drift`, slås talet bara på med Slå på. En dealer som redan talar behåller talet när en ny talbank byggs.

Raden **Rörligt tal** på kortet Tal visar läget: På, Av, Slås på …, Väntar på talbanken eller Dealern har ingen GPU-plats än (varken i raden eller i miljövariabeln). Knappen Slå på eller Stäng av använder `GET` och `POST /admin-app/api/jobs/tal/<dealer>` med `{"rorligt": "pa" | "av"}`. En dealer utan GPU-plats rörs inte: Bygg tal bygger banken och replikerna som förut.

Talbudgeten (13,20 USD) skapas av sig själv första gången dealern talar och höjs med `node tools/tal-budget.mjs`.

| Sak | Görs av | Var det står |
|---|---|---|
| Talbankens klipp, bygget och sparningen i projektet | Bygg tal | `dealers[].movingSpeech` i projektet, arkivet i Blob |
| Replikerna med dealerns röst och standard i talfacken | Bygg tal | Mediaposterna i Neon och filerna i Blob |
| Rösten | För hand, Spara rösten | `dealers[].speechProfile.voice` |
| Publiceringen | För hand, Spara och publicera | Spelbordets paket |
| Endpointen | Jobbet `talplats` (Skapa GPU-plats), som kopia av Mauds; Maud och Vera behåller sina | RunPod, Jakobs konto, `scoutgaming-moving-<dealer>` |
| GPU-platsen (vilken endpoint som är dealerns) | Jobbet `talplats` genom Admins mottagning; reserven för hand | `dealers[].movingEndpoint` i projektet; reserven `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES` på Render och i Vercel |
| Ägarens tak, fyra dealers med plats | Kön för jobbet | `TALPLATS_MAX_DEALERS` i `apps/admin/lib/talplats-route.mjs` |
| Imagen för en ny endpoint | Bokföringen av workerns images | `releaseSha256` på versionen i `docs/operations/images.json` |
| Talprofilen påslagen | Bygg tal (när banken sparas), annars Slå på | `dealers[].speechProfile.state` och referensen |
| Driftläget | Av sig självt när motorn läst in banken; Slå på och Stäng av | `moving_drift_control` i Neon |

**Så ser du att det blev rätt:** `node tools/tal-status.mjs --dealer <id>` ska ge OK för rösten, "Alla 10 repliker som spelas är gjorda med talprofilens röst", "Har driftprofil … och en talbank som är på" och "Sparläge: motorn tar emot tal". Raden om platsen säger var den står: "GPU-platsen står i dealerns rad" (OK) eller "bara i miljövariabeln" (upplysning); en rad och en variabel med olika endpoints är AVVIKER. Prova sedan talet på dealerns sida (Röst och persona › Prova talet) och läs utfallet med `node tools/tal-logg.mjs --minutes 30 --dealer <id>`.

## GPU-platsen i dealerns rad

Fältet `dealers[].movingEndpoint` i projektet säger vilken endpoint som är dealerns: `endpointId`, `templateId` (mallen hos RunPod, eller `null`), `jobId` (jobbet som lämnade den) och `createdAtMs` ([kontraktet](../../packages/studio-registry/server/moving-speech-registration.mjs)). Det är serverägt som talbanken: Admins klient kan inte lägga till, ändra eller ta bort det, och det publiceras aldrig.

- **Ingen release och ingen talbank i raden.** Motorn kräver sin egen release (`CROUPIER_MOVING_SPEECH_RELEASE_SHA256`) och kontrollerar att endpointen kör motorns image varje gång den läser endpointen. Talbanken läses ur `dealers[].movingSpeech`. En ny workerrelease ändrar därför ingen rad.
- **Raden gäller före miljövariabeln, och den gäller hel.** En dealer med fältet använder bara raden: dealerns rad i `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES` läses inte, och inget blandas ihop fält för fält. En rad som inte går att använda (går inte att tolka, pekar på en annan dealers endpoint eller ligger över taket) ger dealern ingen profil alls; variabeln är ingen reserv för den. Variabeln gäller bara en dealer utan fältet. En dealer kan därför aldrig ha två endpoints ([läsaren](../../packages/presentation/server/moving-speech-endpoints.mjs), samma kod i motorn, Admin och `tal-status`).
- **Taken.** Motorns tak är åtta dealers med plats, rader och variabelns profiler sammanlagt: `MOVING_DRIFT_MAX_PROFILES` i `packages/presentation/contracts/moving-drift/moving-drift.mjs`, och driftraden i Neon har ett fack per dealer under samma tal. Ägarens tak (Jakob 11 november 2026) är fyra: `TALPLATS_MAX_DEALERS` i [`talplats-route.mjs`](../../apps/admin/lib/talplats-route.mjs), som bara kön prövar. Det räknar rader (också en som inte går att använda), variabelns profiler och dealers med ett köat eller körande `talplats`-jobb.
- **Kön** är `POST /admin-app/api/jobs/talplats/<dealer>` (Admin-sessionen). Den nekar en dealer som redan har fältet, och köar jobbet bara när inget annat taljobb för dealern (talbank, repliker, talplats) är köat eller körs och inget annat `talplats`-jobb finns i miljön (`exclusiveKinds` i `studio-jobs-store.mjs`). Servern väljer sättet: dealerns endpoint i variabeln tas över, annars skapas en ny som kopia av Mauds plats (`TALPLATS_REFERENCE_DEALER`).
- **Jobbet** ([`kinds/talplats.mjs`](../../services/studio-worker/kinds/talplats.mjs)) talar med RunPods management-API v2 med `STUDIO_WORKER_RUNPOD_API_KEY`: `POST https://api.runpod.io/v2/serverless` skapar, `GET /v2/serverless` (namnet), `/v2/serverless/{id}` och `/v2/serverless/{id}/workers` läser och `DELETE /v2/serverless/{id}` raderar; hälsan är `GET https://api.runpod.ai/v2/{id}/health`. Det raderar bara en endpoint som det självt skapade, och bara när den inte uppfyller kraven, när jobbet faller före Admin, eller när Admin slutligt nekar och inget tidigare svar kan ha sparat den. Aldrig en endpoint som fanns i kontots lista före skapandet, referensen, en övertagen eller en som Admin säger hör till en annan dealer. Med okänt svar från Admin lämnas den skapade och står i journalen: står den i dealerns rad är den dealerns, annars tas den bort hos RunPod innan jobbet körs igen (namnet stoppar omkörningen, så ingen dubblett skapas). Journalen har PLAN och BETALT (0 USD) för skapandet och NOTERING för varje steg; inga nycklar eller miljövärden.
- **Skrivvägen** är `POST /admin-app/api/jobs/<id>/talplats` med jobbtjänstens nyckel, för ett körande jobb av typen `talplats`. Admin nekar en endpoint som en annan dealer har, ett byte av dealerns endpoint (radens eller variabelns) och en plats över motorns tak; samma endpoint två gånger sparar inget nytt. Variabelns endpoint för samma dealer tas emot: så flyttas Maud och Vera in i sina rader. Radens profil heter som dealern; Veras profil i variabeln heter `vera`, så hennes driftläge (Sparläge) måste sättas igen direkt efter flytten. Kön (202-svarets `notice`), mottagningen och jobbets sammanfattning säger det med en mening när profilnamnet byts.
- **En plats som blev fel** tas bort i två steg: endpointen i RunPods konsol (eller `DELETE https://api.runpod.io/v2/serverless/{id}`), och fältet i dealerns rad, som bara servern skriver; ett eget steg för det finns inte ännu.
- **Admin** läser raden på samma sätt vid varje anrop: Bygg tal och Bygg talbank bygger på dealerns endpoint, kortet Tal ser platsen och slår på talet, och driftläget (Sparläge, Av) styr radens profil (`moving-drift-admin.mjs`). Radens profil har i Admin releasen i `services/moving-gpu-worker/release.json` och i motorn `CROUPIER_MOVING_SPEECH_RELEASE_SHA256`; skiljer de sig ansluts dealerns drift aldrig och Sparläge nekas (`tal-status` jämför dem).
- **Motorn** läser raden med projektet var 30:e sekund (`moving-speech-registry.mjs`). En ny plats ger dealerns talbank en bana utan omstart; ett byte av endpoint stänger den gamla banan (och kyler den gamla endpointen) och startar en ny. I loggen: `moving_speech_endpoint_differs` när raden och variabeln säger olika (raden används), `moving_speech_endpoint_rejected` med orsaken när raden inte används.
- **Variabeln får vara tom** (`[]`) när varje dealer har sin plats i raden. Den måste finnas kvar, och `CROUPIER_STUDIO_MOVING_DRIFT_API` vara `1`: utan dem har motorn ingen driftstyrning och läser inga rader.

## Dealerna i dag

Ur `tal-status` och Admins talbankläge 11 november 2026 02:10Z; vad som är bevisat vid bordet står i [NEXT-AGENT](../NEXT-AGENT.md), "Läget 11 november (natt)". Alla åtta har klipp nog för en talbank: Admin räknar 38 klipp för var och en (vilan, två skoövergångar och 35 givklipp).

| Dealer | Inspelade repliker | Rörligt tal | Saknas |
|---|---|---|---|
| Maud (`maud`) | 10 spelas, alla med hennes röst | Talbank med 38 klipp (11 november), driftprofil och endpoint, Sparläge | "Smet slut" (Bara repliker). Öppningsrepliken över given är bevisad vid bordet 11 november 02:13Z; förladdningen är det inte |
| Vera (`vera-v1`) | 10 spelas, alla med hennes röst | Talbank med 33 klipp (10 november, före skoövergångarna), driftprofil och endpoint, Sparläge | En ny talbank (senaste bygget föll på uppladdningen), så att öppningsrepliken kan sägas. "Smet slut" |
| `kevin-v3` | 10 gamla tagningar, ingen spelas | Ingen talbank. Talprofilen är påslagen. En endpoint med äldre image och dealerns namn (`7rc53e1qr8cefa`) finns på Jakobs konto men utanför produktionen | Bygg tal och publicering. För rörligt tal: en GPU-plats före Bygg tal; Skapa GPU-plats stannar vid den befintliga endpointen tills ledaren avgjort vad som ska hända med den |
| `photo-2b6f3f97bacb` | 10 gamla tagningar, ingen spelas | Som `kevin-v3`; endpointen med dealerns namn (`xdtgzndix4mcyb`) hör till ett labb och får aldrig raderas eller ändras | Som `kevin-v3`; Skapa GPU-plats stannar alltid vid labbets endpoint |
| `blankurius` | Inga | Inget | Bygg tal och publicering. För rörligt tal: steg 5 och 6 före Bygg tal |
| `robot` | Inga | Inget | Som `blankurius` |
| `arga-clownen` | Inga | Inget | En röst som finns hos ElevenLabs (den sparade finns inte där), sedan som `blankurius` |
| `astrid-6` | Inga | Inget | En röst från ElevenLabs (Bygg tal tar inte Cartesia), sedan som `blankurius` |

## Vilka klipp talet ligger över

- **Svar i chatten:** över vilan, dealerns grundloop, så många varv som svaret behöver (`services/game/speech/moving/moving-speech-idle-plan.mjs`). Vilans andra inslag står över medan hon talar. Svaret börjar först när ingen giv spelas eller väntar; börjar en giv mitt i ett svar landar korten utan film.
- **Öppningsrepliken vid delat bord:** över rundans första giv, det vill säga rörelsen mot skon, givklippen till rutorna och dealerns dolda kort (`moving-speech-deal-plan.mjs`). Planen kräver att dealerns kort ligger dolt och att inget vänds; en giv som avgörs direkt (blackjack) bär därför ingen replik. Webbläsaren laddar repliken redan när den är klar, 10–15 s före given ([förbuffring](RORLIGT-TAL-FELSOKNING.md#öppningsrepliken-tal-medan-hon-delar-ut)), så den beror inte på hur snart första kortet kommer eller på om dealern har en inspelad lyckönskning.
- **Solobordet:** samma sak över frågarens egen första giv.
- **Inspelade repliker:** bakade över vilan, som spelas fram och tillbaka så länge repliken räcker (`services/studio-worker/lib/talbas.mjs`).

Talet ligger **inte** över reaktionsklipp (vinst, förlust, blackjack), gester och vilans andra inslag, kort som delas efter den första given, dealerns vändning och dragningar, blandning eller andra repliker. Talbanken innehåller vändningen och rörelsen från skon, men inget planerar tal över vändningen ännu.

GPU-workern ritar redan munnen över vilken följd av bankens klipp som helst. Tal över fler sorters klipp kräver tre saker: klippen i talbanken (`talbank-sources.mjs`; högst 128 klipp och 1 GiB per bank), en plan i motorn för varje sorts klipp, och att bordet låter talet gå över dem.

## Källan för varje sak

| Sak | Källan | Kopior i dag | Ändras så här | Kräver |
|---|---|---|---|---|
| Dealerns röst | `dealers[].speechProfile.voice` i projektet (Admin, Röst och persona) | Varje inspelad replik har en anteckning om vilken röst den gjordes med. Talkörarens förval `ELEVENLABS_VOICE_ID` gäller bara en dealer utan sparad röst | Spara i Admin | Rörligt tal följer direkt. Inspelade repliker måste göras om |
| Inspelade repliker | Mediaposterna i Neon och filerna i Blob, kopplade i talfacken (projektets rader). Texterna: `packages/presentation/contracts/recorded-line-texts.mjs` | Inga | Bygg tal i Admin (Röst och persona): spelbordets tio repliker och Smet slut (`nofunds`, sägs när budgeten för tal är slut, [Rörligt tal](RORLIGT-TAL-FELSOKNING.md#smet-slut-repliken-när-budgeten-är-slut)). Jobbet körs av Render-workern med rösten i talprofilen. Talköraren på en dator med GPU finns kvar men gör inte Smet slut | Tecken hos ElevenLabs och betald GPU-tid. Ingen build. Nya repliker når borden när dealern publiceras |
| Talbanken (läppsynk) | `dealers[].movingSpeech` i projektet, arkivet i Blob | Inga | Bygg talbank i Admin. Jobbet körs av Render-workern på RunPod | Betald GPU-tid. Ingen build och ingen deploy |
| Vilken endpoint en dealer har (GPU-platsen) | `dealers[].movingEndpoint` i projektet ([GPU-platsen i dealerns rad](#gpu-platsen-i-dealerns-rad)). För en dealer utan fältet: `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES` på Render `croupier-v3` | Raden: inga. Variabeln: samma JSON i Vercel, där Admin läser den | Raden: Admins mottagning från jobbtjänsten. Variabeln: för hand på båda ställena | Raden: inget, motorn läser den inom 30 s. Variabeln: en motordeploy och en ny deploy i Vercel |
| Workerns release och image | `services/moving-gpu-worker/release.json` och `docs/operations/images.json` | Renders `CROUPIER_MOVING_SPEECH_IMAGE` och `CROUPIER_MOVING_SPEECH_RELEASE_SHA256`, `releaseDigest` i variabelns profiler (Render och Vercel; en plats i raden bär ingen release), imagen på dealerns RunPod-endpoint och låset i Dealer Factory | Workflowen `moving-gpu-publish.yml` bygger imagen. Den startas för hand från `main`. Sedan förs den nya digesten in i varje kopia | En build bara när `services/moving-gpu-worker/` ändras |
| Talprofilen påslagen (rörligt tal på för dealern) | `dealers[].speechProfile.state` och referensen i projektet | Inga | Av sig själv när talbanken sparas, eller Slå på på kortet Tal (`dealers/rorligt-tal.mjs`) | Att motorn tjänar dealerns talbank |
| Driftläge (Av, Sparläge) | `moving_drift_control` i Neon, en rad per dealer; en ny dealer står på Av | Inga | Av sig själv efter talbanken (bara om det aldrig ställts), Slå på och Stäng av på kortet Tal; `POST /admin-app/api/admin/moving-drift` finns kvar | Att motorn läst in dealerns talbank |
| Dealerns talbudget (tak för rörligt tal) | Journalen i Neon: bindningarna och tilläggen per `<dealer>-test-20261017` | Inga | `node tools/tal-budget.mjs --raise <dealer> --to <usd>` visar tillägget och villkoren; med `--apply` skrivs det ([provbudgeten](TALKEDJA-RUNPOD.md#provbudgeten-reservation-och-avräkning)) | Ingen deploy. När det skrivs får ingen GPU-session vara öppen och dealerns worker ska vara stängd |
| Texten dealern säger | OpenClaw via Director (Render) | Inga | Admin, Roller | Inget |

## Behövs en build?

En build betyder här att GPU-workerns image byggs om. Den behövs bara när koden i `services/moving-gpu-worker/` ändras.

Den behövs inte för ett röstbyte, nya repliker, en ny talbank eller ändrad kod i motorn eller klienten. Klienten deployas av Vercel efter merge. Motorn deployas med `tools/render-deploy.mjs`.

## Var saker ligger på GitHub

- Produkten och GPU-workern ligger i `Jakeminator123/scoutgaming`. Imagen ligger i GHCR under samma konto (`ghcr.io/jakeminator123/moving-gpu-worker`) och är bokförd i [IMAGES](../operations/IMAGES.md).
- `Jakeminator123/dealer` och `Jakeminator123/scout-dealerlab` är fristående labb. De matar inte produktionen av sig själva.

## Det som inte hänger ihop i dag

Ur verktygets kontroller 10 november 2026 och koden 11 november:

- Mauds och Veras repliker som spelas saknar uppgift om vilken röst de gjordes med. Kontrollen räknar dem som avvikelser tills de görs om.
- Mauds och Veras plats står bara i miljövariabeln, på två ställen (Render och Vercel), skriven för hand och med releasen i varje profil. När de har flyttats in i sina rader med samma endpoint kan variabeln sättas till `[]`.
- Workerns digest står på flera ställen: images.json, Render, variabelns profiler, RunPod och Dealer Factory. En plats i raden ändras inte vid en utrullning, men imagen på varje dealers endpoint hos RunPod byts fortfarande per endpoint.
- En talbank för en dealer utan GPU-plats byggs på workerns förval, som är Mauds endpoint. Medan en sådan talbank byggs kan Maud inte tala.
- Rösten i arga-clownens talprofil finns inte hos ElevenLabs.
- Endpoint, mall och GPU-plats görs för hand för varje ny dealer med rörligt tal ([Så får en dealer tal](#så-får-en-dealer-tal)). Raden och dess mottagning finns; jobbet som skapar endpointen och lämnar den dit finns inte.
- Driftraden i Neon behåller ett fack för varje dealer som någon gång haft en plats (högst åtta). Inget tar bort ett fack i dag, så den som bygger "ta bort plats" måste också ta bort dealerns fack.
- Journalen tillåter en GPU-session åt gången i hela miljön (`services/game/speech/postgres-speech-journal.mjs`): talar en dealer får en annan dealers svar bara text, hur många endpoints som än finns.

Kör `node tools/tal-status.mjs` för läget just nu.

Saldo och konton: `node tools/saldo.mjs` (vilket RunPod- och ElevenLabs-konto varje nyckel tillhör, saldo, kvot och förbrukning; [ENV-FILES](../operations/ENV-FILES.md#prova-nycklarna-med-env-ping)).
