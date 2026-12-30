# Förplan för etapp 4, steg 7: kanal, spelserver, realtidskanal och ingress

> **[dorrar.md](dorrar.md) gäller före den här planen.** Texten är rättad mot den: aktören i stället för ett sessions-id, `lasAktuellVersion`, uppgraderingen genom `skyddad`, felkodernas lista, stängningens skäl, och att `050` utgår.
>
> **Rättad efter kritiken:** `behorig` har fyra utskrivna nej före sessionen, det globala låset tas av lagret, provet av kommandot mot databasen ligger i spelservern, del 0 är delad i 0a och 0b, och inget prov skrivs avslaget. Skyddsnätets nummer här är D4, D9 (serverns del), D13, D14, D15 och O2; hela listan står i `dorrar.md`, avsnitt 7.
>
> **Rättad 30 december** mot kvittona från del 0a, B och C, som ligger på `main`: `ws` 8.23.4, `x-vercel-*` i tvätten, tak i spelserverns anslutning, provet av slumpens källa, tjänstens namn hos Render och raden i `granser.json`. Den byggda delens egen plan är `steg-7-a/plan.md`.

Läget: planen är skriven mot den gamla koden i `facit` och stommen i `main`. Signaturerna i avsnitt 3.6 är stämda mot de andra stegen i `dorrar.md`. Förkortningar: `ROOM/` = `services/game/shared-room/`, `BJ/` = `services/game/games/blackjack/`, `CLOUD/` = `ops/cloud/`, `TR/` = `packages/server-transport/`, `T/` = `test/`.

## 0. Avgöranden

| # | Avgörande | Skäl |
|---|---|---|
| 1 | En process, en lyssnare. Proxyn, barnprocessen och den inre porten försvinner. | `CLOUD/gateway.mjs` skickade allt vidare till en barnprocess. Utan den behövs varken `proxyHeaders` åt det hållet, `process-group` eller loggfiltret mellan processerna. |
| 2 | Kommandot sparas först. Urvalet av vad spelaren får se görs efter commit. | I dag ligger båda urvalen inne i transaktionen (`ROOM/shared-room-service.mjs:240-251`), så ett fel i svaret rullar tillbaka rundan. Det bryter mot regel 8. Nytt: fel efter commit ger 503, rundan står kvar och samma `commandId` ger det sparade svaret. |
| 3 | Den yttre transaktionen i `service.command` tas bort. Koordinatorns egen enhet är den enda. | Den fanns för att lägga urvalet i samma commit. `assertSharedPostgresOwner` och kontrollen av nästlade transaktioner behövs då inte i kanalen. Den yttre transaktionen bar också det globala låset. Det tas nu av lagret i `grund/spelbord`, i både kommando och klocka, till steg 8. |
| 4 | Tillträdet är en ren funktion i `grund/bolag`. Kanalen läser de tre delarna genom ägarnas dörrar. | Regeln behöver spelet (`grund/publicering`), bolagen (`grund/bolag`) och spelaren (`grund/planbok`). `grund/bolag` får inte läsa de andra två, och då behövs ingen ny läsrätt. |
| 5 | Bords-id är ett UUID i små bokstäver på alla tre ställen: `grund/ingress`, kanalen och kommandot. `commandId` är också ett UUID. | Databasen har `uuid` (datamodellen, `play.tables` och `play.table_receipts`). Dagens regel `[a-z0-9_-]{1,128}` hade gett databasfel och 503. Dessutom skulle `/shared-room/halsa` vara ett giltigt bord. |
| 6 | Huvuden och miljönamn byts på båda sidor i samma PR. Nya huvuden börjar med `x-scout-`. | Båda sidor rullas ut nya, så ingen övergång behövs. |
| 7 | Bara tre signerade vägar når spelservern: kommandot, skobeviset och bordets anslutning. Hälsa och version är öppna. | Allt annat i den gamla listan hör till sidor, film, tal eller Admin, som nu bor i webben eller är borta. |
| 8 | Bordets adress (`/<bolag>/<spel>/<namn>`) når aldrig spelservern. | Målbilden säger att adressformen ska skickas in utifrån. Det behövs inte: bordssidan ligger i `ytor/webb` och ingen HTML kommer från spelservern. Avvikelse från målbildens rad om `platform-routing`. |
| 9 | `coreSha` räknas i `tjanster/spelserver/karnsumma.ts`. | Den läser filer, och det får varken `karna` eller `kontrakt` göra. `tjanster` ska inte läsa `verktyg`. |
| 10 | Ingen ny tabell. `tjanster/` äger inga tabeller och har ingen SQL. | Regel 4. |
| 11 | `ws` 8.23.4 i båda tjänsterna, låst i rotens låsfil. Beroendet är inne på `main`. | 8.22.0, som planen först sa, har en känd sårbarhet (`npm audit`, hög allvarlighet, 8.0.0 till 8.22.2). Skyddet i 8.23.4 gäller bara när `ws` svarar själv på ping, så tjänsternas egna tak behövs ändå. |
| 12 | `skyddad` svarar 204 när en uppgradering får släppas in, och `anslutning.ts` gör sedan handslaget. Allt annat skrivs ut som ett nekat handslag. | En `Response` kan inte ha status 101: Node kastar RangeError (provat). Så går också anslutningen genom samma dörr som alla rutter. |
| 13 | Stängning 1008 bär ett skäl ur en fast lista: `utloggad`, `spelet_stangt`, `spelaren_stangd`, `nekad`. | Etapp 5 behöver veta vilken ruta spelaren ska se. Ett annat bolags spelare får alltid `nekad`. |
| 14 | Spelservern skapar aldrig bordets rad. | Den skapas av `040` i steg 6 när spelet får sin första version. |

**Provat på riktigt, utanför repot:**
- **Buntningen faller med `ws`.** Stommens `npm run bygg` i `tjanster/realtidskanal` (esbuild, `--format=esm`) ger `Dynamic require of "events" is not supported` så snart `ws` importeras. Med `--banner:js="import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"` svarar den buntade filen 101. Provat med `ws` 8.23.1 och en annan esbuild än stommens.
- **`npm ci` i containern klarar sig med färre filer.** `npm ci --omit=dev --ignore-scripts --workspace=<paketet>` går igenom när bara rotens `package.json`, låsfilen och de berörda paketens `package.json` finns. Node kör `.ts` genom länken i `node_modules`. Provat med npm 11.19.1 och bara lokala paket, alltså inte med `pg` och `ws` från nätet.
- **`laser_aldrig` på en undermapp fäller hela paketet.** Raden `"tjanster/spelserver/kanal": { "laser_aldrig": ["spel"] }` gör att `granser.ts` också nekar beroendet i spelserverns `package.json`. Kravet att kanalen bara når speltypen genom `spellista.ts` blir därför ett prov.

## 1. Vad steget levererar

### `spel/blackjack/kontrakt` (finns från steg 2 och 6; steg 7 lägger till urvalen)

| Fil | Innehåll |
|---|---|
| `lage.ts` | `synligtLage`: urvalet fält för fält, med neket för dolt kort. Typen `Bordslage` finns från steg 6. |
| `handelser.ts` | Skapas i steg 6; steg 7 lägger till urvalet av händelser och presentation för spelaren |
| `kommandon.ts` | `tolkaKommando` med exakta fält, `synligtSvar`, `FELKODER` och stängningens skäl. Typen `Bordskommando` finns från steg 6. |
| `skoredovisning.ts` | `tolkaSkoredovisning`. Typen finns från steg 6. |
| `ateranslutning.ts` | `reconnectPresentation`; tas in redan i steg 6, se avsnitt 8 |

### `grund/ingress` (`@scout/grund-ingress`)

| Fil | Innehåll |
|---|---|
| `package.json`, `LAS-MIG.md` | Dörren `.`; inga beroenden |
| `index.ts` | Det paketet släpper ut |
| `installning.ts` | Två exakta adresser och hemligheten, ur en miljö som skickas in |
| `vagar.ts` | De tre signerade vägarna, hälsa och version, och bordets väg |
| `signera.ts` | Webbens och realtidskanalens sida: tvätta huvuden och signera |
| `prova.ts` | Spelserverns sida: pröva signaturen, tvätta och släppa in |
| `prov/ingress.test.ts`, `prov/vagar.test.ts` | Se avsnitt 4 |

