# Prestanda i spel och Admin, 6 november 2026

Mätt natten 5→6 nov på Jakobs uppdrag (prestanda-underagent åt Infra-agenten).
Bara läsning mot produktionen: inga skrivningar, deployer eller env-ändringar.
Inga kodändringar i denna leverans; förslagen nedan är ordnade efter effekt.

## Slutsats

Databasen är inte trög. Låsen är det. 81 % av approllens databastid
(718 av 888 s på 23,4 h) är väntan på rådgivningslås. Den egentliga
SQL-tiden är under 3 ms per sats. Motorns CPU ligger på 1–17 % av en kärna.
Trögheten kommer av att nästan varje spelläsning tar samma globala skrivlås
som spelets drag, och att väntan sker med en anslutning ur en pool på 8.

## Mätningar

**Underlag.** pg_stat_statements 2026-11-04T23:41Z–11-05T23:04Z (Infra-agentens
ögonblicksbild), Renders metrik och request-loggar för croupier-v3
(2026-11-04T23:06Z–11-05T19:10Z, 4 514 anrop) och egna anrop 2026-11-05T23:12Z.

**Låsen (scoutgaming_main_app).**

| Sats | Anrop | Total | Medel | Max |
| --- | --- | --- | --- | --- |
| `pg_advisory_xact_lock(1129467984)` (globala låset G) | 2 261 | 428 s | 189 ms | 2,98 s |
| `pg_advisory_xact_lock($1::integer,$2::integer)` (scope, spelbord, audit) | 8 343 | 290 s | 35 ms | 2,1 s |
| `SELECT body … shared_table_rooms WHERE room_id=$1` | 712 472 (8,5/s) | 93 s | 0,13 ms | 68 ms |
| `set_config(lock_timeout, statement_timeout)` | 1 959 180 (23/s) | 22 s | 0,01 ms | 193 ms |

Bara 169 rumsskrivningar gjordes under perioden, men G togs 2 261 gånger.
De flesta G-lås tas alltså av läsningar och tick-försök utan effekt. Max 2,98 s
ligger precis under `lock_timeout` 3 s (`repository.mjs:82`): de väntningar som
når gränsen avbryts och syns inte i statistiken, utan som 503 hos spelaren.

**Motorns svarstider per väg (Render-loggar 5 nov, p50/p95).** Fönster C är
efter #984 (15:38Z).

| Väg | Före #966 (<12:34Z) | Fönster C (>15:38Z) |
| --- | --- | --- |
| `GET …/shared-room/<rum>/binding` | 2,6 / 6,1 s | **2,8 / 4,1 s** (n=99) |
| `POST /api/presentation/select` | 6,2 / 10,0 s | 0,31 / **3,9 s** |
| `GET …/shared-room/<rum>/config` | 4,9 / 7,5 s | 0,14 / 0,48 s |
| `room-layers` / `room-video` | 4,6 / 8,1 s, 4,0 / 8,4 s | 0,30 / 1,3 s, 0,51 / 2,6 s |
| `POST /api/shared-room/<rum>/command` | 0,66 / 2,6 s | 0,76 / 1,6 s |
| `POST /api/shared-room/<rum>/chat` | 8,7 s | 9,0 s (n=1) |
| `GET /api/operators/<bolag>/rooms` | 0,39 / 0,84 s | 0,69 / 1,0 s |
| `GET /api/operators` | 0,40 / 1,1 s | 0,71 / 1,4 s |
| `GET /api/presentation/layers/…` (publik, ingen lease) | 0,15 / 1,6 s | 0,48 / 1,6 s |

#966 och #984 tog bort låsen för config, klipp och lager. Bindningen och
select utan läsrätt går fortfarande två varv genom G.

**Renders metrik (dygnet före 23:07Z).** croupier-v3: frankfurt, 2c-4g, 1 instans,
CPU 0,01–0,17 kärnor, minne 170–435 MB. HTTP 200 per timme under speltid
(11–20Z): p50 0,2–1,45 s, p95 2,7–8,0 s. Nio instans-ID (deployer, omstarter).

**Egna anrop 23:12Z (6 per väg, median).** Motorn direkt: `/__cloud/health` 39 ms.
Via www: `/api/operators` 571 ms, `/api/operators/jakobsspel/rooms` 714 ms.
Admin: `/admin-app/api/project` 239 ms (111 kB), `/admin-app/api/videos` 258 ms (381 kB),
`admin/overview` 212 ms (`studio_api;dur=207`), `admin/players` 98 ms,
`auth/session` 92 ms men 1 016 ms första gången (`studio_runtime;dur=201`, kallstart).
`x-vercel-cache` MISS på alla API-svar. `/admin-app/api/dealers` och `/admin-app/api/rooms`
finns inte; Admin läser dealers via `project` och spelbord via `admin/*`.

**Neon.** ep-fragrant-meadow-b1qzb0qv: aws-eu-central-1, 0,25–8 CU,
`suspend_timeout_seconds` 0 (standard, 5 min). Ingen start/suspend sedan
2026-10-28; pollingen håller den vaken, så kallstart förklarar inte trögheten.
Vercel kör i fra1, så motor, Studio och databas delar region.
`CROUPIER_GAME_DATABASE_URL` är poolerns URL (`docs/environment-variables.json`).

