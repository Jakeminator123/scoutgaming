# Webben

Spelarens, bolagets och chefens sidor. Än finns entrén, `/`, *Sidan finns inte* och förhandsvisningen, `/visning`. På entrén är Spela och Logga in avstängda och märkta *Kommer* tills sidorna finns: ta då bort `kommer` på knappen i `app/page.tsx` och ändra raden under den. Webben är stängd för sökmotorer tills lobbyn finns (`robots` i `app/layout.tsx`).

| Mapp | Innehåll |
|---|---|
| `app/` | Sidorna. De ritar bara |
| `delar/` | Det som flera sidor i webben ritar. `bordsbild.tsx` är spelbordet som bild, `scenbild.tsx` en scen med dealer, bord och bakgrund |
| `texter/` | Orden på sidorna, en fil per sida |
| `prov/` | `texter.test.ts` läser alla textfiler och fäller tekniska ord. `byggd-css.ts` körs i bygget |

Knappar, sidhuvud, färger och typsnitt kommer från [utseendet](../../visning/utseende/LAS-MIG.md).

## Förhandsvisningen

`/visning` visar hur sidorna ska se ut, innan de finns på riktigt: rollvalet, chefens översikt, bolagets *Nytt spel* och studions fem steg. Allt är påhittat och ligger i `texter/visning/exempel.ts`. Bandet i `app/visning/layout.tsx` säger det på varje sida.

- **En regel:** en scen är dealer, bord och bakgrund ihop, med namn och bild. Delarna väljs bara i studions *Grå studio*. Bolaget väljer en färdig scen, och har bara fyra val: scen, namn, språk och gräns. Scenen och bolaget följer med i adressen från steg 4 till *Nytt spel* (`app/visning/scen.ts`).
- Visningen läser aldrig `grund`, anropar inte nätet och sparar inget. `app/visning/prov/visning.test.ts` fäller det.
- **Den PR som bygger en riktig sida stryker sitt exempel här**, med text och prov. Med den sista går också `app/visning/`, `texter/visning/` och länken på entrén.

## Kommandon

| Kommando i den här mappen | Gör |
|---|---|
| `npm run dev` | Startar sidan lokalt |
| `npm run typer` | Typkontroll; behöver inget bygge först |
| `npm run bygg` | Bygger sidan med Turbopack och prövar att utseendets klasser kom med |

- Säkerhetsrubrikerna står i `next.config.ts` och gäller alla sidor. `frame-ancestors 'self'` hindrar en annan sajt från att visa våra sidor i en ram och lura någon att trycka på knapparna.
- Tailwind slås på i `postcss.config.json`. Stilfilen ligger i utseendet och läses i `app/layout.tsx`. `@tailwindcss/postcss` här och `tailwindcss` där ska ha samma version.
- `next build` kan skriva i `tsconfig.json` om något som Next kräver saknas. Checka in ändringen i så fall.

## Vercel

[vercel.json](../../vercel.json) i roten har två tjänster: webben och [realtidskanalen](../../tjanster/realtidskanal/LAS-MIG.md). Bara `main` byggs. Först väljs `/shared-room/`, och allt annat går till webben.

Vercel kör installationen i tjänstens mapp, medan låsfilen ligger i roten. npm letar sig upp till roten. Webben behöver också rotens TypeScript, därav `--include-workspace-root`.

**Båda tjänsterna har samma `installCommand`, med båda paketens namn efter `--workspace`.** Tjänsterna byggs efter varandra i samma kopia och delar `node_modules` i roten, och `npm ci` tömmer den mappen. Installerar den sista tjänsten bara sitt eget försvinner den förstas paket innan Vercel packar den. Felet kommer efter bygget och ser ut så här: `ENOENT ... node_modules/@scout/grund-ingress`. En ny tjänst läggs till i kommandot på alla tjänster.

**Reservväg.** Hittar installationen inte låsfilen, byt båda tjänsternas `installCommand` till:

```text
cd ../.. && npm ci --ignore-scripts
```
