# Kön

Beställningarna och jobben: studion beställer och köar, dealerworkern hämtar och gör klart. En rad i `studio.jobs` är ett jobb. Köpen (`studio.purchases`) hör också hit, men deras kod kommer i en senare leverans.

## Dörrarna

| Dörr | Släpper ut | För |
|---|---|---|
| `@scout/grund-jobb` | `bestall`, `koa`, `begarAvbrott`, `lasJobb`, `lasBestallningar` | Studion |
| samma | `hamta`, `livstecken`, `vanta`, `klart`, `farRullasUt` | Dealerworkern och utrullningen |
| samma | `oppnaMapp`, `svaraTom`, `lasOppnaMappar` | Dealerworkern, för mapparna på dess disk |
| samma | `JobbFel`, typerna `Personbevis` och `Andamal`, och allt i `./typer` | Servern |
| `@scout/grund-jobb/typer` | Typerna och listorna över jobbtyper, sätt, lägen och felkoder. Ren kod | Alla, också skärmen |
| `@scout/grund-jobb/utfarda` | `utfardaPersonbevis` | Bara `innehall/personer`. `granser.json` nekar andra |

## Reglerna

- **Två klick ger ett jobb.** Samma nyckel ger samma beställning. Samma typ och mål ger samma jobb så länge det är köat eller pågår. Är jobbet redan klart ger bara beställningens nyckel det tillbaka: utan beställning körs allt en gång till. En rutt som ska tåla ett sent klick köar därför med en beställning, eller prövar själv om resultatet redan finns.
- **Bara samma arbete ges tillbaka.** Har jobbet på målet en annan payload, en annan person eller ett annat jobb före sig (`efter`) blir det `pagar_redan`. Två olika listor på samma docka väntar alltså på varandra. Den som köar två steg utan beställning får `pagar_redan` när det förra steg ett är slut men steg två står kvar.
- **I samma beställning jämförs bara payloaden**, och en annan payload blir `annan_bestallning`. Personen jämförs inte: den prövades när jobbet köades, och dealern kan ha fått sin efteråt. Inte heller `efter`: beställningens första steg ges också tillbaka. Ett sent klick med ett bevis för en annan person får alltså beställningens jobb.
- **Målet** är det som jobbet ändrar, till exempel `dealer/<id>/3`: id:n, avtryck, tal på högst nio siffror utan inledande nolla och ord ur `MALORD`, med `/` eller `:` emellan men aldrig båda. Ingen kan ändra ett mål i efterhand. Målen jämförs som text: med `/` och med `:` är det två mål, så en jobbtyp ska alltid skriva sitt mål på samma sätt.
- **Rör jobbet en dealer ska raderingen hitta det.** Det gör den genom jobbets person, beställningens dealer eller ett id i målet. Saknar jobbet både beställning och bevis ska målet därför ha `dealer` eller `person` följt av ett id, annars nekar `koa` med `felformad` och fältet `mal`. Databasen prövar inte det, och inte heller att beviset är dealerns person när beställningen saknas. Ha därför dealerns id i målet också när jobbet har ett bevis.
- **Beviset ska gälla dealerns person.** Databasen prövar det när beställningen och dess jobb skrivs. Fel eller glömd person ger `fel_person`, och inget sparas.
- **En person som raderas eller är raderad** får ingen ny beställning, och inget nytt jobb med bevis eller beställning: `person_raderas`, och inget sparas. Det gäller också ett sent klick med en nyckel som redan har en beställning. Bara jobbet `radera-person` går in. **Ett jobb som bara har dealern i målet nekas inte**, för databasen läser inte målet. Raderingen hittar det och väntar in det, och ett nytt tryck på Radera ber det sluta.
- **Ett begärt avbrott är slutgiltigt.** `klart` nekar då med `avbrutet`, och resultatets rader rullas tillbaka. Undantaget är ett jobb vars köp är skickat: det är betalt, så `livstecken` svarar `kvar`, resultatet sparas och `avbrutet` nekas.
- **Ett betalt jobb köas aldrig om.** Betalt är en typ med `betald`, en typ som koden inte känner, eller ett jobb med en köprad. `vanta` på ett sådant ger `felformad`.
- **Lås först, läs köpet sedan, i två frågor.** En sats som väntar på jobbets rad ser köpen som de var före väntan. Det gäller också en `UPDATE` med `RETURNING`. Låset hålls i en transaktion, därför tar `vanta` en pool och inte en `Las`.
- **Personen är ett bevis, inte ett id.** Beviset gäller en person, ett ändamål och en transaktion. `null` betyder att dealern inte har någon person.
- **Bara id:n, avtryck, tal och koder** i payload, recept och framsteg. `provaKoder` nekar resten. En kod får bara stå i ett fält ur `KODFALT`. Den enda fria texten är beställningens notering.
- **Tiden skickas in** som `nu`. Mappen läser aldrig en egen klocka.
- Mappens egna nej är `JobbFel` med en fast kod, se `fel.ts`. De kan nämna ett fält, aldrig ett värde. Nekar databasen en ny beställning eller ett nytt jobb av ett annat skäl blir det ett `Lagringsfel`, också utan värden. Andra fel ur databasen går vidare orörda: logga dem bara genom `saktDatabasfel`.
- **En öppen rad i `studio.job_workdirs` betyder att filer kan ligga kvar** på arbetarens disk. `oppnaMapp` sparas innan den första filen skrivs, med samma bevis som resten av kön: är jobbet inte arbetarens blir det `forlorat`. `svaraTom` anropas först när mappen är läst och tom, och går också när jobbet är förlorat. Mappen här vet aldrig vad som ligger på disken.
- **Utrullningen** får nej av `farRullasUt` när ett betalt jobb pågår eller väntar. Ett som väntar går att avbryta, och då stoppar det inte.

