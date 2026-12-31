# Personer

Personen bakom en dealer: en verklig människa som har sagt ja. Här sparas ja:et, här ges beviset som kön kräver, och härifrån raderas personen.

| Dörr | Gör |
|---|---|
| `./lagring` | Allt mot databasen. Bara för servern |
| `./format` | Samtyckets två koder, personens lägen, kortet i listan och svaren om en radering. Ren kod |
| `./kontroll` | Prövar namnet och koderna. Ren kod, också för skärmen |
| `./fel` | `PersonFel` |
| `./samtyckestext` | `SAMTYCKESTEXT`: texten i stycken, med sin version. `UTKAST` är början på en version som inte är godkänd. Ren kod |

| Funktion i `./lagring` | Gör | Roll |
|---|---|---|
| `lasPersoner(db, nu)` | Ett kort per person: `id`, `namn` och `lage`. Den nyaste först, också de raderade | `studio` |
| `lasFilensPersonlage(db, filId)` | Läget för den person som filen hör till, också när filen saknar eget märke. `null` när den inte är någons eller inte finns | `studio` |
| `skapaPerson` | Ny person. Slug görs av id:t, aldrig av namnet | `studio` |
| `lamnaSamtycke` | Sparar ett ja. `ny` är sant bara när raden skrevs nu, och bara då skriver rutten i journalen | `studio` |
| `draTillbaka` | Tar tillbaka `leverantor` | `studio` |
| `kravPerson` | Prövar ja:et och ger beviset till `koa` | `studio`, `dealerworker` |
| `dealerbevis` | Samma sak när bara dealern är känd. `null` när dealern saknar person | `studio`, `dealerworker` |
| `raderingsfoljd` | Läser vad en radering tar, med kvittot | `studio` |
| `borjaRadera` | Trycket på knappen. Köar jobbet `radera-person` | `studio` |
| `korRadering` | Ett varv av jobbet. Enda anropet av `studio.erase_person` | `dealerworker` |
| `knytPerson` | Ger en dealer och dess filer en person i efterhand | `studio` |
| `taPersonlas`, `taDealerlas` | Låsen. `lage` är `'ensamt'` eller `'delat'` | alla som sparar något om dem |

Ingen av dem prövar kontot. Det gör rutten, som också skriver journalen. De läser [filerna](../../grund/filer/LAS-MIG.md) och [kön](../../grund/jobb/LAS-MIG.md).

## Kortet i listan

| `lage` | Betyder |
|---|---|
| `samtycke-saknas` | Inget ja till `bygga-och-visa` räknas: inget är lämnat, det är återkallat eller det gäller ett utkast |
| `bevis-saknas` | Ja:et är lämnat, men bevisfilen saknas eller är på väg bort |
| `klar` | `kravPerson` ger ett bevis för `bygga` |
| `raderas`, `raderad` | Personens status. En raderad har `namn: null` |

- Läget räknas bara i `lasPersoner`, ur samma fråga som `kravPerson` (`LAMNADE`). Räkna det aldrig om på skärmen. Ändras vad som krävs för ett ja: ändra där.
- Kortet är en ögonblicksbild utan lås. Den som sparar något om personen ber ändå om beviset.
- Namnen är bara för Scouts sidor i vyn Utvecklare. Skriv dem aldrig i en logg, en adress eller ett svar till ett bolag.

## Samtycket

- `bygga-och-visa` är det första och krävs för allt. `leverantor` gäller material som skickas till en yttre leverantör, och bara så länge det första gäller.
- Ett ja gäller när det är lämnat, inte är återkallat och har en bevisfil som inte är på väg bort. Utan bevisfil sparas det men ger inget bevis.
- Bevisfilen är av slaget `personer` och har personens märke. Registreras den i samma transaktion som ja:et: ta `taPersonlas(tx, personId, 'ensamt')` allra först.
- **Ett ja till ett utkast räknas aldrig.** Börjar `textversion` med `utkast-` sparas raden, men den ger inget bevis och kortet säger `samtycke-saknas`. Regeln står i `LAMNADE` i `lagring.ts`.
- **Texten är ett utkast tills ägaren har godkänt den.** Vid godkännandet får `SAMTYCKESTEXT` en version utan `utkast-`. Efter det ändras texten aldrig under samma version, för raden i databasen bär bara versionen. En ny text får en ny version, och den gamla texten ligger kvar i filen så länge någon har sagt ja till den.
- **Texten lovar aldrig mer än raderingen gör.** `erase_person` byter namnet på ett annat bolags spel bara när spelet är kryssat, och det står i texten. Ändras raderingen: ändra texten också.
- `textversion` och `satt` är koder som koden själv har. Skicka aldrig något som någon har skrivit: bara formen prövas.
- Bara `leverantor` går att ta tillbaka för sig. Att ta tillbaka det första är en radering.
- **Beviset gäller en person, ett ändamål och en transaktion.** Be om det i samma transaktion som `koa`, och igen i den som sparar resultatet. `kravPerson` ger aldrig ett bevis för att radera.
- **Ett köp hos en leverantör kräver två bevis i samma transaktion:** `bygga` till `bestall` och `leverantor` till `godkannKop`. Dealerworkern tar `leverantor` igen precis före anropet, så ett ja som återkallas medan jobbet står i kön stoppar köpet.
- `dealerbevis` håller dealern till transaktionens slut, också när svaret är `null`. Får dealern sin person medan låset väntar blir det `annan_person` med fältet `dealerId`. Gör då om hela transaktionen.

