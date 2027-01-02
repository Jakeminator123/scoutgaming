# 6.7-1-dorrar: jobbet som bygger en docka av en färdig yta

**Slutsats:** jobbet `bygg-docka` med fyra steg och en sparad fil per steg, omtag som inte gör om det som är sparat, och munnens förval ur det privata lagret. Omkring 1 400 rader med prov. Ingen databasfil, inget nytt beroende, ingen rad i `granser.json`, ingen rutt och ingen skärm.

## Filer

| Fil | Gör |
|---|---|
| `grund/jobb/typer.ts`, `jobbtyper.ts`, `koder.ts` | Typen `bygg-docka` (30 minuter, annars som de andra byggena) och ordet `bygge` i mål |
| `innehall/dockor/byggjobb.ts` (ny) | Uppgiften, målet, svaren, förloppet och var ett försök börjar. Ren |
| `innehall/dockor/byggformat.ts` | Två nya slag av fil i bygget: `docka` och `prov`, det som jobbet sparar före versionen |
| `tjanster/dealerworker/jobb/dockbygge.ts` (ny) | Jobbet. Kedjan, förvalen, verktygen och spåren är utbytbara |
| `tjanster/dealerworker/jobb/munnens-forval.ts` (ny) | Förvalens rad ur avtrycket, och hämtningen till jobbets mapp |
| `tjanster/dealerworker/jobb/lagg-in-forval.ts` (ny) | Kommandot med två former, som `startinnehall.ts` |
| `tjanster/dealerworker/utanfor-git.ts` (ny), `python/ta-in.ts` | Spärren mot en plats i Git, genom länkar. Flyttad ur `ta-in.ts`, så att båda kommandona har samma |
| `jobb/filer.ts`, `jobb/dockversion.ts` | `hamtaTill`, och `Knyt`: raden som säger vems en fil är skrivs ihop med filens egen |
| `jobb/startinnehall.ts`, `jobb/ta-emot-docka.ts` | Bara `export` på det som används igen |
| `jobb/index.ts`, `typer.ts` | En rad, och undantaget i kommentaren |
| `LAS-MIG.md` i de tre mapparna | Jobbet, förvalen, kommandot och mätningen |

## Dörrar

```ts
// @scout/innehall-dockor/byggjobb
type Byggjobb = { bygge: string; steg: Byggsteg };            // kropp = från början
lasByggjobb(payload: unknown): Byggjobb | null;
byggmal(val: { dealer: string; bygge: string }): string;      // dealer/<id>/bygge/<id>
const BYGGSVAR; type Byggsvar;  // klar, olaslig, for-tung, ror-sig-inte, ytan-duger-inte, steget-gick-inte, forval-saknas, verktyg-saknas
type Byggforlopp = 'hamtar' | Byggsteg | Byggsvar;            // talen: klara och alla
valjByggstart(filer: readonly Byggfil[], jobb: { id: string; steg: Byggsteg }): Byggfil | null;  // null = från ytan

// tjanster/dealerworker, inom mappen
skapaByggDocka(kallor?: { kedja?; forval?; verktyg?; oppna? }): Jobbkod;
```

## Avgöranden

1. **Entydigt hela vägen.** Ett nytt jobb fortsätter på ett steg bara när bygget har precis en yta och varje steg fram till dit har precis en fil. Har kroppen två filer kan en ensam mun höra till den gamla ytan.
2. **Dog ett program inne i steget** (Blender tog slut på minne eller tid) säger Python ändå slutkod 1. Det läses i stegets logg och ger omtag. Loggen går ingenstans.
3. **Minnet släpps uttryckligen** före varje steg. Uppmätt: Node behåller annars 250 MB medan det väntar.
4. **En färdig fil över 256 MiB** är `for-tung`.
5. **Byggets rad före uppladdningen.** Varje fil som jobbet sparar får sin rad i bygget i samma transaktion som filens egen. Annars hade ett avbrott lämnat en fil som Radera dealern inte hittar hos en dealer utan person. En rad kan därför sakna sin fil, och då görs steget om.

## Prov

`innehall/dockor/prov/byggjobb.test.ts`, `grund/jobb/prov` (facit och mål), `jobb/dockbygge.test.ts` (fallen a till k mot provdatabasen, med påhittad kedja), `jobb/munnens-forval.test.ts` (källan och kommandot), en rad i `ytor/studio/prov/rutter.test.ts`. Kedjan med en stor påhittad yta mäts för hand i Linux med 2 GB, utanför CI.

## Lämnas

Rutterna, skärmen och texterna, minbilder till munnen, egen handprofil (6.7-3), mätningen av en person (6.7-4), köpen, och förvalsfilen i molnet (ägarens ja).
