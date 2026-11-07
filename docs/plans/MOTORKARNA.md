# Motorkärna: liten, certifierbar kärna i croupier-v3

Status: plan, 5 november 2026, för Jakob, Kevin och Emil. Kontrollerad mot `main` 1520a11af;
produktionen (`croupier-v3`) kör 34e0968a6 (#973). Genomfört står i [Fasstatus](#fasstatus);
fil:rad i avsnitten nedan gäller `main` före #964 om inget annat sägs. Varje skrivning mot Render
eller produktionen kräver Jakobs uttryckliga ja, enligt [REN-PRODUKTION](REN-PRODUKTION.md).

**Svar i en mening:** kärnan (slump, regler, spelstate, plånbok och utfallslogg) och
presentationsplanen stannar på Render bakom en importgräns som prövas i CI och ett eget
RNG-paket. Död kod raderas nu, och tal, Admin-jobb och spelvy flyttas ut. Kärnan flyttas
**inte** till Vercel, eftersom den behöver en tick-loop, Postgres-transaktioner och WebSocket.

Underlag: mappkartan i [PR #964](https://github.com/Jakeminator123/scoutgaming/pull/964)
(13 mappar), spelreglerna i [docs/games](../games/blackjack/README.md) och gapen i
[spelkärnans framtidsplan](framtida/spelkarna/README.md). Orden följer [ordlistan](../TERMINOLOGI.md).

## Fasstatus

| Steg | Läge |
| --- | --- |
| 1. #964 och #951 först | #964 mergad: `services/game` har funktionsmappar och `games/blackjack/native/` finns. #951 är öppen. |
| 3. Importgräns i CI | Klart: manifestet `services/game/games/core-boundary.json`, verktyget `tools/core-boundary.mjs` och provet `test/games/core-boundary.mjs` i `gameplay`. Kärnan är `services/game/games/**` utom presentationen och roulettens HTTP-/åtkomstfiler, plus `packages/game-rng`, skoreglerna och transaktionskontexten. Importerna läses med en liten lexer, så också kompakt syntax räknas. Gränsen nekar också slump utanför `packages/game-rng` (`node:crypto` bara som `createHash`, utom nonce och id i porten), deterministiskt läge, modulladdning utanför statiska importer och nät i kärnan; produktkoden i `services/game` och `ops/cloud` får inte koppla in prov, biblioteket direkt eller egna generatorer. Fem kända korsningar med skäl återstår (koordinatorn mot presentation och uppspelningsvillkor, nativeborden mot `partner-presentation`); de töms i steg 5. |
| 7. RNG-paketet som enda slumpkälla | Klart: V3-skon, nativeskon och rouletten drar genom porten `services/game/games/secure-random.mjs` (`secureRandom()` med `rng`, `nonce`, `uuid`) och `journaledDraw`; `public/blackjack.mjs` exporterar bara `handValue`. Seeded och replay finns bara i prov (`allowDeterministic`, provfixturen `test/fixtures/game-random.mjs`), och `journaledDraw` nekar dem med `NODE_ENV=production`. Se [RNG](../games/RNG.md#spelvägarna). |
| 8. Utfallslogg | Delvis: varje avgörande dragning har ett game-rng-kvitto i en varaktig logg med rundans id, i samma transaktion som pengarna. V3 skriver kvittot i `shoe.opened`, i `engine.start` med rundans id och i det stängda skobeviset, som `verifyShoe` kontrollerar; rouletten skriver hela posten i eventet och i `transactions.meta`. Nativebordet, partner-API:t och Provspel skriver ledgerraden `blackjack_round` per avgjord runda (rund-id `<sko-id>:<första position>`, skons kvitto, varje kort med position) och `blackjack_shoe` med kvitto och ord när skon ersätts ([RNG](../games/RNG.md#spelvägarna)). Kvar: en gemensam hashkedjad spellogg (`audit-chain.mjs`) för nativebordet och rouletten, commit/reveal-skobevis för nativebordet och ett löpnummer per bord; kedjan i game-rng gäller en dragning ([Kedjans räckvidd](../games/RNG.md#kedjans-räckvidd)). |
| 9. Prov, återspelning och labbexport | Delvis: `test/games/rng/`, `test/games/rng-integration.mjs` och `tools/rng-sample.mjs` (råström, skalade utfall, självtest). Återspelning sker med `createRng({ mode: 'replay' })` och `verifyJournal`; ett separat exportverktyg för spelade utfall finns inte. |
| 14. coreSha | Delvis: `/__cloud/version` svarar `coreSha` (räknad vid start av `tools/core-boundary.mjs` över kärnans filer, de delade filerna och undantagens importmål) bredvid `commitSha`. CI-kravet på höjd kärnversion vid kärnändring och kärnans egen Postgres-roll återstår. |
| Övriga steg | Inte påbörjade i denna plan. |

## Läget i motorn i dag

`services/game` har cirka 28 200 rader egen kod (228 filer, utan `public/vendor` och lås).
Ungefär 3 300 rader, eller 12 %, är riktig kärna. Importgrafen visar att nästan inget är dött
i importmening: alla 135 moduler utanför `public/` nås från `server.mjs`. Problemet är att
allt laddas i samma process och databaspool som plånboken och styrs av flaggor.

| Kluster | Filer | Rader | Status | Kom in när/varför | Bevis |
| --- | --- | ---: | --- | --- | --- |
| Blackjack V3 (kärna) | `games/blackjack/{core,round,secure-random,shoe-proof}.mjs`, `table/*` | 2 527 | Kärna | #332/#334, 2dd4e4369 och d0086f5fc, 2026-10-22: ren kärna för delat bord | `core.mjs:1-5` (ingen SQL, klocka eller ambient slump); `verifyShoe` i `shoe-proof.mjs` |
| Nativebordet | `shoe-game.mjs`, `postgres-native-table.mjs` (Provspelets `preview-table.mjs` raderad 7 nov 2026) | 222 | Kärna, svagare bevis | 9b6a4b63e, 2026-09-08; slumpen i `public/blackjack.mjs:10-15` sedan v0 | Inget skobevis eller hashkedja; `/api/table` på `server.mjs:261` |
| Roulette | `games/roulette/*` | 570 | Kärna, svagare bevis | 81775a9f6, #28/#35, 2026-10-12 | En `journaledDraw` (`rouletteSpin`) per snurr i `index.mjs`; utfall bara i `transactions.meta` |
| Storage-kärnan | `postgres-store`, `async-player-auth`, resultat, insättning | 528 | Kärna | b79a0b3a6, 2026-09-08 | |
| Enspelarplånboken | inuti `server.mjs:207-261` | ca 60 | Kärna i fel fil | 26dc754c1 (v0), 2026-08-22 | `RATES`, `logTx`, `getPlayer`, API-tabellen |
| Presentationsplan i kärnmappen | `games/blackjack/presentation/` | 131 | Presentation | Outbox och mottagare | Ligger i kärnmappen men är inte kärna |
| Delat bord | `shared-room-*` server och klient | 2 717 + 2 192 | Används, nära kärnan | #336, 2026-10-22 | WS-rum och kommandon |
| Presentation | `presentation-*`, klient | 627 + 2 177 | Används | ae8e1af44, 2026-09-25 | Cirka 67 % av Render-trafiken |
| Studio-ytor | `studio-clip-fit`, `studio-lobby-media`, `studio-game-commands` (Provspelets `studio-preview` raderad 7 nov 2026) | 510 | Används av Admin | 00c11b517 (10-03), efcc27155 (10-11), #928/#932 (11-04) | 146 POST clip-fit per dygn; ffmpeg delar event-loop med tick-loopen |
| Bolag och spelare | `public-operators`, `operator-*`, `player-*` | 288 + 206 | Används | d5e3ffd5a (10-08), 727b34539 (11-05) | Cirka 200 läsningar per dygn |
| Chatt | `openclaw-chat`, chatminne, klient | 516 + 522 | Används | 6695ec73a (09-25), rumschatt #646/#648/#653 (10-29) | Rumschatten går via samma WS-rum |
| Spelvy | `public/` (blackjack-klient, insatser, roulette) | ca 5 400 | Används, hör inte hemma | v0 och framåt | Byggs redan också på Vercel (`apps/web/tools/player-ui-build.mjs:57-58`) |
| Partner-API v1 | `async-partner-api` (`generations-api` borttagen 8 nov 2026) | 261 (8 nov 2026) | Osäker | 7712f6d45, 2026-09-18 | 0 anrop, men Studio läser `/api/v1/events` |
| Rörligt tal | `speech/moving` | 2 905 | Pausat | #116–#203 (10-14–10-17), drift #270/#275 (10-19) | Flaggan `CROUPIER_MOVING_SPEECH_ENABLED=0`, men importeras alltid (`server.mjs:2` och `4`) |
| Genererat tal | `speech/generated`, `dealer-speech-*`, journal | 914 + 1 360 | Pausat på papperet, flaggor PÅ | 20cd46605 (09-28), 66508264d (10-03), flyttat in i #919 (11-04) | [NEXT-AGENT](../NEXT-AGENT.md) rad 63 och 87 säger pausat |
| Astrid-kameran | Borttagen 2026-11-05 (Jakobs beslut): kamera, mikrofon, transkribering och `/api/dealer/*` | – | Borttagen | Borttagnings-PR:en för Astrid | – |
| Dött | `/api/bo/*`, `/bo/login.html`, `/login.html`, `POST /calibration`, `/api/astrid/*`, `/api/probe*`, `public/speech-playback.mjs`, `preview.sh` | ca 250 | Dött | Se [Det som raderas nu](#det-som-raderas-nu) | Statisk sökning och 0 anrop i Render-loggen 11-04–11-05 |

**Hur det hände.** `croupier` v0 (26dc754c1, 2026-08-22) var redan en enda Node-process med
bord, klippmotor och klient. Fram till 2026-10-07 committades allt direkt på `main` utan PR, och
varje ny funktion lades där spelstate, databas och session redan fanns. Toppveckorna:

- V39 (21–27 sep): +5 921 rader, chatt, OpenClaw och Kevin-merge (79b3b1491).
- V40 (28 sep–4 okt): +11 195 rader, Astrid, probe, tal och Backoffice/Lab (d706dea04, 66508264d, 00c11b517).
- V42 (12–18 okt): +11 176 rader, roulette och rörligt tal.

bcf95245f (#236, 2026-10-18) flyttade allt från `web/` till `services/game`, så `git blame` visar
det datumet på alla filer. Den rena kärnan kom först 2026-10-22. Presentationen kopplades sedan
in i koordinatorn via #400/#403 (a98a21e14, 2026-10-26) och #902 (73d6c4eda, 2026-11-03), se
`coordinator.mjs:11-13`. Avvecklingarna av `/bo` (00c11b517), Astrids proaktiva tal (#819) och
gatewayen (#919) lämnade rester kvar.

**Tre slumpkällor (före steg 7).** V3 använde `games/blackjack/secure-random.mjs:4-11` med skobevis.
Nativebordet använde `randInt` i `public/blackjack.mjs:10-15`, en fil som också skickas till
webbläsaren. Rouletten anropade `crypto.randomInt` direkt (`games/roulette/index.mjs`). Alla tre
går nu genom `packages/game-rng` ([Fasstatus](#fasstatus)).

**Presentationen har veto.** `assertNativePresentation` (`coordinator.mjs:144-151`) kan kasta
422 efter `core.step` och före COMMIT, och rullar då tillbaka motor, plånbok och audit
(kommentaren på rad 142-143). Om steget blandade om skon kastas den nya skon och nästa försök
blandar på nytt. Utfall som filmen inte klarar kan alltså sorteras bort, vilket ett RNG-labb
underkänner.

## Varför kärnan ska vara liten

- **Certifiering.** Labbet certifierar en kodmängd låst till en SHA. Med 28 200 rader i samma
  process, där tal, ffmpeg och chatt delar pool och event-loop med plånboken, går det inte att
  säga vad som är certifierat. Med en gräns blir det cirka 3 300 rader.
- **Test.** En liten kärna utan presentation kan köras med seed, spelas om ur utfallsloggen och
  exportera miljontals blandningar eller snurr till labbet. Statistiska prov i CI är inte en
  certifiering (`disclaimer` från `verifyShoe` i `shoe-proof.mjs`, [blackjack-guiden](../games/blackjack/README.md) rad 82).
- **Risk.** Varje ändring i tal, Admin eller spelvy blir i dag en release av motorn. En gräns
  gör att bara kärnändringar kräver ny certifiering.
- **Varför inte Vercel.** Koordinatorns schemaläggare tickar var 250:e ms
  (`postgres-runtime.mjs:53` och `58`) för automatisk stand och försäkrings-timeout. Plånbok,
  audit och outbox skrivs i samma Postgres-transaktion, och spelborden hålls som WS-rum. Vercel
  har inga timers efter svaret, inget delat minne och cron på minst 1 minut. En flytt i sig
  certifierar ingenting ([spelkärnan](framtida/spelkarna/README.md) rad 7-8).

## Rekommenderad plan

### Fas 0: städa och stoppa tillväxten (cirka en vecka)

1. **Låt #964 och #951 landa först.** Bygg allt ovanpå dem. Kontrollera att
   `games/blackjack/native/` skapats och uppdatera fil:rad i den här planen.
   *Varför:* #964 flyttar 100 filer; parallella flyttar ger konflikter.
2. **Radera död kod i en egen PR** (listan nedan). Rensa ingressens vitlista i
   `packages/navigation/server/platform-routing.mjs:73` och `:78` och de prov som bara täcker döda
   rutter. Ändra oinloggade sidanrops `Location: /login.html` i `server.mjs` till `/`. *Varför:* inga anropare, 0 anrop, och
   mindre yta i ingressen.
3. **Importgräns i CI.** Checka in importgrafskriptet som `tools/core-boundary.mjs` och provet
   `test/games/core-boundary.mjs` i `.githooks/pre-commit-full` (klart, se [Fasstatus](#fasstatus)). Kärnfilerna får bara
   importera `node:crypto`, varandra, `packages/shared/*` och
   `packages/storage/server/postgres-transaction-context.mjs`. En tillfällig undantagslista
   (`coordinator.mjs:11-13`, nativebordet mot `partner-presentation`, `roulette/access.mjs`)
   töms i Fas 1. *Varför:* stoppar att ny funktion hamnar i kärnan, kostar cirka en dag.
4. **Lat laddning av pausad kod.** Byt de statiska importerna på `server.mjs:2` och `4` mot
   dynamisk import i grenen `CROUPIER_MOVING_SPEECH_ENABLED==='1'` i `server.mjs`; samma
   för genererat tal. Observatören på `server.mjs:257-260` blir no-op när flaggan är av.
   Inget ändras i Render. *Varför:* går att ångra och kräver inget produktbeslut.

### Fas 1: certifierbar kärna (cirka 3 veckor, Jakob är flaskhalsen)

5. **Presentation som port.** `createTableCoordinator` får en presentationsplanerare injicerad
   som `random` och `clock` (`postgres-runtime.mjs:74`); implementationen kopplas in i
   `shared-room-service.mjs:61-108`. Flytta `ROOM_GAME_TIMERS` och `ROOM_LIMIT_PRESETS`
   (`packages/presentation/contracts/room-game-config.mjs:5-12`) till
   `packages/shared/blackjack-room-rules.mjs` med re-export. Alla prov oförändrade.
6. **Ta bort vetot.** Kontrollen flyttas till publiceringen av spelinställningarna
   (`packages/presentation/server/room-game-publication.mjs`) och prövas mot den längsta
   sekvensen. Vid körning faller planen tillbaka på reservtid och ett fryst tak
   `maxPresentationMs`. Acceptans: samma seed med och utan material ger identiska kort,
   utbetalningar och auditposter; en omblandning kan aldrig rullas tillbaka av presentationen.
7. **RNG-paketet `packages/game-rng`** som enda slumpkälla: `createRng` i lägena `secure`,
   `seeded` och `replay` (de två senare bara med `allowDeterministic`), `int` med rejection
   sampling, `shuffle`, `rouletteSpin`, journal med kvitto och kedja och `verifyJournal`
   ([RNG](../games/RNG.md)). Spelen tar porten `secureRandom()`; `public/blackjack.mjs`
   exporterar därefter bara `handValue`. Klart.
8. **Utfallslogg för alla spelvägar.** Generalisera `table/audit-chain.mjs:10-25` till en
   gemensam spellogg för roulette (i samma transaktion som `storage.mjs:12-37`) och nativebordet
   (skobevis via `shoe-proof.mjs`). Om nativebordet blir demo gäller steget bara rouletten.
9. **Prov, återspelning och labbexport.** `test/rng/` (chi-två, rouletteficka, bias i
   rejection-gränsen, determinism i pre-commit), `tools/rng/replay.mjs` och
   `tools/rng/export.mjs` (NDJSON/CSV med `coreSha` i huvudet, tunga körningar manuellt).
10. **Plånboken ur `server.mjs`.** `server.mjs:207-261` flyttas till en kärnmodul, till exempel
    `games/blackjack/native/wallet.mjs`. Undantagslistan i gränsprovet blir tom.

### Fas 2: flytta ut det som inte är kärna (kan gå parallellt)

11. **Talet och Astrid bort efter Jakobs ja.** Talflaggorna sätts till 0 i Render (skrivning mot
    produktionen) tillsammans med `speechFail` i `ops/cloud/config.mjs:194-196`; efter ett dygn
    raderas `speech/moving`, `speech/generated`, `dealer-speech-*`, journal och drift, och Kevin
    tar bort `speech-queue` och `moving-speech-sequence` i klienten.
12. **Admin-jobb till Vercel.** `studio-clip-fit` och `studio-lobby-media` blir en route i
    `apps/admin` eller `apps/studio` med Blob-URL som indata; läsningen av bolagspaketet
    (`/api/operators*`, `/api/operator/appearance`) flyttas till `apps/web`;
    `/api/presentation/capabilities` cachas per deploy-SHA. `studio-game/command`
    stannar, eftersom det driver kärnans bord.
13. **Spelvyn ut ur motorn (Kevin).** `/game` och `/play/roulette` serveras från Vercel ur ett
    eget paket, till exempel `packages/player-ui`. Valfritt: WS för delat bord direkt till Render
    med signerad biljett i stället för reläet i `apps/speech` (`vercel.json:18`, 600 s).

### Fas 3: versionslås

14. `tools/core-hash.mjs` räknar `coreSha` över gränslistan och `/__cloud/version` visar den
    bredvid `commitSha`. CI kräver höjd `TABLE_CONTRACT` (`coordinator.mjs:15`) eller
    kärnversion med changelog när en kärnfil ändras. Kärnan får en egen Postgres-roll. En egen
    ingång (`CROUPIER_ROLE=core`) eller Render-tjänst är valfri och kommer efter Fas 2.

## Det som raderas nu

Allt nedan har inga anropare i `public/`, `apps/` eller `packages/` på `main` 1520a11af och 0
anrop i Render-loggen 2026-11-04–05. Det görs i en egen PR efter #964.

- `server.mjs`: stubben `/api/bo/*` (410/404). Skrivningarna pensionerades i 00c11b517 (2026-10-03).
- `legacyBackofficeRedirect` i `server.mjs`: omdirigeringarna `/bo/login.html` och `/bo/set-password.html`. Ingressen
  skickar dem inte till Render. Lägg vid behov `/bo/:path*` → `/admin` i `apps/web/next.config.mjs`.
- `platform-routing.mjs:78`: vitlistan för `/bo/(gen|thumbs|img)/`. SQLite-backoffice togs bort i #820 (2026-11-02).
- `server.mjs`: `/login.html`-stubben, och oinloggade sidanrops `Location: /login.html` ändras till `Location: /`.
- `server.mjs`: `POST /calibration`, som bara svarar 403 `calibration_unavailable`.
- Gjort i borttagnings-PR:en för Astrid: `/api/astrid/*`, `/api/dealer/observation`, `/api/dealer/transcription`
  och HTTP-rutterna `/api/probe*` med sina ingressposter. `probeStore` och `probeRuntime` **behålls**, eftersom `/chat`
  använder dem för faktaminnet.
- `public/speech-playback.mjs` (62 rader), med sitt prov och raden i `.githooks/pre-commit-full:121`.
- `preview.sh` raderas redan i #964; rör den inte separat.

**Behålls:** `/api/v1/events` (`partner().handleEvents` i `server.mjs`). Studio läser den via
`createPartnerObserver` i `apps/admin/lib/partner-observer.mjs`. `/api/v1/generations` togs bort
8 nov 2026: den svarade bara 401, 404 eller 410, så `createPartnerReference` i `partner-reference.mjs`
fick aldrig någon videokarta. Videokartan (åtgärden `mapping`) och `BETTALOTTO_API` togs bort samtidigt.

## Det som inte görs

- Kärnan, tick-loopen, plånbokstransaktionen och WS-rummen flyttas inte till Vercel-funktioner.
- Presentationsplanen (`turnAt`, `endAt`) läggs inte i ett nätverkshopp utanför transaktionen.
- Pausad kod (tal, moving, Astrid) flyttas inte till nya mappar eller tjänster; den laddas lat och raderas efter beslut.
- Inga filer i `services/game` flyttas innan #964 landat.
- `/api/v1/*`, `probeStore`/`probeRuntime` och `studio-game/command` raderas inte. Provspelet (`studio-preview`) raderades 7 nov 2026 (Jakobs beslut).
- Ingen slumpfunktion får ligga kvar under `public/`.
- Ingen ny `croupier-core`-tjänst byggs innan gränsen och RNG-porten finns.
- Inga flaggor eller variabler ändras i Render utan Jakobs uttryckliga ja.
- Statistiska prov i CI kallas aldrig certifiering.

## Risker

- **WebSocket.** Reläet i `apps/speech` kapar varje socket efter högst 600 s; 3 av 64 fick 504.
  Klienten återansluter (`shared-room-client.mjs:124`), men spelaren märker hack. Löses bara av
  det valfria WS-steget.
- **Vetot bort ändrar spelbeteende.** Saknat material ger en giv med reservtid, och taket kan ge
  automatisk stand innan klippet är slut. Kräver heltäckande publiceringskontroll, Emils mätning
  av taket, Kevins visuella reserv och att utfallsoberoende-provet går igenom.
- **Sessioner.** Routes som flyttas till Vercel måste använda samma sessionskontroll som den
  signerade ingressen (`platform-routing.mjs:205-212`), annars blir det två auktoriteter.
- **Vercel-gränser.** Body högst 4,5 MB (clip-fit måste ta Blob-URL), `maxDuration` 300 s som
  standard, paket högst 250 MB; Neon via poolad anslutning.
- **Delade konstanter.** `ROOM_LIMIT_PRESETS` och `ROOM_GAME_TIMERS` importeras av ett 15-tal
  filer i Studio, bolagspaketet och `public/shared-room-layout.mjs:5`; flytten kräver re-export.
  `player-ui-build.mjs:57-58` måste fortfarande få `handValue`.
- **Spelloggen** ger något längre transaktioner för roulette och nativebordet; index och retention planeras.
- **Bevisläget.** Loggen omfattar ett dygn testtrafik; tyst betyder inte dött. Allt som raderas
  bygger också på statisk sökning och prov.
- **Samtidigt arbete.** #964, #951, `/studio` och Admin arbetar på `main`; allt sker efter #964.
- **Produktion.** Flaggbyten och borttagna variabler i Render är skrivningar mot produktionen.
  `speechFail` kan ge fel hälsostatus om den inte ändras samtidigt.
- **ffmpeg** delar event-loop med tick-loopen tills steg 12 är gjort.
- **Certifiering.** Planen stänger inte öresprecision eller avbrutna rundor (spelkärnans punkt 2 och 4).

## Insats per roll

Persondagar. Jakob har backend, Kevin frontend och overlays, Emil klipplogiken.

| Fas | Jakob | Kevin | Emil |
| --- | ---: | ---: | ---: |
| Fas 0: #964/#951, död kod, importgräns, lat laddning | 4 | 0,5 | 0 |
| Fas 1: presentationsport, vetot, RNG-paket, spellogg, prov och export, plånboken | 12,5 | 1 | 4 |
| Fas 2: tal och Astrid, Admin-jobb, spelvyn | 5,5 | 6 | 1 |
| Fas 3: `coreSha`, versionskrav i CI, databasroll | 2,5 | 0 | 0 |
| **Summa** | **cirka 24,5** | **cirka 7,5** | **cirka 5** |

Den certifierbara kärnan (Fas 0, Fas 1 och versionslåset) kostar cirka 19 dagar för Jakob, 1,5
för Kevin och 4 för Emil, ungefär 3–4 kalenderveckor. Fas 2 påverkar inte certifieringen.
Valfritt: egen kärntjänst (Jakob 3), WS direkt till Render (Jakob 1, Kevin 0,5), nativebordet
som V3-bord med en plats (Jakob 5, Kevin 2).

## Öppna beslut för Jakob

1. **Nativebordet** (`/api/table`, partnerbordet och solostarten; Admins Provspel raderat 7 nov 2026): certifiera med hashkedjad spellogg och skobevis, föra över till V3 som bord med en plats, eller märka som demo? Utfallsloggen per runda finns redan ([Fasstatus](#fasstatus) steg 8).
2. **Partner-API v1:** behålla med plånbok och launch inom kärnans gräns, eller ta bort och koppla bort Studios `partner-observer` och `partner-reference`?
3. **Talet:** permanent paus (radera, steg 11) eller tillfällig (bara lat laddning)? Ja eller nej till talflaggorna 0 i Render.
4. **Astrid-kameran:** beslutat 2026-11-05, bort (kamera, mikrofon och transkribering för alla dealers).
5. **Reservtid:** får en giv visas utan matchande klipp, och hur högt ska `maxPresentationMs` vara (med Emil)?
6. **Kärnans hem:** versionslås inom `croupier-v3` (rekommenderas) eller egen Render-tjänst efter Fas 2?
7. **WS:** direkt till Render på egen subdomän, eller kvar via Vercel-reläet med återupptagning?
8. **Render-panelen:** ja eller nej till att ta bort RunPod-, moving- och `CROUPIER_CLOUD_BOOTSTRAP_ADMIN_*`-variablerna.
9. **Marknad, labb och standard** (till exempel GLI-19): styr vilka statistiska prov och vilket exportformat steg 9 ska ha.
