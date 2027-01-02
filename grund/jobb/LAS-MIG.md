# Kön

Beställningarna och jobben: studion beställer och köar, dealerworkern hämtar och gör klart. En rad i `studio.jobs` är ett jobb. En rad i `studio.purchases` är ett köp hos en leverantör: studion godkänner det, dealerworkern skickar det och skriver hur det slutade. **Köp är avstängt**, se *Öppna spärren*.

## Dörrarna

| Dörr | Släpper ut | För |
|---|---|---|
| `@scout/grund-jobb` | `bestall`, `koa`, `begarAvbrott`, `lasJobb`, `lasPayload`, `lasBestallningar` | Studion |
| samma | `planera`, `godkannKop`, `kopLage`, `lasKop`, `redUt` | Studion, för köpen |
| samma | `raknaKvarHosLeverantor` | `innehall/personer`, som ger den personens dealrar. En yta frågar där |
| samma | `hamta`, `livstecken`, `vanta`, `klart`, `farRullasUt` | Dealerworkern och utrullningen |
| samma | `skickaKop`, `lasLetuppgift`, `sparaHittad`, `avslutaKop` | Dealerworkern, för köpen |
| samma | `oppnaMapp`, `svaraTom`, `lasOppnaMappar` | Dealerworkern, för mapparna på dess disk |
| samma | `JobbFel`, typerna `Personbevis` och `Andamal`, och allt i `./typer` | Servern |
| `@scout/grund-jobb/typer` | Typerna och listorna över jobbtyper, sätt, lägen och felkoder. Ren kod | Alla, också skärmen |
| `@scout/grund-jobb/utfarda` | `utfardaPersonbevis` | Bara `innehall/personer`. `granser.json` nekar andra |

## Reglerna

