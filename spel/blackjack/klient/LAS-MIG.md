# Blackjack, klienten

Det spelaren ser av blackjack. Ett eget paket, så att React och three aldrig följer med in i spelservern. `.tsx` ritar bara. All logik ligger i `.ts`, och webbläsarens WebSocket, klocka och timer skickas in, så den går att prova i Node.

| Dörr | Ger |
|---|---|
| `./spelbord` | `Spelbord`, hela bordet som en React-komponent, och typen `Spelbordsval`. En egen dörr, för rotens typprövning läser `.` och klarar ingen `.tsx` |
| `.` | `oppnaBordet`: bordet för den som ritar, med `las` och `lyssna` för `useSyncExternalStore`, och `tryck` och `forsokIgen` för spelaren. `las` bär också `sen` och `kommando` och byter objekt när en av dem ändras |
| `.` | Delarna var för sig: `skapaAnslutning`, `skapaBordslage`, `taEmot`, `bordsvy`, `avgjord`, `nastaAndring`, `TEXTER`, `feltext` och deras typer |
| `.` | `Moment`: en sak dealern ska göra, med blackjacks handlingar. `Handling` och `Stadium` ur kontraktet |
| `./kommandon` | `skapaKommandoklient`, för `prov/hand` som kör den mot den riktiga spelservern. Sidan använder `oppnaBordet` |

`genvagar.ts` och `vanta.ts` exporteras inte: de använder webbläsarens typer, och rotens typprövning läser dörren genom `spel/blackjack/prov`.

| Fil | Gör |
|---|---|
| `uppstart.ts` | Kopplar ihop anslutningen, bordsläget och trycken, och säger till när det första läget dröjer |
| `anslutning.ts` | WebSocket till bordet. Prövar varje läge, går aldrig bakåt och ansluter igen |
| `bordslage.ts` | Senaste läget, vald ruta, klockan och nästa omritning |
| `bordsvy.ts` | Läge, klocka och val in, allt som visas ut. Ren funktion |
| `tryck.ts` | Vad som går att trycka på (`konsolen`), och kommandot ett tryck blir (`avsiktFor`). Ren kod |
| `spela.ts` | Ett tryck i taget genom `kommandon.ts`: på väg, osäkert, nej, och vägen ut |
| `Spelbord.tsx` | Öppnar bordet när sidan visas och stänger det när den lämnas. Ritar saldot, *Till lobbyn*, raden med läget, vägen ut och bordet |
| `PlattBord.tsx`, `Kortbild.tsx` | Bordet utan 3D: filten, rutorna, korten, summorna, insatsen och utfallet |
| `Konsol.tsx`, `fokus.ts` | Knapparna under bordet, vart fokus går när en knapp försvinner, och spärren mot ett dubbeltryck |
| `skarm.ts` | Vilken text som gäller, vilken väg ut, vilken hand som visas stort på telefon, och vad skärmläsaren säger om en ruta och om korten (`lasUpp`) |
| `matt.ts` | Rutornas läge på filten, minsta tryckyta, de två brytpunkterna, och hur breda en rutas kort får vara |
| `texter.ts` | Bordets ord på svenska och engelska, kortens namn, en text per stängning och en per felkod. Typen fäller en kod som saknas |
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
4. **Saldot är lägets.** Ur svaret på ett kommando läses bara versionen, och knapparna väntar tills läget har nått den.

## Ett tryck

| `kommando` | Betyder | Går att trycka på |
|---|---|---|
| `ledig` | Inget är på väg. `nej` är det senaste nejet | Allt i `konsol`, när bordet är anslutet |
| `skickar` | Svaret är på väg, eller så har läget inte hunnit ikapp det | Inget |
| `osakert` | Ingen vet om trycket hände | Bara *Försök igen*, med samma nummer och samma byte, också utan anslutning |

