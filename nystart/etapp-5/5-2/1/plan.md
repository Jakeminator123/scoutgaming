# 5.2 PR 1: ett kommando startar hela spelet

**Slutsats:** `node prov/klick/start.ts` startar också spelservern och realtidskanalen, bakom samma adress som webben. Allt ligger i `prov/klick`. Ingen kod i `tjanster/`, `ytor/` eller `grund/` ändras. Två delar, omkring 500 rader med prov (skattat).

**Så hänger det ihop**

| Väg | Går | Port utan `--port` | Med `--port N` |
|---|---|---|---|
| Allt | Besökaren → fördelaren | 4440–4444 | N |
| `/` | fördelaren → webben → studion | 4445–4449, 4450–4454 | N+1, N+2 |
| `POST /api/shared-room/<bord>/command` | fördelaren → webben, som signerar → spelservern | 4455–4459 | N+3 |
| `/shared-room/<bord>` | fördelaren → kanalen, som signerar → spelservern | 4460–4464 | N+4 |

- **Spelservern** är en egen process: den riktiga `tjanster/spelserver/start.ts`, oförändrad. Windows har ingen `SIGTERM` utifrån. Därför laddas `stoppa.ts` först, med `--import`: när kanalen till startprogrammet bryts får processen `SIGTERM` inifrån och stänger i ordning. Det gäller också när startprogrammet dödas.
- **Kanalen** körs i startprogrammet genom dörren `skapaRealtidskanal`, bara på 127.0.0.1.
- **Samma fyra värden till alla tre:** `INGRESS_LAGE=lokalt`, `PUBLIK_ADRESS=http://localhost:<port>`, `SPELSERVER_ADRESS=http://127.0.0.1:<port>` och en hemlighet som slumpas vid varje start och aldrig skrivs ut. Spelservern och kanalen får aldrig `NODE_ENV=production`.
- **Ordning:** databasen, fördelaren, studion, spelservern (väntar tills hälsan säger `klar`), kanalen, webben, dealerworkern. Stängs i omvänd ordning, så att spelservern är borta före databasen.
- **Utan `spelserver` i `oppnaWebben`** startas varken den eller kanalen, som i dag. Tre prov som finns bygger på det.

## 1. Innehåll

| Fil i `prov/klick/` | Vad | Del |
|---|---|---|
| `startprogram/fordelare.ts` | `skapaUppgradering`: skickar en WebSocket till tjänsten i samma regel, åt båda hållen | vidare |
| `startprogram/fordelare.test.ts` | Dess prov | vidare |
| `provsida.ts` | `taPort` tar emot uppgraderingar när den får en funktion för det | vidare |
| `startprogram/spelservern.ts`, `.test.ts` | Nya. Spelserverns miljö och process, och `ingressmiljo` | spelet |
| `startprogram/stoppa.ts` | Ny. Bruten kanal blir `SIGTERM` | spelet |
| `startprogram/kanalen.ts`, `.test.ts` | Nya. Kanalen på 127.0.0.1 | spelet |
| `startprogram/klar.ts` | Ny. `vantaPaKlar` flyttas hit ur `start.ts`, och `ledigPort` | spelet |
| `startprogram/databasen.ts`, `.test.ts` | `lasBesked` läser rollen `spelserver`. `startaProcess` kan ladda en fil först | spelet |
| `startprogram/webben.ts`, `.test.ts` | Webben får de fyra värdena. `INGRESS_LAGE` in i `TOMMA` | spelet |
| `startprogram/typer.ts`, `flaggor.ts` | Typerna. Högsta port blir 65531, eftersom fyra till används | spelet |
| `start.ts`, `start.test.ts` | Kopplar ihop allt. Dör spelservern stängs allt | spelet |
| `startat/sidan/spelet.ts` | Ny hjälp: ett handslag, en anslutning och bordets id | spelet |
| `startat/sidan/start.test.ts` | Tre fall till, och det sista fallet räknar också spelservern och kanalen | spelet |
| `LAS-MIG.md`, `package.json`, rotens `package-lock.json` | Se avsnitt 5 | spelet |

