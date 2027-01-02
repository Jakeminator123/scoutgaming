# Personer

Personen bakom en dealer: en verklig människa som har sagt ja. Här sparas ja:et, här ges beviset som kön kräver, och härifrån raderas personen.

| Dörr | Gör |
|---|---|
| `./lagring` | Allt mot databasen. Bara för servern |
| `./format` | Samtyckets två koder, personens lägen, kortet i listan, spelen i rutan och svaren om en radering. Ren kod |
| `./kontroll` | Prövar namnet och koderna. Ren kod, också för skärmen |
| `./fel` | `PersonFel` |
| `./samtyckestext` | `SAMTYCKESTEXT`: texten i stycken, med sin version. `KONTAKTADRESS` är dit personen skriver. `UTKAST` är början på en version som inte är godkänd. Ren kod |

| Funktion i `./lagring` | Gör | Roll |
|---|---|---|
| `lasPersoner(db, nu)` | Ett kort per person: `id`, `namn`, `lage` och `leverantor`, läget för det andra ja:et. Den nyaste först, också de raderade | `studio` |
| `lasFilensPersonlage(db, filId)` | Läget för den person som filen hör till, också när filen saknar eget märke. `null` när den inte är någons eller inte finns | `studio` |
| `arSamtyckesbevis(tx, filId)` | Sant när filen är beviset för någons ja, annars falskt, se *Samtycket*. Ger aldrig mer än det svaret, och kastar när det inte går att svara | `studio`, `dealerworker` |
| `skapaPerson` | Ny person. Slug görs av id:t, aldrig av namnet | `studio` |
| `lamnaSamtycke` | Sparar ett ja. `ny` är sant bara när raden skrevs nu, och bara då skriver rutten i journalen | `studio` |
| `draTillbaka` | Tar tillbaka `leverantor`. Svaret är id:t på det som togs tillbaka, annars `null`, och bara ett id får en rad i journalen | `studio` |
| `lasKvarHosLeverantor(db, personId)` | Hur många av personens köp som leverantören kan ha kvar något ur, för rutan före *Dra tillbaka*. Bara ett antal | `studio`, `dealerworker` |
| `kravPerson` | Prövar ja:et och ger beviset till `koa` | `studio`, `dealerworker` |
| `dealerbevis` | Samma sak när bara dealern är känd. `null` när dealern saknar person, och `saknas` när den dealern är raderad | `studio`, `dealerworker` |
| `raderingsfoljd` | Läser vad en radering tar, i antal, med kvittot | `studio` |
| `lasRaderingsspel(db, personId)` | Spelen på personens scener, per bolag, med namn. Alla byter namn och adress | `studio` |
| `lasRaderingsjobb(db, personId)` | Det senaste jobbet `radera-person`, för förloppet. `null` när ingen har tryckt | `studio` |
| `borjaRadera` | Trycket på knappen. Köar jobbet `radera-person` | `studio` |
| `sparaUnderlag` | Lägger en fil i personens underlag (`studio.person_inputs`), så att raderingen når den. Samma fil en gång till ger ingen ny rad. `image` är en tvättad bild med personens märke, `scan` en inlämnad docka och `film` en inlämnad film som inte är en del av någon dealer. De får sakna märke | `dealerworker` med `image`, `studio` med `scan` och `film` |
| `korRadering` | Ett varv av jobbet. Enda anropet av `studio.erase_person` | `dealerworker` |
| `knytPerson` | Ger en dealer och dess filer en person i efterhand | `studio` |
| `taPersonlas`, `taDealerlas` | Låsen. `lage` är `'ensamt'` eller `'delat'` | alla som sparar något om dem |
| `taFillas` | Filens lås, alltid ensamt | den som läser vem en fil hör till och sedan lämnar in den till en dealer |

Ingen av dem prövar kontot. Det gör rutten, som också skriver journalen. De läser [filerna](../../grund/filer/LAS-MIG.md) och [kön](../../grund/jobb/LAS-MIG.md).

## Kortet i listan

| `lage` | Betyder |
|---|---|
| `samtycke-saknas` | Inget ja till `bygga-och-visa` räknas: inget är lämnat, det är återkallat eller det gäller ett utkast |
| `bevis-saknas` | Ja:et är lämnat, men bevisfilen saknas eller är på väg bort |
| `klar` | `kravPerson` ger ett bevis för `bygga` |
| `raderas`, `raderad` | Personens status. En raderad har `namn: null` |

