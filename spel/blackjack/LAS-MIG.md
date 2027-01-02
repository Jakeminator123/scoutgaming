# Blackjack

Reglerna för blackjack och de ord som servern och klienten delar. Formen är gemensam för alla speltyper och står i [mallen](../LAS-MIG.md).

| Del | Innehåll | Nås av andra paket |
|---|---|---|
| `kontrakt/lage.ts` | Typerna för kort, hand, runda och bord, och `synligtLage()`: det spelaren får se | ja |
| `kontrakt/kommandon.ts` | Kommandona som spelaren skickar till bordet, felkoderna, `tolkaKommando()` och `synligtSvar()` | ja |
| `kontrakt/handelser.ts` | Det som har hänt vid bordet, i den ordning dealern visar det, och `synligPresentation()` | ja |
| `kontrakt/ateranslutning.ts` | `reconnectPresentation`: får presentationen visas efter en återanslutning? | ja |
| `kontrakt/skoredovisning.ts` | Svaret på om skon var ärlig, `tolkaSkoredovisning()` och `tolkaSkobevissvar()` | ja |
| `kontrakt/granser.ts` | De tre insatsnivåerna i hela marker, `spelgranser()` som ger dem i ören, och prövningen av språk och nivå | ja |
| `kontrakt/gransnivaer.ts` | Nivåernas namn (Låg, Mellan och Hög) och text. Talen läses ur `granser.ts` | ja |
| `kontrakt/tider.ts` | Spelarens tid och rörelsernas tid, och `speltider()` som ger dem med spelversionens namn. Rörelsernas är räknade ur rörelsepaketets lista. Tiden för ett kort med överlapp står bredvid och används inte än | ja |
| `kontrakt/hand.ts` | `handsumma()` och `arBlackjack()`. Kärnan och klienten räknar med samma kod | ja |
| `kontrakt/handlingar.ts` | Det en dealer ska kunna göra: stadium, vilket mål som ska finnas och om en runda kräver det | ja |
| `kontrakt/onskan.ts` | En regissörs önskan om dealerns stämning. Den gör en variant vanligare och når aldrig utfallet, saldot eller skon. Ingen väg in finns än | ja |
| `karna/sko.ts` | Skons regler och hur många kort som måste finnas kvar före en runda | nej |
| `karna/runda.ts` | Handens och rundans regler | nej |
| `karna/skobevis.ts` | Beviset för att skons ordning låstes före första kortet och inte ändrades | nej |
| `karna/regler.ts` | `newGame`, `step` och `publicView`: kommando in, nytt läge, händelser och effekter ut | nej |
| `spelbord/` | Bordet på servern: kommandon, klockhändelser, avräkning, spelversion och skobevis | bara genom `./spelbord`. `./spelbord/spelversion` är en smal dörr för den som bara ska pröva talen i en spelversion, till exempel studion, som aldrig får nå plånboken |
| `spelbord/provhand.ts` | Tolv fasta händer med fasta kort, ett steg i taget | bara genom `./spelbord/provhand` |
| `prov/` | Proven för alla delar | nej |

`klient/` är ett [eget paket](klient/LAS-MIG.md).

## Reglerna

**Skon**
- Åtta lekar, 416 kort. Det första kortet bränns.
- Skärkortet nås när 312 kort har lämnat skon, det brända inräknat. Rundan spelas då klart, och nästa runda får en ny sko.
- Räcker inte korten säkert för nästa runda byts skon före given. Den blandas aldrig om mitt i en runda.

**Insats och giv**
- Bordet har sju platser, och minst en måste ha en huvudinsats. En insats är en summa av bordets marker, och huvudinsatsen ligger mellan nivåns `min` och `max`.
- En sidoinsats kräver en huvudinsats på samma plats och får vara högst `sideMax`.
- Korten delas från höger till vänster. Dealern får ett öppet kort och sist ett dolt.

**Sidoinsatser**, avgjorda direkt vid given

