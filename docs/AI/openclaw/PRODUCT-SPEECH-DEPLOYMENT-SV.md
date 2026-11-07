# Produkttal: rollen `croupier-speech` och privat transport

Spelarens samtal med dealern går från spelmotorn via Director till en egen,
verktygslös Gateway-roll. Kodkontraktet nedan gäller; driften står i
[DEPLOYMENT](DEPLOYMENT.md). Konfiguration är inget bevis för fungerande
tal, bild eller läppsynk; det bedömer Jakob.

## Transport

```text
spelmotorn croupier-v3 (services/game/chat/openclaw-chat.mjs)
  -- HTTPS + separat produkt-speech bearer --> Director POST /api/product/speech
  -- privat Render-nät + Gateway-hemlighet --> Gateway /v1/chat/completions
  -- model: openclaw/croupier-speech
```

- Webbläsaren anropar spelmotorns `POST /chat`; den får aldrig någon
  hemlighet och anropar aldrig Director direkt.
- Spelmotorn har bara `OPENCLAW_PRODUCT_SPEECH_URL` (Directors HTTPS-origin),
  `OPENCLAW_PRODUCT_SPEECH_TOKEN` och `OPENCLAW_SPEECH_AGENT` (standard
  `openclaw/croupier-speech`), aldrig `OPENCLAW_API_KEY`.
  `OPENCLAW_CHAT_AGENT` är operatörschatten och används inte här.
- Director-endpointen tar bara `POST application/json`, högst 256 KiB, och
  det fullständiga validerade kontraktet. Den deduplicerar på request-id
  inom processen, avvisar ändrat innehåll under samma id, kör högst två
  modellval samtidigt och har servertimeout och svarstak.
- Produkt-token måste skilja sig från `LAB_API_TOKEN`; koden vägrar samma
  värde. Produkt-token godkänns inte på `/api/status`, katalog, studio,
  social- eller operatörsvägarna, och labbtoken godkänns inte på produktendpointen.
  Director använder sedan sin egen `OPENCLAW_API_KEY` mot Gatewayn.
- Bearern autentiserar en betrodd process, inte en spelare. Det som hindrar
  en klient från att byta spelare, dealer, kort eller talpolicy är spelmotorns
  serverägda session och revision och den stängda projektionen.
- Gatewayns `/v1` ger full operatörsåtkomst och ska bara nås via privat nät.
  Directors publika `/openclaw/`-proxy vidarebefordrar aldrig `/v1`.

## Kontrakt

Spelmotorn skickar en allowlistad projektion: request-id, dealer-id, session-
och rundrevision, säkert visningsnamn, publicerade händelser, synliga kort och
summor, box- och handindex samt sluten talpolicy. Spelar-id, cookie, saldo,
kommande kort i skon, bränt kort och dolt hålkort ingår aldrig.

Svaret är exakt ett av `recordedLine`, `generatedText` eller `silence` och
ekar alla fyra identitets- och revisionsfält. Director och spelmotorn
validerar båda. Spelmotorns posegrind släpper chattrad och tal först vid en
verkligt presenterad `standard-idle` och använder den enda talkön. OpenClaw
kan inte ange timing, `playNow`, media, animation eller köordning, och ett
väntande svar blockerar aldrig deal, hit, double eller dealerns kort.

## Gateway-rollen

