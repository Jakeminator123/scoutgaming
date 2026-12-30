# Rörelsepaketet: så tas det in

Underlag till [plan-5-1.md](plan-5-1.md), godtaget av ledaren 30 december 2026 efter två granskare (avsnittet Granskning sist). Leveranserna står i planens avsnitt 6. Säger de olika gäller planen.

Paketet är ägarens nivå 1 till 3 ur games: filmer, skarvposer och rörelsespår, uppackat i en mapp utanför Git. Alla tal är räknade med skript ur paketets filer om inget annat står. De gäller paketet som lämnades 30 december, och inget av dem står i kod eller prov. "Skattning" betyder inte mätt. Läget i avsnitt 4 är avläst 30 december.

## 1. Slutsatsen

1. **Paketet går att ta in utan att stoppa något som byggs nu.** Det passar scoutgamings modell: av 702 filmer utanför serierna blir 16 otolkade, alla i kategorin `slask` (parkerade klipp). Alla mål ryms i F6 (0 av 686 tolkade rader bryter mot handlingarnas krav). Kamera och kortplatser är desamma: 105 av 105 lagda kort ligger inom 0,07 mm (91 spelarkort, dealerns 7 och delningens 7).
2. **In i Git går bara en lista och ett kvitto.** Ett kommando i `innehall/rorelser` läser ett uppackat paket och skriver dem. Filmer, bilder och spår stannar i paketmappen utanför Git.
3. **Inget antal står i kod eller prov, och identiteten är filens avtryck.** Paketets namnskick står på ett enda ställe, `paket/tolka.ts`: 14 fasta id, 8 mönster och nivåmönstret `L<siffra>`. Fältnamnen i schema 1 står i läsaren. Ett okänt id, en ny kategori, en ny mapp eller en okänd nyckel i `antal` med ett heltal som värde stoppar aldrig intaget: raden kommer in otolkad eller utan nivå och räknas i kvittot. En okänd nyckel med ett annat värde skrivs i kvittot som otolkad (F14b). Men ett nytt id får ingen handling förrän tabellen ändras, och ett nytt schema kräver en ny läsare. Det försvinner först när paketet bär handling och mål som fält (fråga 1).
4. **Kortaste vägen till en hel runda med paketets filmer på egna datorn är tre leveranser och två små kontrakts-PR:er:** F14a, F14 intaget, F15a, F15 vägarna och 4a paketfilmen på provsidan. **Alla fem är inne.** Ingen av dem krävde databas, fillager eller telefonprov.
5. **Paketets filmer är facit och provmaterial.** Som de är blir de aldrig spelarens film: de har grön bakgrund, bord, sko och slask i bilden och ingen mask (fråga 4). Paketet saknar marker, försäkringsmarker och hand 3 och 4; där gäller reservtrappan tills ägaren säger annat.

## 2. Paketets begrepp mot scoutgamings

| Paketet | Scoutgaming | Så översätts det | Passar |
|---|---|---|---|
| Skarvpos (96: A1, A1.2, A2.3, A2M, S1 och 91 A3) | Ankare med version | Namnet blir ankaret. En pos som står i `a3s` blir ankaret `A3` med mål (plats, hand, kort). Versionen räknas ur posens innehåll i spåret, med regeln i avsnitt 3, inte ur paketets namn `reling-1`. 96 poser ger 96 olika versioner | 5 av 5 |
| Film (711, varav 347 hela och 364 delar) | Klipp | En rad per film. Nyckeln är filens avtryck. Paketets `id` är ingen nyckel (156 olika id på 711 filmer, 9 filmer utan) och skrivs aldrig | 4 av 5 |
| Kategori `klipp` (133) | Klippkort | En vanlig rad. standard-1 (5a) gör den till förval på sin väg | 5 av 5 |
| Kategori `retur` (455) | Två saker | 182 hela filmer lägger kortet och går sedan till skon eller vilan: de är `ge-kort` med ett annat slutankare. 273 delar börjar i A3 och är `hand-hem` i stadiet TILLBAKA. Varje A3 har tre vägar ut, till A2M, A2.3 och A1. Det är tre vägar, inga varianter | 5 av 5 |
| Kategori `giv` (91) och delarna (364) | Segment | En hel film kapas vid sina inre skarvar. 364 av 364 delar är just sådana segment | 5 av 5 |
| Kategori `serie` (9) | Tagning som kapas vid ankarna (klippmetoden T1, etapp 6.5) | Rad utan handling: serierna har inget id. Radens skarvar är kapdata, inget klippkort | 3 av 5 |
| Kategori `slask` (23) | `bortvald` | Tas in. 7 får en handling (rättning) och 16 är otolkade. standard-1 gör dem bortvalda, och ordningen väljer dem aldrig | 4 av 5 |
| Samma rutor i flera filmer (92 rutföljder: givdelen fram till A3 finns i kortets tre hela filmer, för 91 kort, och `hem` är slutet av dealerns kort 3 till 7) | Samma segment, inte varianter | Intaget skriver ett rutavtryck per segment, och F15 räknar lika rutavtryck som ett segment. Bland de tolkade raderna har ingen väg två olika filmer (0 av 686 vägar) | 4 av 5 |
| Nivå (mapp) | `level` 1 till 4 | Mappen är första ledet i `fil`. En del får mappen hos filmen den är kapad ur: då L1 354, L2 319, L3 15 och Slask 23. Utan den regeln står 364 av 711 rader i mappen Delar. Siffran läses ur `L<siffra>`, och en annan mapp har ingen nivå. `kravs` läses aldrig ur paketet | 3 av 5 |
| Kortets rutor (`synlig` i spåret) | `release_frame`, `handover_frame`, landning | Filmen visar kortet i följder av rutor. Slutar följden före filmens sista ruta ligger kortet då på bordet: det är landningen. Ligger kortet på en kortplats redan i följdens första ruta tar filmen över ett liggande kort. Platsen löses på kortets läge. I huvudklipp och returer löses 289 av 289 landningar och 9 av 9 övertaganden till en enda kortplats på läget ensamt | 5 av 5 |
| Bild-id (löpnummer i paketet) | Finns inte | Används bara under intaget, för att hitta skarvar och spårposter. Skrivs aldrig | – |
| Rörelsespår (en post per bild-id) | Rörelse (`Spar` i F13), bakning (F10) | `lasSpar` ger klippets rutor som F13:s `Spar`. Fält som formatet inte har följer inte med, och räknas i kvittot | 3 av 5 |
| Manifestets `version` (64 hex) | En uppgift i kvittot, inget mer | Den är games klippversion, räknad ur koden över 147 aktiva klipp varav 14 inte finns i paketet, och ändras inte när filmerna ändras. Paketets identitet är SHA-256 av `manifest.json`. `generation` på klipp är dess 16 första tecken (fältet rymmer 40) | 5 av 5 |

