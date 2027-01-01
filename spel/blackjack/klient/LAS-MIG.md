# Blackjack, klienten

Det spelaren ser av blackjack. Ett eget paket, så att React och three aldrig följer med in i spelservern. `.tsx` ritar bara. All logik ligger i `.ts`, och webbläsarens WebSocket, klocka och timer skickas in, så den går att prova i Node.

| Dörr | Ger |
|---|---|
| `./spelbord` | `Spelbord`, hela bordet som en React-komponent, och typen `Spelbordsval`. En egen dörr, för rotens typprövning läser `.` och klarar ingen `.tsx` |
| `.` | `oppnaBordet`: bordet för den som ritar, med `las` och `lyssna` för `useSyncExternalStore`, och `tryck` och `forsokIgen` för spelaren. `las` bär också `sen` och `kommando` och byter objekt när en av dem ändras |
| `.` | `Bordet.scenen`: läget och serverns presentation, ram för ram, åt den som ritar en scen. `las`, `nu` och `lyssna`, med typerna `Scenkalla` och `Scenram`. Inget använder den än |
| `.` | Delarna var för sig: `skapaAnslutning`, `skapaBordslage`, `taEmot`, `bordsvy`, `avgjord`, `nastaAndring`, `forsakringsbelopp`, `TEXTER`, `feltext` och deras typer |
| `.` | `Moment`: en sak dealern ska göra, med blackjacks handlingar. `Handling` och `Stadium` ur kontraktet |
| `./valj-rorelse` | `valjRorelser`: klippen för en plan med tider, åt dockan eller filmen. Också `momentUr`, `vilosignal`, `viloslump` och typen `Steg`. Bordssidan läser den inte än |
| `./kommandon` | `skapaKommandoklient`, för `prov/hand` som kör den mot den riktiga spelservern. Sidan använder `oppnaBordet` |

`genvagar.ts` och `vanta.ts` exporteras inte: de använder webbläsarens typer, och rotens typprövning läser dörren genom `spel/blackjack/prov`.

| Fil | Gör |
|---|---|
| `uppstart.ts` | Kopplar ihop anslutningen, bordsläget, trycken och kön, och säger till när läget dröjer |
| `anslutning.ts` | WebSocket till bordet. Prövar varje läge, går aldrig bakåt och ansluter igen |
| `bordslage.ts` | Senaste läget, vald ruta, klockan och nästa omritning. Minns också att spelaren har väntat på en ruta, och *Rensa* som reserv mot en äldre spelserver |
| `bordsvy.ts` | Läge, klocka och val in, allt som visas ut. Ren funktion |
| `tryck.ts` | Vad som går att trycka på (`konsolen`), och kommandot ett tryck blir (`avsiktFor`). Ren kod |
| `spela.ts` | Ett tryck i taget genom `kommandon.ts`: på väg, osäkert, nej, och vägen ut |
| `Spelbord.tsx` | Öppnar bordet när sidan visas och stänger det när den lämnas. Ritar saldot, *Till lobbyn*, raden med läget, vägen ut och bordet |
| `PlattBord.tsx`, `Kortbild.tsx` | Bordet utan 3D: filten, rutorna, korten, summorna, insatsen och utfallet |
| `Konsol.tsx`, `fokus.ts` | Knapparna under bordet, vart fokus går när en knapp försvinner, när en dialog stängs (`dialogEfter`), och spärren mot ett dubbeltryck |
| `Mer.tsx` | *Fler val* och *Mer* med sina dialoger, pausfrågan och raden med marker |
| `Forsakring.tsx` | *Ja* och *Nej* till försäkring, med beloppet |
| `Delning.tsx` | En delad rutas händer på telefon med valörer och summa, utfallet i ord, och sidoinsatserna och försäkringen vid rutan |
| `skarm.ts` | Vilken text som gäller, vilken väg ut, vilken hand som visas stort på telefon, och vad skärmläsaren säger om en ruta och om korten (`lasUpp`) |
| `matt.ts` | Rutornas läge på filten, minsta tryckyta, de två brytpunkterna, och hur breda en rutas kort får vara |
| `texter.ts` | Bordets ord på svenska och engelska, kortens namn, en text per stängning och en per felkod. Typen fäller en kod som saknas |
| `avbryt.ts` | Slår ihop avbrottssignaler och lägger på en tidsgräns |
| `kommandon.ts` | Skickar ett kommando i taget till spelservern, med samma nummer vid omförsök |
| `vanta.ts` | Förnyar köplatsen vid ett fullt bord. `uppstart.ts` startar den |
| `klocka.ts` | Serverns tid, och när ett kort, en tur och ett utfall får synas |
| `regler.ts` | Summor som text, markstaplar, utfall per plats, lediga rutor, möjliga knappar, försäkringens belopp i frågan och på handen (`handensForsakring`) |
| `netto.ts` | Rundans resultat för spelaren, bara ur det servern har sagt |
| `genvagar.ts` | Tangenterna H, S, D och P till ett drag |
| `moment.ts` | Serverns händelser blir moment, och korten som låg på bordet före planen |
| `valj-rorelse.ts` | Klippet för varje moment, tidslinjen, det som utgår när tiden inte räcker, och regissörens önskan som vikter |
| `vilosignal.ts` | När dealern vilar och varför, och slumpen |