`croupier-speech` har egen `workspace` och `agentDir`. När rollen skapas
hämtas `model.primary` från `croupier-chat` (annars director); ett befintligt
modellval får skilja sig från chatten. Rollen har tom `fallbacks` och `skills`, avstängd
minnessökning och heartbeat (`0m`), `tools.profile=minimal`,
`tools.deny=["*"]` och avstängd elevated. Gateway-starten lägger additivt till
en saknad roll (`reconcile-speech`) och skriver aldrig över
en konflikterande handredigerad roll. Fälten finns i den taggade versionens
schema ([AgentEntry](https://github.com/openclaw/openclaw/blob/v2026.9.5/src/config/zod-schema.agent-runtime.ts),
[agents](https://github.com/openclaw/openclaw/blob/v2026.9.5/src/config/zod-schema.agents.ts),
[HTTP-API](https://github.com/openclaw/openclaw/blob/v2026.9.5/docs/gateway/openai-http-api.md)
med `model: openclaw/<agentId>`, `tool_choice: "none"` och
`max_completion_tokens`).

Kontroll efter Gateway-deploy, i containern: `node /app/openclaw.mjs --version`
matchar Dockerfilen, `config validate --json` är grön och rollen har fälten
ovan. Efter Director-deploy: status med labbtoken annonserar
`product-speech-v1`, produkt-token får 401 på `/api/status` och labbtoken 401
på `/api/product/speech`. Återställning: ta bort spelmotorns speech-URL och
token och deploya om spelmotorn; övriga roller lämnas orörda.

## Dealerpersona

Admin → dealerredigering → **Personlighet och beteende** sparar språk,
ton/personlighet, svarslängd (en eller två meningar, 40–220 tecken) och
preferenser för godkända reaktionsklipp i `dealers[].personaProfile`.
**Regler för bordet** visas skrivskyddade i samma formulär. Sparningen använder projektets revisionskontroll,
behörighet och audit. Den publicerar inget. Osparade personafält omfattas av
det vanliga navigeringsskyddet; pågående sparning spärrar andra ändringar.
Ett sent svar får inte ersätta ett nytt projektutkast eller en annan dealer.

Vanlig paketpublicering fryser normaliserat innehåll och SHA-256 över namn +
innehåll i `registeredDealers`, även när dealern använder standardförslaget.
Delad blackjackchatt och Director/idle läser den frysta kopian. Utkastet får
inte ändra ett publicerat spelbords personlighet. Äldre publicerade versioner utan fält och äldre
solo-/provspelschatt behåller de statiska standarderna i
[dealer-chat-persona.mjs](../../../packages/presentation/contracts/dealer-chat-persona.mjs).

Personan är begränsad data i modellens användarmeddelande, aldrig systemtext.
Den får bara påverka ton, språk och preferens inom redan godkända kandidater.
Spelregler, serverkort, sko, pengar, verktygsförbud och JSON-gränser gäller alltid.
Inga nya klipp eller filmade giv-/poseval skapas. Vanlig spelarchatt föredrar
ett kort textsvar; silence, busy och driftfel förblir synliga terminala besked.
Ingen automatisk betald retry tillkommer och AI väntar utanför speltransaktionen.

Director kvitterar profilen med `personaReceipt` bundet till normaliserat
innehåll och anropets scope. Gammal eller felaktig kvittens ger fel i chatten
och standard/ingen reaktion i presentationen, aldrig en annan tyst persona.
Spelmotorn kontrollerar bolag, spelbord, publicerad version, konfiguration och profil igen före
publicerat chattsvar. Befintliga låsta presentationskontroller gäller även råd.

Idle-rådens anropsgräns och konsumerade request-/message-id hör till en stabil
bolags-/rumsidentitet. Profil-, händelse-, paket- och konfigurationsrevisioner
binder svarets kvitto och requestens innehåll, men skapar ingen ny anropsbudget.

Lab-vägen `/api/decide` och `/api/presentation` har separat, processlokal
deduplicering med högst 1000 poster. Pågående jobb får inte evikteras för att
ge plats; om alla poster pågår returneras HTTP 429 före ett nytt provideranrop.
Felstädning får bara ta bort det egna jobbet. Detta skydd beskriver inte
produktspeech eller `/api/studio/advice`, som har andra anropsvägar.

**Första aktiveringen kräver två kodleveranser:**

1. Merga först läsarfasen. Dess Vercel-deploy fortsätter skriva det gamla
   paketformatet; inga manuella publiceringsinstruktioner behövs som skydd.
2. ETT deployar Gateway manuellt och verifierar rollbundle `2026-11-03.1` samt
   konfiguration, sedan Director och Game. Verifiera faktiskt driftsatt kod och
   kontrakt för samtliga läsare; enbart grönt CI eller en startad deploy räcker inte.
3. Först efter verifieringen får aktiveringsfasen med Admin, CAS-route och ny
   paketfrysning mergas. Vercels automatiska deploy exponerar då skrivarna.
   Sparande är fortfarande skilt från publicering av spelbordets version.

En gammal läsare kan avvisa profilpaket. Vid återställning efter aktivering
krävs läsare som fortfarande förstår profilen. Detta kodprov är inte en live-
publicering eller acceptans av betalda modellsvar, svarsfrekvens, tal eller video.

`adaptive` gäller alla dealerprofiler: en första Luna-passering på låg
resonemangsnivå kan begära en enda Sol 6.1-passering på hög nivå inom samma
deadline. Explicit mini-val och `fixed` behåller en enda passering. Det är
Directors modellrouting, inte OpenAI-parametern `reasoning.effort: adaptive`.
Personan aktiverar inte tal, GPU, mikrofon eller en dealerprofil vid ett spelbord.

## Tester

```powershell
node --test test/speech/chat/openclaw-chat-contract.mjs test/speech/chat/chat-decision-player.mjs test/speech/playback/speech-package-contract.mjs test/speech/playback/speech-pose-gate.mjs
node --test services/openclaw/lab/test/product-speech.test.mjs services/openclaw/lab/deploy/gateway-config.test.mjs services/openclaw/lab/deploy/runtime-bundle.test.mjs services/openclaw/lab/deploy/start-gateway.test.mjs
node tools/run-engine-qa.mjs --postgres-bin <bin> test/speech/chat/product-chat-http.mjs
```

Testerna använder fixturehemligheter, HTTP-stubbar, loopback och tempdata och
gör inga modell- eller molnanrop. `test/speech/chat/product-chat-http.mjs` kör spelmotorn
mot Postgres och hoppar över med skäl utan motorharnessen.