| Perfect Pairs, spelarens två kort | Betalar | 21+3, de två korten och dealerns öppna | Betalar |
|---|---|---|---|
| Samma valör och färg | 25:1 | Tre lika i samma färg | 100:1 |
| Samma valör, båda röda eller båda svarta | 12:1 | Färgstege | 40:1 |
| Samma valör, en röd och en svart | 6:1 | Tre lika | 30:1 |
| | | Stege, med ess lågt eller högt | 10:1 |
| | | Samma färg | 5:1 |

**Försäkring**
- Erbjuds när dealerns öppna kort är ett ess. Den kostar halva insatsen och betalar 2:1 om dealern har blackjack.
- Med ess eller tio öppet tittar dealern på det dolda kortet. Är det blackjack slutar rundan direkt.

**Spelarens val**
- Handen längst till höger spelas först.
- Kort och stanna går alltid. Dubbla går på de två första korten, också efter en delning, och ger exakt ett kort.
- Dela går på två kort med samma valör eller två kort värda tio, till högst fyra händer per plats.
- Delade ess får ett kort var och är sedan klara.
- En delad hand kostar en ny huvudinsats. Sidoinsats och försäkring följer aldrig med till den nya handen.
- En hand som når 21 är klar. Det går inte att ge upp en hand.

**Dealern och utbetalningen**
- Dealern stannar på 17, också mjuk 17. Har alla händer blackjack eller mer än 21 tar dealern inga fler kort.
- Blackjack betalar 3:2. Två kort som blir 21 efter en delning är en vanlig 21 och betalar 1:1.
- En vinst betalar 1:1 och lika ger insatsen tillbaka. En hand över 21 förlorar alltid, även när dealern spricker.
- Utbetalning och försäkring kan sluta på en halv marker, alltså 50 ören.

## Spelbordet

Dörren `@scout/spel-blackjack/spelbord` är för spelservern. Den som publicerar ett spel läser `provaRegler`.

| Fil | Gör |
|---|---|
| `koordinator.ts` | `skapaKoordinator`: kommandon, klockhändelser, låsplaner och läget |
| `avrakning.ts` | En rad per spelare med hand i rundan, ur händerna och kärnans utbetalningar |
| `spelversion.ts` | `regler` gör en fryst version till bordets regler. `provaRegler` ger talen när ett spel publiceras |
| `typer.ts` | Bordets sparade tillstånd och utkorgsradens innehåll |
| `oversattare.ts` | Utkorgsrad till presentation. Bort i steg 8 |
| `skoavslut.ts`, `skobevis.ts` | Vad kedjan säger om hur skon stängdes, och prövningen av beviset mot den |

Bordet är ren kod. Det når databasen bara genom portarna i [`grund/spelbord`](../../grund/spelbord/LAS-MIG.md), där också ordningen för lås och pengar står.