## Reglerna för pengar

1. **Ett tryck är ett nummer.** Ett omförsök skickar samma nummer och samma innehåll, så att en insats aldrig läggs två gånger.
2. **Inget belopp som servern inte har sagt.** Ett belopp som saknas är inget, aldrig 0. Allt räknas i hela ören.
3. **Klienten avgör aldrig ett utfall.** Den visar det servern har avgjort, och först när planens tid är slut. Knapparna säger vad som är möjligt, men servern har sista ordet.
4. **Saldot är lägets.** Ur svaret på ett kommando läses bara versionen, och knapparna väntar tills läget har nått den. Pausens svar har ingen version: då väntar de tills `me.pausedUntil` har nått svarets.
5. **Ett belopp räknas fram: försäkringens i frågan.** Före svaret bär läget det inte. `forsakringsbelopp` tar halva insatsen på varje egen hand, som kontraktet säger, och `spel/blackjack/prov/klientens-bord.test.ts` kräver att det är precis det servern drar från saldot. Går det inte jämnt ut är beloppet `null`, och då går bara *Nej*. Efter svaret är varje belopp serverns:
   - Medan de andra väljer står det i `me.insurance`, per ruta. Sedan står det i handens `insured`. `handensForsakring` tar det ena eller det andra och lägger aldrig ihop dem.
   - Efter rundan ligger försäkringen i handens `result`, och `insuranceReturn` säger hur mycket av det som är dess. `platsutfall` drar av den delen, och `forsakringsutfall` visar den.
   - **Reserv:** saknas `insuranceReturn` är delen tre gånger beloppet när serverns kort ger dealern blackjack, annars inget. Den gäller en äldre spelserver och ett kvitto från före fältet. Den kan tas bort när spelservern med fältet är utrullad och varje bord har spelat en runda sedan dess.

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
- **Dubbla och Dela syns bara när de står i serverns `legalActions`.** Saldot prövas inte i klienten: räcker det inte säger servern nej, och raden varför. Detsamma gäller *Dubbla insatsen* och *Ja* till försäkring.
- **En sidoinsats** kräver en huvudinsats på samma ruta och stannar vid `sideMax`. *Alla mina rutor* prövas mot varje egen ruta, och saldot ska räcka till alla. En tom lista i `konsol.sido` eller `konsol.alla` betyder att valet inte finns.
- **Ångra** syns när läget säger `me.kanAngra`, också efter *Rensa* och en omladdning. Servern går alltid före klientens minne, också när den säger nej.
- **Reserv för *Ångra*:** saknas fältet, som från en äldre spelserver, syns knappen när en insats ligger, och efter *Rensa* så länge det var det senaste insatskommandot som servern sa ja till i fönstret (`val.rensat`). Då är den borta efter en omladdning. Reserven, `val.rensat` och `harHant` i `bordslage.ts` kan tas bort när spelservern med fältet är utrullad.
- **Pausen** går att ta för alla, också den som tittar eller lämnar bordet. Sedan går bara *Stanna*, *Nej*, *Rensa* och *Lämna bordet*.