### `tjanster/realtidskanal`

| Fil | Innehåll |
|---|---|
| `start.ts` | Läser miljön och anropar `listen()` utan villkor; hälsofrågan från stommen är kvar |
| `kanal.ts` | Servern: bordets väg, hälsofrågan, 404 utan cache för allt annat, och stängning |
| `handslag.ts` | Prövar webbläsarens anslutning och öppnar den mot spelservern; 101 till webbläsaren först efter spelserverns 101 |
| `brygga.ts` | Bryggan mellan de två anslutningarna, med tak för buffert, livstid och stängningskoder |
| `package.json`, `LAS-MIG.md` | `ws` låst, esbuild med raden ovan, dörren `.` till `kanal.ts` |
| `prov/start.test.ts` (finns), `prov/vagval.test.ts`, `prov/brygga.test.ts`, `prov/handslag.test.ts`, `prov/bunt.test.ts` | Se avsnitt 4 |

### `tjanster/spelserver`

| Fil | Innehåll |
|---|---|
| `package.json`, `LAS-MIG.md` | Beroenden: `spel-blackjack`, sju paket i `grund/`, `ws`. Dörren `.` till `server.ts`. |
| `start.ts` | Läser miljön, prövar start, skapar servern, lyssnar, kopplar avstängningen. `--prova` prövar bara inställningarna. |
| `server.ts` | `skapaSpelserver(...)`: kopplar ihop databas, speltyp, körning, kanal och rutter utan att läsa miljön |
| `rutter.ts` | Alla vägar, var och en skapad med `skyddad(...)` eller `oppen(...)` |
| `spellista.ts` | En post per speltyp; enda filen som importerar `@scout/spel-*` |
| `miljo.ts` | Prövar varje variabel och stoppar med dess namn, aldrig värdet |
| `startkontroll.ts` | Databasens version, rollen, TLS och utkorgens tabeller, innan den publika porten öppnas. Prövar också att spelserverns egen databas är den som utrullningen prövade. |
| `logg.ts` | Tillåtna loggrader med typade fält och tak per timme |
| `avstangning.ts` | Ordningen körning, HTTP, databas, med tider och `closeGateway` |
| `karnsumma.ts` | `coreSha` över de filer som avgör spelet |
| `uppgradering.ts` | Fördelaren av anslutningsförsök: okänd väg 404, under stopp 503 |
| `skobevis.ts` | Rutten för skons bevis; läsning ur `grund/spelbord`, prövning ur speltypen |
| `kanal/tilltrade.ts` | Session, bord, spel, bolag och spelare blir en bindning; prövas före, efter och under lås |
| `kanal/kommando.ts` | Prövar kroppen, anropar tjänsten och översätter felkoder |
| `kanal/http.ts` | Bryggan mellan Nodes anrop och `Request`/`Response`, med avbrott och 413 |
| `kanal/anslutning.ts` | Bordets anslutning: exakt väg, värd, ursprung och kaka; 101 efter tillträde. Tak för meddelanden och ping per anslutning, se 3.4. |
| `kanal/ursprung.ts` | Den publika adressen som enda ursprung |
| `kanal/bordskanal.ts` | Vilka som lyssnar, omläsning, versionspar, närvaro och stängningskoder |
| `kanal/tjanst.ts` | Livslängd, kommando efter commit, notiser, hälsa och stängning |
| `Dockerfile` | Låst Node, rotens låsfil, bara det servern når, användaren `node` |
| `prov/*.test.ts`, `prov/starta.ts` | Se avsnitt 4. `starta.ts` startar en riktig spelserver mot provdatabasen (ur `T/fixtures/engine-qa.mjs:169,208`). |

### Övrigt

| Fil | Innehåll |
|---|---|
| `grund/bolag/spelartilltrade.ts` | Regeln: spelets bolag eller Scout, båda aktiva, samma valuta, öppet spel |
| `.dockerignore` | `.env*`, nycklar, `**/prov`, `ytor`, `visning`, `innehall`, `nystart`, `.git`, `**/node_modules` |
| `.github/workflows/ci.yml` | Jobbet `spelserver`, och raden i slutjobbets `needs` |
| `verktyg/utrullning.ts`, `verktyg/utrullning.test.ts` | Utrullning låst till en commit |
| `verktyg/avbild.test.ts` | Jämför `COPY` i Dockerfilen med det spelservern når |
| `verktyg/granser.ts`, `verktyg/form.ts` och deras prov | En ny dörr och en ny regel, se avsnitt 6 |
| `prov/hand/{package.json,LAS-MIG.md,hand.ts,genom-kanalen.test.ts,delat-bord.test.ts}` | En hel hand genom kanalen. `hand.ts` körs i steg 8 mot den nya tjänsten. |

## 2. Rad för rad ur flyttlistan

Delarna A till F står i avsnitt 7. Numren följer ordningen i `LISTA.md`, "Etapp 4, steg 7".