- `konsolen` och `avsiktFor` delar regel: ett tryck som inte syns ger `null`. Fälten i kommandot tas ur läget som visas. Lägg en ny knapp i båda, och en rad i `FALL` i `prov/tryck.test.ts`.
- `bild.konsol` räknar inte med anslutningen och inte med ett tryck på väg. Det gör den som ritar, och `oppnaBordet` prövar båda en gång till.
- Ett tryck på en ledig ruta tar plats för den som saknar ruta. Den som sitter väljer bara var nästa mark hamnar, och inget skickas. En mark läggs aldrig åt den som saknar ruta, fast servern hade tagit emot den.
- *Lämna bordet* är borta så länge den egna handen är i tur, också medan dess kort delas ut. Annars hade knappen dykt upp där *Ta kort* nyss var.
- 401 ger alltid vägen *Logga in*, och 403 och 404 *Till lobbyn*, också när numret är osäkert. `NOT_YOUR_BOX` är ett vanligt nej. Ett nej låser aldrig knapparna. Ett vanligt nej försvinner vid nästa tryck, eller när fönstret, rundan eller turen byts. Ett nej med en väg ut ligger kvar till nästa tryck.
- Laddas sidan om med ett osäkert tryck är numret borta. Läget säger då vad som hände, och inget skickas om.
- Dela, dubbla, försäkring, sidoinsats, paus och påfyllning visas inte än (PR 4b). Vid dealerns ess säger raden bara att rundan fortsätter.

## Bilden stoppar aldrig bordet

- `bordsvy` tar bara läge, klocka och val. Lägg aldrig till en uppspelare, en film eller ett löfte bland argumenten.
- Ett kort i planen syns från sin tid i `korttider`, ett kort utanför planen direkt. Summan räknas bara på kort som syns. Turen syns från `turnAt` och utfallet från `endAt`.
- Dealerns vända kort och extrakort läses ur planen, för läget bär dem inte förrän pengarna är bokförda.
- En bokförd runda ritas ur kvittot, `me.lastSettlement`, med samma kod som en pågående (`medKvittot` i `bordsvy.ts`): mina händer och dealerns kort, från `endAt`. Andras händer ligger kvar utan utfall för den som såg dem. Ett kvitto för en annan runda ritas aldrig.
- Handens `utfall` och `avgjord()` visar bara det servern har sagt. Saknar kvittot händer, som från en äldre spelserver, visas bara resultatraden.
- En lyssnare som kastar får inte stoppa de andra. Nästa omritning är ställd innan lyssnarna anropas.

## Så ritas bordet

- **Ett träd, två ordningar.** Över 860 px ligger rutorna runt filten med sina händer. Från 860 px kommer dealern, sju rutor på rad med summor, den stora handen och konsolen. Under 376 px blir rutorna fyra och tre. Ruta 6 i läget ligger alltid längst till höger, närmast skon, och heter 1 för spelaren: given och turen går från höger till vänster. Numret är samma som scenens plats, 7 minus rutan.
- **Inget täcker grannens kort eller summa på dator.** `handmatt` gör korten smalare när en ruta har delade eller långa händer. Två händer ligger bredvid varandra, tre och fyra i två rader. Summan sitter på kortens nederkant, så att valörerna alltid syns.
- Texten vid ett stängt spel gäller också den som tittar. *Din hand avgörs ändå* står under den, bara för den som har en hand. *Se Historik* läggs till när sidan finns (PR 5).
- Tailwind läser klasserna ur texten, så brytpunkterna står utskrivna i `.tsx`. `prov/matt.test.ts` jämför dem med `matt.ts`.
- Radens ordning är stängt, bruten, osäkert, nej, resultat, fas. Medan bordet ansluter igen går den texten före ett vanligt nej, resultatet och fasen, för den senaste bilden ligger kvar. Första trycket på *Återanslut* försöker igen, nästa laddar om sidan: ett nej i handslaget ser ut som ett vanligt avbrott, och bara servern vet om den som tittar är utloggad.
- Konsolen skickas in i `PlattBord` som `konsol`, och trycket på en ruta som `onRuta`. Bara rutorna i `bild.konsol.rutor` är knappar, och utan `onRuta` ingen.
- En väntande knapp får `aria-disabled`, aldrig `disabled`, så att fokus stannar. Bokstäverna H och S gäller bara när en knapp i konsolen har fokus.
- **Varje knapp i konsolen har sin fasta plats.** Markerna, knapparna och *Lämna bordet* är tre kolumner på dator, och på telefon ligger *Lämna bordet* alltid längst ner. *Ångra*, *Upprepa* och *Redo* har var sin plats (`PLATS` i `Konsol.tsx`). Den som trycker en gång till på samma punkt får då samma knapp eller ingen. Spärren på 400 ms räcker inte till det. En ny knapp i insatsfönstret får en egen plats.
- **Fokus hamnar aldrig på sidan.** En ruta slutar vara en knapp när platsen är tagen mitt i en runda, när insatserna stänger och utan kontakt. Hade den fokus tar konsolen över det (`rutfokus` i `Spelbord.tsx`), och det går vidare till nästa knapp som kommer.
- **Skärmläsaren får höra summorna** i ett eget område, mina händer och dealerns: när ett kort har ändrat en av dem, och när min tur öppnar. `lasUpp` tar dem ur bilden, så de sägs aldrig före kortet. Raden säger resten. Den som bara tittar hör inget. Delade händer på samma ruta har ännu samma namn: det hör till PR 4b.
- `scen` och `hamtaScen` används inte än: bordet är alltid platt.

