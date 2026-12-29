# Speltyper

En mapp per speltyp, alla med samma delar. [Blackjack](blackjack/LAS-MIG.md) är förebilden. Här står mallen för nästa, med `roulette` som exempel.

## Delarna

`verktyg/form.ts` fäller en speltyp som saknar en del.

| Del | Innehåll | Läser | Nås utifrån |
|---|---|---|---|
| `kontrakt/` | Orden som server och klient delar: läge, kommandon, händelser, gränser, tider och de handlingar en dealer måste kunna. Ren kod | inget annat | ja |
| `karna/` | Spelets regler. Ren kod: samma läge, kommando och slump ger alltid samma svar | `kontrakt`, `@scout/grund-slump/kvitto` | nej |
| `spelbord/` | Kopplar kärnan till plånbok, klocka och lagring. Når databasen bara genom portar | `kontrakt`, `karna`, `grund/` | bara av spelservern |
| `klient/` | Det spelaren ser. Ett eget paket, så att React och three aldrig följer med in i spelservern | `kontrakt`, `visning/` | ja |
| `prov/` | Prov för alla delar | alla fyra | nej |

En speltyp läser aldrig en annan speltyp. Behöver två av dem samma kod flyttas den ner i `grund/` eller `visning/`.

## Kärnans form

Spelbordet kan bara driva en kärna som håller det här:

- `newGame(inputs)`, `step(state, command, config, inputs)` och `publicView(state)` är hela ytan. `step` svarar med `state`, `events`, `publicEvents`, `effects` och `view`.
- `step` ändrar aldrig läget den får. Ett nekat kommando kastar ett fel med en fast kod och lämnar inget efter sig.
- Slumpen kommer i `inputs.random` och dras med `journaledDraw`, som ger ett kvitto. Roulettens fack är `rng.int(0, 37)`.
- Spelservern skapar slumpporten med `secureRandom()` och skickar in den i `spelbord`. `granser.json` nekar `spelbord` att läsa `@scout/grund-slump/kalla` och `@scout/grund-slump/generator`.
- Kvittot står i `events`. Spelaren får det först när det inte längre kan avslöja något, i blackjack när skon är stängd. Det som är dolt finns varken i `publicEvents` eller i `view`.
- Kärnan ändrar aldrig ett saldo. Den lämnar debiteringar och krediteringar i `effects`.
- Kärnan räknar i den enhet som gränserna har och räknar aldrig om den. I drift är allt hela ören: spelversionen, bordet, kärnan och plånboken. Nivåerna står i marker, och `spelgranser()` i `kontrakt/granser.ts` är det enda stället som gör dem till ören. Se [Enheten](blackjack/LAS-MIG.md#enheten) i blackjack.

## Paketet och dörren

`spel/roulette` är ett paket med `kontrakt`, `karna`, `spelbord` och `prov` inuti. `spel/roulette/klient` är ett eget, `@scout/spel-roulette-klient`, med `@scout/spel-roulette` bland sina beroenden. Båda har `package.json` och `LAS-MIG.md`.

```json
{
  "name": "@scout/spel-roulette",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    "./kontrakt/lage": "./kontrakt/lage.ts",
    "./kontrakt/granser": "./kontrakt/granser.ts",
    "./kontrakt/tider": "./kontrakt/tider.ts"
  },
  "scripts": { "typer": "tsc -p tsconfig.ren.json" },
  "dependencies": { "@scout/grund-slump": "*" },
  "devDependencies": { "@scout/prov-fixtur": "*" }
}
```

- `exports` är dörren, med en rad per kontraktsfil. `karna` får aldrig en rad, eftersom den känner det dolda. `spelbord` får sin när spelservern ska köra speltypen.
- Skriv `prov/dorr.test.ts` efter blackjacks. Det fäller en rad för mycket.
- Kör `npm install` när paketet är nytt, annars faller `npm ci`.

## Typprofilen

Kopiera `tsconfig.ren.json` och `node-crypto.d.ts` från blackjack. De prövar `karna` och `kontrakt` utan typer för Node och webbläsare, så att `process`, `fetch`, `setTimeout` och `node:fs` blir typfel. Skriptet `typer` ovan gör att `npm run typer` i roten kör profilen, och `prov/typprofil.test.ts` visar det. Kopiera det också. Klockan och `Math.random` hör till språket och fälls i stället av `npm run granser`.

## Raderna utanför mappen

| Var | Rad |
|---|---|
| `granser.json` | Reglerna gäller redan `spel/*`. Bara de delar som inte är byggda skrivs i `vantar`, till exempel `spel/roulette/klient`. Raden stryks när delen finns |
| `tjanster/spelserver/spellista.ts` | En rad som kopplar in `spelbord`. Filen kommer i etapp 4 |
| `ytor/webb/spelklienter.ts` | En rad som kopplar in `klient`. Filen kommer i etapp 5 |
| `innehall/rorelsescheman/roulette/standard-1/` | Rörelserna för handlingarna i `kontrakt/handlingar.ts` |
| Databasen | Speltypens namn måste vara tillåtet i kolumnen `kind` |

## Ordningen

1. `kontrakt/` först, så att server och klient kan byggas samtidigt.
2. `karna/` med prov. Spela rundor med fasta frön och spara utfallen, så att en senare ändring av spelet syns.
3. `spelbord/`, sedan `klient/`. Stryk raden i `vantar` i samma PR som delen.
