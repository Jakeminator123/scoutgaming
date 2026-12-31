# Granskningen 31 december

En utomstående granskare läste hela repot 31 december 2026 och lämnade 21 fynd och två beslut. Här står ledarens bedömning av vart och ett. Varje fynd prövades först med ett prov som faller på koden före rättningen. Kvittona för rättningarna ligger i den här mappen eller i etappens mapp.

Allvaret är granskarens, 1 till 5.

**Inne** betyder rättat på `main` med ett prov som CI kör. Det betyder inte prövat i en webbläsare eller i drift. Är det gjort står det uttryckligen i raden.

## Fel

| Nr | Fynd | Allvar | Läge | Var |
|---|---|---:|---|---|
| B01 | Resultatet per plats och sidoinsats försvinner efter avräkningen | 4 | Inne. Servern lämnar händerna och dealerns kort i kvittot, och bordet visar utfallet per hand sedan första handen (5.2 PR 4a). Sidoinsatsen vid bordet kom med hela spelet (5.2 PR 4b). Klickprovet kräver utfallet per hand i en webbläsare, men inte sidoinsatsens utfall | #1439, #1441, #1444, #1467, #1486 |
| B02 | En registreringslänk kan välja fel bolag | 4 | Inne | #1443 |
| B03 | Utrullningen kan godkänna en server som nekar spel | 4 | Inne. Utrullningen väntar på `klar` | #1440 |
| B04 | Insatsen och saldot kan visa olika ögonblick | 3 | Inne. Läget läser bordet, medlemmarna och pengarna ur en skrivskyddad ögonblicksbild | #1450 |
| B05 | Täta ändringar kan frysa bilden | 4 | Inne | #1442 |
| B06 | En frånkopplad spelare kan stå som närvarande | 3 | Inne. Prövat i drift 31 december: ett tyst bord höll i 85 sekunder genom hela kedjan, och kanalens pingar besvarades. Klienten var Node, inte en webbläsare | #1446 |
| B07 | Gammalt saldo vid ett annat bord när två servrar överlappar | 3 | Inne, med en omläsning som kan dröja två sekunder. Räcker för en ensam spelserver. Mäts före flera | #1442 |
| B08 | En osynlig kortbild kan flytta ett synligt kort | 3 | Inne. Samma fel fanns i kontrollen av en rörelse och är rättat där också | #1451 |
| B09 | Inloggningen kan fastna innan anropet skickas | 3 | Inne. Webbens anrop i #1443 och studions utloggning i #1463 | #1443, #1463 |
| B10 | En gammal fråga till den automatiska granskaren kan försena nästa | 2 | Inne | #1452 |
| B11 | Studions länkkopiering saknar reservväg | 2 | Inne. Båda ytorna visar länken i ett fält när urklippet saknas eller nekar | #1457 |
| B12 | Fem bildrutor vid samma tid godkänns som jämn film | 2 | Inne | #1453 |
| B13 | En beställning under en personradering kan ge fel besked | 2 | Inne. Beställningen får avslaget `person_raderas` | #1454 |
| B14 | Bolagets lobby kan tappa vägen tillbaka | 2 | Inne | #1443 |
| B15 | Klipp vid en bild per sekund går aldrig vidare | 1 | Inne. Nästa film ställs fram senast vid ledets sista ruta | #1458 |

## Kända risker

| Nr | Fynd | Allvar | Läge | Var |
|---|---|---:|---|---|
| K01 | En tyst databas kan stoppa avräkningen | 5 | Inne. Klockan har en tidsgräns, och hälsan säger `klar: false` när varvet hänger | #1436 |
| K02 | En personfil kan bli kvar trots avslutad radering | 4 | Inne med 6.3-F3 och databasfil `067`, som är körd i molnet. Ett sent jobb är ett eget fynd, K09 | #1481 |
| K03 | En nyvald scen kan ligga en version efter | 3 | Delvis inne. Dealerns lås gäller scener med docka eller film, prövat med två samtidiga transaktioner. En scen med bara stillbilder är parkerad, se tredje omgången | #1472 |
| K04 | En del sessionsfel saknar giltig svarskod | 2 | Var redan rättat på `main`. Ett svepprov visar det. Ingressens eget nej (421, 405) och 426 har med flit ingen kod | #1442 |