- **Två klick ger ett jobb.** Samma nyckel ger samma beställning. Samma typ och mål ger samma jobb så länge det är köat eller pågår. Är jobbet redan klart ger bara beställningens nyckel det tillbaka: utan beställning körs allt en gång till. En rutt som ska tåla ett sent klick köar därför med en beställning, eller prövar själv om resultatet redan finns.
- **Bara samma arbete ges tillbaka.** Har jobbet på målet en annan payload, en annan person eller ett annat jobb före sig (`efter`) blir det `pagar_redan`. Två olika listor på samma docka väntar alltså på varandra. Den som köar två steg utan beställning får `pagar_redan` när det förra steg ett är slut men steg två står kvar.
- **En tagning har ett `kapa-tagning` i taget.** Målet är `dealer/<id>/tagning/<id>`, utan snittversionen. Ett annat snitt medan jobbet går ger därför `pagar_redan`, och det är rätt: klippen ur det första sparas klart, och sedan går det nya att köa.
- **Ett klipp har ett `rakna-kort` i taget.** Målet är `dealer/<id>/klipp/<källklippets id>`, utan korten. Andra kort ur samma klipp medan jobbet går ger `pagar_redan`.
- **Ett dockbygge har ett `bygg-docka` i taget.** Målet är `dealer/<id>/bygge/<id>`, utan steget. Ett annat steg medan jobbet går ger `pagar_redan`.
- **I samma beställning jämförs bara payloaden**, och en annan payload blir `annan_bestallning`. Personen jämförs inte: den prövades när jobbet köades, och dealern kan ha fått sin efteråt. Inte heller `efter`: beställningens första steg ges också tillbaka. Ett sent klick med ett bevis för en annan person får alltså beställningens jobb.
- **Målet** är det som jobbet ändrar, till exempel `dealer/<id>/3`: id:n, avtryck, tal på högst nio siffror utan inledande nolla och ord ur `MALORD`, med `/` eller `:` emellan men aldrig båda. Ingen kan ändra ett mål i efterhand. Målen jämförs som text: med `/` och med `:` är det två mål, så en jobbtyp ska alltid skriva sitt mål på samma sätt.
- **Rör jobbet en dealer ska raderingen hitta det.** Det gör den genom jobbets person, beställningens dealer eller ett id i målet. Saknar jobbet både beställning och bevis ska målet därför ha `dealer` eller `person` följt av ett id, annars nekar `koa` med `felformad` och fältet `mal`. Databasen prövar inte det, och inte heller att beviset är dealerns person när beställningen saknas. Ha därför dealerns id i målet också när jobbet har ett bevis.
- **Beviset ska gälla dealerns person.** Databasen prövar det när beställningen och dess jobb skrivs. Fel eller glömd person ger `fel_person`, och inget sparas.
- **En person som raderas eller är raderad** får ingen ny beställning, och inget nytt jobb med bevis eller beställning: `person_raderas`, och inget sparas. Det gäller också ett sent klick med en nyckel som redan har en beställning. **Ett jobb som bara har dealern eller personen i målet nekas också**, för databasen läser id:na där. Två jobb går ändå in: `radera-person`, och `red-ut-kop`, för raderingen väntar på varje oklart köp. Ett jobb som köades före raderingen väntas in, och trycket på Radera ber det sluta.
- **Ett begärt avbrott är slutgiltigt.** `klart` nekar då med `avbrutet`, och resultatets rader rullas tillbaka. Undantaget är ett jobb vars köp är skickat: det är betalt, så `livstecken` svarar `kvar`, resultatet sparas och `avbrutet` nekas.
- **Ett betalt jobb köas aldrig om.** Betalt är en typ med `betald`, en typ som koden inte känner, eller ett jobb med en köprad. `vanta` på ett sådant ger `felformad`.
- **Lås först, läs köpet sedan, i två frågor.** En sats som väntar på jobbets rad ser köpen som de var före väntan. Det gäller också en `UPDATE` med `RETURNING`. Låset hålls i en transaktion, därför tar `vanta` en pool och inte en `Las`.
- **Personen är ett bevis, inte ett id.** Beviset gäller en person, ett ändamål och en transaktion. `null` betyder att dealern inte har någon person.
- **Bara id:n, avtryck, tal och koder** i payload, recept och framsteg. `provaKoder` nekar resten. En kod får bara stå i ett fält ur `KODFALT`. Den enda fria texten är beställningens notering.
- **Tiden skickas in** som `nu`. Mappen läser aldrig en egen klocka.
- Mappens egna nej är `JobbFel` med en fast kod, se `fel.ts`. De kan nämna ett fält, aldrig ett värde. Nekar databasen en ny beställning eller ett nytt jobb av ett annat skäl blir det ett `Lagringsfel`, också utan värden. Andra fel ur databasen går vidare orörda: logga dem bara genom `saktDatabasfel`.
- **En öppen rad i `studio.job_workdirs` betyder att filer kan ligga kvar** på arbetarens disk. `oppnaMapp` sparas innan den första filen skrivs, med samma bevis som resten av kön: är jobbet inte arbetarens blir det `forlorat`. `svaraTom` anropas först när mappen är läst och tom, och går också när jobbet är förlorat. Mappen här vet aldrig vad som ligger på disken.
- **Utrullningen** får nej av `farRullasUt` när ett betalt jobb pågår eller väntar. Ett som väntar går att avbryta, och då stoppar det inte. Ordningen är: sluta hämta jobb, fråga `farRullasUt`, rulla ut. Frågas det medan den gamla arbetaren hämtar kan den hinna ta ett betalt jobb efter svaret. Ett köp som godkänns efter svaret står kvar i kön till den nya.

## Köpen

Ett köp kostar riktiga pengar, så reglerna är till för att det aldrig görs två gånger.

