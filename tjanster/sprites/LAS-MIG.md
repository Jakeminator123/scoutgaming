# Sprites

Dealerns personlighet vid bordet, på en egen maskin hos Fly.io av slaget Sprites: en privat Linuxdator med egen disk, som vilar när ingen använder den. Maskinen äger så mycket som möjligt själv.

| Maskinen äger | Mapp | Läge |
|---|---|---|
| Chatten: en AI-modell på maskinen svarar spelaren | `chatt/` | Fasta svar, ingen modell |
| Rösten: svaret blir ljud hos ElevenLabs | `tal/` | Läser bara cachen |
| Munnen: läppsynk, troligen hos RunPod | `mun/` | Läser bara muncachen |
| Dealerns egna tal- och reaktionsklipp | `klipp/` | Ett klipp per stämning |
| Minnet | `minne/` | Minns ingenting |

Det här är grundstrukturen. Ingenting här anropar en AI-modell, ElevenLabs, RunPod eller Fly, och ingen annan mapp använder tjänsten än. Mappen har inga beroenden: den går med bara Node.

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
| `server.ts` | `skapaSprites`: hälsofrågan, frågans väg med nyckelkravet och vägen som lämnar ut färdiga filer |
| `kontrakt.ts` | Dörren `@scout/tjanster-sprites/kontrakt`: alla former som spelservern och Sprites talar med, en prövare för var och en, och `lasFilvag`. Ren kod, så att spelservern kan läsa samma fil |
| `dealern.ts` | `skapaDealern`: sätter ihop svaret. Orden först, sedan rösten, munnen och klippet när de finns |
| `disk.ts` | Diskens rot ur miljön och en mapp per del |
| `chatt/chatt.ts` | `svara`: dealerns ord. Här kopplas modellen in |
| `tal/tal.ts` | `tala`: ljudet till orden, och cachens namn på det. Här kopplas ElevenLabs in |
| `mun/mun.ts` | `lappsynka`: munnen till ett ljud. Här kopplas läppsynken in |
| `klipp/klipp.ts` | `valjKlipp`: dealerns klipp för en stämning |
| `minne/minne.ts` | `skapaMinne`: det maskinen minns om ett bord. Här kopplas disken in |

Varje ställe som väntar på en koppling har en kommentar som börjar med `Inte kopplat än`.

## Miljön

| Variabel | Vad |
|---|---|
| `PORT` | Porten, annars 8080 |
| `SPRITES_NYCKEL` | Nyckeln som spelservern skickar i `Authorization: Bearer <nyckel>`. Minst 32 tecken. Saknas den, eller är den kortare, svarar frågans väg 503 |
| `SPRITES_DISK` | Hela sökvägen till diskens rot. Saknas den finns inga filer, och svaren har bara ord |

Loggen säger vid start vilken variabel som saknas, aldrig ett värde. Spelarens text loggas aldrig.

## Disken

```text
<SPRITES_DISK>/
  chatt/                     Dealerns personlighet och modellens filer. Lämnas aldrig ut
  tal/<nyckel>.mp3           Ljudcachen. Nyckeln är en summa av dealern och orden
  mun/<nyckel>.<filslut>     Muncachen. Samma nyckel som ljudet
  klipp/<dealer>/<stämning>.mp4
  minne/                     Lämnas aldrig ut
```

## Anropen

| Väg | Vem | Svar |
|---|---|---|
| `GET` och `HEAD /halsa` | Alla | 200 `{"lever":true}` |
| `POST /fraga` | Spelservern, med nyckeln | 200 med svaret, eller 204 när dealern är tyst |
| `GET` och `HEAD /filer/<mapp>/…` | Alla | Filen, eller 404 |
| Allt annat | | 404 |

**Frågan** är JSON, högst 4 096 byte, med precis de här fälten:

| Fält | Värde |
|---|---|
| `bord` | Spelserverns namn på bordet, 1 till 64 små bokstäver, siffror och streck. Håller isär minnet mellan bord |
| `dealer` | Dealerns namn, samma som mappen under `klipp/` |
| `plats` | Spelarens plats, 0 till 6 |
| `handelse` | `chatt`, `satt_sig`, `vann`, `forlorade` eller `lika` |
| `text` | Det spelaren skrev, en rad med högst 500 tecken. Bara vid `chatt` |

Ett fält som inte står här ger 400. Så kan varken sko, dolt kort, saldo, namn eller konto följa med.

**Svaret** har `text` (högst 300 tecken) och, när de finns, `stamning`, `ljud`, `mun` och `klipp`. Stämningarna är spelets, ur [önskan](../../spel/blackjack/kontrakt/onskan.ts): Sprites har en egen lista med samma ord, och ett prov faller när de skiljer sig. De tre sista är vägar under `/filer/`, och den som lämnar dem vidare sätter maskinens publika adress framför.

| Frågans väg svarar | När |
|---|---|
| 405 | Metoden är inte `POST` |
| 503 | Nyckeln saknas i miljön |
| 401 | Nyckeln saknas i anropet eller är fel. Den prövas före allt annat i anropet |
| 415, 413, 400 | Inte `application/json`, för stor, inte JSON eller inte kontraktets form |
| 204 | Dealern har inget svar, svaret gick sönder, bröt mot kontraktet eller dröjde mer än 8 sekunder |

