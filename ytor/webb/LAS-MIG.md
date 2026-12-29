# Webben

Spelarens, bolagets och chefens sidor. Stommen har en enda sida, som säger att Scout Gaming byggs om. Sidan är stängd för sökmotorer tills lobbyn finns (`robots` i `app/layout.tsx`).

| Kommando i den här mappen | Gör |
|---|---|
| `npm run dev` | Startar sidan lokalt |
| `npm run typer` | Typkontroll; behöver inget bygge först |
| `npm run bygg` | Bygger sidan med Turbopack |

- Säkerhetsrubrikerna står i `next.config.ts`. En sida med knappar eller formulär ska dessutom neka att visas i en ram på en annan sajt (`frame-ancestors 'self'`). Lägg till den rubriken med den första sådana sidan.
- `@tailwindcss/postcss` är inlagt men används inte än. Det slås på med stilfilen i [utseendet](../../visning/utseende/LAS-MIG.md), och de två ska ha samma version av Tailwind.
- `next build` kan skriva i `tsconfig.json` om något som Next kräver saknas. Checka in ändringen i så fall.

## Vercel

[vercel.json](../../vercel.json) i roten har två tjänster: webben och [realtidskanalen](../../tjanster/realtidskanal/LAS-MIG.md). Bara `main` byggs. Först väljs `/shared-room/`, och allt annat går till webben.

Vercel kör installationen i tjänstens mapp, medan låsfilen ligger i roten. npm letar sig upp till roten och installerar då bara tjänstens egna paket. Webben behöver också rotens TypeScript, därav `--include-workspace-root`.

**Reservväg.** Hittar installationen inte låsfilen, byt båda tjänsternas `installCommand` till:

```text
cd ../.. && npm ci --ignore-scripts
```
