# OpenClaw i Scoutgaming

Kodsökvägar som `src/`, `deploy/` och `config/` utgår från
`services/openclaw/lab/`. Översikt över alla AI-flöden: [docs/AI](../README.md).

## Läsregel

Bara `docs.openclaw.ai` och `github.com/openclaw/openclaw` är auktoritativa;
[källindexet](OPENCLAW-DOCS.md) pekar ut sidorna och de lokala
konfigurationsfilerna. `llms.txt` är en länklista som en IDE-agent läser
**bara när en aktuell fråga behöver en källa som inte redan finns här**, och
sedan hämtar agenten just de sidorna. Ingen crawl, bakgrundssynk,
vektordatabas eller dokumentations-MCP är installerad, och extern
dokumentation hämtas aldrig vid spelhändelser, inloggning eller chatt.

Gateway-rollerna får i stället ett litet versionsmärkt
[runtimepaket](../../../services/openclaw/lab/deploy/runtime-bundle/README.md)
i sin AGENTS-kontext vid containerstart: kontrakt för Director och
begreppsmodell och källindex för rollerna `croupier-chat` och `croupier-operator`. Det är ingen kopia av
dokumentationen och ger inga nya verktyg.

## Guider

- [Källindex och versionslås](OPENCLAW-DOCS.md)
- [Produkttal: `croupier-speech`, transport och dealerpersona](PRODUCT-SPEECH-DEPLOYMENT-SV.md)
- [Drift: tjänster, nycklar och Render](DEPLOYMENT.md)
- [OpenClaws egen dashboard](DASHBOARD-SV.md)

## Kodens ansvar

### Spelarchatt och tysta reaktioner

`services/game/shared-room/shared-room-chat-reactions.mjs` skapar högst ett råd efter ett
validerat chattsvar, från spelbordets exakta publicerade version. Linnea och andra profiler
får bara kandidater ur vald dealers `idlePolicy.variants` med `use: openclaw`
och en beskrivning av **vad klippet visar och när det passar**, exempelvis
”Ler och nickar vid en vänlig hälsning. Inte vid förlust.” Beskrivningen fylls i
i Admins körregler; utan den deltar klippet inte i chatturvalet. En beskrivning
som bara upprepar klippets etikett, filnamn eller UUID räknas inte. Persona styr
ton bland tillåtna alternativ. Vid osäkerhet väljer Director ingen reaktion.
Rådet får högst 8 s, räknat från dealerns svar (rumsläsning och paket ungefär 1,5 s,
Directorn 1,5–3,2 s). Rumsläsningen tas ur sessionens läsrätt när den finns, utan SQL.
Chattrådet har en egen rådtid: motorns anrop till Director får 6,5 s
(`ROOM_CHAT_ADVICE_TIMEOUT_MS` 5 s plus 1,5 s transport), och Director ger
modellen minst 6 s för `room-chat.*` oavsett `OPENCLAW_TIMEOUT_MS`
(`packages/director/configuration.mjs`). Råd efter tur och resultat och
enspelarvägen behåller 2,2 s (3,7 s med transport).
Svaret och talet väntar bara på ett klipp som en träffad fras valt, och högst 4 s;
utan frasträff går svaret direkt och Directorns råd följer efter. En senare
reaktion kontrolleras mot ett färskt läge och skickas sedan till bordets uttag.
Bordets modellpass (9 nov 2026): varje fråga vid det delade bordet ber Directorn om ett enda
modellpass (`escalate: false` i talkuvertet, `packages/director/speech-routing.mjs`). Talpassets modell
och JSON-läge består, men frågan går aldrig vidare till den djupa modellen; `OPENCLAW_SPEECH_DEEP_MODEL`
gäller bara enspelarbordet. Modellen väljs som förut av Directorn: med `OPENCLAW_SPEECH_ROUTING=adaptive`
Luna, med `fixed` rollen `croupier-speech` i Admin › Modeller (då utan JSON-läge). En Director från före
ändringen avvisar flaggan med 400 innan modellen anropas; motorn skickar då frågan en gång till utan
flaggan (`routeStage: relay-legacy`, kan eskalera) tills Directorn driftsatts. Talvägen väljs parallellt
med minnesstegen (visningsnamn, minnesreservation och faktaläsning, också de parallella), och
GPU-förvärmningen startar så snart talvägen finns; bara modellanropet väntar på minnet.