- **Två typer är betalda:** `kopa-vyer` (30 minuter) och `kopa-yta` (60 minuter), båda med ett försök. De väntar själva på tjänsten. Ingen av dem går att köpa än, se *Öppna spärren*.
- **Ett köp per jobb.** `godkannKop` köar jobbet och skriver köpet i samma transaktion, och `koa` nekar en betald typ. Behövs flera betalda anrop blir det flera jobb i samma beställning, med `efter`.
- **Släpp alltid ut felet ur transaktionen**, som med `klart`. Jobbet köas före proven, och bara tillbakarullningen tar bort det.
- **Samma nyckel ger samma köp**, hur det än har gått med det, taket eller priset. *Försök igen* är därför en ny nyckel, och den går bara när det förra köpet är avslutat.
- **Priset räknas ur jobbets payload.** Sidan visar `planera` och skickar tillbaka `avtryck`. Är det inte detsamma när köpet godkänns blir det `andrad_plan`: visa den nya planen och be om ett nytt ja. Krediter och cent är hela, avrundade uppåt.
- **Ett oavslutat köp spärrar sitt mål** med `oklart_kop`: skickat, oklart, eller godkänt med ett jobb som inte är slut. Det gäller över alla jobb, jobbtyper och leverantörer. Är det gamla jobbet av samma typ och inte slut svarar kön först, med `pagar_redan` eller `avbryts`. Också då sparas inget. Målet börjar med `dealer/<dealerns id>/` och skrivs på ett enda sätt, för spärren jämför text.
- **Taket** står i `studio.purchase_limits`, en rad per leverantör. `perKop` är högsta priset för ett köp. `perDygn` gäller 24 timmar bakåt: ett öppet eller oklart köp räknas med högsta priset hur gammalt det än är, och ett avslutat med det verkliga beloppet från den tid det slutade. Är beloppet okänt räknas det med högsta priset i samma 24 timmar. Saknas raden är köp avstängt.
- **Taket gäller också köp som redan står i kön.** `skickaKop` läser raden igen i transaktionen som sparar köpet. Är den borta blir det `kop_avstangt`, och är taket sänkt `over_taket`. Inget skickas, jobbet misslyckas och städningen stänger köpet utan krediter. Raden låses inte, så ett köp som sparas i samma ögonblick kan hinna före.
- **Stäng köpen genom att sätta taket till 0, inte genom att ta bort raden,** så länge något köp är oklart. Raden bär kontot som får reda ut det, och utan den svarar `redUt` `saknas`.
- **`godkannKop` låser alla leverantörers rader** i taket, i samma ordning. Då väntar varje köp på det förra, också när två köp av samma mål går till olika leverantörer. Ordningen är person, dealer, taket, jobbet.
- **Samma nej:** en okänd beställning, någon annans och ett konto som inte är det utpekade ger alla `saknas`, utan fält. Rätten `jobb.kopa` prövar rutten.
- **Beviset ska gälla `leverantor`.** En rutt som både beställer och köper hämtar två bevis i samma transaktion: `bygga` till `bestall` och `leverantor` till `godkannKop`.
- **Bara `skickaKop` skickar.** Den sparar köpet som skickat före anropet, anropar en gång och sparar numret. Bara ett säkert nej är ett nej. Allt annat blir oklart och skickas aldrig om.
- **Ett säkert nej är `{ svar: 'nekad', ingetKvar: true }`:** inget är köpt, och leverantören har inte kvar något av det som skickades. Raderingen av personen räknar köpet som aldrig skickat och ber inte leverantören om något. Utan `ingetKvar` blir köpet oklart. Beskedet `aldrig-skickat` lovar samma sak.
- **Ett stopp gäller tills köpet är sparat.** `avbryt` prövas sist i den transaktionen, efter all väntan på lås. Då rullas allt tillbaka, och köpet är orört. Sedan bryter det inget.
- **Ett oklart köp reds ut av en människa** med `redUt`. Det blir ett kostnadsfritt jobb, `red-ut-kop`, för studion får inte ändra ett köp. Det är ett jobb per köp, vilket val det än är: samma val igen ger samma jobb, och ett annat medan det väntar eller pågår ger `pagar_redan`.

  | `hur` | När | Jobbet |
  |---|---|---|
  | `hamta` | Köpet har leverantörens nummer | Hämtar resultatet |
  | `leta` | Köpet saknar nummer. Har det ett blir det `har_nummer`, och då gäller `hamta` | Letar hos leverantören på köpets id, sparar numret och hämtar resultatet |
  | `aldrig-skickat` | Köpet saknar nummer, och en människa har sett att varken köpet eller det som skickades finns där | Stänger köpet utan krediter |