## Kön vid ett fullt bord

- Den som saknar ruta köar av sig själv när varje ruta har en ägare och, medan insatserna läggs, en insats. `bild.ko` är `vantar`, också mitt i en runda. När en ruta sedan går att trycka på är den `ledig`, tills spelaren har en egen.
- Servern ger ingen ruta: den ser till att en blir ledig, och spelaren trycker på den.
- Kön har en egen kommandoklient. Ett svar som försvinner låser därför aldrig en knapp. Den vilar i en paus och utan kontakt, och stoppas när bordet stängs.

## Bilden stoppar aldrig bordet

- `bordsvy` tar bara läge, klocka och val. Lägg aldrig till en uppspelare, en film eller ett löfte bland argumenten.
- Ett kort i planen syns från sin tid i `korttider`, ett kort utanför planen direkt. Summan räknas bara på kort som syns. Turen syns från `turnAt` och utfallet från `endAt`.
- Dealerns vända kort och extrakort läses ur planen, för läget bär dem inte förrän pengarna är bokförda.
- En bokförd runda ritas ur kvittot, `me.lastSettlement`, med samma kod som en pågående (`medKvittot` i `bordsvy.ts`): mina händer och dealerns kort, från `endAt`. Andras händer ligger kvar utan utfall för den som såg dem. Ett kvitto för en annan runda ritas aldrig.
- Handens `utfall` och `avgjord()` visar bara det servern har sagt. Saknar kvittot händer, som från en äldre spelserver, visas bara resultatraden.
- En lyssnare som kastar får inte stoppa de andra. Nästa omritning är ställd innan lyssnarna anropas.
- **En scen läser bara `Bordet.scenen`.** Den får en egen kopia av ramen och hörs sist, när bordet är klart med den. `bordsvy`, `klocka` och `tryck` får aldrig veta att den finns.
- **Scenen läser ramen i sin lyssnare.** Nästa ram ersätter den, och `ny` sägs bara en gång. Bordet väntar medan lyssnaren kör, så tungt arbete läggs i en bildruta.
- **En scen som börjar läsa sent räknar sin första ram som `forsta`.** Korten läggs direkt på plats, och ingen rörelse spelas i efterhand.

## Så ritas bordet

