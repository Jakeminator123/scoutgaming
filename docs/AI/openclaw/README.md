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

`services/game/shared-room-chat-reactions.mjs` skapar högst ett råd efter ett
validerat chattsvar, från spelbordets exakta publicerade version. Linnea och andra profiler
får bara kandidater ur vald dealers `idlePolicy.variants` med `use: openclaw`
och en beskrivning av **vad klippet visar och när det passar**, exempelvis
”Ler och nickar vid en vänlig hälsning. Inte vid förlust.” Beskrivningen fylls i
i Admins körregler; utan den deltar klippet inte i chatturvalet. En beskrivning
som bara upprepar klippets etikett, filnamn eller UUID räknas inte. Persona styr
ton bland tillåtna alternativ. Vid osäkerhet väljer Director ingen reaktion.

Filnamn och namn som `v3` är inte instruktioner. Mediestandardens V3,
`assetVersion`, JSON-formatets `schemaVersion`, dealer-ID och paketrevision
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
`apps/studio/lib/director-settings.mjs` och `services/game/director-settings.mjs`
väljer fil och datarot med den gemensamma läsaren
`packages/director/node/settings-reader.mjs`. Den pensionerade social-/companionkedjan
är avvecklad; historiska social-policy-dokument valideras i
`packages/studio-registry/server/document-contract.mjs` vid generell
läsning, export och återställning.
