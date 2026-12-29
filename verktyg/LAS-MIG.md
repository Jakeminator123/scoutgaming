# Verktyg

Här ligger bara det som CI, hooken eller en utrullning startar. Verktygen har inga egna beroenden och körs direkt av Node.

| Fil | Gör | Startas med |
|---|---|---|
| `granser.ts` | Läser alla importer och jämför med `granser.json` i roten: läsriktning, paketens dörrar, ren kod, tabellernas ägare och vad webbläsaren och spelservern når | `npm run granser` |
| `form.ts` | Prövar det som inte är importer: att varje rutt är `skyddad()` eller `oppen()`, att `'use server'` inte används och att varje mapp har sina delar | `npm run form` |
| `prov.ts` | Kör alla filer som slutar på `.test.ts`. Noll provfiler är ett fel, och det är också en `prov/` utan provfil | `npm run prov` |
| `repo.ts` | Säger vad som får ligga i Git: högst 1 MB per fil, inga dockor, spår eller medier, inga brutna länkar i Markdown och ingen ny JavaScript | `repo.test.ts` |
| `ci.test.ts` | Prövar att arbetsflödena har rätt checknamn, inga hemligheter och låsta versioner | `npm run prov` |
| `grenvakt.test.ts` | Kör grenvaktens regel ur arbetsflödet med rätt gren, fel gren, fel konto och en kopia av repot | `npm run prov` |

`granser.ts`, `form.ts`, `prov.ts` och `repo.ts` har var sitt prov bredvid sig med samma namn och slutet `.test.ts`.

## Lägga till en regel

1. Välj plats. Handlar regeln om vem som läser vem räcker det ofta med en rad i `granser.json`. Annars hör importer till `granser.ts`, mappar och rutter till `form.ts` och filer i Git till `repo.ts`. Finns regeln redan i Oxlint slås den på i `oxlint.config.ts` i roten.
2. Skriv först provet: ett litet träd i en tillfällig mapp som bryter mot regeln. Se att provet faller.
3. Skriv regeln. Felet ska säga vilken fil det gäller och vad man gör i stället.
4. Kör `npm run kontroll`. Det riktiga repot ska ge noll brott.

Ett undantag skrivs i den lista som regeln redan har, med ett skäl. Stäng aldrig av en regel för att få en PR grön.

`nystart/` undantas från reglerna om storlek, filtyper och JavaScript till etapp 8, men inte från länkkontrollen.