Ord som krockar: paketets `redo` och `vila` är returslag, scoutgamings `redo` och `vila` är stadier. Paketets `giv` är en del av en film, scoutgamings giv är hela vägen från skon till skon. I listan skrivs returslaget därför inte: det är slutankaret i `till`. Av de här orden följer bara kategorin med.

## 3. Intaget (F14, inne med #1382)

### Kommandot

```
node innehall/rorelser/ta-in.ts <mapp med uppackat paket> [--namnlista <fil utanför Git>] [--skriv]
```

Samma mönster som `innehall/bord/ta-in.ts` och `innehall/rigg/ta-in.ts`. Utan `--skriv` läser och prövar det bara, och skriver ut vad som skiljer mot listan i repot ("Inget skiljer." när de är lika). `--skriv` kräver `--namnlista` (F14b). Slutkoden är 0 när inget skiljer eller filerna är skrivna, 1 när något skiljer och 2 när paketet eller kommandot nekas.

| Steg | Vad | Nekas när |
|---|---|---|
| 1 | Läser `manifest.json`. En läsare per värde i `schema` | Schemat är okänt |
| 2 | Prövar paketet med egen kod. (a) Varje films SHA-256 mot manifestet. Manifestet bär ingen filstorlek. (b) En nyckel i `antal` som också är en lista i manifestet ska vara listans längd (här `filmer` och `bilder`). Övriga nycklar med ett heltal som värde skrivs av i kvittot utan annan prövning, bredvid intagets egna räkningar. En ny nyckel med ett annat värde skrivs som otolkad, med sitt slag (F14b). (c) MP4-lådorna: `avcC` och `colr` lika i alla filmer, bildstorlek och bildfrekvens lika med manifestets tal, `stts` och `stsz` lika med radens `rutor`, ingen `stss` (varje ruta är en nyckelruta, det kapningen bygger på), ingen `ctts`, och redigeringslistan börjar på 0. Manifestets `profil` är fri text och tolkas inte. (d) Spåret har så många poster som `antal` i `underlag/rorelser.json` säger, och varje bild-id i en film har en post. (e) Varje films första och sista bild-id är posens | Något skiljer. En film med annan storlek, annat omfång eller annan färgmärkning kommer aldrig in tyst (ägarens varning om att det gröna kan skilja mellan filmer) |
| 3 | Tolkar varje film till handling och mål med en tabell (nedan) | Aldrig. En otolkad film blir en rad utan handling och räknas i kvittot |
| 4 | Räknar inre skarvar, rutavtryck per segment, ankarversioner och kortets rutor med övertagande och landning | Aldrig |
| 5 | Jämför paketets kamera med `MATT` och varje lagt kort med `kortplats()`. Paketets vinklar står i radianer och räknas om till grader med `MATT`:s två decimaler. Gränsen för ett kort är 0,1 mm, samma som avrundningen i `platser.ts` | Aldrig. Avvikelsen skrivs i kvittot: antal jämförda, antal utanför gränsen, största avstånd och vilka kamerafält som skiljer. Se "Flyttade kortplatser" nedan |
| 6 | Kör ledarens namnlista över varje sträng som ska skrivas | En träff |
| 7 | Med `--skriv`: byter `lista.json` och `kvitto.ts` i sin helhet, och skriver ut tillkomna, borttagna och ändrade vägar och ankarversioner | – |

**Utskrifter bär aldrig `fil`, `id` eller `namn` ur paketet, inte heller i ett fel.** Nio filnamn och nio id:n i den parkerade mappen bär ett förnamn. En film pekas ut med avtryckets tolv första tecken, sin kategori och sina ankare.

Paketets egen `kontrollera.py` körs aldrig av intaget. Den har nio fasta antal och är kod ur en mapp vi inte äger. Intaget rör inga bildpunkter och behöver varken FFmpeg eller Python.

**Flyttade kortplatser.** Flyttar ägaren kortplatserna i games skiljer landningarna mot `kortplats()`, och det finns ingen fryst games att köra `innehall/bord/ta-in.ts` mot (fråga 2). Kommandot nekar inte då: listan skrivs lokalt med avvikelsen i kvittot, så att paketet går att se på provsidan samma dag. Ett prov i `innehall/rorelser/prov` faller så länge det incheckade kvittot har en avvikelse, eller är jämfört med en annan version av måtten eller kortplatserna än bordets, så listan når inte `main` förrän bordet och paketet är överens.

