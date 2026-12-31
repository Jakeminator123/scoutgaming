# Granskningen 31 december

En utomstående granskare läste hela repot 31 december 2026 och lämnade 21 fynd och två beslut. Här står ledarens bedömning av vart och ett. Varje fynd prövades först med ett prov som faller på koden före rättningen. Kvittona för rättningarna ligger i den här mappen eller i etappens mapp.

Allvaret är granskarens, 1 till 5.

## Fel

| Nr | Fynd | Allvar | Läge | Var |
|---|---|---:|---|---|
| B01 | Resultatet per plats och sidoinsats försvinner efter avräkningen | 4 | Inne. Servern lämnar händerna och dealerns kort i kvittot. Klienten ritar dem med första handen | #1441, #1444 |
| B02 | En registreringslänk kan välja fel bolag | 4 | Inne | #1443 |
| B03 | Utrullningen kan godkänna en server som nekar spel | 4 | Inne. Utrullningen väntar på `klar` | #1440 |
| B04 | Insatsen och saldot kan visa olika ögonblick | 3 | Inne. Läget läser bordet, medlemmarna och pengarna ur en skrivskyddad ögonblicksbild | #1450 |
| B05 | Täta ändringar kan frysa bilden | 4 | Inne | #1442 |
| B06 | En frånkopplad spelare kan stå som närvarande | 3 | Inne. Inte prövat i drift, se protokollets beslut 10 | #1446 |
| B07 | Gammalt saldo vid ett annat bord när två servrar överlappar | 3 | Inne | #1442 |
| B08 | En osynlig kortbild kan flytta ett synligt kort | 3 | Inne. Samma fel fanns i kontrollen av en rörelse och är rättat där också | #1451 |
| B09 | Inloggningen kan fastna innan anropet skickas | 3 | Inne i webben. Studions utloggning har samma anrop och är inte ändrad | #1443 |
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

## Kvar efter rättningarna

- `me.pausedUntil` kan stå kvar vid ett bord där spelaren bara tittar, när pausen sparades av en annan server.
- Lovas en ny presentation oftare än en läsning hinner klart kan anslutningen stängas med 1011 efter 10 sekunder (allvar 2).
- B02 och B14 har inget klickprov i en riktig webbläsare.