| # | Gammal fil | Ny fil | Sätt | Del | Vad koden gör och vad som ändras |
|---:|---|---|---|---|---|
| 1 | `.dockerignore` | `.dockerignore` | bind om | E | Nya mappnamn. `**/.env*` och nycklar kvar. |
| 2 | `.github/workflows/product-container-check.yml` | `.github/workflows/ci.yml` | skriv om | E | Kördes bara vid push till `main` och räknades inte. Nu varje PR. |
| 3 | `services/game/access/partner-operator.mjs` | `grund/bolag/spelartilltrade.ts` | skriv om | D | Läste bolaget ur en API-nyckel. Nu jämförs spelarens bolag med spelets. |
| 4 | `CLOUD/vercel-ingress.mjs` | `grund/ingress/prova.ts` | bind om | B | Konstanttid på hemligheten och kontrollen av värd, ursprung och `https` behålls. Tal, bokmärken, Lab, roulette, film och HTML-vägen bort, och då också importerna av bolagsnamn och spelingång. |
| 5 | `packages/navigation/server/platform-routing.mjs` | `grund/ingress/{vagar,signera}.ts` | skriv om | B | Bara `backendPlatformPath` och `platformBackendHeaders`. `platformRoute` väntar till etapp 5, steg 2. |
| 6 | `TR/configuration.mjs` | `grund/ingress/installning.ts` | flytta | B | Slås ihop med `readVercelIngressConfig`, som prövar samma tre värden. |
| 7 | `TR/paths.mjs` | `grund/ingress/vagar.ts` | bind om | B | Bara bordets väg. Frågetilläggen på rad 19 bort; UUID. |
| 8 | `CLOUD/test/vercel-ingress.test.mjs` | `grund/ingress/prov/ingress.test.ts`, `tjanster/spelserver/prov/ingress.test.ts` | bind om | B, E | Se avsnitt 4. |
| 9 | `T/rooms/platform-room-routing.mjs` | `prov/hand/genom-kanalen.test.ts` | flytta | F | Hela kedjan i tre lyssnare. Kravet på två olika `ws` (rad 17-18) stryks. |
| 10 | `packages/presentation/contracts/shared-room-replay.mjs` | `spel/blackjack/kontrakt/ateranslutning.ts` | flytta | A | Tolv rader utan importer. Tas in i steg 6. |
| 11 | `ROOM/shared-room-command-contract.mjs` | `spel/blackjack/kontrakt/kommandon.ts` | flytta | A | `chip` blir hela ören, `commandId` UUID. |
| 12 | `T/blackjack/postgres-shared-command.mjs` | `tjanster/spelserver/prov/kommando-databas.test.ts` | bind om | D | Kravet på en enda yttre `BEGIN` byts mot en enhet per kommando. Fallet "projection" vänds. |
| 13 | `T/rooms/shared-room-command-contract.mjs` | `spel/blackjack/prov/kommandon.test.ts` | flytta | A | |
| 14 | `apps/speech/server.mjs` | `tjanster/realtidskanal/start.ts` | flytta | C | Sex rader; förs ihop med stommens fil. |
| 15 | `apps/speech/service.mjs` | `tjanster/realtidskanal/kanal.ts` | bind om | C | Bara bordets väg. |
| 16 | `TR/node-server.mjs` | `tjanster/realtidskanal/handslag.ts` | bind om | C | Rad 53-58 och 105-106 (tal) bort. |
| 17 | `TR/socket-core.mjs` | `tjanster/realtidskanal/{handslag,brygga}.ts` | bind om | C | Rad 80-172 blir `brygga.ts` oförändrad i sak. `platformSocketRequest` utan tal blir `handslag.ts`. |
| 18 | `apps/speech/package.json` | `tjanster/realtidskanal/package.json` | bind om | 0 | |
| 19 | `TR/package.json` | `tjanster/realtidskanal/package.json` | skriv om | 0 | |
| 20 | `apps/web/test/platform-websocket.mjs` | `tjanster/realtidskanal/prov/brygga.test.ts` | bind om | C | |
| 21 | `T/rooms/platform-room-socket.mjs` | `tjanster/realtidskanal/prov/vagval.test.ts` | bind om | C | Rad 64 läser nya `vercel.json`. |
| 22 | `T/speech/generated/platform-native-websocket.mjs` | `tjanster/realtidskanal/prov/handslag.test.ts` | bind om | C | Rad 289 väntar på klienten i etapp 5, steg 2. |
| 23 | `CLOUD/access-check.mjs` | `tjanster/spelserver/startkontroll.ts` | bind om | E | Frågade barnprocessen genom ingressen. Frågar nu den egna servern på `127.0.0.1` innan den publika porten öppnas. |
| 24 | `CLOUD/child-diagnostics.mjs` | `tjanster/spelserver/logg.ts` | skriv om | E | Läste barnets utskrift rad för rad. Nu en funktion som tar en händelse. Tillåtna fält och tak per timme behålls. |
| 25 | `CLOUD/config.mjs` | `tjanster/spelserver/miljo.ts` | skriv om | E | Från 349 rader till sju variabler. |
| 26 | `CLOUD/container-entry.mjs` | `tjanster/spelserver/{Dockerfile,startkontroll.ts}` | bind om | E | `USER node` i avbilden ersätter bytet av användare. TLS krävs. Kravet på `.neon.tech` (rad 12) och Blob (rad 11) stryks, annars kan CI inte starta den. |
| 27 | `CLOUD/gateway.mjs` | `tjanster/spelserver/{server,rutter}.ts`, `grund/ingress/prova.ts` | bind om | E, B | 421 för osignerat, hälsa, version och tidsgränser stannar. `proxyHeaders` blir tvätten i `prova.ts`. |
| 28 | `CLOUD/process-group.mjs` | `tjanster/spelserver/avstangning.ts` | flytta | E | Bara `closeGateway`. |
| 29 | `services/game/graceful-shutdown.mjs` | `tjanster/spelserver/avstangning.ts` | flytta | E | Tiderna för talet bort. 60 + 5 + 10 s ryms i värdens 90. |
| 30 | `services/game/http/game-upgrade-dispatcher.mjs` | `tjanster/spelserver/uppgradering.ts` | bind om | E | Bara bordets väg registreras. |
| 31 | `CLOUD/Dockerfile.game` | `tjanster/spelserver/Dockerfile` | skriv om | E | Utan ffmpeg. |
| 32 | `ROOM/shared-room-access.mjs` | `tjanster/spelserver/kanal/tilltrade.ts` | skriv om | D | Av 290 rader rör cirka 70 tillträdet; resten är paket, film och dealer (skattning). |
| 33 | `ROOM/shared-room-channel.mjs` | `kanal/bordskanal.ts`; `kontrakt/{lage,handelser}.ts` | bind om | D, A | Omläsning, versionspar och koder behålls. Chatt, tal och reaktioner bort. |
| 34 | `ROOM/shared-room-command.mjs` | `kanal/kommando.ts` | bind om | D | Listan säger flytta, målbilden bind om. Kravet på `blackjack-table/1` (rad 118) och tabellen med felkoder går till speltypen. |
| 35 | `ROOM/shared-room-http.mjs` | `kanal/http.ts` | bind om | D | `chat` och `film-error` bort. |
| 36 | `ROOM/shared-room-origins.mjs` | `kanal/ursprung.ts` | bind om | D | `qaOrigin` bort. |
| 37 | `ROOM/shared-room-service.mjs` | `kanal/tjanst.ts` | skriv om | D | Se avgörande 2 och 3. |
| 38 | `ROOM/shared-room-upgrade.mjs` | `kanal/anslutning.ts` | bind om | D | Frågedelarna på rad 22 bort. |
| 39 | `CLOUD/test/child-diagnostics.test.mjs` | `tjanster/spelserver/prov/logg.test.ts` | bind om | E | |
| 40 | `CLOUD/test/container-entry.test.mjs` | `prov/startkontroll.test.ts` | bind om | E | |
| 41 | `CLOUD/test/launch.test.mjs` | `prov/start.test.ts` | bind om | E | Rad 118 bort. |
| 42 | `CLOUD/test/runtime.test.mjs` | `prov/server.test.ts`, `prov/miljo.test.ts` | bind om | E | |
| 43 | `CLOUD/test/shutdown.test.mjs` | `prov/avstangning.test.ts` | bind om | E | |
| 44 | `CLOUD/test/single-origin.test.mjs` | `prov/miljo.test.ts` | bind om | E | Tar med rad 54-58 ur `studio-aliases.test.mjs`. |
| 45 | `CLOUD/test/version.test.mjs` | `prov/version.test.ts` | bind om | E | |
| 46 | `T/access/game-entry-auth-http.mjs` | `prov/behorighet.test.ts` | bind om | D | |
| 47 | `T/access/vercel-frontend-origin.mjs` | `prov/behorighet.test.ts`, `grund/konton/prov` | bind om | D | Rad 82 blir fallet att allt annat nekas. |
| 48 | `T/blackjack/blackjack-entry-http.mjs` | `prov/omstart.test.ts`; `ytor/webb/prov` i etapp 5 | bind om | D | Rad 99 nu, rad 79 i etapp 5. |
| 49 | `T/delivery/cloud-config.mjs` | `prov/miljo.test.ts` | bind om | E | Bara rad 402 och 413. |
| 50 | `T/delivery/server-shutdown.mjs` | `prov/avstangning.test.ts` | flytta | E | |
| 51 | `T/fixtures/shutdown-process.mjs` | `prov/avstangning-process.ts` | skriv om | E | Byggd kring talreläet. Ny: en riktig server med ett kommando som väntar i databasen. |
| 52 | `T/rooms/game-upgrade-dispatcher.mjs` | `prov/uppgradering.test.ts` | bind om | E | |
| 53 | `T/rooms/shared-room-access.mjs` | `prov/tilltrade.test.ts` | bind om | D | |
| 54 | `T/rooms/shared-room-channel.mjs` | `prov/bordskanal.test.ts`, `spel/blackjack/prov/lage.test.ts` | bind om | D, A | |
| 55 | `T/rooms/shared-room-command-service.mjs` | `prov/kommandotjanst.test.ts` | bind om | D | |
| 56 | `T/rooms/shared-room-command.mjs` | `prov/kommando.test.ts` | flytta | D | |
| 57 | `T/rooms/shared-room-http.mjs` | `prov/http.test.ts` | bind om | D | |
| 58 | `T/rooms/shared-room-origins.mjs` | `prov/ursprung.test.ts` | bind om | D | |
| 59 | `T/rooms/shared-room-overlap.mjs` | `prov/overlapp.test.ts` | bind om | D | Egen summafråga i stället för `F11_MONEY_SQL`. |
| 60 | `T/rooms/shared-room-service.mjs` | `prov/tjanst.test.ts` | bind om | D | |
| 61 | `T/rooms/shared-room-upgrade.mjs` | `prov/anslutning.test.ts` | bind om | D | Nyckelkoderna på rad 332-349 byts mot fel bolag. |
| 62 | `CLOUD/start.mjs` | `tjanster/spelserver/start.ts` | bind om | E | |
| 63 | `services/game/server.mjs` | `tjanster/spelserver/{start,server}.ts` | skriv om | E | 1313 rader. Bara databaspool, bordets körning, kanal och stopp har en motsvarighet. |
| 64 | `tools/render-services.json` | ingen fil | skriv om | F | Id:n läggs inte i repot. `utrullning.ts` tar dem ur miljön. |
| 65 | `T/delivery/render-deploy.mjs` | `verktyg/utrullning.test.ts` | bind om | F | |
| 66 | `tools/render-deploy.mjs` | `verktyg/utrullning.ts` | bind om | F | Grenen `preview` bort. Kontrollen av databasens version läggs till före första anropet som skriver. |

