# Granskningen 31 december

En utomstående granskare läste hela repot 31 december 2026 och lämnade 21 fynd och två beslut. Här står ledarens bedömning av vart och ett. Varje fynd prövades först med ett prov som faller på koden före rättningen. Kvittona för rättningarna ligger i den här mappen eller i etappens mapp.

Allvaret är granskarens, 1 till 5.

**Inne** betyder rättat på `main` med ett prov som CI kör. Det betyder inte prövat i en webbläsare eller i drift. Är det gjort står det uttryckligen i raden.

## Fel

| Nr | Fynd | Allvar | Läge | Var |
|---|---|---:|---|---|
| B01 | Resultatet per plats och sidoinsats försvinner efter avräkningen | 4 | Inne i servern och i klientens modell. Servern lämnar händerna och dealerns kort i kvittot. Bordet ritar dem först med första handen (5.2 PR 4a), och det är inte prövat i en webbläsare | #1439, #1441, #1444 |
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
| K02 | En personfil kan bli kvar trots avslutad radering | 4 | Planerad till 6.3-F3, före den första verkliga personen | |
| K03 | En nyvald scen kan ligga en version efter | 3 | Hör till låset i 5.1 PR 5a, som får ett prov med två samtidiga transaktioner | |
| K04 | En del sessionsfel saknar giltig svarskod | 2 | Var redan rättat på `main`. Ett svepprov visar det. Ingressens eget nej (421, 405) och 426 har med flit ingen kod | #1442 |

## Förbättringar att mäta

| Nr | Fynd | Allvar | Läge |
|---|---|---:|---|
| F01 | Bordsraden växer när spelare lämnar | 3 | Mäts med många unika spelare före riktiga spelare. Inte påbörjad |
| F02 | En film kan fortsätta laddas efter att vyn stängts | 2 | Mäts när filmen delar bordet (5.2 rad 7). Inte påbörjad |

## Två beslut före riktiga spelare

- **Avbrott över två minuter.** Insatser kan dras och handen spelas utan spelaren. Beloppen avräknas rätt. Ägaren avgör vad som ska gälla för öppna och för låsta insatser (protokollets fynd 2).
- **Delad kapacitet.** Ett fåtal konton kan ta alla anslutningsplatser. Gränser per konto och bolag sätts tillsammans med taken 128 och 8 (protokollets fynd 3).

## Granskarens andra omgång (svep 4 till 8)

Samma granskare läste om `main` fem gånger till under dagen. Fynden från första omgången behöll sina nummer och står i tabellerna ovan. Det här är de nya.

| Nr | Fynd | Bedömning |
|---|---|---|
| F04 | Proven med en hel hand redovisas inte för sig i CI | Görs inte. Ett rött prov fäller CI var det än står |
| F05 | Avbilden provas på värdens nät i CI | Görs inte nu. Utrullningen prövar den riktiga tjänsten: rätt commit och `klar` (#1440) |
| F06, F08 | Ingen hel hand är prövad genom webbläsare, kanal, spelserver och databas | Halvvägs. Klickprovet i #1461 öppnar bordet i en webbläsare genom hela startkedjan medan en medspelare spelar en runda. Spelarens egna klick, resultatet per plats och sidoinsats och en omladdning kommer med 5.2 PR 4a |
| F07 | Ingressens lokala läge får aldrig gälla i molnet | Inne (#1445). Läget nekas vid varje tecken på molnet |
| F09 | Den lokala starten hänger ihop | Inget att göra |
| F10 | `startaAllt` förutsätter spelservern, `oppnaWebben` gör det inte | Görs inte. `startaAllt` får alltid spelserverns adress av databasen, och `oppnaWebben` utan spelserver har egna prov |
| F11 | Dokumenten blandar rättat, prövat i webbläsare och prövat i drift | Rättat här: se stycket överst och raderna B01, B06, B07 och B09. Driftregistrets rader bär källa och datum |
| F12 | Mergaren saknar ett prov mot inspelade svar från GitHub | Görs inte nu (allvar 2). Mergaren har begärt granskning rätt på varje PR sedan #1452 |
| F13 | Startinnehållet är inte kört mot en riktig databas | Kört mot molnet 31 december efter ägarens ja: slutkod 0, tio rader, inga filer. Varje steg går att köra om och svarar då att raden fanns |
| F14 | Det första kontot får ett svagare lösenordskrav | Ägarens beslut (#1460). Inloggningen tar med flit emot upp till 256 tecken, så inget konto kan skapas som inte går att logga in med. Ledarens råd: byt lösenordet och överväg två steg före riktiga spelare |

Önskemålen om fler prov för B10, B11, B12, B13 och B15 (inspelade svar, byggd sida, låg tidsenhet, ett prov genom ytan och riktig film) är inte gjorda.

## Kvar efter rättningarna

- `me.pausedUntil` kan stå kvar vid ett bord där spelaren bara tittar, när pausen sparades av en annan server.
- Lovas en ny presentation oftare än en läsning hinner klart kan anslutningen stängas med 1011 efter 10 sekunder (allvar 2).
- B02 och B14 har inget klickprov i en riktig webbläsare.
