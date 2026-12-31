# Realtidskanalen

Bordets öppna anslutning mellan webbläsaren och spelservern. Den körs på Vercel under `/shared-room/`. Webbläsaren får 101 först efter spelserverns 101, för det är spelservern som prövar sessionen.

| Kommando i den här mappen | Gör |
|---|---|
| `node start.ts` | Startar kanalen |
| `npm run bygg` | Buntar `start.ts` till `dist/start.js` med esbuild |
| `node verktyg/prov.ts tjanster/realtidskanal` i roten | Kör kanalens prov |

| Fil | Innehåll |
|---|---|
| `start.ts` | Processen. Läser miljön, anropar `listen` utan villkor och stänger kanalen vid `SIGTERM` |
| `kanal.ts` | Dörren `@scout/tjanster-realtidskanal`: `skapaRealtidskanal`. Hälsofrågan, bordets väg och 404 |
| `handslag.ts` | Prövar webbläsarens anslutning och öppnar den mot spelservern |
| `brygga.ts` | Bryggan mellan de två anslutningarna, och dess tak |
| `ws.d.ts` | Typer för det kanalen använder av `ws`, som inte har egna. Lägg till en medlem när koden behöver den, och kör `npx tsc --skipLibCheck false` i roten: `npm run typer` prövar inte filen, och ett felstavat typnamn blir tyst `any` |

## Miljön

| Variabel | Vad |
|---|---|
| `PORT` | Porten, annars 3000 |
| `VERCEL_GIT_COMMIT_SHA` | Commiten i hälsosvaret, annars `null` |
| `PUBLIK_ADRESS`, `SPELSERVER_ADRESS`, `INGRESS_HEMLIGHET` | Se [ingressen](../../grund/ingress/LAS-MIG.md) |
| `INGRESS_LAGE` | `lokalt` när spelservern går på samma dator, se [ingressen](../../grund/ingress/LAS-MIG.md). Sätts aldrig i molnet: där stänger det bordets väg |

Saknas adresserna och hemligheten svarar bordets väg 503 och hälsofrågan 200. Är någon av dem fel gäller samma sak. Loggen får i båda fallen en rad vid start som börjar med `Bordets väg är stängd`. Den säger variabelns namn men aldrig värdet.

## Vanliga anrop

| Väg | Svar |
|---|---|
| `GET` och `HEAD /shared-room/halsa` | 200 `{"lever":true,"commit":"<sha>"}` |
| `/shared-room/<uuid>` | 426, eller 503 när inställningen saknas eller kanalen stänger |
| Allt annat | 404 |

## Handslaget

Kraven prövas i den här ordningen. Spelservern kontaktas först i det sjunde.

| # | Krav | Annars |
|---:|---|---|
| 1 | Vägen är exakt `/shared-room/<uuid>`. Ingressens `bordUrVag` avgör | 404 |
| 2 | Inställningen finns och kanalen stänger inte | 503 |
| 3 | Metoden är `GET` | 400 |
| 4 | Inget skyddat huvud står två gånger, och högst 1 038 byte följer med anropet | 403 |
| 5 | `upgrade` är `websocket` (annars 426), `host` och `origin` är den publika adressen, och varken `authorization`, `x-worker-id` eller `sec-websocket-protocol` finns | 403 |
| 6 | Kakan är 1 till 16 384 tecken | 401 |
| 7 | Spelservern svarar 101 inom 10 sekunder | Spelserverns 400, 401, 403, 409, 429, 503 eller 504, annars 502 |
| 8 | Huvudet `x-scout-anslutning` på spelserverns 101 är helt och står högst en gång, och inget underprotokoll är valt | 502 |

Uppströms går bara `cookie`, `origin` och de fyra huvudena ur ingressens `signera`. Tillbaka till webbläsaren går bara `x-scout-anslutning`.

## Bryggan

