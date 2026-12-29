# Blackjack

Reglerna för blackjack och de ord som servern och klienten delar. Formen är gemensam för alla speltyper och står i [mallen](../LAS-MIG.md).

| Del | Innehåll | Nås av andra paket |
|---|---|---|
| `kontrakt/lage.ts` | Typerna för kort, hand, runda och det spelaren får se | ja |
| `kontrakt/granser.ts` | De tre insatsnivåerna i hela marker, och prövningen av språk och nivå | ja |
| `kontrakt/gransnivaer.ts` | Nivåernas namn och text. Talen läses ur `granser.ts` | ja |
| `kontrakt/tider.ts` | Spelarens tid och rörelsernas tid. Rörelsernas är provtal till etapp 5 | ja |
| `karna/sko.ts` | Skons regler och hur många kort som måste finnas kvar före en runda | nej |
| `karna/runda.ts` | Handens och rundans regler | nej |
| `karna/skobevis.ts` | Beviset för att skons ordning låstes före första kortet och inte ändrades | nej |
| `karna/regler.ts` | `newGame`, `step` och `publicView`: kommando in, nytt läge, händelser och effekter ut | nej |
| `prov/` | Proven för båda delarna | nej |

`spelbord/` och `klient/` kommer senare och står i `vantar` i [granser.json](../../granser.json).

## Reglerna

**Skon**
- Åtta lekar, 416 kort. Det första kortet bränns.
- Skärkortet nås när 312 kort har lämnat skon, det brända inräknat. Rundan spelas då klart, och nästa runda får en ny sko.
- Räcker inte korten säkert för nästa runda byts skon före given. Den blandas aldrig om mitt i en runda.

**Insats och giv**
- Bordet har sju platser, och minst en måste ha en huvudinsats. Insatser är hela marker, och huvudinsatsen ligger mellan nivåns `min` och `max`.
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
- Utbetalning och försäkring kan sluta på en halv marker.

## Det mappen aldrig gör

- `karna/` och `kontrakt/` läser aldrig en klocka, ett nät, en databas eller miljön. Slumpen skickas in. `npm run typer` prövar dem utan typer för Node och webbläsare, se `tsconfig.ren.json`.
- Kärnan ändrar aldrig ett saldo. Den lämnar effekter som någon annan utför.
- Skons ordning och dealerns dolda kort skickas aldrig till en klient. Bara `publicView` och `publicEvents` får lämna servern.
- Kärnan känner inga nivåer. Den som anropar `step` skickar spelversionens gränser, omräknade till marker enligt [Enheten](#enheten). Saknas ett av talen nekas starten.

## Enheten

Kärnan räknar i marker. Spelversionen och plånboken räknar i hela ören, i kolumnerna som slutar på `_minor`. En marker är 100 ören. Den som anropar `step`, alltså `spelbord/`, räknar om åt båda hållen:

| Till eller från kärnan | Kärnans enhet | Omräkning |
|---|---|---|
| Gränserna `min`, `max` och `sideMax` | hela marker | spelversionens ören delat med 100 |
| Insatserna i `start` | hela marker | ingen, spelaren satsar marker. Reservationen i plånboken är insatsen gånger 100 |
| Täckningen, `available` och `reserved` | marker, en reserverad försäkring kan vara halv | plånbokens ören delat med 100 |
| Beloppet i varje effekt | marker, försäkring och utbetalning kan vara halva | gånger 100 innan det når plånboken |

Skicka aldrig in ören. En försäkring på en udda insats blir då ett halvt öre, som plånboken nekar, och en utbetalning blir det först när rundan redan är avgjord. `prov/granser.test.ts` visar båda fallen.

## Lägga till en regel

1. **Skriv provet först**, i `prov/regler.test.ts`, `sidoinsatser.test.ts` eller `delning.test.ts`. Lägg korten så att regeln avgör handen, räkna beloppet för hand och se provet falla.
2. **Behöver klienten ett nytt ord**, till exempel en handling eller ett fält? Skriv det i `kontrakt/lage.ts`. Kontraktet går in före koden som använder det.
3. **Skriv regeln på ett ställe:** handen i `runda.ts`, skon i `sko.ts`, och kommandon, debiteringar och händelser i `regler.ts`.
4. **Kan en hand nu ta fler kort?** Räkna om `roundCardReserve` och ge `SHOE_RESERVE_POLICY` ett nytt nummer. Texten i `SHOE_RULES` är en del av varje sparat skobevis, så en ändring där kräver att gamla bevis fortfarande går att pröva.
5. **Kör `npm run prov -- spel`.** Blir ett utfall med fast frö rött har regeln ändrat spelet. Rätta aldrig utfallet för att bli grön. Är ändringen beslutad byts utfallen, och PR:en säger vilken regel som ändrade dem.

## Ändra en insatsnivå

- Talen står på en plats, `ROOM_LIMIT_PRESETS`, och skrivs ut en gång till för hand i `prov/granser.test.ts`.
- En ny nivå läggs i typen `Gransniva`. Typkontrollen kräver sedan dess tal i `granser.ts` och dess namn i `gransnivaer.ts`.
- En ändring gäller från nästa publicering. En publicerad spelversion behåller sina frysta tal.
