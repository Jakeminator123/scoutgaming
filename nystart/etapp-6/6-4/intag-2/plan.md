# intag-2: riggen och rörelselistan ur games-taggen `scoutgaming-2`

Andra leveransen i intaget. Riggens styrkod, facit, rörelselistan och båda kvittona går in i samma PR, enligt [intagets regel](../../../inforandet/PLAN.md). De speglade filerna, listan, facit och kvittona är skrivna av kommandona. Inget laddas upp, och ingen docka görs.

## Filer

| Fil | Vad |
|---|---|
| `innehall/rigg/regler.ts` | Sex nya filer i games: nacke, markerfack, högerfingrar, vänsterfingrar, insamling och fingerplats |
| `innehall/rigg/figur/bordet.ts` | `MARKEN`, `MARKERBRICKA` och `fackMitt`, som den nya styrkoden läser |
| `innehall/rigg/figur/`, `glb.ts`, `handprofiler.json`, `figur/kvitto.ts` | Skrivet av `innehall/rigg/ta-in.ts` |
| `innehall/rigg/prov/gor-facit.ts` | Jämför varje tal i `bordet.ts` med games, och ett läge till: handprofilen m1 |
| `innehall/rigg/prov/facit.ts` | Skrivet av `gor-facit.ts` |
| `innehall/rorelser/paket/lista.json`, `kvitto.ts` | Skrivet av `innehall/rorelser/ta-in.ts` |
| `innehall/rigg/prov/spegel.test.ts`, `bordet.test.ts`, `facit.test.ts` | Proven nedan |
| `innehall/dockor/prov/egen.test.ts`, studions `saknas.test.ts`, `prov/klick/startat/studion/kartan.ts` | Rättas för den nya listan |
| `dagens-lista.test.ts` i `innehall/rorelser/prov` och `innehall/rorelsescheman/prov` | Stryks. De gällde bara den förra listan, och säger själva att de ska bort när den byts |
| `LAS-MIG.md` i båda mapparna, `innehall/rorelser/format.ts` (en kommentar), `nystart/inforandet/PLAN.md` (en rad) | Följer koden |

## Dörrar

`exports` och `granser.json` är oförändrade. Inne i riggen:

```ts
// figur/bordet.ts
export const MARKEN: { radie: number; hojd: number };
export const MARKERBRICKA: { x: number; z: number; bredd: number; djup: number; vagg: number; antal: number };
export const fackMitt: (nr: number) => number;
// prov/gor-facit.ts
export const LAGEN = ['docka', 'person', 'grundperson', 'm1'] as const;
export const bordetsTal: () => object;
```

## Val

- **Läget m1 har egna poser.** I de tio poser som fanns står händerna exakt som med den naturliga profilen, så ett fel i den nya fingerkoden hade inte synts. Tio poser där den slår till är med i stället, och tre fingrar till mäts.
- **Kartans klickprov** får sin mening om de andra händerna med filtret *Upp till nivå 1*, och sitt hål i *Vänta vid skon*. Hand 3 har inget hål kvar i given.

## Prov

1. Facit: fyra lägen inom 0,01 mm från games. Läget m1 faller när en av handprofilens egna kodvägar i `figure-model.ts` eller `insamling.ts` stängs av. Två finjusteringar av fingertopparna i `hogerfingrar.ts` når det inte, för provdockans hud är för enkel.
2. `gor-facit.ts` stannar när markern, brickan eller ett fack skiljer från games, och ett prov kräver att varje tal i `bordet.ts` är med i jämförelsen.
3. Säger listans kvitto en commit i games är den riggens.
4. Basdockans avtryck är det nya. Den har ingen nod ovanför skelettet, så regeln i provet står kvar.
5. Det som krävs för att lägga ut är detsamma med den gamla och den nya listan.

## Lämnas

Hand 3 och 4 i spelet och studion (`5.1-5c`), källhanden i databasen, Pythonkedjans spegel, dockans höjd och uppladdningen.
