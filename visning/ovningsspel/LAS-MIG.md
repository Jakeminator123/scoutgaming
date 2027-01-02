# Övningsspelen

Blackjack, roulette, baccarat och trekortspoker för startsidan: låtsasmarker, en spelare och slump i webbläsaren. Ren kod, varken React, three eller tid: samma slump och samma drag ger alltid samma runda.

**Det här är inte den riktiga motorn.** Den ligger i [`spel/`](../../spel/LAS-MIG.md). Där avgör servern, saldot står i plånboken och varje dragning har ett kvitto. Här finns inget av det, så inget härifrån får användas vid ett bord med riktigt saldo. Mapparna läser aldrig varandra.

## Filerna

```
motor/          det som alla spel delar
  typer.ts        korten, svaret och händelserna
  kort.ts         de 52 korten och en blandad sko
  slump.ts        webbläsarens slump, och en med frö för proven
  marker.ts       påsen med låtsasmarker
  steg.ts         stegen i en runda: ge, ge dolt, vänd, höj, gör upp
blackjack/      varje spel är samma tre filer
  regler.ts       vad korten är värda, vem som vinner och vad det ger
  runda.ts        rundan, steg för steg
  index.ts        dörren: det som sidan får läsa
roulette/  baccarat/  trekort/
prov/           prov för motorn, för varje spel och för exemplet här nedanför
```

## En runda

```ts
import { dra, type Handelse, mojliga, start } from '@scout/visning-ovningsspel/blackjack';
import { bokfor, lagg, nyPase, webbslump } from '@scout/visning-ovningsspel/motor';

let pase = lagg(nyPase(), 100); // 100 marker på bordet

/** Visar det som hände, en händelse i taget. Påsen följer med. */
async function spelaUpp(handelser: readonly Handelse[]) {
  for (const handelse of handelser) {
    await visa(handelse); // din egen: ett kort glider fram, ett annat vänds
    pase = bokfor(pase, handelse);
  }
}

let svar = start(pase.insats, webbslump()); // given
await spelaUpp(svar.handelser);
while (svar.lage.fas === 'spelare') {
  const drag = await valj(mojliga(svar.lage, pase.marker)); // din egen: en knapp för varje drag
  svar = dra(svar.lage, drag);
  await spelaUpp(svar.handelser); // sist kommer dealerns kort och utfallet
}
```

Varje svar har två delar:

- **`lage`** är bordet som huset ser det, med det dolda kortet och resten av skon. Sidan skickar tillbaka det i nästa drag men visar det aldrig. Spelaren får se `synligt(lage)`.
- **`handelser`** är handhistoriken: det som hände, i ordning. Sidan spelar upp raderna en i taget och räknar aldrig ut en regel själv.

Medan raderna spelas upp är läget redan före dem. Samla då rundans händelser i en lista allt eftersom de visas. `oppnaKort(visade, 'dealer')` ger korten som har hunnit synas, och `summa`, `poang` eller `rang` vad de är värda.

| Händelse | Betyder |
|---|---|
| `kort` | Ett kort läggs på en plats. Är `kort` null ligger det med baksidan upp |
| `vand` | Ett sådant kort vänds |
| `hojning` | Spelaren lägger mer. `insats` är allt som ligger på bordet |
| `utfall` | Rundan är slut. `utbetalt` är allt som kommer tillbaka, insatsen medräknad |

Påsen följer samma rader: `pase = bokfor(pase, handelse)`. Efter en snurr i roulette är det `pase = betala(pase, svar.utbetalt)`. Då är bordet tomt, och ett utfall som kommer en gång till ändrar inget. `fyllPa(pase)` ger nya marker till den som har spelat bort allt.

Inget ändras på plats, utan varje steg ger ett nytt läge och en ny påse.

| Spel | Börjar med | Drag | Husets fördel |
|---|---|---|---|
| `blackjack` | `start(insats, slump)` | `kort`, `stanna`, `dubbla` | 0,97 % |
| `trekort` | `start(ante, slump)` | `spela`, `lagg` | 3,37 % av anten |
| `baccarat` | `spela(val, insats, slump)` | inga, hela rundan kommer på en gång | banken 1,06 %, spelaren 1,24 %, lika 14,36 % |
| `roulette` | `snurra(staplar, slump)` | inga, och svaret är numret i stället för händelser | 2,7 % |

Talen är `FORDEL` i varje `regler.ts`, för den som alltid väljer rätt. Proven räknar fram dem ur alla kort och alla fack som kan komma.

## Ett spel till

1. Kopiera det spel som är mest likt: `blackjack/` om spelaren väljer något under rundan, annars `baccarat/`.
2. Skriv `regler.ts`: vad korten är värda, vem som vinner, vad det ger och `FORDEL`. Bara uträkningar.
3. Skriv `runda.ts` med stegen ur motorn. De skriver händelserna åt dig. Så här är hela rundan när högst kort vinner:

   ```ts
   let runda = nyRunda<Plats, Utfall>({ spelare: [], dealer: [] }, insats, sko);
   runda = ge(runda, 'spelare');
   runda = geDolt(runda, 'dealer');
   runda = vandDolda(runda);
   const utfall = avgor(runda.lage.kort.spelare, runda.lage.kort.dealer);
   return gorUpp(runda, utfall, utbetalning(utfall, insats));
   ```

4. Skriv `index.ts` med det som sidan behöver. `startaMed` och `spelaMed` tar en färdig sko och är bara till för proven.
5. Lägg en rad i `exports` i `package.json`, annars når sidan inte spelet.
6. Skriv `prov/<spel>.test.ts`. Bestäm korten med `korten('K 9')` och läs rundan med `berattelse(handelser)`, som i de andra proven.

Knapparna ligger i `ytor/webb` och bordet i 3D-rummet i `visning/salong`.

## Proven

```
node --test visning/ovningsspel/prov/*.test.ts
```

Kör det från roten. Det tar några sekunder, och `npm run prov` kör samma prov.