Proven i webbläsaren läser det här:

| Märke | Sitter på |
|---|---|
| `data-bord` | Bordets yttersta element, också i serverns HTML |
| `data-ruta`, 0 till 6 | Rutan. Dess händer ligger inuti |
| `data-dealer` | Dealerns kort och summa |
| `data-kort` | Ett kort, med `aria-label` (*Ruter 7*, *Vänt kort*). Talet är kortets plats i skon. På telefon ligger rutornas kort gömda, och den stora handen utanför rutan |
| `data-summa` | En summa. Finns inte utan kort |
| `data-utfall`, `vinst`, `lika` eller `forlust` | Handen, från `endAt`. Bara på mina händer |
| `data-konsol` | Knapparna under bordet. Fokus ligger på själva gruppen när ingen av knapparna kan ta det |
| `data-knapp` | Varje knapp i konsolen: `mark-<ören>`, `angra`, `upprepa`, `redo`, `hit`, `stand`, `nasta` eller `lamna` |
| `data-mark`, i ören | En mark i konsolen. `aria-disabled` när den inte går att välja |
| `data-upplast` | Det skärmläsaren får höra om korten. Syns inte. Stycket i det är nytt varje gång något ska sägas |
| `<output>` | Raden med läget, med rollen `status`. Sekunderna ligger utanför, annars läses de upp varje sekund |

## Att känna till

- Ett nej från servern är `{ kod, begaran }`. Ett 401 eller 403 efter ett försök utan svar behåller numret, för behörigheten prövas innan bordet letar efter numret. Undantaget är koderna i `NEJ_EFTER_KVITTOT` i `kommandon.ts`: en ny 403-kod som bordet ger senare läggs till där.
- Spelservern tar bort rundan ur läget när den är betald, i samma stund som utfallet får synas. Varje läge går därför genom `taEmot`, som använder `behallRundan(forra, nytt)` och behåller planen. Den behåller en runda i fasen `dealer` eller `settled`, för servern visar en avgjord men obetald runda som dealerns tur. I `decisions` kan kort saknas, så då behålls inget. Den som ansluter när rundan redan är betald ser sina egna händer och dealerns kort ur kvittot, men inte andras.
- Läget säger inte om det finns något att ångra. I `regler.ts` gäller *Ångra* därför för den som har en ruta så länge insatsfönstret är öppet, också efter *Rensa*. `tryck.ts` visar knappen bara när spelaren har en insats i fönstret. Finns inget att ångra ändrar servern ingen insats.
- Varje tid som skickas in är serverns tid just nu, klockans `nu()`, också till `skapaVantan`. Lägets `serverNow` ställer bara klockan: ett läge som ligger kvar kan vara äldre än en paus som har tagit slut.
- Paketet läser bara `kontrakt/` av speltypen, aldrig kärnan eller spelbordet.
- Rotens `tsconfig.json` hoppar över mappen. `npm run typer` prövar den med mappens egen `tsconfig.json`.
- Proven körs med `node verktyg/prov.ts spel/blackjack/klient`. `prov/lage.ts` bygger lägen, presentationer och ramar åt dem, och `prov/oppnat.ts` ett öppnat bord med ett påhittat nät. `spel/blackjack/prov/klientens-bord.test.ts` kör en hel runda mot den riktiga koordinatorn.
- Valet av rörelse kommer i etapp 5.1, PR 6a.
