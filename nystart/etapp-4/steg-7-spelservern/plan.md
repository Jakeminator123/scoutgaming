# Etapp 4, steg 7, andra delen: spelservern

Planen säger vad den här körningen levererar, vem som bygger vad och vilka dörrar senare steg får räkna med. Underlaget är [förplanen](../plan-7.md) och [dörrarna](../dorrar.md), prövade mot koden som ligger på grenen. Säger de olika gäller koden, sedan den här planen.

Gamla sökvägar gäller den gamla koden (`facit`). Förkortningar: `ROOM/` = `services/game/shared-room/`, `CLOUD/` = `ops/cloud/`, `T/` = `test/`. `S/` = `tjanster/spelserver/`.

Läget i korthet:

- Målet är första spelbara handen: `node start.ts` i `tjanster/spelserver` startar mot en riktig databas och tar emot spelarens kommandon, och realtidskanalen når den.
- Av flyttlistans 66 rader är 18 redan inne, 44 byggs nu och 4 lämnas till ledaren (avbilden, CI och en hel hand i `prov/hand`).
- En förberedelse, sedan sex delar som byggs samtidigt: `kontraktet`, `tilltradet`, `kommandot`, `tjansten`, `anslutningen` och `processen`.
- 179 gamla fall tas in. Inget nytt paket från nätet, ingen tabell, ingen databasfil och ingen ändring i CI.
- Alla sex delar rör pengar, behörighet eller utfall och byggs på högsta nivån.

### Avgöranden i den här planen

| # | Avgörande | Skäl |
|---:|---|---|
| 1 | Kommandot sparas först. Urvalet görs efter commit. Ett fel efter commit ger 503, och samma `commandId` ger det sparade svaret. | Regel 8 i målbilden. Förplanens avgörande 2 |
| 2 | Resultatet är dolt så länge läget har `phase: 'round'`, alltså tills pengarna är bokförda. Regeln står i avsnitt 3.2. | Lämnat från steg 6. Annars syns utfallet före avräkningen |
| 3 | En enda funktion, `provaBindning`, prövar tillträdet vid kommando, anslutning, omläsning och under lås. | Förplanens risk 2 |
| 4 | En inloggad spelare som nekas bordet får 101 och sedan stängning 1008 med skälet, innan något är läst. Ingen session och en trasig fråga blir ett nekat handslag. | En webbläsare kan inte läsa statusen på ett nekat handslag. Så gjorde också den gamla koden (`T/rooms/shared-room-upgrade.mjs:331`). Förplanens avgörande 12 justeras |
| 5 | Klockans lyssnare svarar synkront. Allt arbete körs i bakgrunden, med egen tidsgräns och fångat fel. | `skapaBordskorning` väntar på `vidCommit` och `vidFel` utan tidsgräns, så ett löfte som hänger stannar alla bord |
| 6 | Skobevisrutten svarar med `Skobevissvar`: listan över skor och den valda redovisningen. | Etapp 5 har beställt den formen |
| 7 | Spelserverns `ws` får inga egna typer. `tjanster/realtidskanal/ws.d.ts` gäller redan hela rotens typkontroll. | En andra deklaration av samma modul krockar |

### Det som inte stämde i underlaget

| Underlaget säger | Koden säger | Följd |
|---|---|---|
| `skyddad` klarar skobevisets fråga (`plan-7`, 3.4) | `skyddad` skickar aldrig vidare vilka sökfrågor som är tillåtna, så `?sko=` ger 400 | `kanal/http.ts` lyfter ut frågan till ett eget huvud före `skyddad` (3.6). Till ledaren: `sok?` i `Kanalkrav` |
| `sko` är valfri i rutten | Ingressen släpper bara in exakt `?sko=<uuid>` | Listan utan vald sko nås först när ingressens mönster ändras. Till ledaren |
| `dorrar.md` 2.1 och 2.10 är fullständiga | `pagar(pool)` och fältet `fel` i `vidFel` finns i koden men saknas där | Förberedelsen för in dem ordagrant (avsnitt 7) |
| `ateranslutning.ts` tas in | Den kom in i steg 6 | Rad 10 är klar |
| Sju paket i `grund/` | Åtta: `bolag`, `databas`, `ingress`, `konton`, `planbok`, `publicering`, `slump`, `spelbord` | `package.json` |
| Startkontrollen kräver spelbordets databasfiler | Koden läser också `own_table_design_id` ur 033 | Listan är 1, 10, 11, 30, 32, 33 och 40 |
| `CLOUD/test/launch.test.mjs`: 7 fall, 6 kvar | 8 fall, varav ett i en slinga. 7 kvar | Avsnitt 4 |
| `CLOUD/test/container-entry.test.mjs`: kvar 18 och 51 | Rad 35 har också kravet på TLS | 35 och 51 tas in. 18 följer med avbilden |
| `synligtSvar(ratt)` | Svaret bär ett läge, och läget prövas mot bord och spelare | `synligtSvar(ratt, bindning)` |
| Bordets 28 felkoder | Koordinatorn har 29, och kärnan och plånboken når ut genom samma väg | Avsnitt 3.2 |

## 1. Vad steget levererar

### `spel/blackjack/kontrakt` (finns; steget lägger till urvalen)

| Fil | Innehåll |
|---|---|
| `lage.ts` | `KontraktFel` och `synligtLage`: läget fält för fält, bara till den spelare det gäller, utan dolt kort och utan resultat i förtid |
| `handelser.ts` | `synligPresentation`. Räknar händer med `hand.ts` i stället för egna kopior |
| `kommandon.ts` | `tolkaKommando` med exakta fält, `synligtSvar`, `Bordsresultat`, `Kommandosvar`, `FELKODER`, `INTERNA_KODER` och `Stangningsskal` |
| `skoredovisning.ts` | `Skobevissvar`, `tolkaSkoredovisning` och `tolkaSkobevissvar` |

### `grund/bolag`

| Fil | Innehåll |
|---|---|
| `spelartilltrade.ts` | Regeln för tillträdet: spelets bolag eller Scout, båda aktiva, samma valuta, öppet spel, aktiv spelare. Läser ingenting |
| `index.ts` | Namnen `provaSpelartilltrade` och `Tilltrade` ut genom `.` |

### `tjanster/spelserver` (`@scout/tjanster-spelserver`)

| Fil | Innehåll |
|---|---|
| `package.json` | Dörren `.` till `server.ts`, och beroendena i avsnitt 5 |
| `LAS-MIG.md` | Start, miljö, vägar, statuskoder, stängningskoder, tak och loggrader |
| `typer.ts` | Typerna som delarna delar: `Bindning`, `Halsa`, `Klocka`, `Logga`, `Kanaltjanst`, `Rutt`, `Speltyp` |
| `start.ts` | Processen. Läser miljön, prövar starten, lyssnar och kopplar avstängningen. `--prova` prövar bara inställningarna |
| `server.ts` | `skapaSpelserver`: kopplar ihop ingress, databaspool, speltyp, kanal och rutter utan att läsa miljön. Enda filen med `createServer(` |
| `rutter.ts` | De fyra HTTP-vägarna, var och en skapad med `skyddad(` eller `oppen(` |
| `spellista.ts` | En post per speltyp. Enda filen som importerar `@scout/spel-*` som kod |
| `miljo.ts` | Prövar varje variabel och stoppar med dess namn, aldrig värdet |
| `startkontroll.ts` | Databasens version, roll, TLS och namn, och en egen prövning på `127.0.0.1` innan den publika porten öppnas |
| `logg.ts` | Tillåtna loggrader med typade fält och tak per timme |
| `avstangning.ts` | Ordningen körning och HTTP, sedan databas, med tider |
| `karnsumma.ts` | `coreSha` över filerna som avgör spelet |
| `uppgradering.ts` | `kopplaServer`: den enda lyssnaren på `request` och `upgrade`, med ingressen först. Okänd väg 404, under stopp 503 |
| `skobevis.ts` | Chefens rutt för skons bevis |
| `kanal/tilltrade.ts` | `provaBindning`, `gallerFortfarande` och `behorig` |
| `kanal/kommando.ts` | Läser kroppen, anropar tjänsten och översätter fel till koder |
| `kanal/http.ts` | Mellan Nodes anrop och `Request`/`Response`, med avbrott |
| `kanal/anslutning.ts` | Handslaget, taken för meddelanden och ping, och stängningen |
| `kanal/ursprung.ts` | `skapaKanal`: den publika adressen som enda ursprung |
| `kanal/bordskanal.ts` | Vilka som lyssnar, omläsning, versionspar, närvaro och stängningskoder |
| `kanal/tjanst.ts` | `skapaKanaltjanst`: livslängd, kommandon, notiser efter commit, hälsa och stängning |
| `prov/hjalp.ts` | Låtsad klocka, låtsad anslutning och en signerad fråga, för flera delars prov |
| `prov/starta.ts` | En riktig spelserver mot provdatabasen, med signerade frågor och anslutningar |
| `prov/*.test.ts` | Se avsnitt 4 |

### `prov/hand` (`@scout/prov-hand`)

`package.json` och `LAS-MIG.md`. Bara skelettet: proven kommer i nästa körning. Paketet får inget beroende av `@scout/prov-databas` förrän det har ett prov, annars faller `prov/databas/kor.ts` med `Hittade inga provfiler`.