## En radering

1. Rutan visar `raderingsfoljd`. Ägaren skriver namnet, och kvittot skickas med.
2. `borjaRadera` tar låsen och prövar namnet och kvittot under dem. Har en fil, en dealer eller ett jobb kommit till eller försvunnit blir det `andrad_plan`, och inget är ändrat. Annars får personen läget `erasing`, alla ja återkallas, jobben ombeds sluta och `radera-person` köas. **Det går inte att ångra.** Ett tryck till ger samma jobb, eller ett nytt om det förra är slut. Det ber också de jobb sluta som har köats sedan dess.
3. Jobbet kör `korRadering` varv efter varv. Så länge något är kvar begärs personens alla filer bort, också de publika och de som en låst scen visar. Mellan varven tas filerna ur lagret (`kvarAttRadera`, sedan `markeraRaderad`), och jobbet väntar in andra jobb, mappar, köp och tillstånd.
4. Sista varvet svarar `klar`. Då är namnen tömda, och `klart` körs **sist i samma transaktion**. Är svaret inte `klar` där ska jobbet kasta, så att inget sparas.

`korRadering` tar inga lås själv, för `erase_person` tar bolagens före personens. Anropa den därför först i transaktionen. Ett fel med orsaken `40001` eller `40P01` betyder att hela transaktionen ska köras om.

## Knytningen

- `knytPerson` är för en dealer som fick svaret att ingen person syns, när svaret var fel. Den kräver personens `bygga-och-visa`.
- Tabellen `studio.dealers` ägs av `innehall/dockor`, som läser den här mappen. Därför skickar anroparen med skrivningen. Efteråt läses att varje dealer fick personen.
- Dealrar som delar en rörelse eller en fil knyts i samma anrop. Glöms en av dem kommer nejet **först vid commit**, som databasens eget fel med regeln `motion_copy_follows_dealer` eller `file_person_follows_dealer`. Inget är då sparat. Fånga det runt `transaktion`, inte runt `knytPerson`.
- En dealer med en fil som också står i paketets rörelser går inte att knyta (`file_has_one_person`, `067`). Den filen är allas, så raderingen hade svarat klart med den kvar. Raderna är fasta, så personen får i stället en ny dealer med egna filer.

## Låsen

- Det är samma lås som spärrarna i [databasen](../../grund/databas/LAS-MIG.md) tar (`062`): klass 10 är en person och klass 11 en dealer. Kod och spärrar väntar därför på varandra.
- **Delat** tar den som sparar något om personen eller dealern. Flera kan ha det samtidigt.
- **Ensamt** tar den som ändrar det som de andra räknar med: personens status eller ja, dealerns person, nästa nummer på en version, eller det som läggs ut.
- **Ordningen är bolag, person, dealer.** Den som anropar håller den, för låsen prövar den inte. Gäller det flera personer eller flera dealrar tas de i id-ordning. I en annan ordning kan två transaktioner vänta på varandra, och databasen fäller då den ena med `40P01`.
- Ta låsen först i transaktionen, före första skrivningen. Spärrarna tar dem annars när raden skrivs, och då kan ordningen bli fel.
- Behövs låset ensamt någon gång i transaktionen: ta det ensamt från början. Två som har det delat och båda vill ha det ensamt väntar på varandra. `kravPerson` tar det delat, så den får komma efter `'ensamt'` men aldrig före.
- Läs personen eller dealern i en egen fråga efter låset. En fråga som både låser och läser ser det som gällde före väntan.
- Låset släpps när transaktionen tar slut, också när den rullas tillbaka. Ta det före en sparpunkt: rullas den tillbaka släpps ett lås som togs efter den.
- Låset kräver ingen rätt på en tabell. Därför kan `webb` och `dealerworker` ta det, fast de inte får låsa raderna.

## Fel

- `PersonFel` bär en kod och ibland namnet på ett fält. **Inget fel bär ett namn, en rad eller en fil.** Databasens egna fel byts mot `Lagringsfel` med orsak och regel. Bara ett nej vid commit kommer förbi, och det ska inte loggas helt.
- I låsen ger ett id som inte är ett uuid `ogiltigt` (422) innan databasen får en fråga. De andra funktionerna ger `felformad` (400) med fältet. Versaler går bra och ger samma lås.
- **En läsande transaktion nekas** med `ogiltig_transaktion` (503), också för ett delat lås. Den är en ögonblicksbild och visar efter väntan ändå det som gällde före, så låset hade inte skyddat något. Den nekas i stället för att hoppas över tyst, så att ingen tror att den har ett lås. En funktion som anropas både för att läsa och för att skriva frågar själv: `if (tx.lage === 'skriv') await taDealerlas(tx, dealerId, 'delat')`.
- Den som väntar för länge får databasens `55P03`. Gränsen är transaktionens: fem sekunder, eller tre med `STUDIOGRANSER`.

Proven kräver flera anslutningar och körs med `node prov/databas/kor.ts innehall/personer`. Personerna i dem är påhittade.
