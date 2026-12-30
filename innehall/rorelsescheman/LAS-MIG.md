# Rörelsescheman

Ett rörelseschema säger vilka klipp som fyller dealerns handlingar. Här finns än så länge bara orden.

| Dörr | Ger |
|---|---|
| `./format` | `Ankarnamn`: namnet på ställningen där ett klipp börjar eller slutar, fri text på 1 till 40 tecken. `Klippmal`: plats, hand, kort och riktning. `Moment`: en sak dealern ska göra, med mål, ankare och tider |

- Mappen läser aldrig `spel`. Speltypen fyller i sina handlingar: `Moment<Handling>`. Vilka mål en handling har står i speltypens `kontrakt/handlingar.ts`.
- Ett moment bär bara kortets dragnummer, aldrig valören.
- Ankaret `A3`, handen vid ett lagt kort, står kvar tills ägaren har svarat på fråga 7 i målbilden.
- `kontroll.ts`, `lagring.ts`, `prov/` och standard-1 kommer senare. De som saknas står i `vantar` i [granser.json](../../granser.json).
