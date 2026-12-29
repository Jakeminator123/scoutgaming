# Etapp 4, steg 7, första delen: ingress, realtidskanal och utrullning

Planen säger vad den här körningen levererar, vem som bygger vad och vilka dörrar senare delar får räkna med. Gamla sökvägar gäller arbetskopian `facit-09a3002b`. Nya sökvägar gäller det här repot.

Planen följer koden efter granskningens rättningar. Det som ändrades står i `rattning.json`.

Läget i korthet:

- 17 av flyttlistans 66 rader byggs nu. De andra 49 väntar på steg 4 till 6.
- En förberedelse och sedan tre delar som byggs samtidigt: `ingress`, `realtidskanal` och `utrullning`.
- Ett nytt beroende, `ws` 8.22.0. Inga tabeller, ingen SQL och ingen ändring i `vercel.json` eller CI.
- Av 73 gamla fall tas 56 in som 51 fall, 15 stryks och 2 väntar på senare delar. Varje struket fall står med skäl i avsnitt 4.

Provat utanför repot, med Node 24.22.3, npm 11.19.1, `ws` 8.22.0, esbuild 0.28.2 och TypeScript 7.0.2:

| Provat | Utfall |
|---|---|
| Bunta `ws` med stommens byggkommando | Filen faller vid start: `Dynamic require of "events" is not supported` |
| Samma kommando med raden om `createRequire` (avsnitt 5) | Den buntade filen startar, öppnar en anslutning och tar emot en ram. Kört genom `npm run bygg` på Windows |
| `npm ci --ignore-scripts` i `tjanster/realtidskanal`, som Vercel kör, i en kopia med ett tomt `grund/ingress` | `ws` och länken till ingressen finns. `node start.ts` och den buntade filen läser båda |
| Typfilen `ws.d.ts` och alla signaturer i avsnitt 3, som deklarationer | Gröna med repots typregler |
| `/// <reference path>` till typfilen | Fälls av Oxlint. Används inte |

Inte provat: Vercels eget bygge med `ws`. Se risk 1.

## 1. Vad steget levererar

### `grund/ingress` (`@scout/grund-ingress`)

| Fil | Innehåll |
|---|---|
| `package.json` | Dörren `.` till `index.ts`. Inga beroenden |
| `LAS-MIG.md` | De tre signerade vägarna, huvudena, miljönamnen, statuskoderna och vem som använder vilken sida |
| `index.ts` | Det paketet släpper ut, inget annat |
| `installning.ts` | `Ingress`, `IngressFel` och `lasIngress`: två exakta adresser och hemligheten, ur en miljö som skickas in |
| `vagar.ts` | `arBordsId`, `bordUrVag`, `signeradVag`, hälsa och version |
| `signera.ts` | Webbens och realtidskanalens sida: tvätta huvuden och signera. Här står också huvudenas namn |
| `prova.ts` | Spelserverns sida: `provaIngress`, och `lasAnslutningshuvud` för svaret på en anslutning |
| `prov/ingress.test.ts` | Inställning, signatur, värd, dubbla huvuden, tvätt |
| `prov/vagar.test.ts` | Vägarna, metoderna och det som nekas |

### `tjanster/realtidskanal` (`@scout/tjanster-realtidskanal`)

| Fil | Innehåll |
|---|---|
| `package.json` | `ws` och `grund/ingress` som beroenden, dörren `.` till `kanal.ts`, raden om `createRequire` i `bygg` |
| `LAS-MIG.md` | Vägar, statuskoder, stängningskoder, tak, miljönamn och Vercel |
| `start.ts` | Läser miljön, skapar kanalen, anropar `listen` utan villkor och stänger kanalen vid `SIGTERM` |
| `kanal.ts` | Servern: hälsofrågan, bordets väg, 404 utan cache för allt annat, och stängning |
| `handslag.ts` | Prövar webbläsarens anslutning och öppnar den mot spelservern. 101 till webbläsaren först efter spelserverns 101 |
| `brygga.ts` | Bryggan mellan två öppna anslutningar: tak för buffert, livstid, ping och stängningskoder |
| `ws.d.ts` | Typer för det kanalen använder av `ws`, som inte har egna |
| `prov/start.test.ts` | Finns. De två fallen om hälsofrågan är oförändrade. Efter granskningen finns ett till, om `SIGTERM` |
| `prov/vagval.test.ts` | Vägen från `vercel.json` till spelservern, och vad som nekas |
| `prov/handslag.test.ts` | Handslaget över riktiga anslutningar |
| `prov/brygga.test.ts` | Bryggan med låtsade anslutningar och låtsad klocka |
| `prov/bunt.test.ts`, `prov/buntprov.ts` | Den buntade filen startar och öppnar en anslutning |
| `prov/hjalp.ts` | Låtsad spelserver, låtsad anslutning och nekat försök, för de fyra proven |

### `verktyg`

| Fil | Innehåll |
|---|---|
| `utrullning.ts` | Rullar ut spelservern, låst till en commit på `main` |
| `utrullning.test.ts` | Provas helt med påhittade svar från nätet, Git och databasen |

### Rotens filer

| Fil | Ändring | Vem |
|---|---|---|
| `granser.json` | Avsnitt 6 | Förberedelsen |
| `package-lock.json` | Genom `npm install`: `ws`, länken till `grund/ingress` och kanalens beroenden. Inget annat ska skilja | Förberedelsen |

Rotens `package.json` ändras inte. `grund/*` är redan en arbetsyta.

## 2. Rad för rad ur flyttlistan

Numren följer ordningen i [flyttlistan](../../flyttlista/LISTA.md), "Etapp 4, steg 7". Varje rad har en enda del. Kolumnen "Kvar till senare" säger om en bit av filen hör till ett annat steg.

### Byggs nu