- **Ett träd, två ordningar.** Över 860 px ligger rutorna runt filten med sina händer. Från 860 px kommer dealern, sju rutor på rad med summor, den stora handen och konsolen. Under 376 px blir rutorna fyra och tre. Ruta 6 i läget ligger alltid längst till höger, närmast skon, och heter 1 för spelaren: given och turen går från höger till vänster. Numret är samma som scenens plats, 7 minus rutan.
- **Inget täcker grannens kort eller summa på dator.** `handmatt` gör korten smalare när en ruta har delade eller långa händer. Två händer ligger bredvid varandra, tre och fyra i två rader. Summan sitter på kortens nederkant, så att valörerna alltid syns.
- Raden följer rundans netto ur `netto.ts`, och sidoinsatserna står under den. En vunnen hand med en större förlorad sidoinsats är ingen vinst.
- **Lika sägs bara när varje egen hand blev lika.** Går rundan jämnt upp på annat sätt, eller saknas handens utfall, säger raden *Rundan gick jämnt upp*. Den som har försäkrat får handen och försäkringen var för sig under raden, vad nettot än är.
- Raden är två rader hög på telefon också när texten tar en, så att bordet ligger still när beskedet om ett fullt bord kommer.
- Pausens slut tar raden, men aldrig från en hand som spelas eller ett resultat: då står det under. Dagen och klockslaget är webbläsarens.
- Texten vid ett stängt spel gäller också den som tittar. *Din hand avgörs ändå* står under den, bara för den som har en hand. *Se Historik* läggs till när sidan finns (PR 5).
- Tailwind läser klasserna ur texten, så brytpunkterna står utskrivna i `.tsx`. `prov/matt.test.ts` jämför dem med `matt.ts`.
- Radens ordning är stängt, bruten, osäkert, nej, resultat, fas. Medan bordet ansluter igen går den texten före ett vanligt nej, resultatet och fasen, för den senaste bilden ligger kvar. Har inget läge kommit 30 s efter avbrottet, eller efter att bordet öppnades, finns *Ladda om* tills läget kommer, också när den nya anslutningen är öppen. Fler avbrott flyttar inte fram tiden, och ett anslutet bord som är tyst räknas aldrig som sent. Skickas ett osäkert tryck om (`osaker`) medan bordet ansluter igen finns *Ladda om* inte förrän servern har svarat: den hade kommit där *Försök igen* nyss var, och numret hade gått förlorat. Första trycket på *Återanslut* försöker igen, nästa laddar om sidan: ett nej i handslaget ser ut som ett vanligt avbrott, och bara servern vet om den som tittar är utloggad.
- Konsolen skickas in i `PlattBord` som `konsol`, och trycket på en ruta som `onRuta`. Bara rutorna i `bild.konsol.rutor` är knappar, och utan `onRuta` ingen.
- En väntande knapp får `aria-disabled`, aldrig `disabled`, så att fokus stannar. Bokstäverna H och S gäller bara när en knapp i konsolen har fokus.
- **Varje knapp i konsolen har sin fasta plats.** Markerna, knapparna, och *Fler val* med *Mer* är tre kolumner på dator, och på telefon ligger *Fler val* och *Mer* alltid längst ner. *Dubbla* och *Dela* ligger under *Ta kort* och *Stanna*, på dator i markernas kolumn. *Ångra*, *Upprepa* och *Redo* har var sin plats (`PLATS` i `Konsol.tsx`). Den som trycker en gång till på samma punkt får då samma knapp eller ingen. Spärren på 400 ms räcker inte till det. En ny knapp i insatsfönstret får en egen plats.
- **Fler val har inga fasta knappar.** *Rensa* och *Dubbla insatsen* rullar med valen. Med dubbel textstorlek på 320 px är två fasta knappar högre än den luft dialogen lämnar, och då skymmer de det som har fokus.
- **En dialog** stängs när fönstret byts, valet försvinner, anslutningen bryts eller svaret är osäkert. I 400 ms efter att en har öppnats, bytts eller stängts tar bordet inget pektryck. *Dubbla*, *Dela*, *Ja*, *Rensa*, *Fler val*, *Mer* och *Lämna bordet* får aldrig fokus av sig själva.
- **Den stora handen på telefon** är min hand i tur. Medan ett drags kort är på väg är det handen som får dem (`aktuell` i `bordsvy.ts`). Servern spelar en delad rutas högsta nummer först, så hand 1 är sist. Den byts i samma stund som en hands sista kort syns, så raden med delade händer visar varje hands valörer och summa.
- **Fokus hamnar aldrig på sidan.** En ruta slutar vara en knapp när platsen är tagen mitt i en runda, när insatserna stänger och utan kontakt. Hade den fokus tar konsolen över det (`rutfokus` i `Spelbord.tsx`), och det går vidare till nästa knapp som kommer.
- **Skärmläsaren får höra summorna** i ett eget område, mina händer och dealerns: när ett kort har ändrat en av dem, och när min tur öppnar. `lasUpp` tar dem ur bilden, så de sägs aldrig före kortet. Raden säger resten. Den som bara tittar hör inget. Delade händer har var sitt namn: *Hand 1 har 12. Hand 2 har 18*, och *Ruta 4, hand 1* när jag har flera rutor.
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
| `data-knapp` | Varje knapp i konsolen: `mark-<ören>`, `angra`, `upprepa`, `redo`, `hit`, `stand`, `double`, `split`, `ja`, `nej`, `nasta`, `fler` eller `mer`. I dialogerna: `pp-<ören>`, `tp-<ören>`, `alla-<ören>`, `rensa`, `dubblaInsatsen`, `pafyllning`, `paus` och `lamna` |
| `data-hand`, 1 till 4 | En hand i rutan, och på telefon också i raden vid den stora handen, som har `data-delning`. Räkna händer med `[data-ruta] [data-hand]` |
| `data-mark`, i ören | En mark i konsolen eller i *Fler val*. `aria-disabled` när den inte går att välja |
| `data-upplast` | Det skärmläsaren får höra om korten. Syns inte. Stycket i det är nytt varje gång något ska sägas |
| `<output>` | Raden med läget, med rollen `status`. Sekunderna ligger utanför, annars läses de upp varje sekund |

