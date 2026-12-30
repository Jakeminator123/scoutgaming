# Blackjack, klienten

Det spelaren ser av blackjack. Ett eget paket, så att React och three aldrig följer med in i spelservern. Än så länge typer och de rena filerna: ingen webbläsare, inget nät och ingen egen klocka.

| Dörr | Ger |
|---|---|
| `.` | `Moment`: en sak dealern ska göra, med blackjacks handlingar. `Handling` och `Stadium` ur kontraktet |

| Fil | Gör |
|---|---|
| `avbryt.ts` | Slår ihop avbrottssignaler och lägger på en tidsgräns |
| `kommandon.ts` | Skickar ett kommando i taget till spelservern, med samma nummer vid omförsök |
| `vanta.ts` | Förnyar köplatsen vid ett fullt bord |
| `klocka.ts` | Serverns tid, och när ett kort, en tur och ett utfall får synas |
| `regler.ts` | Summor som text, markstaplar, utfall per plats, lediga rutor och möjliga knappar |
| `netto.ts` | Rundans resultat för spelaren, bara ur det servern har sagt |
| `genvagar.ts` | Tangenterna H, S, D och P till ett drag |

## Reglerna för pengar

1. **Ett tryck är ett nummer.** Ett omförsök skickar samma nummer och samma innehåll, så att en insats aldrig läggs två gånger.
2. **Inget belopp som servern inte har sagt.** Ett belopp som saknas är inget, aldrig 0. Allt räknas i hela ören.
3. **Klienten avgör aldrig ett utfall.** Den visar det servern har avgjort, och först när planens tid är slut. Knapparna säger vad som är möjligt, men servern har sista ordet.

## Att känna till

- Ett nej från servern är `{ kod, begaran }`. Ett 401 eller 403 efter ett försök utan svar behåller numret, för behörigheten prövas innan bordet letar efter numret. Undantaget är koderna i `NEJ_EFTER_KVITTOT` i `kommandon.ts`: en ny 403-kod som bordet ger senare läggs till där.
- Spelservern tar bort rundan ur läget när den är betald, i samma stund som utfallet får synas. Den som tar emot lägen går därför genom `behallRundan(forra, nytt)`, annars försvinner händerna och utfallet.
- Läget säger inte om det finns något att ångra. *Ångra* gäller därför för den som har en ruta så länge insatsfönstret är öppet, också efter *Rensa*. Finns inget att ångra ändrar servern ingen insats.
- Varje tid som skickas in är serverns tid just nu, klockans `nu()`, också till `skapaVantan`. Lägets `serverNow` ställer bara klockan: ett läge som ligger kvar kan vara äldre än en paus som har tagit slut.
- Paketet läser bara `kontrakt/` av speltypen, aldrig kärnan eller spelbordet.
- Rotens `tsconfig.json` hoppar över mappen. `npm run typer` prövar den med mappens egen `tsconfig.json`.
- Proven körs med `node verktyg/prov.ts spel/blackjack/klient`. `prov/lage.ts` bygger lägen och presentationer åt dem.
- Valet av rörelse kommer i etapp 5.1, PR 6a. Bordets sidor och React kommer i 5.2. Då läggs `jsx` och Reacts typer till i `tsconfig.json`.