## 2. Rad för rad ur flyttlistan för steg 7

`#` är radens plats i [flyttlistan](../../flyttlista/LISTA.md), "Etapp 4, steg 7". `KO` = `spel/blackjack/kontrakt`.

### Byggs nu (44)

| # | Gammal fil | Ny fil | Sätt | Del | Vad som ändras | Kvar till senare |
|---:|---|---|---|---|---|---|
| 3 | `services/game/access/partner-operator.mjs` | `grund/bolag/spelartilltrade.ts` | skriv om | tilltradet | Läste bolaget ur en API-nyckel. Nu jämförs spelarens bolag med spelets | |
| 11 | `ROOM/shared-room-command-contract.mjs` | `KO/kommandon.ts` | flytta | kontraktet | `chip` är hela ören, `commandId` och `roomId` är UUID | |
| 12 | `T/blackjack/postgres-shared-command.mjs` | `S/prov/kommando-databas.test.ts` | bind om | tjansten | En enhet per kommando i stället för en yttre transaktion. Fallet om urvalet vänds | |
| 13 | `T/rooms/shared-room-command-contract.mjs` | `spel/blackjack/prov/kommandon.test.ts` | flytta | kontraktet | | |
| 23 | `CLOUD/access-check.mjs` | `S/startkontroll.ts` | bind om | processen | Frågar den egna servern på `127.0.0.1` innan den publika porten öppnas | |
| 24 | `CLOUD/child-diagnostics.mjs` | `S/logg.ts` | skriv om | processen | En funktion som tar en händelse. Tillåtna fält och tak behålls | Samma fil för talet: etapp 6 |
| 25 | `CLOUD/config.mjs` | `S/miljo.ts` | skriv om | processen | Från 349 rader till nio variabler | |
| 26 | `CLOUD/container-entry.mjs` | `S/startkontroll.ts` | bind om | processen | TLS krävs. Kraven på en viss databasvärd och på Blob stryks | `USER node` i `Dockerfile`: ledaren, för avbilden ingår inte i körningen |
| 27 | `CLOUD/gateway.mjs` | `S/server.ts`, `S/rutter.ts` | bind om | processen | 421 för osignerat, hälsa, version och tidsgränser. `proxyHeaders` är redan tvätten i `grund/ingress`. Raderna i `rutter.ts` skrivs av tjansten | |
| 28 | `CLOUD/process-group.mjs` | `S/avstangning.ts` | flytta | processen | Bara `closeGateway`, som heter `stangServern` | |
| 29 | `services/game/graceful-shutdown.mjs` | `S/avstangning.ts` | flytta | processen | Tiderna för talet bort | |
| 30 | `services/game/http/game-upgrade-dispatcher.mjs` | `S/uppgradering.ts` | bind om | processen | Bara bordets väg | |
| 32 | `ROOM/shared-room-access.mjs` | `S/kanal/tilltrade.ts` | skriv om | tilltradet | Bara session, bord, spel, bolag och spelare. Paket, film och dealer bort | |
| 33 | `ROOM/shared-room-channel.mjs` | `S/kanal/bordskanal.ts` | bind om | anslutningen | Omläsning, versionspar och koder behålls. Chatt, tal och reaktioner bort. Projektionen (`projectSharedRoomSnapshot`) blir `synligtLage` och `synligPresentation`, som kontraktet skriver | |
| 34 | `ROOM/shared-room-command.mjs` | `S/kanal/kommando.ts` | bind om | kommandot | Felkodernas tabell går till speltypen | |
| 35 | `ROOM/shared-room-http.mjs` | `S/kanal/http.ts` | bind om | kommandot | `chat` och `film-error` bort | |
| 36 | `ROOM/shared-room-origins.mjs` | `S/kanal/ursprung.ts` | bind om | anslutningen | Provadressen `qaOrigin` bort | |
| 37 | `ROOM/shared-room-service.mjs` | `S/kanal/tjanst.ts` | skriv om | tjansten | Ingen yttre transaktion. Urvalet efter commit. Film, tal och chatt bort | |
| 38 | `ROOM/shared-room-upgrade.mjs` | `S/kanal/anslutning.ts` | bind om | anslutningen | Frågedelarna på rad 22 bort | |
| 39 | `CLOUD/test/child-diagnostics.test.mjs` | `S/prov/logg.test.ts` | bind om | processen | | Fallen om talet: etapp 6 |
| 40 | `CLOUD/test/container-entry.test.mjs` | `S/prov/startkontroll.test.ts` | bind om | processen | | Rad 18: CI-jobbet för avbilden, ledaren |
| 41 | `CLOUD/test/launch.test.mjs` | `S/prov/start.test.ts` | bind om | processen | | |
| 42 | `CLOUD/test/runtime.test.mjs` | `S/prov/server.test.ts`, `S/prov/miljo.test.ts` | bind om | processen | | |
| 43 | `CLOUD/test/shutdown.test.mjs` | `S/prov/avstangning.test.ts` | bind om | processen | | |
| 44 | `CLOUD/test/single-origin.test.mjs` | `S/prov/miljo.test.ts` | bind om | processen | Tar med rad 54-58 ur `CLOUD/test/studio-aliases.test.mjs` | |
| 45 | `CLOUD/test/version.test.mjs` | `S/prov/version.test.ts` | bind om | processen | | |
| 46 | `T/access/game-entry-auth-http.mjs` | `S/prov/behorighet.test.ts` | bind om | tjansten | | |
| 47 | `T/access/vercel-frontend-origin.mjs` | `S/prov/behorighet.test.ts` | bind om | tjansten | Rad 82 blir fallet att allt annat nekas | Kakans krav ligger redan i `grund/konton/prov` |
| 48 | `T/blackjack/blackjack-entry-http.mjs` | `S/prov/omstart.test.ts` | bind om | tjansten | Rad 99 | Rad 79, inloggningen till lobbyn: etapp 5, steg 2, för sidan ligger i webben |
| 49 | `T/delivery/cloud-config.mjs` | `S/prov/miljo.test.ts` | bind om | processen | Bara rad 402 och 413 | |
| 50 | `T/delivery/server-shutdown.mjs` | `S/prov/avstangning.test.ts` | flytta | processen | | |
| 51 | `T/fixtures/shutdown-process.mjs` | `S/prov/avstangning-process.ts` | skriv om | processen | En riktig server med ett kommando som väntar i databasen | |
| 52 | `T/rooms/game-upgrade-dispatcher.mjs` | `S/prov/uppgradering.test.ts` | bind om | processen | | |
| 53 | `T/rooms/shared-room-access.mjs` | `S/prov/tilltrade.test.ts` | bind om | tilltradet | | |
| 54 | `T/rooms/shared-room-channel.mjs` | `S/prov/bordskanal.test.ts` | bind om | anslutningen | Rad 196, 359 och 571 prövar projektionen och går till `spel/blackjack/prov/lage.test.ts`, som kontraktet skriver | |
| 55 | `T/rooms/shared-room-command-service.mjs` | `S/prov/kommandotjanst.test.ts` | bind om | tjansten | | |
| 56 | `T/rooms/shared-room-command.mjs` | `S/prov/kommando.test.ts` | flytta | kommandot | | |
| 57 | `T/rooms/shared-room-http.mjs` | `S/prov/http.test.ts` | bind om | kommandot | | |
| 58 | `T/rooms/shared-room-origins.mjs` | `S/prov/ursprung.test.ts` | bind om | anslutningen | | |
| 59 | `T/rooms/shared-room-overlap.mjs` | `S/prov/overlapp.test.ts` | bind om | tjansten | `kontrolleraBocker` i stället för den gamla summafrågan | |
| 60 | `T/rooms/shared-room-service.mjs` | `S/prov/tjanst.test.ts` | bind om | tjansten | | |
| 61 | `T/rooms/shared-room-upgrade.mjs` | `S/prov/anslutning.test.ts` | bind om | anslutningen | Nyckelkoderna på rad 331-357 blir fel bolag | |
| 62 | `CLOUD/start.mjs` | `S/start.ts` | bind om | processen | | |
| 63 | `services/game/server.mjs` | `S/start.ts`, `S/server.ts` | skriv om | processen | Bara databaspool, bordets körning, kanal och stopp har en motsvarighet | |

**Från andra steg, hit skjutna:**

| Gammal plats | Ny plats | Del |
|---|---|---|
| `CLOUD/test/vercel-ingress.test.mjs:266` (andra halvan av rad 8) | `S/prov/ingress.test.ts` | processen |
| `T/fixtures/engine-qa.mjs:169,208` | `S/prov/starta.ts` | förberedelsen |
| `tools/core-boundary.mjs:94-99` | `S/karnsumma.ts` | processen |
| Rutten i `apps/admin/lib/shared-table-proof-readout.mjs` | `S/skobevis.ts` | kommandot |
| `apps/admin/test/rooms/shared-table-proof-readout.test.mjs:77,85,91` | `S/prov/skobevis.test.ts` | kommandot |
| `T/blackjack/shared-table-client-snapshot.mjs:257` | `spel/blackjack/prov/lage.test.ts` | kontraktet |
| `T/storage/database-roles.mjs:766` | `S/prov/matris.test.ts` | processen |

