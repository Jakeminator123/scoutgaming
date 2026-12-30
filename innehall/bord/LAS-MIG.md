# Bordet

Måtten för spelbordet, var korten ligger, och formatet för bordets utseende och tillbehör. Allt utom `lagring.ts` är data och ren räkning och går att läsa i webbläsaren.

| Fil | Gör |
|---|---|
| `format.ts` | Typerna. Säger också åt vilket håll x, y och z går, och vad bordets 3D-fil ska uppfylla |
| `matt.ts` | Bordets och kamerans tal, i meter och grader |
| `geometri.ts` | Kortets hörn, om två kort krockar, det som står i vägen, skons mynning, slaskens mitt, mittlinjen, och en punkt på bordet till bild och tillbaka |
| `platser.ts` | Var varje kort ligger, till exempel `P2H1C1` |
| `kontroll.ts` | Prövar ett bord och ett tillbehör. En tom lista betyder godkänt |
| `filtar.ts` | De fyra borden som alltid finns: Grafit, Casinogrön, Vinröd och Nattblå. Grafit är förvalet |
| `lagring.ts` | Sparar ett bord och ett tillbehör i databasen. Bara för servern |
| `ta-in.ts` | Läser talen ur en kopia av games och visar vad som skiljer |
| `delade-hander.ts` | Söker platser för hand 3 och 4. Körs bara av `ta-in.ts` |

## Måtten beror inte på någon docka

De hör till bordet och kameran. Dockans mått, händer och längd ligger i riggens eget format med egen version. En ny docka eller rigg ändrar därför ingenting här. Lägg aldrig in en persons eller en dockas mått i `matt.ts`.

## Lagringen

- `sparaBord` skriver bordet med måtten ur `MATT`, och `sparaTillbehor` en sko, en slask eller en stol med kamerorna den är gjord för. Rollen är `studio`, och den som anropar äger transaktionen.
- `fil` är 3D-filens id i `studio.assets`. Utan fil ritar koden bordet eller tillbehöret. Filen är låst tills raden är sparad, och en raderad fil ger `saknas` (404).
- Id:t är ett uuid. De korta id:na i `filtar.ts` räknas om av den som lägger in dem.
- Samma innehåll en gång till ger `fanns`. En sparad rad ändras aldrig: annat innehåll på samma id ger `inaktuell` (409).
- Måtten räknas som innehåll. Ändras `MATT` behöver borden nya id:n i databasen.
- En brist, och en form som `MATT` inte har mått för, ger `ogiltigt` (422) innan databasen får en fråga.

Proven använder bara `@scout/prov-databas`. `@scout/prov-fixtur` läser bordet och hade gett en cirkel. De körs med `node prov/databas/kor.ts innehall/bord`.

## Ta in talen på nytt

1. Kör `node innehall/bord/ta-in.ts <mapp med games>` från repots rot. Kommandot säger vilka tal som skiljer.
2. Bordets och kamerans tal ändras för hand i `matt.ts` och i `prov/matt.test.ts`. Höj `version` och skriv den nya källan i kommentaren längst upp i `matt.ts`.
3. Kör kommandot igen med `--skriv`. Då skrivs kortens platser om i `platser.ts`.
4. Kör `node verktyg/prov.ts innehall`.

Källan har personnamn i nycklar och kommentarer. Skriv aldrig av dem hit. Från källan kommer bara tal och versionens ord, som ska vara `giv-` och ett nummer. Allt annat stoppar kommandot.

Kommandot kör källans kod i en tillfällig kopia. Koden får bara läsa kopian: den kan inte skriva, läsa något annat på datorn eller starta program.