**Lämnas till senare:** bordssidan och dess klickprov (PR 3), demospelet (PR 2b), en hel hand (`prov/hand`, PR 4a), spärren i produktionsbygget (PR 4a).

## 2. Det ägaren ser

Inget nytt på skärmen. För den som bygger nästa leverans, från repots rot:

```
npm ci
node prov/klick/start.ts --med-spel --port 4720
```

| Adress | Svar |
|---|---|
| `http://localhost:4720/shared-room/halsa` | `lever: true`. I dag 503 |
| `http://127.0.0.1:4723/halsa` | Spelserverns hälsa, `klar: true` |
| `ws://localhost:4720/shared-room/<bord>` | Bordets ramar, med en inloggad spelares kaka |
| `POST http://localhost:4720/api/shared-room/<bord>/command` | Spelserverns svar |

I ett prov: `startaAllt({ medSpel: true })` ur `start.ts`. Öppna alltid `localhost`, aldrig `127.0.0.1`: ursprunget prövas.

## 3. Dörrar

Paketets dörr (`exports`) är oförändrad. Inom `prov/klick`:

```ts
// startprogram/fordelare.ts. borjan är det som kom med handslaget. stang bryter alla öppna och nekar nya.
export type Uppgradering = { ta(fraga: IncomingMessage, uttag: Duplex, borjan: Buffer): void; stang(): void };
export function skapaUppgradering(regler: readonly Regel[], portar: ReadonlyMap<string, number>): Uppgradering;

// provsida.ts: ett fjärde argument, som får saknas
export function taPort(svara, varder, portar?, uppgradera?: Uppgradering['ta']): Promise<{ port; lyssnar; stang }>;

// startprogram/typer.ts
export type Databas = { /* som förut */ spelserver: string };
export type Koppling = { publik: string; spelserver: string; hemlighet: string };          // skrivs aldrig ut
export type Spelserver = { adress: string; mapp: string; slut: Promise<void>; stang(): Promise<void> };
export type Kanal = { port: number; stang(): Promise<void> };
export type Startat = { /* som förut */ spelserver: Spelserver; kanal: Kanal };

// startprogram/spelservern.ts, kanalen.ts och klar.ts
export function ingressmiljo(k: Koppling): Record<'INGRESS_LAGE' | 'PUBLIK_ADRESS' | 'SPELSERVER_ADRESS' | 'INGRESS_HEMLIGHET', string>;
export function spelservermiljo(val: { koppling: Koppling; databas: string; cafil: string }, fran?: NodeJS.ProcessEnv): Record<string, string>;
export function startaSpelservern(val: { koppling: Koppling; databas: string; ca: string }): Promise<Spelserver>;
export function startaKanalen(koppling: Koppling, portar?: readonly number[]): Promise<Kanal>;
export function ledigPort(portar: readonly number[]): Promise<number>;
export function vantaPaKlar(halsa: string, avbrott: AbortSignal, vem: string): Promise<void>;
```

`spelservermiljo` tar `PORT` ur `koppling.spelserver`, så att de aldrig skiljer sig.

## 4. Proven

Inga flyttas ur de gamla repona (0 fall). Nya, omkring 12 fall. **S** = ska ses falla en gång.

