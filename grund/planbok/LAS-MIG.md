# Plånboken

Allt som ändrar eller läser spelarnas pengar. Belopp är alltid hela ören, som heltal.

## Dörrarna

| Dörr | Släpper ut | Läses av |
|---|---|---|
| `@scout/grund-planbok` | `taSpelarlas`, `hamtaSpelare`, `lasPlanbok`, `oppnaPlanbok`, och allt i `./regler` | Bara `grund/spelbord` och `tjanster/spelserver` |
| `@scout/grund-planbok/regler` | `WalletDenied`, `PlanbokFel`, `ledgerKey` och plånbokens typer. Ren kod | Speltypen |
| `@scout/grund-planbok/konto` | `skapaSpelare`, `sattSpelarstatus`, `SpelarkontoFel` | Ytorna, på servern |
| `@scout/grund-planbok/rapport` | Spelarens historik, rundor och konto, bolagets och chefens rapport, spelarlistan och pengajournalen. Bara läsning | Ytorna, på servern |
| `@scout/grund-planbok/bocker` | `kontrolleraBocker`, och `kontrolleraNastaSpelare` som driften går genom alla med | Bara `tjanster/spelserver`, och proven |
| `@scout/grund-planbok/bokkontroll` | `Bokkontroll`, svaret om den senaste kontrollen, och `tolkaBokkontroll`. Ren kod | Spelservern och webbens server |

Vem som får läsa dörrarna står under `dorrar` och `rena` i [granser.json](../../granser.json).

## Tabellerna

| Tabell | Innehåll |
|---|---|
| `play.players` | Spelarens bolag, valuta, saldo och läge |
| `play.ledger` | Varje rörelse på saldot. Raderna är fasta |
| `play.wallet_reservations` | En insats som är lagd men inte dragen |
| `play.wallet_hands` | En dragen insats i en öppen hand |
| `play.settlements` | En rad per spelare och avgjord runda. Raderna är fasta |

Webben får bara läsa. Den skapar och spärrar spelare genom databasens två funktioner, `play.create_player` och `play.set_player_status`, som kör med ägarens rätt. De ligger i `grund/databas/schema/`, `010` och `011`.

## Reglerna

- Anroparen äger transaktionen, låsen och sparpunkterna. Plånboken öppnar aldrig en egen anslutning.
- Varje nej hittas i koden, före den SQL som annars hade fallit. Ett fel i `tx.query()` fäller hela transaktionen, också efter en sparpunkt.
- `WalletDenied` är ett nej till spelaren. `PlanbokFel` betyder att bokföringen säger emot anropet. `TypeError` och `RangeError` är programfel. Ett databasfel kastas vidare och blir aldrig ett nej.
- Samma nyckel med samma innehåll ger samma rad i ledgern och drar inga pengar igen. Omspelningen prövas först, före spelarens läge.
- Tillgängligt är saldot minus reservationerna.
- En blockerad spelare får slutföra det som redan är lovat. En stängd öppnas aldrig igen.
- En utbetalning går bara genom `avrakna`, som också skriver raden i `settlements`.
- Varje funktion i `./rapport` anropar `kravLasbevis` före sin första fråga och tar bolaget eller spelaren ur beviset, aldrig ur ett eget argument.
- `netto` är `ater - insats` i spelarens egna svar och `insats - ater` i bolagets och chefens rapport.
- Valutor läggs aldrig ihop.
- `kontrolleraBocker` räknar en dragen insats utan avräkning som ett fel när rundan är över. Rundans läge ägs av `grund/spelbord`, så i bordets senaste runda syns felet först när någon annan i rundan är avräknad, när nästa runda drar sin första insats eller efter ett dygn.
- Driften kontrollerar en spelare i taget, var och en i sin egen transaktion. `kontrolleraBocker` utan spelare läser hela bokföringen i en sats, och den når till slut databasens gräns på 15 sekunder. En ny prövning i `bocker.ts` får därför inte läsa de andras rader när en spelare är vald. Ett prov räknar raderna.
- Bordets senaste insats läser `kontrolleraBocker` med en rad ur indexet `ledger_table_debits`, databasfil `075`. I frågan står bordet som ett intervall och först i ordningen. Skrivs det som en likhet väljer planeraren gärna att gå bakifrån genom hela ledgern, och läser då alla nyare rader när bordet har stått stilla.

## Lägga till en rörelse

1. Lägg till slaget i `play.ledger` och i dess regel för tecknet, i en ny schemafil.
2. Lägg till det i `typer.ts` och `planbok.ts`. Pröva beloppet med `belopp.ts` och nyckeln med `nyckel.ts`. Skriv raden med `bokfor()` i `spelare.ts`, som är den enda satsen som ändrar ett saldo.
3. Skriv fallen i `prov/nekat.test.ts`: för lite pengar, blockerad, stängd och återanvänd nyckel.
4. Räknas slaget in i en runda ska `bocker.ts` räkna med det.

## Lägga till en läsning

1. Skriv den i `historik.ts`, `ekonomi.ts` eller `listor.ts` och släpp ut den i `rapport.ts`.
2. Ge den en rad i `prov/rapport-nekas.test.ts`. En funktion utan rad fäller provet.

## Proven

`node prov/databas/kor.ts grund/planbok` kör alla. `prov/hjalp.ts` har den gemensamma uppställningen.

## Det mappen aldrig gör

- Räknar aldrig i kronor eller marker, och rundar aldrig ett belopp.
- Läser aldrig bordets tillstånd och känner bara till bord, spel och bolag som id:n. Bakgrund, rum och scen hör till publiceringen.
- Prövar aldrig vem som är inloggad. Det gör `grund/konton`, som utfärdar läsbeviset.
- Tar aldrig emot startkrediten eller valutan som argument från webben.
- Når aldrig webbläsaren.
