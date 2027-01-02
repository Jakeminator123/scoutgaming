# Rörelser

En rörelse är en sak dealern gör, ruta för ruta: ge ett kort, lägga ut en marker, vila. Paketet har formatet, kontrollen och härledningen, som räknar fram nya rörelser ur dem som finns. De är ren räkning och går att köra i webbläsaren. I `paket/` ligger listan över ägarens filmade rörelser och koden som tar in dem. Här sparas också en dealers egna rörelser, och här står regeln för vilka vägar som fyller ett hål på kartan.

| Dörr | Gör |
|---|---|
| `./format` | Typerna `Rorelse` och `Spar`, och `Andring`, en ändring i ett recept |
| `./kontroll` | `provaRorelse` svarar med en lista med brister. En tom lista betyder godkänt |
| `./harled` | `flyttaKort` gör samma giv till ett annat kort, och `baklanges` gör marker in av marker ut |
| `./vagar` | `vagarna` svarar med vägarna som ger något när ett klipp saknas, och med skälet för de andra, som koder. Ren räkning |
| `./rakna-fram` | `rorelsenUr` gör en rad ur listan till en rörelse, och `provaFramrakning` räknar fram ett kort som saknas ur den närmaste raden som når dit. Bara servern |
| `./justera` | `justera` lägger ett recept på en rörelse och svarar med en ny. `toning` säger hur stor del av en ändring som gäller vid en tid, `frihet` hur mycket varje arm och blicken får röra sig i varje ruta, och `strackt` om armen är sträckt så långt den får |
| `./paket/lista` | `LISTA`: en rad per film i rörelsepaketet, med handling, mål, skarvar och var korten ligger |
| `./paket/kvitto` | `KVITTO`: vilket paket listan är gjord ur, och vad intaget räknade och jämförde |
| `./paket/format` | Typerna för listan och kvittot, `ankarversion` och `rutavtryck`, och `namnlisttext` som läser namnlistans fil |
| `./paket/delning` | `kallhand` säger vilken hand en delning tar kortet från, `arAlternativ` om det är en annan än den närmast före, och `delningsbrister` vilka delningar i en lista som nekas. Ren räkning |
| `./paket/graf` | `grafUr` gör listan till en graf, `spela` ger den kortaste följden av filmer för en runda och `kedja` för ett steg |
| `./paket/spar` | `lasSpar` läser ett uppackat paket och ger en films rutor som `Spar`, och flera filmer i följd som en hel giv från skon till skon |
| `./paket/lagret` | `lasSparUrLagret` svarar som `lasSpar`, men läser klippens spår ur det privata lagret. Bara servern, som rollen `studio` eller `dealerworker` |
| `./lagring` | `sparaPaketlistan` och `sparaRorelse` skriver paketets rörelser i databasen, och `laggEgenfil` och `sparaEgen` en dealers egen, som rollen `studio`. `lasEgna` och `lasEgenfil` läser en dealers egna, också som `dealerworker`. Når aldrig webbläsaren |
| `./prov/provspar` | Påhittade rörelser till prov i andra mappar. Bara prov får läsa den |

**I webbläsaren:** `./vagar`, `./paket/lista`, `./paket/kvitto`, `./paket/delning` och `./paket/graf` går att läsa som de är. Ur `./paket/format` och `./paket/spar` tar webbläsarkod bara typerna, med `import type`, eftersom de läser Node-moduler. `./paket/lagret` och `./rakna-fram` når aldrig webbläsaren.

De här filerna är interna:

| Fil | Gör | Används av |
|---|---|---|
| `egna.ts` | Den egna rörelsens fil: id:n ur nyckeln, formen och läsningen | `lagring.ts` |
| `omvag.ts` | Söker vägen runt insatsringarna. Har också kortets skugga och den mjuka kurvan | `harled.ts` och justeringen |
| `hemvag.ts` | Söker hur fort flytten måste vara borta när handen går hem. Har också avstånden till skon och mellan händerna | `harled.ts` och `handgrans.ts` |
| `flytt.ts` | Flyttar en hand i en ruta, med eller utan kortet | `harled.ts` och justeringen |
| `grepp.ts` | Vilken hand som bär kortet, och hur fri varje arm och blicken är i varje ruta | `justera.ts` |
| `handgrans.ts` | Prövar en flyttad ruta mot källans | `justera.ts` |
| `paket/kalla.ts` | Räknar klippet och den hela given ur rutorna, varifrån de än kommer | `paket/spar.ts`, `paket/lagret.ts` och kommandot |
| `paket/klippfil.ts` | Skriver och prövar spårfilen, ett klipp per fil | `paket/lagret.ts` och kommandot |
| `lagg-i-lagret.ts` | Kommandot som lägger paketet i det privata lagret, se nedan | Den som tar in ett paket |

