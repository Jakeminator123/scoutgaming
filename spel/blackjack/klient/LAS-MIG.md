# Blackjack, klienten

Det spelaren ser av blackjack. Ett eget paket, så att React och three aldrig följer med in i spelservern. `.tsx` ritar bara. All logik ligger i `.ts`, och webbläsarens WebSocket, klocka och timer skickas in, så den går att prova i Node.

| Dörr | Ger |
|---|---|
| `./spelbord` | `Spelbord`, hela bordet som en React-komponent, och typen `Spelbordsval`. En egen dörr, för rotens typprövning läser `.` och klarar ingen `.tsx` |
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
| `Spelbord.tsx` | Öppnar bordet när sidan visas och stänger det när den lämnas. Ritar saldot, *Till lobbyn*, raden med läget, vägen ut och bordet |
| `PlattBord.tsx`, `Kortbild.tsx` | Bordet utan 3D: filten, rutorna, korten, summorna och insatsen |
| `skarm.ts` | Vilken text som gäller, vilken väg ut, vilken hand som visas stort på telefon, och vad skärmläsaren säger om en ruta |
| `matt.ts` | Rutornas läge på filten, minsta tryckyta, de två brytpunkterna, och hur breda en rutas kort får vara |
| `texter.ts` | Bordets ord på svenska och engelska, kortens namn, och en text per stängning. Felkodernas texter kommer med kommandona (PR 4a) |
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

## Så ritas bordet

- **Ett träd, två ordningar.** Över 860 px ligger rutorna runt filten med sina händer. Från 860 px kommer dealern, sju rutor på rad med summor, den stora handen och konsolen. Under 376 px blir rutorna fyra och tre. Ruta 6 i läget ligger alltid längst till höger, närmast skon, och heter 1 för spelaren: given och turen går från höger till vänster. Numret är samma som scenens plats, 7 minus rutan.
- **Inget täcker grannens kort eller summa på dator.** `handmatt` gör korten smalare när en ruta har delade eller långa händer. Två händer ligger bredvid varandra, tre och fyra i två rader. Summan sitter på kortens nederkant, så att valörerna alltid syns.
- Texten vid ett stängt spel gäller också den som tittar. *Din hand avgörs ändå* står under den, bara för den som har en hand. *Se Historik* läggs till när sidan finns (PR 5).
- Tailwind läser klasserna ur texten, så brytpunkterna står utskrivna i `.tsx`. `prov/matt.test.ts` jämför dem med `matt.ts`.
- Anslutningens text går före fasens, för den senaste bilden ligger kvar när kontakten bryts. Första trycket på *Återanslut* försöker igen, nästa laddar om sidan: ett nej i handslaget ser ut som ett vanligt avbrott, och bara servern vet om den som tittar är utloggad.
- Konsolen skickas in i `PlattBord` som `konsol`, och trycket på en ruta som `onRuta`. Utan `onRuta` är ingen ruta en knapp.
- `scen` och `hamtaScen` används inte än: bordet är alltid platt.

Proven i webbläsaren läser det här:

| Märke | Sitter på |
|---|---|
| `data-bord` | Bordets yttersta element, också i serverns HTML |
| `data-ruta`, 0 till 6 | Rutan. Dess händer ligger inuti |
| `data-dealer` | Dealerns kort och summa |
| `data-kort` | Ett kort, med `aria-label` (*Ruter 7*, *Vänt kort*). Talet är kortets plats i skon. På telefon ligger rutornas kort gömda, och den stora handen utanför rutan |
| `data-summa` | En summa. Finns inte utan kort |
| `<output>` | Raden med läget, med rollen `status`. Sekunderna ligger utanför, annars läses de upp varje sekund |

## Att känna till

- Ett nej från servern är `{ kod, begaran }`. Ett 401 eller 403 efter ett försök utan svar behåller numret, för behörigheten prövas innan bordet letar efter numret. Undantaget är koderna i `NEJ_EFTER_KVITTOT` i `kommandon.ts`: en ny 403-kod som bordet ger senare läggs till där.
- Spelservern tar bort rundan ur läget när den är betald, i samma stund som utfallet får synas. Varje läge går därför genom `taEmot`, som använder `behallRundan(forra, nytt)` och behåller planen. Den behåller en runda i fasen `dealer` eller `settled`, för servern visar en avgjord men obetald runda som dealerns tur. I `decisions` kan kort saknas, så då behålls inget. Den som ansluter när rundan redan är betald ser bara nettot.
- Läget säger inte om det finns något att ångra. *Ångra* gäller därför för den som har en ruta så länge insatsfönstret är öppet, också efter *Rensa*. Finns inget att ångra ändrar servern ingen insats.
- Varje tid som skickas in är serverns tid just nu, klockans `nu()`, också till `skapaVantan`. Lägets `serverNow` ställer bara klockan: ett läge som ligger kvar kan vara äldre än en paus som har tagit slut.
- Paketet läser bara `kontrakt/` av speltypen, aldrig kärnan eller spelbordet.
- Rotens `tsconfig.json` hoppar över mappen. `npm run typer` prövar den med mappens egen `tsconfig.json`.
- Proven körs med `node verktyg/prov.ts spel/blackjack/klient`. `prov/lage.ts` bygger lägen, presentationer och ramar åt dem. `spel/blackjack/prov/klientens-bord.test.ts` kör en hel runda mot den riktiga koordinatorn.
- Valet av rörelse kommer i etapp 5.1, PR 6a.