- **Valutan prövas vid `join`**, före första skrivningen, eftersom det är enda vägen till en plats. Fel valuta ger `WRONG_CURRENCY`.
- **Avräkningen binder aldrig en ny version.** Det gör nästa fönster. Går versionen inte att använda står bordet kvar i `settled` med rätt pengar.
- **En insats som inte är delbar med 100 ören nekas** med `LIMITS`, innan kärnan anropas.
- **Kvittot skrivs i avräkningens enhet.** `lastSettlement` får spelarens egna händer och dealerns alla kort när pengarna bokförs, aldrig tidigare, och beloppen är de bokförda. Ett bord som sparades före dealerns kort ger en tom lista. `prov/kvitto.test.ts` jämför kvittot med avräkningen, kedjan och saldot.
- **Ett stängt spel** släpper insatser som är lagda men inte dragna och börjar ingen ny runda. En dragen runda spelas klart, och ingen hindras från att lämna. `join` och insatserna nekas inte här: det gör den som släpper in spelaren.
- **Ett tomt bord i ett stängt spel** håller inte klockan vaken, men prövas varje lugnt varv så att fönstret öppnas när spelet gör det.
- **Svaret på ett kommando** säger aldrig något om en annan spelares pengar.
- **Läget bär insatserna, platserna och spelarens pengar ur samma ögonblick.** Allt det kommer ur `read.lagesunderlag`. Versionens regler och närvaron läses för sig efteråt.
- **Kedjan** får bara de fält som kommandot använder, för dess rader går aldrig att ta bort.
- **Fel under en runda** kastas ut ur enheten och försöks igen. Bara ett nej från plånboken blir `blocked`, och bara i försäkringen och när fönstret stänger.
- **Visningen kan inte nå rundan.** Koordinatorn sparar vyn före och efter, och anropar aldrig `presentationEvents`.
- **`handNr` ges när handen skapas.** Vid en delning behåller den första handen sitt nummer, och den nya får platsens nästa lediga.
- **En yta firar aldrig på `outcome`.** En försäkrad, förlorad hand är `win` när dealern har blackjack. Läs `insats` och `ater`.
- **En sko prövas mot sitt eget stycke av kedjan,** från trycket som startade dess första runda till och med den betalda starten som stängde den. Hur lång kedjan är spelar ingen roll. Stycket måste vara obrutet och ha raderna som öppnade och stängde skon, annars är svaret `incomplete`. En ändrad rad i stycket ger `failed`.
- **Skobeviset har en känd gräns till steg 8:** stycket är högst 10 000 rader, med alla bords rader under skons tid. Uppmätt ger en runda 13–14 rader med en plats och 37–64 med sju, och en hel sko omkring 440–880. Står en sko öppen länge medan andra bord spelar mycket kan stycket bli längre, och då svarar just den skon `incomplete` med `audit_incomplete`.
- `prov/bordshjalp.ts` ger proven ett bord med fast slump och en klocka som provet ställer: `nyttBord()` i minnet och `bordMot(lager)` mot vilket lager som helst.
- `prov/databashjalp.ts` ger proven ett utlagt spel i databasen, genom publiceringens egen kod, och prövar böckerna efter varje prov. Paketets prov körs därför av `prov/databas/kor.ts`.
- `prov/klusterhjalp.ts` ger proven en egen databasserver som går att starta om, och bordet i en process (`prov/bordsprocess.ts`) som går att döda när insatsen är dragen, mitt i avräkningen eller efter commit.

## Provhanden

Dörren `@scout/spel-blackjack/spelbord/provhand` är för den som vill visa en hel hand utan bord, konto eller databas. `PROVHANDER` är listan, och `provhand({ id, steg, startAt })` ger läget och presentationen i ett steg.

- **Reglerna är de riktiga.** Korten ligger i en fast ordning och går genom `Round` i kärnan. Varje steg är det svar en spelare får av koordinatorn, och `prov/provhand.test.ts` jämför dem.
- **Stegen** räknas från 1: given, ett per drag, avräkningen och nästa insatsfönster, där korten samlas in. Ett okänt id eller steg kastar `RangeError`.
- **Det dolda kortet** finns inte i något svar före steget där det vänds. Därför hämtas ett steg i taget, och modulen får aldrig följa med till webbläsaren.
- **En ny hand** är en rad i `HANDER`. Det dolda kortet är handens enda klöver, och ingen annan har dess valör. Annars hittar provet inte en läcka.
- **Klippen** prövas i `prov/ordningen.test.ts`: alla händerna mot standardschemat, utan klipp och med ett val som kastar.