**Från andra steg, hit skjutna:**

| Gammal plats | Ny plats | Del |
|---|---|---|
| `T/fixtures/engine-qa.mjs:169,208` | `tjanster/spelserver/prov/starta.ts` | D |
| `tools/core-boundary.mjs:94-99` | `tjanster/spelserver/karnsumma.ts` | E |
| Rutten i `apps/admin/lib/shared-table-proof-readout.mjs` | `tjanster/spelserver/skobevis.ts` | D |
| `apps/admin/test/rooms/shared-table-proof-readout.test.mjs:77,85,91` | `tjanster/spelserver/prov/skobevis.test.ts` | D |
| `T/blackjack/shared-table-client-snapshot.mjs:257` | `spel/blackjack/prov/lage.test.ts` | A |
| `T/access/player-registration.mjs:140` | `grund/ingress/prov/ingress.test.ts` | B |
| `T/operators/table-address-api.mjs:207` | `grund/ingress/prov/vagar.test.ts`, vänt: adressen nekas | B |
| `T/operators/table-address-api.mjs:186` | `ytor/webb/prov`, etapp 5 (avgörande 8) | – |
| `apps/web/test/platform-ui.mjs:510`, bara delen om vägar och huvuden | `grund/ingress/prov/vagar.test.ts` | B |

**Ersätts, inte flyttas:** `ROOM/shared-room-entry.mjs`. Kravet att servern väljer bordet går till bordssidan i etapp 5. `CLOUD/test/game-image.test.mjs` ersätts av `verktyg/avbild.test.ts`.

## 3. Dörrarna

Paketet äger inga tabeller om inget annat står. Alla fel bär en fast `kod`; meddelandet innehåller aldrig indata, adresser eller hemligheter.

### 3.1 `@scout/grund-ingress`

```ts
export type Ingress = Readonly<{ publikAdress: string; spelserverAdress: string; hemlighet: string }>;
/** variabel är namnet på det som saknas eller är fel, aldrig värdet. */
export class IngressFel extends Error { readonly kod: 'ingress_saknas' | 'ingress_ogiltig'; readonly variabel: string }

/** null när ingen av de tre är satt. Kastar IngressFel när några men inte alla är satta eller när något är fel. */
export function lasIngress(miljo: Readonly<Record<string, string | undefined>>): Ingress | null;

export function arBordsId(varde: unknown): varde is string;
/** Bordets id ur exakt /shared-room/<uuid>, annars null: ingen fråga, kodning eller avslutande snedstreck. */
export function bordUrVag(rav: unknown): string | null;

export type Signerad = 'kommando' | 'skobevis' | 'anslutning';
export function signeradVag(metod: string, rav: string): Signerad | null;

/** Tar bort varje inkommet x-scout-*, x-forwarded-*, forwarded och x-vercel-*, och signerar. */
export function signera(huvuden: Headers, ingress: Ingress): Headers;

type Inkommet = Readonly<{ method?: string; url?: string; headers: IncomingHttpHeaders; rawHeaders: readonly string[] }>;
export type Provning =
  | Readonly<{ ok: true; slag: 'halsa' | 'version' }>
  | Readonly<{ ok: true; slag: Signerad; huvuden: Readonly<Record<string, string>> }>   // tvättade, med publik värd
  | Readonly<{ ok: false; status: 405 | 421 }>;
export function provaIngress(fraga: Inkommet, ingress: Ingress): Provning;

export const ANSLUTNINGSHUVUD: 'x-scout-anslutning';   // v1.<process>.<anslutning>, bara från spelserverns 101
export function lasAnslutningshuvud(rawHeaders: readonly string[]): string | null;   // kastar vid dubbelt eller trasigt
```

### 3.2 `@scout/spel-blackjack/kontrakt/*` (ren kod)

```ts
// lage.ts (tillägg; typen Bordslage skrivs i steg 6)
export class KontraktFel extends Error { readonly kod: 'lage_ogiltigt' | 'kommando_ogiltigt' | 'svar_ogiltigt' }
/** Tar bara med fält som står i listan. Kastar om bord eller spelare inte stämmer, eller om dealerns
 *  dolda kort finns med innan rundan är avräknad. */
export function synligtLage(ratt: unknown, bindning: { bordId: string; spelareId: string }): Bordslage;

// handelser.ts (tillägg; typerna Presentation och Handelse skrivs i steg 6)
export function synligPresentation(ratt: unknown, bordId: string): Presentation | null;

// kommandon.ts (tillägg; typen Bordskommando skrivs i steg 6)
export type Felkod = /* bordets 28 koder, plånbokens nekade köp och kanalens egna */ string;     // en union i koden
export const FELKODER: Readonly<Record<Felkod, 400 | 401 | 403 | 409>>;
export type Stangningsskal = 'utloggad' | 'spelet_stangt' | 'spelaren_stangd' | 'nekad';
export function tolkaKommando(bordId: string, kropp: unknown): Bordskommando;
export function synligtSvar(ratt: unknown): Kommandosvar;            // aldrig bokförings-id, journal eller andra bord

// skoredovisning.ts (tillägg)
export function tolkaSkoredovisning(varde: unknown): Skoredovisning;  // ytan prövar svaret från skobevisrutten

// ateranslutning.ts
export function reconnectPresentation(lage: Pick<Bordslage, 'roomId' | 'presentationVer'> | null, presentation: Presentation | null,
  val?: { appliedVer?: number }): { apply: true; presentation: Presentation } | { apply: false; reason: string };   // skriven i steg 6
```

Fältnamnen i läget behålls på engelska i det här steget, som i `BJ/table/coordinator.mjs`. Beloppen är hela ören. `chip` i ett kommando är också hela ören.

### 3.3 `@scout/grund-bolag` (tillägg)

```ts
export type Tilltrade =
  | { ok: true }
  | { ok: false; kod: 'fel_bolag' | 'bolag_stangt' | 'fel_valuta' | 'spel_stangt' | 'spelare_stangd' };
export function provaSpelartilltrade(underlag: {
  spel: { bolagId: string; lage: 'draft' | 'live' | 'paused' | 'removed'; valuta: string };
  spelare: { bolagId: string; valuta: string; status: string };
  spelbolag: Pick<Bolag, 'id' | 'lage'>;                    // Bolag ur samma dörr
  spelarbolag: Pick<Bolag, 'id' | 'lage' | 'hus'>;          // hus: Scout
}): Tilltrade;
```

Koden är för loggen och för spelarens egen stängningsruta. Ett annat bolags spelare får alltid samma svar, `shared_room_unauthorized`, vad som än är fel med spelet.

### 3.4 `@scout/tjanster-spelserver`

```ts
export type Bindning = Readonly<{ aktor: SpelarAktor; bolagId: string; bordId: string; spelId: string }>;   // bolagId är spelets bolag

export function skapaSpelserver(beroenden: {
  ingress: Ingress; pool: Databaspool; slump: RandomPort; klocka: { nu(): number };
  commit: string | null; karnsumma: string | null; logga?: (handelse: { slag: string } & Record<string, string | number | boolean | null>) => void;
}): { server: http.Server; starta(): Promise<void>; halsa(): Halsa; stang(): Promise<void> };

export type Halsa = { lever: boolean; klar: boolean; commit: string | null; coreSha: string | null };

// spellista.ts, bara inne i paketet
export type Speltyp = Readonly<{
  slag: 'blackjack';
  tolkaKommando: typeof tolkaKommando; synligtSvar: typeof synligtSvar; synligtLage: typeof synligtLage;
  synligPresentation: typeof synligPresentation; felkoder: typeof FELKODER;
  skapaKoordinator: typeof skapaKoordinator; oversattPresentation: typeof oversattPresentation; provaSkobevis: typeof provaSkobevis;
}>;
export function speltyp(slag: string): Speltyp;      // okänt slag kastar

// miljo.ts och startkontroll.ts
export class StartFel extends Error { readonly kod: string; readonly variabel?: string }
```