| # | Gammal fil | Ny fil | Sätt | Del | Vad som ändras | Kvar till senare |
|---:|---|---|---|---|---|---|
| 4 | `ops/cloud/vercel-ingress.mjs` | `grund/ingress/prova.ts` | bind om | ingress | Jämförelsen i konstant tid och kraven på värd, adress och `https` behålls. Tal, bokmärken, labb, roulett, film och HTML-vägen bort | – |
| 5 | `packages/navigation/server/platform-routing.mjs` | `grund/ingress/vagar.ts`, `grund/ingress/signera.ts` | skriv om | ingress | Bara `backendPlatformPath` och `platformBackendHeaders` | `platformRoute` till etapp 5, steg 2: den väljer sida i webben |
| 6 | `packages/server-transport/configuration.mjs` | `grund/ingress/installning.ts` | flytta | ingress | Slås ihop med `readVercelIngressConfig`, som prövar samma tre värden | – |
| 7 | `packages/server-transport/paths.mjs` | `grund/ingress/vagar.ts` | bind om | ingress | Bara bordets väg. Frågetilläggen bort, och id:t är ett UUID | – |
| 8 | `ops/cloud/test/vercel-ingress.test.mjs` | `grund/ingress/prov/ingress.test.ts` | bind om | ingress | Avsnitt 4 | Rad 266 till del E: fallet går genom spelserverns riktiga server |
| 14 | `apps/speech/server.mjs` | `tjanster/realtidskanal/start.ts` | flytta | realtidskanal | Förs ihop med stommens fil | – |
| 15 | `apps/speech/service.mjs` | `tjanster/realtidskanal/kanal.ts` | bind om | realtidskanal | Bara bordets väg och hälsofrågan | – |
| 16 | `packages/server-transport/node-server.mjs` | `tjanster/realtidskanal/handslag.ts` | bind om | realtidskanal | Tal och underprotokoll bort. Felhanterare på varje uppgradering | – |
| 17 | `packages/server-transport/socket-core.mjs` | `tjanster/realtidskanal/brygga.ts`, `tjanster/realtidskanal/handslag.ts` | bind om | realtidskanal | Rad 80–172 blir `brygga.ts`, oförändrad i sak. Bordets gren av `platformSocketRequest` blir `handslag.ts` | – |
| 18 | `apps/speech/package.json` | `tjanster/realtidskanal/package.json` | bind om | förberedelsen | `ws` med samma version som i dag | – |
| 19 | `packages/server-transport/package.json` | `tjanster/realtidskanal/package.json` | skriv om | förberedelsen | Transporten är inte längre ett eget paket | – |
| 20 | `apps/web/test/platform-websocket.mjs` | `tjanster/realtidskanal/prov/brygga.test.ts` | bind om | realtidskanal | Rad 23 och 272 prövar handslaget och hamnar i `handslag.test.ts` | – |
| 21 | `test/rooms/platform-room-socket.mjs` | `tjanster/realtidskanal/prov/vagval.test.ts` | bind om | realtidskanal | Rad 64 läser nya `vercel.json` | – |
| 22 | `test/speech/generated/platform-native-websocket.mjs` | `tjanster/realtidskanal/prov/handslag.test.ts` | bind om | realtidskanal | Bara bordets väg | Rad 289 till etapp 5, steg 2: den kör webbläsarens klient |
| 64 | `tools/render-services.json` | ingen fil | skriv om | utrullning | Repot är publikt. Tjänstens id och arbetsyta kommer ur miljön | – |
| 65 | `test/delivery/render-deploy.mjs` | `verktyg/utrullning.test.ts` | bind om | utrullning | Fallen om `preview` blir fel tjänst | – |
| 66 | `tools/render-deploy.mjs` | `verktyg/utrullning.ts` | bind om | utrullning | Grenen `preview` bort. Databasens läge kontrolleras före första skrivande anropet | Frågan till `grund/jobb` före en utrullning av dealerworkern till etapp 6 |

**Fall ur andra gamla filer, alla till del `ingress`:**

| Gammal plats | Ny plats | Vad som tas in |
|---|---|---|
| `test/access/player-registration.mjs:140` | `prov/ingress.test.ts` | Webbläsaren kan inte förfalska signaturen. Besökarens nätadress skickas inte längre vidare i `x-forwarded-for` |
| `test/operators/table-address-api.mjs:207` | `prov/vagar.test.ts` | Vänt: bordets adress nekas också när den är signerad |
| `apps/web/test/platform-ui.mjs:510` | `prov/vagar.test.ts` | Bara delen om vägar och huvuden. Sidvalet hör till etapp 5, steg 2 |
| `test/operators/public-lobby.mjs:435` | `prov/vagar.test.ts` | Kommandots exakta väg och de signerade huvudena. Förplanen saknade fallet, men [NOTER.md](../../flyttlista/NOTER.md) lägger det i steg 7 |

### Väntar på en senare körning

De här raderna behöver dörrar ur steg 4, 5 och 6: session och rättighet, bolag och spelversion, spelbord och kontrakt. Bokstäverna är förplanens delar: A kontraktet, D bordets kanal, E processen och avbilden, F hel hand.