| `leverantor` | Betyder |
|---|---|
| `inte-lamnat` | Inget ja till `leverantor` är lämnat, eller så är det återkallat. Också den som raderas eller är raderad |
| `raknas-inte` | Ja:et är lämnat men ger inget bevis: det gäller ett utkast, saknar sin bevisfil eller saknar ett `bygga-och-visa` som gäller |
| `galler` | `kravPerson` ger ett bevis för `leverantor` |

- Båda lägena räknas bara i `lasPersoner`, ur samma fråga som `kravPerson` (`LAMNADE`). Räkna det aldrig om på skärmen. Ändras vad som krävs för ett ja: ändra där.
- Kortet är en ögonblicksbild utan lås. Den som sparar något om personen ber ändå om beviset.
- Namnen är bara för Scouts sidor i vyn Utvecklare. Skriv dem aldrig i en logg, en adress eller ett svar till ett bolag.

## Samtycket

- `bygga-och-visa` är det första och krävs för allt. `leverantor` gäller material som skickas till en yttre leverantör, och bara så länge det första gäller.
- Ett ja gäller när det är lämnat, inte är återkallat och har en bevisfil som inte är på väg bort. Utan bevisfil sparas det men ger inget bevis.
- Bevisfilen är av slaget `personer` och har personens märke. **Registrera den i samma transaktion som ja:et**, med `taPersonlas(tx, personId, 'ensamt')` allra först. Ligger den i registret utan ett ja är den en vanlig fil av slaget, och `arSamtyckesbevis` svarar falskt.
- **`arSamtyckesbevis` skiljer beviset från personens bilder**, som har samma slag och märke. Den svarar sant för varje fil som ett ja pekar på, också när ja:et är återkallat, ersatt av ett nytt eller gäller ett utkast, och när filen är begärd bort. Falskt är allt annat, också beviset när filen är borta ur lagret fast raden om ja:et står kvar.
- **Ett fel blir aldrig falskt.** Ett id med fel form, en läsande transaktion och databasens nej kastar. Den som frågar ska då neka: fånga aldrig felet för att gå vidare.
- **Falskt betyder aldrig att filen får skickas**, bara att den inte är ett bevis. Resten prövar den som frågar. Den håller också personens lås först, för dörren tar inget, och annars kan ett ja sparas efter svaret.
- **En kopia av beviset känns inte igen.** Samma papper en gång till har ett eget id och är en vanlig bild för dörren. Då skyddar bara att en människa väljer vyerna.
- **Ingen kod använder dörren än.** Den som ger den till köpen öppnar det fjärde låset, se *Öppna spärren* i [kön](../../grund/jobb/LAS-MIG.md).
- **Ett ja till ett utkast räknas aldrig.** Börjar `textversion` med `utkast-` sparas raden, men den ger inget bevis. Kortet säger `samtycke-saknas` för det första ja:et och `raknas-inte` för det andra. Regeln står i `LAMNADE` i `lagring.ts`.
- **Texten är ett utkast tills ägaren har godkänt den.** Vid godkännandet får `SAMTYCKESTEXT` en version utan `utkast-`. Efter det ändras texten aldrig under samma version, för raden i databasen bär bara versionen. En ny text får en ny version, och den gamla texten ligger kvar i filen så länge någon har sagt ja till den.
- **Texten lovar aldrig mer än raderingen gör.** Den lovar att varje spel där personen syns eller har synts får ett nytt namn och en ny adress, också hos andra bolag. `prov/spel.test.ts` prövar löftet mot en riktig radering. Ändras raderingen: ändra texten också, med en ny version.
- **Adressen i texten ska finnas som brevlåda innan texten godkänns**, och någon ska läsa den. Den är en roll hos Scout, aldrig någons egen adress. `KONTAKTADRESS` är nu en platshållare på en reserverad domän, och `prov/listan.test.ts` fäller en godkänd text som har den kvar.
- **Texten säger upp till ett dygn i äldre kopior av registret**, för databasens historik är 24 timmar. En ny gren eller ögonblicksbild av databasen som tas medan ett namn finns bär namnet längre. Den som tar en sådan raderar den inom samma tid. Blir historiken längre: ändra texten först.
- **Upp till en timme på nätet** är livslängden på de publika filerna i `grund/filer/publikt.ts`. Blir den längre: ändra texten först.
- `textversion` och `satt` är koder som koden själv har. Skicka aldrig något som någon har skrivit: bara formen prövas.
- Bara `leverantor` går att ta tillbaka för sig. Att ta tillbaka det första är en radering.
- **`draTillbaka` tar tillbaka alla lämnade ja till `leverantor`,** också ett utan bevis och ett till ett utkast, och svarar med det senast lämnade. Trycker två samtidigt får den ena id:t och den andra `null`. Skriv `person.withdrawn` bara för ett id.
- **Ett tillbakadraget ja raderar inget hos leverantören.** `lasKvarHosLeverantor` säger hur många köp som är kvar där. Den räknar som raderingen gör (`kop` i `korRadering`), och `prov/andra-jaet.test.ts` håller ihop dem.
- **Beviset gäller en person, ett ändamål och en transaktion.** Be om det i samma transaktion som `koa`, och igen i den som sparar resultatet. `kravPerson` ger aldrig ett bevis för att radera.
- **Ett köp hos en leverantör kräver två bevis i samma transaktion:** `bygga` till `bestall` och `leverantor` till `godkannKop`. Dealerworkern tar `leverantor` igen precis före anropet, så ett ja som återkallas medan jobbet står i kön stoppar köpet.
- `dealerbevis` håller dealern till transaktionens slut, också när svaret är `null`. Får dealern sin person medan låset väntar blir det `annan_person` med fältet `dealerId`. Gör då om hela transaktionen.
- **En raderad dealer får inget svar.** `dealerbevis` läser märket, läget `retired` och namnet `RADERAD_DEALER` ur `./kontroll`, efter låset och ger `saknas`. Köa därför alltid jobbet i samma transaktion. En dealer som bara är tagen ur listan svarar som förut.