**Filerna** lämnas bara ut ur `klipp/` (`.mp4`, `.webm`), `tal/` (`.mp3`) och `mun/` (`.json`, `.mp4`, `.webm`). Namnen har bara små bokstäver, siffror, streck och understreck, med högst två undermappar. En länk som pekar ut ur mappen leder ingenstans.

## Formerna som servern inte tar emot än

**Servern svarar ännu bara på `/fraga`.** Formerna här är bestämda i `kontrakt.ts`, med en prövare var, så att tjänsten och spelservern kan byggas mot samma sak. Vägarna kommer i nästa leverans.

| Form | Från | Bär | Svaret |
|---|---|---|---|
| `Bordsbild` | Spelservern | Bordet så som det syns, se nedan. Högst 32 768 byte | `Klart` eller `Avslag` |
| `Samtalsfraga` | Spelservern | Frågans id, bolag, bord, dealer, spelarens referens, bildens version, den utlagda versionen, talfönstret och en rad text med högst 500 tecken. Högst 4 096 byte | `Samtalssvar`, `Tystnad` eller `Avslag` |
| `Samtalssvar` | Sprites | Svarets id, frågans id, en rad text med högst 300 tecken, en stämning, giltigheten, bildens version som svaret bygger på, och rundan som frågan ställdes i | |
| `Tystnad` | Sprites | En orsak till att dealern inte svarar, se nedan | |
| `GlomHosDealer` | Spelservern | Bolag, dealer och spelarens referens: raderar allt om spelaren hos den dealern i det bolaget | `Klart` |
| `GlomSpelaren` | Spelservern | Spelarens referens: raderar spelaren helt, när ett konto tas bort | `Klart` |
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

### Vad minnet får hålla

Konstanten `MINNET` är gränsen som tjänsten ska följa. Varje minne har nyckeln bolag, dealer och spelarens referens, aldrig namnet. En dealer kan sitta hos flera bolag, och vid det ena bolagets bord får den inte minnas något från det andra.

| Vad | Högst |
|---|---|
| Tid | 30 dagar efter spelarens senaste besök hos dealern i bolaget |
| Visningsnamnet och räknare | Ett av varje |
| Korta anteckningar | 3, på 140 tecken var |
| Avgjorda händer | De 10 senaste |
| Saldot | Blir aldrig ett minne, det gäller bara i bilden |

Det som har glömts får inte komma tillbaka. Sprites ser till det i ett samtal som pågår. Spelservern ser till det i bilden: när den skickar en glömska börjar den om historiken och sittningen för spelaren, hos den dealern i det bolaget eller överallt, så att ingen senare bild bär en äldre hand.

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
| Kontraktet och prövarna | Vägarna för bordsbilden, samtalet och glömskan |
| Servern: hälsa, nyckel, fråga, filer | Modellen och dealerns personlighet, och anropet till ElevenLabs |
| Diskens mappar | Läppsynken, och valet mellan film och munlägen |
| Cachens namn och läsning, för ljud och mun | Urvalet bland flera klipp |
| Proven i `prov/` | Minnet på disken |
| | Spelserverns sida: bordsbilden, anropen, deras tidsgräns och vägen vidare till spelaren |
| | Maskinen hos Fly, och delhämtning (`Range`) och rätt huvuden för film i webbläsaren |

### Kvar per steg

Det här hör inte till samtalets kontrakt i dag. Varje rad tas i sitt steg.

| Steg | Kvar |
|---|---|
| Tjänsten | Vägarna för samtalet och glömskan. Svaret sparat under frågans id, skilt från minnet, raderat efter `SVARET_SPARAS_MS` och av båda glömskorna. Prov för det, och för samma id två gånger, efter en omstart, med en annan fråga och efter en glömska. Varje bilds runda sparad ett talfönster, så att svaret kan säga vilken runda frågan ställdes i. Arbetet avbryts när talfönstret stänger eller spelservern stänger anslutningen |
| Spelserverns bordsbild | Referensen, det maskerade namnet och historiken. Glömskan skickas när ett konto tas bort |
| Chatten | Talfönstrets längd, och hur länge spelservern slutar fråga efter `taket` och `avstangt`. En öppen fråga per spelare och en minsta tid mellan frågor. En knapp vid bordet som glömmer spelaren. Rutan säger vem som ser frågan och svaret |
| Drift | Kostnadstakets belopp per dygn, och brytaren som ger `avstangt` |
| AI-modell | Kostnadstaket i koden, före det första betalda anropet |
| Röst | Ljudets form med längden i ms. Ljudet görs som PCM för munnen och MP3 för webbläsaren. Filerna är öppna för den som har adressen, så ett personligt svar får ett slumpat filnamn och raderas snart |
| Mun | Munnens form med bildtakten, och om filmen redan har ljudet i sig. Samma regel för filnamnet. Ett påbörjat jobb hos leverantören avbryts när svaret inte längre gäller |