Se händerna i [scenen En hand](../../prov/klick/LAS-MIG.md#scenen-en-hand).

## Det som lämnar servern

Allt till en klient går genom ett urval i `kontrakt/`. Urvalet skriver av fälten i sin lista och prövar dem. Klienten kör samma urval på det som kommer.

| Urval | Fel kastas som `KontraktFel` med koden |
|---|---|
| `synligtLage`, `synligPresentation` | `lage_ogiltigt` |
| `tolkaKommando` | `kommando_ogiltigt` |
| `synligtSvar`, `tolkaSkoredovisning`, `tolkaSkobevissvar` | `svar_ogiltigt` |

Rundan är avgjord innan pengarna är bokförda. Klockhändelsen `round.settle` bokför dem, och till dess är bordets `phase` `round`:

| Läge | Det spelaren ser |
|---|---|
| Rundan spelas | Inget resultat och inget om sidoinsatserna. Av dealerns kort bara det öppna |
| Avgjord, inte bokförd | Detsamma, visat som dealerns tur utan val |
| Bokförd, `phase` är `settled` | `round` är `null`. Rundan står i `me.lastSettlement`: insatsen, det som kom tillbaka, spelarens egna händer med utfallet och dealerns alla kort |

- **Kvittot `me.lastSettlement`** har händerna i `hands` och dealerns kort i `dealer`, med samma form som i `round`, så att en avräknad hand ritas med samma kod som en pågående. Det står kvar tills spelarens nästa runda är bokförd. Så länge `phase` är `round` fäller urvalet ett kvitto för rundan på bordet, och alltid en hand utan utfall. Ett läge som sparades innan `hands` och `dealer` fanns saknar dem.
- **Ångra och försäkringen** har tre fält som får saknas. Spelbordet fyller dem och klienten läser dem. Bara läget bär dem: ingen insats, reservation eller utbetalning räknas ur dem. `prov/angra-forsakring.test.ts` prövar dem mot bordet.

  | Fält | Säger | Skickas | Saknas |
  |---|---|---|---|
  | `me.kanAngra` | Om *Ångra* har något att ta tillbaka i fönstret, också efter *Rensa* och en omladdning. Inget om tiden, pausen eller *Redo* | Alltid. Sant bara medan insatserna är öppna, och bara när ett steg skiljer sig från det som ligger på spelarens rutor nu | Spelservern är äldre |
  | `me.insurance` | Spelarens eget svar medan de andra väntar: `insats` per egen ruta, och en tom lista för nej | Från svaret tills alla har svarat, bara till spelaren själv | Inget svar än (`insuranceDue`), alla har svarat (handens `insured` gäller), eller äldre spelserver |
  | Handens `insuranceReturn` | Den del av `result` som försäkringen gav, 0 utan försäkring | I kvittot. Kärnan skriver den när rundan avgörs, och urvalet stryker den till dess att pengarna är bokförda: den säger att dealern har blackjack | Före bokföringen, eller när en äldre spelserver avgjorde rundan |

- **Ett svar om försäkring står aldrig på en hand i `round` medan `round.phase` är `insurance`.** Rundan är densamma för alla vid bordet, så urvalet fäller läget. Det fäller också ett `me.insurance` med en ruta som inte är spelarens.
- **Presentationen** bär aldrig `settle` eller försäkringens belopp tillbaka. Dealerns vända kort och extrakort följer med, för rörelsen behöver dem.
- **Ett nytt fält syns inte av sig självt.** Skriv det i typen och i urvalet, och bestäm om det säger något om utfallet före bokföringen. Då döljs det till dess.
- **Ett nytt fält får saknas i både typen och urvalet.** Webben rullas ut vid varje merge och spelservern för hand, och en gammal flik kan stå öppen. Den nya klienten gör då som förut, och den gamla läser aldrig ett fält den inte känner. Ta aldrig bort ett fält, och byt aldrig vad det betyder, så länge en utlagd klient läser det.
- **Ett dolt kort som ändå finns i läget fäller det.** Urvalet lagar aldrig ett läge som är fel.
- **En ny felkod** står i `FELKODER` om spelaren får se den, annars i `INTERNA_KODER`. `prov/kommandon.test.ts` läser koderna ur koordinatorn, kärnan och plånboken och fäller en som saknas.

**Klienten försöker om med samma `commandId`.** Uteblir svaret, eller kommer 503, kan kommandot redan vara utfört. Klienten skickar då samma kommando igen, med samma `commandId` och samma innehåll, tills den får ett annat svar än 503. Nästa kommando väntar. Ett nytt id kan ge en insats till. Samma id med annat innehåll nekas med `REQUEST_REUSED`.

## Det mappen aldrig gör

- `kontrakt/` läser aldrig `karna/` eller `spelbord/`. Webbläsaren får det som ligger där.
- `karna/` och `kontrakt/` läser aldrig en klocka, ett nät, en databas eller miljön. Slumpen skickas in. `npm run typer` prövar dem utan typer för Node och webbläsare, se `tsconfig.ren.json`.
- Kärnan ändrar aldrig ett saldo. Den lämnar effekter som någon annan utför.
- Skons ordning och dealerns dolda kort skickas aldrig till en klient. Bara `publicView` och `publicEvents` får lämna kärnan, och bara genom [urvalen](#det-som-lämnar-servern) når de en klient.
- Kärnan känner inga nivåer. Den som anropar `step` skickar spelversionens gränser, i hela ören enligt [Enheten](#enheten). Saknas ett av talen nekas starten.

## Enheten

En marker är 100 ören. Nivåerna står i hela marker i `ROOM_LIMIT_PRESETS`, eftersom det är så de visas. Allt annat är hela ören.

| Var | Enhet |
|---|---|
| `ROOM_LIMIT_PRESETS` och `roomLimitProfiles()` | Hela marker. Bara för den som visar nivåerna |
| `spelgranser()`, spelversionen (kolumnerna som slutar på `_minor`), bordet, kärnan och plånboken | Hela ören |

- **`spelgranser()` är den enda omräkningen.** Den som publicerar får talen därifrån, och sedan räknar ingen om dem. `prov/granser.test.ts` fäller en andra omräkning i `kontrakt/`, `karna/` eller `spelbord/`, och en gräns som blir hundra gånger fel åt något håll.
- **Kärnan känner ingen enhet.** Gränser, insatser, täckning och effekter har samma, och den som anropar `step` skickar alla i ören. De inspelade rundorna i `prov/` räknar i små hela tal, och det är samma kod.
- **En insats ska vara delbar med 100.** Då är försäkringen, som är halva insatsen, och 3:2 alltid hela ören. Varje gräns och varje marker är det, men kärnan prövar det inte. Det gör `spelbord/`.

## Lägga till en regel

1. **Skriv provet först**, i `prov/regler.test.ts`, `sidoinsatser.test.ts` eller `delning.test.ts`. Lägg korten så att regeln avgör handen, räkna beloppet för hand och se provet falla.
2. **Behöver klienten ett nytt ord**, till exempel en handling eller ett fält? Skriv det i `kontrakt/lage.ts`. Kontraktet går in före koden som använder det.
3. **Skriv regeln på ett ställe:** handen i `runda.ts`, skon i `sko.ts`, och kommandon, debiteringar och händelser i `regler.ts`.
4. **Kan en hand nu ta fler kort?** Räkna om `roundCardReserve` och ge `SHOE_RESERVE_POLICY` ett nytt nummer. Texten i `SHOE_RULES` är en del av varje sparat skobevis, så en ändring där kräver att gamla bevis fortfarande går att pröva.
5. **Kör `npm run prov -- spel`.** Blir ett utfall med fast frö rött har regeln ändrat spelet. Rätta aldrig utfallet för att bli grön. Är ändringen beslutad byts utfallen, och PR:en säger vilken regel som ändrade dem.

## Dealerns handlingar

- Listan är densamma för dockan och filmen. Stadiet läses ur handlingen och sparas aldrig för sig.
- Målet är plats 1 till 7, hand 1 till 4, kortets nummer i handen och riktning. Utan plats gäller klippet dealern eller hela bordet. Ett kort till en plats säger alltid vilken hand, också hand 1. Undantaget är `ratta-kort`, där paketet inte säger handen.
- `hand-hem` är handens väg hem från ett lagt kort, och målet är det kortet. Den och `ratta-kort` ligger i stadiet TILLBAKA, som står kvar tills ägaren har svarat på fråga 7 i målbilden.
- **En ny handling** skrivs i `kontrakt/handlingar.ts`. Typkontrollen kräver då dess rad, och `prov/handlingar.test.ts` att den står i facit.
- **`kravs`** betyder att en runda inte går att spela utan handlingen. `prov/handlingar.test.ts` har facit, och kräver att listan har en film med nivå för var och en. En film utan nivå är parkerad och räknas inte.
- **Klippen** läser provet ur rörelsepaketets lista, `@scout/innehall-rorelser/paket/lista`. Så skrivs den om: [innehall/rorelser](../../innehall/rorelser/LAS-MIG.md). Antalet klipp är inte låst, så inget prov räknar dem. En film utan handling hoppas över här och räknas i listans kvitto.

## När ett nytt rörelsepaket tas in

`node verktyg/prov.ts spel/blackjack` spelar hela rundor på paketets lista, utan paketet på datorn. Rundorna står som händelser i `prov/provrundor.ts`, aldrig som filmer, och räkningen i `prov/tackning.ts`.

- **Utskriften** har en rad per runda (steg, andel med film, längd och vad som saknar film), handlingarna som rundorna behöver och minsta spelbara mängd per handling. Marker begärs bara i en runda, och väntan räknas inte.
- **Grönt, men andra tal:** paketet har andra filmer. Jämför utskriften med den förra och skriv skillnaden i PR:en. En lucka som paketet nu fyller försvinner av sig själv.
- **Rött, "ingen film":** paketet saknar en film som en vanlig runda måste ha. Bara marker, försäkringsmarker och en delning från en annan hand än den närmast före får sakna film.
- **Rött, "filmen finns men går inte att nå":** ingen följd av filmer leder dit. Felet säger runda och steg. Det säger också när handen inte når skon efteråt, eller inte når vilan vid en lucka.
- **Rött om kort i kedjan:** filmen som gör vändningen, titten eller delningen tar och lägger inte det kort som den ska.
- **Rött om `kravs`:** grundrundorna behöver en handling som kontraktet säger går att vara utan. Ändra `kontrakt/handlingar.ts` och facit i `prov/handlingar.test.ts`.
- **Rött om `leadMs`, `cardMs` eller `KORT_MED_OVERLAPP_MS`:** paketet har en film som är för lång för bordets tid. Felet säger vilket tal och vilken film. Utskriften från `prov/tider.test.ts` ger talet uppåt till hela hundratal: skriv det i `kontrakt/tider.ts`. Har filmerna blivit kortare växer bara marginalen, och talen får stå kvar. Ett kort utan film med överlapp fäller inget: det går över skon, ryms i `cardMs` och står på raden "Utan överlapp" i utskriften. Höj inte `KORT_MED_OVERLAPP_MS` för det. Ett publicerat spel behåller sina frysta tal tills det publiceras om.
- **Rött om fart 1,5:** flera rörelser i samma svep tar för lång tid tillsammans. Höj `leadMs`.

**Behöver koden ändras?** Inte för fler filmer, färre filmer som rundorna klarar sig utan, nya skarvar i en film med kort, eller slutet av en giv som egen film. Inte heller när klippen som drar nästa kort på hemvägen saknas, eller när draget ligger först i given. Koden ändras när:

- paketet har ett nytt slags id. Det får en rad i `paket/tolka.ts`, och en ny handling skrivs i kontraktet
- vilan eller skon har fått en annan nyckel, eller en ny handling ska binda ihop två steg. Båda står överst i `paket/graf.ts`
- en film utan kort har fått en skarv. Då räknas steget som gjort redan i filmens första bit

Ett kort är säkert när nästa händelse redan är bestämd: inne i given, och det första av de två korten efter en delning. Bara då får handen dra nästa kort på hemvägen. Annars går den till skon, och till vilan när en spelare ska välja.

## Ändra en insatsnivå

- Talen står på en plats, `ROOM_LIMIT_PRESETS`, och skrivs ut en gång till för hand i `prov/granser.test.ts`.
- En ny nivå läggs i typen `Gransniva`. Typkontrollen kräver sedan dess tal i `granser.ts` och dess namn i `gransnivaer.ts`.
- En ändring gäller från nästa publicering. En publicerad spelversion behåller sina frysta tal.