## En radering

1. Rutan visar `raderingsfoljd` och spelen ur `lasRaderingsspel`. Ägaren skriver namnet, och kvittot skickas med. Inget kryssas i.
2. `borjaRadera` tar låsen och prövar namnet och kvittot under dem. Har en fil, en dealer eller ett jobb kommit till eller försvunnit blir det `andrad_plan`, och inget är ändrat. Annars får personen läget `erasing`, alla ja återkallas, jobben ombeds sluta och `radera-person` köas. **Det går inte att ångra.** Ett tryck till ger samma jobb, eller ett nytt om det förra är slut. Det ber också de jobb sluta som ändå är kvar.
3. Jobbet kör `korRadering` varv efter varv. Så länge något är kvar begärs personens alla filer bort, också de publika och de som en låst scen visar. Mellan varven tas filerna ur lagret (`kvarAttRadera`, sedan `markeraRaderad`), och jobbet väntar in andra jobb, mappar, köp och tillstånd.
4. Sista varvet svarar `klar`. Då är namnen tömda, varje spel i `studio.person_games` har ett nytt namn och en ny adress, och `klart` körs **sist i samma transaktion**. Är svaret inte `klar` där ska jobbet kasta, så att inget sparas.

- **Alla spel byts, hos alla bolag.** Det gäller spel som visar eller har visat personen, och spel som bara använder en annan version av samma scen: de kan ha fått scenens namn, som ofta är personens. De står i rutan med `visas` falskt. Databasen avgör vilka när jobbet körs, så jobbet bär inget (`payload` är `{}`), och ett spel som läggs ut efter trycket byts också.
- **Rutan och raderingen hittar spelen genom samma vy**, `studio.person_games` (`071`, först i `068`). Räkna aldrig fram spelen på ett annat sätt.
- **De gamla adresserna raderas men spärras inte.** Ett bolag kan skriva in samma adress eller namn för hand igen.
- **Svaret från `lasRaderingsspel` bär andra bolags spelnamn**, och i dem kan personens namn stå. Det är bara för Scouts utvecklare med rätten `person.radera`, som rutten prövar. Skriv det aldrig i en logg, ett kvitto eller ett svar till ett bolag. `raderingsfoljd` bär därför bara antal.
- **Spelen står inte i kvittot.** Annars kan ett bolag som lägger ut ett spel hålla upp raderingen.
- **Ett sent jobb nekas av databasen.** Från det att personen har läget `erasing` ger `koa` `person_raderas`, också när jobbet bara har dealern i målet (`068`). Köas jobbet samtidigt med trycket syns det antingen i planen (`andrad_plan`) eller nekas. Undantagen är `radera-person` och `red-ut-kop`.

`korRadering` tar inga lås själv, för `erase_person` tar bolagens före personens. Anropa den därför först i transaktionen. Ett fel med orsaken `40001` eller `40P01` betyder att hela transaktionen ska köras om.