| # | Gammal fil | Del senare | Not |
|---:|---|---|---|
| 1 | `.dockerignore` | E | |
| 2 | `.github/workflows/product-container-check.yml` | E | |
| 3 | `services/game/access/partner-operator.mjs` | D | |
| 9 | `test/rooms/platform-room-routing.mjs` | F | Hela kedjan i tre lyssnare |
| 10 | `packages/presentation/contracts/shared-room-replay.mjs` | A | Går in redan i steg 6 |
| 11 | `services/game/shared-room/shared-room-command-contract.mjs` | A | |
| 12 | `test/blackjack/postgres-shared-command.mjs` | D | |
| 13 | `test/rooms/shared-room-command-contract.mjs` | A | |
| 23 | `ops/cloud/access-check.mjs` | E | |
| 24 | `ops/cloud/child-diagnostics.mjs` | E | |
| 25 | `ops/cloud/config.mjs` | E | |
| 26 | `ops/cloud/container-entry.mjs` | E | |
| 27 | `ops/cloud/gateway.mjs` | E | Tvätten i `proxyHeaders` (rad 44) skrivs nu i `grund/ingress/prova.ts`, eftersom ingressen inte är hel utan den |
| 28 | `ops/cloud/process-group.mjs` | E | |
| 29 | `services/game/graceful-shutdown.mjs` | E | |
| 30 | `services/game/http/game-upgrade-dispatcher.mjs` | E | |
| 31 | `ops/cloud/Dockerfile.game` | E | |
| 32 | `services/game/shared-room/shared-room-access.mjs` | D | |
| 33 | `services/game/shared-room/shared-room-channel.mjs` | D | Urvalen till A |
| 34 | `services/game/shared-room/shared-room-command.mjs` | D | |
| 35 | `services/game/shared-room/shared-room-http.mjs` | D | |
| 36 | `services/game/shared-room/shared-room-origins.mjs` | D | |
| 37 | `services/game/shared-room/shared-room-service.mjs` | D | |
| 38 | `services/game/shared-room/shared-room-upgrade.mjs` | D | Spelserverns halva av skyddsnätets D13 |
| 39 | `ops/cloud/test/child-diagnostics.test.mjs` | E | |
| 40 | `ops/cloud/test/container-entry.test.mjs` | E | |
| 41 | `ops/cloud/test/launch.test.mjs` | E | |
| 42 | `ops/cloud/test/runtime.test.mjs` | E | |
| 43 | `ops/cloud/test/shutdown.test.mjs` | E | |
| 44 | `ops/cloud/test/single-origin.test.mjs` | E | |
| 45 | `ops/cloud/test/version.test.mjs` | E | |
| 46 | `test/access/game-entry-auth-http.mjs` | D | |
| 47 | `test/access/vercel-frontend-origin.mjs` | D | |
| 48 | `test/blackjack/blackjack-entry-http.mjs` | D | Rad 79 till etapp 5 |
| 49 | `test/delivery/cloud-config.mjs` | E | |
| 50 | `test/delivery/server-shutdown.mjs` | E | |
| 51 | `test/fixtures/shutdown-process.mjs` | E | |
| 52 | `test/rooms/game-upgrade-dispatcher.mjs` | E | |
| 53 | `test/rooms/shared-room-access.mjs` | D | |
| 54 | `test/rooms/shared-room-channel.mjs` | D | Tre fall om urvalet till A |
| 55 | `test/rooms/shared-room-command-service.mjs` | D | |
| 56 | `test/rooms/shared-room-command.mjs` | D | |
| 57 | `test/rooms/shared-room-http.mjs` | D | |
| 58 | `test/rooms/shared-room-origins.mjs` | D | |
| 59 | `test/rooms/shared-room-overlap.mjs` | D | |
| 60 | `test/rooms/shared-room-service.mjs` | D | |
| 61 | `test/rooms/shared-room-upgrade.mjs` | D | |
| 62 | `ops/cloud/start.mjs` | E | |
| 63 | `services/game/server.mjs` | E | |

## 3. Dörrarna

Typerna i 3.1 och 3.2 är överenskomna med de andra stegen och ändras inte. Går något inte att bygga så: skriv det i kvittot.

### 3.1 `@scout/grund-ingress`

```ts
import type { IncomingHttpHeaders } from 'node:http';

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

**Inställningen, `lasIngress`:**

| Variabel | Krav |
|---|---|
| `PUBLIK_ADRESS` | `https`, värdet är exakt adressens `origin`, inget användarnamn eller lösenord, inte `localhost`, `127.0.0.1` eller `[::1]` |
| `SPELSERVER_ADRESS` | Samma krav, och en annan adress än den publika |
| `INGRESS_HEMLIGHET` | Minst 32 byte, bara synliga ASCII-tecken utan blanksteg. Annars kastar `Headers.set` senare, eller så kapas värdet |

En tom sträng räknas som osatt, eftersom miljön i Vercel kan ge en sådan. `ingress_saknas` används när en av de tre är osatt men inte alla, `ingress_ogiltig` när ett värde är fel.

**Vägarna:** strängen jämförs som den kom, utan avkodning.

| Slag | Metod | Exakt väg |
|---|---|---|
| `kommando` | `POST` | `/api/shared-room/<uuid>/command` |
| `skobevis` | `GET` | `/api/shared-room/<uuid>/skobevis?sko=<uuid>` |
| `anslutning` | `GET` | `/shared-room/<uuid>` |
| `halsa` | `GET` | `/halsa` |
| `version` | `GET`, `HEAD` | `/version` |

UUID är åtta, fyra, fyra, fyra och tolv hexsiffror i små bokstäver, oavsett version. Databasen tar emot alla versioner.

**Huvudena:** `signera` sätter `x-scout-hemlighet`, `x-scout-publik-adress`, `x-forwarded-host` och `x-forwarded-proto`. Namnen släpps inte ut genom dörren. `signera` ändrar inte det `Headers` som skickas in, och rör inte `host`.

**Prövningen, `provaIngress`, i den här ordningen:**

| # | Prövas | Annars |
|---:|---|---|
| 1 | `host` är spelserverns värd | 421 |
| 2 | Är vägen `/halsa` eller `/version` räcker rätt metod, och `/version` får inte ha `upgrade` | 405 vid fel metod, 421 vid `upgrade` |
| 3 | Hemligheten, i konstant tid och efter kontroll av längden. Sedan publik adress, `x-forwarded-host` och `x-forwarded-proto` | 421 |
| 4 | Vägen är en av de tre signerade | 405 när vägen finns men metoden är fel, annars 421 |
| 5 | `kommando` och `skobevis`: ingen `upgrade`, och inget av `host`, `origin`, `cookie`, `content-length`, `x-scout-*` eller `x-forwarded-*` två gånger | 421 |
| 6 | `anslutning`: inget huvud alls två gånger, `upgrade: websocket`, `origin` är den publika adressen, kaka på 1 till 16 384 tecken, och varken `authorization`, `x-worker-id` eller `sec-websocket-protocol` | 421 |

Går allt igenom är `huvuden` det som kom, utan `x-scout-*`, `x-forwarded-*`, `forwarded` och `x-vercel-*`, och med `host` satt till den publika värden. Session och rättighet prövas inte här. Det gör `skyddad` i spelservern.

`lasAnslutningshuvud` ger `null` när huvudet saknas. Finns det två gånger, eller inte är `v1.<uuid>.<uuid>` med UUID version 4, kastar den ett `Error` med fast text.

### 3.2 `@scout/tjanster-realtidskanal`

```ts
import type http from 'node:http';