- **En sökning köper inget och stänger inget.** `lasLetuppgift` ger det som jobbet letar efter, och `sparaHittad` skriver numret, bara där det saknas och bara för ett `leta` som pågår. Ett annat nummer än köpets ger `har_nummer`, och ett som redan står på ett annat köp ger `felformad`.
- **Hittas inget anropas ingen dörr.** Köpet är oklart än: det spärrar målet och räknas med högsta priset. Att leverantören inte har det nu är inget bevis, så `avslutaKop` nekar `aldrig_skickat` från ett sökande jobb. Det säger bara en människa.
- **`sparaHittad` är ensam i sin transaktion** och sparad innan resultatet hämtas. Bryts jobbet efter den står numret på köpet: `lasLetuppgift` ger null, och nästa försök hämtar resultatet utan att leta eller köpa. Låsordningen står överst i `red-ut.ts`.
- **`avslutaKop` före eller efter `klart`.** Köpets eget jobb får anropa den på båda sidor. `red-ut-kop` måste göra det före `klart`, i dealerworkern alltså i `las` och inte i `spara`. Annars blir det `forlorat`.
- **Ett misslyckat köp får ha ett okänt belopp.** Säger leverantören att köpet misslyckades, utan ett belopp som går att läsa, avslutas det med `krediter: null`. Det kräver leverantörens nummer. Ett lyckat köp kräver alltid ett helt tal, och ett belopp som saknas (`undefined`) nekas.
- **Okänt är inte gratis.** Beloppet kan vara draget. Köpet räknas därför med högsta priset i 24 timmar från slutet och sedan inte alls. Med 0 hade flera misslyckade köp i rad kunnat gå över taket. Ägaren ser det genom `lasKop`: läget `failed`, ett nummer i `uppgift` och `debiterat` null. Målet är fritt direkt, men raderingen av personen väntar ändå på leverantörens bevis, som för varje köp med nummer.
- **Samma misslyckade avslut igen ger samma svar** och skriver inget, också från ett annat av köpets jobb. Den första sluttiden står kvar, så dygnet börjar inte om. Ett annat belopp eller utfall på ett avslutat köp ger `saknas`, och det gör också ett lyckat en gång till: filernas rader sparas ihop med det.
- **`raknaKvarHosLeverantor` räknar som raderingen av en person,** `purchases_left` i `studio.erase_person`: varje köp som inte är raderat där, utom ett misslyckat utan nummer. Ändras villkoret i databasen ändras det här också. Den läser bara. Namnet har inget led om köp, så *andra låset* i `prov/kop-avstangd.test.ts` räknar inte upp den.
- **Städningen stänger köpet när jobbet är slut.** Ett godkänt skickades aldrig. Ett skickat utan nummer blir oklart. Ett skickat med nummer står kvar tills resultatet är hämtat.

## Öppna spärren

Tre lås här håller den stängd, och `prov/kop-avstangd.test.ts` faller om något av dem öppnas. Ett fjärde finns i dealerworkern: ingen kod ger köpen en koppling till en riktig tjänst eller `arBevis`, svaret på vad som är beviset för en persons ja. `tjanster/dealerworker/prov/leverantor.test.ts` faller om någon gör det.

| Lås | Provet som faller |
|---|---|
| `PRISLISTOR` i `leverantorer.ts` är tom | *första låset* |
| Bara `kopa-vyer` och `kopa-yta` är `betald`. Ingen av dem har ett pris, så de nekas också med ett tak. Dörren släpper inte ut något som köar eller skickar förbi spärren | *andra låset* |
| `studio.purchase_limits` har ingen rad, och ingen roll får lägga till en | *tredje låset* |

Innan någon öppnar ett lås ska allt det här vara klart:

