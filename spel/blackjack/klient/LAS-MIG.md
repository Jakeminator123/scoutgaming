# Blackjack, klienten

Det spelaren ser av blackjack. Ett eget paket, så att React och three aldrig följer med in i spelservern. Än så länge bara typer.

| Dörr | Ger |
|---|---|
| `.` | `Moment`: en sak dealern ska göra, med blackjacks handlingar. `Handling` och `Stadium` ur kontraktet |

- Paketet läser bara `kontrakt/` av speltypen, aldrig kärnan eller spelbordet.
- Rotens `tsconfig.json` hoppar över mappen. `npm run typer` prövar den med mappens egen `tsconfig.json`.
- Valet av rörelse kommer i etapp 5.1, PR 6a. Bordets sidor och React kommer i 5.2. Då läggs `jsx` och Reacts typer till i `tsconfig.json`.