## Göra klart ett jobb

`klart` anropas **före** resultatets rader, i samma transaktion och efter låsen på person och dealer. Då är det prövat att arbetaren äger jobbet innan något skrivs.

```ts
await transaktion(pool, async (tx) => {
  // 1. Lås personen och dealern.
  await klart(tx, hamtat, { lage: 'klart' }, nu);
  // 2. Skriv resultatets rader. Faller något rullas också klart tillbaka.
});
```

Undantaget är jobbet `radera-person`. `erase_person` kräver att jobbet pågår, så den anropas först och `klart` sist, i samma transaktion. Är något kvar sparas inte jobbet som klart.

Ett nytt försök börjar utan framsteg och felkod. `klart` tar inte emot något framsteg, så det sista steget skickas med `livstecken` före `klart`.

Den som köar flera mål i en transaktion gör det i sorterad ordning efter målet. Annars kan två som köar samma mål låsa varandra.

## Lägga till en jobbtyp

1. Lägg till ordet i `JOBBTYPER` i `typer.ts`.
2. Skriv raden i `jobbtyper.ts`: försök, tidsgräns, lease, betald, om den går att avbryta och vilket ändamål beviset ska ha. En betald typ har alltid ett försök.
3. Skriv raden i `FACIT` i `prov/jobbtyper.test.ts`, med om typen är betald.
4. Behöver payloaden en kod i ett nytt fält läggs fältet i `KODFALT`. Lägg aldrig till ett fält som en människa fyller i: ett förnamn går inte att skilja från en kod.
5. Behöver målet ett nytt ord läggs det i `MALORD`, på samma villkor.

## Det som väntar

Till köpen, 6.4-F5:

- Spärren mot ett nytt köp på ett mål med ett skickat eller oklart köp söker på målet över **alla** jobb, inte bara på det egna jobbet. Ett nytt försök är ett nytt jobb, och köpet står på det gamla.
- En ruta med *Försök igen* skapar en ny nyckel. Den gamla nyckeln ger tillbaka den gamla beställningen med sitt avslutade jobb, och inget körs.

## Det mappen aldrig gör

- Prövar aldrig ett samtycke och läser aldrig en person. Det gör `innehall/personer`.
- Anropar aldrig en leverantör, och rör aldrig spelarnas pengar.
- Skriver aldrig ett namn, fri text eller ett felmeddelande i ett jobb.
- Prövar aldrig behörighet. Det gör rutten.

## Prov

`node prov/databas/kor.ts grund/jobb` kör allt. `prov/hjalp.ts` lägger in jobb och köp förbi koden och håller en transaktion öppen för proven med två anslutningar.
