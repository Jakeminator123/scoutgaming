# Dockorna

Dealern, dockans versioner och de bakade rörelserna sparas här. Dockans 3D-fil görs lätt nog för en telefon, och hela vägen från rörelse till bakad fil provas.

| Fil | Gör |
|---|---|
| `format.ts`, `kontroll.ts` | Dörrarna `./format` och `./kontroll`: typerna, `RORELSEPROVET` och `DOCKDELAR`, `provaDealer` och `provaDockfil`, som säger vad som är fel på en dockas 3D-fil, och `provaEgenDocka` och `rorelsernaPassar`, se [Prova egen docka](#prova-egen-docka). Får läsas av webbläsaren |
| `ta-emot.ts` | Dörren `./ta-emot`: `taEmotDocka` gör en uppladdad docka färdig att spara, `lattaVarianter` bara de två lätta filerna, `skapaDockbakare` ger bakaren som mottagningen och jobbet `baka-rorelser` delar, och `bakaRorelser` gör rörelseprovets filer med den. Se [Ta emot en färdig docka](#ta-emot-en-färdig-docka). Når aldrig webbläsaren |
| `bakjobb.ts` | Dörren `./bakjobb`: uppgiften (`lasBakjobb`), målet (`bakmal`) och stegen för jobbet `baka-rorelser`. De valda id:na är listans eller dealerns egna rörelser. Får läsas av webbläsaren |
| `byggformat.ts` | Dörren `./byggformat`: dockbyggets källor, steg och filslag, `provaByggfil` och `gallandeFil`. Får läsas av webbläsaren |
| `byggjobb.ts` | Dörren `./byggjobb`: uppgiften (`lasByggjobb`), målet (`byggmal`), förloppet och svaren (`BYGGSVAR`) för jobbet `bygg-docka`, och `valjByggstart`, som säger var ett försök börjar. Får läsas av webbläsaren |
| `lagring.ts` | Dörren `./lagring`: `skapaDealer`, `sparaDockversion`, `sparaBakning` och `godkannDockversion`, som rollen `studio`, och läsningarna `lasFilmdealrar` och `dockanKlar`. `taEmotDockversion` körs av rollen `dealerworker`. Sedan dockbyggets dörrar, se [Dockbygget](#dockbygget), [en rörelse i taget](#en-rörelse-i-taget), bibliotekets, se [Ta ur listan och radera](#ta-ur-listan-och-radera), och sist granskningens, se [Granska och godkänn](#granska-och-godkänn). Når aldrig webbläsaren |
| `latt.ts` | Dörren `./latt`. `lattaDocka(fil, { lage })` svarar med den lätta filen och dess mått. Når aldrig webbläsaren |
| `mapp.ts` | Dörren `./mapp`: dockmappens fil `docka.json` (`MAPPFIL`, `Dockmapp`) och `lasMappfil`, som ger `null` när något är fel |
| `prova-docka.ts` | Kommandot som bakar rörelser på en riktig docka och mäter dem. Dörren `./prova-docka` är samma sak för ett annat urval: `provaDocka(val, kalla)`, och `delUr`, `franSkon` och `medNyckel` som gör rörelserna |

## Dealern

- **En ny dealer är ett utkast** (`draft`) utan docka. Den hör till Scout och har ingen person: `person` är alltid `null`. `knytPerson` i [innehall/personer](../personer/LAS-MIG.md#knytningen) ger den en, med `sattDealerperson` som skrivning. Har dealern ett jobb i kön eller ett som går blir det `inaktuell`: jobbet köades utan person, och filerna det sparar hade saknat personens märke.
- **`slug` räknas ur id:t,** aldrig ur namnet. Den går inte att ändra och står kvar när en person raderas.
- **Samma id och slag en gång till ger `fanns`,** också när studion har bytt namnet. Ett annat slag ger felet `inaktuell`, och en brist ger `ogiltigt`.
- **En ny dealer får aldrig samma namn som en person** som inte är raderad: då kommer `personens_namn`, vare sig bokstäverna är stora eller små. Raderingen når bara de dealrar som är knutna till personen, så namnet hade annars blivit kvar. Bara hela namnet jämförs, och bara när dealern skapas.
- **Två anropar `skapaDealer`:** startinnehållet i dealerworkern, med standarddealern, och studions rutt `POST dealrar`, med en filmdealer. Vid `fanns` skriver rutten ingen rad i journalen.
- **`lasFilmdealrar` är listan att välja en filmdealer ur,** den nyaste först, med bara id och namn. En dealer som är tagen ur bruk är inte med, och inte heller en vars person raderas eller är raderad. Listan är bara för Scouts utvecklare.
- **`lasDockor` är samma lista för dockorna,** med den senaste versionens nummer, svaret på den (`lage`, som i `lasGranskning`) och dess lätta fil för telefonen. De är `null` innan det finns en version, och då är `fil` den som senast lämnades in, ur jobbets mål. `lasDealrarUtanPerson` ger dockorna och filmdealrarna som går att knyta till en person.
- Proven mot databasen ligger i `tjanster/dealerworker/jobb/dealern.test.ts` och `dockscener.test.ts`, och ruttens i `prov/klick/startat/studion/uppladdningen.test.ts`. Paketet får inte `@scout/prov-databas`: då flyttar alla proven av 3D-filer till CI:s databasjobb.

## Dockans version och bakningen

| Anrop | Gör |
|---|---|
| `sparaDockversion` | En version av dockan: riggen, den tunga källan, de två lätta filerna och måtten ur bakningen (`Bakrad`). Den väntar alltid på granskning |
| `taEmotDockversion` | Samma sak för en mottagen docka, som väljer riggen och numret själv. Samma källa, filer och mått ger samma nummer, annars det högsta plus ett. `lasDocknummer` säger vilket det blir just nu |
| `lasDockkalla` | Den tunga filen och måtten som en version har, till att göra om de lätta filerna |
| `sparaBakning` | En hel bakning av versionen, med alla rörelser i ett steg |
| `godkannDockversion` | Godkänner en version som väntar, och gör dealern klar (`ready`). Bara för startinnehållet: den kräver varken bockar eller personens ja |
| `dockanKlar` | Är versionen godkänd, och finns bakningen? Säger inget om filerna eller täckningen. Det prövar `provaScen` |

- **Den som anropar äger transaktionen** och rullar tillbaka allt vid ett fel.
- Samma innehåll en gång till ger `fanns`. Annat innehåll på samma nummer ger `inaktuell` (409), också en rörelse till i en bakning: den får ett nytt nummer. Fel form ger `ogiltigt` (422), och något som inte finns `saknas` (404).
- **Alla tre skrivningarna tar personens lås delat, om dealern har en, och sedan dealerns ensamt.** Så hinner ingen spara samma nummer emellan, och den som lägger ut en scen väntar. Tar den som anropar bolagens lås ska det ske före. En person som raderas och en filmdealer ger `ogiltigt`.
- Dockans filer ska ha slaget `dockor` och de bakade `rorelser`, och de låses innan raden skrivs. En fil som är begärd bort ger `saknas`.
- **En källa får aldrig också vara en lätt fil,** i någon version av någon docka. Databasens vy döljer varje källa för spelaren, så dockan hade försvunnit, även i scener som redan är låsta.
- Ett godkännande till ändrar varken vem eller när. En underkänd version och en dealer som är tagen ur bruk ger `inaktuell`: gör en ny version.
- En transaktion skriver schemats rader före bakningen och scenen sist. Det är databasens låsordning.
- `Bakrad` läses bara som typ ur riggen, så att three aldrig följer med hit.

## En rörelse i taget

Jobbet `baka-rorelser` sparar en ny rörelse när den är klar, och alla som görs om i ett steg. Den högsta bakningen är den som gäller.

| Anrop | Gör |
|---|---|
| `oppenBakning` | Numret som en ny rad hamnar i: den högsta bakningen som ingen scen pekar på, annars nästa |
| `laggTillBakad` | Lägger till en eller flera rörelser i ett steg. Finns alla redan med samma fil och mått blir det `fanns`, också i en låst bakning |
| `lasBakade` | Den högsta bakningen och dess rader |
| `lasRorelselage` | För skärmen: vad som är klart, vad som saknas, om det går att göra och det senaste jobbet. Listan är ett argument, för mappen får inte läsa `innehall/rorelsescheman`. En rörelse som dealern har raderat räknas som klar, så en docka där allt annat är gjort är klar |
| `lasDockansPerson` | Personen bakom en docka i bruk, för den som ska märka en fil med henne. Null när dealern inte är en docka i bruk. Personens ja prövas med `dealerbevis` |

- **Ett nytt nummer bär med sig det gamla.** Pekar en scen på den högsta bakningen, eller har den redan en annan rad för en av rörelserna, skrivs nästa nummer med de nya och kopior av alla andra rader. En rörelse försvinner därför aldrig innan den har en ersättare. Skicka alla som görs om i samma anrop, annars blir det ett nummer för var och en.
- **En rörelse som bara dealern har sparas på samma sätt.** `laggTillBakad` tar emot den med databasens id, och den följer med i nästa nummer som de andra. Att den är dealerns egen prövar jobbet, och databasen nekar en annan persons.
- **Dealerns lås tas ensamt,** så två som sparar samtidigt ger ett nummer och en rad.
- **En fil som är begärd bort räknas som saknad** och kopieras aldrig. Är det för att dealern har raderat rörelsen saknas den inte: `lasRorelselage` läser det i `studio.clip_choices`.
- En underkänd version och en dealer ur bruk ger `inaktuell`. En person som raderas ger `ogiltigt`. Personens ja prövar den som anropar.
- Proven mot databasen ligger i `tjanster/dealerworker/jobb/bakningar.test.ts`.

## Ta emot en färdig docka

`provaDockfil(fil)` körs först i fliken, så att den som laddar upp får svar direkt, och sedan i dealerworkern, där svaret räknas. Den kastar aldrig.

| Svar | Betyder | Blir en version |
|---|---|---|
| `olaslig` | Inte en hel GLB 2, något ligger utanför filen, eller den är över 256 MiB | Nej |
| `ror-sig-inte` | Filen är hel, men en led saknas, finns två gånger eller sitter i fel kedja, eller huden saknar rätta vikter | Nej |
| `for-tung` | De lätta filerna blir över [gränserna](#gränserna). Märks först i dealerworkern | Nej |
| `handstorlek` | Ingen handprofil passar. Någon väljer storlek, och jobbet körs igen med den | När någon har valt |
| `ogon-mun` | Blick, blinkning eller käke saknas. Dockan går att titta på men inte att använda | Ja |

- **Händerna mäts, på båda sidor.** Handryggen är från handleden till långfingrets knoge, ur lederna. Längden och bredden är huden längs handens riktning. Måtten räknas om till `referensMm` med dockans egen höjd. En profil passar när handrygg och längd är inom 3 mm på båda händerna. Det som filen säger om sin handprofil används aldrig.
- **`taEmotDocka` gör allt i en ordning:** kontrollen, handstorleken, ledernas namn, tvätten, måtten (`Bakrad`) och de två lätta filerna. Datorns bilder är högst 2048 punkter och telefonens 1024. Har dockan inga större bilder är det samma fil.
- **Tvätten gäller en docka av en person** och skriver om GLB-filens dokument: alla fria namn, copyright, generator och extra uppgifter försvinner. Det som riggen läser är kvar, och bara som tal, sant eller falskt och korta koder. `namnBort` är sant när personens namn, eller en del av det på minst tre bokstäver, stod i det som togs bort.
- **Tvätten läser inte bilderna.** Ett namn som står i en textur, eller i bildens egna uppgifter, är kvar i den tunga källan. De lätta filerna får nya bilder utan uppgifter.
- **Ledernas namn rättas i källan,** för bakningen och de lätta filerna läser dem därifrån, och scenen hittar bara en led som heter exakt lika i båda. Armbågarnas mått följer med.
  - En led som riggen känner får riggens namn: prefixet `mixamorig:`, som vissa program sätter framför, stryks.
  - En led som riggen inte känner får alltid ett nummer, `led-<nod>`, också utan person: svaret kan vara fel, och namnen följer med till spelaren.
  - Ledens andra namn, `extras.name`, tas bort. Ett program som sparar med three lägger det där, och three läser det före ledens namn.
- **Utan person är källan filen som den kom** när alla leder redan har rätt namn, och `tvattad` är `null`. Annan fri text i den tvättas inte, och inte heller när dockan får en person senare. Källan är privat och raderas med personen.
- **En nekad fil ligger kvar i det privata lagret.** `lasInlamnade` säger var varje inlämnad fil står, en docka eller en film till en filmdealer: hos dealern, utanför eller i väntan på ett svar. Rutten som knyter lägger dem som står utanför i personens underlag.
- **`lasBildjobb` hittar bilderna som följde med dockan,** ur fältet `dealer` i jobbet `tvatta-bild`.
- Dockan i proven görs av `prov/hjalp.ts`, som också är dörren `./prov/docka`. Bara prov får läsa den.
- Proven mot databasen ligger i `tjanster/dealerworker/jobb/mottagningen.test.ts`.

## Granska och godkänn

En människa ser rörelseprovet, sätter en bock för ansiktet, en för ögonen och en för händerna, och godkänner sedan dockan. Först då går dealern att använda i studion.

| Anrop | Roll | Gör |
|---|---|---|
| `lasGranskning` | `studio` | Den senaste versionen, dess läge, vem som svarade och när, provets rörelser med sina filer, och bockarna. Konton står som id |
| `sattBock` | `studio` | En bock för en del av versionen. Den går aldrig att ta bort |
| `godkannGranskad` | `studio` | *Godkänn dealern*. Kräver alla tre bockarna för just den versionen |
| `underkannDockversion` | `studio` | *Godkänn inte*. Går inte att ångra: en ny fil ger en ny version |

- **`RORELSEPROVET` är fem rörelser som hänger ihop:** till den avslappnade vilan och tillbaka, till skon, kort 1 till plats 4, och hem. De läses ur versionens högsta bakning. Mottagningen sparar dem med `laggTillBakad`, alla i ett anrop, så de rörelser som redan är gjorda följer med. Saknas en av provets, eller är en fil begärd bort, är `rorelser` `null`, och då går dockan varken att bocka eller godkänna.
- **En docka med bristen `ogon-mun` går aldrig att bocka eller godkänna,** inte heller när rörelserna är bakade: `inaktuell`, och `rorelser` är `null`. Bristen läses ur mottagningens svar i `studio.jobs` och gäller varje version ur samma tunga fil. `lasRorelselage` svarar då också att rörelserna inte går att göra.
- **En bock gäller filerna som provet spelade.** Gör `baka-rorelser` om en av de fem räknas de gamla bockarna inte mer, och dockan ska ses en gång till. En ny bakning med samma fem filer rör dem inte. I databasen heter bocken därför delen och ett avtryck av filernas id:n, till exempel `ogon-` och 16 tecken. Läs den bara genom `lasGranskning`.
- **Ett godkännande gäller versionen** och står kvar när rörelserna görs om efteråt, både provets fem och alla andra.
- **Bara dealerns senaste version går att svara på.** Bockarna hör till ett nummer, så en ny version börjar utan. En äldre eller underkänd version, en saknad bock, ett prov som saknas och en dealer ur bruk ger `inaktuell` (409).
- **Godkännandet ändrar fyra fält:** versionens `review`, `reviewed_by` och `reviewed_at`, och dealerns `status` från `draft` till `ready`. Ingen scen ändras.
- **Ett nej rör inte dealerns läge.** Har den en äldre godkänd version gäller den vidare. En godkänd version går inte att underkänna, men en utan prov går bra.
- **Samma svar en gång till ger `fanns`** och ändrar varken vem eller när.
- **En dealer med en person** kräver grinden och personens ja för en bock och ett godkännande. En stängd grind ger `nekad` (403) och inget ja `samtycke_saknas` (409). Anroparen skickar alltid med grindens läge, `personfilerOppna`. Ett nej kräver inget av dem, för det öppnar inget.
- **Låsen är personens delat och sedan dealerns ensamt,** som i mottagningen. `dealerbevis` tar dealerns delat först, så den får inte användas här: två som godkänner samtidigt hade väntat på varandra.
- Ingen av dem prövar kontot eller skriver i journalen. Det gör rutten.
- Proven ligger i `tjanster/dealerworker/jobb/granskningen.test.ts`.

## Prova egen docka

`provaEgenDocka(fil)` är för studions steg 4, där filen aldrig lämnar fliken. Den kör `provaDockfil` och följer svaret, så att samma fil inte får ja där och nej i steg 2. Den kastar aldrig. Steg 4 provar också ett eget bord med den, och använder då bara `oppnas-inte`.

| `provaDockfil` svarar | Besked |
|---|---|
| Mottagen utan brister | `delar` |
| Mottagen med `handstorlek` | `handprofil` |
| `ror-sig-inte`, eller bara `ogon-mun` | `ror-sig` när filen har egna rörelser, annars `star` |
| `olaslig` | `oppnas-inte`, med skälet `packad`, `annan-adress` eller `trasig` |

- **En ny regel för dockan skrivs i `provaDockfil`,** aldrig här. `egen.test.ts` kör samma filer genom `taEmotDocka`.
- **Två nej kommer först i dealerworkern,** också efter `delar`: `for-tung`, och `ror-sig-inte` när en rörelse i rörelseprovet inte går att göra för dockan.
- **Bara det som kan låsa sidan prövas extra,** och ger `trasig`: noder i en ring, en lista utanför filen, en PNG över 8192 punkter på någon sida, fler än 10 miljoner trianglar och en fil utan något att visa.
- **`saknas` är det som fattas,** i ordningen i `Egenbrist`. Orden på skärmen är sidans.
- **Kör den i en webbarbetare med en tidsgräns.** En fil som ritar samma yta tusentals gånger tar över en minut att mäta.
- **`rorelsernaPassar(fil, vila)`** säger om standardens bakade rörelser går att spela på dockan utan en egen bakning. Varje led jämförs med vilans: högst 15 grader åt ett annat håll, och 0,75 till 1,33 gånger så lång. Huden ska också ligga åt samma håll från leden som nästa led, högst 45 grader ifrån, annars är den bunden med en annan vridning än standardens. En ändmarkör, en led vars namn slutar på `_End`, räknas inte som nästa led: den visar var leden slutar och inte vart huden går. Filens vridning i själva leden räknas inte, för scenen skriver över den. En nod ovanför eller mellan lederna skriver scenen aldrig över, så den får flytta en led högst 5 mm från standardens plats. Standarddockan har själv ingen sådan nod. Ett prov bär avtrycket av basdockan som det gäller: byts hon ut faller det, och då ska den nya ses över. Gränserna är skattade. En vridning runt ledens egen längd märks inte, och inte heller en i den yttersta leden eller i bara höftens, ryggens, halsens eller underarmens egen bindmatris.

## Dockbygget

Ett bygge håller ihop allt som finns innan dockans version finns: ytan, köpta vyer, mätningen och filen från varje steg. Det byggs av en färdig yta (`yta`) eller av personens bilder och film (`underlag`).

| Anrop | Roll | Gör |
|---|---|---|
| `startaBygge` | `studio` | Prövar personens ja och startar. Samma öppna bygge en gång till ger `fanns`, och ett annat öppet ger `inaktuell` |
| `sparaByggfil` | `studio`, `dealerworker` | Lägger till en fil. Ett steg som körs om ger `fanns` |
| `valjByggfil` | `studio` | Väljer en yta, eller en vy för sin vinkel. Det senaste valet gäller |
| `stangBygge` | `studio` | Stänger. Ett stängt bygge öppnas aldrig igen |
| `lasBygge`, `lasByggen` | `studio`, `dealerworker` | Bygget med sina filer, utan dem som är begärda bort |

- **Jobbet är `bygg-docka`,** se [dealerworkern](../../tjanster/dealerworker/LAS-MIG.md#dockan-byggs-av-en-yta). Uppgiften är `{ bygge, steg }`, där steget `kropp` är från början. Den bär ingen text, och ett fält för mycket nekas.
- **Var ett försök börjar säger `valjByggstart`.** Har jobbet redan sparat ett steg fortsätter det efter det. Ett nytt jobb börjar på uppgiftens steg bara när bygget har precis en yta och precis en fil av varje steg före. Annars går det tillbaka. Ingen fil säger vilken yta den kom ur, så med två kroppar kan en ensam mun höra till den förra.
- **En rad betyder inte att filen finns.** Jobbet skriver raden före filen, så ett avbrott kan lämna en rad utan fil i lagret. Den som läser en stegfil prövar det först.
- **Slagen `docka` och `prov`** är den tvättade dockan, de lätta filerna och rörelseprovet, som jobbet gör före versionen. Raden gör att Radera dealern hittar dem också när det aldrig blir någon version. Ingen väljer dem.
- **Byggets handprofil är bara startvärdet.** Jobbet mäter den färdiga dockans händer, och handprofilen på versionens rad gäller.
- **Jobbets mål ska vara `dealer/<id>/bygge/<id>`** (`byggmal`). Annars hittar raderingen inte ett jobb hos en dealer utan person.
- **Bara studion stänger ett bygge:** när dockan är godkänd, eller när någon börjar om. Dealerworkern har inte rätt till det, och en dealer har högst ett öppet bygge.
- **En fil till ett stängt bygge sparas ändå,** men går inte att välja. Den kan vara betald, och utan rad hittar raderingen den inte.
- **Filerna är alltid privata och bär dealerns person.** En vy och en mätning visar en person, så de kräver att dealern har en.
- **Låsen tas i ordningen person, dealer, bygge.** Byggets rad låses av den som väljer eller stänger.
- **Nytt slag av fil:** en rad i `BYGGFILER`. Databasen prövar bara formen. Skriv aldrig ett namn i slaget, vinkeln eller handprofilen: raderna ligger kvar efter en radering.
- Proven mot databasen ligger i `tjanster/dealerworker/jobb/dockbyggen.test.ts`.

## Gränserna

En färdig fil över någon av dem nekas, med en mening om vad som är för stort. De står i `GRANSER`.

| Mått | Högst |
|---|---:|
| Trianglar | 100 000 |
| Bildens längsta sida | 2048 punkter |
| Filens storlek | 3 MB |

## Två lägen

| Läge | För | Kroppen | Bilder |
|---|---|---|---|
| `docka` | Den neutrala dockan | Förenklas inte: den är redan lätt | Har inga. En fil med bilder nekas |
| `person` | En persons docka | 12 % av trianglarna är kvar | WebP: färgen högst 2048 punkter, normalerna hälften och resten en fjärdedel. En bild förstoras aldrig, och en docka utan bilder går igenom |

`kropp` ändrar andelen. Ljusa släta kläder behöver fler trianglar, omkring 0,4. Händer, hals och huvud hålls alltid tätare än kroppen, och hörnen som ansiktet rör ligger kvar.

Kroppen är den största ytan med hudvikter. Händer, hals och huvud hittas på sina leder. Andra ytor, som ögon och hår, förenklas inte.

## Det som följer med

- Alla leder, med samma namn och ordning. En bakad rörelse passar därför också den lätta dockan.
- Ansiktsformerna som står i mimiken i `@scout/innehall-rigg/format`.
- Inget annat: källans rörelser, kort, extra uppgifter och egna namn på bilder och material tas bort.

Hudvikterna sparas med 16 bitar. Med 8 bitar flyttas fingrarna 0,4 mm, och handen ligger 0,05 mm över filten.

Att flytta om bildens delar och ta bort mörka streck på ljusa kläder finns inte än. Det görs innan den första persondockan görs lätt.

## Prova på den riktiga dockan

Från repots rot:

```
node innehall/dockor/prova-docka.ts <basdockans 3D-fil> <mapp med uppackat paket> <mapp för utdata> --namnlista <fil utanför Git>
```

3D-filer, bilder och bakade rörelser läggs aldrig i Git. Mappen för utdata ska ligga utanför repot. Proven bygger sin docka i kod.

## Dockmappen

`tjanster/dealerworker/jobb/gor-docka.ts` tar samma ord och gör mappen som startinnehållet lägger in: samma kommando, men med dockans första rader i stället för urvalet här.

- Mappen har den lätta dockan (`.glb`), en `.bakad` per rörelse och `docka.json`: basdockans avtryck, raden som bakningen gav (`Bakrad`) och källans höjd.
- **`docka.json` skrivs sist, när allt är mätt.** En mapp utan den är inte färdig. Den skrivs också när något är över sin gräns: läs slutkoden och *Över gränsen* innan mappen används.
- **Källans höjd är inte höjden i scenen.** Figurmodellen skalar också den neutrala dockan, så att armarna blir lika långa som grunddockans. Höjden räknas därför tillbaka med den skalan.
- Kör en ny lista i en ny mapp. Gamla `.bakad`-filer tas inte bort.

## Ta ur listan och radera

Dealrarna i biblioteket. Typerna `Dealerpost`, `Dealerscen`, `Dealerradering` och `Dealerrest` står i `./format`. Alla fyra körs av rollen `studio`, och rutten eller sidan prövar kontot.

| Anrop | Gör |
|---|---|
| `lasDealerposter` | Alla dealrar, den nyaste först: läget, en bild om den finns och scenerna som har dealern. Spelens namn läser sidan med scenernas versioner, genom `lasAnvandning` i `grund/publicering` |
| `sattDealerlage` | Tar dealern ur listan (`retired`) eller tar tillbaka den. Scener och spel som har den fortsätter |
| `raderaDealer` | Begär bort dealerns filer och tar namnet. Städningen i dealerworkern tar filerna. Går inte att ångra |
| `lasDealerrester` | De raderade som har filer kvar, den senast raderade först: hur många filer som är begärda bort (`totalt`) och inte borta än (`kvar`). Är alla borta försvinner raden. En som raderades med sin person är aldrig med |

- **En låst version stoppar alltid raderingen,** också när scenen är gammal, undanlagd eller utan spel. Versionen är fast, och ett spel kan gå tillbaka till den. Utan dealerns filer blir den tom. Ta dealern ur listan i stället. Svaret `anvands` bär scenerna.
- **Ett utkast stoppar inte.** Scenen visas som ofullständig tills någon väljer en ny dealer.
- **En raderad dealer är `retired` och heter `RADERAD_DEALER`** ur `@scout/innehall-personer/kontroll`, som efter `studio.erase_person`. Båda delarna är märket. Därför nekar `provaDealer` namnet för en ny dealer. Raderna ligger kvar, för annat pekar på dem.
- **En dealer med en person raderas aldrig här:** då kommer `har_person`. *Radera allt om personen* tar också spelen, underlaget och leverantörernas kopior.
- **Ett jobb som väntar eller går ger `jobb_pagar`,** för det kan spara en ny fil efteråt. Det hittas på dealerns id i målet eller på beställningens dealer. Ett öppet köp vars jobb är slut stoppar inte än. Det måste det göra innan köp öppnas: punkt 11 under *Öppna spärren* i `grund/jobb/LAS-MIG.md`.
- **Filerna är vyn `dealer_files` och det som `lasInlamnade` hittar.** En nekad fil och ett misslyckat bygge står aldrig i någon version. Den fil som en annan dealer har, eller som är inlämnad till den, ligger kvar tills också den dealern är raderad.
- **Tillbaka ur listan** blir en docka `ready` när den har en godkänd version, och en filmdealer när den står i en låst scen. Annars blir den `draft`. Vägen ut och in godkänner aldrig något.
- **Ordningen:** dealerns lås ensamt, sedan läses raden, scenerna och jobben, sedan filernas rader i id-ordning, och sist märket. `sattDealerlage` tar personens lås delat före dealerns. Den som låser en scen, köar ett jobb eller väljer dealern i ett utkast har dealerns lås, så den som kommer sist väntar och får svaret som gäller då.
- `redan` och `anvands` är svar och ändrar inget. Ett fel rullar tillbaka allt, och inget fel bär ett namn. `anvands` som fel kommer ur `begarRadering`, när en låst scen pekar på en av filerna på ett annat sätt.
- Proven mot databasen ligger i `tjanster/dealerworker/jobb/dealrarna.test.ts` och `dealrarna-samtidigt.test.ts`.