### Redan inne (18)

| # | Var |
|---|---|
| 4 till 8, 14 till 22, 64 till 66 | [steg-7-a](../steg-7-a/plan.md): ingressen, realtidskanalen och utrullningen. Rad 8 hade en halva kvar, se ovan |
| 10 | Steg 6: `spel/blackjack/kontrakt/ateranslutning.ts` |

### Lämnas till ledaren (4)

| # | Gammal fil | Ny fil | Varför inte nu |
|---:|---|---|---|
| 1 | `.dockerignore` | `.dockerignore` | Avbilden ingår inte i körningen |
| 2 | `.github/workflows/product-container-check.yml` | `.github/workflows/ci.yml` | CI ändras av ledaren |
| 9 | `T/rooms/platform-room-routing.mjs` | `prov/hand/genom-kanalen.test.ts` | Hela kedjan i tre lyssnare är del F i förplanen |
| 31 | `CLOUD/Dockerfile.game` | `tjanster/spelserver/Dockerfile` | Avbilden |

## 3. Dörrarna

Alla fel bär en fast `kod`. Texten innehåller aldrig indata, adresser eller hemligheter. Felsvaret över HTTP är alltid `{ kod, begaran }`, samma som `skyddad` ger. Förberedelsen skriver varje signatur nedan som en stubb som kastar `Byggs i delen <id>`.

### 3.1 `@scout/grund-bolag` (tillägg)

```ts
export type Tilltrade =
  | { ok: true }
  | { ok: false; kod: 'fel_bolag' | 'bolag_stangt' | 'fel_valuta' | 'spel_stangt' | 'spelare_stangd' };
export function provaSpelartilltrade(underlag: {
  spel: { bolagId: string; lage: 'draft' | 'live' | 'paused' | 'removed'; valuta: string };
  spelare: { bolagId: string; valuta: string; status: string };
  spelbolag: Pick<Bolag, 'id' | 'lage'>;
  spelarbolag: Pick<Bolag, 'id' | 'lage' | 'hus'>;
}): Tilltrade;
```

- Prövas i den här ordningen: `fel_bolag`, `bolag_stangt`, `fel_valuta`, `spel_stangt`, `spelare_stangd`. Ett annat bolags spelare får alltså aldrig veta om spelet är stängt.
- `fel_bolag` när spelarens bolag varken är spelets eller har `hus`. Också när underlaget inte hänger ihop: `spelbolag.id` är inte `spel.bolagId`, eller `spelarbolag.id` är inte `spelare.bolagId`.
- `bolag_stangt` prövar båda bolagen. Bara `active` är öppet, och ett okänt läge är ett nej. Spelarens konto stängs inte av när bolaget gör det, så prövningen är det enda skyddet.
- `spel_stangt` för allt utom `live`.

### 3.2 `@scout/spel-blackjack/kontrakt/*` (tillägg, ren kod)

```ts
// lage.ts
export class KontraktFel extends Error { readonly kod: 'lage_ogiltigt' | 'kommando_ogiltigt' | 'svar_ogiltigt' }
export type Lagesbindning = Readonly<{ bordId: string; spelareId: string }>;
/** Bara fälten i listan. Kastar vid fel bord, fel spelare, eller om dealerns dolda kort finns med före rundans slut. */
export function synligtLage(ratt: unknown, bindning: Lagesbindning): Bordslage;

// handelser.ts
/** null för null. Resultatet och försäkringens belopp tillbaka följer aldrig med. */
export function synligPresentation(ratt: unknown, bordId: string): Presentation | null;

// kommandon.ts
export type Bordsresultat =
  | { op: 'join'; version: number; memberGen: number; seats: readonly number[]; seatGen: readonly number[] }
  | { op: 'bet' | 'undo' | 'clear' | 'doubleBets' | 'allSeats' | 'repeat'; version: number; reserved: number }
  | { op: 'ready'; version: number; started: boolean; roundId?: string }
  | { op: 'act'; version: number; debits?: readonly { kind: 'double' | 'split'; amount: number }[] }
  | { op: 'wait'; version: number; waiting: boolean }
  | { op: 'pause'; pausedUntil: number }
  | { op: 'leave' | 'insurance' | 'next' | 'refill'; version: number };
export type Kommandosvar = { result: Bordsresultat; replay: boolean; snapshot: Bordslage };
/** Kastar KontraktFel. Bordets id kommer ur adressen, aldrig ur kroppen. */
export function tolkaKommando(bordId: string, kropp: unknown): Bordskommando;
/** Aldrig bokförings-id, kedjans nummer, andra bord eller vem bordet väntar på. */
export function synligtSvar(ratt: unknown, bindning: Lagesbindning): Kommandosvar;
export const FELKODER: Readonly<Record<Felkod, 400 | 401 | 403 | 404 | 405 | 409 | 413 | 415 | 503>>;   // Felkod är unionen av nycklarna
/** Koder ur kärnan och plånboken som aldrig ska nå en spelare. De blir bordet_otillgangligt, 503, och loggas. */
export const INTERNA_KODER: ReadonlySet<string>;
export type Stangningsskal = 'utloggad' | 'spelet_stangt' | 'spelaren_stangd' | 'nekad';

// skoredovisning.ts
export type Skobevissvar = {
  skor: readonly { skoId: string; commitment: string; oppnad: number; stangd: number | null }[];
  vald: Skoredovisning | null;
};
export function tolkaSkoredovisning(varde: unknown): Skoredovisning;   // kastar KontraktFel 'svar_ogiltigt'
export function tolkaSkobevissvar(varde: unknown): Skobevissvar;
```

**Dolt resultat.** Koordinatorn sätter handens `result` när rundans sista kort är draget, men pengarna bokförs först vid `round.settle`, när filmen är klar. Däremellan är `phase` fortfarande `'round'`. `synligtLage` gör därför så här, i den ordningen:

| När | Vad som döljs |
|---|---|
| `phase === 'round'`, hela rundan | På varje post i `hands` och `boxes`: `result` blir `null`, `sideReturn` 0, `sideLabels` tom och `sideResults` tas bort |
| Dessutom när `round.phase === 'settled'` | `round.phase` visas som `'dealer'`, `legalActions` är tom, och dealerns kort är bara de med `shoeDraw` före `holeDraw`. `holeDraw` står kvar |
| `phase` är `'settled'` eller `'bets'` | Inget döljs |

- `synligPresentation` tar alltid bort händelsen `settle` och sätter `ater` till `null` i `insurance` med `steg: 'avgjord'`. `reveal`, `peek` och dealerns extrakort står kvar: rörelsen behöver dem, och de säger kort, inte belopp.
- Klienten läser utfallet ur läget när `phase` är `'settled'`: `round.hands[].result` och `me.lastSettlement`.
- Sidoinsatsernas utfall visas alltså också först vid avräkningen. Den gamla klienten visade dem när korten låg på bordet. Det står under "Till ledaren".
- Båda urvalen är idempotenta: urvalet av ett urval är samma värde. Klienten kör dem igen på det som kommer in.
- Kortets `serial` följer aldrig med, för den säger var kortet låg före blandningen. `players` är bara de som har en plats, och spelaren själv.
- Varje text är högst 256 tecken och varje lista har ett tak: 8 spelare, 28 händer och 128 händelser, som i dag.

**Felkoderna.** `FELKODER` har varje kod som en spelare kan få:

| Status | Koder |
|---:|---|
| 400 | `INVALID_CHIP`, `INVALID_ROOM`, `INVALID_SEATS`, `REQUEST_ID_REQUIRED`, `UNKNOWN_COMMAND`, `felformad` |
| 401 | `ACTOR_REQUIRED`, `ej_inloggad` |
| 403 | `AUTHORITY_REJECTED`, `NOT_YOUR_BOX`, `nekad`, `spelet_stangt`, `spelaren_stangd` |
| 404, 405, 413, 415 | `saknas`, `fel_metod`, `for_stor`, `fel_typ` |
| 409 | Resten av bordets 29 koder, och `ILLEGAL_ACTION`, `NO_ACTIVE_ROUND` ur kärnan och `PLAYER_UNAVAILABLE` ur plånboken |
| 503 | `lagring`, `avbruten`, `bordet_otillgangligt`, `inte_igang`, `bordet_vilar` |

`INTERNA_KODER`: `INPUTS_REQUIRED`, `INVALID_INPUT`, `INVALID_CONFIG`, `INVALID_STATE`, `INVALID_BETS`, `INVALID_STAKE`, `ROUND_NOT_SETTLED`, `SHOE_EXHAUSTED`, `FUNDING_REQUIRED`, `RESERVATION_REQUIRED`, `RESERVATION_INSUFFICIENT`, `AVAILABLE_REQUIRED`, `LEDGER_KEY_REUSED`, `RESERVATION_OWNER`, `RESERVATION_ROOM`, `AVRAKNING_KROCKAR`. Ett prov läser koderna ur koordinatorn, kärnan och plånboken och kräver att var och en står i exakt en av de två listorna.

**Dubbletten** i `handelser.ts` tas bort utan att `hand.ts` ändras: `arBlackjack` importeras, `summa(kort)` blir `handsumma(kort).total`, och `vardTio(kort)` blir `handsumma([kort]).total === 10`.

### 3.3 `@scout/tjanster-spelserver`