## Knytningen

- `knytPerson` är för en dealer som fick svaret att ingen person syns, när svaret var fel. Den kräver personens `bygga-och-visa`.
- Tabellen `studio.dealers` ägs av `innehall/dockor`, som läser den här mappen. Därför skickar anroparen med skrivningen, `sattDealerperson` ur `@scout/innehall-dockor/lagring`. Efteråt läses att varje dealer fick personen.
- Dealrar som delar en rörelse eller en fil knyts i samma anrop. Glöms en av dem kommer nejet **först vid commit**, som databasens eget fel med regeln `motion_copy_follows_dealer` eller `file_person_follows_dealer`. Inget är då sparat. Fånga det runt `transaktion`, inte runt `knytPerson`.
- `knytPerson` märker bara dealerns egna filer. En docka eller en film som lämnades in men nekades är ingen del av dealern: rutten lägger den i underlaget med `sparaUnderlag`.
- En dealer med en fil som också står i paketets rörelser går inte att knyta (`file_has_one_person`, `067`). Den filen är allas, så raderingen hade svarat klart med den kvar. Raderna är fasta, så personen får i stället en ny dealer med egna filer.

## Låsen

- Det är samma lås som spärrarna i [databasen](../../grund/databas/LAS-MIG.md) tar (`062`): klass 9 är en fil, klass 10 en person och klass 11 en dealer. Kod och spärrar väntar därför på varandra.
- **Delat** tar den som sparar något om personen eller dealern. Flera kan ha det samtidigt.
- **Ensamt** tar den som ändrar det som de andra räknar med: personens status eller ja, dealerns person, nästa nummer på en version, eller det som läggs ut.
- **Ordningen är bolag, person, dealer, fil och sist filens rad.** Den som anropar håller den, för låsen prövar den inte. Gäller det flera personer eller flera dealrar tas de i id-ordning. I en annan ordning kan två transaktioner vänta på varandra, och databasen fäller då den ena med `40P01`.
- **Filens lås tas före filens rad** (`lasFilerForPekare`), för knytningen tar dem så: spärren på dealern tar låset, och sedan låses raden ensamt. Med raden först väntar de två på varandra. Den som sparar en version eller ett underlag håller raden delat när spärren tar låset, och det går ihop med att den som har låset läser raden delat. Ta bara en fil per transaktion.
- Ta låsen först i transaktionen, före första skrivningen. Spärrarna tar dem annars när raden skrivs, och då kan ordningen bli fel.
- Behövs låset ensamt någon gång i transaktionen: ta det ensamt från början. Två som har det delat och båda vill ha det ensamt väntar på varandra. `kravPerson` tar det delat, så den får komma efter `'ensamt'` men aldrig före.
- Läs personen eller dealern i en egen fråga efter låset. En fråga som både låser och läser ser det som gällde före väntan.
- Låset släpps när transaktionen tar slut, också när den rullas tillbaka. Ta det före en sparpunkt: rullas den tillbaka släpps ett lås som togs efter den.
- Låset kräver ingen rätt på en tabell. Därför kan `webb` och `dealerworker` ta alla tre, fast de inte får låsa raderna.

## Fel

- `PersonFel` bär en kod och ibland namnet på ett fält. **Inget fel bär ett namn, en rad eller en fil.** Databasens egna fel byts mot `Lagringsfel` med orsak och regel. Bara ett nej vid commit kommer förbi, och det ska inte loggas helt.
- I låsen ger ett id som inte är ett uuid `ogiltigt` (422) innan databasen får en fråga. De andra funktionerna ger `felformad` (400) med fältet. Versaler går bra och ger samma lås.
- **En läsande transaktion nekas** med `ogiltig_transaktion` (503), också för ett delat lås. Den är en ögonblicksbild och visar efter väntan ändå det som gällde före, så låset hade inte skyddat något. Den nekas i stället för att hoppas över tyst, så att ingen tror att den har ett lås. En funktion som anropas både för att läsa och för att skriva frågar själv: `if (tx.lage === 'skriv') await taDealerlas(tx, dealerId, 'delat')`.
- Den som väntar för länge får databasens `55P03`. Gränsen är transaktionens: fem sekunder, eller tre med `STUDIOGRANSER`.

Proven kräver flera anslutningar och körs med `node prov/databas/kor.ts innehall/personer`. Personerna i dem är påhittade.