export function skapaRealtidskanal(beroenden: {
  miljo: Readonly<Record<string, string | undefined>>; commit: string | null;
  WebSocket?: typeof import('ws').WebSocket; brygga?: { closeTimeoutMs?: number };
}): http.Server;                                  // server.close() tömmer öppna bryggor
```

`skapaRealtidskanal` läser miljön en gång och lyssnar inte själv. Kastar `lasIngress` skrivs en rad med felets kod och variabelns namn, och kanalen fungerar som om inställningen saknades. Saknas alla tre variablerna skrivs `Bordets väg är stängd: ingen inställning.`

**Vanliga anrop.** Alla svar har `Cache-Control: private, no-store` och `CDN-Cache-Control: no-store`.

| Väg | Svar |
|---|---|
| `GET` och `HEAD /shared-room/halsa`, med eller utan fråga | 200 `{"lever":true,"commit":…}`, som i dag, också utan inställning |
| `/shared-room/<uuid>` utan uppgradering | 426, eller 503 när inställningen saknas eller kanalen stänger |
| Allt annat | 404 `{"fel":"Adressen finns inte."}` |

**Uppgraderingar, i den här ordningen:**

| # | Prövas | Annars |
|---:|---|---|
| 1 | `bordUrVag` känner igen vägen | 404 |
| 2 | Inställningen finns och kanalen stänger inte | 503 |
| 3 | Metoden är `GET` | 400 |
| 4 | Inget skyddat huvud två gånger: `host`, `origin`, `cookie`, `authorization`, `x-worker-id`, `upgrade`, `connection`, `sec-websocket-key`, `-version`, `-protocol`. Högst 1 038 byte följer med anropet | 403 |
| 5 | `upgrade` är `websocket` (annars 426), `host` och `origin` är den publika adressen, och varken `authorization`, `x-worker-id` eller `sec-websocket-protocol` finns | 403 |
| 6 | Kaka på 1 till 16 384 tecken | 401 |
| 7 | Spelservern svarar 101 inom 10 sekunder | 400, 401, 403, 409, 429, 503 och 504 ur spelservern, annars 502 |
| 8 | `lasAnslutningshuvud` kastar inte, och spelservern valde inget underprotokoll | 502 |

Uppströms går bara `cookie`, `origin` och de fyra huvudena ur `signera`. Anslutningshuvudet från spelserverns 101 skickas vidare till webbläsaren på dess 101.

### 3.3 Inne i realtidskanalen

Proven behöver byta fler saker än dörren tillåter. De importerar därför de här filerna direkt.

```ts
// brygga.ts
type Anslutning = Pick<WebSocket, 'readyState' | 'bufferedAmount' | 'send' | 'ping' | 'pong' | 'close' | 'terminate' | 'on'>;
export const TAK: Readonly<{ livstidMs: 590_000; pingMs: 25_000; maxPingar: 25; maxBuffrat: 262_144; maxMeddelanden: 256; kopplaMs: 10_000; stangMs: 2_000 }>;
export type Brygga = { readonly klar: Promise<void>; koppla(webblasaren: Anslutning): Promise<void>; avbryt(): void };
export function skapaBrygga(spelservern: Anslutning, tak?: Partial<Record<keyof typeof TAK, number>>): Brygga;

// handslag.ts
export function skapaHandslag(val: {
  ingress: Ingress | null;
  WebSocket?: typeof import('ws').WebSocket; WebSocketServer?: typeof import('ws').WebSocketServer;
  handslagMs?: number; brygga?: { closeTimeoutMs?: number };                 // closeTimeoutMs blir bryggans stangMs
}): { ta(fraga: IncomingMessage, uttag: Duplex, borjan: Buffer): void; stang(): void };
```

**Bryggans regler.** Som i dag, utom raden om 1008 som är ny:

| Händelse | Kod |
|---|---|
| Första stängningen gäller. Senare stängningar byter varken kod eller skäl | den första |
| Spelservern försvann utan stängningsram (1005 eller 1006) | 1012 |
| Koden får inte skickas vidare, eller skälet är över 123 byte eller inte giltig UTF-8 | 1011 `Transport closed` vid ogiltig kod. Vid ogiltigt skäl behålls koden med den texten |
| Mer än 256 kB väntar åt något håll, eller mer än 256 ramar före webbläsarens 101 | 1013 |
| 590 sekunder har gått | 1001. Vercel kapar vid 600 |
| Webbläsaren skickar mer än 25 ping på 25 sekunder | 1008 |
| Skrivfel, `avbryt()` (också när servern stänger), eller webbläsaren kopplades inte in på 10 sekunder | 1011 |
| Motparten svarar inte på stängningen på 2 sekunder | Anslutningen bryts |

Koder som bryggan själv väljer har texten `Transport closed`. Ett meddelande skickas aldrig om. Båda sidor pingas var 25:e sekund. `WebSocket` mot spelservern skapas med `followRedirects: false`, `perMessageDeflate: false` och `maxPayload: 262_144`. Servern mot webbläsaren har `noServer: true`, `perMessageDeflate: false`, `maxPayload: 1024`, `handleProtocols: () => false`, `allowSynchronousEvents: false` och `autoPong: false`. Därför lämnar `ws` över högst en ram per varv från varje webbläsare, och bryggan svarar själv på webbläsarens ping. Utan de två valen låser en enda webbläsare med små ramar processen. Svaren på ping räknas in i de 256 kB åt båda håll.

**`ws.d.ts`.** Paketet har inga typer, och `@types/ws` hade varit ett beroende till. Innehållet nedan är typkontrollerat. Lägg till en medlem när koden behöver den.

```ts
// Bara det realtidskanalen använder av ws. Paketet har inga egna typer.
declare module 'ws' {
  import type { EventEmitter } from 'node:events';
  import type { ClientRequest, IncomingMessage } from 'node:http';
  import type { Duplex } from 'node:stream';

