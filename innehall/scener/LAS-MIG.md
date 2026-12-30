# Scener

En scen är allt som ska synas på bordet: dealern, bordet, bakgrunden, skon, slasken, stolen och en stillbild.

| Dörr | Gör |
|---|---|
| `./format` | Typerna `Bordsscen` och `Scendealer` |
| `./kontroll` | `provaBordsscen` svarar med en lista med brister. En tom lista betyder godkänt |

- Dealern är exakt ett av slagen docka, film och stillbild.
- Formatet känner inte till någon viss docka. Den pekas ut med id och version, och riggens version är bara ett värde.
- En version skrivs som ett id: små bokstäver, siffror och bindestreck. Den går ut till spelaren och bär aldrig ett namn på en person. Kontrollen ser inte om ett ord är ett namn.
- Bordet, skon och slasken ska ha samma form, annars ligger korten fel.
- Scenen går ut till spelaren. Den bär aldrig person, underlag, rättighet, källa eller licens, och kontrollen nekar alla fält som inte står i formatet.
- Alla filer är sparade filer. En fil som provas i fliken är aldrig ett värde i en scen.
- Kontrollen prövar bara formen. Om scenen får läggas ut avgörs i `provaScen`, som kommer senare tillsammans med lagringen.