## Förbättringar att mäta

| Nr | Fynd | Allvar | Läge |
|---|---|---:|---|
| F01 | Bordsraden växer när spelare lämnar | 3 | Mäts med många unika spelare före riktiga spelare. Inte påbörjad |
| F02 | En film kan fortsätta laddas efter att vyn stängts | 2 | Inne (#1496). Prövat med en riktig hämtning mot en lokal server, inte i en webbläsare |

## Två beslut före riktiga spelare

- **Avbrott över två minuter.** Insatser kan dras och handen spelas utan spelaren. Beloppen avräknas rätt. Ägaren avgör vad som ska gälla för öppna och för låsta insatser (protokollets fynd 2).
- **Delad kapacitet.** Ett fåtal konton kan ta alla anslutningsplatser. Gränser per konto och bolag sätts tillsammans med taken 128 och 8 (protokollets fynd 3).

## Granskarens andra omgång (svep 4 till 8)

Samma granskare läste om `main` fem gånger till under dagen. Fynden från första omgången behöll sina nummer och står i tabellerna ovan. Det här är de nya.

| Nr | Fynd | Bedömning |
|---|---|---|
| F04 | Proven med en hel hand redovisas inte för sig i CI | Görs inte. Ett rött prov fäller CI var det än står |
| F05 | Avbilden provas på värdens nät i CI | Görs inte nu. Utrullningen prövar den riktiga tjänsten: rätt commit och `klar` (#1440) |
| F06, F08 | Ingen hel hand är prövad genom webbläsare, kanal, spelserver och databas | Inne (#1467, #1486). Klickprovet spelar en hel hand med spelarens egna tryck genom hela startkedjan, med en omladdning mitt i, och kräver utfallet per hand och saldot i databasen. Delade händer och försäkring visas i webbläsaren med påhittade lägen, och sidoinsatsens utfall provas bara utan webbläsare (`prov/hand`) |
| F07 | Ingressens lokala läge får aldrig gälla i molnet | Inne (#1445). Läget nekas vid varje tecken på molnet |
| F09 | Den lokala starten hänger ihop | Inget att göra |
| F10 | `startaAllt` förutsätter spelservern, `oppnaWebben` gör det inte | Görs inte. `startaAllt` får alltid spelserverns adress av databasen, och `oppnaWebben` utan spelserver har egna prov |
| F11 | Dokumenten blandar rättat, prövat i webbläsare och prövat i drift | Rättat här: se stycket överst och raderna B01, B06, B07 och B09. Driftregistrets rader bär källa och datum |
| F12 | Mergaren saknar ett prov mot inspelade svar från GitHub | Görs inte nu (allvar 2). Mergaren har begärt granskning rätt på varje PR sedan #1452 |
| F13 | Startinnehållet är inte kört mot en riktig databas | Kört mot molnet 31 december efter ägarens ja: slutkod 0, tio rader, inga filer. Varje steg går att köra om och svarar då att raden fanns |
| F14 | Det första kontot får ett svagare lösenordskrav | Ägarens beslut (#1460). Inloggningen tar med flit emot upp till 256 tecken, så inget konto kan skapas som inte går att logga in med. Ledarens råd: byt lösenordet och överväg två steg före riktiga spelare |

Önskemålen om fler prov för B10, B11, B12, B13 och B15 (inspelade svar, byggd sida, låg tidsenhet, ett prov genom ytan och riktig film) är inte gjorda.

## Granskarens tredje omgång (eftermiddagens lista)

Samma granskare lämnade en ny lista på eftermiddagen, läst mot `main` efter #1490. Numren fortsätter den första listans. K03, F01 och F02 kommer därifrån och har fått en ny bedömning. Listans övriga punkter är beslut, förbättringar och testluckor, inga fel.

**Byggs** betyder att ett led arbetar med det. **Parkerat** betyder att fyndet tas i leveransen som står i raden. De parkerade är granskarens fynd med ledarens skäl: utom K03 är de inte prövade med ett eget prov.

| Nr | Fynd | Bedömning |
|---|---|---|
| B16 | Efter ett avbrott kunde bordet stå kvar på *Ansluter igen* utan någon knapp | Inne (#1491) |
| B17 | Efter ett tappat svar och en omladdning rådde registreringen till ett annat namn, vilket kunde ge ett extra konto | Inne (#1494). Felet visar vägen till inloggningen. Att en omladdning återupptar samma försök är inte gjort |
| B18 | Två medlemmar utan namn ser likadana ut när en av dem ska stängas av | Inne (#1515, #1516). Medlemmen visas med sin maskerade adress, och är två rader ändå lika skiljer dagen och ett kort nummer dem åt |
| B19 | Den egna försäkringen syns vid handen först när alla har svarat | Inne (#1501 kontraktet, #1504 koden) |
| B20 | Raden sade *Lika* när försäkringen vägde upp en förlorad hand | Inne (#1493) |
| B21 | *Ångra* försvinner om sidan laddas om efter *Rensa* | Inne (#1501 kontraktet, #1504 koden). Klickprovet laddar om efter *Rensa* i en webbläsare |
| B22 | På en smal skärm med stor text skymde knapparna innehållet i *Fler val* | Inne (#1493) |
| B23 | Det sista kortet i en delad hand hann inte synas på telefon | Inne (#1493) |
| B24 | Bordet flyttade sig när beskedet om fullt bord tog två rader | Inne (#1493) |
| B25 | Lobbyn svarar med vanlig status fast spelen inte gick att läsa, så en övervakning kan visa grönt | Inne (#1516). Webbens hälsa svarar 503 när lobbyn inte går att läsa. Sidan `/lobby` svarar fortfarande 200 med ett besked |
| B26 | *Spela alla* kunde utelämna klipp som gick att spela i följd | Inne (#1496) |
| K03 | En ny version av en scen med bara stillbilder kan låsas samtidigt som ett bolag lägger ut den förra | Parkerat till 6.1-2. Det får följd först när *Lägg ut* flyttar spel till en ny version, och det byggs där |
| K05 | Köpets nummer hos leverantören kan gå förlorat när det inte går att spara | Parkerat. Köp är avstängt med tre lås och ett prov. Tas i 6.4-5, 6.7-6 och 6.7-F7, före den första riktiga leverantören |
| K06 | Ett sent svar från leverantören kan ge två köp av samma sak | Parkerat, som K05 |
| K07 | En sänkt köpgräns kan missas av ett köp som just skickas | Parkerat, som K05 |
| K08 | Köp kan visas som öppet fast taket är noll | Parkerat, som K05 |
| K09 | Ett jobb som köas under raderingen av en person kan försena den | Inne med databasfil `068` (#1519). Databasen nekar ett jobb om en person som raderas eller är raderad. Undantagen är själva raderingen och utredningen av ett oklart köp |
| K10 | En dealer som inte är klar kunde väljas till ett nytt spel | Inne (#1497) |
| K11 | Den som bara tittar vid ett bord kan se en gammal paus när två spelservrar överlappar | Parkerat tills flera spelservrar körs (steg 8) |
| K12 | Namnet på ett borttaget utkast går att slå upp som om spelet hade varit öppet | Lämnat. Historiken frågar bara efter spel med avräknade rundor, och ett utkast har inga |
| K13 | Databasen prövar inte att ett klipp och dess beställning gäller samma dealer | Delvis inne (#1517). Lagringen nekar ett filmklipp med en annan dealers beställning när klippet väljs. Regeln i databasen är kvar och kräver en ny databasfil när köpen öppnas |
| K14 | Ett dolt kort kunde ändra tiden då kortet lämnar skon | Inne (#1496) |
| K15 | Två justeringar av samma rörelse kan få samma nyckel | Parkerat. Tas före 6.6-2, som börjar spara varianter |
| F01 | Bordets rad växer med spelare som har lämnat | Parkerat. Det kräver ett lastprov, före riktiga spelare |
| F02 | En stängd filmvy kunde fortsätta ladda sin film | Inne (#1496) |

## Kvar efter rättningarna

- `me.pausedUntil` kan stå kvar vid ett bord där spelaren bara tittar, när pausen sparades av en annan server.
- Lovas en ny presentation oftare än en läsning hinner klart kan anslutningen stängas med 1011 efter 10 sekunder (allvar 2).
- B02 och B14 har inget klickprov i en riktig webbläsare.
