# Filmklipp

Ett filmklipp är en bit film där dealern gör en sak, till exempel ger ett kort. Paketet har formatet, kontrollen och räkningen kring klippen, och läsningen av dem i databasen. Allt utom `./lagring`, `./foljdval`, `./klippid` och `./generation` går att köra i webbläsaren.

| Dörr | Gör |
|---|---|
| `./format` | Typerna `Filmklipp`, `Kortspar`, `Uppgiftsfil` och `Scenklipp`, klippet som spelaren får det. Fälten är desamma som i databasens `studio.film_clips` |
| `./kontroll` | `provaKlipp` och `provaUppgiftsfil` svarar med en lista med brister. En tom lista betyder godkänt. `provaKortspar` prövar en hämtad kortspårsfil mot sitt klipp. `overTaket` säger om filmen är större än en telefon måste klara |
| `./kortspar` | `kortsparUr` räknar kortets fyra hörn i varje ruta av filmen ur rörelsen den följer. `kortsparUrKnutar` gör det för ett led i en tagning, genom alla knutar. `kortIRuta` läser dem |
| `./foljd` | `motas` säger om två klipp går att spela efter varandra. `iFoljd` ordnar klippen som en hand och räknar upp dem som blev utanför |
| `./paketet` | `klippUrPaketet` känner igen en film ur ägarens rörelsepaket på filens SHA-256. Drar med sig hela paketlistan, så hämta den först när en fil har valts |
| `./filmfil` | `lasFilmfil` läser storlek, antal rutor och takt ur en MP4, utan att läsa bilderna. Den nekas alltid med ett `Filmfel`, vars mening går att visa. Takten är jämn efter samma regel som i dealerworkerns `film/ffmpeg.ts`: ändras den ena ändras den andra |
| `./tagning` | Formatet för en tagning och för en version av dess snitt. `provaTagning` och `provaSnitt` prövar dem, `foreslaSnitt` räknar fram det första förslaget, `rorelserutaVid` läser knutarna och `lageMotListan` säger om ett led fortfarande passar i en rörelselista |
| `./frilagg` | `skapaGronmatning` mäter det rena gröna över en tagning, en ruta i taget. `skapaFrilaggning` gör en ruta mot grönt till bilden på svart med masken under, och säger om spärren mot hål slog till |
| `./matning` | `hoppMellan` säger hur mycket två rutor skiljer sig, med det gröna för sig. `upprepadeRutor` räknar upp rutorna i ett klipp som står stilla fast källan rör sig |
| `./kortfoljd` | `kortUrFilm` räknar ut hur samma film ger ett kort till ett annat mål: rörelsen, kortspåret och hur långt handen ska flyttas i varje ruta |
| `./flytta-hand` | `flyttaHanden` flyttar handen i en ruta ur friläggningen, med flytten ur `./kortfoljd` |
| `./maskbild` | `maskbild` gör en ritad ruta utan bakgrund till bilden på svart med masken under |
| `./uppgift` | `somUppgift` gör ett klipp till det som `passar` i [rorelsescheman](../rorelsescheman/LAS-MIG.md) prövar mot ett kort |
| `./lagring` | `lasFilmuppgift` läser klippets uppgift, filmens SHA-256, om klippet är underkänt och om det kan spelas, `lasFilmdealers` filmdealrarna i bruk och `lasDealernsFilmer` det som en dealers användbara klipp är gjorda för, som rollen `studio`. `sparaTagning`, `sparaStillbilder`, `sparaSnitt`, `lasTagningar`, `lasTagning`, `lasStillbilder` och `lasSnitt` sparar och läser en tagning, `lasTagningForFilm` säger om en film redan är en och `lasDealerperson` vilken person en dealer är. `sparaFilmdealerversion`, `godkannFilmdealerversion`, `filmdealernKlar` och `lasFilmdealrarnasKlipp` sparar och läser en filmdealers klipp. `lasTagningensKlipp` läser klippen som låser en tagning och `taBortTagning` tar bort den. `taFilmklippfiler` ger filerna som försvinner med ett raderat klipp. `sparaTagningensKlipp` sparar klippen som är kapade ur en tagning, och `lasGjordaKlipp`, `lasKapadeKlipp` och `lasDealernsKartfilmer` läser dem åt jobbet, tagningens sida och kartan. `sparaFramraknatKlipp` sparar ett kort till ur samma film, och `lasFramraknadeKlipp` läser dem. `lasScenklipp` läser klippen i en låst scen åt spelarens bord, som rollen `webb`. `granskaFilmklipp` godkänner och underkänner ett klipp, `lasDealernsFilmklipp` läser dem till kartan och `frysFilmdealer` låser dealerns val. Se [Lagringen](#lagringen). Bara för servern |
| `./filmuppgifter` | `filmuppgifter` säger vad som ska filmas för en dealer, och vad som redan finns, räknas fram eller ingår i något annat |
| `./tagningsplan` | `planeraTagningar` lägger uppgifterna i så billiga tagningar som den hittar |
| `./tagningspris` | `prisFor` räknar priset för en tagning och `summera` lägger ihop flera, i hela tal |
| `./tagningsjobb` | Jobbet som läser en uppladdad film: uppgiften (`lasTagningsjobb`), målet i kön (`tagningsmal`) och vad filmen måste klara (`provaTagningsfilm`), med en mening som går att visa |
| `./stillbilder` | `valjStillbilder` säger vilka rutor i en tagning som blir bilder |
| `./foljdval` | Filmerna att välja bland när ägaren säger vad dealern gör (`valbaraFilmer`), vägen tillbaka till listans avtryck (`avtryckFor`), från dem till valen igen (`idFor`), och det första snittet ur dem (`forstaSnittet`). Bara för servern: listan drar med sig alla avtryck |
| `./strecken` | Strecken på remsan: `strecken` säger var de står och hur långt de får gå, `flyttat` vart ett steg leder, `medStrecken` ger snittet med flyttade streck och `snittForHand` det första när ägaren säger vad dealern gör. `landningen` säger i vilken ruta kortet landar och hur långt den får flyttas, och `medLandningen` ger snittet med den flyttad. `hoppfarg` ger hoppets färg, se [Strecken](#så-flyttas-ett-streck) |
| `./filmkort` | `kortomraden` säger var filmens egna kort kan synas i varje ruta av klippet. `skapaKorthal` gör dem till hål i en frilagd ruta, eller svarar nej med en mening som går att visa. Bara för en tagning med `kort: 'syns'`, annars kastar den. Se [Filmens eget kort](#så-blir-filmens-eget-kort-ett-hål) |
| `./mjuk-skarv` | `skarvandar` säger vilken ruta som är ankarets bild för varje led, och `provaAnden` om änden redan är lika, tonas eller nekas. `ankarvikt` ger ankarets del i en ruta, `kortskydd` var inget får tonas, och `skapaToning` tonar en frilagd ruta. Se [Skarven](#så-blir-skarven-mjuk) |
| `./kapjobb` | Jobbet `kapa-tagning`, som gör ett snitts led till klipp: uppgiften (`lasKapjobb`) och målet i kön (`kapmal`) |
| `./klippid` | `klippId` räknar klippets id ur tagningen, snittversionen, ledets nummer och generationen, och `framraknatId` ett framräknat klipps ur källans id, kortet och generationen. Bara för servern |
| `./ledrorelse` | `rorelseForLed` går från filmens avtryck i ett led till rörelsens id, version och rutor, med raderna ur `lasListansRorelser` i [rorelsescheman](../rorelsescheman/LAS-MIG.md). Null när ingen rad passar: klippet sparas ändå, utan rörelse |
| `./generation` | `kapgeneration` räknar generationen för klippen ur en tagning, och `KAPSATT` är räknesättets nummer. Det enda stället där den räknas. Bara för servern |
| `./kapskal` | `kaphinder` säger varför en tagning inte kan bli klipp, och `KAPSKAL` varför ett led inte blev det. `tillTal` och `lasTal` bär lägena och räknesättets nummer genom jobbets framsteg, som bara får ha tal |
| `./framrakning` | `framraknade` ger korten i spelets lista som går att räkna fram ur ett klipp, den längsta flytten först, vart och ett `mojligt` eller `for-langt`. `LANGSTA_FLYTT` är gränsen. Se [Vilka kort som går](#så-väljs-korten-som-går-att-räkna-fram) |
| `./raknajobb` | Jobbet `rakna-kort`, som räknar fram fler kort ur ett klipp: uppgiften (`lasRaknajobb`) och målet i kön (`raknamal`) |

## Det här gäller

- **Ett klipp säger aldrig vilken valör kortet har**, vem personen är eller var filen ligger. Kontrollen nekar varje fält som inte står i formatet. Den ser inte om ett ord är ett namn.
- Rutorna räknas från 0. `bild` är filmens storlek utan masken: med mask är filen dubbelt så hög.
- **Klipp möts bara** i samma ankare och version, och i samma generation, kamera, bordsform och dealer. En film ur paketet har ingen dealer, och dess generation är paketets avtryck.
- **Följden** är den längsta som finns. Den börjar i vilan när klippen går runt. Har klippen för många vägar att pröva (`FLEST_LAGEN` i `foljd.ts`) kan en ännu längre följd finnas. Sedan kommer korten i givens ordning, platsernas spel, vändningen, dealerns fler kort och insamlingen. Ordningen som filerna valdes i spelar ingen roll.
- `bilderPerSekund` ska vara ett heltal i ett klipp, som i databasen. `lasFilmfil` svarar med filens riktiga takt, som kan ha decimaler.
- Paketets otolkade filmer ger null, eftersom listan inte vet vad de visar.
- **En delning från en annan hand än den närmast före räknas som otolkad,** i `./paketet`, `./foljdval` och `./tagning`. Ett klipp säger bara plats och hand, så den hade blivit den vanliga delningen och tagit kortet från fel hand. Regeln är `klipprad` i `klipprad.ts`, en intern fil: läs handling och mål i listan genom den. Den tas bort när klippet kan bära handen, se [innehall/rorelser](../rorelser/LAS-MIG.md#handen-som-en-delning-tar-kortet-från).

## Så räknas kortspåret

1. Två stödpunkter säger vilken filmruta som visar vilken ruta av rörelsen, och det går rakt emellan. Filmen och rörelsen får alltså ha olika takt. Utanför stödpunkterna finns inget kort.
2. Mellan två av rörelsens rutor läggs kortet rakt emellan. Hoppar det längre än 15 cm är det nästa kort ur skon, och de två blandas aldrig.
3. Hörnen är kortets undersida, i `kortHorn`:s ordning. Räkningen är densamma som `hornen` i `visning/scen3d/dockspelare.ts`, som den här mappen inte får läsa: ändras den ena ändras den andra. Här vet räkningen inte vilken plats kortet går till. Den läser i stället åt vilket håll kortet ligger när det är som lägst.
4. Kortet är i full storlek. Rörelsen säger inte att korten i hand 3 och 4 är mindre.

För ett led i en tagning räknas tiden genom alla knutar, med `rorelserutaVid` i `tagning.ts`. Klippets ruta 0 är ledets första, och ett kort som rörelsen säger är dolt finns inte i spåret. `kortsparUrKnutar` kastar en mening hellre än att gissa:

- när ledet har färre än två knutar, som ett led utan rörelse,
- när knutarna inte är hela rutor som ökar i både film och rörelse, inte börjar och slutar i ledets ändar eller pekar utanför rörelsen,
- när ett synligt kort har ett läge som inte går att räkna med.

Spåret säger aldrig valör eller plats. Vilka kort som ligger på bordet kommer ur spelet, med eller utan spår.

## Så blir det ett nytt kort ur samma film

1. `flyttaKort` i `innehall/rorelser` ger rörelsen till målet. Dess nej går vidare som de är.
2. Ett led som visar landningen ska ha en knut i den rutan. Annars vet ingen vilken filmruta som visar släppet. Ett led före eller efter landningen behöver ingen.
3. Kortspåret räknas ur den nya rörelsen med samma knutar. I landningen ligger kortet på målet.
4. Handens flytt är skillnaden i bilden mellan den nya och den gamla rörelsens fingertopp, den som är närmast kortets mitt i landningen. Fingret stannar då på samma ställe på kortet fram till släppet.
5. Punkterna går genom bordets kamera och klippets utsnitt till filmens egna punkter. En punkt räknas från sin mitt, så bildens kant ligger en halv punkt utanför, som i `visning/scen3d/filmyta.ts`. `langst` räknas i kamerans punkter och beror inte på filmens storlek.
6. Svaret är nej när flytten är längre än `langstaFlytt`, när det flyttade kortet hamnar utanför filmens bild, och när en hand som flyttas är utanför den före eller efter flytten.

Flytten är 0 i källans ändar. Slutar ledet i landningen slutar det med flytten kvar, och klippet hör då till målets ankare. Vägen hem i ett eget led börjar med samma flytt, så båda leden räknas till samma mål, med knutarna i hela given.

`flyttaHanden` flyttar handen hel. Flytten avtar längs underarmen och ut från handen, så brett att bilden inte viks. Bild och mask flyttas med samma karta, var för sig, och täckningen läses och skrivs genom maskens kurva. Punkter utanför området är orörda. Utanför bilden fortsätter kantens färg och täckning, så att en arm som når kanten inte får ett hål.

**Kända gränser**

- Knutarnas rörelserutor ska räknas i den rörelse som lämnas in. Räkningen ser inte om de hör till en annan.
- Bara handens 21 punkter prövas mot bildens kant, inte armbågen.
- Kroppen tätt bakom handen böjs med vid en lång flytt.
- Rörelsens hand är inte exakt den filmade personens. Hur väl flytten håller på riktig film är inte prövat. Skicka `LANGSTA_FLYTT` ur `./framrakning` som `langstaFlytt`.

## Så väljs korten som går att räkna fram

Skärmen, rutten, jobbet och `sparaFramraknatKlipp` frågar samma funktion, `framraknade`. Målen kommer ur listan som skickas in, och måtten ur `MATT` och `kortplats`, eller ur ett annat bord. Inget är utskrivet, så ett nytt paket eller ett bord med fler platser kräver ingen ändring här.

- **Ett mål är en rad** med klippets handling, riktning och ankarnamn, på ett kort som ligger åt samma håll som källans. Dealerns egna kort, en annan handling och klippets eget kort är aldrig med, inte heller som för långt bort.
- **Gränsen är `LANGSTA_FLYTT`, 70 av kamerans punkter**, mätt mellan kortens mitt på filten. Ur kort 1 går då hela handen, men aldrig hand 2 ur hand 1 eller tvärtom. Hand 3 och 4 ligger tätare intill, så på några platser går ett kort också dit: där avgör måtten. På en plats ligger de två händernas sista kort så nära varandra att de också går.
- **`mojligt` är inget löfte.** `kortUrFilm` mäter fingret, och går vägen runt en insats kan samma kort bli för långt. Mätt på påhittade rörelser händer det för kort 7 på några platser. Handen kan också hamna utanför bilden. Jobbet måste därför kunna säga nej till ett mål och göra klart de andra.
- **Ankarna:** delar korten ställning, som vid skon, behåller det nya klippet källans ankare. Följer ställningen kortet, som handen vid ett lagt kort, får det målets ur listan. Är källans ställning då inte den som listan har för dess kort är målet inte med: ingen vet hur den ser ut vid det andra kortet.

## Så delas en tagning

En tagning är en lång film där dealern gör flera saker i följd. En version av snitten är en lista med led.

- **Ett led** är rutorna där dealern gör en sak, med samma fält som klippet det blir. Det pekar på rörelsen med filmens SHA-256. Två led får dela skarvrutan, och då har de samma ankare och version där. Finns det rutor emellan står dealern stilla, och de hör inte till något klipp.
- **En knut** säger vilken ruta av tagningen som visar vilken ruta av rörelsen: i ledets ändar, och där kortet landar. Det går rakt emellan.
- **Taken** är 150 led och 8 knutar per led. Texterna får inte ha citattecken, omvänt snedstreck eller osynliga tecken. Så ryms den största listan i databasens 200 000 tecken.

Förslaget räknas ur längderna, aldrig ur bildtakten:

1. Filmerna i följden läggs efter varandra med en gemensam ruta i varje möte, och sträcks jämnt över tagningens rutor. Avrundningen görs från följdens början, så felet växer inte.
2. En film med handling blir ett led. En film utan handling delas vid sina skarvar, och varje bit får handling, mål och rörelse av filmen som visar just de bilderna. Är de flera går en med nivå före en parkerad.
3. Finns ingen sådan film är handlingen null. Ledet blir då inget klipp.

Läget mot listan är det första som stämmer: `utan-plats`, `annat-ankare`, `aldre-rorelse`, `passar`. En film utan nivå ger ingen plats. En egen rörelse som inte är en rad i listan ger `aldre-rorelse`.

## Så flyttas ett streck

- **n led ger n + 1 streck.** `ruta` är första rutan i ledet efter, och för det sista strecket den sista rutan i snittet. Mellan två led flyttas strecket som en enhet, och en lucka behåller sin bredd.
- **Hoppet** mäts mellan `fore` och `efter`. Delar leden rutan är det rutorna på var sin sida om den. Vid filmens kant är den ena null, och då finns inget hopp.
- **Gränserna** `lagst` och `hogst` räknas med de andra strecken där de står, och ett längre steg stannar där. Ett led har alltid plats för sina knutar, så två streck byter aldrig plats.
- **Räkna alltid ur den sparade versionen.** Då växer ingen avrundning. Knutarna inne i ledet följer i proportion, och rörelsens rutor ändras aldrig. Det som `medStrecken` ger godtas av `provaSnitt`.
- **Landningen** är en knut inne i ledet, och bara den flyttas. Snittet säger inte vilken knut det är, så rörelsens landningsruta är ett argument, som i `kortUrFilm`: ett led kan ha två kort. Den får stå från rutan efter knuten före till rutan före knuten efter. Svaret är null när ledet inte har något kort, när ingen knut har rutan, när knuten är ledets första eller sista, och för en ruta utanför gränserna. En knut i änden flyttas med strecket.
- **För hand:** filmer som inte möts får en skarv emellan, och nästa börjar på rutan efter. Styckena får rutor efter hur många filmer de har.
- **Färgen** är grön till och med 1,5, gul till och med 3 och röd däröver, för `bild` ur `hoppMellan` med bilden 160 punkter bred. Gränserna är mätta på 36 gamla filmer, och inget av deras 275 snitt är rött. Talet säger hur lika bilderna är, inte att strecket står rätt.

## Så blir en uppladdad film en tagning

Webbläsaren prövar filmen före uppladdningen, rutten köar jobbet `las-tagning`, och [dealerworkern](../../tjanster/dealerworker/LAS-MIG.md#läsningen-av-en-tagning) prövar om och sparar. Jobbets prövning är den som gäller.

- **Filmen** har minst 2 rutor, jämn takt, högst 60 bilder per sekund och högst 10 minuter. Den är högst fyra gånger så hög som bred, för annars ryms inte mätningen av det gröna. Ändras en gräns räcker `provaTagningsfilm`.
- **Takten** avrundas till närmaste hela, och varje ruta är kvar: 29,97 blir 30.
- **Stillbilderna** är 24 rutor jämnt över filmen, och rutan före, på och efter varje snitt. Högst 500. Blir de fler faller de sista snittens bort, aldrig remsans.
- **Uppgiften bär bara id:n, avtryck och ja eller nej.** Ett fält för mycket nekas, så att inget namn följer med i kön.

## Så räknas friläggningen

Rutorna är `rgb24`. Måtten i punkter gäller en bild som är 1280 punkter bred och följer bildens bredd.

1. **Det rena gröna** är varje fälts ljusaste gröna färg under hela tagningen. Ett fält som alltid är täckt, är mycket svagare än de andra, har en annan ton än skärmen eller ligger i en skugga som aldrig flyttar sig får färgen av fälten intill. Skärmens ton är den som det finns mest grönt i, så ett grönt plagg som täcker samma fält hela tagningen blir inte bakgrund. Når det mörka ända ut i bildens kant, som ett bord framför en ljusare vägg, är det skärmens eget ljus och står kvar.
2. **Rutans ljus** räknas bort, både i mätningen och i friläggningen. Kameran kan alltså bli ljusare eller mörkare under tagningen utan att bakgrunden får en slöja.
3. **Bakgrund** är det som är minst hälften så grönt som det rena gröna och har lika lite rött, och mörkare grönt som hänger ihop med det.
4. **Kanten** räknas där färgen ligger mellan det gröna intill och dealerns färg intill. Sex punkter in är täckningen alltid hel och färgen orörd.
5. **Skuggan** är svart med delvis täckning, högst 0,6.
6. **Spärren mot hål** svarar med `hal` när ett grönt stycke inne i dealern är större än 30 punkter, när grönt i en annan ton än skärmens är bredare än ungefär 13 punkter, eller när mörkgrönt som når skärmen är bredare än en kontaktskugga. Det gröna står då kvar i bilden, och klippet ska inte bli färdigt.

**Kända gränser**

- Ett plagg i skärmens egen ton blir genomskinligt utan att spärren slår till. Samma ton betyder att rött och blått mot grönt skiljer sig högst 0,12 från det rena gröna, och att plagget är minst hälften så grönt. Det gäller också ett smalare plagg än 13 punkter i en annan ton. Det syns när klippet granskas.
- Är skärmen själv i två toner, som ett bord i ett annat grönt tyg än väggen, slår spärren till på den ena. Samma ton är högst 0,12, som ovan.
- Spärren kan slå till i onödan: vid en bred och mycket djup skugga, och vid en arm som är suddig av fart över mer än omkring 22 punkter i vitt eller 42 i hudfärg (mätt på ritade rutor).
- En skugga som ligger still hela tagningen och är svagare än omkring en femtedel, eller når bildens kant, syns bara i sin kant eller inte alls.
- Är skärmen i skugga i mer än fyra femtedelar av det som syns räknas skuggan som rutans ljus.

**Masken** visas av `medMask` i `visning/scen3d/filmyta.ts`, som den här mappen inte får läsa: vitt syns, svart är genomskinligt, och färgen är redan gånger täckningen. Ytan läser masken genom en kurva, så friläggningen skriver den genom samma kurva baklänges. Kurvan står i `maskkurva.ts`, åt båda hållen, och är ingen dörr. `frilagg.ts`, `flytta-hand.ts`, `maskbild.ts`, `filmkort.ts` och `mjuk-skarv.ts` delar den. Ändras kurvan i den ena mappen ändras den i den andra och i `prov/frilagg.test.ts`.

`gront.ts` säger när en punkt är grön. `frilagg.ts` och `matning.ts` delar den, och den är ingen dörr.

`filmpunkt.ts` räknar om kamerans bild till filmens punkter, och avståndet från en punkt till ett kort där. `kortfoljd.ts`, `filmkort.ts` och `mjuk-skarv.ts` delar den, och den är ingen dörr.

`falt.ts` har reglerna som `kontroll.ts` och `tagning.ts` delar, och är ingen dörr.

## Så blir filmens eget kort ett hål

En köpt film visar ofta ett eget kort. Ytan där det syns blir genomskinlig, så att spelets kort syns där. Ordningen är friläggning, hål, kodning. Måtten är andelar av kortets längsta sida i bilden och följer filmens storlek.

1. **Området** är kortets fyra hörn i kortspåret, med en marginal på 9 %. Ett kort som har landat, eller låg stilla när spåret släppte det, är också med, för det ligger kvar i filmen. Skicka klippets landningar till `kortomraden`: landar kortet strax före nästa syns det bara i en ruta. De räknas i klippet, som `slappruta`, alltså knutens `filmruta` minus ledets `forsta`. Utanför området ändras ingen punkt.
2. **Kortet** är det som är ljust och nästan utan färg mot det vitaste i området. Ett kort i skugga räknas alltså.
3. **Trycket** är det som är helt omgivet av kortet, och blir också hål. Två filmer där bara trycket skiljer ger samma ruta. Inget i svaret säger vilket kort det är.
4. **Handen** är det som hänger ihop med något utanför området. Den står kvar. I gränsen mot kortet räknas handens del av punkten ut, och masken skrivs genom kurvan.
5. **Skuggan** på det gröna står kvar.

Svaret är nej hellre än en gissning, och då görs klippet inte:

- när kortets färg finns i ringen strax utanför området. Då sticker filmens kort ut, eller så är handen, handsken eller manschetten lika vit,
- när något vid handen har en färg som handen nästan inte har i ringen, till exempel en bild på kortet under ett finger, eller röda naglar,
- när något på handen är lika ljust som kortet, till exempel en vit, blek eller blank nagel, eller en ring. Ett kort som bara syns i en sluten glipa mellan två fingrar, eller som är helt omgivet av handen, ger därför också nej,
- när handen har en färg som korten trycks i, till exempel en svart, mörkgrå eller röd handske. Mycket mörk hud ger också nej, för svart tryck går inte att skilja från den.

`punkter` har ett tal för varje område, i samma ordning, och `kortomraden` ger varje kort samma plats i alla rutor. Talet är 0 när inget av kortet syns där. Är det 0 i varje ruta från landningen för kortet som ledet lägger, följer filmen troligen inte rörelsen, och det ska den som gör klippet säga nej till. Titta på just det kortet: ett kort som landade tidigare har ofta sina punkter. Det som ligger i två områden räknas inte i något av dem, så skicka varje kort bara en gång.

**Kända gränser**

- Måtten är satta mot ritade rutor. De är inte prövade på riktig film.
- Ett litet märke som rör ett finger och är i nästan samma färg som huden kan bli kvar. Se efter när klippet granskas.
- Något ljust på ett finger som når ut till det vita av kortet kan bli ett hål i fingret, till exempel en vit nagel som sticker ut över kortet, eller en ring när fingertopparna ligger ihop. Se efter när klippet granskas.
- Andra vita föremål intill kortet ger nej, också ett annat kort vars område inte skickades med.
- Kortet ska vara nästan vitt i filmen. I ett tydligt färgat ljus hittas det inte, och då är `punkter` 0.

## Så blir skarven mjuk

Klippets första och sista rutor tonas mot ankarets bild, så att alla klipp ur en tagning möts i samma bild. Ordningen är friläggning, hål, flyttad hand, toning, kodning.

1. **Ankarets bild** är tagningens ruta där snittet först är i ankaret, räknat på namn och version som i `motas`. Den behöver ingen egen fil eller rad. Rutan går genom samma friläggning och hål som klippet, med klippets utsnitt.
2. **Avgörandet** görs för varje ände. Är änden ankarets ruta är den `lika`, och då är ankaret null i `skapaToning`. Annars mäts hoppet på tagningens egna rutor, 160 punkter breda och aldrig frilagda. Grönt och gult tonas, och rött nekas, med `hoppfarg` ur `strecken.ts`. Hoppet följer med i svaret.
3. **Vikten** är 1 i ändens ruta och 0 från åtta rutor in. I ett klipp under 16 rutor är toningen halva klippet, så att ingen ruta tonas mot två bilder.
4. **Kortskyddet** är varje läge där kortspårets alla hörn är högst 1 cm över filten. Det gäller i hela klippet, också före landningen. Inget tonas i kortet och 12 % av dess längsta sida utanför, och toningen är full efter 12 % till. Hålet för filmens eget kort når 9 %, så det ligger alltid innanför: höjs `MARGINAL` i `filmkort.ts` höjs skyddet. Ett kort i handen skyddas inte, för annars tonas handen men inte fingrarna om kortet.
5. **Toningen** blandar färg och täckning med samma vikt, täckningen genom maskens kurva. En arm som bara finns i den ena bilden blir genomskinlig och behåller sin färg.

Toningen ändrar aldrig antalet rutor, kortspåret eller `slappruta`. Den rör bara bilden.

**Kända gränser**

- Hoppet hittar inte varje fel pose: 60 % av andra rutor ur samma film är också gröna. Titta på skarven när klippet granskas.
- Visar filmen egna kort höjer varje kort på filten hoppet med omkring 0,2 till 0,3 (räknat). Efter tio till femton kort kan änden nekas fast posen är rätt.
- Är handen över kortets yta i klippets ände tonas den inte just där.
- Rör sig handen fort i de åtta rutorna kan en svag dubbelbild synas.
- Två tagningar av samma dealer har var sin ankarbild, så skarven mellan dem blir inte mjukare. Ett framräknat kort som slutar i landningen har ett ankare som inte finns i snittet, och den änden tonas inte.
- Måtten är bara prövade på ritade rutor.

## Så planeras tagningarna

1. **Uppgifterna.** Bland korten på en plats filmas ett, och resten räknas fram. Dealerns egna kort filmas alla. En rad är filmad när dealerns klipp tillsammans har varje bit av den, mot samma version av ankarna. Klippet prövas med `passar`, som när ett klippval sparas: ett spärrat klipp, ett för ett annat bord och ett som är för långt räknas inte. En rad som ligger inne i en annan rad som filmas står för sig i `ingar`.
2. **Tagningen** börjar och slutar i `stilla`: vid skon eller där dealern vilar. Mellan två uppgifter går den kortaste vägen som ryms. Vägen filmas också (`vag`), och får vara något som redan är filmat. Skicka därför med `vagar`, annars kan en uppgift bli `onadda`.
3. **Bilderna** är varje skarv mellan två led och varje landning. Handbytet räknas inte.
4. **Sekunderna** som betalas är hela, och filmen har en ruta mer än stegen: precis åtta sekunder betalas som nio.
5. **Sökningen** prövar ett fast antal flyttar och läser ingen klocka, så samma uppgifter i samma ordning ger samma plan. Planen är den billigaste som den hittar. Provet jämför små planer med den billigaste som finns.
6. **Priset** avrundas uppåt för varje tagning. Det som inte går att räkna är null, aldrig 0: en rad utan pris, två valutor eller en tom lista. Inget här köper något.

Den kortaste vägen räknas bara ur uppgifterna och `vagar`. Om ett framräknat kort behöver en egen film vet ingen förrän filmen finns.

## Lagringen

`lasFilmuppgift` svarar null när klippet saknas, hör till en annan dealer eller har en beställning som gäller en annan dealer. Databasen har ingen regel för det sista, så den som sparar ett filmklipp ska också pröva det. Ett klipp utan beställning går igenom.

**En tagning** är en rad i `studio.film_takes`, en rad per bild i `studio.film_take_stills` och en rad per version av snitten i `studio.film_take_cuts`. Ingen av dem ändras efteråt, utom att en tagning kan tas bort.

| Gör | Roll | Gäller |
|---|---|---|
| `sparaTagning` | `dealerworker` | En film är en tagning. Samma innehåll en gång till ger `fanns` och samma id, så ett jobb går att köra om. Något annat på samma film ger `inaktuell` |
| `sparaStillbilder` | `dealerworker` | En bild per ruta. Rutan ska finnas i filmen. En annan bild på samma ruta ger `inaktuell` |
| `sparaSnitt` | `studio`, `dealerworker` | Versionen är den som läsaren såg, plus ett. Hann någon före blir det `inaktuell`: läs om |
| `taBortTagning` | `studio` | Ger `borttagen`, `redan` eller `anvands` med klippen. En okänd tagning och en annan dealers ger samma `saknas` |
| Läsningarna | `studio`, `dealerworker` | `lasSnitt` ger den senaste versionen om ingen anges, och prövar den igen. En borttagen tagning går att läsa och har då `borttagen`. `lasTagningForFilm` svarar också för en borttagen, och för vilken dealer som helst: jämför dealern |

- Den som anropar äger transaktionen, prövar kontot och skriver journalen. Skrivningen tar personens och dealerns lås delat, i den ordningen. Den som raderar personen tar personens ensamt, och `taBortTagning` tar dealerns ensamt.
- **Ett klipp låser tagningen** tills ägaren har raderat det, också när det är tillbakadraget. Det gör varje klipp som är kapat ur tagningen, är gjort ur samma film eller pekar på en fil som skulle försvinna med den, genom vilken filkolumn och hos vilken dealer som helst. Det räcker alltså med dockans film som bearbetning eller en stillbild som referens.
- **Den som sparar ett klipp** ur en tagning ska ta dealerns lås delat och sedan läsa att tagningen finns kvar. Varje fil som klippet pekar på, också underlaget, låses med `lasFilerForPekare`: databasen nekar inte en fil som redan är begärd bort.
- **Borttagningen** begär bort originalet, dockans film och stillbilderna med `begarRadering` i [grund/filer](../../grund/filer/LAS-MIG.md), och dealerworkerns städning tar dem sedan. En fil som en annan tagning har kvar blir kvar tills den sista tas bort, och ett klipp på den låser först då. Pekar en ankarbild, en rörelse eller en låst scen på en av filerna blir det felet `anvands`, utan klipp. Nekas en fil ändras inget. Ingen grind och inget ja från personen krävs.
- **Filerna kan visa ett ansikte.** De är av slaget `filmklipp`, ligger i det privata lagret och bär dealerns person. Annars blir det `ogiltigt`.
- `saknas` betyder att dealern, tagningen eller filen inte finns eller är borttagen, eller att beställningen gäller en annan dealer. Raderas personen blir det `ogiltig_data`, ur databasens egen spärr. Inget fel bär ett värde.
- Det gröna har högst 4 096 fält, som ryms i databasens 65 536 tecken.
- `studio.film_clips` har plats för tagningen, snittets version och ledets nummer. Bara `sparaTagningensKlipp` fyller dem. Ett klipp ur `sparaFilmdealerversion` har dem tomma.

**Klippen ur en tagning** är rader i `studio.film_clips`, ett per led, snittversion och generation. De ändras aldrig, utom granskningen och rättigheten.

| Gör | Roll | Gäller |
|---|---|---|
| `sparaTagningensKlipp` | `dealerworker` | Sparar klippen i en transaktion per tagning. Samma anrop en gång till ger `fanns` och samma id:n. Annat innehåll under samma id ger `inaktuell` |
| `lasGjordaKlipp` | `dealerworker` | Klippen som har en rad ur en snittversion i en generation, med filmens och kortspårets id:n. Också underkända och raderade. Raden skrivs före filerna, så jobbet ser själv efter i lagret vad som återstår |
| `lasKapadeKlipp` | `studio` | Alla klipp som är kapade ur tagningen, med led, snittversion, generation och granskning. Också underkända och raderade: `lasTagningensKlipp` säger vilka som låser |
| `lasDealernsKartfilmer` | `studio`, **bara kartan i steg 3** | En filmdealers klipp med filernas platser i lagret, och klippets id, tagning och snittversion. Ogranskat och underkänt är med |

- **Steg 4, en scen och en spelare får aldrig läsa `lasDealernsKartfilmer`**: den har klipp som ingen har godkänt. De har `lasFilmdealrarnasKlipp` och `lasScenklipp`. Spärrat, raderat och tillbakadraget är inte med, som i `lasDealernsFilmklipp`, och inte heller ett klipp med en privat eller bortbegärd fil eller en dealer vars person raderas eller är raderad.
- **Den som kapar säger bara det den ensam vet:** ledets nummer, filmen, kortspåret, rörelsen, bilden och de två rutorna för handen. Rutorna, handlingen, målet och ankarna läses ur ledet. Metoden, kvaliteten, kameran, bordsformen, takten, originalet, dockans film och beställningen läses ur tagningen.
- **Ett klipp väntar alltid på granskning** och har oklar rättighet. Det är databasens förval, och rollen får inte skriva något annat.
- **Generationen** är ett kort avtryck av hur filmen räknades: 1 till 40 små bokstäver, siffror och bindestreck, aldrig ett id. Ett nytt räknesätt eller ett nytt snitt ger nya klipp, och de gamla ligger kvar. Klipp ur två generationer möts aldrig.
- **`kapgeneration` ger varje tagning sin egen generation,** också två av samma dealer: skarven mellan dem är inte mätt. En hand går alltså inte att sätta ihop ur två tagningar än. Höj `KAPSATT` när räkningen ändras eller när dealerworkerns container får en annan FFmpeg. Annars ger samma klipp andra byte, och ett avbrutet jobb kan inte laga det som saknas.
- `ogiltigt` är ett led utan handling, ett led med kort utan kortspår, en film eller ett spår som är privat eller av fel sort, och samma led eller film två gånger. `saknas` är en okänd, borttagen eller en annan dealers tagning, en okänd snittversion, ett led eller en rörelse som inte finns och en fil som är begärd bort. `ogiltig_data` är databasens egna spärrar, till exempel när personen raderas.
- **Dörren prövar inte personens ja**, och inte heller `sparaTagning` gör det. Den som anropar gör det med `dealerbevis` i samma transaktion. Den läser inte heller filerna: `provaKortspar`, `overTaket` och spärren mot hål prövas innan.
- **Registrera filmerna i samma transaktion.** En publik fil bär inte personens märke, så en film som inget klipp pekar på hittas inte när personen raderas.

**Ett framräknat klipp** är en rad i `studio.film_clips` med källan i `derived_clip_id` och `flyttat-kort` i `derived_by`.

| Gör | Roll | Gäller |
|---|---|---|
| `sparaFramraknatKlipp` | `dealerworker` | Sparar ett kort ur en källa. Samma anrop en gång till ger `fanns` och samma id, och en annan film till samma kort ger `inaktuell` |
| `lasFramraknadeKlipp` | `studio`, `dealerworker` | Klippen ur en källa, med kortet, generationen, granskningen och filernas id:n. Också underkända och raderade. Jobbet hittar här det som ett tidigare försök har sparat |

- **Källan** är dealerns eget klipp, kapat ur en tagning som finns kvar. Den är varken framräknad, underkänd eller spärrad, och ingen av dess filer är begärd bort. Annars blir det `ogiltigt` eller `saknas`, som för klippen ur en tagning. Den ändras aldrig, och ägarens svar om den ärvs aldrig: det nya klippet väntar på granskning med oklar rättighet.
- **Rutten prövar mer än dörren.** Att ägaren har raderat eller dragit tillbaka källan står i `studio.clip_choices`, som `dealerworker` inte läser. Den som köar jobbet prövar det. Personens ja prövas av den som anropar, med `dealerbevis` i samma transaktion.
- **Rörelsens fyra fält är tomma.** Filmen följer inte källans rörelse till det nya kortet, så den som läste dem hade lagt kortet på källans plats. Rörelsen finns hos källan.
- **Snittets tre kolumner är tomma**, för klippet är inte kapat. `lasGjordaKlipp` och `lasKapadeKlipp` ser det därför aldrig, och `tagning` är null i `lasDealernsKartfilmer`. Originalet står kvar, och det låser tagningen också när källan är raderad.
- **Generationen är källans**, räknad med `kapgeneration`. En källa med ett äldre räknesätt ger `ogiltigt`: kapa om den först.

**En filmdealers version** är en rad i `studio.film_dealer_versions`, en rad per klipp i `studio.film_clips` och klippens ordning i `studio.film_dealer_clips`.

| Gör | Roll | Gäller |
|---|---|---|
| `sparaFilmdealerversion` | `studio` | Versionen sparas med sina klipp, alla som förval, och väntar på granskning. Samma innehåll en gång till ger `fanns`. Något annat på samma version, eller på ett klipp som finns, ger `inaktuell` |
| `godkannFilmdealerversion` | `studio` | Godkänner en version som väntar. Dealerns status ändras inte: den äger `innehall/dockor` |
| `granskaFilmklipp` | `studio` | Godkänner eller underkänner ett klipp, med kontot och databasens tid. `sag` är det skärmen visade: har klippet blivit något annat blir det `inaktuell`. Samma svar igen ändrar inget. Godkänt och underkänt går att byta, men inget blir nytt igen |
| `lasDealernsFilmklipp` | `studio` | Klippen till kartan, med granskningen, valet som gäller, versionens val, om klippet följer med och om det går att välja. Med `{ ocksaBorta: true }` också de tillbakadragna och de raderade, med läget i `rad.lage`. Ett spärrat är aldrig med |
| `taFilmklippfiler` | `studio` | Tar låsen och ger filerna som försvinner när klippen raderas: filmen och kortspåret. Ändrar inget. Ett okänt klipp och en annan dealers ger samma `saknas` |
| `frysFilmdealer` | `studio` | Låser dealerns val som en godkänd version. Finns innehållet redan i en godkänd version blir det `oforandrad` med den |
| `filmdealernKlar` | `studio` | Säger om versionen är godkänd, och inget om filerna |
| `lasFilmdealrarnasKlipp` | `studio` | Förvalen i varje filmdealers högsta godkända version, som `Dealerklipp` med filernas platser i lagret. Det som är spärrat, underkänt, raderat eller tillbakadraget är inte med |
| `lasScenklipp` | `webb` | Klippen i **scenens** låsta version av filmdealern, aldrig i hennes senaste, som `Scenklipp` med filernas adresser. Det som är bortvalt, spärrat, raderat eller privat är inte med |

- Filmen och kortspåret är två filer av slaget `filmklipp`, och båda ligger i det **publika** lagret. En privat fil ger `ogiltigt`. Tagningen som klippen är kapade ur är privat.
- **`lasScenklipp` prövar ingen behörighet.** Den som anropar har prövat spelaren, och tar scenens och dealerns id:n ur `lasPublikScen`, aldrig ur webbläsaren. Filerna läses bara genom vyn `studio.scene_files`, för scenens egen id och version. Ut går aldrig ett id, dealern, personen, rättigheten, metoden eller generationen.
- Ankarnas versioner i ett `Scenklipp` är små nummer som bara gäller i svaret. Klipp ur två generationer får aldrig samma, så de möts inte. `spar` är null när klippet inte har något kortspår och när spåret är raderat: rollen `webb` ser inte skillnaden.
- Slutordet och stämningen i ett `Scenklipp` går ut som för dockan: ordet som ett litet nummer, och en stämning utanför spelets lista som null. Ingen text som någon har skrivit når spelaren.
- Rollen `webb` når inte klippvalen, och `lasScenklipp` frågar aldrig efter granskningen. Ett klipp som dras tillbaka eller underkänns spelas därför i scener som redan är låsta tills filen raderas eller klippet spärras.
- **Raderas ett klipp** försvinner filmen och kortspåret. Tagningen, referensen och den bearbetade filen är aldrig med: databasen nekar en fil som är både underlag och film. En fil hålls kvar när ett annat klipp som inte är raderat, en ankarbild eller en rörelse har den, hos vilken dealer som helst utom en raderad. Den följer då med det sista klippet.
- **Ordningen när ett klipp raderas:** bolagen i id-ordning tas av ytan. `taFilmklippfiler` tar sedan personen delat, dealern ensamt och filernas rader i id-ordning, och söker delade filer i en egen fråga efter låset. Kontot låses sist, av `lasAnvandning`. Efter det kommer `taBortKlipp` i [rorelsescheman](../rorelsescheman/LAS-MIG.md) och `begarRadering`, som prövar de låsta scenerna.
- **Ett tillbakadraget klipp** går inte att ta tillbaka. Det finns kvar tills det raderas, för ett spel kan visa det, och därför låser det också sin tagning.
- En ändring blir en ny version. Ett klipp ur en tidigare version får vara med igen när det är samma klipp.
- **Dealerns val** läggs över den senaste versionen som inte är underkänd, med `urval.ts` i [rorelsescheman](../rorelsescheman/LAS-MIG.md). Kartan och låsningen läser samma underlag. Ett klipp i versionen läggs under som ett förval utan texter, för så kom det in. Allt annat står i dealerns egna rader, och därför går en tömd text eller ett ändrat förval att ta tillbaka.
- **Aldrig med i en låsning:** ett klipp som är bortvalt, underkänt, spärrat, vilande, tillbakadraget eller raderat, eller gjort för en annan kamera eller bordsform. Ett underkänt är med på kartan, så att svaret går att ändra. Underkänns ett klipp ändras ingen version som finns.
- **Ett klipp som föll ur den senaste versionen** kommer inte tillbaka av att det godkänns igen. Det väljs på kartan.
- **Bristerna i en låsning:** versionen under väntar på granskning, eller ett valt klipp är varken godkänt självt eller med i en godkänd version (`ogranskat`). Resten kommer ur `provaUrvalet`: ett krävt kort utan klipp, och ett kort utan förval. Vägen hem prövas bara när den godkända versionen redan klarar den, så en filmdealer får byggas upp lite i taget.
- **Lägg ut använder inte `frysFilmdealer` än.** Den låser valen, aldrig scenen, och prövar inte filerna: det gör `frysFilm` i `innehall/scener`, i samma transaktion.
- **Är dockan filmad** pekar ledet i tagningens snitt på den bakade filens SHA-256, eftersom en hel giv följer två av paketets filmer. `lageMotListan` känner inte igen den och svarar aldrig `passar`.

Inga filmer ligger i Git: proven bygger sina egna i minnet. Proven av lagringen kräver provdatabasen, så `npm run prov` utan mapp hoppar över paketet. Kör `node verktyg/prov.ts innehall/filmklipp`.