### Vad listan innehåller

`innehall/rorelser/paket/lista.json`, en rad per film i paketet:

| Fält | Innehåll |
|---|---|
| `avtryck` | Filens SHA-256. Enda pekaren till filmen |
| `kategori`, `mapp`, `niva` | Paketets ord, mappen, och siffran i `L<siffra>`. En del får källans mapp. Bara tecknen `A-Z a-z 0-9 . _ -`, högst 40 |
| `fran`, `till` | Ankare, och mål när posen står i `a3s`. Pekar in i listans poser |
| `rutor` | Antal bildrutor |
| `handling`, `mal` | Scoutgamings handling som sträng, och plats, hand, kort, riktning. Saknas de är raden otolkad |
| `ur`, `start` | För en del: källans avtryck och startruta |
| `skarvar` | För en hel film: intervall `[första, sista, pos]` där bilden står i en pos mitt i filmen. En pos som står still i flera rutor är ett intervall, och filmens egen start- och slutbild räknas inte |
| `segment` | Ett rutavtryck per segment mellan skarvarna: avtrycket av segmentets bild-id i följd, 12 tecken. Lika rutavtryck är samma bilder |
| `kort` | Följderna där filmen visar ett kort, `[första, sista]`, med `tar` (kortplatsen där kortet låg när filmen tog över det) och `lagger` (kortplatsen där det ligger i följdens sista ruta). Platserna heter som i `kortplats()`. Landningen är sista rutan i en följd med `lagger`. Ett lagt kort som inte ligger på någon kortplats får ingen plats och räknas som avvikelse i steg 5 |

Överst i filen: bildfrekvens, bildstorlek och posernas lista med ankare, mål och framräknad version.

- **Skarvarna är intervall.** 432 rutor mitt i 290 hela filmer är en pos. 34 av dem är samma pos som står still, så de riktiga inre skarvarna är 398 i 287 filmer. Kapade man vid varje ruta blev det segment på två lika rutor.
- **Kortet.** Kortlagret tar bort kortet på platsen `tar` från följdens första ruta och visar kortet på platsen `lagger` från rutan efter följdens sista. Nio huvudklipp tar över ett kort som redan låg på bordet, från ruta 1: de sju delningarna (hand 1 kort 2 blir den nya handens kort 1, lagt i ruta 30), vändningen (dealerns kort 2, ruta 66) och kontrollen (dealerns kort 2, ruta 39). Draget och dealerns dolda kort visar ett nytt kort ur skon från ruta 1, inte 0. Insamlingens nio filmer visar inget kort alls: där tar kortlagret bort korten själv.
- **Ankarversionen** är en funktion i `paket/format.ts` med eget prov: bara formatets fält (de `lasSpar` lämnar), talen avrundade till fyra decimaler (0,1 mm), nycklarna i bokstavsordning, kodat som JSON utan mellanrum, SHA-256 och de 16 första tecknen. Då ändras ingen version av att ett paket stryker ett fält som ingen läser. Närmaste två poser skiljer 6,46 mm i en handkoordinat, så avrundningen slår inte ihop några.
- **I listan står inga id:n, inga filnamn och ingen fri text ur paketet.** Fälten `namn`, `profil` och `undantag` skrivs aldrig. De strängar ur paketet som skrivs är kategori, mapp, posnamn och ankarnamn, alla under teckenregeln och genom namnlistan.
- **Storlek.** Listan väger omkring 250 kB med alla fält och 711 rader (245 652 byte rader och 6 929 byte huvud; 227 kB utan rutavtrycken; 113 kB med bara hela filmer). Gränsen är 1 MB. Den är JSON, inte kod: en `.ts` i `innehall/` får vara högst 100 kB.

`innehall/rorelser/paket/kvitto.ts`, i samma form som figurmodellens kvitto: paketets avtryck (SHA-256 av `manifest.json`, som bär varje films avtryck), schema, manifestets `version` som uppgift, avtrycken av underlagets filer, bildfrekvens och storlek, kodningens och färgmärkningens tal som de står i lådorna, basdockans avtryck, antal rader per kategori och mapp, antal otolkade, manifestets `antal` avskrivet, spårets poster (också de som ingen film visar) och fält med och utan mottagare i formatet, jämförelsen mot `MATT` och `kortplats()`, och om namnlistan kördes.

### Tolkningstabellen

En fil, `paket/tolka.ts`. Den är den enda platsen som känner paketets namnskick, och den stryks den dag paketet bär handling och mål som fält (fråga 1).

| Paketets id | Handling | Mål |
|---|---|---|
| `P<p>H<h>C<k>` | `ge-kort`. `hand-hem` när filmen börjar i en A3-pos | plats, hand, kort. Ska vara posens mål i `a3s` |
| `DC<k>` | `ge-kort` | kort |
| `split-P<p>H<h>` | `dela` | plats, ny hand |
| `samla-P<p>`, `samla-start`, `samla-slut` | `samla-in` | plats, eller inget |
| `peka-<ord>-p<p>` | `peka` | plats |
| `ratta-p<p>c<k>` | `ratta-kort` | plats, kort |
| `marker-<ord>-<ut eller in>-p<p>`, `forsakring-<ut eller in>-p<p>` | `marker`, `forsakring` | plats, riktning |
| `till-skon`, `avslappnad-till-skon` | `till-skon` | inget |
| `hem`, `drag`, `svep-till-skon`, `vand-eget`, `titta`, `forsakring` | `fran-skon`, `dra-kort`, `svep`, `vand-kort`, `titta`, `erbjud-forsakring` | inget |
| `vila-andas`, `avslappnad-vilar`, `avslappnad-ser-sig-om`, `avslappnad-sjunker-ner` | `vila` | inget |
| Varje annat id, och en film utan id | ingen | – |