Dörren `.` är `server.ts`:

```ts
export type { Bindning, Halsa } from './typer.ts';
export function skapaSpelserver(beroenden: {
  ingress: Ingress; pool: Databaspool; slump: RandomPort; klocka: Klocka;
  commit: string | null; karnsumma: string | null; logga?: Logga;
}): Spelserver;
export type Spelserver = { server: http.Server; starta(): Promise<void>; halsa(): Halsa; stang(): Promise<void> };
```

`skapaSpelserver` öppnar ingen port och stänger aldrig poolen: det gör den som skapade den. `starta` går en gång, och en server som har stängts går inte att starta igen.

### 3.4 `typer.ts` (delas av delarna, inte en dörr)

```ts
export type Klocka = { nu(): number };
export type Logga = (handelse: Readonly<{ slag: string } & Record<string, string | number | boolean | null>>) => void;
export type Halsa = Readonly<{ lever: boolean; klar: boolean; commit: string | null; coreSha: string | null }>;
/** bolagId är spelets bolag, aldrig spelarens. */
export type Bindning = Readonly<{ aktor: SpelarAktor; bolagId: string; bordId: string; spelId: string }>;
export type Huvuden = Readonly<Record<string, string>>;      // tvättade av provaIngress

export type Rutt = Readonly<{ slag: 'halsa' | 'version' | 'kommando' | 'skobevis'; verk: Verk }>;

export type Kanaltjanst = Readonly<{
  kanal: Kanal;                                              // kontonas, med ursprung ur ingressen
  starta(): Promise<void>;
  stang(): Promise<void>;
  halsa(): Halsa;
  uppgradera(begaran: IncomingMessage, uttag: Duplex, borjan: Buffer, huvuden: Huvuden): void;
  kommando(aktor: SpelarAktor, bordId: string, kropp: unknown, avbryt: AbortSignal): Promise<Kommandosvar>;
  skobevis(bordId: string, skoId: string | null): Promise<Skobevissvar | null>;
}>;

export type Speltyp = Readonly<{
  slag: 'blackjack';
  tolkaKommando: typeof tolkaKommando; synligtSvar: typeof synligtSvar;
  synligtLage: typeof synligtLage; synligPresentation: typeof synligPresentation;
  felkoder: typeof FELKODER; internaKoder: typeof INTERNA_KODER;
  skapaKoordinator: typeof skapaKoordinator; oversattPresentation: typeof oversattPresentation;
  provaSkobevis: typeof provaSkobevis;
}>;
```

`typer.ts` och `kanal/` får läsa speltypens **typer** med `import type`. Kod ur speltypen når kanalen bara genom det `Speltyp`-värde som skickas in.

### 3.5 Gränsen mellan kanalen och processen

```ts
// kanal/tjanst.ts (tjansten)
export function skapaKanaltjanst(val: {
  kanal: Kanal; pool: Databaspool; typ: Speltyp; slump: RandomPort; klocka: Klocka; logga: Logga;
  commit: string | null; karnsumma: string | null;
}, delar?: Partial<Kanaldelar>): Kanaltjanst;                // delar: bara prov, låtsade portar

// rutter.ts och spellista.ts (tjansten)
export function rutter(tjanst: Kanaltjanst): readonly Rutt[];
export function speltyp(slag: string): Speltyp;              // okänt slag kastar

// kanal/http.ts (kommandot)
export function somBegaran(fraga: IncomingMessage, val: { ursprung: string; huvuden: Huvuden; avbryt: AbortSignal }): Request;
export function skrivSvar(ut: ServerResponse, svar: Response, metod: string): Promise<void>;
export function svara(fraga: IncomingMessage, ut: ServerResponse, verk: Verk, val: { ursprung: string; huvuden: Huvuden }): Promise<void>;
export function bordUrBegaran(begaran: Request): string;     // andra ledet efter /api/shared-room/, prövat med arBordsId

// kanal/kommando.ts och skobevis.ts (kommandot)
export function svaraKommando(tjanst: Pick<Kanaltjanst, 'kommando'>, felkoder: Speltyp['felkoder']): (aktor: SpelarAktor, begaran: Request) => Promise<Response>;
export function svaraSkobevis(tjanst: Pick<Kanaltjanst, 'skobevis'>): (aktor: ScoutAktor, begaran: Request) => Promise<Response>;

// kanal/ursprung.ts, anslutning.ts och bordskanal.ts (anslutningen)
export function skapaKanal(val: { ingress: Ingress; pool: Databaspool; klocka: Klocka; logga: Logga }): Kanal;
export function skapaAnslutning(val: {
  kanal: Kanal; klocka: Klocka; logga: Logga;
  prova: (aktor: SpelarAktor, bordId: string, avbryt: AbortSignal) => Promise<Bindning>;
  koppla: (ws: WebSocket, bindning: Bindning, anslutningId: string) => void;
}, tak?: Partial<Anslutningstak>): { uppgradera: Kanaltjanst['uppgradera']; stang(): Promise<void> };
export function skapaBordskanal(val: {
  klocka: Klocka; logga: Logga;
  galler: (bindning: Bindning, avbryt: AbortSignal) => Promise<void>;                          // kastar TilltradeFel
  las: (bindning: Bindning, avbryt: AbortSignal) => Promise<{ lage: Bordslage; presentation: Presentation | null }>;
  narvarande: (bindning: Bindning) => Promise<void>;
}, tider?: Partial<Kanaltider>): Bordskanal;
export type Bordskanal = {
  anslut(ws: WebSocket, bindning: Bindning, anslutningId: string): void;
  sparat(bordId: string, val?: { presentationVer?: number }): void;
  spelareAndrad(spelare: readonly string[], val?: { utom?: string }): void;
  observerat(h: { bordId: string; version: number; presentationVer: number }): void;
  harLyssnare(bordId: string): boolean;
  readonly antal: number;
  stang(): void;                                              // 1012 till alla
};

// kanal/tilltrade.ts (tilltradet)
export class TilltradeFel extends SakertFel { readonly skal: Stangningsskal }                  // alltid 403, kod = skal
export function provaBindning(db: Las, aktor: Aktor, bordId: string, slag: string): Promise<Bindning>;
export function gallerFortfarande(db: Las, bindning: Bindning, slag: string): Promise<void>;   // sessionen, sedan provaBindning
export type Kommandobevis = { readonly bindning: Bindning; readonly slag: string; readonly avbryt: AbortSignal; lasta: readonly string[]; nekad: TilltradeFel | null };
export const behorig: Behorig;                                // authority är ett Kommandobevis

// processen
export class StartFel extends Error { readonly kod: string; readonly variabel?: string }       // miljo.ts
export function lasMiljo(miljo: Readonly<Record<string, string | undefined>>): Startmiljo;
export function provaDatabasen(pool: Databaspool, miljo: Startmiljo): Promise<void>;           // startkontroll.ts
export function provaServern(bas: string, ingress: Ingress): Promise<void>;                    // startkontroll.ts
export function skapaLogg(val: { skriv: (rad: string) => void; nu: () => number }): Logga;     // logg.ts
export function raknaKarnsumma(logga: Logga, rot?: string): string | null;                     // karnsumma.ts
export function kopplaUppgradering(server: http.Server, val: { prova: (b: IncomingMessage) => Provning; slapp: Kanaltjanst['uppgradera'] }): { stoppa(): void };
export function stangIOrdning(val: { stangKorning(): Promise<void>; server: http.Server; stangDatabas(): Promise<void> }, tider?: Partial<Stangningstider>): Promise<Stangningsutfall>;
export function stangServern(server: http.Server, tidMs: number): Promise<void>;
```

### 3.6 Vägarna

`server.ts` kör `provaIngress` först. 405 och 421 svaras där, utan cache och utan att någon rutt eller databas nås.

| Väg | Skydd | Svar |
|---|---|---|
| `GET /halsa` | `oppen` | `{lever,klar,commit,coreSha}`. 200 så länge processen lever, 503 under stopp. `klar` är körningens hälsa och ändrar inte statusen, annars startar värden om servern vid ett kort databasfel |
| `GET`, `HEAD /version` | `oppen` | `{schemaVersion:1,commitSha,coreSha}`, fryst vid start. 503 utan commit |
| `POST /api/shared-room/<bord>/command` | `skyddad`, `{yta:'player'}` | `Kommandosvar`. JSON, högst 16 384 byte |
| `GET /api/shared-room/<bord>/skobevis?sko=<sko>` | `skyddad`, `{yta:'scout', vy:'chef', ratt:'skobevis.lasa'}` | `Skobevissvar`. 404 när bordet eller skon saknas |
| `GET /shared-room/<bord>` med uppgradering | `skyddad`, `{yta:'player'}`, i `anslutning.ts` | Ramar `{type:'shared-room-state',roomId,snapshot,presentation}` |

**Skobevisets fråga:** `somBegaran` skriver adressen utan fråga och lägger frågan i det interna huvudet `x-scout-fraga`. Alla inkomna `x-scout-*` är redan borttagna av ingressen, så ingen annan kan sätta det. `svaraSkobevis` godtar tomt eller exakt `?sko=<uuid>`, annars 400, innan någon sko läses.

### 3.7 Kommandots väg

