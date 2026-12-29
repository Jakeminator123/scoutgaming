# Realtidskanalen

Bordets öppna anslutning mellan webbläsaren och spelservern. Den körs på Vercel under `/shared-room/`. Stommen svarar bara på hälsofrågan, och allt annat får 404.

`GET /shared-room/halsa` svarar `{"lever":true,"commit":"<sha>"}`. `commit` är `null` när `VERCEL_GIT_COMMIT_SHA` saknas i miljön. Porten läses ur `PORT` och är annars 3000.

| Kommando i den här mappen | Gör |
|---|---|
| `node start.ts` | Startar kanalen |
| `npm run bygg` | Buntar `start.ts` till `dist/start.js` med esbuild |
| `node --test prov/start.test.ts` | Startar kanalen på en ledig port och frågar hälsoadressen |

## Vercel

- Ingången i [vercel.json](../../vercel.json) är `start.ts`, inte den buntade filen. Vercel letar efter ingången före bygget, och `dist/start.js` finns inte då. Vercel gör själv om `start.ts` och paketen den importerar till JavaScript.
- Vercel fångar anropet till `listen`. Därför ska servern starta så fort filen läses in, utan villkor.
- **Reservväg för ingången.** Klarar Vercel inte `start.ts`, lägg till `ingang.ts` med de tre raderna nedan och peka `entrypoint` och `functions` dit. Då körs den buntade filen.
- Reservvägen för installationen står i [webbens LAS-MIG](../../ytor/webb/LAS-MIG.md).

```ts
// oxlint-disable-next-line typescript/ban-ts-comment -- filen finns bara efter bygget, så @ts-expect-error fungerar inte
// @ts-ignore
import './dist/start.js';
```