**Ett okänt id får aldrig en handling av sina ändposer.** A1 till A1 delas i paketet av fem handlingar, och i games `dbeffa6` går de 28 pausade markerrörelserna A1 till A1: en reserv på ändposerna skulle kalla dem vila. Därför har marker och försäkringsmarker egna rader redan nu, fast paketet saknar filmerna.

Utfallet på paketet: 16 otolkade av 702, alla parkerade. 9 serier utan handling. 14 av F6:s 17 handlingar har film: `forsakring`, `marker` och `vanta-vid-skon` saknar, och `ratta-kort` har bara parkerade filmer. 686 vägar. Radens mål och posens mål i `a3s` är lika i 364 av 364 ändar som är en A3-pos. Handlingen är en sträng, eftersom `innehall/*` aldrig får läsa `spel`. Att varje handling finns i `HANDLINGAR` prövas i F15.

### Vem äger listan

`innehall/rorelser`. F13 har skapat mappen och `format.ts`; F14 bygger på dem. Nya filer: `ta-in.ts`, `paket/las.ts`, `paket/kontroll.ts`, `paket/tolka.ts`, `paket/spar.ts` (`lasSpar`), `paket/rader.ts`, `paket/mp4.ts`, `paket/format.ts`, `paket/lista.json` med typen i `paket/lista.ts`, `paket/kvitto.ts`, `prov/`.

- **En ny rad i `granser.json`:** `innehall/rorelser/paket/lista.json` i `json_i_innehall`, med hela sökvägen eftersom mönstret kräver lika många led. Kvittot är `.ts` och behöver ingen rad. Raden, och planens rad om var nya rader får komma, gick in för sig före F14 (F14a): ett ändrat kontrakt går in före koden.
- `innehall/rorelsescheman` (standard-1) och `innehall/rigg` (bakningen) får redan läsa `innehall/rorelser`.

### Så tas ett nytt paket in

1. Packa upp det i en ny tom mapp utanför Git.
2. Kör kommandot utan `--skriv` och läs skillnaden.
3. Kör med `--skriv --namnlista`. Lista och kvitto byts i sin helhet: ett paket är hela mängden, och det finns en lista åt gången.
4. Listan och kvittot går in i en egen PR, före koden som använder dem. F15:s prov visar då i CI vilka rundor som fortfarande går att spela, vilka vägar som försvann och om en handling som grafen behöver saknar `kravs`.
5. Provsidan pekas mot den nya mappen. Den nekar en mapp vars manifest inte har kvittots avtryck.

Klipp ur två paket blandas aldrig: `generation` är paketets avtryck, ankarversionen ändras när en pos ändras, och ordningen väljer bara klipp vars ankarversioner möts.

### Vad provet visar, utan något antal i koden

| Prov | Visar |
|---|---|
| Ett minipaket byggs i koden vid provet (poser, filmer med riktiga lådhuvuden utan bilddata, spår) och körs genom kommandot | Listan har minipaketets rader, skarvar, rutavtryck och versioner |
| Ett andra minipaket med annan form: andra antal, en ny kategori, en ny mapp, ett nytt ankare, en okänd nyckel i `antal`, annan bildfrekvens och storlek | Går igenom utan ändrad kod. Raden med den nya kategorin finns, och den nya mappen ger ingen nivå |
| Ett fel avtryck, okänt schema, en film med annan färgmärkning, en film där inte varje ruta är en nyckelruta, ett spår med fel antal poster, en skarv som inte möts | Nekas, med felet i klartext |
| Ett okänt id som går från vilan till vilan | En rad utan handling, räknad i kvittot. Inte `vila` |
| En pos som står still i tre rutor mitt i en film | Ett intervall, inte tre skarvar |
| Två filmer med samma rutor | Samma rutavtryck |
| Ett kort som tas över och läggs tillbaka | `tar` och `lagger` bär rätt kortplats |
| En flyttad kortplats | Kommandot nekar inte, och kvittot bär avvikelsen |
| Ett planterat namn i ett id och i ett filnamn | Finns varken i listan, i utskriften eller i ett fel. Med namnlista nekas en träff i en sträng som skulle skrivas |
| Den incheckade listan | Varje `ur` pekar på en rad, varje skarv möts i samma pos och version, kvittots antal är listans, inga fält utöver formatets, och kvittot har ingen avvikelse mot bordet |

CI har inte paketet. Att listan stämmer med ett visst paket visas av kvittots avtryck och av att kommandot utan `--skriv` säger "Inget skiljer." på den dator som har mappen.

### Var filmerna ligger

| När | Var | Hur |
|---|---|---|
| Nu | Den uppackade paketmappen, utanför Git, orörd | Provsidan får `--paket <mapp>`, läser mappens manifest och lämnar ut filmer efter avtryck. Inget kopieras |
| Senare, när en leverans behöver dem i molnet | Det privata fillagret (F11, PR 3a), som original | Fil för fil: största filmen är 77,6 MB, och hela arkivet på 2,07 GB är över gränsen 1 GiB per fil. Spåret lagras per klipp som JSON, som ryms i dagens filtyper. Det packade spåret lagras inte som det är. Aldrig publikt som de är |

## 4. Vad som ändras i planerade leveranser

Ingen pågående leverans behöver stoppas. Allvar 1 till 5.