| Prov | Visar |
|---|---|
| **S** Fördelaren, 101 | Bitarna går oförändrade åt båda hållen, också de som kom med handslaget. `host`, `origin`, `cookie` och `sec-websocket-*` är orörda. Påhittade `x-forwarded-*` och `x-vercel-*` stannar |
| Fördelaren, nej | Tjänstens 401 med kropp kommer fram. Tjänst som inte är startad ger 503, en som inte svarar 502 |
| **S** Fördelaren, slut | Stänger en sida stängs den andra. `stang` bryter en öppen anslutning, och servern hinner stänga |
| Miljöerna | Spelservern får exakt sina variabler, aldrig `NODE_ENV` eller något ärvt. Studion får aldrig hemligheten. Webben har `INGRESS_LAGE` tom i bygget |
| Databasens besked | Fel roll eller en värd på nätet för `spelserver` nekas |
| **S** Spelservern som inte startar | En databasadress med fel roll: felet kommer direkt, säger aldrig adressen, och mappen är borta. Kräver ingen databas |
| Kanalen | Hälsan svarar, bara 127.0.0.1 lyssnar, och porten är ledig efter `stang` |
| **S** Startat, utan inloggning | Spelserverns hälsa är `klar`. Osignerat direkt till spelservern: 421. Kommando genom webben: 401 `ej_inloggad`, och 403 från fel ursprung. Anslutning: 401 utan kaka och med en ogiltig, 403 från fel ursprung |
| **S** Startat, inloggad spelare hos Provbolaget | 101 och en första ram med bordets id. Ett kommando med fel form får spelserverns nej, inte 401. Ett bord hos ett annat bolag: 101 och sedan 1008 `nekad`. Hälsan är fortfarande `klar` efter utläggningen |
| Startat, en upptagen port | `oppnaWebben` med spelserverns port upptagen kastar, och det som hann starta går att stänga |
| **S** Startat, slutet | Efter `stang()` är också spelservern, dess mapp och kanalens port borta |

- Proven mot allt startat är fall i `start.test.ts`, före det sista. En egen fil hade byggt webben två gånger samtidigt. CI-jobben `klick-sidan` kör dem utan ändring.
- Klienten är Nodes egen `WebSocket`, som tar `headers` med kaka och ursprung (provat i Node 24). Ett nej läses med `http.request`.
- Jämför aldrig hela hälsan. `main` har redan fått fält som arbetskopian saknar. Läs `klar`.

## 5. Beroenden

- **Inga nya yttre.** `granser.json` ändras inte: `prov/` ligger utanför lagren.
- **Ett inom repot:** `@scout/tjanster-realtidskanal` sist bland `devDependencies` i `prov/klick/package.json`, och samma rad i `package-lock.json`. Spelservern startas som en fil och behöver inget beroende. Lägg aldrig till `@scout/prov-databas`: då flyttas alla prov härifrån.

## 6. Delarna

| Del | Skriver i | Rader (skattat) |
|---|---|---:|
| `vidare` | `fordelare.ts`, `fordelare.test.ts`, `provsida.ts` | 160 |
| `spelet` | Resten i tabellen i avsnitt 1 | 340 |

`vidare` skriver signaturerna i avsnitt 3 först av allt. `spelet` börjar med sina egna filer och kör proven mot allt startat när `vidare` är klar.

**Risker**

| Risk | Motmedel |
|---|---|
| Webben skickar bara vidare rätt i `next dev`. Det färdiga bygget är inte provat än | `spelet` provar 401 genom webben innan resten av proven skrivs |
| Fixturens bord är från 2030, och spelserverns klocka går på riktig tid | Hälsan prövas efter utläggningen. Faller den: rätta i `spelen.ts`, aldrig i spelservern |
| Klickjobbet har tak på 4 minuter | Ingen ny databasstart och inget nytt bygge i proven. Tiden skrivs i kvittot |

## Till ledaren

- `main` har gått vidare med två PR:er sedan arbetskopian togs. De rör `tjanster/spelserver/start.ts` och `package-lock.json`. Ta in `main` före PR:en och kör `start.test.ts` igen.
- Demospelet (PR 2b) skriver också i `prov/klick`. Trolig krock: `package.json`, `package-lock.json` och `LAS-MIG.md`. Våra rader läggs sist.
- PR 3 behöver pröva att säkerhetsregeln släpper `ws://localhost` i Chrome. Proven här går inte genom en sida.