1. Ägaren har sagt ja till leverantören, taket per köp, taket per dygn och kontot som får köpa.
2. En påhittad figur har raderats hos leverantören, med svaret sparat som bevis. Det gäller före varje verklig person.
3. Sidan finns där ett oklart köp reds ut, också med ett nummer som bara leverantören har, och samtycket till att skicka till en leverantör (6.4-5).
4. Det är prövat vad leverantören har kvar när den säger nej. Kan den neka och ändå behålla en fil ska klienten kasta, eller så behövs ett eget läge som raderingen räknar.
5. Kopplingen till tjänsten och dess prislista är byggda, och kommandot som skriver raden i taket (6.7-6). Klienterna och de två betalda typerna finns (6.8-F2 och 6.7-F7). Dörrarna som reder ut ett oklart köp finns också, men inte jobbkoden för `red-ut-kop` i dealerworkern (6.4-5): utan den blir ett oklart köp aldrig utrett.
6. Beviset för en persons ja känns igen. Dörren finns: `arSamtyckesbevis(tx, filId)` i `@scout/innehall-personer/lagring`. Kvar är att ge den som `arBevis` bredvid kopplingen. Det är det fjärde låset, så det görs sist, efter resten av listan och ägarens ja. Till dess skickar dealerworkern ingen bild av en person.
7. Det är prövat att den riktiga tjänsten går att fråga på vår referens, alltså köpets id. Annars går ett tappat svar inte att reda ut.
8. Koden som ber leverantören radera och sparar svaret på köpet finns (6.8-2). Raderingen av en person väntar på det för varje köp som har ett nummer, också ett misslyckat.
9. Det är bestämt vad som händer när leverantören drar mer än det högsta priset. I dag sparas det verkliga beloppet och jobbet säger det, men nästa köp stoppas bara av dygnets tak.
10. En film tvättas från sina uppgifter innan den skickas, som bilderna gör i dag. Det gäller filmköpen.
11. `raderaDealer` i `innehall/dockor` nekar en dealer med ett köp i `submitted` eller `unknown`, också när köpets jobb är slut (6.7-6). I dag ser den bara jobb som väntar eller går. Raderas dealern går ett köp som lyckades aldrig att hämta hem eller avsluta, för jobbet stannar på `samtycke`, och köpet räknas med högsta priset i dygnets tak för alltid. Det som saknas är en läsande dörr här som `raderaDealer` frågar under dealerns lås, och prov på båda lägena och på ett avslutat köp, som inte ska stoppa.

Ändra sedan provet i samma PR som öppnar låset, så att det säger exakt vad som är öppet.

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
2. Skriv raden i `jobbtyper.ts`: försök, tidsgräns, lease, betald, om den går att avbryta och vilket ändamål beviset ska ha. En betald typ har alltid ett försök och ändamålet `leverantor`. Den behöver också ett pris i `leverantorer.ts`, och först allt under *Öppna spärren*.
3. Skriv raden i `FACIT` i `prov/jobbtyper.test.ts`, med om typen är betald. En ny betald typ ändrar också *andra låset*, och kräver ägarens ja.
4. Behöver payloaden en kod i ett nytt fält läggs fältet i `KODFALT`. Lägg aldrig till ett fält som en människa fyller i: ett förnamn går inte att skilja från en kod.
5. Behöver målet ett nytt ord läggs det i `MALORD`, på samma villkor.

## Det mappen aldrig gör

- Prövar aldrig ett samtycke och läser aldrig en person. Det gör `innehall/personer`.
- Känner aldrig en leverantörs adress eller nyckel. `skickaKop` anropar funktionen som dealerworkern ger den.
- Rör aldrig spelarnas pengar.
- Skriver aldrig ett namn, fri text eller ett felmeddelande i ett jobb.
- Prövar aldrig behörighet. Det gör rutten.

## Prov

`node prov/databas/kor.ts grund/jobb` kör allt. `prov/hjalp.ts` lägger in jobb och köp förbi koden och håller en transaktion öppen för proven med två anslutningar. `prov/hjalp-kop.ts` har den påhittade leverantören, dess prislista och den betalda typen `kopt-prov`. De finns bara i provets egen process.