Motorn loggar `shared_room_chat_timing` per svar: tid per steg, aldrig text. Med rörligt
tal har raden också `prewarmMs` (GPU-jobbets antagning och start medan modellen svarar),
`workerReadyMs`, `ttsFirstByteMs` och `firstFrameMs` (räknat från frågan) och `warmHit`
(svaret använde förvärmningen), `reserveWarm` (antagningen såg en igång worker) och `ttsStartedBeforeReady` (rösten betalades innan workern attesterats, bara med varm worker); raden skrivs när första rutan finns. Sedan 10 november 2026 når raden Render-loggen genom startarens tillåtelselista (`ops/cloud/child-diagnostics.mjs`, högst 300 rader per process): bara heltal i ms, booleska värden och slutna etiketter, `requestedModel` bara ur Directorns modellista och `error` bara som en av vägens publika koder.
Raden har också `routeStage` (`complete`, `escalate`, `error`, `relay`, `relay-legacy`), `escalated`
och `requestedModel` (`gateway-default` via Directorn, som loggar sin modell i `product_speech_route`). En antagen
fråga som misslyckas skriver också raden, med de steg den hann, `modelMs` och den publika koden i `error`
(till exempel `product_speech_timeout`). Varje
chattreaktion ger dessutom en rad `shared_room_chat_reaction` med en sluten
`outcome` (`candidate`, `baseline`, `timeout`, `shadow`, `off`, `stale-config`,
`stale-recipient`, `not-permitted`, `incomplete`, `unavailable`, `error`),
leverantörskoden `provider`, `mode`, `adviceMs` och `totalMs`, utan text och id:n.
Ett frasvillkor (Admins ”Spelaren säger”) är spelarens begäran: träffar spelarens
rad en fras för ett tillåtet `openclaw`-klipp väljer servern klippet direkt, utan
modellen (`provider: phrase_match`; vid flera träffar högst bindningsprioritet).
Utan träff är samma klipp en fri kandidat för modellen: frasvillkoret ändrar inte
klippets urvalsläge. Kopior av samma film (samma medie-ID eller sha256) och klipp
med samma beskrivning visas för modellen en gång. Spelvyns spärrar: chattklippet tar
över grundloopen inom 0,4 s (grundloopen landar på sin sista ruta eller klipps, när
chattklippets fil är förberedd inom 1,5 s), men ett beteendeklipp som spelar får spela
klart; ett chattklipp högst var 15:e sekund och samma klipp högst var 30:e sekund;
förslag efter tur och resultat börjar vid nästa klippgräns och högst ett per minut
(`CHAT_CLIP_INTERVAL_MS` m.fl. i `packages/presentation/runtime/idle-rotation.mjs`). Dealerns textsvar avböjer aldrig små
gester (`PRODUCT_SPEECH_SYSTEM` i `packages/director/product-speech.mjs`).

Filnamn och namn som `v3` är inte instruktioner. Mediestandardens V3,
`assetVersion`, JSON-formatets `schemaVersion`, dealer-ID och publiceringens nummer (`packageRevision`)
har olika betydelser. Varje publicerad version fryser beskrivning, medie-UUID
och hash; ett nytt namn eller nya bytes ärver inte ett äldre klipps godkännande.
Kandidatversioner blir inte spelbara genom att sparas. Se
[runtimeguiden](../../media/PRESENTATION-RUNTIME.md) för publicering och urval.