## Att känna till

- Ett nej från servern är `{ kod, begaran }`. Ett 401 eller 403 efter ett försök utan svar behåller numret, för behörigheten prövas innan bordet letar efter numret. Undantaget är koderna i `NEJ_EFTER_KVITTOT` i `kommandon.ts`: en ny 403-kod som bordet ger senare läggs till där.
- Spelservern tar bort rundan ur läget när den är betald, i samma stund som utfallet får synas. Varje läge går därför genom `taEmot`, som använder `behallRundan(forra, nytt)` och behåller planen. Den behåller en runda i fasen `dealer` eller `settled`, för servern visar en avgjord men obetald runda som dealerns tur. I `decisions` kan kort saknas, så då behålls inget. Den som ansluter när rundan redan är betald ser sina egna händer och dealerns kort ur kvittot, men inte andras.
- *Ångra* prövas på två ställen. `regler.ts` kräver en egen ruta och ett öppet insatsfönster, utan paus och utan *Redo*. `tryck.ts` lägger till om något finns att ångra, ur `me.kanAngra`. Finns inget att ångra ändrar servern ingen insats.
- Fälten `me.kanAngra`, `me.insurance` och handens `insuranceReturn` får alla saknas. Webben rullas ut före spelservern, så klienten ska klara ett läge utan dem. Saknas `me.insurance` syns försäkringen vid handen först när alla har svarat.
- Varje tid som skickas in är serverns tid just nu, klockans `nu()`, också till `skapaVantan`. Lägets `serverNow` ställer bara klockan: ett läge som ligger kvar kan vara äldre än en paus som har tagit slut.
- Paketet läser bara `kontrakt/` av speltypen, aldrig kärnan eller spelbordet.
- Rotens `tsconfig.json` hoppar över mappen. `npm run typer` prövar den med mappens egen `tsconfig.json`.
- Proven körs med `node verktyg/prov.ts spel/blackjack/klient`. `prov/lage.ts` bygger lägen, presentationer och ramar åt dem, och `prov/oppnat.ts` ett öppnat bord med ett påhittat nät. `spel/blackjack/prov/klientens-bord.test.ts` kör en hel runda mot den riktiga koordinatorn.

## Ordningen: vad dealern gör

`valjRorelser({ presentation, lage, rader })` svarar med `bord`, korten som låg före planen, och `steg`, ett led per klipp. Med filen som `bakning` går ett steg direkt till dockans `spela`.

- **Momenten vet inget om dealern.** De räknas ur presentationen och läget, så docka och film får samma. `momentUr` bär bara kortets dragnummer. Vad kortet är står i stegets `lagger`, och ett dolt kort har `motiv: null`.
- **Varje kort ligger senast när dess summa syns** (`korttider`). Farten är högst 1,5. Räcker det inte utgår först det som inte krävs, sedan kastas kort, det längsta först.
- **Utan klipp står dealern still.** Kortet kastas eller läggs direkt, och vägarna räknas om, så hon går aldrig till skon för ett kort hon inte kan ge. Kommer en fil inte fram kastar den som spelar upp kortet själv, utan att välja om.
- **Alla vid bordet ser samma klipp.** Slumpen räknas ur spelversion, runda och sändningens nummer, i vilan ur insatsfönstret och tiden. Lägg aldrig ett kort, ett belopp, ett saldo, ett namn eller anslutningens tid i nyckeln.
- **Korten samlas in när nästa insatsfönster öppnas.** Då bär läget inga kort, så skicka med dem som `ligger`.
- **Inget här får ändra eller försena bordet.** `bordsvy` läser det aldrig. Kastar `valjRorelser` lägger den som ritar korten direkt.
- `synligPresentation` tar bort resultatet, så momentet för marker finns men kommer aldrig i dag.