1. `skyddad` prövar värd, ursprung, metod och session. Sedan läses kroppen: typ, längd, strikt UTF-8 och JSON.
2. `tolkaKommando` gör kroppen till ett kommando. Fel fält ger 400 före varje fråga till databasen.
3. `provaBindning(pool, …)`. Ett nej har sitt skäl.
4. `korning.kommando({ spelareId, authority: bevis }, kommando)`. `behorig` prövar allt igen under låsen, före kvittot, också vid ett omförsök.
5. Commit. Härifrån är kommandot gjort, vad som än händer.
6. `synligtSvar`. Ett fel här, eller i koordinatorns läsning efter commit, ger 503 `bordet_otillgangligt` och en loggrad.
7. Inte vid `replay` och inte vid `wait`: `sparat(bordId)` till bordets lyssnare, `spelareAndrad(bevis.lasta, {utom: bordId})` till samma spelares andra bord, och vid `pause` till varje bord i svarets `rooms`.

Har svaret en ny presentation väntar kanalen på körningens observation, som kommer i samma varv som leveransen. Den skickar aldrig ett läge med en presentation av en annan version.

**`behorig` nekar i den här ordningen:**

| # | Nekar när |
|---:|---|
| 1 | Aktören inte är en spelare |
| 2 | Aktörens konto inte är `spelareId` |
| 3 | Bindningens bord inte är `bordId` |
| 4 | Spelaren saknas i `lockedPlayers` |
| 5 | `provaBindning(tx, …)` nekar, eller ger ett annat bolag eller spel än bindningen |
| 6 | `provaUnderLas(tx, aktor, {avbryt})` svarar falskt. Alltid sist, för den tar de sista låsen |

- Allt läses med `tx`, aldrig med poolen. Annars väntar ett kommando som håller lås på en ledig anslutning.
- Ett databasfel kastas vidare. Det är aldrig ett nej, och aldrig ett ja.
- `behorig` skriver `bevis.lasta = lockedPlayers` och, vid ett nej, `bevis.nekad`. Tjänsten svarar då med samma skäl som vid steg 3. Koordinatorn kan anropa `behorig` igen med en större låsplan, och då gäller den sista.

**Från nej till skäl:**

| `Tilltrade.kod` eller fel | Skäl |
|---|---|
| Bordet finns inte, spelet är ett utkast, fel speltyp, `fel_bolag`, `fel_valuta` | `nekad` |
| `bolag_stangt`, `spel_stangt` | `spelet_stangt` |
| `spelare_stangd`, eller spelaren saknas i plånboken | `spelaren_stangd` |
| Sessionen gäller inte | `utloggad`. Över HTTP är den `ej_inloggad`, 401 |

Ett bord som inte finns och ett bord hos ett annat bolag ger exakt samma svar. `provaBindning` prövar att id:t är ett UUID innan plånboken frågas.

### 3.8 Anslutningen

| Sak | Värde |
|---|---|
| Handslagets tid | 2 s, sedan 504 |
| Handslag i kö | 128, sedan 503 |
| Öppna anslutningar | 128, sedan stängning 1013 |
| Öppna anslutningar för samma konto | 8, sedan stängs den äldsta med 1013 |
| Nekat handslag släpper igenom | 401, 403, 409, 429. Allt annat blir 503 |
| Meddelande in | Kanalen är bara för läsning. Det första meddelandet stänger med 1008 |
| Största meddelande in | 1 024 byte |
| Ping in | Högst 10 på 10 s, sedan 1008. Kanalen skickar en var 25:e sekund. Servern svarar `pong` själv |
| `ws` | `noServer`, `perMessageDeflate: false`, `allowSynchronousEvents: false`, `autoPong: false` |
| Väntande byte ut | 256 KiB, sedan 1013 |
| Läsning | 4 s, ett nytt försök efter 250 ms, sedan 1011 |
| Väntan på samma version av läge och presentation | 10 s, sedan 1011 |
| Närvaro | Vid anslutning och var 10:e sekund |
| Stopp | 1012 till alla, 1 s nåd, sedan bryts förbindelsen |

`Stangningsskal` står som skäl vid 1008. 1011, 1012 och 1013 har ett fast ord, aldrig en feltext.

### 3.9 Miljön

| Variabel | Krav |
|---|---|
| `PORT` | Heltal 1 till 65535 |
| `NODE_ENV` | `production` eller tomt. I `production` lyssnar servern på `0.0.0.0`, annars på `127.0.0.1` |
| `PUBLIK_ADRESS`, `SPELSERVER_ADRESS`, `INGRESS_HEMLIGHET` | Genom `lasIngress`. Alla tre krävs |
| `SPELSERVER_DATABAS_URL` | Rollen `spelserver` och prövat certifikat |
| `SPELSERVER_COMMIT` | 40 hexadecimala tecken. Saknas den gäller `RENDER_GIT_COMMIT`. Saknas båda är commiten `null` |
| `SPELSERVER_DATABAS_VARD`, `SPELSERVER_DATABAS_NAMN` | Samma namn som i `verktyg/utrullning.ts`. Krävs i `production` och jämförs när de finns. Tillägget `-pooler` i värdens första led tas bort före jämförelsen, för `VARD` är den direkta adressen |

`--prova` prövar bara inställningarna och öppnar ingen databas. Ett lokalt certifikat skickas med Nodes egen `NODE_EXTRA_CA_CERTS`.

### 3.10 Loggraderna

Kanalen anropar `logga({ slag, … })`. `logg.ts` släpper bara igenom de här raderna och fälten, med rätt typ och högst 200 tecken per text. Ett okänt fält faller bort, en okänd rad skrivs inte, och varje slag har ett tak per timme. Ett fel i loggen når aldrig den som loggar.

| `slag` | Fält | Skrivs av |
|---|---|---|
| `bord_ansluten` | `anslutning`, `tidMs` | anslutningen |
| `bord_stangd` | `anslutning`, `av` (`server` eller `motpart`), `kod`, `skal`, `orsak`, `alderMs`, `ramar`, `senasteLasningMs`, `lasningMs`, `lassteg` | anslutningen |
| `bord_lasning` | `anslutning`, `utfall`, `orsak`, `omforsok`, `totalMs`, `provaMs`, `lageMs`, `presentationMs`, `vantandeMax` | anslutningen. Bara en långsam (1 s) eller misslyckad läsning |
| `kommando` | `op`, `provaMs`, `transaktionMs`, `omforsok` | tjansten |
| `kommando_fel` | `op`, `kod`, `status`, `efterCommit` | tjansten |
| `korning_fel` | `kod`, `bordId`, `orsak` (felets kod, aldrig dess text) | tjansten |
| `konto_fel` | `rad`, som kontonas egen tvättade JSON-rad, högst 4 000 tecken | anslutningen (`skapaKanal`) |
| `start`, `stopp` | `steg`, `utfall`, `tidMs` | processen |

`anslutning` är värdet i `x-scout-anslutning`. Ingen rad har spelare, konto, session, kaka, belopp eller adress.

### 3.11 Det steget bygger mot (kontrollerat i koden)

| Dörr | Det som används |
|---|---|
| `@scout/grund-databas` | `skapaPool`, `provaAdress`, `kravSchema`, `skapaPooltryck`, `SakertFel`, `Las`, `Tx`, `Databaspool` |
| `@scout/grund-konton/kanal` | `skyddad`, `oppen`, `gallerAnnu`, `provaUnderLas`, `Kanal`, `SpelarAktor`, `ScoutAktor` |
| `@scout/grund-bolag` | `lasBolag`, `provaSpelartilltrade` |
| `@scout/grund-publicering` | `lasAktuellVersion(db, spelId)`: `version`, `lage` |
| `@scout/grund-planbok` | `hamtaSpelare(las, spelarId)` |
| `@scout/grund-spelbord` | `skapaBordskorning`, `lasBord`, `lasSkounderlag`, `BordskorningsFel`, `Behorig` |
| `@scout/spel-blackjack/spelbord` | `skapaKoordinator`, `oversattPresentation`, `provaSkobevis` |
| `@scout/grund-ingress` | `lasIngress`, `provaIngress`, `arBordsId`, `bordUrVag`, `signera`, `ANSLUTNINGSHUVUD` |
| `@scout/grund-slump/kalla` | `secureRandom`, bara i `start.ts` |

- `oppet` i `lasAktuellVersion` är till för klockan. Tillträdet använder `lage` och bolagens egna lägen, så att det kan säga varför.
- Spelarens bolag fås ur `hamtaSpelare(...).bolagId`, och båda bolagen läses med ett anrop till `lasBolag`.
- `BordskorningsFel` är inte ett `SakertFel`. `kanal/kommando.ts` gör om det till 503 med samma kod.
- `korning.kommando` skickar inte `clientSnapshot`, så läget i svaret har alla som är med. `synligtLage` begränsar listan.

## 4. Proven

Antalet i "Fall" är fallen i den gamla filen enligt facits körning. Alla filerna var gröna där; `studio-aliases.test.mjs` har ingen rad i resultatet. "In" är antalet gamla fall som ska finnas i den nya filen, med den gamla radens nummer i en kommentar.

