# Miljövariabler per tjänst

Kodförteckning med daterade driftkvitton. Dokumentgranskningen 1 november 2026 ändrar inga värden och är ingen ny leverantörsinventering.

Läsbar referens till [`environment-variables.json`](../environment-variables.json), som är den maskinkontrollerade listan. Här står namn, krav, var värdet sätts och vad det gör, aldrig värden.

`sources` för Render-spelmotorn och Studio följer den registrerade medieruntimen efter avvecklingen av legacy-klippinventeringen.

Studios klippassistent läser sin modellkonfiguration i
[dealer-import-model.mjs](../../apps/admin/lib/dealers/dealer-import-model.mjs).
Mappflytten ändrar inga variabelnycklar, standardvärden eller värden hos leverantörerna.

- Varje tillägg, borttagning eller betydelseändring uppdaterar både denna fil och JSON-registret i samma leverans ([AGENTS.md](../../AGENTS.md#verifiering-och-säkerhet)).
- `node tools/check-environment-variables.mjs` körs i CI och i den fokuserade hooken för varje ändrad fil utanför dokumentationen (och för registret och verktyget). Den kontrollerar att varje namn som de registrerade källfilerna läser finns i registret, att ingen spårad kodfil nämner ett [fast värde](#fasta-värden) och att en staged env-ändring följs av båda filerna. Värden och leverantörspaneler kontrolleras inte.
- `node tools/check-environment-variables.mjs --compare <tjänst> <env-fil>` jämför bara nyckelnamnen i en lokal fil med registret och skriver aldrig ut värden.
- En ändring direkt i en panel jämförs mot listan och antecknas här.

Krav i tabellerna: **krävs** (starten stoppar utan), **villkorlig** (krävs när funktionen är på), **valfri**, **värdhanterad** (plattformen sätter), **nekas** (värdet stoppar starten eller förs inte vidare).

## Var värden sätts och läses

| Plats | Tjänster | Läsa | Skriva |
| --- | --- | --- | --- |
| Vercel, projekt `scoutgaming`, Production | web, admin, speech, studio | `vercel env ls` (namn och scope); Sensitive-värden går inte att läsa tillbaka | Jakob eller CLI; gäller från nästa deploy |
| Render, tjänstens Environment | `croupier-v3`, Director, Gateway, `scoutgaming-preview-engine` | Render REST-API med `RENDER_API_KEY` från gitignorerad `.env.local`; Render MCP läser inte värden | Render MCP `update_environment_variables` sammanfogar nycklar och startar en deploy direkt; kontrollera `/__cloud/health` efteråt |
| Render Blueprint `services/openclaw/lab/render.yaml` | Director, Gateway | I repot | Via PR; icke-hemliga standardvärden, hemligheter med `sync: false` |
| GitHub repository secret | CI (`.github/workflows/croupier.yml`) | Inte möjligt | Jakob |
| GitHub Environment `kretslopp-moln` | Jobbet `cloud` i `.github/workflows/environments.yml` (bara manuellt på `main`, Jakob som required reviewer godkänner varje körning, administratörernas förbikoppling avstängd); enda secret är `VERCEL_TOKEN` | Inte möjligt | Jakob; [steg](CLOUD-DELIVERY.md#miljökontroll) |
| Gitignorerad `.env.local` på Jakobs dator | Lokala verktyg och agenter | Bara av det verktyg som behöver namnet | Aldrig till Git eller chatt |

Inga miljögrupper eller secret files används. Render-konfiguration kopieras aldrig automatiskt till Vercel eller tvärtom, och produktionshemligheter kopieras aldrig till staging eller Preview.

## Vercel `scoutgaming`: web, admin och speech

Ett projekt med fyra tjänster (`vercel.json`: `web`, `admin`, `speech` och `studio`). Registret delar upp dem som `vercel-frontend-production` (web och speech), `vercel-lab-ui` (admin; registernyckeln bär Admins gamla kodnamn), `vercel-studio` (Studio på `/studio`, [nedan](#studio)) och `vercel-entry` (spelarbygget). I kolumnen Tjänst betyder `admin` Admin, Partnerportalen och lobbyn (`apps/admin`). Produktens värden sätts i Production. Den separata testmiljön är projektet `scoutgaming-preview`, som också använder sitt Production-scope; `scoutgaming`s Preview-scope är inte den miljön. AI-bildnamnen får finnas i flera scope enligt Jakobs beslut. Aktuell namnförteckning är `environment-variables.json`; antal panelposter är inte ett kontrakt.

| Namn | Krav | Tjänst | Syfte |
| --- | --- | --- | --- |
| `CROUPIER_VERCEL_UNIFIED_UI`, `CROUPIER_STUDIO_NATIVE_ADMIN`, `CROUPIER_LAB_BASE_PATH`, `CROUPIER_STUDIO_NEON_POLICY`, `CROUPIER_MEDIA_STORAGE` | läses inte; fasta i koden | web, admin | Se [Fasta värden](#fasta-värden). Panelposterna togs bort 30 oktober enligt [kvittot](#att-ta-bort-i-panelen) |
| `CROUPIER_PUBLIC_ORIGIN` | krävs | web, admin, speech | `https://www.scoutgaming.tech`; även länkar i mejl |
| `CROUPIER_BACKEND_ORIGIN` | krävs | web, admin, speech | Spelmotorns exakta origin, `https://croupier-v3.onrender.com`. Den aktiverar transporten i `packages/server-transport/configuration.mjs`. Saknad origin i Production fäller `apps/web`-bygget; lokalt och i CI ger den bara landningssidan och Studio-proxyn svarar 503. Om origin är satt men `CROUPIER_VERCEL_INGRESS_SECRET` saknas kastar konfigurationen ett fel; Studio-proxyn svarar då 500. Båda ska sättas tillsammans i den avsedda miljön |
| `CROUPIER_VERCEL_INGRESS_SECRET` | krävs, Sensitive | web, admin, speech | Signerar anrop till spelmotorn; samma värde som på Render |
| `CROUPIER_LAB_UI_ORIGIN` | läses inte | – | Lästes bara utan unified-läget, som nu är fast; ingen källfil läser den (Miljövariabler 2). Admin litar bara på `CROUPIER_PUBLIC_ORIGIN`. Borttagen ur panelen (läst 2026-10-29 16:10); domänen `croupier-lab-ui.vercel.app` finns kvar i projektet |
| `LAB_PUBLIC_URL` | villkorlig | admin | Betrodd proxy-origin för sessionskontrollen; ingen lokal Studio-process |
| `CROUPIER_STUDIO_ENVIRONMENT_ID`, `CROUPIER_STUDIO_WORKSPACE_ID` | krävs | admin | Serverägt scope (`production`/`croupier`); samma som på spelmotorn |
| `CROUPIER_GAME_DATABASE_URL` | krävs, Sensitive | admin | Neon `scoutgaming_main` med TLS och approllen `scoutgaming_main_app` via pooler (sedan 2026-11-05, [Ren produktion](../plans/REN-PRODUKTION.md#fas-2-nystart-av-produktdata) steg 2.5; [databasroller](DATABASE-ROLES.md)). `CROUPIER_NEON_*` väljer inte registret |
| `BLOB_READ_WRITE_TOKEN` | krävs, Sensitive | admin | Privat Blob för uppladdning och medie-API; Blob är fast, token avgör om media är konfigurerad |
| `CROUPIER_PRIVATE_MEDIA_CACHE_BYTES` | valfri; standard 419430400 (400 MB) | admin | Tak i byte för nedladdade privata medier i `tmpdir()/croupier-private-media`; äldst använda filer tas bort först, aldrig en fil som laddas ner eller serveras (`blob-reader.mjs`). Vercels `/tmp` rymmer 512 MB. Sätts inte i panelen |
| `RESEND_API_KEY`, `CROUPIER_STUDIO_MAIL_FROM` | villkorlig, par | admin | Inbjudan och lösenordsåterställning för personal och bolag; utan dem skapas kontot men inget mejl skickas |
| `CROUPIER_DEALER_IMPORT_AI` | valfri, `1` | admin | AI-förslag i klippimporten |
| `OPENCLAW_MODEL_API_KEY`, `OPENCLAW_MODEL_API`, `OPENCLAW_MODEL_BASE_URL`, `OPENAI_API_KEY` | villkorlig | admin | Modellen för importen och "Skapa bakgrund med AI"; `OPENAI_API_KEY` används bara mot OpenAI när den särskilda nyckeln saknas. En uttryckligt tom nyckel stänger av. AI-bilder kräver Responses-API:t (`OPENCLAW_MODEL_API` osatt eller `openai-responses`) |
| `CROUPIER_AI_IMAGE_ENABLED` | valfri, av; bara `1` slår på. Satt `1` i Production, Preview och Development sedan 2026-10-29 (Jakobs beslut, paneländring) | admin | Slår på "Skapa bakgrund med AI" (`POST /admin-app/api/layer-assets/generate`, `apps/admin/lib/ai-background-api.mjs`). Nyckeln ensam räcker inte: utan `1` svarar vägen `ai_image_disabled` och dialogen visar "Inte påslaget", utan anrop till OpenAI |
| `CROUPIER_AI_IMAGE_MODEL` | valfri, standard `gpt-6.1-sol` | admin | Modellen som skriver bildprompten ur den fasta ramen och referenserna och anropar Responses-API:ts bildverktyg. Ogiltigt namn stänger av funktionen |
| `CROUPIER_AI_IMAGE_RENDERER` | valfri, standard `gpt-image-2.5-sunburst` | admin | Bildverktygets renderare (OpenAI:s GPT Image-modell), bredvid `CROUPIER_AI_IMAGE_MODEL`. Ogiltigt namn stänger av funktionen |
| `CROUPIER_AI_IMAGE_RENDERER_BACKGROUND`, `CROUPIER_AI_IMAGE_RENDERER_TABLE`, `CROUPIER_AI_IMAGE_RENDERER_CHAIR` | valfria, osatta (följer `CROUPIER_AI_IMAGE_RENDERER`) | admin | Renderare per roll: bakgrund, bordsgrafik och stol. Statussvaret (`GET /admin-app/api/layer-assets/generate`) visar modell, renderare och ungefärligt pris per roll. Ogiltigt namn stänger av funktionen |
| `CROUPIER_AI_IMAGE_QUALITY` | valfri, standard `max` | admin | Bildkvalitet för `gpt-image-2.5-sunburst` och `-flare`: `high`, `xhigh` eller `max`. Andra bildmodeller använder alltid `high`. Sänk värdet om förslag når tidsgränsen. |
| `CROUPIER_AI_IMAGE_REASONING` | valfri, standard `xhigh` | admin | Resonemangsnivå för modellen ovan: `low`, `medium`, `high`, `xhigh` eller `max` (OpenAI:s nivåer för gpt-6.1-sol; Jakobs "extra hög" = `xhigh`). Annat värde stänger av funktionen |
| `CROUPIER_AI_IMAGE_DAILY_LIMIT` | valfri, standard `20`. Satt `12` i Production, Preview och Development sedan 2026-10-29 (Jakobs beslut, paneländring) | admin | Högst så många AI-bildförslag per dygn (Stockholmstid), 0–1000; `0` stänger av. Räknas i minnet per Vercel-instans och nollställs vid kallstart, eftersom ingen databastabell finns för den. Det är därför ingen hård gräns: den hårda gränsen sätts som budget i OpenAI-projektet. Varje försök räknas, även misslyckade |
| `OPENCLAW_API_KEY` (alias `OPENCLAWAPI_KEY`) | villkorlig, Sensitive | admin | Admins OpenClaw-flik mot Gateway; samma värde som Gatewayns nyckel, aldrig till webbläsaren |
| `RUNWAY_API_KEY` | valfri | admin | "Skapa material" under Dealers & klipp och bakgrundsloopen nedan. Begränsning: loopen härleder (HMAC) nyckeln som signerar biljetten mellan beställning och hämtning ur `RUNWAY_API_KEY`. Byts nyckeln slutar öppna biljetter att gälla; jobbet syns kvar i Runway-portalen men registreras inte. Det godtas nu eftersom loopen är av som standard och biljetterna gäller högst 24 h. En egen signeringsnyckel kan ersätta härledningen senare |
| `STUDIO_WORKER_ADMIN_TOKEN` | villkorlig, Sensitive, satt 2026-11-06 (Production), gäller från nästa produktionsbygge | admin | Servernyckeln (minst 32 tecken, slumpad) som Studio-workern visar för snabbjobbets import, `POST /admin-app/api/jobs/<id>/import` (`apps/admin/lib/snabb-import-route.mjs`); samma värde som i workern. Utan den svarar vägen 503 `studio_snabb_import_unconfigured` och en riktig kedja kan inte bli klar; resten av Admin påverkas inte |
| `CROUPIER_AI_MOTION_ENABLED` | valfri, av; bara `1` slår på | admin | Bakgrundsloop med AI (`POST /admin-app/api/layer-assets/motion-loop`, `apps/admin/lib/ai-motion-loop.mjs`): ett 4–5 s klipp från en bakgrundsbild via Runway, registrerat som tyst bakgrundsvideo att välja som `motion-clip`. Kräver `RUNWAY_API_KEY`; nyckeln ensam slår inte på det. Ännu ingen Admin-knapp |
| `CROUPIER_AI_MOTION_MODEL` | krävs när loopen är påslagen; ingen standard | admin | Runways image-to-video-modell för loopen, under samma `RUNWAY_API_KEY`. Med första och sista bildruta (samma bild, så klippet sluter sig): `kling3.0_standard` (9 credits/s utan ljud, 5 s = 0,45 USD) och `veo3.1_fast` (10 credits/s utan ljud, 4 s = 0,40 USD). Bara första bildrutan: `gen4.5` (12 credits/s, 5 s = 0,60 USD) och `gen4_turbo` (5 credits/s, 5 s = 0,25 USD). Priser från Runways prissida 2026-11-04. Ingen standard: `gen4.5` loopar inte (första och sista bildrutan skilde sig, PSNR 27,3 dB i provet 2026-11-04), och Kling/Veo är ännu inte provade. Osatt ger `missing_model` och annat värde en felinställning: då görs inga nya beställningar, men en redan betald beställning med öppen biljett (högst 24 h) kan fortfarande hämtas. Bara `CROUPIER_AI_MOTION_ENABLED` stoppar även hämtningen. Kling och Veo tar bara 16:9, 9:16 (och Kling 1:1); en zon i annat format nekas före betalning |
| `CROUPIER_AI_MOTION_DAILY_LIMIT` | valfri, standard `4` | admin | Högst så många beställda loopar per dygn (Stockholmstid), 0–100; `0` stänger av. Räknas i minnet per Vercel-instans som AI-bildernas gräns; den hårda gränsen är Runway-kontots credits |
| `CARTESIA_API_KEY` | kvar i förteckningen, läses inte av Studio | admin | Fullfilsbyggaren och dess röstverifiering är avvecklade. Befintlig providerinställning lämnas till separat granskning; kodstädningen ändrar inget miljövärde. Render använder sin egen talkonfiguration nedan |
| `CROUPIER_STUDIO_MOVING_DRIFT_API`, `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES` | villkorlig | web, admin | Driftväljaren för rörligt tal, se nedan |
| `CROUPIER_VERCEL_FRONTEND_ORIGIN` | valfri | admin | Betrott proxyursprung för en separat förhandsfrontend; tom i produktionen |
| `CROUPIER_GAME_ORIGIN` | sätts inte på Vercel | web (`vercel-entry`), studio | Behövs bara när `apps/web/tools/player-ui-build.mjs` körs fristående. Vercel-bygget (`prepare-platform-ui.mjs`) tar originen från `CROUPIER_BACKEND_ORIGIN`. Studio läser den bara i den lokala partnerreferensen (`partner-observer.mjs:41`, se nedan) |
| `CROUPIER_GENERATED_SPEECH`, `CROUPIER_CLOUD_GENERATED_SPEECH`, `CROUPIER_GENERATED_SPEECH_STREAMING` | kvar i förteckningen, läses inte av Studio; sätts inte på Vercel | admin | Den delade talmodulen `generated-speech-runtime.mjs` är borttagen med helfilstalet (Jakob 2026-11-05); Studio har ingen talväg. Talet körs bara på Render |
| `BO_URL` | sätts inte | – | Läses inte på Vercel; bara spelmotorn härleder den |
| `CROUPIER_PLAYER_ACCOUNTS` | sätts inte | – | Läses bara av spelmotorn |
| `CROUPIER_NEON_*` (16 namn) | värdhanterad | projektet | Injiceras av Vercels Neon-koppling; koden läser dem inte (ingen källfil läser heller `DATABASE_URL`, `POSTGRES_URL` eller `PG*`). Alla 16 poster hör till resursen `store_f0uLTbYiQKqQjLCY`, som är Neon-projektet `croupier-production` `wandering-hill-60561912`, alltså samma Neon-projekt som `CROUPIER_GAME_DATABASE_URL`; sedan 2026-10-28 bara i Production (Preview avmarkerad i kopplingen). Jakob kopplar bort integrationen enligt [miljöplanens steg 8.5](../plans/MILJOER.md) |
| `BLOB_STORE_ID` | värdhanterad | projektet | Id för produktionens Blob-lager `scoutgaming-main-media`. Injiceras av lagrets koppling till `scoutgaming` (Production, Plain) sedan 2026-11-05; koden läser det inte |
| `BLOB_WEBHOOK_PUBLIC_KEY` | värdhanterad | projektet | Blob-webhookens publika nyckel, för att kontrollera signaturen på webhookar från `scoutgaming-main-media`. Injiceras av samma koppling (Production, Plain); ingen hemlighet, och koden läser den inte |
| `CROUPIER_MEDIA_STORE_ID` | finns inte i projektet | – | Medialagrets id från den tidigare Blob-kopplingen till `croupier-media-private` `store_AqwvebTbBHarOjvG`. Försvann när lagret kopplades från 2026-11-05 (panelen läst samma kväll, bara namn); det nya lagrets id heter `BLOB_STORE_ID`. Ingen källfil läser namnet |
| `RUNPOD_API_KEY`, `RUNPOD_ENDPOINT_ID`, `GEMINI_API_KEY`, `ELEVENLABS_API_KEY` | nekas | web, admin | Talleverantörerna bor på Render; Vercel ska inte ha kopior |
| `CROUPIER_ZONES_DATABASE_URL`, `OPENCLAW_PRODUCT_SPEECH_TOKEN` | nekas | admin | Hör till spelmotorn respektive Director |
| `DEMO_GUEST_ACCESS`, `CROUPIER_GENERATED_SPEECH_PREVIEW` | nekas | admin | `1` stänger av molntalet respektive slår på den lokala förhandsvisningen (bara med `HOST=localhost`). Borttagna ur panelen (läst 2026-10-29 16:10) |
| `CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID`, `CROUPIER_SPEECH_FULLFILE_RESERVE_USD`, `CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD`, `CROUPIER_GENERATED_SPEECH_DIR`, `LAB_STUDIO_DATA_DIR` | nekas | admin | Talbudget och endpoint hör till Render; diskvägarna är pensionerade |
| `NODE_ENV`; `HOST`, `CROUPIER_CLOUD_RUNTIME`, `PUBLIC_URL` | värdhanterad; sätts inte | admin | `HOST`, `CROUPIER_CLOUD_RUNTIME` och `PUBLIC_URL` lästes av den borttagna delade talmodulen och läses inte längre av Studio; Vercel sätter `NODE_ENV` |
| `VERCEL` | värdhanterad | admin | Vercel sätter den. `apps/admin/tools/prepare-design-preview.mjs:16` behandlar då bygget som en byggserver (som i CI) |
| `NEXT_PUBLIC_ADMIN_WORKSPACE`, `NEXT_PUBLIC_LAB_BASE_PATH` | sätts inte; byggdefinierade | admin | Ingen panelpost: esbuild skriver in värdena i lobbybyggena (`apps/admin/client/surface-bundle.mjs:24`, alltid `0`) och `apps/admin/lib/lab-url.mjs:14` läser dem. Basvägen är den fasta `/admin-app` (också `next.config.mjs`) |
| `CROUPIER_LAB_INTERNAL_SECRET` | sätts inte | admin | Det gamla molnlabbets gräns i `apps/admin/lib/http-guard.mjs:19,30`: tillsammans med `LAB_PUBLIC_URL` (https-origin) och minst 32 byte släpper den in anrop med rubriken `x-croupier-lab-authorized` till de lokalvaktade vägarna. Båda är osatta på Vercel, så de vägarna svarar 403 där |
| `BETTALOTTO_API`, `BETTALOTTO_PARTNER_KEY_ID`, `BETTALOTTO_PARTNER_SECRET`, `BETTALOTTO_PARTNER_PLAYER_ID`, `BETTALOTTO_PARTNER_BASE_URL` | sätts inte; bara lokalt | admin | Partnerreferensen `/api/inputs/reference` (`apps/admin/lib/partner-reference.mjs:13-19`, `partner-observer.mjs:3-15,41`; äldre alias `LAB_PARTNER_*`). Vägen är lokalvaktad (`partner-reference.mjs:67`); `BETTALOTTO_API` läses också ur rotens `.env` och `apps/admin/.env.local` |

**Var Studio och `/admin` läser data.** Datakällan väljs bara av `CROUPIER_GAME_DATABASE_URL` (värden måste sluta på `.neon.tech`, annars 503) och scopet `CROUPIER_STUDIO_ENVIRONMENT_ID`/`CROUPIER_STUDIO_WORKSPACE_ID` (`apps/admin/lib/studio-native-runtime.mjs:63-85`); dokumenten och runtimekatalogen läses per scope (`packages/studio-registry/server/repository.mjs:113-121`). Det finns ingen reserv till fil, JSON, SQLite, PGlite eller seed. `CROUPIER_NEON_*` (16 namn), `BLOB_STORE_ID` och `BLOB_WEBHOOK_PUBLIC_KEY` är integrationsposter som ingen källfil läser.

Studio läser inte längre `CROUPIER_MEDIA_BLOB_INDEX` (Blob-indexet kommer bara från Neons runtimekatalog), `CROUPIER_STREAM_LANE` (Admins `connectedLane` är alltid `false`, ingen komponent läste den) eller `CROUPIER_DATABASE` (PostgreSQL är enda vägen).

Speech (`apps/speech`) läser `PORT` och samma transportnycklar som web; den har inga egna namn. Native Node-funktionerna `/speech-stream` och `/lipsync-worker` har 300 respektive 600 sekunders gräns i `vercel.json`. Inga `NEXT_PUBLIC_*`-variabler får innehålla hemligheter.

Den fristående tal-QA-adaptern för operatörschatten är avvecklad 31 oktober. Dess källfil är borttagen ur miljöregistrets `sources`; inga variabler eller panelvärden ändras av detta. Produktens taladaptrar och deras budget-/behörighetskontroller finns kvar.

### Sparade röst-ID:n i Vercel

Jakobs beslut 2026-10-30: projektet `scoutgaming` lagrar `ELEVENLABS_PAOW_VOICE_ID`, `ELEVENLABS_DRAGAN_VOICE_ID` och `ELEVENLABS_JAKOB_VOICE_ID` som Config i **Production, Preview och Development**, utan branchfilter. Det gäller de tre miljöerna i detta projekt, inte det separata projektet `scoutgaming-preview`.

Posterna är valfria referensvärden utan runtime-läsare; de byter ingen dealers sparade talprofil och aktiverar ingen generering. Paow och Dragan finns redan i `packages/presentation/contracts/dealer-voice-catalog.json`. API-nyckeln måste separat ha åtkomst till valt röst-ID. Ingen ElevenLabs-nyckel kopieras till Vercel.

Läskontroll 2026-10-30: `ELEVENLABS_API_KEY` på Render `croupier-v3` listar Jakob och ABYDM men saknar Paows röst (`voice_not_found`). Kontoprofilen avvisar samma nyckel med `missing_permissions`. Jakob vidarebefordrade därefter Kevins besked: detta är Impactwin-kontot, där Jakob och Adebayor/ABYDM ligger; Paow och Dragan ligger kvar i Kevins vanliga ElevenLabs-konto. Kontotillhörigheten kommer från Kevins besked, inte en lyckad profilfråga. Runtime använder i dag en gemensam ElevenLabs-nyckel; ett byte till Kevins konto ger därför inte åtkomst till Impactwins röster. Inget nyckelbyte eller stöd för flera konton ingår i denna ändring.

**Senaste beslut, Jakob 2026-10-30:** samla alla fyra röster hos Kevin. Jakob och ABYDM är API-verifierat Instant Voice Clones (`category=cloned`); deras ljudunderlag är hämtat privat inför återskapande på Kevins konto. Kopiorna får nya ID:n. Kevins kontonyckel saknas ännu; inga kopior eller aktiva nyckel-/profilbyten har gjorts. Verifiera alla fyra röster på målkontot före byte och bevara Impactwins original tills ersättningen är kontrollerad.

## Studio

Studio (`apps/studio`, till 7 november 2026 `apps/video-studio` på `/skapa`) är tjänsten `studio` i projektet `scoutgaming` (`vercel.json`: omskrivningarna `/studio/:path*` och den gamla `/skapa/:path*`, fast basePath `/studio`; appen leder `/skapa` vidare till `/studio` och Admins kända gamla vägar under `/studio` till `/admin-app`, och Admins gamla API-adress `/studio/api/…` skrivs om till tjänsten `admin`). Samma `vercel.json` gäller projektet `scoutgaming-preview`, så preview får tjänsten från branchen `preview`. Registerposten är `vercel-studio` (till 7 november `vercel-skapa`). Tjänsten serverar bara sidan Ny dealer (`/studio/snabb`) och medievägen; den manuella videostudion är borttagen ([appens guide](../../apps/studio/README.md)). Tjänsten läser värden som projektet redan har för web och admin och har ingen egen post. Ingen route här når längre `lib/runway`, så tjänsten läser varken `RUNWAY_API_KEY` eller `SKAPA_RUNWAY_DAILY_CREDITS`: biblioteket laddas bara av snabblägets steg i [Studio-workern](#studio-workern-scoutgaming-studio-worker), som ger en stegprocess `RUNWAY_API_KEY` och inget annat. `SKAPA_RUNWAY_DAILY_CREDITS` (`lib/runway/budget.mjs`, dagligt tak i webbläget; behåller sitt namn) gäller bara bibliotekets webbläge, som ingen driftsatt tjänst kör sedan den manuella studion togs bort; den är inte satt någonstans. Inget värde ändrades i panelen för detta.

| Namn | Krav | Syfte |
| --- | --- | --- |
| `VERCEL` | värdhanterad | Enda väljaren av läge. Satt: Admin-session krävs och lagringen är privat Blob. Osatt: den lokala appen på 127.0.0.1 (exportläget som snabblägets skript öppnar). Väljer också omdirigeringarna i `next.config.mjs`: lokalt leder `/` och `/studio/scen` utan `export=1` till `/studio`, på Vercel hela `/studio/scen`; de rivna adresserna leder dit i båda lägena. Ingen egen variabel väljer läge, lagring eller skydd (`lib/platform.mjs`) |
| `CROUPIER_PUBLIC_ORIGIN` | villkorlig | Exakt https-origin som routerna kräver i `Origin`; ogiltig eller saknad ger 503 (`lib/auth/admin-session.mjs`) |
| `CROUPIER_GAME_DATABASE_URL` | villkorlig, Sensitive | Neon med TLS på `.neon.tech`, för att kontrollera Admin-sessionen (`bo_jwt` eller `lab_session`, rollen admin) med `packages/studio-access/studio-native-auth.mjs`. Poolen har högst två anslutningar och skapas vid första kontrollen |
| `CROUPIER_STUDIO_ENVIRONMENT_ID`, `CROUPIER_STUDIO_WORKSPACE_ID` | villkorlig | Admins serverägda scope, samma värden som admin |
| `BLOB_READ_WRITE_TOKEN` | villkorlig, Sensitive | Projektets privata Blob. Appens lager (`lib/storage`) läser och skriver bara under `croupier/skapa/` (verktygsutkast, [lagringsguiden](../storage/BLOB-NEON.md#utkasten-under-croupierskapa)); på Vercel läser bara medievägen där sedan editorn togs bort. Utan token svarar lagret 503 |
| `STUDIO_APP_ROOT` | valfri, bara lokalt | Appmappen när den inte hittas från arbetskatalogen (`lib/platform.mjs`; till 7 november 2026 `VIDEO_STUDIO_ROOT`); sätts aldrig på Vercel |
| `NODE_ENV`, `CI` | värdhanterad | Vercel sätter dem; `CI` styr bara antalet byggarbetare lokalt (`next.config.mjs`) |

## Fasta värden

<a id="fasta-värden"></a>

Fem flaggor hade bara ett värde i produktionen och preview och är sedan Miljövariabler 2 fasta i koden. Ingen källfil läser dem. `node tools/check-environment-variables.mjs` fäller env-läsningar och env-deklarationer av namnen i `hardcodedNames`, även i prov och byggskript. Kommentarer, beskrivande strängar och vanliga objektfält får nämna namnen. Kontrollen använder Studios låsta Babel-parser för JS/TS: direkta `process.env`-/`env`-medlemmar, destrukturering och lokala `const`-alias, samt env-objekt i konfiguration. Den kontrollerar också `.env`-mallar (inklusive kommenterade exempelnycklar), JSON-fältet `env` och Render-blueprints. Andra konfigurationsformat ingår inte. Godtyckligt beräknade nycklar, funktionsreturer och omtilldelade alias utvärderas inte. `docs/`, Markdown och `.github/workflows/` ligger fortsatt utanför denna audit. Kravet på båda inventeringsfilerna i samma commit vid env-ändringar är oförändrat.

Staged-kontrollen jämför env-uttryck och deras direkta standardvärden i HEAD och index. Lokala bindningsnamn och andra argument i ett omgivande funktionsanrop ingår inte; den tolkar inte hjälpfunktioners egna standardvärden. Den är en avgränsad syntaxkontroll, ingen fullständig semantisk jämförelse.

| Tidigare variabel | Fast värde | Var det står i koden |
| --- | --- | --- |
| `CROUPIER_VERCEL_UNIFIED_UI` | `1`: en publik origin för spel och Admin | `packages/server-transport/configuration.mjs` (`unifiedUi`, `labUiOrigin` = den publika originen), `apps/admin/lib/studio-native-runtime.mjs`, `studio-native-request.mjs`, `apps/admin/proxy.ts` |
| `CROUPIER_STUDIO_NATIVE_ADMIN` | `1`: Admin körs nativt på Vercel | `nativeStudioAdminEnabled()` i `studio-native-runtime.mjs`, `nativeStudio` i `configuration.mjs` |
| `CROUPIER_LAB_BASE_PATH` | `/admin-app` | `apps/admin/next.config.mjs` (`basePath`, `NEXT_PUBLIC_LAB_BASE_PATH`), `client/build.mjs`, `client/surface-bundle.mjs`, `app/layout.tsx`, `proxy.ts` |
| `CROUPIER_STUDIO_NEON_POLICY` | `1`: Neon är registret | `saved-game-policy.mjs`, `packages/navigation/game-entry.mjs` (`gameEntryEnabled`), `canonicalGame` i `configuration.mjs` och `ops/cloud/vercel-ingress.mjs`, `ops/cloud/config.mjs`, `container-entry.mjs`, `services/game/server.mjs` och talets journalkrav |
| `CROUPIER_MEDIA_STORAGE` | `blob`: privat Blob | `ops/cloud/config.mjs`, `container-entry.mjs`, `private-media-contract.mjs` och `media-runtime.mjs` (Blob är konfigurerad när `BLOB_READ_WRITE_TOKEN` finns), `services/game/server.mjs` |

Följder: `CROUPIER_LAB_UI_ORIGIN` (bara utan unified-läget), `CROUPIER_PUBLIC_GAME_PATH` (spelmotorns dokument är `/blackjack`, partnerlänken `/game`) och `CROUPIER_GENERATED_SPEECH_DIR` i talmodulerna (talet journalförs alltid i Neon) läses inte heller längre. Sedan Miljövariabler 2b står `CROUPIER_LAB_UI_ORIGIN` och `CROUPIER_PUBLIC_GAME_PATH` också i `hardcodedNames`, så vakten fäller även dem. Underhållsexporten `studio-export` är borttagen; `CROUPIER_STORAGE_MAINTENANCE` stoppar nu starten.

## Gallring och efterkontroll

<a id="att-ta-bort-i-panelen"></a><a id="att-ta-bort-ur-vercel-production"></a>

Ordningen är kompatibel kod → grön PR → verifierad deploy → borttagning av den olästa posten. En env-ändring på Render startar en deploy; kontrollera tomma bord och inga saldoreservationer före en produktionsändring. Behåll ett privat återställningsunderlag för den beställda ändringen.

**Slutfört 30 oktober 2026:** de pensionerade Vercel-flaggorna togs bort i båda projekten, de fasta databas-/medieflaggorna togs bort i båda Render-motorerna och produktionens två olästa movingnamn togs bort. Återläsningen bekräftade oförändrade övriga värden. Återställningsunderlagen finns privat under `C:/Users/jakob/dev/scoutgaming-recovery/2026-10-30/vercel-env-cleanup/`, `C:/Users/jakob/dev/scoutgaming-recovery/2026-10-30/nattarbete/` och taluppdragets privata underlag. Inga talaktiveringar ingick.

Följande identifierades i inventeringen den 29 oktober och måste återläsas innan en separat ändring:

| Kandidat | Kontroll före åtgärd |
| --- | --- |
| `CROUPIER_DEALER_IMPORT_AI` i `scoutgaming`s Preview/Development | Läses inte i dessa scope; behåll Production-posten |
| Integrationsskapade `CROUPIER_NEON_*` | Ingen produktkod läser namnen. Kontrollera projektkopplingen och att de avsiktliga databas-/Blob-värdena fungerar utan den. Att koppla bort projektet är inte att radera Neon- eller Blob-resursen |
| Previews `BLOB_READ_WRITE_TOKEN` | Inventeringen visade Encrypted. Kontrollera aktuell typ och ändra till Sensitive med samma värde om det fortfarande behövs |
| Produktionens `CROUPIER_BACKEND_ORIGIN` | En publik URL hade typen Sensitive. Kan göras Plain; detta är kosmetik och påverkar inte transporten |
| `CROUPIER_CLOUD_LAYOUT` i `croupier-v3` och `scoutgaming-preview-engine` (namnläsning 4 november) | Ingen läser den: starten slutade läsa den med layoutväljaren (4 november) och ger den inte längre till spelprocessen (5 november). Ta bort posten först efter verifierad deploy av den koden; en kvarlämnad post påverkar inget |
| `CROUPIER_ASTRID_CAMERA` och `CROUPIER_ASTRID_TRANSLATION_KEY` i `croupier-v3` (och previews motor om de finns där) | Spelarens kamera, mikrofon och transkribering är borttagna (Jakobs beslut 2026-11-05); varken starten eller spelprocessen läser eller vidarebefordrar namnen. Borttagna ur `croupier-v3` 2026-11-06 via Renders API efter deploy av #1006; previews motor har kvar `CROUPIER_ASTRID_CAMERA` tills preview kör borttagningen. Jakob återkallar OpenAI-nyckeln bakom översättningsnyckeln |

Välj efterkontroller efter den ändrade konsumenten: Admin-inloggning, lobby/launch, assistent eller Render-hälsa. Uppdatera denna guide och JSON-registret vid varje faktisk variabeländring. Panelernas antal poster ändras över tid och ska inte användas som städlista.

## Render `croupier-v3`: spelmotorn

Registerposten är `render-game`. `ops/cloud/config.mjs` validerar processmiljön vid start och vägrar starta vid fel; `node ops/cloud/start.mjs --check` provar konfigurationen utan att starta spelet. Startaren har en enda form, den som produktionen och preview kör: en publik origin bakom signerad Vercel-ingress, Neon, privat Blob och ingen disk. Driftreceptet står i [RENDER-V3](../../ops/cloud/RENDER-V3.md).

| Namn | Krav | Syfte |
| --- | --- | --- |
| `NODE_ENV` | krävs, `production` (imagen sätter) | Produktionsläge; spelens slumpport nekar då generatorer i `seeded`- och `replay`-läge ([RNG](../games/RNG.md#spelvägarna)) |
| `CROUPIER_CLOUD_LAUNCH` | krävs, `pilot` | Tillåter `start.mjs --start` |
| `CROUPIER_STREAM_LANE` | valfri; standard `lissabon-stream-lane` | Anslutnings-ID som starten ger spelprocessen (`DEFAULT_STREAM_LANE` i `ops/cloud/config.mjs`). Standardvärdet slår på spelresultat i chatten och aktiv presentation som standard; `off` stänger av dem. Tomt räknas som osatt; annat värde stoppar starten. Ingen motor har posten (borttagen 30 oktober, [kvittot](#att-ta-bort-i-panelen)), så standardvärdet gäller |
| `CROUPIER_STUDIO_NEON_POLICY`, `CROUPIER_MEDIA_STORAGE` | läses inte; fasta i koden | Neon och privat Blob är fasta ([Fasta värden](#fasta-värden)); panelposterna togs bort 30 oktober ([kvittot](#att-ta-bort-i-panelen)) |
| `CROUPIER_DATABASE` | läses inte | PostgreSQL är enda databasvägen och fast i koden. Panelposten togs bort 30 oktober ([kvittot](#att-ta-bort-i-panelen)) |
| `CROUPIER_GAME_DATABASE_URL` | krävs | Neon `scoutgaming_main`; TLS `require`, `verify-ca` eller `verify-full` (produktionen `verify-full`). Approllen `scoutgaming_main_app` via pooler, samma URL som Vercel (sedan 2026-11-05; [databasroller](DATABASE-ROLES.md)) |
| `CROUPIER_STUDIO_ENVIRONMENT_ID`, `CROUPIER_STUDIO_WORKSPACE_ID` | krävs | Samma register och scope som Vercel |
| `BLOB_READ_WRITE_TOKEN` | krävs | Privat Blob; ingen diskreserv. Saknad token stoppar starten. I produktionen sedan 2026-11-05 token till `scoutgaming-main-media` `store_2JzgrF9f6fNlHVTZ` (samma lager som Vercel) |
| `CROUPIER_PRIVATE_MEDIA_CACHE_BYTES` | valfri; standard 419430400 (400 MB) | Samma tak som i Studion för motorns nedladdade privata medier i `tmpdir()/croupier-private-media`. Sätts inte i panelen |
| `CROUPIER_VERCEL_TRANSPORT_ORIGIN` | krävs | Motorns egen adress, `https://croupier-v3.onrender.com`. Signerad ingress krävs: utan någon av de fyra ingressposterna stoppar starten, och gatewayn startar inte utan den. Det finns inget osignerat direktläge |
| `CROUPIER_PUBLIC_ORIGIN`, `PUBLIC_URL` | krävs, lika | `https://www.scoutgaming.tech`. `PUBLIC_URL` härleds inte längre från `RENDER_EXTERNAL_URL` |
| `CROUPIER_VERCEL_INGRESS_SECRET` | krävs, minst 32 byte | Samma som Vercel. Spelprocessen får det validerade värdet, inte processmiljöns |
| `BO_URL`, `LAB_PUBLIC_URL` | värdhanterad (starten → spelprocessen) | Starten läser dem inte; spelprocessen får båda lika med den publika originen. Separata BO- och Lab-hostar är borttagna |
| `CROUPIER_GAME_ORIGIN` | läses inte av starten | Hör bara till Vercels fristående spelarbygge. `CROUPIER_PUBLIC_GAME_PATH` läses inte: spelmotorns dokument är fast `/blackjack` |
| `CROUPIER_SHARED_TABLE_ENABLED` | villkorlig, `0`/`1` | Delat bord, se nästa avsnitt |
| `CROUPIER_PLAYER_ACCOUNTS` | valfri, `0`/`1` | Spelarkonton |
| `OPENCLAW_PRODUCT_SPEECH_URL`, `OPENCLAW_PRODUCT_SPEECH_TOKEN` | villkorlig, par | Director för spelchatt och genererat tal. Utan paret avvisas chatten som okonfigurerad; inspelade repliker behöver det inte. Halvt par nekar AI-tal och chatt; spelstart valideras separat |
| `CROUPIER_PRESENTATION_DIRECTOR_URL`, `CROUPIER_PRESENTATION_DIRECTOR_TOKEN` | valfri, par | Presentationsanslutning till Director |
| `OPENCLAW_TIMEOUT_MS`, `OPENCLAW_SPEECH_TIMEOUT_MS` | valfri | Tidsgränser; `OPENCLAW_SPEECH_TIMEOUT_MS=20000` på både motorn och Director före adaptiv chatt |
| `CROUPIER_GENERATED_SPEECH`, `CROUPIER_CLOUD_GENERATED_SPEECH` | villkorlig, båda `1` eller båda av | Genererat tal. Utan streaming läser ingen talväg stillbildstrion nedan; den krävs inte och vidarebefordras inte |
| `CARTESIA_API_KEY`, `RUNPOD_API_KEY`, `CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID` | villkorlig, alla tre eller ingen | Stillbildstal i den pausade talkedjan (T1, [TALKEDJA](../plans/TALKEDJA.md)); behålls tills talkedjan avgörs. Med streaming och ingen av dem är stillbildsvägen av: rörligt tal går, dealers med stillbildsprofil svarar med text (`generated_speech_still_not_configured`). Rörligt tal utan trion fungerar bara med ElevenLabs-röst; en Cartesia-röst kräver trion (annars `generated_speech_voice_not_configured`). Delvis satt nekar genererat tal; spelstart valideras separat |
| `CROUPIER_GENERATED_SPEECH_STREAMING` | villkorlig | Strömmat tal; kräver olika `CROUPIER_SPEECH_STREAM_WORKER_SECRET` och `CROUPIER_SPEECH_STREAM_TICKET_SECRET` (minst 32 tecken), `CROUPIER_SPEECH_RUNPOD_SESSION_RESERVE_USD` (högst 18) och `CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD` (högst 80, minst reserven); taken höjdes från 10 och 20 enligt Jakobs beslut 2026-11-07. Det effektiva dygnstaket är det lägsta av värdet och policyraden `croupier_studio.gpu_budget_policies`. Databasen tillåter en reservation över 10 USD och en policyrad över 60 USD först när Studio-migrering 027 är applicerad, så sätt Render-värdena över de gränserna först efter 027 |
| `CROUPIER_SPEECH_FULLFILE_RESERVE_USD` | borttagen | Helfilstalet är borttaget (Jakob 2026-11-05); koden läser och vidarebefordrar inte variabeln. Borttagen ur `croupier-v3` 2026-11-06 via Renders API |
| `CROUPIER_DEALER_SPEECH_PROFILES`, `ELEVENLABS_API_KEY` | villkorlig | Röstprofil per dealer; kräver streaming och Neon. Saknad röst ger fel, aldrig en annan dealers röst |
| `CROUPIER_SPEECH_STARTUP_DISABLED` | intern, supervisor → spelbarn | Sätts till `1` när valfri talkonfiguration är ogiltig. Nekar genererat tal utan reservröst/bank; spelstart kräver fortfarande giltig spelkonfiguration, databas och schema. Läsbar status i `/__cloud/shared-room-health`. Sätts aldrig i leverantörspanelen. |
| `CROUPIER_MOVING_SPEECH_ENABLED` | villkorlig | Rörligt tal; kräver dealerprofiler och `CROUPIER_MOVING_SPEECH_BANK_RECORDS`, `_RUNPOD_API_KEY`, `_IMAGE` (GHCR-digest), `_RELEASE_SHA256`, `_TICKET_SECRET`, `_WORKER_ORIGIN` (lika med `RENDER_EXTERNAL_URL`) samt driftväljaren med en profil per bank |
| `CROUPIER_MOVING_SPEECH_BANK_RECORDS` | villkorlig | Bankkartan: ett JSON-objekt med dealer-ID som nyckel och bankens privata manifest som värde, högst 8 dealers och 128 KiB. Varje manifest ligger under `croupier/media/dealers/<samma id>/runtime/moving-bank/`. Läses bara med `CROUPIER_MOVING_SPEECH_ENABLED=1`. Ersätter `CROUPIER_MOVING_SPEECH_BANK_RECORD` och `CROUPIER_MOVING_SPEECH_ENDPOINT_ID` (T3, 28 oktober 2026); endpointen står i dealerns driftprofil |
| `CROUPIER_MOVING_SPEECH_RUNPOD_API` | valfri, `v2` (förval) eller `v1` | RunPods kontrollplan för rörligt tal: `v2` är management-API:t `https://api.runpod.io/v2`, `v1` den gamla `rest.runpod.io/v1` som RunPod pensionerar 15 november 2026 och som bara är reservväg. Annat värde stänger av genererat tal vid start. Sätts på Render `croupier-v3` bara om v2 måste kopplas förbi ([TALKEDJA-RUNPOD](../media/TALKEDJA-RUNPOD.md#kontrollplanet-och-anropsbudgeten)) |
| `CROUPIER_STUDIO_MOVING_DRIFT_API`, `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES` | villkorlig | Samma profil-JSON som i Admin |
| `CROUPIER_VERCEL_FRONTEND_ORIGIN` | valfri | Extra betrott webbläsarursprung; tom i produktionen, då godtas den publika originen |
| `CROUPIER_ZONES_DATABASE_URL` | valfri | Skydd: nekar samma databas som game/auth, även via pooler-alias. Öppnar inga zonvägar |
| `GENERATIONS_READ_TOKENS` | valfri, sätts inte i Render | Kommaseparerade sha256-hexdigester (inte tokenvärden) av godkända bearer-token för den läsande `/api/v1/generations`-ytan i `services/game/presentation/generations-api.mjs`; bara `/mapping` svarar, övriga vägar ger 410. `services/game/server.mjs` läser processmiljön och annars `CROUPIER_ENV_FILE` eller `/etc/croupier/agent.env`. Osatt eller tomt ger 401 på allt. `ops/cloud/config.mjs` för inte vidare nyckeln till spelprocessen och mappningen är av i molnet, så i Render `croupier-v3` svarar ytan alltid 401. Rotation: lägg till eller ta bort en digest och starta om |
| `CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER`, `CROUPIER_CLOUD_BOOTSTRAP_ADMIN_PASSWORD` | första start | Skapar första administratören i en tom kontodatabas; tas bort efteråt. Ändrar aldrig ett befintligt lösenord |
| `PORT`, `HOST`, `RENDER_EXTERNAL_URL`, `RENDER_SERVICE_ID`, `RENDER_GIT_COMMIT`, `RENDER_INSTANCE_ID`, `CROUPIER_CLOUD_RUNTIME` | värdhanterad | Render och starten sätter dem; `RENDER_GIT_COMMIT` blir SHA i `/__cloud/version` |
| `DEMO_GUEST_ACCESS`, `CROUPIER_GENERATED_SPEECH_PREVIEW` | nekas | `1` stoppar starten |
| `NODE_OPTIONS`, `NODE_PATH`, `LD_PRELOAD`, `NODE_EXTRA_CA_CERTS`, `NODE_TLS_REJECT_UNAUTHORIZED`, `SSL_CERT_FILE`, `SSL_CERT_DIR` | nekas | Förs aldrig vidare: spelprocessen får ur processmiljön bara `PATH`, `TMPDIR`/`TEMP`/`TMP` och `TZ` |
| `CROUPIER_CLOUD_DATA_ROOT`, `LAB_VIDEO_ARCHIVE`, `CROUPIER_STORAGE_MAINTENANCE`, `CROUPIER_DATA_DIR`, `LAB_STUDIO_DATA_DIR`, `CROUPIER_PRESENTATION_STUDIO_DIR`, `CROUPIER_GENERATIONS_DIR`, `CROUPIER_GENERATED_SPEECH_DIR` | pensionerad | Satt värde, även tomt, stoppar starten och containern: tjänsten har ingen disk, ingen QA-mapp och inget underhållsläge (`ops/cloud/retired-storage.mjs`). Namnläsningen 4 november visar att ingen motor har dem; kontrollera namnlistan före deploy om en panel ändrats sedan dess |
| `CROUPIER_CLOUD_LAB_CHILD`, `CROUPIER_P6_QA_ROUTER`, `CROUPIER_P6_BOUNDED_TEST`, `CROUPIER_LISSABON_PROFILES`, `CROUPIER_STORAGE_EXPORT_SECRET` | läses inte | Ingen kod läser dem längre och ingen motor har dem |
| `NEXT_PUBLIC_LAB_BASE_PATH` | sätts inte | Spelmotorns videoregister läser den bara för att bilda förhandsadresser; ingen motor har posten |

`LAB_REMOTE_URL`, `LAB_REMOTE_TOKEN` och `BETTALOTTO_PARTNER_*` läses inte av spelmotorns start.

### Verifierad tal- och miljöstatus, 30 oktober 2026

Jakob har pausat Jakob-2:s genererade läppsynk. Detta är en avstämning och rensning, inte talaktivering.

- **Preview:** `scoutgaming-preview-engine` är live på `56e153b8` efter omdeployen 16:25 UTC. De tre `CROUPIER_SPEECH_STREAM_WORKER_SECRET`, `CROUPIER_SPEECH_STREAM_TICKET_SECRET` och `CROUPIER_MOVING_SPEECH_TICKET_SECRET` är olika, 64 tecken vardera och skiljer sig från produktionens. Generated/moving är av; streamingflaggan saknas. Behåll hemligheterna: de har olika konsumenter.
- **ElevenLabs:** previews nyckel är samma som produktionens och API-listan innehåller Jakob och ABYDM, inte Paow/Dragan. Det bekräftar inte överlämningens uppgift om byte till Kevins vanliga konto. Inga nycklar eller röstprofiler har bytts av avslutsgranskningen.
- **Workerautentisering:** `generated-speech-session.mjs` skickar aktuell worker-hemlighet som `input.ws_token` när en session begärs. Någon ny permanent kopia i RunPod/Vercel behövs inte för denna kodväg. Ticket-hemligheterna ligger kvar på respektive motor.
- **Callback:** mall `5dkkc3wolw`, kopplad till `zjsdlni6cn8dvo`, ändrades med Jakobs uttryckliga godkännande 16:46 UTC till `MOVING_CALLBACK_ORIGIN=https://croupier-v3.onrender.com`. Image och övrig env återlästes oförändrade. Previews separata mall ska använda previews origin; den här mallen ska inte återanvändas mellan miljöerna.
- **Rensat:** produktionens olästa `CROUPIER_MOVING_SPEECH_BANK_RECORD` och `CROUPIER_MOVING_SPEECH_ENDPOINT_ID` togs bort 16:50 UTC, 42 → 40 poster. Krypterad lokal återställningskopia finns i `C:/Users/jakob/dev/scoutgaming-recovery/2026-11-03/.cache/closeout-20261030/`. Övriga värden är oförändrade; preview hade inte dessa namn.
- **Åtkomst:** produktionens stillbildspar `zsudl8tmzcmiv1` och rörliga par `zjsdlni6cn8dvo` gav autentiserad health 200, utan pågående eller köade jobb, 16:52 UTC. Lokal RunPod-nyckel når ett annat konto än produktionens movingnyckel; generell env-synk är fel.
- **Återstår före ny aktivering:** matchad bankkarta `CROUPIER_MOVING_SPEECH_BANK_RECORDS`, dealerprofil/endpoint och faktiskt uppspelningsprov. Rörligt tal är av även i produktionen. Health 200 är inget genererings- eller läppsynkskvitto.

## Delade Blackjackrum — avgränsad inkoppling

`CROUPIER_SHARED_TABLE_ENABLED=1` slår på delade bord i spelmotorn: Postgres, befintlig Studio-repository och scope, samma appägda pool och demoplånbok. Saknade schema 008/009/010 stoppar starten; starten installerar inget. Ursprung följer `CROUPIER_VERCEL_FRONTEND_ORIGIN` och `CROUPIER_PUBLIC_ORIGIN`/`PUBLIC_URL`; i enkel-origin-layouten godtas den publika originen (PR #442, `cc415cd8`). Rumsvägarna routas i `vercel.json` (`/shared-room/*`) och `platform-routing.mjs` (`/api/shared-room/*`).

**Regel:** produktionens `croupier-v3` kör `=1` sedan O03 (satt 2026-10-28 13:52Z, deploy `dep-dbgvsc5g1s2s73cdoqkg` på `5f5bc88d`), satt med Jakobs separata godkännande efter verifierad readiness; preview kör `=1` sedan 27 oktober 2026. Flaggan ändras aldrig som bieffekt av ett prov. F11:s överlapp/återanslutning är [driftverifierade på e8d0b935](../plans/organisation/F11-DRIFTKVITTO.md); en kod- och schemakompatibel release har ingen generell F11-spärr med tomma bord. Flaggbyte och tillämpliga publicerings-/konfigurationsbyten kräver fortfarande tomma bord. Återgången (flaggan `0` och låst deploy) står i [ENVIRONMENT-RESTORATION](ENVIRONMENT-RESTORATION.md#återställ-den-samlade-produkten). Kontrollera `/__cloud/health` efter varje ändring. `/__cloud/shared-room-health` är inte publikt nåbar (gatewayen svarar 421 utanför Vercel-ingressen, och Vercel routar inte `/__cloud/*`); bordet kontrolleras i stället med en spelad hand och loggarna (`shared_room_runtime_unavailable`, som startarens diagnostiklista släpper igenom till Render-loggen).

## Driftväljarens API

<a id="driftvaljarens-api"></a>

Servern registrerar driftväljaren för rörligt tal bara med `CROUPIER_STUDIO_MOVING_DRIFT_API=1` och `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES`: en JSON-array med 1–8 profiler, var och en med exakt `id`, `label`, `dealerId`, `endpointId`, `releaseDigest` och `bankHash`. En profil per dealer: `id`, `dealerId` och `endpointId` är unika, så två dealers delar aldrig endpoint. Admins API styr en dealer per anrop: Taldrift på dealerns sida skickar `?dealerId=` vid läsning och `dealerId` i skrivningen. Med en profil får dealern utelämnas; med flera ger ett anrop utan dealer 400 och en dealer utan profil 422. Admins katalog (`/admin/_data/catalog`, fältet `movingSpeech.dealerIds`) listar dealers vars profil har ett `bankHash` på 64 hex, utan endpoint eller hashar; bara de dealerna kan få "Begär AI-tal" med en rörlig referens under **Röst och tal** (motorn kontrollerar banken vid start). Fel eller saknad konfiguration ger stängt API (503) utan att påverka resten av Admin. Flaggan startar ingen provider; `connected:true` kräver en färsk executor i samma databas, annars tillåts bara Av.

För spelmotorn krävs dessutom `CROUPIER_MOVING_SPEECH_ENABLED=1` och exakt en profil för varje dealer i `CROUPIER_MOVING_SPEECH_BANK_RECORDS`, och ingen profil utan bank. Varje profils `releaseDigest` är lika med `CROUPIER_MOVING_SPEECH_RELEASE_SHA256`, `endpointId` är dealerns egen endpoint (`[a-z0-9]{6,64}`) och `bankHash` är bankarkivets SHA-256 (`archive.sha256` i dealerns manifest), som motorn kontrollerar vid start. Samma profil-JSON sätts på Vercel och Render. Driftläget sparas per dealer i miljöns rad (`state.dealers.<dealerId>`), utan ny migrering. Lagret mäter som databasen (`octet_length(state::text)`) och stannar vid 28 KiB för raden och 3 400 byte per dealer, så en full dealer aldrig spärrar en annan; en rad från före T3 ersätts vid första skrivningen och alla dealers börjar i Av. Budgeten är per dealer (`<dealerId>-test-20261017`, Dragans befintliga `dragan-test-20261017` oförändrad); dygnstaket är miljöns och delas. Tabellen `croupier_studio.moving_drift_control` kräver SELECT, INSERT och UPDATE för runtime-rollen: approllen `croupier_game_app` (`croupier_staging_app` i preview) enligt matrisen i [databasrollerna](DATABASE-ROLES.md); i produktionen beviljar Studios grant-fil den körd som tabellens ägare `neondb_owner`. Fram till rollbytet är runtime-rollen `croupier_game` (beviljat i produktionen 19 oktober 2026). Av i Admin är den ordinarie stoppvägen.

## Studio-workern `scoutgaming-studio-worker`

Registerposten är `render-studio-worker`; inställningarna står i `services/studio-worker/render.yaml`. Tjänsten `srv-dbmgohdbedkc73e2lc90` skapades 2026-11-06 via Renders API med de fem krävda namnen; `RUNWAY_API_KEY` sattes 2026-11-06 på Jakobs ja. Guide: [workerns README](../../services/studio-worker/README.md).

| Namn | Krav | Syfte |
| --- | --- | --- |
| `STUDIO_WORKER_DATABASE_URL` | krävs, sätts privat | Workerns egen roll `<databas>_worker` (`scoutgaming_main_worker` i produktionen, `croupier_staging_worker` i preview), pooler-värd, `sslmode=verify-full`. Rollen har bara `SELECT, UPDATE` på `croupier_studio.studio_jobs` och `SELECT` på `studio_job_cancellations` ([rollerna](DATABASE-ROLES.md#studio-workerns-roll)); starten nekar varje annan roll. Aldrig `CROUPIER_GAME_DATABASE_URL` |
| `CROUPIER_STUDIO_ENVIRONMENT_ID`, `CROUPIER_STUDIO_WORKSPACE_ID` | krävs | Studios scope, samma som Vercel och `croupier-v3` (`production`/`croupier`) |
| `BLOB_READ_WRITE_TOKEN` | krävs, sätts privat | Miljöns privata lager (`scoutgaming-main-media`): journal och artefakter under `croupier/jobs/<id>/`, filmbanken läses ur `croupier/bank/<bank>/` |
| `STUDIO_WORKER_TOKEN` | krävs, sätts privat | Bearer-token för `/status` och `/wake`, minst 32 tecken (slumpat 2026-11-06, läses i Render vid behov); `/healthz` är öppen och visar bara läge och version |
| `RUNWAY_API_KEY` | villkorlig, sätts privat | Betalda jobbtyper: snabbläget ger den till sin stegprocess bara för ett betalt steg med `send`. Eko-jobbet behöver ingen. Satt 2026-11-06 (Jakobs ja) |
| `STUDIO_WORKER_ADMIN_TOKEN` | villkorlig, sätts privat, satt 2026-11-06, gäller från nästa deploy av workern (manuell eller merge som träffar dess `buildFilter`) | Bearer-nyckeln till Admins importväg för snabbjobbet (`kinds/snabb.mjs`, steget `import`); samma värde som i Vercel `scoutgaming`. Används bara i workerns egen process, aldrig i en stegprocess. Utan den listar planen importen som saknad |
| `CROUPIER_PUBLIC_ORIGIN` | villkorlig, satt 2026-11-06, gäller från nästa deploy av workern | Admins publika ursprung (`https://www.scoutgaming.tech` i produktionen), dit importsteget går; ett https-ursprung (ett avslutande snedstreck normaliseras bort, en sökväg eller fråga stoppar starten) |
| `STUDIO_STEP_PIN` | villkorlig, inte satt | `1` låser dessutom ett snabblägessteg med `taskset` till lika många kärnor som dess trådgräns, med början på en förskjutning ur pid. Utan den begränsas bara trådarna: containerns CPU-kvot och högst en per GiB minne, som `SNABBLAGE_TRADAR` och OpenMP/BLAS/numexpr/libuv-namnen i stegprocessen (`kinds/snabblage.mjs` `stepCommand`). De sätts aldrig i panelen |
| `PORT`, `RENDER_GIT_COMMIT` | värdhanterad | Lyssningsport och versionen i `/healthz` |
| `RENDER_SERVICE_ID`, `RENDER_INSTANCE_ID` | värdhanterad | Början av `worker_id` (`lib/config.mjs` `workerKey`, annars värdnamnet): en ny process känner igen ett jobb som en död process på samma tjänst lämnade, och avslutar det efter 240 s utan livstecken i stället för efter leasen |
| `RUNWAY_API_KEY_DESKTOP` | nekas | Stoppar starten |

## Director `croupier-lab-director`

Registerposten är `render-openclaw-director`; standardvärden står i Blueprint `services/openclaw/lab/render.yaml`.

| Namn | Krav | Syfte |
| --- | --- | --- |
| `LAB_API_TOKEN` | krävs (Blueprint genererar) | Directors eget API |
| `OPENCLAW_API_KEY` (alias `OPENCLAWAPI_KEY`) | krävs (från Gateway) | Gatewayns nyckel; inom samma källa vinner det kanoniska namnet |
| `OPENCLAW_PRODUCT_SPEECH_TOKEN` | villkorlig, sätts privat | Spelmotorns talrelä; samma värde som på `croupier-v3`, skilt från `LAB_API_TOKEN` |
| `OPENCLAW_HOSTPORT` eller `OPENCLAW_BASE_URL` | krävs ett av dem | Gatewayns adress (Blueprint hämtar `hostport` från Gateway) |
| `HOST`, `PORT`, `LAB_DATA_DIR` | valfri | `0.0.0.0`, `4188`, `/data/catalog` |
| `OPENCLAW_AGENT`, `OPENCLAW_CHAT_AGENT`, `OPENCLAW_SPEECH_AGENT` | valfri | OpenClaw-rollerna `openclaw/croupier-director`, `openclaw/croupier-chat`, `openclaw/croupier-speech` (Blueprint och kodens standard) |
| `OPENCLAW_TIMEOUT_MS`, `OPENCLAW_SPEECH_TIMEOUT_MS` | valfri | Råd 8000 ms (spelarchattens råd får minst 6000 ms i koden oavsett värdet); tal 20000 ms tillsammans med spelmotorn |
| `OPENCLAW_SPEECH_ROUTING`, `OPENCLAW_SPEECH_DEEP_MODEL` | valfri | `adaptive` använder Luna för första svaret och tillåter högst en fördjupning med `gpt-6.1-sol` för alla dealerprofiler. Äldre uttryckliga `gpt-6-sol`-val stöds; kodens standard för routing är `fixed` |
| `OPENCLAW_DASHBOARD_ENABLED` | valfri | Gatewayns inloggning via Director |
| `OPENCLAW_STUDIO_ADMIN_DEVICE_KEY` | valfri, hemlig | Ed25519-nyckel (base64 PKCS8) för Admins modellval; bara på Director |
| `OPENCLAW_DASHBOARD_ORIGIN`, `OPENCLAW_DASHBOARD_ALLOW_LOOPBACK` | valfri | Utan origin används `RENDER_EXTERNAL_URL` (värdhanterad) när `OPENCLAW_DASHBOARD_ENABLED=true`; loopback bara lokalt |
| `LAB_COMPANION_ENABLED`, `LAB_COMPANION_FUN_ENABLED` | valfri, sätts på Director | Operatörschattens persona/humor; bara `false` stänger av. Den pensionerade labbchatten använder dem inte längre |
| `OPENCLAW_PRODUCT_SPEECH_URL` | valfri, bara lokalt | Directors egen relämottagare i labbet; sätts inte på Render |
| `LAB_REMOTE_URL`, `LAB_REMOTE_TOKEN` | nekas | Lokalt fjärrläge som skickar vidare till en annan Director; stänger av Gateway-inloggningen och sätts aldrig på Render |

`fixed` är även återställningsläget för en enda modellpassering. Adaptiv
JSON-transport kräver en fast JSON-instruktion i indata, eftersom den pinnade
Gatewayen flyttar systemtexten till Responses `instructions`.

Directors läsare är `packages/director/configuration.mjs` (`DIRECTOR_ENV_KEYS`). Blueprint deklarerar `OPENCLAW_PRODUCT_SPEECH_TOKEN` och `OPENCLAW_STUDIO_ADMIN_DEVICE_KEY` med `sync: false` och `OPENCLAW_SPEECH_TIMEOUT_MS` med `20000`; de hemliga värdena sätts bara i panelen.

## Gateway `croupier-lab-openclaw`

Privat tjänst; registerposten är `render-openclaw-gateway`.

Gatewayns privata sökhjälp läser fortsatt `LAB_COMPANION_ENABLED` och
`LAB_COMPANION_WEB_ENABLED` (valfria, sätts på Gateway; bara `false` stänger av
sökning). Dashboard-handoff har sitt separata behörighetskontrakt.

| Namn | Krav | Syfte |
| --- | --- | --- |
| `OPENCLAW_API_KEY` (alias `OPENCLAWAPI_KEY`) | krävs, sätts privat | Gatewayns lösenord; samma som Director och Studio |
| `OPENCLAW_MODEL_API_KEY` | krävs, sätts privat | Modelleverantörens nyckel |
| `OPENCLAW_MODEL_BASE_URL`, `OPENCLAW_MODEL_ID`, `OPENCLAW_MODEL_API` | valfri | `https://api.openai.com/v1`, `gpt-6.1-sol`, `openai-responses`. Gäller nya konfigurationer; en sparad `openclaw.json` behåller sina rollmodeller tills de byts i Admin. Resonemang ställs i den sparade agentkonfigurationen, se [OpenClaw-drift](../AI/openclaw/DEPLOYMENT.md#modeller-och-resonemang) |
| `OPENCLAW_GATEWAY_PORT`, `OPENCLAW_STATE_DIR`, `OPENCLAW_CONFIG_PATH` | valfri | `18789`, `/data/openclaw`, `/data/openclaw/openclaw.json` |
| `OPENCLAW_DASHBOARD_ORIGIN` | valfri | Directors exakta HTTPS-origin utan `/openclaw` |
| `OPENCLAW_DASHBOARD_ALLOW_LOOPBACK` | valfri | Bara lokalt |
| `CROUPIER_SPEECH_VISION` | valfri, sätts i panelen | Bildstöd i talet, opt-in; Blueprint deklarerar den med `sync: false` och värdet sätts i panelen |

`OPENCLAW_STATE_DIR` sätts vid behov i Gatewayns Render-panel och är annars
`/data/openclaw`. Starten använder även denna rot för att känna igen den
pensionerade socialrollens kanoniska sökvägar; arbetsfiler och sessioner
bevaras på disk. Se [OpenClaw-drift](../AI/openclaw/DEPLOYMENT.md).

## Preview: skillnader mot produktionen

Preview, den tidigare stagingen (se [START-HERE](../../START-HERE.md#preview)), använder samma namn som produktionen men egna värden. Den behålls efter O03.

- **Vercel `scoutgaming-preview`:** egen `CROUPIER_GAME_DATABASE_URL` till `croupier_staging` med rollen `croupier_staging_app`, eget scope (`staging_k06_k07`/`croupier`), egen Blob-token till `store_7E06N1P4w9Mu1dZD`, egen ingresshemlighet och `CROUPIER_PUBLIC_ORIGIN=https://preview.scoutgaming.tech`. `CROUPIER_BACKEND_ORIGIN` pekar på previewmotorns oförändrade Render-adress. AI-bilder har eget API-värde och dagstak (20, mot produktionens 12). Håll hemligheter Sensitive och kontrollera databasidentiteten med readiness, inte en gammal panelräkning.
- **Render `scoutgaming-preview-engine`** (`srv-dbf61l0m7kps73ft7mk0`, hette `croupier-k06-k07-staging` till 2026-10-29; adressen `croupier-k06-k07-staging.onrender.com` är oförändrad): samma namn som `croupier-v3` med previews adresser och hemligheter, `CROUPIER_SHARED_TABLE_ENABLED=1`, AI- och talflaggor av (egna talhemligheter finns, generated/moving är av; namnen och ordningen för att slå på den med Kevins RunPod- och ElevenLabs-konton står i [TALKEDJA-RUNPOD](../media/TALKEDJA-RUNPOD.md#aktivera)) och bootstrap-inloggningen borttagen.
- **Paow i preview (planerat, inte satt):** Render `scoutgaming-preview-engine` får `CROUPIER_MOVING_SPEECH_ENABLED=1`, `CROUPIER_MOVING_SPEECH_BANK_RECORDS={"paow":<manifest>}`, en driftprofil `paow` (egen endpoint i Kevins RunPod-konto, `releaseDigest` = `CROUPIER_MOVING_SPEECH_RELEASE_SHA256`, `bankHash` = bankarkivets SHA-256), `CROUPIER_MOVING_SPEECH_IMAGE` och `_RELEASE_SHA256` ur publiceringskvittot, `_WORKER_ORIGIN=https://croupier-k06-k07-staging.onrender.com`, `_RUNPOD_API_KEY` (Kevins konto), `_TICKET_SECRET`, `ELEVENLABS_API_KEY` (Kevins konto) och `CROUPIER_DEALER_SPEECH_PROFILES=1`, som `CROUPIER_MOVING_SPEECH_ENABLED=1` kräver och som i sin tur kräver streaming (`CROUPIER_GENERATED_SPEECH=1`, `CROUPIER_CLOUD_GENERATED_SPEECH=1`, `CROUPIER_GENERATED_SPEECH_STREAMING=1`; Neon är fast, `ops/cloud/config.mjs`). Vercel `scoutgaming-preview` får samma `CROUPIER_STUDIO_MOVING_DRIFT_API`/`_PROFILES`. Inga nya namn. Steg för steg: [PAOW-BANK-KORNING](../media/PAOW-BANK-KORNING.md).
- Agenternas Admin-inloggning till preview ligger under `STAGING_ADMIN_LOGIN_UN` och `STAGING_ADMIN_LOGIN_PW` i gitignorerad `.env.local`. Webbläsaragenternas inloggning när de granskar sidorna på www ligger i samma fil under `LLM_LOGIN_UN` och `LLM_LOGIN_PW` (satt 2026-11-07). Ingen kod läser dem; de är inga tjänstevariabler.

## Övriga poster i registret

| Registerpost | Namn | Status |
| --- | --- | --- |
| `local-check-environments` | `VERCEL_TOKEN` (eller `VERCEL_TOKEN_SCOUTGAMING` när den saknas), `RENDER_API_KEY`, `CROUPIER_GAME_DATABASE_URL`, `CROUPIER_PREVIEW_DATABASE_URL`, `BLOB_READ_WRITE_TOKEN`, `PREVIEW_BLOB_READ_WRITE_TOKEN` | `node tools/check-environments.mjs [--environment <id>] [--env-file .env.local] [--report <fil>]` jämför manifestet `tools/environments.json` (branch, Vercel-projekt, Render-tjänster, Neon-identitet, Blob-lager per miljö) med plattformarna: branch-head mot det Vercels domän servar och mot Renders körande commit (`/__cloud/version`) och senaste deploy, variabelnamn per tjänst mot detta register (namn som tjänstens Dockerfile sätter med `ENV` räknas som satta), lagrets projektkoppling, storlek och antal objekt, alla lager i Vercel-teamet mot manifestet (okänt lager blir varning), registrets sökvägar ur `media/blob-index.json` i miljöns lager och lagrets innehåll räknat per roll under `croupier/media/` med miljöns Blob-token (`blob.tokenVariable`: `BLOB_READ_WRITE_TOKEN` för main, `PREVIEW_BLOB_READ_WRITE_TOKEN` för preview; bara lokalt och, som `RENDER_API_KEY`, ignorerade under GitHub Actions), domän → projekt → branch och migreringsledgern via `check-migration-readiness.mjs` med miljöns databasadress. Bara läsning, avvikelser som varningar (exit 0), hemligheter används för anropen och skrivs aldrig ut (inga objektlistor eller URL:er, bara räkningar); saknad nyckel hoppar över sin kontroll. `VERCEL_TOKEN_SCOUTGAMING` är namnet Jakobs `.env.local` använder för samma Vercel-token och läses bara när `VERCEL_TOKEN` saknas. `--keyless` läser inga nycklar. I `.github/workflows/environments.yml` körs jobbet `keyless` nattligen och manuellt utan secrets, och jobbet `cloud` bara manuellt på `main` i GitHub Environment `kretslopp-moln` med enbart `VERCEL_TOKEN` ([steg](CLOUD-DELIVERY.md#miljökontroll)). `RENDER_API_KEY` läggs aldrig i GitHub; under GitHub Actions (`GITHUB_ACTIONS`, satt av plattformen) ignoreras den, och Render-kontrollerna rapporteras som hoppade med noten "körs lokalt" |
| `local-studio-export-test` | `STUDIO_EXPORT_URL` | Valfri, bara lokalt: Studios exportprov (`apps/studio/test/export-render.test.mjs`) använder en Studio som redan kör på den adressen i stället för att starta en egen (till 7 november 2026 `VIDEO_STUDIO_EXPORT_URL`). Ingen hemlighet; sätts aldrig i CI, Vercel eller Render |
| `local-render-deploy` | `RENDER_API_KEY` | `tools/render-deploy.mjs` deployar en låst commit till en Render-tjänst. Nyckeln läses bara ur gitignorerad `.env.local` i denna checkout eller, i en worktree, huvudcheckouten (inte ur processmiljön), används för Render-anropen och skrivs aldrig ut. Körs bara lokalt, aldrig i CI |
| `local-blob-mirror` | `BLOB_READ_WRITE_TOKEN_CROUPIER_MEDIA_PRIVATE`, `RENDER_API_KEY` | `tools/blob-mirror.mjs` speglar ett helt Blob-lager till återställningsmappen med SHA-256-kvitto per objekt och bara läsning mot lagret ([spegling](../storage/BLOB-NEON.md#spegling-av-ett-lager-till-återställningsmappen)). Lagrets token läses ur variabeln som `--token-env` namnger, i env-filen som `--env-file` anger eller processmiljön. `BLOB_READ_WRITE_TOKEN_CROUPIER_MEDIA_PRIVATE` håller token till `croupier-media-private` och sätts bara i gitignorerad `.env.local`, av `--save-token-from-render`, som läser `BLOB_READ_WRITE_TOKEN` i Render `croupier-v3` med `RENDER_API_KEY` ur samma fil. Sedan omkopplingen 2026-11-05 håller `croupier-v3` det nya lagrets token, så kopian i `.env.local` (satt 2026-11-05) är den enda lokala vägen till det gamla lagret; `--expect-store` nekar en token till fel lager. Värden skrivs aldrig ut. Körs bara lokalt, aldrig i CI, Vercel eller Render |
| `local-neon-snapshot` | `NEON_API_KEY` | Neon-API-nyckel för en manuell grensnapshot (`POST /api/v2/projects/{project_id}/branches/{branch_id}/snapshot`) före ett destruktivt produktionssteg och för Neons REST-API i övrigt (anslutningsadresser, roller). Bara i gitignorerad `.env.local` på Jakobs dator (sedan 2026-11-05 på stationära), aldrig i GitHub; inget spårat verktyg läser den. Saknas den tas snapshoten i Neon-konsolen eller med Neon MCP `create_snapshot` |
| `local-ren-produktion` | `SCOUTGAMING_MAIN_MIGRATOR_URL`, `SCOUTGAMING_MAIN_APP_URL`, `SCOUTGAMING_MAIN_READONLY_URL`, `SCOUTGAMING_MAIN_WORKER_URL` | Adresserna till produktionens databas `scoutgaming_main` per roll ([databasroller](DATABASE-ROLES.md#4-ny-databas-scoutgaming_main)), bara i gitignorerad `.env.local` på Jakobs dator, aldrig i GitHub eller chatt. Migratorns adress har direkt värd och används för migreringar och rollfiler; app- och läsrollens har pooler-värd och är samma värden som `CROUPIER_GAME_DATABASE_URL` i Render `croupier-v3` och Vercel `scoutgaming` respektive GitHub-secreten. Studio-workerns roll (skapad 2026-11-06) har pooler-värd och samma värde som `STUDIO_WORKER_DATABASE_URL` i workern; talköraren (`local-tal-korare`) läser `SCOUTGAMING_MAIN_WORKER_URL` när `STUDIO_WORKER_DATABASE_URL` saknas, och tåget (`local-merge-train`) läser den för sin kontroll av `studio_jobs`. Alla har `sslmode=verify-full`. I övrigt läser inget spårat verktyg namnen: värdet ges till kommandot som `CROUPIER_GAME_DATABASE_URL` i terminalen (readiness som läsrollen, `runtime-media-import-run.mjs plan`/`apply` och andra dataverktyg som approllen, `--apply` som migratorn). Övriga nycklar för planen Ren produktion står i sina poster: `VERCEL_TOKEN_SCOUTGAMING` och `PREVIEW_BLOB_READ_WRITE_TOKEN` i `local-check-environments`, `BLOB_READ_WRITE_TOKEN_CROUPIER_MEDIA_PRIVATE` i `local-blob-mirror` och `NEON_API_KEY` i `local-neon-snapshot` |
| `github-actions-tooling` | `CROUPIER_GAME_DATABASE_URL` och `CROUPIER_PREVIEW_DATABASE_URL` (repository secrets), `CROUPIER_MIGRATION_CONFIRM`; `VERCEL_TOKEN` (teambegränsad med utgångsdatum; bara secret i GitHub Environment `kretslopp-moln` för miljökontrollens jobb `cloud`, aldrig repository secret: repot är publikt och kollaboratörer med skrivrätt kan köra workflows på egna brancher). `RENDER_API_KEY` ger full kontoåtkomst och läggs aldrig i GitHub, varken som repository- eller environment-secret | Jobbet `migration-readiness` i `.github/workflows/croupier.yml` kör `tools/check-migration-readiness.mjs`. Vid push eller manuell körning på branchen `preview` och PR med bas `preview` läser det previews migreringsledger med `CROUPIER_PREVIEW_DATABASE_URL`, som stegen ger skriptet som `CROUPIER_GAME_DATABASE_URL`; saknas den secreten fallerar jobbet i stället för att läsa produktionen. Alla andra körningar läser produktionens ledger med `CROUPIER_GAME_DATABASE_URL`. Båda secrets ska hålla miljöns läsroll, `croupier_staging_readonly` respektive `scoutgaming_main_readonly`, aldrig app- eller ägarrollen ([databasroller](DATABASE-ROLES.md)). `CROUPIER_GAME_DATABASE_URL` håller `scoutgaming_main_readonly` sedan 2026-11-05; previews byte görs av Jakob, till dess håller den `croupier_staging_app`. Kontrollen använder dessutom lästransaktioner. Preview-secreten sätts i GitHub mot avsedd stagingdatabas; ett befintligt secret-namn bevisar inte rätt anslutningsmål. `CROUPIER_MIGRATION_CONFIRM=apply-pending` sätts bara i den terminal där Jakob kör `--apply`, aldrig i CI eller Vercel |
| `local-runtime-media-import` | `CROUPIER_STUDIO_ENVIRONMENT_ID`, `CROUPIER_STUDIO_WORKSPACE_ID`, `CROUPIER_GAME_DATABASE_URL`, `CROUPIER_RUNTIME_IMPORT_CONFIRM` | `ops/neon-studio/runtime-media-import-run.mjs` lägger till rader från repots mediefiler i runtime-katalogen och nekar en plan som skulle ta bort eller ändra lagrade rader, alltså varje import mot produktionens katalog ([lagringsguidens avvecklingsordning](../storage/BLOB-NEON.md#avveckling-av-produktdata-och-original)). Scope krävs alltid; `prepare` läser ingen databas, `plan` läser och `apply` skriver bara när `CROUPIER_RUNTIME_IMPORT_CONFIRM` är den granskade planens `planHash`. Sätts bara i Jakobs terminal, aldrig i CI, Vercel eller Render |
| `local-republish-rooms` | `CROUPIER_GAME_DATABASE_URL`, `CROUPIER_STUDIO_ENVIRONMENT_ID`, `CROUPIER_STUDIO_WORKSPACE_ID`; `CROUPIER_REPUBLISH_CONFIRM` krävs vid `--apply` | `tools/republish-rooms.mjs` (L3 PR 4) publicerar om bolag vars aktuella paket saknar `rooms` (pkg+1; kräver Studio 023 och kolumnen). Standard är provkörning, även utan `--dry-run`. Skrivning kräver `--apply` och exakt `<databas>/<environment>/<workspace>` i `CROUPIER_REPUBLISH_CONFIRM`; kontrolleras mot läst mål. Sätts bara i Jakobs terminal för körningen, aldrig i CI, Vercel eller Render; ta bort bekräftelsen efteråt. Mål och ordning finns i [återställningsguiden](ENVIRONMENT-RESTORATION.md) |
| `local-seed-studio-registry` | `CROUPIER_GAME_DATABASE_URL`, `CROUPIER_STUDIO_ENVIRONMENT_ID`, `CROUPIER_STUDIO_WORKSPACE_ID` | `tools/seed-studio-registry.mjs` sår registrets grunddokument `project` och `administration` för scopet i en databas som byggts från schemat ([ny databas utan dump](ENVIRONMENT-RESTORATION.md#ny-databas-utan-dump)); bara saknade dokument skapas. Variablerna läses ur terminalen eller ur filen som `--env-file` anger; samma namn med annat värde i båda nekas. Approllens eller migratorns URL. `--dry-run` läser bara; skrivning kräver `--actor`. Värdena skrivs aldrig ut. Sätts bara i Jakobs terminal, aldrig i CI, Vercel eller Render |
| `runpod-gpu-worker` | `NVIDIA_DRIVER_CAPABILITIES`, `MOVING_CALLBACK_ORIGIN`, `MOVING_BANK_STORE` | GPU-workern på RunPod (`services/moving-gpu-worker`); endpoint, nyckel och mallens miljö hanteras i RunPod och läses inte härifrån. `MOVING_CALLBACK_ORIGIN` måste vara spelmotorns exakta origin (`https://croupier-v3.onrender.com`, i preview `https://croupier-k06-k07-staging.onrender.com`, alltså en mall per miljö); mall `5dkkc3wolw` är rättad och återläst mot `croupier-v3` den 30 oktober 16:46 UTC. Endpoints i Kevins RunPod-konto med våra images: se [TALKEDJA-RUNPOD](../media/TALKEDJA-RUNPOD.md) |
| `local-lab-openclaw` | Mallen `services/openclaw/lab/.env.example` | Lokala verktyg; ingen lokal produktstart läser den. Den inaktuella `apps/admin/.env.example` raderades 2026-10-29. `CROUPIER_ZONES_DATABASE_URL` (Zones-projektet är raderat) och namnen som bara den mallen listade togs samtidigt bort ur posten |
| `local-dealer-factory-speech` | `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `OPENAI_API_KEY`, `RUNPOD_API_KEY` | Dealer Factorys talkommandon (`cli.py speech`, `speech-runpod` och `speech-series`) i Jakobs terminal med fabrikens gitignorerade `.env`, aldrig i CI, Vercel eller Render. ElevenLabs-nyckeln och röst-id:t gör replikens ljud; `OPENAI_API_KEY`, om den finns, avlyssnar ljudet mot exakt text. `RUNPOD_API_KEY` läses bara av `speech-runpod --endpoint` och `speech-series --endpoint`, som skickar bakjobb till en RunPod Serverless-endpoint med `services/moving-gpu-worker` och läser dess status; `--job-out` behöver ingen RunPod-nyckel. Värden skrivs aldrig i journal, deklaration eller jobbfil |
| `local-tal-korare` | `STUDIO_WORKER_DATABASE_URL` (eller `SCOUTGAMING_MAIN_WORKER_URL`), `BLOB_READ_WRITE_TOKEN`, `CROUPIER_STUDIO_ENVIRONMENT_ID`, `CROUPIER_STUDIO_WORKSPACE_ID`, `JAKOB_ADMIN_LOGIN_UN`, `JAKOB_ADMIN_LOGIN_PW`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | Talköraren ([workerns README, Tal](../../services/studio-worker/README.md#tal)) på Jakobs dator med NVIDIA-GPU, Docker och WSL, aldrig i CI, Vercel eller Render. Namnen läses ur processmiljön eller gitignorerad `.env.local` (i en worktree huvudcheckoutens) och skrivs aldrig ut. Workerns databasroll hämtar tal-jobben ur samma kö som Render-workern (en annan roll nekas); Blob-token läser kedjans leverans och skriver jobbets journal; scopet är som förval `production`/`croupier`. Admin-inloggningen används av uppladdningen (`tal-upload.mjs`, också fristående) bara när ingen sparad session finns. `ELEVENLABS_API_KEY` ges bara till den betalda talserien (`--pay-elevenlabs`); `ELEVENLABS_VOICE_ID` är rösten när varken jobbet eller `--rost` anger någon |
| `local-merge-train` | `SCOUTGAMING_MAIN_WORKER_URL` (eller `STUDIO_WORKER_DATABASE_URL`) | Tåget (`tools/merge-train.mjs`, [AGENTS](../../AGENTS.md#leverans-och-merge)) på Jakobs dator, aldrig i CI, Vercel eller Render. Precis före mergen läses adressen ur processmiljön eller gitignorerad `.env.local` (i en worktree huvudcheckoutens) och en läsande räkning av köade och pågående `croupier_studio.studio_jobs` körs som Studio-workerns roll (läsrollen saknar rättighet på tabellen); en annan databas än `scoutgaming_main` nekas. Värdet skrivs aldrig ut |
| `local-emil-provider-check` | `EMIL_RUNPOD_API_KEY`, `EMIL_RUNPOD_ENDPOINT_ID`, `EMIL_CARTESIA_API_KEY`, `EMIL_ELEVENLABS_API_KEY`, `EMIL_GEMINI_API_KEY` | `node tools/check-provider-profile.mjs --profile <scoutgaming\|emil> --env-file <fil>` läser bara den valda filen och nekar blandade par. `RUNPOD_ENDPOINT_ID` är inget alias |
| `vercel-zones-qa` | `CROUPIER_ZONES_*` | Historik: projektet `croupier-player-preview-qa` raderades 8 oktober 2026 |

`RENDER_API_KEY` i `.env.local` ger agenter läsning av Render-konfiguration via REST. Den används inte av produktkoden men läses av tre spårade verktyg och står därför i registret: den läsande miljökontrollen `tools/check-environments.mjs` (`local-check-environments`), den commitlåsta deployen `tools/render-deploy.mjs` (`local-render-deploy`) och lagerspeglingens tokenhämtning `tools/blob-mirror.mjs` (`local-blob-mirror`). Alla använder den bara lokalt, eftersom nyckeln ger full kontoåtkomst och aldrig läggs i GitHub. Miljökontrollens andra nyckel, `VERCEL_TOKEN` (Vercel CLI:s token), används lokalt och som enda secret i GitHub Environment `kretslopp-moln`; lokalt godtar kontrollen också namnet `VERCEL_TOKEN_SCOUTGAMING` ur `.env.local` när `VERCEL_TOKEN` saknas.

## Databasidentiteter bakom adresserna

Registerposten `local-atlas-observation` avser den explicita läsexporten
[`tools/system-map/export-observation.mjs`](../../tools/system-map/export-observation.mjs).
`CROUPIER_PREVIEW_DATABASE_URL` krävs vid `--environment preview`,
`CROUPIER_GAME_DATABASE_URL` vid `--environment production`. Värdet är miljöns
approlls adress och sätts i Jakobs terminal eller privat `.env.local` (lokalt,
aldrig GitHub-secreten med samma namn, som efter rollbytet håller läsrollen och
inte når exportens tabeller; se
[databasroller](DATABASE-ROLES.md#migreringar-och-readiness-efter-bytet)), aldrig i
Atlas-HTML eller målfilen.
Ingen ny leverantörsvariabel införs. Exporten kräver dessutom en granskad
privat målfil med exakt endpoint, databas, metadata-scope, bolag och spelbord;
adressens värd/databas och lästransaktionens databas måste stämma.
En befintlig approll blir inte en läsroll; exporten använder uttrycklig
`REPEATABLE READ READ ONLY` och avslutar med rollback. Se
[Atlas-guiden](../../tools/system-map/README.md#avgränsad-läsexport-från-neon).

Produktionens `CROUPIER_GAME_DATABASE_URL` (Vercel, Render, GitHub-secret) ska peka på Neon `croupier-production` `wandering-hill-60561912`, branch `main` `br-flat-fog-b161a6r8`, endpoint `ep-fragrant-meadow-b1qzb0qv` och databas `scoutgaming_main` (sedan 2026-11-05). Rollen är `scoutgaming_main_app` i Vercel och Render och `scoutgaming_main_readonly` i GitHub-secreten; migratorn `scoutgaming_main_migrator` används bara lokalt för migreringar ([databasroller](DATABASE-ROLES.md)). Den tidigare databasen `croupier_game` och dess roller ligger kvar orörda till planens fas 5; ingen tjänst ansluter dit.

Previews ska peka på Neon `scoutgaming-preview` `red-violet-36066351`, branch `main` `br-plain-voice-b9yu49xi`, endpoint `ep-billowing-surf-b93x7p3c`, databas `croupier_staging`, roll `croupier_staging_app`. GitHub-secreten `CROUPIER_PREVIEW_DATABASE_URL` använder samma databas med läsrollen `croupier_staging_readonly` (Jakobs beslut 3 november; till bytet approllen, som den rättades till från `neondb` den 30 oktober). Migratorn `croupier_staging_migrator` används bara lokalt för migreringar ([databasroller](DATABASE-ROLES.md)).

Sensitive-värden kan inte läsas tillbaka i Vercel. Verifiera därför readiness och tjänstens databasidentitet mot Neon-endpointen; ett gammalt ändringsdatum räcker inte. Backup- och restoregrenar har egna endpoints och ska aldrig vara tjänsternas mål. Kvarvarande kandidater för gallring finns i [återställningsguiden](ENVIRONMENT-RESTORATION.md#kvar-att-bedöma-för-gallring).

## Lokalt engångsverktyg för Blob-radering

Registerposten `local-blob-retirement` beskriver den privata, granskade
engångskörningen och har därför inga spårade källfiler. Verktyget sätter
`VERCEL_BLOB_RETRIES` tillfälligt i sin egen process för att stänga av
Blob-SDK:ns automatiska återförsök vid radering. Varje sekventiellt
raderingsanrop får en separat kontroll och journalpost; ett nätfel lämnar
utfallet osäkert och kräver granskning innan återhämtning. Föregående
processvärde återställs i `finally`. Variabeln sätts inte i `.env.local`,
Vercel, Render eller CI. Detta ändrar ingen produkttjänsts återförsök.

## Databasadresser i tester

Tester med injicerad pool eller schemafunktion använder `fixtureDatabaseUrl()` i `test/fixtures/database-url.mjs`: adressen saknar inloggning och lösenordet skapas slumpmässigt vid körningen. `test/delivery/test-credential-fixtures.mjs` (via `tools/check-test-credentials.mjs`) stoppar incheckade Neon-adresser med användare och lösenord i alla spårade JS-, TS- och JSON-testkällor: filer som heter `*.test.*` eller `*.spec.*` och filer under en mapp `test`, `tests`, `fixtures` eller `__fixtures__`, var som helst i repot. Lägg inte till scannerundantag för att dölja en sådan fixture.
