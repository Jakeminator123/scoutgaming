# Spelbordet

Bordets sparade läge, låsen runt varje händelse, klockans körning och beviset för varje sko. Mappen känner inga spelregler: speltypen skickar in sin koordinator och får portar att arbeta mot.

## Dörrarna

| Dörr | Släpper ut | Läses av |
|---|---|---|
| `@scout/grund-spelbord` | Allt i de två andra dörrarna, `skapaBordslager`, `skapaBordskorning`, `lasSkounderlag`, `skapaGlomskeko` och `BordskorningsFel` | Bara `tjanster/spelserver` |
| `@scout/grund-spelbord/portar` | Portarnas typer, `TableError`, `LockSetExceeded`, kedjans och nycklarnas funktioner. Ren kod | Speltypen och minneslagret |
| `@scout/grund-spelbord/uppslag` | `lasBord` och `lasBordForSpel`. Bara läsning | Ytorna, på servern |

Vem som får läsa mappen står i [granser.json](../../granser.json). Proven av speltypen kör mot [minneslagret](../../prov/fixtur/LAS-MIG.md), som har samma portar.

## Tabellerna

| Tabell under `play` | Innehåll |
|---|---|
| `tables` | Bordets fas, öppna runda, spelversion och hemliga tillstånd |
| `rounds`, `shoes` | En rad per runda och sko. De avslutas en gång och är annars fasta |
| `table_members`, `table_presence` | Vem som är med vid bordet, och när spelaren senast syntes |
| `table_receipts`, `table_ticks` | Svaret på varje kommando och klockhändelse. Raderna är fasta |
| `table_audit` | Spelets journal med hashkedja. Raderna är fasta |
| `player_breaks` | Spelarens paus, som bara kan förlängas |
| `presentation_outbox`, `presentation_delivery`, `presentation_receiver` | Utkorgen till visningen. Bort i steg 8 |
| `forget_requests` | Glömskans kö, se [nedan](#glömskans-kö) |

`tables.state` och `shoes.proof` är `json` och `table_audit.payload` är text. Fältens ordning ingår i det som hashas, så spara dem aldrig om i en annan form.

Bordets rad skapas av databasen när ett spel får sin första version. Spelservern skapar aldrig ett bord. Ett bord som ingen har öppnat har `tillstand` lika med `null`.

## Enheten

`runLocked(plan, slag, gor)` är den enda vägen till en skrivning, utom närvaron, utkorgens kvittens och glömskans kö.

1. **Låsen** tas i en bestämd ordning: det globala låset `spel`, borden sorterade med `FOR NO KEY UPDATE`, spelarna med `taSpelarlas`, och sist kedjans lås. Alla är tagna innan arbetet börjar: behörigheten låser kontot, och det kommer efter kedjan.
2. **Behörigheten** svarar före allt annat i ett kommando. Tills svaret är exakt `true` kastar varje skrivning, `receipts.get` och `savepoint`.
3. **Arbetet** görs mot portarna. De kastar när enheten är slut. Vänta in varje anrop: är något inte klart då faller enheten.
4. **Allt sparas, eller inget.** Behövs ett lås utanför planen kastas `LockSetExceeded`, och anroparen börjar om med en större plan. Hållna lås utökas aldrig.

Klockans enhet har varken kvitton eller behörighet, och plånboken tar där bara nycklar av slaget `tick`.

## Läsningen utanför enheten

`read` ställer en fråga i taget direkt på poolen, och varje fråga ser sitt eget ögonblick. Undantaget är `lagesunderlag`.

- **`lagesunderlag(bord, spelare)` ger bordets rad, medlemmarna och spelarens pengar ur samma ögonblick.** Det är en transaktion med `lage: 'las'`. Ska insatser och saldo visas tillsammans läses de här, aldrig med `room` och `funds` var för sig: en insats som sparas mellan två frågor syns annars bara i den ena.
- **Den låser ingen rad,** så ett kommando väntar aldrig på en läsning.
- **Den håller en av poolens anslutningar tills den är klar.** Lägg bara till det som måste höra ihop, och aldrig något annat än frågor till databasen.

## Glömskans kö

`skapaGlomskeko(pool)` är kön med spelare som Sprites ska glömma (`glomskeko.ts`). Den ligger här för att spelservern inte får bära SQL. Vad kön är till för, när den töms och vad ett svar betyder står hos [spelservern](../../tjanster/spelserver/LAS-MIG.md#glömskan).

| Anrop | Gör |
|---|---|
| `lagg` | Skriver begäran. En rad per spelare, slag och dealer: en till ger raden en ny tid, och den behåller sin plats i omförsöken |
| `ta` | Den äldsta raden vars tid har kommit, med `FOR UPDATE SKIP LOCKED`. Nästa försök skrivs i samma sats, så ingen annan server tar raden under anropet |
| `klar` | Raden är gjord, och tiden för det skrivs. Har spelaren bett en gång till under anropet står den kvar |
| `vanta` | Skjuter upp nästa försök |
| `nya` | Begärandena från de senaste tio minuterna, klara eller inte |
| `gjorda` | De som har blivit klara de senaste tio minuterna, hur gammal begäran än är |
| `stada` | Bort med dem som blev klara tidigare än så. En rad som väntar tas aldrig bort |

- Varje anrop är en egen sats direkt på poolen. Kön delar aldrig en transaktion eller ett lås med ett bord.
- Alla tider är databasens, i hela millisekunder. `requested_at` skiljer en begäran från nästa.
- Raden pekar inte på kontot, bolaget eller dealern. Den som tas bort ska ändå bli glömd.

## Felen

| Fel | Betyder |
|---|---|
| `TableError` | Bordet säger nej till spelaren. `code` är en fast kod |
| `WalletDenied` | Plånboken säger nej till spelaren |
| `PlanbokFel` | Bokföringen säger emot anropet. I en dragen runda är det ett driftfel |
| `LockSetExceeded` | Planen räckte inte. Når aldrig spelaren |
| `BordskorningsFel` | Körningen är inte igång, eller bordet vilar efter upprepade fel |
| `PubliceringsFel` | Spelets version gick inte att läsa. `saknas` är bordets fel, `lagring` följer databasens kod |
| `TypeError`, databasfel | Programfel eller driftfel. Blir aldrig ett nej |

Körningen skiljer på driftfel, trängsel, bordsfel och utkorgsfel. Ett bord som faller vilar för sig, och de andra fortsätter.

- **`vidFel` bär felet i `fel`:** bordets första under varvet. Det kan ha text ur databasen. Den som tar emot larmet loggar kod och bord, och skickar aldrig feltexten till en klient. Hälsan bär aldrig någon feltext.
- **Ett `PubliceringsFel` med koden `lagring` och utan orsak är ett driftfel.** Drivrutinen hade då ingen kod, och det betyder att anslutningen är borta.
- **Ett svar som aldrig kommer är ett driftfel.** När poolens `svarMs` går ut kastar drivrutinen `Query read timeout`, utan kod. Det säger inget om bordet, och spärrar det aldrig.
- **Ett varv som hänger syns i `halsa().varvSedan`:** tiden då varvet som pågår började, annars `null`. `failed` blir sant först när varvet har fallit. Den som frågar avgör hur länge ett varv får pågå.

## Reglerna

**Lås och behörighet**
- Kör aldrig ett kommando i en yttre transaktion: `runLocked` kastar, och den yttre rullas tillbaka. Klockans enhet får köras där.
- `behorig` körs efter låsen, får inte ta bordslås och anropas aldrig efter en sparpunkt. Mappen läser inte `grund/konton`: prövningen kommer som argument.
- `globaltLas: false` och `Korningsdelar` finns bara för proven.

**Bordets rad**
- `oppenRundaId` är satt i `running` och `settled`, och `null` bara i `open`.
- `rooms.write` anropar `wallet.syncHands` med `iSpel` innan den ändrar raden.
- Spelversionen byts bara i `open`, utan reservationer och utan händer.
- Versionerna läses ur [publiceringen](../publicering/LAS-MIG.md) med `lasSpelversion` och `lasAktuellVersion`, och bara i `las.ts`. Speltypen får typerna genom `./portar`.

**Pengar**
- Pengar ändras bara genom `wallet`, som är [plånboken](../planbok/LAS-MIG.md) bunden till enhetens lås.
- Vid start: skohändelserna, `rundor.oppna`, `consume` per spelare i id-ordning, sist `engine.start` i kedjan.
- `avrakna` anropas en gång per spelare med hand i rundan, också för den som förlorade allt, i samma transaktion och med samma tid. Sedan `rundor.avgjord`.

**Klockan**
- `not_due` är ett svar och skrivs aldrig.
- `pumpa` sparar alltid för sig, också inne i en transaktion. Vänta inte på den medan du håller ett bords lås eller det globala låset: varvet väntar då på dig tills tidsgränsen går.
- **`vidCommit` och `vidFel` ska svara direkt.** Varvet och `stoppa` väntar på dem utan tidsgräns. Ett löfte som aldrig blir klart stannar klockan för alla bord: dragna rundor avgörs inte, och hälsan visar inget fel. Vänta aldrig på nätet, databasen eller en klient där. Starta arbetet utan att lämna tillbaka löftet, och fånga dess fel själv. `vidObservation` väntas aldrig in.
- `oppet` läses i samma enhet som händelsen. På ett stängt spel öppnar klockan och `next` aldrig ett nytt fönster, och ingen ny runda börjar. En dragen runda spelas klart.
- **`join` och insatserna prövar inte `oppet`.** `join` öppnar bordet, eller binder om ett orört fönster, också på ett stängt spel. Den som släpper in spelaren måste säga nej först. Annars tas insatsen emot, och klockan släpper den när fönstrets tid är slut, utan att något dras.
- **Ett avstängt eller borttaget bolag rör inte spelarnas konton.** Bolagets egna spelare kan fortfarande satsa, så den som släpper in spelaren måste pröva att både spelarens och spelets bolag är aktiva.
- Samma händelse får samma id varje gång: `tickIdOf` räknar det ur den sparade tiden.

**Kedjan**
- Fälten i hashen och deras ordning ändras aldrig. `shoeId` står i en egen kolumn och ingår inte i hashen.
- **`lasSkounderlag` läser bara stycket där den valda skon levde:** från den tidigaste orsaken till skons rader, till och med den betalda starten som stängde den. Kedjans längd spelar ingen roll. Listan och en öppen sko läser ingen kedja.
- **Taket är 10 000 rader.** `rader` är antalet som stycket ska ha. Är `kedja` kortare är stycket avkortat eller så saknas en rad, och då går skon inte att styrka.
- Stycket bär andra bords rader till steg 8, eftersom kedjan är gemensam. Underlaget stannar på servern: skicka bara vidare det som speltypens `provaSkobevis` svarar.

**Visningen**
- Ett fel i visningen når aldrig rundan. Lagret sparar bara utkorgsraden, och den översätts efteråt.

## Bort i steg 8

- Utkorgens tre tabeller, dess portar och `mottagare.ts`.
- Det globala låset, argumentet `globaltLas` och numreringen av kedjan över alla bord.

## Lägga till en port

1. Skriv typen i `typer.ts` och släpp ut den i `portar.ts`.
2. Bygg den i lagret och i minneslagret, `prov/fixtur/bordslager.ts`.
3. Skriv provet i `prov/lagerkontrakt.test.ts`, som kör samma fall mot båda.

## Proven

`node prov/databas/kor.ts grund/spelbord` kör alla. `prov/hjalp.ts` har uppställningen och prövar böckerna efter varje prov. Det som provas körs som rollen `spelserver`, aldrig som ägaren. Prov som behöver den riktiga koordinatorn ligger i `spel/<typ>/prov` eller `prov/fixtur`: den här mappen läser aldrig `spel/`.

## Det mappen aldrig gör

- Tolkar aldrig bordets tillstånd, korten eller en insats. Det gör speltypen.
- Räknar aldrig ett belopp och ändrar aldrig ett saldo själv.
- Prövar aldrig vem som är inloggad, och skickar aldrig något till en webbläsare.
- Lämnar aldrig ut `state`, en öppen skos ordning eller ett rått läge till en yta. Urvalet görs av spelservern.
