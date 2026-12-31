# Personer

Personen bakom en dealer. Än så länge finns bara låsen.

| Dörr | Gör |
|---|---|
| `./lagring` | `taPersonlas(tx, personId, lage)` och `taDealerlas(tx, dealerId, lage)`. `lage` är `'ensamt'` eller `'delat'`. Bara för servern |

## Låsen

- Det är samma lås som spärrarna i [databasen](../../grund/databas/LAS-MIG.md) tar (`062`): klass 10 är en person och klass 11 en dealer. Kod och spärrar väntar därför på varandra.
- **Delat** tar den som sparar något om personen eller dealern. Flera kan ha det samtidigt.
- **Ensamt** tar den som ändrar det som de andra räknar med: personens status, dealerns person, nästa nummer på en version, eller det som läggs ut.
- **Ordningen är bolag, person, dealer.** Den som anropar håller den, för funktionerna prövar den inte. Gäller det flera personer eller flera dealrar tas de i id-ordning. I en annan ordning kan två transaktioner vänta på varandra, och databasen fäller då den ena med `40P01`.
- Ta låsen först i transaktionen, före första skrivningen. Spärrarna tar dem annars när raden skrivs, och då kan ordningen bli fel.
- Behövs låset ensamt någon gång i transaktionen: ta det ensamt från början. Två som har det delat och båda vill ha det ensamt väntar på varandra.
- Läs personen eller dealern i en egen fråga efter låset. En fråga som både låser och läser ser det som gällde före väntan.
- Låset släpps när transaktionen tar slut, också när den rullas tillbaka. Ta det före en sparpunkt: rullas den tillbaka släpps ett lås som togs efter den.
- Låset kräver ingen rätt på en tabell. Därför kan `webb` och `dealerworker` ta det, fast de inte får låsa raderna.

## Fel

- Ett id som inte är ett uuid ger `ogiltigt` (422) innan databasen får en fråga. Versaler går bra och ger samma lås.
- **En läsande transaktion nekas** med `ogiltig_transaktion` (503), också för ett delat lås. Den är en ögonblicksbild och visar efter väntan ändå det som gällde före, så låset hade inte skyddat något. Den nekas i stället för att hoppas över tyst, så att ingen tror att den har ett lås. En funktion som anropas både för att läsa och för att skriva frågar själv: `if (tx.lage === 'skriv') await taDealerlas(tx, dealerId, 'delat')`.
- Den som väntar för länge får databasens `55P03`. Gränsen är transaktionens: fem sekunder, eller tre med `STUDIOGRANSER`.

Proven kräver två anslutningar och körs med `node prov/databas/kor.ts innehall/personer`.