  export class WebSocket extends EventEmitter {
    static readonly CONNECTING: 0;
    static readonly OPEN: 1;
    static readonly CLOSING: 2;
    static readonly CLOSED: 3;
    constructor(adress: string, underprotokoll: readonly string[], val: {
      headers: Readonly<Record<string, string>>; followRedirects: boolean; perMessageDeflate: boolean;
      handshakeTimeout: number; maxPayload: number;
    });
    readonly readyState: 0 | 1 | 2 | 3;
    readonly bufferedAmount: number;
    send(data: Buffer, val: { binary: boolean }, klar: (fel?: Error) => void): void;
    ping(): void;
    pong(data: Buffer): void;
    close(kod?: number, skal?: string): void;
    terminate(): void;
    on(slag: 'message', gor: (data: Buffer, binar: boolean) => void): this;
    on(slag: 'close', gor: (kod: number, skal: Buffer) => void): this;
    on(slag: 'error', gor: (fel: Error) => void): this;
    on(slag: 'ping', gor: (data: Buffer) => void): this;
    once(slag: 'open', gor: () => void): this;
    once(slag: 'close', gor: (kod: number, skal: Buffer) => void): this;
    once(slag: 'error', gor: (fel: Error) => void): this;
    once(slag: 'upgrade', gor: (svar: IncomingMessage) => void): this;
    once(slag: 'unexpected-response', gor: (fraga: ClientRequest, svar: IncomingMessage) => void): this;
  }