| Gammal provfil | Fall | In | Rader som tas in | Ny plats | Del |
|---|---:|---:|---|---|---|
| `T/rooms/shared-room-command-contract.mjs` | 12 | 12 | Alla. 98, 111 och 150 kör den riktiga koordinatorn genom `prov/bordshjalp.ts` | `spel/blackjack/prov/kommandon.test.ts` | kontraktet |
| `T/rooms/shared-room-channel.mjs` | 27 | 3 | 196, 359, 571 | `spel/blackjack/prov/lage.test.ts` | kontraktet |
| samma | | 18 | 74, 97, 110, 125, 145, 158, 169, 184, 219, 233, 251, 275, 314, 336, 351, 375, 395, 425 | `S/prov/bordskanal.test.ts` | anslutningen |
| `T/blackjack/shared-table-client-snapshot.mjs` | 24 | 1 | 257. Resten kom in i steg 6 eller hör till klienten | `spel/blackjack/prov/lage.test.ts` | kontraktet |
| `T/rooms/shared-room-access.mjs` | 42 | 17 | 219, 441, 451, 461, 468, 478, 493, 499, 507, 516, 522, 528, 535, 574, 586, 612, 624 | `S/prov/tilltrade.test.ts` | tilltradet |
| `T/rooms/shared-room-command.mjs` | 14 | 14 | Alla | `S/prov/kommando.test.ts` | kommandot |
| `T/rooms/shared-room-http.mjs` | 10 | 9 | Alla utom 214 | `S/prov/http.test.ts` | kommandot |
| `apps/admin/test/rooms/shared-table-proof-readout.test.mjs` | 15 | 3 | 77, 85, 91 | `S/prov/skobevis.test.ts` | kommandot |
| `T/rooms/shared-room-command-service.mjs` | 21 | 17 | Alla utom 179, 194, 344, 361 | `S/prov/kommandotjanst.test.ts` | tjansten |
| `T/rooms/shared-room-service.mjs` | 20 | 10 | 174, 185, 200, 213, 223, 234, 247, 266, 321, 329 | `S/prov/tjanst.test.ts` | tjansten |
| `T/blackjack/postgres-shared-command.mjs` | 13 | 3 | De tre om en transaktion, felet efter ändringen och återkallad session | `S/prov/kommando-databas.test.ts` | tjansten |
| `T/rooms/shared-room-overlap.mjs` | 3 | 3 | 69, 130, 144 | `S/prov/overlapp.test.ts` | tjansten |
| `T/access/game-entry-auth-http.mjs` | 1 | 1 | 11 | `S/prov/behorighet.test.ts` | tjansten |
| `T/access/vercel-frontend-origin.mjs` | 2 | 1 | 37. Rad 82 ingår i "allt annat nekas" | `S/prov/behorighet.test.ts` | tjansten |
| `T/blackjack/blackjack-entry-http.mjs` | 2 | 1 | 99 | `S/prov/omstart.test.ts` | tjansten |
| `T/rooms/shared-room-upgrade.mjs` | 15 | 14 | Alla utom 69. 259 prövar `lasAnslutningshuvud` i stället för den gamla proxyn | `S/prov/anslutning.test.ts` | anslutningen |
| `T/rooms/shared-room-origins.mjs` | 3 | 2 | 45, 81 | `S/prov/ursprung.test.ts` | anslutningen |
| `CLOUD/test/vercel-ingress.test.mjs` | 16 | 1 | 266. Resten kom in med ingressen | `S/prov/ingress.test.ts` | processen |
| `CLOUD/test/child-diagnostics.test.mjs` | 22 | 7 | 21, 31, 44, 54, 145, 391, 445 | `S/prov/logg.test.ts` | processen |
| `CLOUD/test/container-entry.test.mjs` | 3 | 2 | 35 (bara TLS), 51 | `S/prov/startkontroll.test.ts` | processen |
| `CLOUD/test/launch.test.mjs` | 8 | 7 | 40, slingan på 48, 54, 66, 79, 88, 97 | `S/prov/start.test.ts` | processen |
| `CLOUD/test/runtime.test.mjs` | 29 | 9 | 131, 153, 175, 363, 385, 416, 493, 514, 571 | `S/prov/server.test.ts`, `S/prov/miljo.test.ts` | processen |
| `CLOUD/test/single-origin.test.mjs` | 4 | 2 | 22, 67 | `S/prov/miljo.test.ts` | processen |
| `CLOUD/test/studio-aliases.test.mjs` | – | 1 | 54 | `S/prov/miljo.test.ts` | processen |
| `T/delivery/cloud-config.mjs` | 22 | 2 | 402, 413 | `S/prov/miljo.test.ts` | processen |
| `CLOUD/test/shutdown.test.mjs` | 5 | 3 | 36, slingan på 42, 96. Slingans varv räknas som ett | `S/prov/avstangning.test.ts` | processen |
| `T/delivery/server-shutdown.mjs` | 6 | 6 | 19, 47, 65, 80, 123, 148 | `S/prov/avstangning.test.ts` | processen |
| `CLOUD/test/version.test.mjs` | 9 | 3 | 36, 59, 68. Slingornas varv räknas som ett | `S/prov/version.test.ts` | processen |
| `T/rooms/game-upgrade-dispatcher.mjs` | 7 | 7 | 14, 23, 31, 36, 44, 52, 56 | `S/prov/uppgradering.test.ts` | processen |
| **Summa** | | **179** | kontraktet 16, tilltradet 17, kommandot 26, tjansten 36, anslutningen 34, processen 50 | | |

`T/rooms/platform-room-routing.mjs` (7 fall) och `T/blackjack/table-http.mjs` väntar på `prov/hand`.

**Fall som ändras:**

| Rad | Ändring |
|---|---|
| `shared-room-command-service.mjs:80`, `110`, `130`, `shared-room-overlap.mjs:69` och fallet om felet efter ändringen i `postgres-shared-command.mjs` | Den gamla koden rullade tillbaka kommandot när svaret inte gick att bygga. Nu står det kvar: 503, samma saldo som utan fel, och samma `commandId` ger svaret |
| `shared-room-command-service.mjs:164` | En paus före första platsen ger ett läge med `unopened: true`, inte `null`. Bordets rad finns alltid |
| `shared-room-upgrade.mjs:331`, `357` | Fel bolag i stället för fel nyckel. 101 och sedan 1008 med `nekad`, och ingen ram |
| `shared-room-access.mjs:493`, `499` | Fryst version av ett paket finns inte. Fallen prövar att en bindning med ett annat bolag eller spel än bordets nekas |
| `child-diagnostics.test.mjs` | Rad 167 och 190, som flyttlistan nämner, täcks av 44 och 54 |

**Strukna fall:** film, tal, chatt, reaktioner, dealer, paket och Lab, som inte finns i den nya kedjan; barnprocessen och dess port; `game-image.test.mjs`, som ersätts av avbildens prov hos ledaren. Delens kvitto har varje struken rad med skäl.

### Nya prov

"Ses falla" betyder att byggaren tar bort skyddet i en kopia och ser provet bli rött. Utfallet skrivs i kvittot.