| Leverans | Läge | Måste ändras innan den går in | Liten uppföljning | Allvar |
|---|---|---|---|---|
| F5 figurmodellen | Inne (#1370) | – | F5b: inne (#1380). Figurmodellen står på games `dbeffa6`, paketets ursprung, och kommandot svarar att inget skiljer | 2 |
| F6 databas och handlingar | Inne (#1372) | – | Tre ändringar i kontraktet, gjorda i F15a, som är inne (#1384). (1) `dra-kort` har `kravs` sant: 279 av 280 hela `ge-kort` börjar i A2M, och dit går bara draget och överlappen. (2) Ankarets namn i `innehall/rorelsescheman/format.ts` är fri text, som i databasen, så ett paket med ett nytt ankare stannar inte i typen. (3) Det heter `Ankarnamn`, och `Ankare` är bara F13:s namn med version. Dessutom läser provet av handlingarna F14:s lista i stället för games `rorelseschema.json`. Kvar: kommentaren "Tomt betyder inspelat" i databasfil `060` stämmer inte för paketets rader, för paketet säger inte vad som är framräknat. Den rättas i nästa databasfil som rör tabellen | 3 |
| F7 scenlistan | Inne | Inget | Inget | 1 |
| F8 bordets tider | Inne (#1393) | – | Tiderna är räknade ur listan med F15:s kedjor, inte ur ett klipp per kort: 4 700 ms innan ett drag, 2 500 ms per kort och 1 700 ms per kort med överlapp. Hel giv tar 2,07 till 2,50 s och överlapp högst 1,70 s. Vändningen och fem dealerkort tar 12,67 s, kapat vid skon. Tabellen står i [plan-5-1.md](plan-5-1.md), avsnitt 6 | 3 |
| F9 måtten | Inne | Inget. 0 av 6 195 mått skiljer mellan de två frysta games (granskarens körning), kameran är lika i 8 av 8 fält, och 105 av 105 lagda kort ligger inom 0,07 mm | F14 jämför vid varje intag. Se "Flyttade kortplatser" i avsnitt 3 | 2 |
| F10 bakningen | Inne (#1389) | Källan till spåren är paketet genom `lasSpar`, inte "games spår kopierade". Första provet är kedjan dra kort, ge kort, hem till skon för ett kort 1 och ett kort 2 | Basdockans avtryck står i kvittot, och F10 nekar en basdocka med ett annat. Jämförelsen mot paketets ankarbild kräver F5b (inne). Insamlingens 259 rutor bär `samla` och `filmgrepp`, som ingen fryst kod läser: den jämförelsen väntar på fråga 2 | 4 |
| F12 CI-jobbet för webbläsarprov | Inne (#1374) | Inget | Dess prov öppnar varje scen på provsidan i CI och kräver att den startar. 4a:s scen måste därför starta utan paket, se 4a | 3 |
| F13 härledningen | Inne (#1373) | Inget. Formatet får vara slutet; intaget anpassar | `provaRorelse` nekar paketets spår som det står: 10 114 av 10 114 poster bär fält utanför formatet. Med bara formatets fält godkänns 91 av 91 kort. `flyttaKort` kräver en hel giv med handbyte: ett segment ur paketet nekas (7 av 7), medan kedjan drag och kort till skon räknas fram till hand 3 och godkänns (7 av 7; räknat, inte sett på dockan). `lasSpar` sätter därför ihop kedjan och fyller i handbytet, landningen och rutan där kortet lämnar skon. Planens "vägen hem till skon finns inte i games" är överspelad: paketet har tre vägar hem för 91 kort | 3 |
| PR 2 dockspelaren | Byggs | Inget i sig | Kräver F10, som är inne. 5a, 5e och 6a kräver PR 2 | 2 |
| PR 2b korten | Inne | Inget. Lagret känner ingen tid, så filmspelaren tar bort och lägger tillbaka kort genom `lagg`, efter listans `tar` och `lagger` | Marker finns inte i `Bordsbild`. `insamling()` följer inte filmens händer | 2 |
| PR 4 filmen | 4a inne (#1392), 4b inte påbörjad | Delad i 4a och 4b. Bildfrekvens, storlek, utsnitt och sätt för genomskinlighet läses per klipp: paketet har 30 bilder/s, hel bild och ingen mask, spelarens format utsnitt och mask. Ruta 1-regeln, och tiden som summa minus skarvar. Klipp med olika generation blandas inte | Planens tak 8 704 makroblock och "aldrig hel bild" gäller spelarens format, inte provsidan | 4 |
| 5a scenerna | Inte påbörjad | standard-1 byggs ur F14:s lista, inte ur games `rorelseschema.json`. Talen 189, 87 och 49 är frysningens (87 är 86 sedan F15b). Ett kort är en kedja av upp till tre segment, inte ett klipp. Dealerns kort 3 till 7 får draget framför och kapas vid A2.3 av `helGiv` (F14b, inne). `required` fylls ur `HANDLINGAR.kravs`, som fortsatt äger kravet. Minsta spelbara räknas av F15 | Parkerade klipp behöver en nivå, eftersom `level` inte får vara tom. Förval: 4 | 4 |
| 5b klicka ett kort | Inte påbörjad | En ruta visar så många vägar som listan har (i dag tre slutankare), inte två | – | 2 |
| 5c hand 3 och 4 | Inte påbörjad | Källan är paketets spår, satta ihop till en hel giv av `lasSpar`. Talet 69 är frysningens. Räknat efter hand 2:s form saknas 84 kort och 14 delningar | Väntar på fråga 3. Till dess trappan | 3 |
| 5d kartan | Inte påbörjad | Läser listan, som kartan får som argument: TILLBAKA har 273 vägar, parkerade visas som bortvalda och otolkade rader syns. Luckorna räknas ur F6:s handlingar mot listan, med scoutgamings egna ord. Manifestets `undantag` är fri text, nämner bara marker och försäkringsmarker, och skrivs aldrig | – | 2 |
| 5e spela på kartan | Inte påbörjad | Inget | Spelar paketets spår på dockan, kräver F10 | 1 |
| 6a ordningen | Inte påbörjad | Ett kort är upp till tre moment. Vägen hem väljs i A3: till A2M bara när nästa kort är säkert, annars till skon. Väntposen är A1; den enda slingan i A2.3 är parkerad. Trappan blir vardag för marker, försäkring och hand 3 och 4 | – | 3 |
| 8 filma dockan | Inte påbörjad | Rörelserna kommer ur paketets spår. Paketets filmer är facit: samma ruta ska visa samma pos. Hela tagningens film behålls, och snitten skrivs som en lista | – | 3 |
| Etapp 6 | Planerad | Inget nu | 6.2: lyfta parkerade klipp till varianter kräver att de får en handling. 6.4: intaget som jobb. 6.5: seriernas skarvar är kapdata. 6.8: ingen film köps på det här paketet medan ägaren gör om rörelserna | 2 |

## 5. Ordning och storlek

| Nr | Leverans | Innehåll | Kräver | Rader (skattning) |
|---|---|---|---|---|
| F14a (inne) | Kontraktsraden | En rad i `json_i_innehall` för listan, och planens rad om var nya rader får komma | – | 10 |
| F14 (inne) | Paketintaget | Avsnitt 3: kommandot, listan, kvittot, `lasSpar` med kedjan till en hel giv, prov | F13 (inne), F14a | 1 200, plus den skrivna listan. Det blev omkring 2 900 med prov, utöver listan och kvittot |
| F15a (inne) | Kontraktet | `kravs` sant för `dra-kort`. Ankarets namn i `innehall/rorelsescheman` är fri text och heter `Ankarnamn`. `prov/klipplista.ts` och `klipplista.json` är ersatta av F14:s lista, med `@scout/innehall-rorelser` som utvecklingsberoende i `spel/blackjack/package.json` och låsfilen | F6 (inne), F14 | 80 |
| F14b (inne) | Uppföljningen av intaget | Åtta små fynd ur granskningen av F14 och ett nionde ur F15, se nedan | F14 | Var inte med i skattningen. Det blev 634 med prov |
| F15 (inne) | Vägarna | Ren graf över listan i `innehall/rorelser/paket/graf.ts`: hela filmer kapade vid inre skarvar, lika rutavtryck räknade som ett segment, kortaste kedjan mellan två ankare som lägger kortet. Prov i `spel/blackjack/prov`: varje handling finns i `HANDLINGAR`, hela rundor går att spela, täckning, luckor och minsta spelbara mängd räknas, och varje handling som provrundorna behöver har `kravs` sant. Ingen ny rad i `granser.json`: `spel/*/prov` får läsa nedåt till `innehall` | F14, F15a | 550. Det blev 889 med prov |
| F15b (inne) | Vägen från skon krävs inte | `kravs` falskt för `fran-skon`. Grundrundorna går att spela utan den filmen, eftersom handen kommer hem från skon i slutet av andra filmer. Gick in ihop med F8 (#1393) | F15 | Var inte med i skattningen |
| 4a (inne) | Paketfilmen på provsidan | `visning/scen3d/filmspelare.ts`: en bildkälla med två videoelement, en bild i samma rityta i kamerans siktlinjer, grön nyckel, ruta 1-regeln, kortlagret tar över efter listans `tar` och `lagger`. En scen på provsidan som spelar en rundkedja ur F15 | 2b (inne), F14, F15 | 900. Det blev omkring 2 040 med prov |
| F5b (inne) | Figurmodellen på nytt | Intag på `dbeffa6`, tre nya filer i `regler.ts`, facit görs om | F5 (inne) | 120, plus speglad kod |
| 4b | Resten av PR 4 | Formatet `innehall/filmklipp`, mask, *Prova egna filmklipp* | 3b, telefonprov A, 4a | 950 |
| F16 | Paketet i fillagret | Originalen fil för fil, spåret per klipp som JSON. Ingen ny filtyp | F11, 3a, och att en leverans behöver dem | 200 |

**Kortaste vägen till en hel runda på egna datorn är klar:** F13, F14a, F14, F15a, F15 och 4a är inne.

**F14b (inne, #1394).** Granskarens åtta små fynd på F14 är rättade, och listan är oförändrad byte för byte:

1. `--skriv` kräver `--namnlista`. Utan den nekar kommandot med slutkod 2.
2. Namnlistan prövas också mot namn skrivna utan prickar över å, ä och ö. Den läses som UTF-8: är den sparad i en annan teckenkodning träffar rader med å, ä och ö inget, utan att det märks.
3. En rad med mål måste lägga kortet på just det målets kortplats, inte på någon.
4. Det uppackade spåret har en gräns för storlek och för en rads längd.
5. Två former stoppar inte längre hela intaget: en ställning med bara dealerns lagda kort, och en ny nyckel i `antal` vars värde inte är ett heltal. Nyckeln skrivs i kvittot som otolkad, med sitt slag.
6. Sorteringen har ett eget prov: samma paket i en annan ordning på disken ger samma lista.
7. `helGiv` prövar att kedjan börjar och slutar vid skon, och nekar annars.
8. Kvittot bär ett avtryck av kamerans tal och kortplatserna som jämförelsen använde. Ändras de i `innehall/bord` blir `lista.test.ts` rött tills intaget är kört igen, och det kräver paketet på datorn.

**`helGiv` kapar vid skon.** Dealerns kort 3 till 7 går förbi skon ända till vilan. `helGiv` kapar det sista klippet vid den inre skarven där handen är vid skon, efter att kortet har landat. Draget och kortet blir då en hel giv från skon till skon, för alla fem korten (räknat). Bara det sista klippet kapas, och aldrig ett ensamt klipp. 5a behöver alltså ingen egen kapning.

**4a i klartext.**

- **Nyckeln tar bort allt grönt:** bakgrund, filt, sarg och sockel, omkring 90 % av bilden (granskarens mätning på tre ankarbilder: 90,4 till 91,1 %). Måttet är grönt minus det största av rött och blått, med tröskeln kalibrerad mot paketets egna skarvbilder och en tolerans. Ingen fast färg står i koden (ägarens varning om det gröna, i ledarens läsning).
- **Kvar i bilden:** dockan, händerna, kortet i handen och filmens egen sko och slask. Scoutgaming ritar ingen sko eller slask i dag; de kommer i PR 3b, och då får scenen välja en av dem. Händernas skugga på filten försvinner med det gröna.
- **Scenen måste starta utan paket**, eftersom CI öppnar varje scen. Utan `--paket` får filmspelaren en ritad bildkälla: grönt och en form som rör sig. Skarvregeln, nyckeln och övertagandet prövas så i CI.
- **Bara på en dator som har paketet:** avkodningen, nyckeln mot riktiga skarvbilder mätt i en riktig webbläsare, och att bakgrundens gröna är densamma i en film ur varje mapp och kategori (samma varning). Det provet körs med `--paket` och står i `LAS-MIG.md`.

Det ägaren ser: provsidan med scoutgamings bakgrund och bord, och en hel runda med paketets filmer (en spelare på plats 2: 562 rutor och 18,7 s per varv, mätt i en webbläsare på datorn, med 33 ms som längsta uppehåll). Korten ligger kvar efter landningen. Kortet i handen har filmens motiv, inte spelets. Det duger för att titta och för att pröva skarvar och nyckel, inte för spelaren.

F10, som är inne, och PR 2, som byggs, ger samma runda med dockan i 3D.

## 6. Vad paketet saknar för ett helt spel

| Saknas | Paketet har | Eget lager gör till dess | Regel |
|---|---|---|---|
| Marker: utbetalning och förlorad insats (0 av 14) | Svepet när insatserna stängs | Staplarna läggs, tas och betalas vid händelsen. Dealern vilar i A1 eller samlar in korten | Scenytan regel 15 |
| Försäkringsmarker (0 av 14) | Erbjudandet och kontrollen | Markern läggs, tas eller betalas i eget lager | Regel 15 |
| Kort till hand 3 och 4 (0 av 84) | Hand 1 och 2: 91 kort, tre vägar hem | Dealern lämnar inte vilan. Kortet tonas fram på sin plats | Regel 8 och 9 |
| Delning till hand 3 och 4 (0 av 14) | Delning till hand 2 (7) | Det liggande kortet flyttas till den nya handens första läge | Regel 9 |
| Insamling av delade händer | Svepet per plats, två kort antagna | Korten tas bort av kortlagret när svepet går | Regel 9 |

- **En runda med tagen försäkring har film för 10 av 11 steg (91 %).** Steget utan film är försäkringsmarkern. En omdelning till hand 3 och 4 har film för 12 av 17 steg (71 %). Stegen utan film visas av eget lager (regel 9).
- Nämnarna 14 och 14 för marker och försäkringsmarker är lästa ur games `dbeffa6`: 28 rörelser som inte finns i paketet. 84 och 14 för hand 3 och 4 är räknade efter hand 2:s form, inte lästa ur paketet.
- Manifestets `undantag` nämner bara marker och försäkringsmarker. Luckan för hand 3 och 4 har inget skäl i paketet.
- Reserven räknas aldrig som täckning. Markerna är inte byggda i `visning/scen3d`; planen ritar dem i klienten. `marker` och `forsakring` står kvar i kontraktet och visar 0 % tills ett paket bär dem.

**Minsta spelbara dealer** (räknat): 69 hela filmer och en viloslinga. Målbildens tidigare regel "nivå 1 och 15 ur nivå 2" (vid frysningen) håller i 9 av 9 provrundor (utan delning och gester: var och en av de sju platserna med kort 1 till 7 och dealerns kort 1 till 7, ett fullt bord, och en spelare som står direkt) när nivå 1 är hela mappen L1, alltså klipp och returer (170 filmer). Den faller i 9 av 9 bara när nivå 1 läses som de 57 huvudklippen i `L1/klipp`. Kapar F15 vid inre skarvar räcker 68, eftersom `hem` är slutet av dealerns kort 3: det följer av rutföljden och är inte spelat.

## 7. Beslut och frågor

**Bestämt här, med skäl:**

| Beslut | Skäl |
|---|---|
| Stadiet TILLBAKA och ankaret A3 står kvar | Paketet har 91 A3 med tre vägar ut. Det ändrar inte ägarens tidigare svar |
| Listan har alla 711 rader, också delar och parkerade | Intaget avgör inte vad paketet är. Vägarna väljer |
| Inga id:n, filnamn eller fri text ur paketet i Git eller i utskrifter | Nio id:n och nio filnamn bär ett förnamn, och `id` är ingen nyckel |
| Ett okänt id får ingen handling av ändposerna | A1 till A1 delas av fem handlingar, och markerrörelserna i games går samma väg |
| Paketets identitet är avtrycket av manifestet, inte `version` | `version` räknas ur games kod och är densamma för två paket med olika filmer |
| `kravs` ägs av speltypens kontrakt, som målbilden säger. Grafen prövar det | En sanning. Byter ett nytt paket form faller F15:s prov och pekar ut handlingen, och kontraktet ändras först |
| Intaget nekar inte ett paket med flyttade kortplatser | Ägaren har aviserat stora ändringar. Avvikelsen står i kvittot, och ett prov håller listan utanför `main` tills bordet stämmer |
| Paketets filmer som de är visas bara på egna datorn, med nyckel | Bord, sko och slask ligger i bilden och masken saknas. Med en mask under bilden blir hel bild 13 176 makroblock, över planens tak 8 704 (räknat). Om materialet frilagt och omkodat får bli spelarens film är ägarens sak (fråga 4) |
| Formatet i F13 lämnas slutet; intaget lämnar bara kända fält | Annars följer fält med som ingen läser. Kvittot visar vilka |
| Figurmodellen tas in på `dbeffa6` | Det är paketets uppgivna ursprung |
| Kvittot är `.ts`, listan JSON | Listan är över 100 kB. Kvittot sparar en rad i `granser.json` |

**Frågor till ägaren:**

1. Kan nästa paket bära handling, mål, nivå och vad ett klipp är gjort ur som fält, och neutrala id:n? I dag läses de ur namnen, och nio parkerade id:n bär ett förnamn. *Förval: tabellen i `tolka.ts` följer paketet.*
2. Koden som byggde paketet finns inte i någon fryst games (byggaren, färgkedjan och det som läser `samla` och `filmgrepp`). Fryser du games en gång till med den, eller ska paketet bära kortplatser och kamera som fält? *Förval: figurmodellen tas in på `dbeffa6`, och ett paket med flyttade kortplatser väntar utanför `main`.*
3. Marker, försäkringsmarker och hand 3 och 4: kommer de i ett senare paket, eller ska scoutgaming räkna fram hand 3 och 4 själv? Räkningen går igenom på paketets spår, men är inte sedd på dockan. *Förval: reservtrappan.*
4. Ska paketets filmer av grunddockan, frilagda och omkodade, kunna visas för spelare, eller är de förlaga tills scoutgaming filmar dockan själv (PR 8)? *Förval: förlaga.*

## Inte prövat

Filmerna och nyckeln är provade i en webbläsare på dator (4a), men inte på en telefon. Hand 3 är räknad med `flyttaKort` men inte sedd på en docka. Radtalen i avsnitt 5 är skattningar. Läsarnas rapporter och räkneskripten ligger utanför repot.

## Granskning

Två granskare prövade 46 påståenden: 28 om paketet och 18 om scoutgaming.

| | Antal |
|---|---|
| Påståenden | 46 |
| Höll | 37 (22 om paketet, 15 om scoutgaming) |
| Höll inte | 9 |
| Punkter som saknades | 28 (14 och 14) |
| Av dem införda efter egen prövning | 28 |

Det som ändrades:

- **Nivån.** En del får mappen hos filmen den är kapad ur. Båda räkningarna står i avsnitt 2.
- **Tolkningen.** Reserven på ändposerna är struken. Fem huvudklipp har fått egna id, marker och försäkringsmarker egna rader. Utfallet är 16 otolkade, 14 av 17 handlingar och 686 vägar, i stället för 0, 15 och 687.
- **Vägarna.** Ingen väg har längre flera filmer bland raderna. Det som delas är rutor, och det bär rutavtrycket.
- **Storleken.** Omkring 250 kB, inte 176 kB.
- **Prövningen i steg 2.** Spårets antal läses ur underlaget. Manifestet bär ingen filstorlek och ingen H.264-profil. Att varje ruta är en nyckelruta prövas nu.
- **Täckningen.** 10 av 11 steg (91 %) med tagen försäkring. 12 av 17 gäller omdelningen.
- **Minsta spelbara dealer.** Målbildens regel håller när nivå 1 är hela mappen L1.
- **Gränserna.** Ingen ny rad i `granser.json` för F15. Det som krävs är ett utvecklingsberoende.
- **Läget.** Läget är avläst på nytt. Det hade flyttat sig också efter granskningen: F5, F6, F12 och F13 är inne, och F7 är påbörjad. F7 och F5b gick in senare samma dag (#1378 och #1380).
- **Det gröna.** Kraven om det gröna är ledarens läsning, inte ägarens ord. Toleransen och provet i webbläsaren står under 4a.
- **Nytt ur det som saknades:** manifestets `version` pekar inte ut paketet; skarvar som intervall; rutavtryck för dubbletter; `tar` och `lagger` med kortplats; räkneregeln för ankarversionen; enhet och gräns mot `MATT` och `kortplats()`; utskrifter utan namn; vad kommandot gör med flyttade kortplatser; raderna för F8, F12 och PR 2; F6:s slutna `Ankare`; en sanning för `kravs`; `lasSpar` som sätter ihop en hel giv åt F13; vad nyckeln tar bort; listan över dokument som blir inaktuella (struken när dokumenten rättades); ingen ny filtyp i F16.

Tre avvikelser från granskarnas egna tal, efter egen mätning:

- Kapning vid intervall ger 438 olika rutföljder (364 delar, 60 hela filmer utan inre skarv och 14 nya), inte 439.
- F6 kräver numera sex handlingar, också `till-skon`. Bara `dra-kort` saknas, och `hand-hem` behövs inte i någon provrunda. Ett tidigare ord om `hand-hem` är struket.
- Övertagandet och landningen går att läsa ur kortets läge ensamt, utan händelselistan (närmaste kortplats för ett kort som inte ligger på en är 86,7 mm bort).