## Det här gäller

- **Rörelsens id kommer alltid från den som anropar**, aldrig ur spåret eller ett filnamn. I källan kan de bära ett personnamn. Kontrollen nekar fält som inte står i formatet, men ser inte om ett ord är ett namn.
- Spår ligger aldrig i Git. Proven använder påhittade spår ur `prov/provspar.ts` och `prov/minipaket.ts`.
- `Spar` har samma fält som figurmodellen i `innehall/rigg/figur` läser, så ett spår lämnas över som det är. Paketet läser inte riggen: ändras fälten där ändras de här också.
- Rutorna räknas från 0. `landning` är rutan där kortet eller markern ligger på bordet, och där ligger det helt stilla. Hur det räknas åt andra hållet står i `format.ts`.
- **Rutans `mjukOppning`** är ett valfritt ja eller nej ur paketet. Det följer med genom läsningen, lagret och en egen rörelse. Styrkoden i riggen läser det bara för en docka med handprofilen m1. Fältet `provfack` är inte med i formatet: intaget lämnar det och räknar det i kvittot, och `provaRorelse` nekar det.
- Var korten ligger och hur många klipp som finns står aldrig här. Målet kommer som argument, ur `@scout/innehall-bord/platser`.

## Lagringen

- **Paketets rörelse har ingen dealer** och delas av alla dockor. Filen bakom den är listan i repot, en enda rad för alla rörelser. Spåren har egna filer, se [nästa avsnitt](#paketet-i-det-privata-lagret).
- **Listans sökväg bär dess avtryck.** Ett nytt paket ger en ny lista, och den behöver ett nytt id. Samma id med annat innehåll ger `inaktuell`.
- **Id och slug kommer från den som anropar**, aldrig ur paketets egna id:n.
- **En sparad version ändras aldrig.** Samma innehåll en gång till ger `fanns`, annat innehåll `inaktuell`, fel form `ogiltigt` och en fil som är okänd, borttagen eller av ett annat slag `saknas`. En ändring blir en ny version.
- **Namnet, rättigheten och anmärkningen jämförs inte.** Dem får studion ändra i efterhand, och en ny körning ändrar dem aldrig tillbaka.
- Spara rörelserna före schemat och bakningen, som pekar på dem. Provet mot databasen är `tjanster/dealerworker/jobb/rorelser.test.ts`.

## En dealers egna rörelser

En egen rörelse är framräknad eller justerad och hör till en enda dealer. Den sparas i tre steg, och ett avbrott mellan dem går att köra om med samma nyckel:

| Steg | Gör | Kod |
|---|---|---|
| 1 | Filens rad i registret, i en egen transaktion. Databasen prövar också rörelsens rader här, men de tas tillbaka | `laggEgenfil` |
| 2 | Filen till det privata lagret, och sedan prövas radens läge en gång till | `laggEgenfil` |
| 3 | Rörelsens två rader, i anroparens transaktion tillsammans med beställningen och jobbet | `sparaEgen` |

```ts
const egen = await laggEgenfil({ pool, lager: privat }, { nyckel, dealerId, personId, rorelse, nu }, avbryt);
await transaktion(pool, async (tx) => { await sparaEgen(tx, egen, nu); /* beställningen och jobbet */ });
```

- **Utan steg 3 går inget att välja.** En fil utan rörelse syns ingenstans. Personens radering tar den. Hos en dealer utan person ligger den kvar.
- **Raderingen av personen väntar inte på uppladdningen.** Har den hunnit begära bort raden tar `laggEgenfil` själv filen ur lagret och svarar `saknas`. Det gäller också när den som anropar har gett upp. **En lucka är kvar:** dör processen mellan filen och den prövningen, eller går filen inte att ta bort just då, ligger filen kvar efter en radering som redan är klar. Den stängs av ett uppladdningstillstånd i samma transaktion som raden, för det väntar raderingen på.
- **Nyckeln är beställningens, och id:t räknas bara ur den.** Samma nyckel och innehåll ger `fanns`. Annat innehåll, en annan dealer eller en annan person ger `inaktuell`. En fil skrivs aldrig över. Är den halv blir det `inaktuell`, och en ny nyckel ger en ny fil.
- **Källan ska vara paketets eller dealerns egen,** annars `saknas`. Databasen stoppar inte två dealrar utan person, så regeln finns bara i `lasKallan`. Källans `source` och `rights` ärvs.
- **Anroparen säger dealerns person i `personId`.** Mappen får inte läsa dealern. Fel person ger `annan_person`, och då är ingen fil sparad. Anroparen prövar också att dealern är en docka i bruk och att grinden för personers filer är öppen.
- **Låsen tas i ordningen person, dealer, fil, rader,** de två första delade. Ska samma transaktion sedan ha dealerns lås ensamt (`laggTillBakad`, `sparaKlippval`) tar anroparen personens lås och sedan dealerns ensamt före `sparaEgen`. Går två från delat till ensamt låser de fast varandra.
- **Filen är `{ form: 1, rorelse }`** med hela rörelsen, för databasen har ingen kolumn för landningen, spåret eller receptet. Den är `application/json`, ligger bara i det privata lagret, bär personens märke och är högst 16 MiB (`STORSTA_EGENFIL`). Pröva storleken i registret innan filen läses.
- **`lasEgenfil` prövar filen mot raden** och kastar `Paketfel`, aldrig med text ur filen.
- **Namnet är alltid *Egen rörelse*** och slug görs av id:t. Direktivet och en persons namn skrivs aldrig.
- **Sätten är `flyttat kort`, `baklänges` och `justerad`.** Ett recept ligger i `gjordUr` och följer med i filen.

## Vägarna till ett klipp som saknas

`vagarna` får kortets hand, dealerns slag, om dockan går att göra rörelser för, om rörelsen finns och är bakad, och svaret från `provaFramrakning`. Den svarar med öppna vägar och vad de utgår från, och med stängda vägar och skälet.

| Hålet | Öppen | Stängd |
|---|---|---|
| En filmdealer | `ladda-upp-film` | |
| Rörelsen är redan bakad | Ingen: det är inget hål | |
| Dockan går inte att göra rörelser för | | Alla dockans, `gar-inte-att-gora` |
| Hand 3 eller 4 | | Alla dockans, `star-kvar` |
| Rörelsen finns men är inte bakad | `gor-klar` | |
| Rörelsen saknas | `rakna-fram`, när framräkningen går | `ladda-upp-rorelse` med `kommer-senare`, och `rakna-fram` med sitt skäl |

- **Räkna fram är öppen bara när servern har räknat klart den.** Källorna är rader med samma handling, plats och ankare, den med kortast flytt först. Den första som når dit gäller.
- **Går ett klipps spår inte att läsa blir skälet `sparen-saknas`,** aldrig ett ja på chans. Ett fel i databasen går ut som ett fel.
- **En filmad rad blir en rörelse bara genom `rorelsenUr`.** Bakningen, mätningen av dockan och framräkningen använder den. Den kastar `Nekat`, med en mening som går att visa, eller `Paketfel`.

## Paketet i det privata lagret

Spåren ligger i paketets mapp på den egna datorn och, när kommandot nedan har körts, i det privata lagret. I molnet finns ingen paketmapp, så där läses de ur lagret.

- **Spåren och originalen ligger bara i det privata lagret.** Aldrig i det publika och aldrig i Git. Läsningen går bara på servern, och varken dess svar eller ett fel bär en sökväg, ett id eller en adress.
- **De når aldrig en webbläsare.** Studions rutt `api/fil/[id]` lämnar av slaget `rorelser` bara ut en uppladdad rörelse, alltså en GLB, och en som dealerworkern har bakat för en docka, alltså `application/gzip`, för den spelas i rörelseprovet. Spåren (JSON) och originalen (film) ger samma `saknas` som ett okänt id, också till ett inloggat Scoutkonto. Spara därför aldrig ett spår som `application/gzip`. Regeln sitter i `lasUtlamnad` i `ytor/studio/app/api/filregler.ts`.
- **Id:t räknas ut, så inget pekar på filen.** Spårets id kommer ur paketets och underlagets avtryck (båda i `KVITTO`), filmens avtryck och formatets nummer. Originalets kommer bara ur filmens avtryck. Id:na går att räkna ut ur repot, så de skyddar inget. En rutt som lämnar ut filer efter id ska neka de här.
- **Ett nytt paket ger nya spårfiler,** också för en film som är oförändrad. Det gamla paketets ligger kvar.
- **Spårfilen är JSON:** formatets nummer, filmens avtryck, höftens punkt, numret på bilden vid skon och en rad per ruta. Bara formatets fält följer med. Bildnumren är paketets, och står aldrig i det som `lasSparUrLagret` svarar.
- **`SPARFORMAT` i `paket/klippfil.ts` höjs när en fil som redan kan ligga i ett lager skulle få annat innehåll,** också när bara ordningen på fälten är ny. Då får varje klipp ett nytt id, och kommandot körs igen. Utan ett nytt nummer stannar det med att filen redan finns med annat innehåll.
- **Ett nytt valfritt fält som utelämnas när det saknas höjer inte numret.** Filerna som redan ligger i ett lager skrivs då likadant som förut. Så kom armens `kantstod`, kortets `oppningsgrepp`, `tumgrepp` och `langgrepp` och rutans `mjukOppning` in. Fältet ställs sist i sin tabell i `paket/format.ts`.

**Läs en rad i schemat i taget**, så att minnet räcker. `klipp` är filmerna i radens kedja, och bara de läses:

```ts
const spar = await lasSparUrLagret({ db, lager: privat }, LISTA, KVITTO, { klipp: rad.kedja.map(({ avtryck }) => avtryck), avbryt });
```

Saknas ett klipps rad eller fil blir det `FilFel` med koden `saknas`: då är kommandot inte kört för listan i repot.

### Kommandot

```
node innehall/rorelser/lagg-i-lagret.ts <mapp med uppackat paket> --filer <mapp utanför Git> [--original]
node innehall/rorelser/lagg-i-lagret.ts <mapp med uppackat paket> --vard <värd> --databas <namn> [--original]
```

| | Den egna datorn, `--filer` | Molnet, `--vard` och `--databas` |
|---|---|---|
| Databasen | På den egna datorn | Aldrig på den egna datorn. Värden och namnet ska stämma med adressen, och databasen svarar själv vad den heter |
| `SCOUT_STUDIO_ADRESS` | Rollen `studio` | Rollen `studio`, med `sslmode=verify-full` |
| `SCOUT_PRIVAT_NYCKEL` | Behövs inte | Det privata lagrets nyckel |

- **Kör det med `--vard` först efter ägarens ja.** Den utlagda studion ska också ha regeln som nekar filerna, se ovan. Annars går hela paketet att hämta i en webbläsare.
- **Paketet prövas först:** det ska vara det som listan är gjord ur. Sedan sparas, läses och tas en påhittad fil på två byte bort. Är lagret publikt eller nyckeln fel stannar kommandot där, utan en rad och utan att något ur paketet är skickat.
- **Raden skrivs före filen,** så att varje fil i lagret har en rad. Bryts kommandot: kör det igen. Det som är klart läggs inte in en gång till, och en halv fil byts ut.
- **Originalen kommer bara med `--original`.** Ingen läser dem än. Bara filmerna tas med, för manifestet, bilderna och det packade spåret bär paketets id:n och filnamn. Filmens avtryck räknas innan raden skrivs.
- **En fil som är begärd bort kommer aldrig tillbaka.** Kommandot stannar vid den.
- **Utskriften** är antal nya och antal som fanns. Ett oväntat fel ger steget och en fast kod. Slutkoden är 0 när allt ligger i lagret och annars 2.

## Så räknas ett flyttat kort

1. Flytten är målets plats minus kortets plats när källan landar. Den gäller också kort 1, som i källan ligger lite vid sidan av sin plats. Höjden över filten är källans.
2. Flytten tonas in från handbytet till landningen, och bort på vägen hem. Första rutan, handbytet och sista rutan är källans, så att klippen går att sätta ihop. Vänster hand, huvud och blick är också källans. Det är alltid höger hand som flyttas, så en källa där vänster hand lägger kortet (dealerns kort 2) nekas. Det syns på att den saknar handbyte fast kortet lämnar skon före landningen (`leavesShoe`).
3. Kortet ligger kvar på målet efter landningen: till slutet i en hel giv, och tills nästa kort tar över i ett överlapp.
4. Kommer kortet för nära en insatsring läggs den minsta omvägen som går fritt till. Den är som störst minst fyra rutor före landningen, så att handen hinner bromsa.
5. Går höger hand för nära skon eller vänster hand på vägen hem tonas flytten bort fortare, men aldrig på färre än åtta rutor. Gränsen är 3 cm mellan händernas ben och 2 cm till skon, eller källans eget avstånd när det är mindre. Bara vägen hem prövas så, och bara handen, inte underarmen.
6. Källans takt är orörd, och källan ändras aldrig.
7. Ett kort som `synligt` säger inte syns räknas som borta. Det ger ingen omväg och säger inget om när nästa kort tar över. Syns kortet inte när det landar finns inget att flytta. `provaRorelse` räknar likadant.

Baklänges är rutorna i omvänd ordning, med ankarna och riktningen omvända. Bara en rörelse *ut* går att spela baklänges.

Går det inte kastar koden ett fel i klartext: källan får inte användas (se nedan) eller saknar landning, målet är vridet åt ett annat håll, ingen omväg räcker, handen går för nära skon eller vänster hand, eller så saknas handbytet i en hel giv. Hellre stopp än en hand som släpper fel.

En framräknad rörelse säger vad den är gjord ur i `gjordUr`. Tomt betyder att det inte är angivet: ett klipp ur paketet kan vara framräknat utan att paketet säger det.

**Källor som tas:** `flyttaKort` tar en inspelad och en justerad rörelse. `baklanges` tar bara en inspelad. Ett flyttat kort och en rörelse baklänges nekas av båda. Kort ur en justerad källa pekar på den, och receptet ligger kvar där.

## Receptet i en justerad rörelse

En rörelse med sättet `justerad` bär sina ändringar i `gjordUr.andringar`, så att den går att räkna om från källan. `provaRorelse` prövar receptet, men inte att rutorna är ändrade som det säger.

- Minst en ändring. Vid de andra sätten får `andringar` inte finnas.
- `sida` är R eller L för `hand` och `armbage`, och null för `blick`. Bara blicken får ha `huvud` sant.
- `tid` är sekunder från rörelsens början, från 0 till sista rutan. `varar` är över 0.
- `flytt` är tre tal, i meter och bordets riktningar.
- En brist säger ändringens nummer, räknat från 1.

## Så räknas en justering

1. **Bara rutor runt ändringens tid rör sig.** Ändringen är hel vid `tid` och tonas till noll på `varar` sekunder åt varje håll. Den lägsta tiden är 0,2 s.
2. **Fasta rutor är källans.** Armen (hand och armbåge) ligger fast i första och sista rutan, i handbytet, och där handen tar eller lämnar kortet. Den ligger också fast så länge handen rör ett kort eller en marker som den inte bär. Rör båda händerna kortet ligger båda fast. Blicken ligger fast i första rutan, sista rutan och handbytet.
3. **Friheten växer mjukt** på 0,25 s från närmaste fasta ruta åt varje håll. Ligger rutan vid ändringens tid fast görs inget alls. `frihet(kalla, matt)` ger talen, från 0 till 1, så att studion kan låsa ett handtag där inget går att flytta.
4. **Kortet följer bara med handen som bär det.** Det är vänster hand från skon till handbytet och höger därifrån till landningen. I ett överlapp är det höger till landningen och vänster med nästa kort. Dealerns kort 2 bär vänster hand hela vägen. En marker följer aldrig med. Ett kort som `synligt` säger inte syns räknas som borta, också när rutan har kvar det: det följer ingen hand, håller ingen hand fast och tar aldrig emot.
5. **Handled, fingrar och kort flyttas lika långt, och armbågen halva vägen.** Når armen längre än i källan följer axlarna med.
6. **Tar något emot krymper hela ändringen**, lika mycket i alla rutor. Ändringarna läggs på i listans ordning, och en ny rör aldrig en tidigare.
7. **Blicken flyttar `g`.** Med `huvud` följer `hv` och `hvSen` med i samma förhållande. Utan `huvud`, när källan saknar båda, skrivs källans blick in som `hv`. Annars vrids huvudet ändå.
8. **Ändras ingen ruta är svaret källan själv**, så `ny === kalla` säger att inget hände. Mindre än 0,1 mm räknas som inget.

En justerad källa, ett bord med en annan form och ett recept som `provaRorelse` nekar ger ett fel i klartext. Receptet sparas som det begärdes, inte som det blev.

| Gräns | Tal | Varifrån |
|---|---|---|
| Handen mot filten, bara över filten | 6 mm | Skattat |
| Handen mot skon | 2 cm | `hemvag.ts` |
| Händerna mot varandra | 3 cm | `hemvag.ts` |
| Kortet mot platsens egen ring, och ett kort lägre än 1 cm mot alla ringar | `friRadie` | Bordets mått, som i `omvag.ts` |
| Kortet mot filten | Aldrig under | Kortets eget mått |
| Axlarna följer med | Högst 8 cm | Skattat |
| Armbågen böjs, från rak arm | Högst 150 grader | casinos editor |
| Armbågen mot linjen mellan axeln och handleden, på hela vägen från källans läge. Annars slår armen runt på en ruta | Hälften av källans avstånd | casinos editor |
| Handen rör ett kort eller en marker | 15 mm | Skattat |
| Kortaste toningen, och tiden till fri | 0,2 s och 0,25 s | Skattat |

Går källan själv närmare än gränsen gäller källans värde. Kortet räknas i full storlek, eftersom rörelsen inte säger sin skala. Hur det blev på en docka mäts av `matJustering` i `innehall/rigg`.

## Så går vägarna mellan filmerna

Grafen vet vilka filmer som går att spela efter varandra. Vad en runda är säger den som anropar, som en lista med steg.

- **Med är hela filmer med handling och nivå.** Delar är bitar av hela filmer. Serier och otolkade filmer saknar handling, och parkerade saknar nivå.
- **En film kapas vid varje inre skarv.** Lika bilder är en kant, hur många filmer som än har dem. Är en hel film precis de bilderna gäller dess handling och mål, annars den första filmens i listan. Har två hela filmer samma bilder men olika handling gäller den första, och den andras handling blir en lucka.
- **Ett steg är gjort när kortet både är taget och lagt.** Ligger det i olika bitar hör alla bitar däremellan till steget. En film utan kort gör sitt steg i sin första bit, för listan säger inte var en gest är klar.
- **En hemväg** är en bit som varken tar eller lägger ett kort, efter filmens första bit eller i en film som gör det i en annan. Den gör aldrig filmens handling. Biten fram till ett kort räknas alltså också hit.
- **Mellan två steg** går handen bara genom hemvägar, genom `hand-hem`, och genom `till-skon`, `fran-skon` och `dra-kort` utan mål. Aldrig genom ett svep, en gest eller ett kort som ingen bad om.
- **Kortast** räknas i rutor över alla steg på en gång. Skarvrutan räknas en gång, och ett steg med `vantar` kostar inget. Samma lista och samma steg ger alltid samma svar.
- **Stegets mål ska vara exakt filmens.** Ett steg utan mål får bara en film utan mål. Säg också `fran` och `till` när en handling har filmer mellan olika ställningar, som vilan och insamlingen. De gäller bitarna som gör handlingen, inte hela filmen.
- **Ett steg utan film är en lucka:** handen går till vilan och står kvar där, och stegets `sedan` gäller inte. Går filmen, stegets `sedan` eller vilan inte att nå slutar följden, och `stopp` säger vid vilket steg.

- **En delning utan `franHand` är den från handen närmast före,** både i filmen och i steget. De andra är egna kanter och väljs bara när steget säger deras `franHand`. Finns bara en sådan är steget utan `franHand` en lucka.

## Handen som en delning tar kortet från

En spelare kan dela flera gånger, så kortet till hand 3 kan komma från hand 1 eller 2. `mal.franHand` säger vilken, och `mal.hand` är handen som får kortet.

- **Saknas fältet är det handen närmast före.** Så är varje delning skriven som fanns innan fältet kom, och därför ändras inget i deras rader, kanter och id:n. Fältet står bara när källan är en annan: läs den med `kallhand`, aldrig direkt.
- **Id:t säger källan på två sätt:** `split-PxHy` är från handen närmast före, och `split-PxHy-fran-Hz` från hand z. Säger det långa id:t just den närmaste lämnas fältet tomt.
- **Paketet nekas** när källan inte är lägre än målet, när något annat än en delning har en källa, och när två delningar har samma plats, källa och mål. Säger manifestet själv källan i `franHand` ska den vara id:ts.
- **En delning från en annan hand står sist i listan,** efter den vanliga. Det räcker inte som skydd: är den vanliga parkerad eller borta är den andra den enda med en nivå. Den som slår upp en film på bara plats och hand prövar därför `arAlternativ` först. Så gör standardschemat i `innehall/rorelsescheman`, där den inte får någon rad, och `innehall/filmklipp`, där den räknas som otolkad.
- **En rörelse bär sin källa i `franHand`,** och `provaRorelse` prövar den. Databasen har ingen kolumn för den än, så `sparaRorelse` och `laggEgenfil` svarar `ogiltigt`. Annars hade den blivit den vanliga delningen när den lästes tillbaka.

## Så blir filmer en hel giv

- **`helGiv` kräver skon i båda ändar.** Givens första och sista bild ska vara bilden där handen är redo vid skon. En kedja från handbyte till handbyte nekas.
- **Går den sista filmen förbi skon kapas den där,** vid sin första skarv vid skon efter landningen. Så blir dealerns kort från nummer 3, som går vidare till vilan, en hel giv. Biten slutar i skarvens första ruta, som i grafen.
- Den första filmen kapas aldrig, och ingen film mitt i kedjan.
- **Kortet lämnar skon** i första rutan där det syns mer än 5 cm från den plats där det först syntes. Rutor där det inte syns räknas inte.

## Så tas ett nytt paket in

Filmerna, bilderna och spåren kommer aldrig in i Git. Hit kommer bara `paket/lista.json` och `paket/kvitto.ts`. `ta-in.ts` skriver dem, och ingen ändrar dem för hand, fast rörelserna ägs här. De byts alltid i sin helhet: det finns en lista åt gången, och klipp ur två paket blandas aldrig.

1. Packa upp paketet i en ny tom mapp utanför Git.
2. Se vad som skiljer: `node innehall/rorelser/ta-in.ts <mapp med uppackat paket>`. Slutkoden är 0 när inget skiljer, 1 när något gör det och 2 när paketet nekas.
3. Skriv filerna: samma kommando med `--namnlista <fil utanför Git> --skriv`. `--skriv` kräver `--namnlista`: utan den skrivs inget, och slutkoden är 2. Kör det sedan en gång till utan `--skriv`. Det ska svara "Inget skiljer."
4. Baka paketet på vår docka med [`prova-docka.ts`](../dockor/LAS-MIG.md) innan listan går in. Riggen ägs här och följer inte med paketet, som kan vara gjort med en annan rigg. Inget prov jämför dem. Behöver riggen ändras görs det efter *Ändra riggen* i [riggens dokument](../rigg/LAS-MIG.md).
5. Kör [`lagg-i-lagret.ts`](#kommandot) från PR:ens gren innan den går in i `main`. Tills ägaren har sagt ja till molnet gäller det bara lagret på den egna datorn. Efter hans ja gäller det varje lager som läses. Det är listan och kvittot på grenen som avgör vilka filer det blir. Annars svarar läsningen `saknas` tills det är gjort. Det gamla paketets spår ligger kvar, så det som körs på den gamla listan påverkas inte.
6. Peka provsidan mot den nya mappen.

- **En film utan handling** är en vars id inte står i `paket/tolka.ts`. Den kommer med i listan och räknas i kvittot. Ett nytt slags id får en rad i tabellen där, och ett nytt `schema` i manifestet får en egen läsare i `paket/las.ts`.
- **Manifestets egna uppgifter om en film är en kontroll, inte en källa.** `handling`, `plats`, `hand`, `kort` och `riktning` får saknas, och null är detsamma. Den som finns ska säga samma sak som `paket/tolka.ts`, annars nekas paketet, och felet säger fältet men aldrig värdet. En otolkad film jämförs inte: den nekas bara när en uppgift har fel form. Nekas en film fast manifestet har rätt är det tabellen i `paket/tolka.ts` som rättas.
- **Listan tar inte emot varianter ännu.** En film vars `variant` är något annat än `original` nekar paketet, också när filmen är otolkad.
- **Kvittot säger `gamesCommit`, `scenCm` och `hallningsversion`** när manifestet har dem: commiten i games, höjden i scenen i centimeter (100–250) och hållningens version. Saknas de, eller är null, skrivs inget fält.
- **Ett värde i manifestets `antal` som inte är ett heltal från 0** stoppar inte. Kvittot säger nyckeln och värdets slag i `uppgivetOtolkat`, aldrig värdet. Heter nyckeln som en av manifestets listor nekas paketet.
- **Ett lagt kort utan både plats och hand** är dealerns. Finns bara det ena nekas paketet.
- **Spåret får vara högst 256 MiB uppackat, med högst 64 Ki tecken per rad.** Det är säkerhetstak, så att en trasig fil inte fyller minnet. De står i `SPARGRANSER` i `paket/las.ts`.
- **Paketets mapp `styrkod`** är dess kopia av koden som ställer dockan. Kvittot bär ett avtryck av varje fil där i `styrkod`, sorterade och utan sökvägar: sha256 av filens text med radslutet LF. Det säger vilken kod paketet är gjort med, och jämförs inte med vår rigg. Saknas mappen säger kommandot det och skriver kvittot utan fältet. Då är typkontrollen och provet av kvittot röda, så ett sådant paket går inte in i `main`. Mappen får ha högst 1 024 filer och mappar och vara högst 32 MiB (`STYRKODSGRANSER` i `paket/las.ts`), och en länk i den nekar paketet.
- **Paketet och bordet är inte överens** när ett lagt kort eller kameran skiljer sig från `innehall/bord`. Ett kort i en film med mål jämförs med målets kortplats, så ett kort på fel plats räknas som en avvikelse. Kvittot bär ett avtryck av kamerans tal och kortplatserna som användes. Ändras de blir `prov/lista.test.ts` rött, också när versionen inte är höjd, och kommandot körs igen med samma paket. Listan skrivs ändå, så att paketet går att se på den egna datorn. `prov/lista.test.ts` är rött tills de är överens, och till dess går listan inte in i `main`.
- **Paketets id:n och filnamn visas aldrig**, inte heller i ett fel, för de kan bära personnamn. En film pekas ut med de tolv första tecknen i sitt avtryck, sin kategori och sina ställningar.

### Namnlistan

Namnlistan är en textfil med de namn som inte får stå i repot. Den ligger alltid utanför Git, och ingen skriver av den i en PR eller ett kvitto.

- Filen sparas som UTF-8, med eller utan BOM. En annan teckenkodning nekas, för där träffar raderna inget. Windows PowerShell 5.1 skriver UTF-16 med `>` och `>>`.
- Ett reguljärt uttryck per rad. Stora och små bokstäver är lika.
- Tomma rader och rader som börjar med `#` hoppas över.
- Skriv `\b` på båda sidor om ett kort namn, annars kan det träffa mitt i ett avtryck. Siffror och `_` intill ett namn räknas som mellanrum.
- Ett namn med å, ä eller ö ska stå i listan i båda formerna, med och utan prickar. Texterna som skrivs har bara a till z, så det är formen utan prickar som kan träffa. Kommandot prövar också varje rad utan prickar och accenter, men bokstäver som ø och æ byter det inte.

Den prövas mot varje text som ska skrivas, också nycklarna. En träff nekar hela intaget och säger vilket fält det gäller, men aldrig texten. En rad som inte går att läsa nekas också, med sitt radnummer. Utan namnlista går det bara att se vad som skiljer.