| Prov | Fil | Ses falla när | Del |
|---|---|---|---|
| En hel runda genom `synligtLage`, steg för steg: inget resultat, ingen sidoinsats, inget dolt kort och inget av skons kommande kort före `phase: 'settled'` (D9, S6) | `spel/blackjack/prov/lage.test.ts` | Ett av urvalen tas bort, ett i taget | kontraktet |
| Efter `round.settle` syns resultatet och `lastSettlement` | samma | Urvalet döljer alltid | kontraktet |
| Presentationen bär varken `settle` eller försäkringens `ater`, men `reveal` och extrakorten | samma | Raden tas bort | kontraktet |
| Båda urvalen är idempotenta och ändrar aldrig indata | samma | Indata muteras | kontraktet |
| Varje kod i koordinatorn, kärnan och plånboken står i exakt en av `FELKODER` och `INTERNA_KODER` | `spel/blackjack/prov/kommandon.test.ts` | En kod läggs till i koordinatorn | kontraktet |
| Skobeviset prövas fält för fält, och ett bevis utan `verified` nekas | samma | Fältet släpps igenom | kontraktet |
| Ett fall per nej i `provaSpelartilltrade`, Scouts spelare hos två bolag, och ordningen mellan två nej (O2) | `grund/bolag/prov/spelartilltrade.test.ts` | Raden för fallet tas bort | tilltradet |
| Samma nek i alla fyra lägena: kommando, anslutning, omläsning och under lås | `S/prov/tilltrade.test.ts` | En av de fyra tas bort | tilltradet |
| `behorig` nekar fel sorts aktör, någon annans konto, ett annat bord och en spelare utan lås. Inget av dem når sessionen, kvittot eller pengarna | samma | Raden tas bort, en i taget | tilltradet |
| Ett bord hos ett annat bolag och ett bord som inte finns ger samma svar | samma | Koden läcker ut | tilltradet |
| Ett databasfel i `provaBindning` och `behorig` är 503, aldrig 403 | samma | Felet fångas som ett nej | tilltradet |
| `behorig` klarar en pool med en enda anslutning | samma | En läsning går genom poolen | tilltradet |
| Statusen i kontonas fel och i `FELKODER` är densamma för samma kod | `S/prov/kommando.test.ts` | En status ändras | kommandot |
| Ett internt fel ger 503 utan text, och raden i loggen saknar spelare, kaka och belopp | samma | Feltexten skickas ut | kommandot |
| Skobevisets fråga: tomt, giltig, dubbel, okänt namn och ett inkommet `x-scout-fraga` | `S/prov/skobevis.test.ts` | Huvudet godtas utifrån | kommandot |
| **Skrivs först av allt:** fel efter commit men före svaret. Saldo, bokföring, kedja och kvitto är som utan felet, och samma `commandId` ger samma svar med `replay: true` | `S/prov/kommando-databas.test.ts` | Urvalet flyttas in före commit | tjansten |
| Tio samtidiga försök med samma `commandId`: en ändring, ett kvitto | samma | Kvittot hoppas över | tjansten |
| Två anslutningar för samma spelare satsar tillsammans mer än saldot: en vinner | samma | Spelarens lås tas bort | tjansten |
| Förbindelsen bryts under `COMMIT`: omförsöket ger rätt svar vare sig kommandot sparades eller inte | samma | Felet tolkas som ett nej | tjansten |
| Spelet pausas eller bolaget stängs mellan två kommandon: nästa nekas, och ett omförsök av det förra nekas före kvittot | samma | Tillträdet läses före låset | tjansten |
| Bolaget stängs medan ett kommando pågår: det påbörjade går klart, nästa nekas. Steg 8 ändrar förväntan | samma | Prövningen i `behorig` tas bort | tjansten |
| En lyssnare som hänger eller kastar stannar aldrig klockan: ett annat bords runda avräknas i tid (D5) | `S/prov/kommandotjanst.test.ts` | `vidCommit` lämnar tillbaka löftet | tjansten |
| Omstart mitt i handen: ny server, samma kort, samma insats, rätt saldo efter avräkningen | `S/prov/omstart.test.ts` | Kvittot eller läget läses ur minnet | tjansten |
| Två servrar mot samma databas: ett kommando i den ena syns hos den andra inom två sekunder (D4) | `S/prov/overlapp.test.ts` | `vidObservation` kopplas bort | tjansten |
| Varje rutt utom hälsa och version svarar 401 utan session. En Scoutsession är aldrig en spelarsession, och tvärtom (I2) | `S/prov/behorighet.test.ts` | En rutt byts till `oppen` | tjansten |
| Kanalen importerar aldrig kod ur `@scout/spel-*`. Varje rad i `rutter.ts` börjar med `skyddad(` eller `oppen(`. `createServer(` finns bara i `server.ts` | `S/prov/kanalens-granser.test.ts` | En import läggs till | tjansten |
| Fler ping eller ett meddelande stänger den anslutningen, och de andra får svar under tiden (D13) | `S/prov/anslutning.test.ts` | Taket eller ett av valen till `ws` tas bort | anslutningen |
| Varje skäl i `Stangningsskal` når webbläsaren som 1008, och ingen ram skickas före | samma | Ramen skickas före prövningen | anslutningen |
| Bolaget stängs medan spelaren sitter vid bordet: nästa omläsning stänger med `spelet_stangt` | `S/prov/bordskanal.test.ts` | Prövningen efter läsningen tas bort | anslutningen |
| Ett osignerat anrop når varken session eller databas: 421 | `S/prov/ingress.test.ts` | Signaturen inte prövas | processen |
| Starten nekas vid fel roll, fel databas, databas utan rätt filer och adress utan prövat certifikat | `S/prov/startkontroll.test.ts` | Jämförelsen tas bort, en i taget | processen |
| `start.ts` kopplar bara in `secureRandom()` | `S/prov/start.test.ts` | En egen slumpport kopplas in | processen |
| `coreSha` ändras när en fil i kärnan ändras, men inte av radslut eller prov | `S/prov/version.test.ts` | En mapp tas bort ur listan | processen |
| Ett pågående kommando hinner klart under stopp. Hinner det inte stängs inte databasen (D15) | `S/prov/avstangning.test.ts` | Ordningen vänds | processen |
| Loggen har varken kaka, spelar-id eller databasadress | `S/prov/logg.test.ts` | Ett fält läggs till utan att stå i listan | processen |
| En hel hand, en anslutning och ett skobevis som rollen `spelserver`: varje rätt i matrisen används, eller står i en lista med skäl (O7) | `S/prov/matris.test.ts` | En rätt läggs till | processen |

- `kontrolleraBocker` ur `@scout/grund-planbok/bocker` körs efter varje databasprov som rör pengar, som i steg 6.
- Proven i `S/prov/` körs av `prov/databas/kor.ts`, för paketet har provdatabasen som beroende. CI:s fyra databasjobb tar dem av sig själva. Ett jobb får ta högst 10 minuter: mät `node prov/databas/kor.ts tjanster/spelserver` ensamt.
- Ett prov som inte behöver databasen använder låtsade portar ur `S/prov/hjalp.ts` och startar inget kluster.
- I skyddsnätets numrering äger steget D4, D9 (serverns del), D13, D15 och O2, och de andra halvorna av R1, S6, P6, D2, D3, D5, I2, I6 och O7.

## 5. Beroenden

Inget nytt paket. Versionerna är prövade med `npm view` den 30 december.

| Paket | Version | Var | Varför |
|---|---|---|---|
| `ws` | 8.23.4 | `tjanster/spelserver` | Bordets anslutning. Samma version som i realtidskanalen, och den senaste |
| `pg` | 8.23.1 | – | Behövs inte här. Databasen nås genom `@scout/grund-databas` |

```json
{
  "name": "@scout/tjanster-spelserver",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./server.ts" },
  "dependencies": {
    "@scout/grund-bolag": "0.0.0", "@scout/grund-databas": "0.0.0", "@scout/grund-ingress": "0.0.0",
    "@scout/grund-konton": "0.0.0", "@scout/grund-planbok": "0.0.0", "@scout/grund-publicering": "0.0.0",
    "@scout/grund-slump": "0.0.0", "@scout/grund-spelbord": "0.0.0", "@scout/spel-blackjack": "0.0.0",
    "ws": "8.23.4"
  },
  "devDependencies": { "@scout/prov-databas": "0.0.0", "@scout/prov-fixtur": "0.0.0" }
}
```

`prov/hand/package.json` har namnet `@scout/prov-hand` och inga beroenden än. `package-lock.json` räknas om med `npm install`, aldrig för hand.

## 6. Ändringar i `granser.json`

En rad ändras, i samma nyckel:

```json
"tjanster/spelserver": { "laser_aldrig": ["visning", "innehall", "spel/*/klient", "grund/filer", "grund/jobb"] },
```

- `tabeller` ändras inte. Tjänsten äger inga tabeller och har ingen SQL. Ingen ny databasfil: 041 används inte.
- `dorrar` och `utan_egen_slump` har redan spelservern. `Math`, `randomInt`, `randomFill`, `getRandomValues`, `require` och `createRequire` fälls. `randomUUID` och `import.meta.dirname` går bra.
- Rollfilen i `grund/databas` ändras inte. Visar `matris.test.ts` att spelserverns rätt att läsa `publish.operator_scenes` inte används skrivs den i provets lista med skäl och till ledaren. Den tas inte bort här.

## 7. Förberedelsen

En agent gör detta först, i en enda omgång. Typkontrollen, lint, gränserna och formen är gröna innan delarna börjar.

| Sak | Innehåll |
|---|---|
| `tjanster/spelserver/package.json`, `LAS-MIG.md` | Avsnitt 5. Dokumentet har rubrikerna; processen fyller i dem |
| `tjanster/spelserver/typer.ts` | Avsnitt 3.4, helt klar |
| Alla filer i avsnitt 1 under `tjanster/spelserver` | Stubbar med signaturerna i avsnitt 3.5. Varje stubb kastar `Byggs i delen <id>` |
| `tjanster/spelserver/prov/dorr.test.ts` | Dörren släpper ut exakt `skapaSpelserver`, och inget annat i `exports`. Behövs i samma commit, för `kor.ts` faller på ett paket med provdatabasen men utan prov |
| `tjanster/spelserver/prov/hjalp.ts` | Låtsad klocka och timer, låtsad anslutning, låtsad `Kanaltjanst`, en färdig `Ingress` på `https://spel.example.test` och `https://motor.example.test`, och `signeradFraga` |
| `tjanster/spelserver/prov/starta.ts` | `startaSpelserver(t, db, val?)`: riktig server på en ledig port på `127.0.0.1`, med `fraga(vag, val)` och `anslut(bord, huvuden)`. Skrivs mot signaturen och går att köra först när processen är klar |
| `spel/blackjack/kontrakt/{lage,handelser,kommandon,skoredovisning}.ts` | Typerna i avsnitt 3.2 och stubbar för funktionerna. `FELKODER` och `INTERNA_KODER` är helt klara. Sedan äger kontraktet filerna |
| `grund/bolag/spelartilltrade.ts`, `index.ts`, `prov/dorr.test.ts` | Stubben, namnen ut genom `.`, och `provaSpelartilltrade` i dörrprovets lista |
| `prov/hand/package.json`, `LAS-MIG.md` | Skelettet, utan beroenden |
| `granser.json`, `package-lock.json` | Avsnitt 6 och `npm install` |
| `nystart/etapp-4/dorrar.md` | Raderna nedan, och de ändrade signaturerna i avsnitt 3.2 |

