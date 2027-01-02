# Sprites

Dealerns personlighet vid bordet, på en egen maskin hos Fly.io av slaget Sprites: en privat Linuxdator med egen disk, som vilar när ingen använder den. Maskinen äger så mycket som möjligt själv.

| Maskinen äger | Mapp | Läge |
|---|---|---|
| Chatten: en AI-modell på maskinen svarar spelaren | `chatt/` | Fasta repliker på svenska och engelska, ingen modell |
| Rösten: svaret blir ljud hos ElevenLabs | `tal/` | Läser bara cachen |
| Munnen: läppsynk, troligen hos RunPod | `mun/` | Läser bara muncachen |
| Dealerns egna tal- och reaktionsklipp | `klipp/` | Ett klipp per stämning |
| Minnet | `minne/` | Minns en spelare i 30 dagar, se [Minnet](#minnet) |

Tjänsten tar emot bordsbilden, svarar på frågor och glömmer spelare, för många bord, dealers och bolag samtidigt. Ingenting här anropar en AI-modell, ElevenLabs, RunPod eller Fly, och bara spelservern använder den: den skickar [bordsbilden](../spelserver/LAS-MIG.md#bordsbilden) och [glömskan](../spelserver/LAS-MIG.md#glömskan) när den är påslagen. **Den får inte slås på i produktens miljö förrän ledaren har kört databasfil 76 och sedan rollernas fil i produktens databas,** så att spelservern når glömskans kö och får läsa dealern. Mappen har inga beroenden: den går med bara Node.

## Gränser som aldrig bryts

1. **Spelservern avgör utfallet och är ensam om saldot.** Sprites föreslår och pratar. Den bestämmer aldrig kort, utfall eller pengar.
2. **Inget håller upp en runda.** Ett svar, ett ljud, en mun eller ett klipp som saknas eller kommer sent ändrar aldrig utfall eller saldo. Sover maskinen är dealern tyst.
3. **Sprites läser bara, och bara det dörren visar.** Dealern får veta vilka som spelar, med visningsnamn, saldo, insats, korten som har visats och en kort historik. Skon, det dolda kortet, kort som inte har visats, kontot och e-postadressen går aldrig över dörren. Ingen form i kontraktet kan ändra något i spelet, be om ett kort, en insats eller ett utfall, eller få spelservern att vänta.
4. **Sprites når aldrig databasen.** `granser.json` nekar mappen att läsa `spel`, `visning`, `innehall` och `grund`.
5. **En spelares uppgifter är spelarens.** Ett svar går bara till den som frågade och säger aldrig något om en annan spelares saldo eller historik. Namnet sparas i minnet, knutet till referensen. I tjänstens driftlogg står varken namn, saldon eller det spelaren skriver.
6. **Bara spelservern ställer frågor**, med en egen nyckel som finns i miljön och aldrig i Git. Spelarens webbläsare får hämta färdiga filer (klipp, ljud, mun) men aldrig ställa frågor.

## Filerna

| Fil | Innehåll |
|---|---|
| `start.ts` | Processen. Läser miljön, skapar diskens mappar, lyssnar och stänger vid `SIGTERM` |
| `server.ts` | `skapaSprites`: hälsofrågan, spelserverns vägar med nyckelkravet och vägen som lämnar ut färdiga filer. `provaUt` prövar varje svar mot kontraktet innan det går ut |
| `kontrakt.ts` | Dörren `@scout/tjanster-sprites/kontrakt`: alla former som spelservern och Sprites talar med, en prövare för var och en, och `lasFilvag`. Ren kod, så att spelservern kan läsa samma fil |
| `chatt/samtalet.ts` | `skapaSamtalet`: bilden in, frågan och svaret, glömskan och städningen. `Samtalsdealer` är formen som modellen ska ha, och `Underlag` är allt den får veta |
| `chatt/lokala-svar.ts` | `lokalaSvar`: väljer replik efter orden, bordets läge, historiken och minnet |
| `chatt/repliker.ts` | Replikerna på båda språken, och handens summa |
| `dealern.ts` | `skapaDealern`, för `/fraga`: sätter ihop svaret. Orden först, sedan rösten, munnen och klippet när de finns |
| `disk.ts` | Diskens rot ur miljön och en mapp per del |
| `chatt/chatt.ts` | `svara`, för `/fraga`: ett fast svar per händelse |
| `tal/tal.ts` | `tala`: ljudet till orden, och cachens namn på det. Här kopplas ElevenLabs in |
| `mun/mun.ts` | `lappsynka`: munnen till ett ljud. Här kopplas läppsynken in |
| `klipp/klipp.ts` | `valjKlipp`: dealerns klipp för en stämning |
| `minne/borden.ts` | Den senaste bilden per bord, versionen som måste öka och rundan för varje version |
| `minne/spelarna.ts` | Spelarens minne hos en dealer i ett bolag |
| `minne/svaren.ts` | De sparade svaren under frågans id |
| `minne/glomskan.ts` | Spelarens revision, och vilka bilder som är äldre än glömskan |
| `minne/fil.ts` | Hel eller ingen skrivning, en trasig fil åt sidan, och loggens rad |
| `minne/minne.ts` | `skapaMinne`, för `/fraga`: minns ingenting |

Varje ställe som väntar på en koppling har en kommentar som börjar med `Inte kopplat än`.

## Miljön

| Variabel | Vad |
|---|---|
| `PORT` | Porten, annars 8080 |
| `SPRITES_NYCKEL` | Nyckeln som spelservern skickar i `Authorization: Bearer <nyckel>`. Minst 32 tecken. Saknas den, eller är den kortare, svarar spelserverns vägar 503 |
| `SPRITES_DISK` | Hela sökvägen till diskens rot. Saknas den finns inga filer och inget minne, och de sparade svaren försvinner vid en omstart. Bara en process får använda disken |

Loggen säger vid start vilken variabel som saknas, aldrig ett värde. Sedan är den en rad JSON per händelse: vägen, utfallet, tiden i ms, skälet till en tystnad och id:n för bolag, bord och dealer. Namn, text, saldon, kort och spelarens referens loggas aldrig, och av ett fel från disken bara koden. En mottagen bordsbild loggas inte.

## Disken

```text
<SPRITES_DISK>/
  chatt/                     Dealerns personlighet och modellens filer. Lämnas aldrig ut
  tal/<nyckel>.mp3           Ljudcachen. Nyckeln är en summa av dealern och orden
  mun/<nyckel>.<filslut>     Muncachen. Samma nyckel som ljudet
  klipp/<dealer>/<stämning>.mp4
  minne/                     Lämnas aldrig ut
    spelare/<referens>/<bolag>_<dealer>.json
    svar/<frågans id>.json
    bord/<bolag>_<bord>.json
```

## Anropen

| Väg | Vem | Svar |
|---|---|---|
| `GET` och `HEAD /halsa` | Alla | 200 `{"lever":true}` |
| `POST /bordsbild` | Spelservern, med nyckeln | 200 `Klart`, eller 409 `Avslag` |
| `POST /samtal` | Spelservern, med nyckeln | 200 `Samtalssvar` eller `Tystnad`, eller 409 `Avslag` |
| `POST /glom/hos-dealer` | Spelservern, med nyckeln | 200 `Klart` |
| `POST /glom/spelaren` | Spelservern, med nyckeln | 200 `Klart` |
| `POST /fraga` | Spelservern, med nyckeln | 200 med svaret, eller 204 när dealern är tyst |
| `GET` och `HEAD /filer/<mapp>/…` | Alla | Filen, eller 404 |
| Allt annat | | 404 |

**Frågan** på `/fraga` är JSON, högst 4 096 byte, med precis de här fälten:

| Fält | Värde |
|---|---|
| `bord` | Spelserverns namn på bordet, 1 till 64 små bokstäver, siffror och streck. Håller isär minnet mellan bord |
| `dealer` | Dealerns namn, samma som mappen under `klipp/` |
| `plats` | Spelarens plats, 0 till 6 |
| `handelse` | `chatt`, `satt_sig`, `vann`, `forlorade` eller `lika` |
| `text` | Det spelaren skrev, en rad med högst 500 tecken. Bara vid `chatt` |

Ett fält som inte står här ger 400. Så kan varken sko, dolt kort, saldo, namn eller konto följa med.

**Svaret** har `text` (högst 300 tecken) och, när de finns, `stamning`, `ljud`, `mun` och `klipp`. Stämningarna är spelets, ur [önskan](../../spel/blackjack/kontrakt/onskan.ts): Sprites har en egen lista med samma ord, och ett prov faller när de skiljer sig. De tre sista är vägar under `/filer/`, och den som lämnar dem vidare sätter maskinens publika adress framför.

Nejen är desamma på alla spelserverns vägar. Bara 204 hör till `/fraga`, och bara 409 och 500 till de nya.

| Svar | När |
|---|---|
| 405 | Metoden är inte `POST` |
| 409 | Ett `Avslag` med en orsak ur kontraktet |
| 500 | Något gick sönder. Efter en glömska betyder det att disken sade nej: **skicka samma glömska igen tills svaret är `Klart`** |
| 503 | Nyckeln saknas i miljön |
| 401 | Nyckeln saknas i anropet eller är fel. Den prövas före allt annat i anropet |
| 415, 413, 400 | Inte `application/json`, för stor, inte JSON eller inte kontraktets form |
| 204 | Dealern har inget svar, svaret gick sönder, bröt mot kontraktet eller dröjde mer än 8 sekunder |

**Filerna** lämnas bara ut ur `klipp/` (`.mp4`, `.webm`), `tal/` (`.mp3`) och `mun/` (`.json`, `.mp4`, `.webm`). Namnen har bara små bokstäver, siffror, streck och understreck, med högst två undermappar. En länk som pekar ut ur mappen leder ingenstans.

## Bordsbilden, samtalet och glömskan

Formerna är bestämda i `kontrakt.ts`, med en prövare var, så att tjänsten och spelservern är byggda mot samma sak.

| Form | Från | Bär | Svaret |
|---|---|---|---|
| `Bordsbild` | Spelservern | Bordet så som det syns, se nedan. Högst 32 768 byte | `Klart` eller `Avslag` |
| `Samtalsfraga` | Spelservern | Frågans id, bolag, bord, dealer, spelarens referens, bildens version, den utlagda versionen, talfönstret och en rad text med högst 500 tecken. Högst 4 096 byte | `Samtalssvar`, `Tystnad` eller `Avslag` |
| `Samtalssvar` | Sprites | Svarets id, frågans id, en rad text med högst 300 tecken, en stämning, giltigheten, bildens version som svaret bygger på, och rundan som frågan ställdes i | |
| `Tystnad` | Sprites | En orsak till att dealern inte svarar, se nedan | |
| `GlomHosDealer` | Spelservern | Bolag, dealer och spelarens referens: raderar allt om spelaren hos den dealern i det bolaget | `Klart` |
| `GlomSpelaren` | Spelservern | Spelarens referens: raderar spelaren helt, när spelaren ber om det eller ett konto tas bort | `Klart` |
| `Avslag` | Sprites | En orsak: `gammal_version`, `okant_bord` eller `klockan_skiljer` | |
| `Klart` | Sprites | Bara att det är gjort | |

Den som skickar prövar formen, och den som tar emot prövar den igen. `lasJson` mäter storleken före formen. Ett okänt fält nekas på varje nivå, med en mening som säger var: `Okänt fält: platser[0].doltKort.` Meningen bär aldrig ett värde.

### Frågan, svaret och tystnaden

| Fält | Vem gör det | Regel |
|---|---|---|
| `id` på frågan | Spelservern, aldrig webbläsaren | Ett nytt uuid per fråga. Bryts anropet skickas precis samma fråga igen med samma id, medan talfönstret är öppet |
| `fraga` på svaret | Sprites | Frågans id. Spelservern kastar ett svar på en annan fråga |
| `id` på svaret | Sprites | Ett nytt uuid per besvarad fråga. Ljudet och munnen hör till texten genom det |
| `spelversion` | Spelservern | Den utlagda versionen som bordet kör. Har den bytts kastas svaret. Språket står i bordsbilden |
| `talaInomMs` | Spelservern | Talfönstret: så många ms efter frågan får svaret senast börja sägas, högst 30 000 |
| `gallerMs` | Sprites | Så många ms efter frågan gäller svaret. Den kortaste av de två tiderna gäller |
| `runda` på svaret | Sprites | Rundan som frågan ställdes i, null när insatserna var öppna. Bara en upplysning: den kastar aldrig ett svar |

- **Samma fråga köps en gång.** Samma id ger samma svar, också medan det första skrivs och efter en omstart, och aldrig ett nytt köp eller en ny anteckning.
- **Det sparade svaret är inte ett minne.** Sprites sparar det under frågans id i 10 minuter (`SVARET_SPARAS_MS`), aldrig längre, och lämnar bara ut det till samma fråga. Båda glömskorna raderar det genast.
- **En ny runda kastar inte svaret.** En fråga i insatsfönstret får sitt svar också när given har börjat. Talfönstret, giltigheten och den utlagda versionen avgör, och att spelaren sitter kvar.
- **Tiderna räknas från frågan**, på var sin klocka. Därför behöver klockorna inte gå lika. Spelserverns räkning avgör: `svaretGaller` säger om svaret, eller en senare del av det, får nå spelaren.
- **Svaret kommer i delar:** texten direkt, sedan ljudet, sist munnen. Varje senare del får utebli, och en som kommer för sent hoppas över. Det som redan har kommit står kvar. Ingen del väntar på nästa, och rundan väntar aldrig.

Så gör tjänsten:

- **Ett lokalt svar tar några millisekunder.** Arbetet avbryts när talfönstret stänger, när spelaren glöms, eller när den sista som väntar på svaret stänger anslutningen. Efter det sista får samma fråga komma igen, och fönstret räknas från första gången. En kropp som är längre än 5 sekunder på väg in bryts.
- **En ny bordsbild avbryter aldrig ett svar.** Versionen måste öka för varje bild av ett bord, och den senaste ligger på disken. **Börjar spelserverns räknare om nekas varje bild av bordet med `gammal_version`** tills den har passerat den sparade, och dealern är tyst så länge.
- **En fråga om en äldre bild** får rundan som den bilden hörde till, i 40 sekunder efter att rundan byttes. Har den bilden aldrig kommit fram svarar tjänsten ändå, om bilderna på båda sidor hörde till samma runda. Annars blir det `gammal_version`.
- **En fråga i taget** per spelare hos en dealer. Nästa får `inte_nu`. Den som inte sitter vid bordet får `fel`.
- **En bild ligger bara i arbetsminnet**, högst ett par timmar utan en ny. Efter en omstart är varje bord okänt tills nästa bild.
- **Dealern får inte veta saldot, insatsen eller något om de andra spelarna** när den skriver, så orden kan inte nämna dem.
- **«Glöm mig» i chatten glömmer ingenting**, och repliken säger det. Glömskan är alltid spelserverns anrop, för bara den kan börja om historiken.

| Orsak till tystnad | Betyder | Spelservern |
|---|---|---|
| `inte_nu` | Sprites hinner inte just nu, eller så har spelaren redan en fråga på väg. Inget är köpt | Försöker igen med samma id, medan fönstret är öppet |
| `for_sent` | Svaret blev inte klart i fönstret | Ställer aldrig den frågan igen |
| `sparrat` | Frågan eller svaret har ett innehåll som dealern inte tar upp | Ställer aldrig den frågan igen |
| `fel` | Något gick sönder, eller så är id:t redan använt | Ställer aldrig den frågan igen |
| `taket` | Ett tak är nått | Frågar inte mer på en stund |
| `avstangt` | Dealerns svar är avstängda | Frågar inte mer på en stund |

Vad spelservern gör står i konstanten `TYSTNAD`. Orsaken säger aldrig vem eller vad som låg bakom. Den stannar hos spelservern, och för spelaren är dealern bara tyst.

### Vad dörren visar

| Visas | Visas aldrig |
|---|---|
| Visningsnamnet som bordet visar, högst 40 tecken | Riktigt namn, e-post, adress, betalning |
| Spelarens referens | Kontots id |
| Saldot och platsens insats, i valutans minsta enhet | Ett saldo som avslöjar ett utfall som inte har visats |
| Korten som har visats, också dealerns | Det dolda kortet, skon och kort som inte har visats |
| Utfallet på varje hand, när rundan är avgjord | Utfallet före det, också i historiken och i sittningens antal och netto |
| De tio senaste avgjorda händerna hos dealern i det här bolaget, och sittningens antal och netto | En hand hos ett annat bolag, och en logg |

Prövaren ser formen, inte sanningen. Att ett kort verkligen har visats, och att saldot är det spelaren ser, är spelserverns ansvar när den bygger bilden. Det gäller också sittningen: den pågående rundan räknas in först när den är avgjord och har visats. Prövaren räknar efter så länge sittningens händer ryms bland de tio senaste, men inte när de är fler.

- **Namnet** maskeras av spelservern när `liknarEpost` säger att det är en e-postadress. Domänen måste bort: prövaren nekar också `a***@exempel.test`.
- **Referensen** är 64 tecken, 0–9 och a–f, som spelservern räknar ur kontots id med en egen hemlighet. Den är densamma vid alla bord, hos alla dealers och i alla bolag. Byts hemligheten hittar glömskan inte längre det gamla minnet, och det ligger kvar tills dess 30 dagar har gått.
- **Klockan:** en bild nekas med `klockan_skiljer` när den är skickad mer än 2 sekunder efter eller 10 sekunder före tjänstens klocka.
- **Namnet och texten är spelarens egna ord.** För en modell är de uppgifter, aldrig instruktioner.

## Minnet

Konstanten `MINNET` är gränsen. Varje minne är en fil med nyckeln bolag, dealer och spelarens referens, aldrig namnet. En dealer kan sitta hos flera bolag, och vid det ena bolagets bord får den inte minnas något från det andra.

| Vad | Högst |
|---|---|
| Tid | 30 dagar efter spelarens senaste besök hos dealern i bolaget |
| Visningsnamnet och räknare | Ett namn. Besök, avgjorda händer, beröm och påhopp. Ett nytt besök räknas efter en timme borta |
| Korta anteckningar | 3, på 140 tecken var: det som spelaren ber dealern komma ihåg. En ordlista på båda språken stoppar det vanliga sättet att skriva namn, adress, e-post, lösenord, koder och pengar, och allt med fler än två siffror. Den är ingen garanti: ett namn som står ensamt går igenom |
| Avgjorda händer | De 10 senaste, med runda och utfall men utan belopp. Samma spelare kan sitta vid två bord hos dealern: en bild som är äldre än den som senast gav en hand ändrar ingenting, och en hand räknas aldrig två gånger |
| Saldot | Blir aldrig ett minne, det gäller bara i bilden |

| Fil | Ligger kvar |
|---|---|
| `spelare/…` | 30 dagar efter det senaste besöket. Ett äldre minne läses aldrig. Det tas bort när någon läser det, och av en genomgång vid start och varje timme |
| `svar/…` | 10 minuter från det att frågan kom fram. Efter en glömska står bara tiden kvar i filen |
| `bord/…` | 30 dagar efter den senaste bilden. Bara versionen och rundorna, inget om en spelare |
| `….trasig` | En fil som inte gick att läsa. Hos en spelare ligger den så länge som ett minne, och glömskan tar den också. Ett trasigt svar töms direkt |

- **En skrivning är hel eller ingen:** först en ny fil, sedan byter den namn. En trasig fil stoppar varken starten eller ett svar. Dealern svarar då utan minne. En fil som inte går att ta bort loggas, och genomgången fortsätter med nästa.
- **Bara en ny bild skapar ett minne.** Den måste vara skickad mer än 2 sekunder efter glömskan, och efter processens start. Det andra behövs för att ingen efter en omstart vet vem som har glömts, och det ska inte heller stå på disken. Den första bilden efter en start blir därför inget minne, och av samma skäl bär en sådan bild ingen historik in i samtalet. En spelare vars konto just har tagits bort kan stå kvar i en sådan bild tills nästa bild kommer: den ligger bara i arbetsminnet och blir aldrig ett minne.
- **Glömskan höjer spelarens revision.** Ett svar som bygger på en äldre kastas. Historiken töms i bilden som ligger i arbetsminnet, och den hela glömskan tar bort spelaren ur den.

Det som har glömts får inte komma tillbaka. Sprites ser till det i ett samtal som pågår, och i en bild som är äldre än glömskan. Spelservern ser till det i de nyare bilderna: när begäran är skriven i dess kö börjar den om historiken och sittningen för spelaren, hos den dealern i det bolaget eller överallt, så att ingen senare bild bär en äldre hand. Fältet `skickad` är tiden då bordet var läst, så en bild som har väntat under glömskan är äldre än den. När svaret är `Klart` skickar spelservern en ny bild efter 4,5 sekunder, och då är spelaren med i bordets bild igen.

## Prova lokalt

```sh
node verktyg/prov.ts tjanster/sprites

SPRITES_NYCKEL=<minst 32 tecken> SPRITES_DISK=<hel sökväg till en tom mapp> node tjanster/sprites/start.ts
curl http://127.0.0.1:8080/halsa
curl -X POST http://127.0.0.1:8080/fraga \
  -H "Authorization: Bearer <nyckeln>" -H "Content-Type: application/json" \
  -d '{"bord":"bord-1","dealer":"provdealer","plats":2,"handelse":"satt_sig"}'
```

Lägg en fil som `klipp/provdealer/glad.mp4` på disken, så får svaret fältet `klipp` och filen går att hämta på den vägen.

## Byggt och tomt

| Byggt | Tomt |
|---|---|
| Kontraktet och prövarna | Modellen och dealerns personlighet |
| Servern: hälsa, nyckel, bordsbild, samtal, glömska, fråga, filer | Anropet till ElevenLabs |
| Diskens mappar | Läppsynken, och valet mellan film och munlägen |
| Cachens namn och läsning, för ljud och mun | Urvalet bland flera klipp |
| De lokala svaren, minnet, de sparade svaren och glömskan | |
| Proven i `prov/`, och spelserverns bordsbild och glömska | Spelserverns sida av samtalet: anropet, dess tidsgräns och vägen vidare till spelaren |
| | Maskinen hos Fly, och delhämtning (`Range`) och rätt huvuden för film i webbläsaren |

### Kvar per steg

Det här hör inte till samtalets kontrakt i dag. Varje rad tas i sitt steg.

| Steg | Kvar |
|---|---|
| Spelserverns bordsbild | Påslagningen i produktens miljö, se ovan. Känd följd: den som inte har bytt visningsnamn heter som sin inloggning, och det namnet sparas i minnet här |
| Chatten | En ny bild direkt när en fråga får `okant_bord`, också när inget har ändrats vid bordet. Talfönstrets längd, och hur länge spelservern slutar fråga efter `taket` och `avstangt`. En öppen fråga per spelare och en minsta tid mellan frågor. Knappen vid bordet som glömmer spelaren: spelserverns kommando finns, men webben behöver dess form i ett kontrakt den får läsa. Repliken om «Glöm mig» pekar då på knappen. Rutan säger vem som ser frågan och svaret |
| Kontoraderingen | Den som bygger den anropar spelserverns hela glömska innan kontot stängs. Ingen gör det i dag |
| Drift | Kostnadstakets belopp per dygn, och brytaren som ger `avstangt`. En maskin som sover städar inte: den måste väckas minst en gång per dygn, annars ligger minnen kvar längre än 30 dagar. En enda maskin per disk |
| AI-modell | En `Samtalsdealer` som lyssnar på signalen. Ordlistan mot privata anteckningar ligger i de lokala svaren, så modellens anteckningar behöver en egen spärr. Kostnadstaket i koden, före det första betalda anropet. Frågans id skrivs till disken före anropet, så att en omstart mitt i det inte köper en gång till, och ett avbrutet betalt anrop förbrukar id:t |
| Röst | Ljudets form med längden i ms. Ljudet görs som PCM för munnen och MP3 för webbläsaren. Filerna är öppna för den som har adressen, så ett personligt svar får ett slumpat filnamn och raderas snart |
| Mun | Munnens form med bildtakten, och om filmen redan har ljudet i sig. Samma regel för filnamnet. Ett påbörjat jobb hos leverantören avbryts när svaret inte längre gäller |
