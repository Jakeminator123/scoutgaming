# Rörelser

En rörelse är en sak dealern gör, ruta för ruta: ge ett kort, lägga ut en marker, vila. Paketet har formatet, kontrollen och härledningen, som räknar fram nya rörelser ur dem som finns. De är ren räkning och går att köra i webbläsaren. I `paket/` ligger listan över ägarens filmade rörelser och koden som tar in dem.

| Dörr | Gör |
|---|---|
| `./format` | Typerna `Rorelse` och `Spar`, och `Andring`, en ändring i ett recept |
| `./kontroll` | `provaRorelse` svarar med en lista med brister. En tom lista betyder godkänt |
| `./harled` | `flyttaKort` gör samma giv till ett annat kort, och `baklanges` gör marker in av marker ut |
| `./justera` | `justera` lägger ett recept på en rörelse och svarar med en ny. `toning` säger hur stor del av en ändring som gäller vid en tid, `frihet` hur mycket varje arm och blicken får röra sig i varje ruta, och `strackt` om armen är sträckt så långt den får |
| `./paket/lista` | `LISTA`: en rad per film i rörelsepaketet, med handling, mål, skarvar och var korten ligger |
| `./paket/kvitto` | `KVITTO`: vilket paket listan är gjord ur, och vad intaget räknade och jämförde |
| `./paket/format` | Typerna för listan och kvittot, `ankarversion` och `rutavtryck`, och `namnlisttext` som läser namnlistans fil |
| `./paket/graf` | `grafUr` gör listan till en graf, `spela` ger den kortaste följden av filmer för en runda och `kedja` för ett steg |
| `./paket/spar` | `lasSpar` läser ett uppackat paket och ger en films rutor som `Spar`, och flera filmer i följd som en hel giv från skon till skon |
| `./lagring` | `sparaPaketlistan` och `sparaRorelse` skriver paketets rörelser i databasen, som rollen `studio`. Når aldrig webbläsaren |
| `./prov/provspar` | Påhittade rörelser till prov i andra mappar. Bara prov får läsa den |

**I webbläsaren:** `./paket/lista`, `./paket/kvitto` och `./paket/graf` går att läsa som de är. Ur `./paket/format` och `./paket/spar` tar webbläsarkod bara typerna, med `import type`, eftersom de läser Node-moduler.

De här filerna är interna:

| Fil | Gör | Används av |
|---|---|---|
| `omvag.ts` | Söker vägen runt insatsringarna. Har också kortets skugga och den mjuka kurvan | `harled.ts` och justeringen |
| `hemvag.ts` | Söker hur fort flytten måste vara borta när handen går hem. Har också avstånden till skon och mellan händerna | `harled.ts` och `handgrans.ts` |
| `flytt.ts` | Flyttar en hand i en ruta, med eller utan kortet | `harled.ts` och justeringen |
| `grepp.ts` | Vilken hand som bär kortet, och hur fri varje arm och blicken är i varje ruta | `justera.ts` |
| `handgrans.ts` | Prövar en flyttad ruta mot källans | `justera.ts` |

## Det här gäller

- **Rörelsens id kommer alltid från den som anropar**, aldrig ur spåret eller ett filnamn. I källan kan de bära ett personnamn. Kontrollen nekar fält som inte står i formatet, men ser inte om ett ord är ett namn.
- Spår ligger aldrig i Git. Proven använder påhittade spår ur `prov/provspar.ts`.
- `Spar` har samma fält som figurmodellen i `innehall/rigg/figur` läser, så ett spår lämnas över som det är. Paketet läser inte riggen: ändras fälten där ändras de här också.
- Rutorna räknas från 0. `landning` är rutan där kortet eller markern ligger på bordet, och där ligger det helt stilla. Hur det räknas åt andra hållet står i `format.ts`.
- Var korten ligger och hur många klipp som finns står aldrig här. Målet kommer som argument, ur `@scout/innehall-bord/platser`.

## Lagringen

- **Paketets rörelse har ingen dealer** och delas av alla dockor. Filen bakom den är listan i repot, en enda rad för alla rörelser. Inget spår ur paketet lämnar datorn.
- **Listans sökväg bär dess avtryck.** Ett nytt paket ger en ny lista, och den behöver ett nytt id. Samma id med annat innehåll ger `inaktuell`.
- **Id och slug kommer från den som anropar**, aldrig ur paketets egna id:n.
- **En sparad version ändras aldrig.** Samma innehåll en gång till ger `fanns`, annat innehåll `inaktuell`, fel form `ogiltigt` och en fil som är okänd, borttagen eller av ett annat slag `saknas`. En ändring blir en ny version.
- **Namnet, rättigheten och anmärkningen jämförs inte.** Dem får studion ändra i efterhand, och en ny körning ändrar dem aldrig tillbaka.
- Spara rörelserna före schemat och bakningen, som pekar på dem. Provet mot databasen är `tjanster/dealerworker/jobb/rorelser.test.ts`.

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

## Så blir filmer en hel giv

- **`helGiv` kräver skon i båda ändar.** Givens första och sista bild ska vara bilden där handen är redo vid skon. En kedja från handbyte till handbyte nekas.
- **Går den sista filmen förbi skon kapas den där,** vid sin första skarv vid skon efter landningen. Så blir dealerns kort från nummer 3, som går vidare till vilan, en hel giv. Biten slutar i skarvens första ruta, som i grafen.
- Den första filmen kapas aldrig, och ingen film mitt i kedjan.
- **Kortet lämnar skon** i första rutan där det syns mer än 5 cm från den plats där det först syntes. Rutor där det inte syns räknas inte.

## Så tas ett nytt paket in

Filmerna, bilderna och spåren stannar i paketets mapp utanför Git. Hit kommer bara `paket/lista.json` och `paket/kvitto.ts`. Kommandot skriver dem, och ingen ändrar dem för hand. De byts alltid i sin helhet: det finns en lista åt gången, och klipp ur två paket blandas aldrig.

1. Packa upp paketet i en ny tom mapp utanför Git.
2. Se vad som skiljer: `node innehall/rorelser/ta-in.ts <mapp med uppackat paket>`. Slutkoden är 0 när inget skiljer, 1 när något gör det och 2 när paketet nekas.
3. Skriv filerna: samma kommando med `--namnlista <fil utanför Git> --skriv`. `--skriv` kräver `--namnlista`: utan den skrivs inget, och slutkoden är 2. Kör det sedan en gång till utan `--skriv`. Det ska svara "Inget skiljer."
4. Lägg listan och kvittot i en egen PR, före koden som använder dem.
5. Peka provsidan mot den nya mappen.

- **En film utan handling** är en vars id inte står i `paket/tolka.ts`. Den kommer med i listan och räknas i kvittot. Ett nytt slags id får en rad i tabellen där, och ett nytt `schema` i manifestet får en egen läsare i `paket/las.ts`.
- **Ett värde i manifestets `antal` som inte är ett heltal från 0** stoppar inte. Kvittot säger nyckeln och värdets slag i `uppgivetOtolkat`, aldrig värdet. Heter nyckeln som en av manifestets listor nekas paketet.
- **Ett lagt kort utan både plats och hand** är dealerns. Finns bara det ena nekas paketet.
- **Spåret får vara högst 256 MiB uppackat, med högst 64 Ki tecken per rad.** Det är säkerhetstak, så att en trasig fil inte fyller minnet. De står i `SPARGRANSER` i `paket/las.ts`.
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