Till `dorrar.md`, ordagrant. I 2.1:

```ts
export function pagar(pool: Databaspool): boolean;      // sant när koden står i en öppen transaktion på just den poolen
```

I 2.10, i `skapaBordskorning`:

```ts
vidFel?: (h: { kod: Korningskod; bordId: string | null; fel: unknown }) => void;   // fel skrivs aldrig ut till en klient
```

## 8. Delarna

Sex delar som byggs samtidigt. Ingen fil ägs av två. En del som behöver en ändring i en annan dels fil skriver det i sitt kvitto; den ändrar den inte.

| Del | Äger | Gamla fall |
|---|---|---:|
| `kontraktet` | `spel/blackjack/kontrakt/{lage,handelser,kommandon,skoredovisning}.ts`, `spel/blackjack/prov/{lage,kommandon}.test.ts`, `spel/blackjack/LAS-MIG.md` | 16 |
| `tilltradet` | `grund/bolag/spelartilltrade.ts`, `grund/bolag/prov/spelartilltrade.test.ts`, `S/kanal/tilltrade.ts`, `S/prov/tilltrade.test.ts` | 17 |
| `kommandot` | `S/kanal/{kommando,http}.ts`, `S/skobevis.ts`, `S/prov/{kommando,http,skobevis}.test.ts` | 26 |
| `tjansten` | `S/kanal/tjanst.ts`, `S/spellista.ts`, `S/rutter.ts`, `S/prov/{kommandotjanst,tjanst,kommando-databas,overlapp,behorighet,omstart,kanalens-granser}.test.ts` | 36 |
| `anslutningen` | `S/kanal/{anslutning,bordskanal,ursprung}.ts`, `S/prov/{anslutning,bordskanal,ursprung}.test.ts` | 34 |
| `processen` | `S/{start,server,miljo,startkontroll,logg,avstangning,karnsumma,uppgradering}.ts`, `S/LAS-MIG.md`, `S/prov/{start,server,miljo,startkontroll,logg,avstangning,version,uppgradering,ingress,matris}.test.ts`, `S/prov/avstangning-process.ts` | 50 |

- **Ordningen inne i en del:** först det som går att pröva mot låtsade portar, sedan databasproven.
- **Prov som behöver flera delar** (`kommando-databas`, `overlapp`, `behorighet`, `omstart`, `server`, `ingress`, `matris` och `avstangning`): delen skriver dem färdigt. Finns de andra delarnas filer inte än skrivs provet som `väntar på hopsättningen` i kvittot, aldrig som grönt, och det hoppas aldrig över i koden.
- **Rör inte:** `grund/{planbok,konton,publicering,filer,spelbord,ingress,databas}`, `tjanster/{realtidskanal,dealerworker}`, `ytor/`, `visning/`, `innehall/`, `prov/klick`, `spel/blackjack/{spelbord,karna,klient}` och `spel/blackjack/kontrakt/hand.ts`.

### Hopsättningen

1. Inga stubbar kvar: sökningen efter `Byggs i delen` ger noll träffar.
2. `npm run typer`, `npm run lint`, `npm run granser`, `npm run form` och `node verktyg/repo.ts`.
3. `node verktyg/prov.ts` för `spel/blackjack`, `grund/bolag` och `verktyg`. Sedan `node prov/databas/kor.ts` en mapp i taget: `tjanster/spelserver` med tid, `grund/bolag` och `spel/blackjack`. Aldrig hela `npm run kontroll`.
4. Servern startas med `node start.ts` på en port mellan 4710 och 4719, mot ett provkluster, med påhittade adresser på `example.test`. Ett litet program utanför repot startar realtidskanalen bredvid, med den insprutade `WebSocket` som kanalens egna prov använder, och loggar in fixturens spelare.
5. Programmet visar en hel hand: anslutning genom kanalen, `join`, `bet`, `ready`, `act`, väntan på `phase: 'settled'`. Saldot i läget jämförs med raderna i `play.ledger`, och `kontrolleraBocker` är tom.
6. Kvittot säger exakt hur servern startas, för `prov/hand` och startprogrammet. Allt stängs och tillfälliga filer tas bort.

Ledaren delar i tre commits: skelett och kontrakt med `grund/bolag`, sedan kanalen (`kanal/`, `spellista.ts`, `rutter.ts`, `skobevis.ts`), sedan processen.

## 9. Risker och det som lämnas

S är sannolikhet och P påverkan, 1 till 5 (skattning).

| # | Risk | S | P | Åtgärd |
|---:|---|---:|---:|---|
| 1 | Spelaren får 503 fast insatsen är lagd, och klienten skickar en ny insats med nytt id | 3 | 5 | Kvittot är spärren. Provet skrivs före koden. Kravet att försöka om med samma `commandId` skrivs i `kontrakt/kommandon.ts` och i `spel/blackjack/LAS-MIG.md` |
| 2 | Ett av de fyra lägena för tillträdet missas: fel bolag kommer in, eller Scouts spelare stängs ute | 3 | 5 | En funktion, ett prov per läge som ses falla. Låset på bolagen kommer i steg 8, så ett kommando som redan pågår går klart |
| 3 | Klockan stannar för alla bord av en lyssnare som hänger | 2 | 5 | Avgörande 5 och ett eget prov |
| 4 | Resultatet läcker genom ett fält som ingen tänkt på | 2 | 4 | Provet söker igenom varje ram i en hel runda, och urvalet tar bara med fält som står i listan |
| 5 | `behorig` läser genom poolen medan den håller lås, och poolen tar slut | 2 | 4 | Provet med en enda anslutning |
| 6 | Sex delar mot stubbar passar inte ihop | 3 | 3 | Signaturerna står i avsnitt 3, och `typer.ts` skrivs klar först. Hopsättningen har egen tid för databasproven |
| 7 | Databasproven tar för lång tid i CI | 2 | 3 | Ett kluster per fil, fixturen en gång per fil, låtsad klocka i körningen där det går. Tiden mäts |
| 8 | Skobeviset läser upp till 10 000 rader ur kedjan per fråga | 2 | 2 | Bara chefens vy når rutten. Steg 8 läser per sko |
| 9 | Två servrar samtidigt under en utrullning | 2 | 4 | `overlapp.test.ts` mot riktig PostgreSQL |

### Till ledaren

1. **Avbilden och CI:** `tjanster/spelserver/Dockerfile`, `.dockerignore`, `verktyg/avbild.test.ts`, jobbet `spelserver` i `ci.yml` och raden i `verktyg/ci.test.ts`. Rad 18 i `container-entry.test.mjs` (användaren är inte root) prövas i jobbet.
2. **Del F:** `prov/hand/genom-kanalen.test.ts` med de sju fallen ur `platform-room-routing.mjs`, `delat-bord.test.ts` och en scen med tal för `lead_ms` och `card_ms`.
3. **Ett lokalt läge i ingressen.** `lasIngress` nekar `http://localhost`, så startprogrammet i `prov/klick`, som kör på `http://localhost:4440`, kan inte koppla webben till spelservern. Det behövs innan handen går att spela i en webbläsare på egen dator. Minsta exemplet: `lasIngress({ PUBLIK_ADRESS: 'http://localhost:4440', … })` kastar `ingress_ogiltig`. Spelservern själv tar emot ett färdigt `Ingress`-objekt.
4. **`prov/databas/starta.ts`** skickar bara adresserna för `migrator`, `webb` och `studio`. Startprogrammet behöver också `spelserver: adress('spelserver')`.
5. **Ingressens mönster för skobeviset:** `skobevis(?:\?sko=<uuid>)?`, så att listan nås utan vald sko. Spelservern är klar för det.
6. **`Kanalkrav` i `grund/konton`:** fältet `sok?: readonly string[]`, som skickas till `provaBegaran`. Då försvinner huvudet `x-scout-fraga`.
7. **Verktygen:** regeln i `form.ts` för `rutter.ts` och `createServer(`, `spelservernNar` och `laser_bara` i `granser.ts`, och `tsc --skipLibCheck false` i `typer`. Till dess gäller provet `kanalens-granser`.
8. **Sidoinsatsernas utfall** visas först vid avräkningen. Ska de visas när korten ligger på bordet behövs ett beslut, och då måste beloppet betalas i samma stund.
9. **`INVALID_INPUT` ur kärnan** är ett driftfel här, 503. Det är samma öppna fråga som i steg 6:s kvitto.

### Till senare steg

| Steg | Vad |
|---|---|
| 8 | Delat lås på bolagen, som ändrar provet om ett bolag som stängs samtidigt. Utkorgen bort: då läser kanalen läge och presentation ur samma rad, och väntan på versionspar faller. `prov/hand` mot den utrullade tjänsten |
| Etapp 5 | Bordssidan väljer bordet. Klienten försöker om med samma `commandId`, läser `Stangningsskal` vid 1008 och utfallet ur läget vid `phase: 'settled'`. Ytan för skobeviset prövar svaret med `tolkaSkobevissvar`. Webbens rutt signerar kommandot och skickar bara sina egna kakor. Mätning av en spelares utloggning medan många kommandon pågår |
| Etapp 6 | Loggrader för talet |

Tjänsten hos värden, dess miljövariabler och den första utrullningen skapas av ledaren efter besked till ägaren. Inget i körningen når molnet.
