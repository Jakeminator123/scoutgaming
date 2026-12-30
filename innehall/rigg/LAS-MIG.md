# Riggen

Figurmodellen: hur en docka laddas, och hur kropp, armar och fingrar ställs i en pose vid bordet. Koden är speglad ur games. Här finns också dockans ledlista, mimik och händernas mått.

| Dörr | Gör | Får läsas av webbläsaren |
|---|---|---|
| `./format` | Typerna, och ledlistan, mimiken och handprofilerna med typ | Ja |
| `./kontroll` | Prövar en dockas 3D-fil: leder och hudvikter. Kastar ett fel med en mening om vad som är fel | Ja |
| `./figur` | Laddar en docka och ställer den i en pose | Nej. Spelarens sidor och bordets klient når den aldrig |

`./format` och `./kontroll` når varken `three` eller `figur/`. Det ska förbli så.

## Skrivet för hand och speglat

| Filer | Ändras |
|---|---|
| `format.ts`, `kontroll.ts`, `ta-in.ts`, `regler.ts`, `figur/index.ts`, `figur/bordet.ts`, `prov/` utom facit | För hand |
| `leder.json`, `mimik.json`, `handprofiler.json`, `glb.ts`, allt annat i `figur/` | Aldrig för hand. `ta-in.ts` skriver dem, och `figur/kvitto.ts` har avtryck av varje fil |
| Facit i `prov/facit.ts` | Aldrig för hand. `prov/gor-facit.ts` skriver det |

Behöver en speglad fil bli annorlunda: ändra i games och ta in på nytt. Går det inte skrivs en regel i `regler.ts`. Ett prov faller om en speglad fil har ändrats för hand.

De speglade filerna har inga förklaringar, eftersom källans kommentarer tas bort vid intaget. Förklaringarna finns i games.

## Bordets mått

`figur/bordet.ts` ger de speglade filerna bordets mått med de namn som games använder. Talen kommer ur `@scout/innehall-bord`. Två tal är riggens egna och står bara där: sitsens höjd över golvet, och punkten mitt emellan axlarna, som är ett medelvärde. Lägg aldrig in en enskild persons mått.

Läser en ny version av games ett fält som saknas i `bordet.ts` stannar intaget med ett typfel. Lägg då till fältet, med talet ur `@scout/innehall-bord`.

## Ta in games på nytt

Kör från repots rot, i den här ordningen:

1. `node innehall/bord/ta-in.ts <mapp med games>`. Bordets mått går först, eftersom riggen räknar med dem. Följ `innehall/bord/LAS-MIG.md`.
2. `node innehall/rigg/ta-in.ts <mapp med games> --fran <commit>` visar vad som skiljer. Läs de nya orden som kommandot visar: inget personnamn får följa med. Säger kommandot att en fil läser något som inte står i `regler.ts` har games fått en ny fil: lägg till den under `filer`, med en mening om vad den gör.
3. Samma kommando med `--skriv` skriver de speglade filerna och kvittot. Stannar det på en regel har källan ändrats på det stället: rätta regeln i `regler.ts`.
4. `node innehall/rigg/prov/gor-facit.ts <mapp med games>` räknar om facit med games egen kod, och jämför riggens två egna tal.
5. `node verktyg/prov.ts innehall/rigg`

Skiljer sig axlarnas mitt eller sitsens höjd ändras talet för hand i `figur/bordet.ts`.

`fran` i `figur/kvitto.ts` säger vilken commit i games som ligger här. Den ska vara samma som rörelsepaketet kommer ur, annars går det inte att jämföra med paketets ankarbilder.

Mappen med games ändras aldrig. Dockor, spår och bilder tas inte in här och ligger aldrig i Git.