## Flaskhalsar och förslag

1. **Läsningar tar det globala skrivlåset.** `leased`/`capture` kör
   `sharedTransaction({serialize:true})` två gånger per läsning
   (`services/game/shared-room/shared-room-presentation-access.mjs:174-185`, `:208`).
   Varje varv tar G (`packages/studio-registry/server/repository.mjs:83`),
   scope-låset (`:84`), rumslåset, `players … FOR UPDATE` och audit-låset
   (`services/game/games/blackjack/table/postgres-store.mjs:132-137`).
   Bindningen (`shared-room-presentation-http.mjs:20-24`) saknar `reuseGrant`.
   Chattkontexten (`shared-room-service.mjs:276`) läser också under G.
   **Förslag:** låt läsningar gå i en `REPEATABLE READ READ ONLY`-transaktion
   utan G, scope och `FOR UPDATE`, och jämför fingeravtrycket vid det andra
   varvet som i dag. **Effekt (uppskattad):** bindningen från 2,8 s mot
   0,3 s som config och lager efter #966. G-anropen minskar till skrivningarna.
2. **Varje tick-försök tar G, även när utfallet blir `superseded` eller `not_due`.** `withTickTransaction` är
   `serialize:true` (`shared-room-service.mjs:65`) och
   `prepareDealerPlaybackChoice` läser Studio-paketet under låset.
   **Förslag:** gör den låsta delen kort: läs presentationskontexten före låset
   och kontrollera bara revisionen i låset. **Effekt:** kortare låstid för drag och ticks.
3. **Väntan blockerar poolen.** Motorns pool har `max:8`
   (`services/game/storage/postgres-store.mjs:15`). Varje väntande G-lås håller
   en anslutning i upp till `lock_timeout` 3 s. Åtta samtidiga väntare stoppar
   polling, ögonblicksbilder och kommandon. Det kan förklara 503-svaren 5 nov
   (upp till 8,1 s på `room-layers`). **Förslag:** åtgärd 1 först; därefter en egen
   pool eller semafor för låsta enheter. **Effekt:** inga följdstopp.
4. **Pollingen gör fyra rundresor per läsning.** Motorn kör `runPass` var 250 ms
   (`postgres-runtime.mjs:53`, ej satt i `server.mjs:1157`). Varje pass läser
   spelbordslistan, varje spelbord, medlemmar och outbox i egna transaktioner
   (`coordinator.mjs:732-770`, `:898-911`). Varje läsning är BEGIN, `set_config`,
   SELECT och COMMIT (`postgres-store.mjs:79-80`, `:96`). Det ger ≈ 23
   transaktioner och ≈ 95 satser per sekund, nästan allt från pollingen och även utan spelare.
   **Förslag:** en transaktion per pass för läsningarna, eller timeouts i
   anslutningens `options` och läsning utan BEGIN. **Effekt:** cirka 4 gånger
   färre rundresor och kortare pass; liten effekt på upplevd tröghet.
5. **Admin-sparningar köar bakom spelet.** Skrivande Studio-transaktioner tar samma
   scope-lås (`repository.mjs:84`) som spelets delade transaktioner. Åtgärd 1 löser det mesta.
6. **Lobbyns katalog läses om för varje anrop.** `/api/operators` läser varje
   bolags spelbord i tur och ordning (`services/game/operators/public-operators.mjs:36-55`),
   och varje rumsläsning hämtar bolag, publicering, `policy.readSaved()`, gränser
   och config-huvuden utan cache (`packages/operators/server/public-rooms.mjs:85-110`).
   **Förslag:** cache per publiceringsnummer och sparad revision i 5–10 s.
   **Effekt:** 0,6–0,7 s ner mot 50 ms för lobbyn.
7. **Kallstart i Studio (låg prioritet).** Ny Vercel-instans kör migrationsplanen
   (`apps/admin/lib/studio-native-runtime.mjs:173`; 434 gånger på 23 h) och gav 1,0 s.
8. **Chatt 8–9 s, `studio-clip-fit` 4,5–5,3 s.** Troligen leverantören och låst
   kontextläsning (punkt 1). Ej uppdelat.

## Rättat direkt

Inget. De möjliga småfixarna (färre rundresor i `transaction`, ihopslagen
BEGIN och SET LOCAL) ändrar transaktionskontrakt som `test/blackjack/*`
kontrollerar sats för sats. De passar en egen PR med riktade prov.

## Inte mätt

- Låsens innehavstid per väg: motorn skickar ingen `server-timing`, och läsrollen
  saknar pg_stat_statements och rättigheter på `croupier_game.shared_table_*`.
  Rumskroppens storlek och antal spelbord är därför inte mätta.
- Spelvägarna med spelarsession (bindning, select, kommando) mättes inte själv;
  siffrorna ovan kommer från Renders request-loggar.
- Renders loggar efter 19:10Z kom inte med i API-svaret.
- Neons förbrukningshistorik kräver org_id.

Underlag och skript: `scoutgaming-recovery/2026-11-06/infra/` (pgss-ögonblicksbilden)
och `prestanda/` där (Render-metrik, request-loggar utan IP, egna tidmätningar,
Neon- och Vercel-läsningar).
