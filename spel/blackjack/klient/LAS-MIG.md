# Blackjack, klienten

Det spelaren ser av blackjack. Ett eget paket, så att React och three aldrig följer med in i spelservern. Än så länge bara filer utan ritning. Webbläsarens WebSocket, klocka och timer skickas in, så allt går att prova i Node.

| Dörr | Ger |
|---|---|
| `.` | `oppnaBordet`: bordet för den som ritar, med `las` och `lyssna` för `useSyncExternalStore`. `las` bär också `sen` och byter objekt när den ändras |
| `.` | Delarna var för sig: `skapaAnslutning`, `skapaBordslage`, `taEmot`, `bordsvy`, `avgjord`, `nastaAndring`, `TEXTER` och deras typer |
| `.` | `Moment`: en sak dealern ska göra, med blackjacks handlingar. `Handling` och `Stadium` ur kontraktet |

`genvagar.ts`, `kommandon.ts` och `vanta.ts` exporteras inte: de använder webbläsarens typer, och rotens typprövning läser dörren genom `spel/blackjack/prov`.

| Fil | Gör |
|---|---|
| `uppstart.ts` | Kopplar ihop anslutningen och bordsläget, och säger till när det första läget dröjer |
| `anslutning.ts` | WebSocket till bordet. Prövar varje läge, går aldrig bakåt och ansluter igen |
| `bordslage.ts` | Senaste läget, vald ruta, klockan och nästa omritning |
| `bordsvy.ts` | Läge, klocka och val in, allt som visas ut. Ren funktion |
| `texter.ts` | Bordets ord på svenska och engelska, och en text per stängning. Felkodernas texter kommer med kommandona (PR 4a) |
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

## Bilden stoppar aldrig bordet

- `bordsvy` tar bara läge, klocka och val. Lägg aldrig till en uppspelare, en film eller ett löfte bland argumenten.
- Ett kort i planen syns från sin tid i `korttider`, ett kort utanför planen direkt. Summan räknas bara på kort som syns. Turen syns från `turnAt` och utfallet från `endAt`.
- Dealerns vända kort och extrakort läses ur planen, för läget bär dem inte förrän pengarna är bokförda.
- Allt om en avgjord runda går genom `avgjord()`. Den visar bara det servern har sagt.
- En lyssnare som kastar får inte stoppa de andra. Nästa omritning är ställd innan lyssnarna anropas.

## Att känna till

- Ett nej från servern är `{ kod, begaran }`. Ett 401 eller 403 efter ett försök utan svar behåller numret, för behörigheten prövas innan bordet letar efter numret. Undantaget är koderna i `NEJ_EFTER_KVITTOT` i `kommandon.ts`: en ny 403-kod som bordet ger senare läggs till där.
- Spelservern tar bort rundan ur läget när den är betald, i samma stund som utfallet får synas. Varje läge går därför genom `taEmot`, som använder `behallRundan(forra, nytt)` och behåller planen. Den behåller en runda i fasen `dealer` eller `settled`, för servern visar en avgjord men obetald runda som dealerns tur. I `decisions` kan kort saknas, så då behålls inget. Den som ansluter när rundan redan är betald ser bara nettot.
- Läget säger inte om det finns något att ångra. *Ångra* gäller därför för den som har en ruta så länge insatsfönstret är öppet, också efter *Rensa*. Finns inget att ångra ändrar servern ingen insats.
- Varje tid som skickas in är serverns tid just nu, klockans `nu()`, också till `skapaVantan`. Lägets `serverNow` ställer bara klockan: ett läge som ligger kvar kan vara äldre än en paus som har tagit slut.
- Paketet läser bara `kontrakt/` av speltypen, aldrig kärnan eller spelbordet.
- Rotens `tsconfig.json` hoppar över mappen. `npm run typer` prövar den med mappens egen `tsconfig.json`.
- Proven körs med `node verktyg/prov.ts spel/blackjack/klient`. `prov/lage.ts` bygger lägen, presentationer och ramar åt dem. `spel/blackjack/prov/klientens-bord.test.ts` kör en hel runda mot den riktiga koordinatorn.
- Valet av rörelse kommer i etapp 5.1, PR 6a. Bordets sidor och React kommer i 5.2. Då läggs `jsx` och Reacts typer till i `tsconfig.json`.