| Väg | Skydd | Svar |
|---|---|---|
| `GET /halsa` | `oppen` | `{lever,klar,commit,coreSha}`. 200 så länge processen lever, 503 under stopp. `klar` är körningens egen hälsa och ändrar inte statusen, annars startar värden om servern vid ett kort databasfel. |
| `GET`/`HEAD /version` | `oppen` | `{schemaVersion:1,commitSha,coreSha}`, fryst vid start. 503 utan commit. |
| `POST /api/shared-room/<bord>/command` | `skyddad`, spelare | `{result,replay,snapshot}`. Felkoder som i dag. |
| `GET /api/shared-room/<bord>/skobevis?sko=<id>` | `skyddad` med `{ yta: 'scout', vy: 'chef', ratt: 'skobevis.lasa' }` | `Skoredovisning`, som `project` i dag. En öppen sko visar bara åtagande och tider. Avgjort 29 december: bolaget läser beviset för sina egna bord genom ytan `operator`, i etapp 5 (5.3 PR 7). Etapp 4 bygger rutten för chefen. |
| `GET /shared-room/<bord>` med uppgradering | `skyddad`, spelare | Ramar `{type:'shared-room-state',roomId,snapshot,presentation}` |

Stängningskoder behålls: 1008 nekad eller försök att skriva, 1011 inte tillgängligt, 1012 omstart, 1013 fullt. Miljön: `PORT`, `NODE_ENV`, `PUBLIK_ADRESS`, `SPELSERVER_ADRESS`, `INGRESS_HEMLIGHET`, `SPELSERVER_DATABAS_URL`, `SPELSERVER_COMMIT` (faller tillbaka på värdens egen variabel). Realtidskanalen och webben använder samma tre ingressnamn.

**Tak i bordets anslutning (del D).** Realtidskanalen har inget tak för antalet meddelanden, så spelservern har ett eget per anslutning. Spelserverns `ws` skapas med samma två val som kanalens, `allowSynchronousEvents: false` och `autoPong: false`, och har ett tak för ping. Utan dem låser en enda anslutning med små ramar processen.

**Utrullningen (`verktyg/utrullning.ts`, byggd).** Tjänsten hos Render heter exakt `spelserver` och är en `web_service`, annars nekas utrullningen. Miljön: `RENDER_API_KEY`, `RENDER_ARBETSYTA_ID`, `RENDER_SPELSERVER_ID`, `SPELSERVER_ADRESS`, `SPELSERVER_DATABAS_VARD`, `SPELSERVER_DATABAS_NAMN` och `SCOUT_MIGRATOR_ADRESS`. `SPELSERVER_DATABAS_VARD` är den direkta adressens värd, samma som i `SCOUT_MIGRATOR_ADRESS`. Utrullningen startar `grund/databas/installera.ts` med `--vard`, `--databas` och `--roll`. Byter steg 1 namn på någon av dem nekas varje utrullning.

### 3.5 `@scout/tjanster-realtidskanal`

```ts
export function skapaRealtidskanal(beroenden: {
  miljo: Readonly<Record<string, string | undefined>>; commit: string | null;
  WebSocket?: typeof import('ws').WebSocket; brygga?: { closeTimeoutMs?: number };
}): http.Server;                                  // server.close() tömmer öppna bryggor
```

Fel till webbläsaren är 400, 401, 403, 409, 429, 503 och 504 ur spelservern, annars 502. Saknas inställningen svarar bordets väg 503 och hälsofrågan fortfarande 200.

### 3.6 Vad steget behöver av andra

| Från | Signatur jag räknar med | Steg |
|---|---|---|
| `grund/databas` | `Tx`, `Las`, `Databaspool`; `skapaPool({ adress, ca?, max?, namn? })`, `provaAdress(adress).roll === 'spelserver'`, `skapaPooltryck(pool)`, `pool.end()`, `kravSchema(pool, versioner)`, `saktDatabasfel(fel)` | 1 |
| `prov/databas`, `prov/fixtur` | `nyProvdatabas(t).som('spelserver')`, `egetKluster(t).startaOm(...)`, `startaBarn(t, fil)`; Scout, två bolag och ett stängt, två valutor, öppna, pausade och borttagna spel | 1 |
| `grund/slump` | `RandomPort` ur `/kvitto` och `secureRandom()` ur `/kalla`; i prov `seededRandom` ur `@scout/prov-fixtur/slump` | 2 |
| `spel/blackjack/kontrakt` | Typerna i `lage.ts` och talen i `granser.ts` och `tider.ts` | 2 |
| `grund/planbok` | `hamtaSpelare(las, spelareId)`, som ger bolag, valuta och status eller `null` | 3 |
| `grund/konton/kanal` | `skyddad(kanal, krav, gor)` och `oppen(gor)`, mot `Request` och `Response`, så att webben och spelservern delar dem | 4 |
| `grund/konton/kanal` | `lasSession(db, huvuden, { yta: 'player', nu }): Promise<SpelarAktor \| null>`; `provaUnderLas(tx, aktor, { avbryt? }): Promise<boolean>`, som låser kontot delat och sessionen sist; `gallerAnnu(db, aktor)` för en öppen kanal | 4 |
| `grund/bolag` | `lasBolag(db, ids): Promise<ReadonlyMap<string, Bolag>>` med `lage` och `hus` | 4 |
| `grund/publicering` | `lasAktuellVersion(db, gameId): Promise<{ version: Spelversion; lage; oppet } \| null>` för tillträdet: speltyp, valuta och läge i ett svar. `oppet` är till för klockan; tillträdet använder `lage` och bolagens egna lägen, så att det kan säga varför. `lasSpelstart` används inte här, för den kastar utan att säga varför. | 5 |
| `grund/spelbord` | `lasBord(db: Las, bordId): Promise<{ bordId, spelId, bolagId } \| null>`, så att bordet leder till spelet | 6 |
| `grund/spelbord` (`lasSkounderlag` också) | `skapaBordskorning({ pool, skapaKoordinator, oversatt, klocka, slump, behorig, vidCommit, vidObservation, harLyssnare }): Bordskorning` med `starta`, `stoppa`, `pumpa`, `vack`, `halsa()`, `bordshalsa(bordId)`, `kommando(ctx, kommando)`, `lage(bordId, spelareId)`, `narvarande(bordId, spelareId)`, `presentation(bordId)`; `lasSkounderlag(db, bordId, skoId?)` | 6 |
| `spel/blackjack/spelbord` | `skapaKoordinator`, `oversattPresentation`, `provaSkobevis(underlag, bordId): Skoredovisning` | 6 |

**Krav på `behorig(tx, { spelareId, bordId, commandId, authority, lockedPlayers })`:** körs efter låsen på bord och spelare men före kvittot, också vid omförsök (`BJ/table/coordinator.mjs`, `command`). Bara `true` släpper igenom. `authority` är `{ bindning: Bindning, avbryt: AbortSignal }`. Funktionen skrivs i `kanal/tilltrade.ts`. Den nekar i den här ordningen, och varje rad har ett nekat prov som setts falla:

| # | Nekar när | Varför |
|---:|---|---|
| 1 | `bindning.aktor.slag` inte är `player` | En Scout- eller bolagssession spelar aldrig |
| 2 | Aktörens konto inte är `spelareId` | Annars spelar en giltig session med någon annans pengar |
| 3 | `bindning.bordId` inte är `bordId` | Annars gäller tillträdet ett annat bord, kanske hos ett annat bolag |
| 4 | Spelaren saknas i `lockedPlayers` | Annars prövas ett konto vars saldo inte är låst |
| 5 | Tillträdet nekar: bolagen, valutan, spelets eller spelarens läge | Läses på nytt i samma transaktion |
| 6 | `provaUnderLas` svarar nej | Session, epok och utgång. Alltid sist, eftersom det tar de sista låsen |