| Händelse | Kod |
|---|---|
| Den första stängningen gäller, och dess kod och skäl går vidare till andra sidan | den första |
| Spelservern försvann utan stängningsram | 1012 |
| Koden får inte skickas vidare | 1011 |
| Mer än 256 kB väntar åt något håll, eller mer än 256 ramar före webbläsarens 101 | 1013 |
| 590 sekunder har gått. Vercel kapar vid 600 | 1001 |
| Webbläsaren skickar mer än 25 ping på 25 sekunder. En sida kan inte skicka ping, så det är aldrig en vanlig spelare | 1008 |
| En sida har inte svarat på bryggans ping när nästa ska gå, alltså inom 25 sekunder | 1011 |
| Skrivfel, kanalen stänger, eller webbläsaren kopplades inte in på 10 sekunder | 1011 |
| En ram är större än 256 kB från spelservern eller 1 kB från webbläsaren | 1009 till den som skickade, 1011 till den andra |

- En kod som kanalen väljer själv har skälet `Transport closed`. Det får också ett skäl som är över 123 byte eller inte är giltig UTF-8.
- Båda sidor pingas var 25:e sekund, och svaret räknas för varje sida för sig. En telefon som tappar nätet stänger inte själv. Utan vakten svarar bryggan på spelserverns ping i dess ställe, och spelaren står som närvarande tills livstiden är slut.
- Den tysta sidan ger 1011 åt båda håll, samma kod som spelservern själv har för ett uteblivet svar. 1012 säger att spelservern har startat om, och det vet bryggan inte. Klienten ansluter igen efter 1011.
- Den som inte svarar på stängningen på 2 sekunder bryts.
- Svaren på motpartens ping räknas in i de 256 kB. Annars fyller en motpart som inte läser minnet. `ws` svarar själv på spelserverns ping, och bryggan på webbläsarens.
- `ws` lämnar över högst en ram från varje webbläsare per varv (`allowSynchronousEvents: false`). Annars låser en enda webbläsare med många små ramar processen, och därmed alla bord.
- Kanalen har inget tak för hur många meddelanden en webbläsare skickar. De går vidare, så det taket hör till spelservern.
- `server.close()` stänger alla bryggor med 1011. Det körs vid `SIGTERM`, som Vercel skickar en halv sekund före stoppet.

## Det mappen aldrig gör

- Den läser bara `@scout/grund-ingress`: aldrig databasen, spelet eller innehållet.
- Den tolkar inte ramarna, prövar inte sessionen och skickar aldrig om ett meddelande.
- Den tolkar inte vägen själv.

## Proven

- `prov/hjalp.ts` har en låtsad spelserver, en låtsad anslutning och nekade försök. `lasIngress` nekar den egna datorn, så provet skickar in en `WebSocket` som byter spelserverns adress mot den lokala porten.
- `prov/lokalt.test.ts` går utan den utbytta `WebSocket`. Med `INGRESS_LAGE=lokalt` ansluter kanalen själv till en spelserver på samma dator.
- `prov/bunt.test.ts` kör kommandot `bygg` ur `package.json`, med `prov/buntprov.ts` som ingång. Den buntade `start.ts` startas av jobbet `bygg` i CI. Byter ingången eller `--outfile` form ska provet ändras också.

## Vercel

- Ingången i [vercel.json](../../vercel.json) är `start.ts`, inte den buntade filen. Vercel letar efter ingången före bygget, och `dist/start.js` finns inte då. Vercel gör själv om `start.ts` och paketen den importerar till JavaScript.
- Vercel packar kanalen först när alla tjänster är byggda, och läser då `ws` och ingressen ur `node_modules` i roten. Därför har båda tjänsterna samma `installCommand`, se [webben](../../ytor/webb/LAS-MIG.md).
- Vercel fångar anropet till `listen`. Därför ska servern starta så fort filen läses in, utan villkor.
- `bygg` lägger en rad med `createRequire` först i den buntade filen. Utan den faller `ws` vid start.
- **Reservväg för ingången.** Klarar Vercel inte `start.ts`, lägg till `ingang.ts` med de tre raderna nedan och peka `entrypoint` och `functions` dit. Då körs den buntade filen.
- Reservvägen för installationen står i [webbens LAS-MIG](../../ytor/webb/LAS-MIG.md).

```ts
// oxlint-disable-next-line typescript/ban-ts-comment -- filen finns bara efter bygget, så @ts-expect-error fungerar inte
// @ts-ignore
import './dist/start.js';
```