  export class WebSocketServer extends EventEmitter {
    constructor(val: { noServer: true; perMessageDeflate: boolean; maxPayload: number;
      handleProtocols: () => string | false; allowSynchronousEvents?: boolean; autoPong?: boolean });
    handleUpgrade(fraga: IncomingMessage, uttag: Duplex, borjan: Buffer, klar: (ws: WebSocket) => void): void;
    on(slag: 'headers', gor: (rader: string[], fraga: IncomingMessage) => void): this;
  }
}
```

### 3.4 `verktyg/utrullning.ts`

Ett kommando, ingen dörr. Provet importerar `rullaUt` och skickar in allt som rör omvärlden.

```ts
export type Miljo = Readonly<Record<string, string | undefined>>;
/** slutkod 2: nekat innan något skrevs. 1: något gick fel. */
export class UtrullningsFel extends Error { readonly kod: string; readonly slutkod: 1 | 2 }
export type Git = {
  hamtaMain(): Promise<void>;                          // enda gången Git når nätet
  liggerPaMain(commit: string): Promise<boolean>;
  repoadress(): Promise<string>;                       // ur git remote, så att adressen inte står i koden
  sammaDatabasfiler(commit: string): Promise<boolean>; // grund/databas i arbetskopian är den som commiten har
};
export type Kommando = { commit: string; vanta: boolean; prova: boolean; rensaCache: boolean };
export function tolkaKommando(argument: readonly string[]): Kommando;
export type Utfall = { resultat: 'prova' | 'skapad' | 'lever'; commit: string; utrullning: string | null };
export function rullaUt(argument: readonly string[], omvarld: {
  miljo: Miljo; hamta: typeof fetch; git: Git;
  databasenKlar: (mal: { vard: string; databas: string }) => Promise<boolean>;
  vantaMs: (ms: number) => Promise<void>; nu: () => number; logga: (rad: string) => void;
}): Promise<Utfall>;
```

```
node verktyg/utrullning.ts --tjanst spelserver --commit <40 hex> --produktion [--prova] [--vanta] [--rensa-cache]
```

| Variabel | Vad |
|---|---|
| `RENDER_API_KEY` | Nyckeln. Namnet är Renders eget |
| `RENDER_ARBETSYTA_ID`, `RENDER_SPELSERVER_ID` | Vad tjänstens post hos Render ska stämma med |
| `SPELSERVER_ADRESS` | Samma variabel som i ingressen. Där frågas version och hälsa efteråt |
| `SPELSERVER_DATABAS_VARD`, `SPELSERVER_DATABAS_NAMN` | Databasen som spelservern använder. Värden är den direkta adressen, samma som i `SCOUT_MIGRATOR_ADRESS` |
| `SCOUT_MIGRATOR_ADRESS` | Läses bara av databasens kommando i steg 6. Saknas den nekas utrullningen där |

**Ordningen:**

| # | Steg | Vid fel |
|---:|---|---|
| 1 | Argumenten: bara tjänsten `spelserver`, hel commit i små hexsiffror, och `--produktion` utskrivet | 2 |
| 2 | Miljön: de sex första finns och har rätt form. Felet säger variabelns namn, aldrig värdet | 2 |
| 3 | Hämta `main` och pröva att commiten ligger där | 1 om hämtningen faller, 2 om commiten inte ligger där |
| 4 | Tjänstens post hos Render: id, arbetsyta, repo och gren stämmer, namnet är `spelserver` och typen `web_service`, den är inte pausad och den rullar inte ut sig själv (`autoDeploy` är inte `yes`) | 2 |
| 5 | Ingen utrullning av samma commit pågår | 2 |
| 6 | Databasen är den som miljön anger, och klar för commiten | 2 |
| 7 | Med `--prova`: skriv vad som skulle hända och sluta | – |
| 8 | Skapa utrullningen, en enda gång. Ett uteblivet svar skickas aldrig om | 1 |
| 9 | Med `--vanta`: fråga var 30:e sekund i högst 25 minuter. Tre tillfälliga fel i rad tål den | 1 |
| 10 | `/version` svarar med commiten och `/halsa` med 200, högst tio försök | 1 |

**Steg 6** var bara en rad i förplanen. Valet här: utrullningen startar `node grund/databas/installera.ts` som ett eget kommando. Det får `--vard`, `--databas` och `--roll migrator` men aldrig `--kor`. Då läser det bara, nekar om databasen är en annan, och slutar med 0 när inget återstår. Före det prövas `sammaDatabasfiler`, annars jämförs databasen med fel filer. Saknas filen, som i dag, eller svarar den något annat än 0, nekas utrullningen. Utskriften visas inte, eftersom den bär databasens värd. Kommandot körs aldrig på riktigt i det här steget. Git startas utan nyckeln, databasadresserna och ingressens hemlighet i miljön, och databasens kommando ser bara `SCOUT_MIGRATOR_ADRESS` av dem.

Svarskroppar vid fel läses aldrig, och varken nyckel, id:n ur miljön eller adresser skrivs ut. `.env`-filer läses aldrig: den som kör sätter miljön.

## 4. Proven

Körs med `npm run prov`. Ett fall är ett `test(` på toppnivå.

### Gamla filer

| Gammal provfil | Fall | Tas in | Nya fall | Stryks | Senare |
|---|---:|---:|---:|---:|---:|
| `ops/cloud/test/vercel-ingress.test.mjs` | 16 | 7 | 4 | 8 | 1 |
| `apps/web/test/platform-websocket.mjs` | 13 | 12 | 12 | 1 | 0 |
| `test/rooms/platform-room-socket.mjs` | 12 | 8 | 8 | 4 | 0 |
| `test/speech/generated/platform-native-websocket.mjs` | 12 (31 med delfall) | 9 | 7 | 2 | 1 |
| `test/delivery/render-deploy.mjs` | 16 | 16 | 16 | 0 | 0 |
| Fyra fall ur andra filer (avsnitt 2) | 4 | 4 | 4 | 0 | 0 |
| **Summa** | **73** | **56** | **51** | **15** | **2** |

### Var varje gammalt fall hamnar

| Gammal fil och rad | Ny plats | Not |
|---|---|---|
| `vercel-ingress` 39, 126, 242 | `grund/ingress/prov/ingress.test.ts` | Signaturen, anslutningen och bordets anrop. 242 prövas med kommandot och skobeviset i stället för film |
| `vercel-ingress` 82, 98, 303, 312 | samma | Ett fall: gamla vägar nekas, signerade eller inte |
| `player-registration` 140 | samma | |
| `table-address-api` 207, `platform-ui` 510, `public-lobby` 435 | `grund/ingress/prov/vagar.test.ts` | |
| `platform-websocket` 89, 128, 139, 152, 175, 190, 205, 224, 239, 253 | `tjanster/realtidskanal/prov/brygga.test.ts` | |
| `platform-websocket` 23, 272 | `prov/handslag.test.ts` | 23: bara tillåtna huvuden går uppströms. 272: utan inställning blir det 503, förut 404 |
| `platform-room-socket` 64, 72, 90, 124, 135, 146, 162, 198 | `prov/vagval.test.ts` | 162 utan talets anslutning |
| `platform-native-websocket` 42 | `prov/vagval.test.ts` | Förs ihop med `platform-room-socket` 64: en enda väg finns kvar |
| `platform-native-websocket` 58 | `prov/bunt.test.ts` | Paketet ska gå att köra för sig. Det prövas nu på den buntade filen |
| `platform-native-websocket` 92, 125 | `prov/handslag.test.ts` | Ett fall: fel väg och fel uppgifter når aldrig spelservern |
| `platform-native-websocket` 142, 242, 253, 264, 281 | `prov/handslag.test.ts` | Delfallen följer med |
| `render-deploy`, alla 16 | `verktyg/utrullning.test.ts` | Se nedan |

I `render-deploy` byter fyra fall innehåll. Rad 56 och 196 handlar om miljön i stället för registret och `.env.local`. I rad 79 gäller `--produktion` den enda tjänsten. I rad 177 faller delen om tjänster utan versionsadress bort. De andra tolv följer med i sak.

### Strukna och framflyttade fall

| Fall | Varför |
|---|---|
| `vercel-ingress` 17, 137, 185, 196, 223, 232 | Roulettens bild, film, händelseström och filmens uppgifter finns inte i det nya. Vägarna ingår i fallet att gamla vägar nekas |
| `vercel-ingress` 59 | Spelets sida ligger i webben och når aldrig spelservern |
| `vercel-ingress` 321 | Labbet är borta |
| `platform-websocket` 62 | GPU-workerns bindning är borta |
| `platform-room-socket` 104, 112, 118 | Frågetilläggen för chatt och tal är borta. Alla frågor nekas |
| `platform-room-socket` 183 | Talets biljetter och workerns nyckel är borta |
| `platform-native-websocket` 113 | Webben har inga egna anslutningar längre. Att `skapaRealtidskanal` inte lyssnar själv syns i alla andra prov |
| `platform-native-websocket` 300 | Prövar talets ljud mot GPU-workern |
| `vercel-ingress` 266 | Senare, del E: `tjanster/spelserver/prov/ingress.test.ts` |
| `platform-native-websocket` 289 | Senare, etapp 5, steg 2: kör webbläsarens klient |

### Nya prov

Varje nytt prov ska ha setts falla. Skriv i kvittot vad som togs bort i koden för att se det.

| Prov | Fil | Ses falla när |
|---|---|---|
| Inställningen: alla tre saknas ger `null`; en i taget saknad, tom sträng, `http`, `localhost`, sökväg i adressen, lika adresser, kort hemlighet, radbrytning och å i hemligheten kastar rätt kod och variabel | `ingress.test.ts` | Ett av kraven tas bort, ett i taget |
| Felet från `lasIngress` innehåller aldrig värdet, varken i texten eller i `cause` | `ingress.test.ts` | Värdet skrivs in i texten |
| Det `signera` skapar godtas av `provaIngress` för alla tre slagen, och nekas när ett av de fyra huvudena ändras | `ingress.test.ts` | Ett huvud slutar jämföras |
| En hemlighet med annan längd ger 421 och inget undantag | `ingress.test.ts` | Längdkontrollen tas bort |
| Dubbla huvuden: alla nekas vid `anslutning`, de skyddade vid `kommando` och `skobevis` | `ingress.test.ts` | Räkningen tas bort |
| `x-scout-anslutning` från en webbläsare tvättas bort på båda sidor | `ingress.test.ts` | Tvätten begränsas till de fyra huvudena |
| Hälsa och version: rätt värd, rätt metod, ingen fråga; 405 bara när vägen finns | `vagar.test.ts` | Ordningen i 3.1 ändras |
| Bords-id: stora bokstäver, `halsa`, kodade tecken, `..`, dubbla och avslutande snedstreck, `#` och `?` nekas | `vagar.test.ts` | Uttrycket får `i` eller tappar `$` |
| `lasAnslutningshuvud`: saknas, ett, två och trasigt | `ingress.test.ts` | Dubbletten tas som den första |
| Det kanalen skickar uppströms godtas av `provaIngress` som `anslutning`, och innehåller bara de sex huvudena utöver handslagets egna | `vagval.test.ts` | Ett huvud läggs till eller tas bort |
| Utan inställning, och med en halv: bordets väg ger 503, hälsofrågan 200 och okända vägar 404 | `vagval.test.ts` | Felet från `lasIngress` fångas inte |
| Anslutningshuvudet från spelservern når webbläsaren på 101. Dubbelt eller trasigt ger 502, och utan det öppnas anslutningen | `handslag.test.ts` | Prövningen tas bort |
| Webbläsaren bryter med återställd anslutning medan ett nekande skrivs: processen lever och nästa försök går igenom | `handslag.test.ts` | Felhanteraren tas bort. I den gamla koden saknas den på tidiga nekanden (läst, inte återskapat) |
| En buntad provingång öppnar en anslutning genom kanalen (tar över `platform-native-websocket` 58) | `bunt.test.ts` | Raden om `createRequire` tas bort |
| Databasen är inte klar, eller databasfilerna skiljer sig: inget skrivande anrop görs | `utrullning.test.ts` | Steg 6 flyttas efter steg 8 |
| En tjänst som rullar ut sig själv nekas | `utrullning.test.ts` | Kontrollen tas bort |
| En variabel i taget saknas eller har fel form: namnet syns, värdet aldrig, och varken Git eller nätet används | `utrullning.test.ts` | Miljön läses efter Git |
| Ingen rad ur loggen, felet eller utfallet innehåller nyckel, id ur miljön, adress eller svarskropp | `utrullning.test.ts` | En av dem skrivs ut |

**Skyddsnätet.** D13 får kanalens halva här, i `vagval.test.ts` och `handslag.test.ts`. Spelserverns halva kommer med del D. D14 är hel med `brygga.test.ts`.

**Så byggs proven:**

- Adresserna är `https://spel.example.test` och `https://motor.example.test`. `lasIngress` nekar loopback, så en låtsad `WebSocket` byter den andra mot `ws://127.0.0.1:<port>` och sätter `host` till `motor.example.test`.
- Provvärden får inte likna nycklar. Skriv `'prov-ingress-'.repeat(4)`, `'srv-' + 'a'.repeat(20)` och liknande.
- `bunt.test.ts` läser kommandot `bygg` ur `package.json` och kör det genom skalet, med `node_modules/.bin` i sökvägen. Två delar byts ordagrant: ingången och `--outfile`, som pekar på en tillfällig mapp. Provet faller om någon av dem inte finns exakt en gång. Ingången för anslutningen är `prov/buntprov.ts`.
- Den riktiga `start.ts` kan inte nå en låtsad spelserver, eftersom adressen måste vara `https`. Därför buntas provingången. Den buntade `start.ts` startas av jobbet `bygg` i CI.
- Varje prov stänger det det öppnar. Tidsgräns på varje fall som väntar på en anslutning.

## 5. Beroenden

| Paket | Version | Var | Varför | Kontroll |
|---|---|---|---|---|
| `ws` | 8.22.0 | `dependencies` i `tjanster/realtidskanal` | Samma version som transporten har i dag. Node har en klient men ingen server för WebSocket, och klienten visar inte svaret på ett nekat handslag | `npm view ws@8.22.0`: finns, `node >=10`, båda sidopaketen är valfria, inga egna typer |
| `@scout/grund-ingress` | 0.0.0 | samma | Inställning, vägar och signering | Internt |
| `esbuild` | 0.28.2 | `devDependencies`, oförändrat | Bunten är CI:s prov och reservväg | Finns |

Inget annat läggs till. `@types/ws` 8.18.2 finns men hör inte till det som är beslutat. Senaste `ws` är 8.23.4, och 8.22.0 har en känd sårbarhet (GHSA-37g9-w4hg-h9qr). Ledaren väljer version i PR:en för `ws`.

`package.json` i `tjanster/realtidskanal` får:

```json
"exports": { ".": "./kanal.ts" },
"scripts": {
  "bygg": "esbuild start.ts --bundle --platform=node --target=node24 --format=esm --banner:js=\"import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);\" --outfile=dist/start.js"
},
"dependencies": { "@scout/grund-ingress": "0.0.0", "ws": "8.22.0" }
```

`engines.node` står kvar som `24.x`. `form.ts` kräver det.

## 6. Ändringar i granser.json

Två rader läggs till under `mappar`:

```json
"grund/ingress": { "laser_aldrig": ["grund/databas"] },
"tjanster/realtidskanal": { "laser_aldrig": ["spel", "visning", "innehall", "grund/databas", "grund/konton", "grund/bolag", "grund/planbok", "grund/publicering", "grund/spelbord", "grund/slump", "grund/filer", "grund/jobb"] }
```

- `aldrig_i_webblasaren` får `grund/ingress`, eftersom hemligheten går genom den.
- `tabeller` ändras inte.
- Raden för `tjanster/spelserver` rörs inte. Den finns redan i stommen, med `visning`, `innehall` och `spel/*/klient`. Den senare körningen ska utöka den med `grund/filer` och `grund/jobb`, inte ersätta den.

## 7. Förberedelsen

Görs av en, innan delarna startar. Efteråt ska `npm run kontroll` och `npm run bygg` vara gröna.

1. `granser.json` enligt avsnitt 6.
2. `grund/ingress`: `package.json`, ett kort `LAS-MIG.md`, `index.ts` och de fyra filerna med typerna ur 3.1. Funktionerna finns men kastar `Error('Byggs i delen ingress.')`. Ingen mapp `prov/` än: en `prov/` utan provfil fäller `prov.ts`.
3. `tjanster/realtidskanal`: `package.json` enligt avsnitt 5, `ws.d.ts` ur 3.3 och `kanal.ts` med signaturen ur 3.2, som kastar på samma sätt. `start.ts` rörs inte, så hälsofrågan fungerar hela tiden.
4. `npm install`. Skillnaden i låsfilen ska bara vara `ws`, `grund/ingress`, länken till den och kanalens beroenden.
5. Kör `npm ci --ignore-scripts` i `tjanster/realtidskanal` i en kopia utanför repot. Det är så Vercel installerar.

Från och med då äger förberedelsen bara `granser.json`, `package-lock.json` och de två `package.json`. Behöver en del ändra där skrivs det i kvittot.

## 8. Delarna

| Del | Äger | Väntar på |
|---|---|---|
| `ingress` | Allt i `grund/ingress/` utom `package.json` | Inget |
| `realtidskanal` | Allt i `tjanster/realtidskanal/` utom `package.json`. `prov/start.test.ts` ändras inte av delen | `installning.ts`, `vagar.ts` och `signera.ts` ur `ingress`, för `vagval` och `handslag` |
| `utrullning` | `verktyg/utrullning.ts`, `verktyg/utrullning.test.ts` | Inget |

**Så stör de inte varandra:**

- `ingress` skriver `installning.ts`, `vagar.ts` och `signera.ts` först, och `prova.ts` sist.
- `realtidskanal` börjar med `brygga.ts` och `bunt.test.ts`, som inte behöver ingressen.
- Alla kör bara sina egna prov under tiden: `node --test <fil>`. `npm run kontroll` körs när alla tre är klara, eftersom en halvfärdig fil hos någon annan annars fäller den.

**Klart när:**

| Del | Krav |
|---|---|
| `ingress` | Alla fall i avsnitt 4 för paketet är gröna, varje rad i de tre tabellerna i 3.1 har ett nekat prov, och `LAS-MIG.md` räcker för den som bygger spelservern |
| `realtidskanal` | De två fallen om hälsofrågan i `start.test.ts` gröna utan ändring, `npm run bygg` grön, och varje rad i tabellerna i 3.2 och 3.3 har ett prov |
| `utrullning` | Varje rad i ordningen i 3.4 har ett nekat prov, och inget prov når nätet, Git eller en databas |

## 9. Risker och det som lämnas till senare

| # | Risk | S | P | Åtgärd |
|---:|---|---:|---:|---|
| 1 | Vercels eget bygge klarar inte `ws` eller typfilen. Bara `main` byggs där, så felet syns först vid merge. | 2 | 3 | Installationen och bunten är provade. Reservvägen med `ingang.ts` står i kanalens `LAS-MIG.md`. Faller bygget ligger den förra versionen kvar, och ingen använder kanalen än. |
| 2 | Kanalen och ingressen tolkar en väg olika. | 2 | 4 | Kanalen har ingen egen tolkning: den använder `bordUrVag` och `signera`. Ett prov kör det kanalen skickar genom `provaIngress`. |
| 3 | Ett avbrott från webbläsaren fäller processen och därmed alla bord. | 2 | 4 | Felhanterare på varje uppgradering, före första svaret, och ett eget prov. |
| 4 | Prov med riktiga anslutningar blir ojämna i CI. | 3 | 2 | Bryggans prov använder låtsad klocka. Handslagets prov väntar på händelser, inte på tid. |
| 5 | Utrullningen kontrollerar en annan databas än den spelservern använder. | 2 | 3 | Miljön namnger databasen och kommandot nekar en annan. Att den körande spelservern har samma databas i sin egen miljö prövas av startkontrollen i del E. |
| 6 | Renders svar har andra fält än de påhittade. | 2 | 2 | Formen är densamma som i dag. `--prova` läser utan att skriva och körs först, när tjänsten finns. |

S är sannolikhet och P påverkan, 1 till 5 (skattning).

**Avsiktliga skillnader mot den gamla koden:**

- Saknad inställning ger 503 på bordets väg, förut 404. Ett fel i driften ska synas som ett.
- Bordets id är ett UUID, och alla frågetillägg är borta.
- Huvudena och miljönamnen är nya på båda sidor. Ingen övergång behövs, eftersom ingen av sidorna är i bruk.
- Den gamla koden stoppade webbens produktionsbygge när inställningen saknades. Kanalen startar i stället, loggar en rad och svarar 503 på bordets väg. Spärren i bygget kommer i etapp 5.
- Besökarens nätadress skickas inte vidare i `x-forwarded-for`. Registreringen sker nu i webben.

**Till ledaren:**

- `verktyg/LAS-MIG.md` behöver en rad: texten står i `rattning.json`. Filen ingår inte i uppdraget.
- `@types/ws` är alternativet till `ws.d.ts`. Spelservern kommer att använda fler delar av `ws`, så frågan kommer tillbaka i del D.
- `signera` och `provaIngress` tar också bort `x-vercel-*`, där en inloggning till molnet kan ligga. Beskrivningen i `dorrar.md` behöver samma tillägg; typerna är oförändrade. `x-real-ip` tas inte bort.
- Till etapp 5: webbens produktionsbygge ska stanna när `VERCEL_ENV` är `production` och inställningen saknas. Webben ska också välja ut sina egna kakor innan den använder `signera`, för hela kakan skickas vidare.
- Till del D: kanalen har inget tak för antalet meddelanden, så spelservern behöver ett per anslutning. Den behöver också `allowSynchronousEvents: false` och `autoPong: false` med ett tak för ping.
- Tjänsten på Render ska heta exakt `spelserver` och vara en `web_service`. Annars nekas utrullningen.
- `signeradVag` släpper bara in skobeviset med `?sko=<uuid>`. Vill del D visa bordets senaste sko utan id behövs en rad till i `vagar.ts`.
- De tre miljövariablerna i Vercel, tjänsten på Render och dess variabler kräver ägarens ja. Utan dem svarar kanalen 503 på bordets väg och 200 på hälsofrågan, så PR:en kan mergas före.

**Lämnas till den senare körningen av steg 7:** spelservern, kontraktets urvalsfunktioner, tillträdet, avbilden, CI-jobbet `spelserver`, `prov/hand` och typen för stängningens skäl (`utloggad`, `spelet_stangt`, `spelaren_stangd`, `nekad`). Bryggan skickar skälen vidare som de är.

**Lämnas till etapp 5:** `platformRoute`, bordssidan, webbläsarens klient och `ytor/webb` som signerar kommandon. **Etapp 6:** utrullning av dealerworkern. **Etapp 7:** de gamla tjänsterna och variablerna.

Målbildens avsnitt om träd, gränser och drift står i [MALBILD.md](../../MALBILD.md).