**Uppgraderingen:** `anslutning.ts` gör om anropet till en `Request`, kör den genom `skyddad(...)` och öppnar 101 bara när svaret är 204. Varje annan status blir samma nekade handslag som i dag.

**Tre frågor som är avgjorda:**
- Bordets rad skapas av databasen när spelet får sin första version (`040`, steg 6). Id:t är ett vanligt uuid.
- En spelare som sitter i en hand när spelet pausas nekas bordet (`T/rooms/shared-room-access.mjs:219`), och körningen avräknar rundan på tid. Som i dag. Insatser som bara är lagda och inte dragna släpps av klockan när fönstret stänger, och ingen ny runda börjar (steg 6, N29).
- Rollen `spelserver` får redan läsa `identity.operators`, `publish.games` och `publish.game_versions` i steg 1. Den har ingen rätt på `publish.game_addresses`, och det stämmer med avgörande 8: adressen når aldrig spelservern. Ledarens avgörande 30 december: läser steg 6 adressen läggs rätten till, med skälet i matrisen (`dorrar.md`, avsnitt 6).

## 4. Proven

Antalet är `test(` i den gamla filen. Där en slinga skapar flera fall räknas den en gång. "Kvar" är min bedömning ur fallens namn och kod; varje struket fall ska stå i PR:en med skäl.

| Gammal provfil | Fall | Kvar | Ny plats | Stryks eller ändras |
|---|---:|---:|---|---|
| `CLOUD/test/vercel-ingress.test.mjs` | 16 | 5 | `grund/ingress/prov/ingress.test.ts` (4), `spelserver/prov/ingress.test.ts` (1) | Kvar: 39, 126, 242 och 266. Rad 82, 98, 303 och 312 blir ett fall: gamla vägar nekas. |
| `CLOUD/test/child-diagnostics.test.mjs` | 22 | 7 | `spelserver/prov/logg.test.ts` | Kvar: 21, 31, 44, 54, 145, 391, 445. Resten är tal, film och chatt. |
| `CLOUD/test/container-entry.test.mjs` | 3 | 2 | `spelserver/prov/startkontroll.test.ts` | Kvar: 18 (användaren är inte root, prövas i CI-jobbet) och 51 |
| `CLOUD/test/launch.test.mjs` | 7 | 6 | `spelserver/prov/start.test.ts` | Rad 118 bort |
| `CLOUD/test/runtime.test.mjs` | 29 | 9 | `spelserver/prov/{server,miljo}.test.ts` | Kvar: 131, 153, 175, 363, 385, 416, 493, 514, 571 |
| `CLOUD/test/shutdown.test.mjs` | 3 | 3 | `spelserver/prov/avstangning.test.ts` | Slingan får den nya fixturen |
| `CLOUD/test/single-origin.test.mjs` | 4 | 2 | `spelserver/prov/miljo.test.ts` | Kvar: 22, 67 |
| `CLOUD/test/studio-aliases.test.mjs` | 1 av 3 | 1 | `spelserver/prov/miljo.test.ts` | Bara rad 54 |
| `CLOUD/test/version.test.mjs` | 3 | 3 | `spelserver/prov/version.test.ts` | |
| `T/rooms/platform-room-routing.mjs` | 7 | 7 | `prov/hand/genom-kanalen.test.ts` | |
| `T/rooms/shared-room-command-contract.mjs` | 12 | 12 | `spel/blackjack/prov/kommandon.test.ts` | Rad 98, 111 och 150 kör den riktiga koordinatorn och väntar på steg 6 |
| `T/rooms/platform-room-socket.mjs` | 12 | 8 | `realtidskanal/prov/vagval.test.ts` | Bort: 104, 112, 118, 183 |
| `T/rooms/game-upgrade-dispatcher.mjs` | 7 | 7 | `spelserver/prov/uppgradering.test.ts` | |
| `T/rooms/shared-room-access.mjs` | 42 | 17 | `spelserver/prov/tilltrade.test.ts` | Kvar: 219, 441, 451, 461, 468, 478, 493, 499, 507, 516, 522, 528, 535, 574, 586, 612, 624. Resten prövar paket, klipp och dealer. |
| `T/rooms/shared-room-channel.mjs` | 27 | 21 | `spelserver/prov/bordskanal.test.ts` (18), `spel/blackjack/prov/lage.test.ts` (3: 196, 359, 571) | Bort: 44, 57, 459, 482, 497, 523 |
| `T/rooms/shared-room-command-service.mjs` | 21 | 17 | `spelserver/prov/kommandotjanst.test.ts` | Bort: 179, 194, 344, 361. Rad 80, 110 och 130 ändras enligt avgörande 2 och 3. |
| `T/rooms/shared-room-command.mjs` | 14 | 14 | `spelserver/prov/kommando.test.ts` | |
| `T/rooms/shared-room-http.mjs` | 10 | 9 | `spelserver/prov/http.test.ts` | Rad 214 bort |
| `T/rooms/shared-room-origins.mjs` | 3 | 2 | `spelserver/prov/ursprung.test.ts` | Rad 71 bort |
| `T/rooms/shared-room-overlap.mjs` | 3 | 3 | `spelserver/prov/overlapp.test.ts` | Rad 69: fel i urvalet rullar inte längre tillbaka |
| `T/rooms/shared-room-service.mjs` | 20 | 10 | `spelserver/prov/tjanst.test.ts` | Kvar: 174, 185, 200, 213, 223, 234, 247, 266, 321, 329 |
| `T/rooms/shared-room-upgrade.mjs` | 15 | 14 | `spelserver/prov/anslutning.test.ts` | Rad 69 bort; 331 och 357 får fel bolag |
| `T/blackjack/postgres-shared-command.mjs` | 3 | 3 | `spelserver/prov/kommando-databas.test.ts` | Tre `t.test` utan omslutande `test()`; får det. Filen ligger här, eftersom urvalet och tillträdet finns i kanalen och `spel` inte får läsa `tjanster`. |
| `T/blackjack/blackjack-entry-http.mjs` | 2 | 1 | `spelserver/prov/omstart.test.ts` | Rad 79 i etapp 5 |
| `apps/web/test/platform-websocket.mjs` | 13 | 12 | `realtidskanal/prov/brygga.test.ts` | Rad 62 bort (GPU-worker) |
| `T/speech/generated/platform-native-websocket.mjs` | 12 | 9 | `realtidskanal/prov/handslag.test.ts` | Bort: 113, 300. Rad 289 i etapp 5. |
| `T/access/game-entry-auth-http.mjs` | 1 | 1 | `spelserver/prov/behorighet.test.ts` | |
| `T/access/vercel-frontend-origin.mjs` | 2 | 1 | `spelserver/prov/behorighet.test.ts` | Rad 82 ingår i "allt annat nekas" |
| `T/delivery/cloud-config.mjs` | 22 | 2 | `spelserver/prov/miljo.test.ts` | Kvar: 402, 413 |
| `T/delivery/server-shutdown.mjs` | 6 | 6 | `spelserver/prov/avstangning.test.ts` | |
| `T/delivery/render-deploy.mjs` | 16 | 16 | `verktyg/utrullning.test.ts` | Fallen om `preview` görs om till fel tjänst |
| Brutna ur andra filer (avsnitt 2) | 7 | 7 | `ingress` 3, `skobevis` 3, `lage` 1 | |
| **Summa** | **365** | **237** | | |

**Nya prov:**

