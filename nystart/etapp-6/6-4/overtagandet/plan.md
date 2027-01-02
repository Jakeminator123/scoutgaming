# overtagandet: scoutgaming äger riggen och rörelserna

Ägaren har bestämt att riggen och rörelserna ägs här efter intaget av `scoutgaming-2`. Låsningen av de intagna filerna tas bort. Ingen funktion i `innehall/rigg` ger ett annat tal efter den här PR:en.

## Filer

| Fil | Vad |
|---|---|
| `innehall/rigg/ta-in.ts`, `regler.ts`, `prov/ta-in.test.ts`, `prov/spegel.test.ts` | Stryks |
| `innehall/rigg/figur/*.ts`, `glb.ts` | Raden «Speglad ur games …» stryks. Inget annat |
| `innehall/rigg/figur/kvitto.ts` | Bara `fran`, som ursprung. Fillistan stryks |
| `innehall/rigg/prov/gor-facit.ts` | Räknar facit ur vår egen kod och kör inget ur games |
| `innehall/rigg/prov/kodversioner.ts`, `kodversion.test.ts` | Nya: facits avtryck per kodversion, och provet som binder dem |
| `innehall/rigg/prov/facit.test.ts`, `bordet.test.ts`, `handprov.test.ts`, `facit.ts` | Följer med. Talen i facit är desamma |
| `innehall/rigg/baka.ts`, `format.ts`, `figur/bordet.ts` | Bara kommentarer |
| `innehall/rigg/package.json`, `package-lock.json` | `typescript` behövs inte längre där |
| `innehall/rorelser/ta-in.ts`, `paket/format.ts`, `paket/las.ts`, `prov/ta-in.test.ts` | En mening och två kommentarer nämnde provet som stryks |
| `LAS-MIG.md` i båda mapparna, `nystart/inforandet/PLAN.md`, `KARTA.md` | Vem som äger vad, och hur man ändrar riggen |

## Dörrar

`exports` och `granser.json` är oförändrade. Inne i riggens prov:

```ts
// prov/gor-facit.ts
export function raknaLage(lage: Lagesnamn): Promise<Facit[Lagesnamn]>;
export const facitavtryck: (facit: Facit) => string;
// prov/kodversioner.ts
export const KODVERSIONER: Readonly<Record<string, string>>; // kodversion → facits avtryck
```

## Val

- **Kodversionens rad bär hela versionen, inte bara siffran.** Då faller provet också om ursprunget byts.
- **Provet läser versionen som bakningen skriver,** genom `skapaBakare`, så `KODVERSION` behöver inte släppas ut.
- **Hela `spegel.test.ts` stryks,** också provet att listans `gamesCommit` är riggens. Ett nytt paket har en annan commit, och riggens ursprung ändras aldrig.
- **Jämförelsen av `bordet.ts` med games stryks.** Bordets tal prövas fortfarande mot `innehall/bord`.

## Prov

1. Facit räknat ur vår kod är exakt dagens facit, tal för tal, innan generatorn byts.
2. Ett ändrat facit under samma kodversion faller. Höjd siffra och ny rad gör det grönt igen.
3. En höjd siffra utan rad, ett annat ursprung eller en siffra som inte stiger faller.
4. Alla prov på hur riggen beter sig står kvar.

## Lämnas

Pythonkedjan förblir speglad. Bordets och rörelsernas intagskommandon, listan och `granser.json` är orörda. Hand 3 och 4 i spelet hör till `5.1-5c`.