Rådet delas med anslutna spelare som annonserar stöd via
`?chat-reactions=1`; frågeställaren får samma råd i chattsvaret. Det sparas inte
för återanslutning. Klienten deduplicerar och kontrollerar spelbord, dealer, publicerad version,
konfiguration, fönster, runda och högst 30 sekunders giltighet. Det erbjuds till
befintlig vilokö vid säker klippgräns; tal och spelhändelser behåller företräde.
En gemensam rumsbudget begränsar chatt- och spelhändelseråd. `shadow` spelar
inget råd; andra vilolägen frågar inte modellen. Modellfel påverkar inte chattexten.

Offlineproven använder stubbar. Kod och instruktioner måste granskas och
publiceras separat innan detta gäller ett faktiskt spelbord; tester är inte
visuell acceptans eller bevis på modellens semantiska träffsäkerhet.
HTTP-klienten begär reaktioner med `Accept: application/x-ndjson; chat-reactions=1`.
JSON-kroppen behåller det äldre chattformatet. En äldre motor ignorerar parametern
och levererar vanlig chatt; inget återförsök eller dubbelt modellanrop behövs.
Vid senare driftsättning bör publika socketproxyn först acceptera den exakta
opt-in-parametern, därefter motorn och dess spelarklient. Om en äldre proxy eller
motor nekar parametern före anslutning återgår klienten till originaladressen
inom samma återanslutningsbudget. Samma behörighetskontroller gäller; explicita
behörighetsavslag ändrar aldrig format. Då får endast frågeställaren ett möjligt
råd via HTTP tills klienten laddas om med den nya transporten. Äldre klienter behåller
sin ursprungliga adress och får inga nya reaktionsramar. Gateway-paketets
versionsnummer ändrar inte dealerns medieversion eller spelbordets publicerade version.

Frasvillkor återanvänder katalogens `triggers`, `triggerIds`, prioritet och
`includes`; de lägger inte till ett generellt minnessystem. Capability 42 skiljer
`context.chat.playerPhrases` (det aktuella godkända spelarmeddelandet) från
`context.chat.playedDealerPhrases` (dealerns avslutade, klientkvitterade tal).
Personaprofilen behåller version 1 och styr ton och preferenser. Äldre läsare ska
vara uppdaterade och writer-/publiceringskontrollen kräva 42 innan fälten sparas.

Spelarfraser matchas endast mot den aktuella dealerns frysta klippvillkor.
Historik och genererad svarstext skapar ingen spelad dealerfras. Runtimekvittot
har stabilt uttalande-ID, exakt texthash, bolag/spelbord/dealer, publicerad version, konfiguration
och personarevision. Flera lyssnare ger samma händelse; giltigheten räknas från
uttalandets utfärdande och är högst 30 minuter. Rumstjänsten återkontrollerar
behörighet och aktuell bindning i sin transaktion. Det är ett klientkvitto för
avslutad uppspelning, inget bevis på att en människa hörde högtalaren.

En givvariant kräver därutöver det separata frysta variantkontraktet. Den får
bindas och förbrukas först i serverns verkliga givplan; HTTP-klippval och
återanslutning får inte förbruka villkoret. Saknat eller inkompatibelt alternativ
ger standardklippet. Versionsnamn eller filnamn skapar aldrig kompatibilitet.

[packages/director](../../../packages/director/) äger beslutsmotor, tal- och
provkontrakt, operatörschatt och rena inställningar; Studio och
spelmotorn importerar biblioteket direkt. Tjänstens `src/` äger HTTP,
Gateway-RPC, signering, katalog-I/O och miljöläsning.
`apps/admin/lib/director-settings.mjs` och `services/game/chat/director-settings.mjs`
väljer fil och datarot med den gemensamma läsaren
`packages/director/node/settings-reader.mjs`. Den pensionerade social-/companionkedjan
är avvecklad; historiska social-policy-dokument valideras i
`packages/studio-registry/server/document-contract.mjs` vid generell
läsning, export och återställning.

## Personlighet, klippkarta och styrning i Admin

Jakobs beslut 2026-11-05: OpenClaw ska kunna ställas in i Admin
(personlighet med mera), förstå systemet och styra kommande klipp
(varianter) efter beskrivningar. Läget:

- **Personlighet.** Admin › Dealers › Röst och persona › **Personlighet och
  beteende** sparar dealerns `personaProfile` (version 1): språk, ton och
  personlighet, stil vid klippval och svarslängd (`replyStyle`, en eller två
  meningar och 40–220 tecken) med `POST /admin-app/api/dealers/persona`, projektets
  revision och audit. **Regler för bordet** (`DEALER_TABLE_RULES` i
  [dealer-chat-persona.mjs](../../../packages/presentation/contracts/dealer-chat-persona.mjs))
  visas skrivskyddade; de ligger i servern och ingen personlighetstext kan ändra
  dem. Publiceringen fryser profilen. Director får den som `context.persona`
  och talrollen som `status.persona`, alltid som data och aldrig som
  systemtext ([produkttalet](PRODUCT-SPEECH-DEPLOYMENT-SV.md#dealerpersona)).
- **Systemförståelse.** Klippkartans läsning
  ([dealer-clip-map.mjs](../../../apps/admin/lib/dealers/dealer-clip-map.mjs))
  ger en rad per aktivt blackjackklipp: fack, klippnamn, standard eller variant,
  valsätt, körregel, uppmätt längd, passning, sparad beskrivning och taggar.
  Adminroboten som läste den togs bort 7 november 2026; i dag läser snabbkedjans
  import den. Inga filvägar, hashar eller URL:er lämnas ut.
- **Styrning efter beskrivning.**
  [clip-direction.mjs](../../../packages/presentation/contracts/clip-direction.mjs)
  tolkar ord som "lugn", "glad" eller "snabb giv" mot sparade fakta: taggar ur
  körregel (lugn, huvudrörelse, fas, knäppta händer), valsätt och uppmätt längd
  bland klipp med samma fack och poser, klippkartans grupp och sparad
  beskrivning eller klippnamn. Ord som inget klipp förklarar returneras som
  `unmatched`. Läsningen väljer, kopplar och publicerar inget. I spelet läser
  vilans OpenClaw-förslag redan körregelns beskrivning; givvarianter väljs bara
  av regler i serverns givplan, och repliker binds till exakt tagning.

Namnregel för nya klipp (förslag; befintliga klipp döps inte om): klippnamnet är
`<fackets ord> · <vad klippet visar>`, till exempel "Vila · ler och nickar" eller
"Plats 4 · snabb giv". Facket kommer från klippkartan, aldrig från filnamnet.
Beskrivningen säger vad klippet visar och när det passar, som körregelns
beskrivning. Variant-ID förblir `<dealerId>.<eventId>.variant<n>`; namn och
beskrivning är data, inga instruktioner, och skapar ingen kompatibilitet.

### Roller i Admin

Jakobs beslut 2026-11-07: rollernas vardagsinställningar görs i Admin ›
System › **AI-agenter** (`/admin/system/agenter`), utan OpenClaws egen
dashboard. Flikarna är **Roller** och **Modeller**; namnen är
`croupier-operator` = Hjälpen i dashboarden, `croupier-chat` = Samtal om
klippträdet, `croupier-director` = Klippval, `croupier-speech` = Dealerns tal
([användarguiden](../../../apps/admin/docs/README.md#system)).

- **Texter.** SOUL.md (Personlighet), IDENTITY.md (Namn och stil), USER.md (Vem
  du är) och MEMORY.md (Minne) läses och skrivs med Gatewayns
  `agents.files.get`/`agents.files.set`, högst 20 000 tecken per fil
  (bootstrapbudgeten) och med filens sha256 som `expectedHash`. En saknad fil
  kontrolleras igen före skrivningen och skapas sedan; Gatewayn har inget läge
  som bara skapar, så samtidig skrivning i dashboarden just då är den kvarvarande
  risken. AGENTS.md visas skrivskyddad (runtimepaketets block); BOOTSTRAP.md
  visas inte. Filinnehåll loggas aldrig. En fil som inte kan läsas (fel från
  Gatewayn, eller ett svar över gateway-rpc:s gräns på 1 MiB per meddelande,
  som stänger anslutningen) markeras `unavailable: true` utan innehåll och kan
  inte sparas; resten av läsningen visas. Director läser då de missade filerna
  igen, en i taget på ny anslutning, högst tre extra anslutningar.
- **Får göra.** Bara `croupier-operator`, med `config.patch` på läst revision:
  Inget = `profile: minimal`, `deny: ['*']`; Läsa = `profile: coding`,
  `allow: [read, memory_get, memory_search]`; Läsa och skriva = samma plus
  `write`, `edit`, `apply_patch`. Båda sätter `fs.workspaceOnly: true` och
  `elevated.enabled: false`; agentens allowlist filtrerar efter profilen, så
  inget annat verktyg (exec, webb, sessioner, `gateway`) följer med. Andra värden
  visas som ändrade i dashboarden. Ett val ersätter hela `tools`-objektet:
  v2026.9.5 `config.patch` (`applyMergePatch` i `src/config/merge-patch.ts`)
  slår ihop objekt nyckel för nyckel och `replacePaths` ersätter bara arrayer,
  så Director sätter `null` (radering) på varje nyckel som valet saknar, även
  dashboardens till exempel `sandbox`, och listar varje array under det lagrade
  objektet i `replacePaths`. Director, chatt och tal är låsta:
  `croupier-speech` måste behålla `deny: ['*']` och tomma färdigheter, annars
  stoppar Gateway-starten (`applySpeechRole`).
- **Färdigheter.** `agents.entries.<id>.skills` ersätts som hel lista
  (`replacePaths`), högst 32 namn; Gatewayns schema avgör resten och ett avslag
  sparar inget. Verktyg och färdigheter är konfiguration och kan, som ett
  modellval, ge en planerad omstart av Gatewayn; texterna gör det inte.
- **Ordning.** Admin ber om kontraktsversion 2 med huvudet
  `x-studio-openclaw-admin-version: 2`
  ([kontraktet](../../../packages/director/studio-admin-contract.mjs)); en äldre
  Director svarar version 1, och Admin visar då modellerna och raden "Roller och
  personlighet kräver att Director deployas om". Svarar version 2-läsningen 503
  (eller bryter mot kontraktet) läser Admin version 1 en gång till och visar
  modellerna med `rolesUnavailable: true` och raden "Rollerna kunde inte läsas
  just nu". Modellval skickas fortfarande
  som version 1. Rollerna fungerar först när Jakob har deployat om
  `croupier-lab-director`; Gateway-imagen ändras inte.

### Nästa steg i Admin

Talet är pausat, och Gateway-imagen ändras inte i den här
etappen (Director bara för rollerna ovan). Spelmotorns läsare är strikta, så varje nytt sparat fält följer
ordningen tolerant läsare → deploy → skrivare
([runtimekapabilitet](../../media/PRESENTATION-RUNTIME.md#runtimekapabilitet)).

1. **Beskrivning per variant.** Valfri `lines[].variants[].description` (högst
   80 tecken, samma regel som vilans beskrivning), redigerbar på klippkortet och
   använd som Director-kandidatens `label`. Kräver nästa runtimekapabilitet (i dag
   v47) i spelmotorn före skrivning; Director-kontraktet har redan fältet `label`.
2. **Regler för bordet per dealer.** Valfritt `tableRules` i `personaProfile`,
   utelämnat när det är tomt så att befintliga `personaRevision` inte ändras.
   Spelmotorns och Director-tjänstens profilläsare
   (`normalizeDealerPersonaProfile`) måste vara toleranta och deployade före
   Admins skrivare. Fasta regler går fortsatt först.
3. **Granskade förslag för personlighet och klippbeskrivning.** Adminroboten,
   som skulle bära dem, togs bort 7 november 2026; förslagen behöver en ny
   ingång med förhandsgranskning, separat bekräftelse och CAS.
4. **Taggar i spelbordets urval.** Körregelns taggar i vilans
   kandidatetikett först efter visuell acceptans i preview. I dag får Director
   bara den sparade beskrivningen.