| Prov | Var | Ses falla när |
|---|---|---|
| Hela bordet över HTTP och WebSocket: insats, omförsök med samma id, omstart mitt i handen, avräkning och skobyte (ersätter `T/blackjack/table-http.mjs`) | `prov/hand/delat-bord.test.ts` | Kvittot hoppas över |
| Rörelsevalet eller urvalet kastar fel mitt i rundan: saldo, bokföring, journal och kvitto är desamma som utan fel, och omförsök ger samma svar | `spelserver/prov/kommandotjanst.test.ts` och `delat-bord.test.ts` | Urvalet flyttas in före commit |
| Scouts spelare släpps in hos Bolag A och B; Bolag A:s spelare nekas hos B | `grund/bolag/prov/spelartilltrade.test.ts`, `spelserver/prov/tilltrade.test.ts` | Villkoret om bolag tas bort |
| Samma nek vid HTTP-kommando, vid anslutning, vid omläsning och under lås | `spelserver/prov/tilltrade.test.ts` | Någon av de fyra kontrollerna tas bort, en i taget |
| `behorig` nekar fel sorts aktör, en annan spelares konto, ett annat bord och en spelare utan lås: fyra fall, och inget av dem når sessionen, kvittot eller pengarna | `spelserver/prov/tilltrade.test.ts` | Motsvarande rad tas bort, en i taget |
| Spelbolaget stängs medan ett kommando pågår: det påbörjade går klart, nästa nekas. Steg 8 ändrar förväntan när bolagslåset kommer | `spelserver/prov/kommando-databas.test.ts` | Läsningen av bolaget i `behorig` tas bort |
| Spelbolaget stängs, spelarbolaget stängs, fel valuta, pausat spel, borttaget spel: ett fall var | `grund/bolag/prov/spelartilltrade.test.ts` | Motsvarande rad tas bort |
| Ett bord hos ett annat bolag och ett bord som inte finns ger samma svar | `spelserver/prov/tilltrade.test.ts` | Koden läcker ut |
| Dealerns dolda kort: varje ram under en hel runda söks igenom efter kortet och skons kommande kort | `spel/blackjack/prov/lage.test.ts`, `delat-bord.test.ts` | Neket i `synligtLage` tas bort |
| Alla rutter i `rutter.ts` svarar 401 utan session, utom hälsa och version | `spelserver/prov/behorighet.test.ts` | En rutt byts till `oppen` |
| En Scoutsession blir aldrig en spelarsession, och tvärtom | `spelserver/prov/behorighet.test.ts` | Ytan inte prövas |
| Ett osignerat anrop når varken session eller databas: 421 | `spelserver/prov/ingress.test.ts` | Signaturen inte prövas |
| Kanalen importerar aldrig `@scout/spel-*`; bara `spellista.ts` gör det | `spelserver/prov/kanalens-granser.test.ts` | En import läggs till |
| Spelservern kopplar bara in `secureRandom()`. Regeln `utan_egen_slump` ser inte tal som räknas fram ur `randomBytes`, så provet behövs. | `spelserver/prov/start.test.ts` | En egen port kopplas in i stället |
| En anslutning som skickar fler meddelanden eller fler ping än taket stängs, och de andra anslutningarna svarar under tiden | `spelserver/prov/anslutning.test.ts` | Taket eller ett av de två valen till `ws` tas bort |
| Starten nekas när spelserverns databas är en annan än den utrullningen prövade | `spelserver/prov/startkontroll.test.ts` | Jämförelsen tas bort |
| Den buntade filen startar och öppnar en anslutning | `realtidskanal/prov/bunt.test.ts` och jobbet `bygg` | Raden för `require` tas bort |
| Dockerfilens `COPY` täcker allt som spelservern når, och inget annat lager | `verktyg/avbild.test.ts` | En rad tas bort eller `innehall/` läggs till |
| Loggrader innehåller varken kaka, spelar-id eller databasadress | `spelserver/prov/logg.test.ts` | Ett fält läggs till utan att stå i listan |
| Två spelservrar mot samma databas: ett kommando i den ena syns i den andras anslutning inom två sekunder | `spelserver/prov/overlapp.test.ts` (rad 144 i dag) | `vidObservation` kopplas bort |

Provet av pengar, samtidighet och bolag körs mot riktig PostgreSQL 18 i jobbet `databas`.

## 5. Databasfunktioner och filnummer

Steget behöver varken databasfunktioner eller nya rättigheter. Allt som `spelserver` läser finns i steg 1:s rollfil. Numren 050 till 059 är lediga.

Ingen kö i databasen (`LISTEN`) läggs till. Den andra spelserverns ändringar märks genom körningens vanliga varv (250 ms), som i dag.

## 6. Ändringar i `granser.json` och verktygen

```json
"grund/ingress": { "laser_aldrig": ["grund/databas"] },
"tjanster/realtidskanal": { "laser_aldrig": ["spel", "visning", "innehall", "grund/databas", "grund/konton", "grund/bolag", "grund/planbok", "grund/publicering", "grund/spelbord", "grund/slump", "grund/filer", "grund/jobb"] },
"tjanster/spelserver": { "laser_aldrig": ["grund/filer", "grund/jobb"] }
```

- **Raden för `tjanster/realtidskanal` ersätter steg 2:s rad**, som bara nekade `grund/slump/kalla.ts`. Den här nekar hela `grund/slump`. Steg 2:s rad för `tjanster/dealerworker` är kvar. Får `tjanster/spelserver` fler ord i del 0b läggs de i raden som finns. Ingen nyckel får stå två gånger i `mappar`, för JSON tar tyst den sista.
- **Till del E, inte infört:** fältet `laser_bara` i `verktyg/granser.ts`. Med dagens verktyg ger en kanal som importerar `pg` noll brott, eftersom `laser_aldrig` bara prövas mot filer i repot. Raden blir `"tjanster/realtidskanal": { "laser_bara": ["grund/ingress", "ws"] }`. Ändringen och provet står i `steg-7-a/rattning-ovrigt.json`.
- **Inte infört:** `tsc --skipLibCheck false` i skriptet `typer` i rotens `package.json`. `ws` har inga egna typer, och utan ändringen blir ett felstavat typnamn i `ws.d.ts` tyst `any`.
- Ingen `laser` för tjänsterna. De får läsa nedåt utan rad, och `laser: ["spel/blackjack"]` skulle också kräva `spel/blackjack/klient` så snart den finns i etapp 5.
- `aldrig_i_webblasaren` får `grund/ingress`, eftersom hemligheten går genom den.
- Raderna för `grund/ingress` och `tjanster/realtidskanal` går in med del 0a, raden för `tjanster/spelserver` med del 0b.
- `tabeller` ändras inte. Läsare av `publish.games`, `identity.operators` och `play.players` är ägarnas egna mappar (avgörande 4).
- `verktyg/granser.ts` får en ny export, `spelservernNar(rot, installning): string[]`, som är samma kedja som regel 8 redan räknar. Målbilden säger att jämförelsen med Dockerfilen finns där; i stommen saknas den.
- `verktyg/form.ts` prövar i dag bara `route.ts` i `ytor/`. Den får regeln att varje post i `tjanster/spelserver/rutter.ts` börjar med `skyddad(` eller `oppen(`, och att `createServer(` bara finns i `server.ts`. Ett prov per fall.
- `verktyg/form.ts` får dessutom, i en egen PR från ledaren, regeln att de två installationerna på Vercel, tjänsterna `webb` och `realtidskanal` i `vercel.json`, har samma `installCommand` (efter den externa granskningen 30 december). Den hör inte till del E.
- `verktyg/ci.test.ts` får jobbet `spelserver`.
- **Löst fall från steg 1:** `T/storage/database-roles.mjs:766` blir ett prov här: varje tabell och kolumn som koden för `spelserver` läser eller skriver finns i `MATRIS`, och inget annat (del E).
- `spel/blackjack/prov/dorr.test.ts` rörs bara om en ny dörr läggs till. Steg 7 lägger inte till någon.

**CI-jobbet `spelserver`:** bygger avbilden, startar den först utan nät med `--prova` och söker igenom filerna (inga prov, inga fixturer, ingen media, ingen `ytor/`). Sedan startar det provdatabasen med TLS, kör `installera.ts`, startar avbilden mot den och frågar `/halsa` tills `klar` är sann. Alla värden är påhittade; inget läses ur hemligheter.

## 7. Delarna

| Del | Skriver bara i | Beror på |
|---|---|---|
| 0a. Skelett för ingressen (ledaren). Inne på `main`. | `package.json`, `LAS-MIG.md` och tomma dörrar med typer i `grund/ingress` och `tjanster/realtidskanal`, rotens låsfil, deras två rader i `granser.json` | Steg 1. `ws` är inne på `main`. |
| 0b. Skelett för spelservern (ledaren) | Samma sak för `tjanster/spelserver` och `prov/hand`. Typerna kommer ur steg 4, 5 och 6 | Steg 6 |
| A. Kontraktet | Urvalen i `spel/blackjack/kontrakt/{lage,handelser,kommandon,skoredovisning}.ts`, `spel/blackjack/prov/{lage,kommandon}.test.ts` | Steg 6 del 0, som skriver typerna |
| B. Ingressen. Inne på `main`. | `grund/ingress/` | 0a |
| C. Realtidskanalen. Inne på `main`. | `tjanster/realtidskanal/` | 0a; B:s typer |
| D. Bordets kanal | `tjanster/spelserver/{kanal/,spellista.ts,rutter.ts,skobevis.ts}`, `grund/bolag/spelartilltrade.ts` med prov, och D-raderna i `tjanster/spelserver/prov/`, också `kommando-databas.test.ts` | 0b; A:s och steg 4-6:s typer |
| E. Processen och avbilden | `tjanster/spelserver/{start,server,miljo,startkontroll,logg,avstangning,karnsumma,uppgradering}.ts`, `Dockerfile`, E-raderna i `prov/`, `.dockerignore`, `.github/workflows/ci.yml`, `verktyg/{granser,form,ci,avbild}*` | 0b; D:s dörr `skapaKanaltjanst(...)` |
| F. Utrullning och hel hand | `verktyg/utrullning*`, `prov/hand/`, också en scen med tal för `lead_ms` och `card_ms`, inlagd som rollen `studio`. `innehall/scener` finns först i etapp 5. | 0b; `verktyg/utrullning*` väntar inte på något. Körs mot B-E när de finns |

Gränsen mellan D och E är två funktioner som skrivs som typer i skelettet: `skapaKanaltjanst(...): { starta, stang, halsa, uppgradera }` och `rutter(tjanst): Rutt[]`. `package.json` rörs bara av del 0a och 0b; ett nytt beroende går genom ledaren. Ordning in i `main`: 0a, B och C är inne. Efter steg 6: 0b och A, sedan D, sedan E, sist F.

## 8. Vad som kan byggas i förväg

Del B, del C och `verktyg/utrullning.ts` är redan inne på `main`.

| Kan byggas nu | Mot vad |
|---|---|
| Urvalen i `lage.ts`, `handelser.ts` och `kommandon.ts` | Typerna i steg 6 del 0; de nio fallen utan koordinator |
| `bordskanal.ts`, `http.ts`, `kommando.ts`, `anslutning.ts`, `ursprung.ts` | De tar in `authorize`, `readSnapshot` med flera som argument redan i dag, och proven använder låtsade portar |
| `spelartilltrade.ts` | Ren funktion |
| `avstangning.ts`, `logg.ts`, `miljo.ts`, `uppgradering.ts` | Inget |

| Måste vänta | På |
|---|---|
| `tilltrade.ts` under lås, `skyddad`/`oppen` på riktigt | Steg 4 |
| Bordets spel, valuta och läge | Steg 5: `lasAktuellVersion` |
| `tjanst.ts` mot riktig körning, `spellista.ts`, `skobevis.ts` | Steg 6 |
| `server.ts`, `start.ts`, `karnsumma.ts`, avbilden och CI-jobbet | Steg 1 till 6, och D |
| `prov/hand/delat-bord.test.ts` | Alla |

**Ska in tidigare än listan säger:** `ateranslutning.ts` går in i steg 6. `outbox-presentation.mjs:53` och två prov i steg 6 läser den. Den har inga importer.

## 9. Risker, och det som lämnas kvar

| # | Risk | S | P | Åtgärd |
|---:|---|---:|---:|---|
| 1 | När urvalet flyttas ut efter commit kan spelaren få 503 fast insatsen är lagd. Klienten måste försöka om med samma `commandId`, annars läggs insatsen två gånger. | 3 | 5 | Kvittot är spärren. Provet av fel efter commit finns innan koden. Kravet på klienten skrivs i kontraktet och i `spel/blackjack/LAS-MIG.md` för etapp 5. |
| 2 | Tillträdet läses ur tre paket i fyra lägen. Missas ett läge kommer fel bolag in, eller så stängs Scouts spelare ute. Ett bolag som stängs samtidigt som ett kommando kan dessutom hinna få igenom just det kommandot, eftersom låset på bolagen kommer först i steg 8. | 3 | 5 | En enda funktion, `provaBindning`, för alla fyra lägena. Ett prov per läge som ses falla. Fallet med samtidig stängning visar det som gäller nu: det påbörjade kommandot går klart och nästa nekas. Steg 8 ändrar förväntan. |
| 3 | Dörrarna i steg 4 till 6 blir annorlunda än i avsnitt 3.6, särskilt `skyddad` mot `Request` och aktören under lås. | 2 | 3 | Avstämt i `dorrar.md`. Del 0 jämför typerna med koden. Bara `tilltrade.ts`, `tjanst.ts` och `spellista.ts` rör andras dörrar. |
| 4 | Buntningen eller Vercels egen omskrivning klarar inte `ws`. | 3 | 3 | Raden ovan, provet i `bygg`, och ett förhandsbygge före merge om ledaren har ja till det. |
| 5 | Två spelservrar kör samtidigt under en utrullning. | 2 | 4 | Dagens lås och observationer följer med. Överlappsprovet körs mot riktig PostgreSQL. |
| 6 | Avbildens installation skiljer sig när paket hämtas från nätet. | 2 | 2 | Del E bygger avbilden först, innan resten av delen skrivs. |
| 7 | Värdens 90 sekunder räcker inte om ett kommando står i kö. | 2 | 3 | Databasen stängs inte om körningen inte hunnit klart, som i dag (`T/delivery/server-shutdown.mjs:148`). |

S är sannolikhet och P påverkan, 1 till 5 (skattning).

**Spelservern på Render har ägarens ja** (30 december). Ja:et täcker tjänsten, dess miljövariabler och den första utrullningen, som en åtgärd. Ledaren säger till innan den görs, och senare ändringar kräver ett nytt ja. **Ägarens ja behövs fortfarande före:** nya miljövariabler i Vercel och ett eventuellt förhandsbygge. Inget av det ingår i PR:erna. Utan variablerna svarar kanalen 503 på bordets väg och 200 på hälsofrågan. Därför kunde del 0a, B och C gå in före.

**Lämnas till steg 8:** ny låsordning med delat lås på bolagen, utkorgen och mottagaren bort (då läser kanalen läge och presentation ur samma rad och väntan på versionspar faller), och `prov/hand/hand.ts` mot den nya tjänsten med omstart.

**Lämnas till etapp 5:** `platformRoute`, bordssidan som väljer bord, bordets adress, webbläsarens klient (rad 289 i handslagsprovet), sidan som visar skons bevis, och mätningen av `lead_ms` och `card_ms`. Webbens produktionsbygge ska stanna när `VERCEL_ENV` är `production` och ingressens inställning saknas. Webben väljer ut sina egna kakor före `signera`, eftersom hela kakan skickas vidare. **Etapp 6:** `utrullning.ts` frågar `grund/jobb` före en utrullning av dealerworkern. **Etapp 7:** gamla tjänster och gamla variabler med prefixet `CROUPIER_` raderas. GPU-kedjan raderas inte: paketet, alla GPU-platser, mallarna och nycklarna står kvar tills ägaren säger annat.

**Avvikelser från målbild och lista att godkänna:** avgörande 5 (UUID), 8 (bordets adress når aldrig spelservern), ingen `render-services.json`, och att besökarens nätadress inte skickas vidare (`T/access/player-registration.mjs:140`): registreringen sker nu i webben, så spelservern behöver den inte.
