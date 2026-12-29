# Etapp 5: ytorna

**Det här får du se, i den här ordningen**

1. **Först, utan att vänta på något:** startsidan i casinos utseende, och en klickbar visning av rollvalet, chefens översikt, *Nytt spel* och studions fem steg. Bordet och dealern i 3D på en provsida.
2. **Sedan inloggningen:** du väljer *Chef* eller *Utvecklare*. Studion har en sida för varje steg.
3. **Sedan sidorna med riktiga uppgifter:** lobbyn, chefens ekonomi, bolagets tre menyval, och studions scen med gröna bordet, studion, alla rum och dina egna filmklipp.
4. **Sedan spel att lägga ut:** två demospel i lobbyn, bolaget lägger ut egna, och en hel hand i studion med docka eller film.
5. **Sist, när spelservern är klar:** du spelar en hand på dator och telefon, först utan 3D, sedan med docka och film.

Inget är byggt. Planerna är rättade efter tre granskningar. 54 PR:er, varav 36 syns (räknat). Omkring 41 000 rader med prov (skattat).

## Leveranserna

Alla på samma rad kan byggas samtidigt, om inte en pil visar ordningen. Fetstil är det som andra väntar på.

| | PR | Det som syns | Väntar på |
|---:|---|---|---|
| 1 | **5.0 PR 1** → 6a → 6b | Startsidan, visningen, knappar och dialoger | Inget |
| 1 | 5.1 PR 1 → 2 och 2b | Bord, bakgrunder, dealer och kort på provsidan | Inget |
| 2 | **5.0 PR 2** → 2b | Skyddade sidor. Provkonton för chef, utvecklare och bolag | Etapp 4 steg 4, och signeringen ur steg 7 |
| 3 | **5.0 PR 3a** → 4 | Inloggning, rollval, studions fem steg | Etapp 4 steg 3 och 5 |
| 3 | 5.2 PR 2 | Lobbyn, Scouts och bolagets | 5.0 PR 2b, etapp 4 steg 5 |
| 3 | 5.1 PR 3a → 5a → 5c | Tre färdiga scener att välja på | Etapp 4 steg 5 |
| 4 | 5.0 PR 3b och 5 | Nytt lösenord. Skapa konto | 5.0 PR 3a |
| 4 | 5.3 PR 1 → 2, 4 och 5 → 6 | Chefens ekonomi, bolag och konton. Bolagets spel, rapport och team | 5.0 PR 3a, 5.2 PR 2 |
| 4 | 5.2 PR 5 | Spelarens profil och historik | 5.0 PR 3a och 6b |
| 4 | 5.1 PR 3b → 4 och 5b → 7 | Scenen i studion: rum, filmklipp, klicka ett kort, prova en egen docka | 5.0 PR 4, 5.1 PR 3a |
| 5 | 5.2 PR 2b. 5.3 PR 3a → 3b | Två demospel i lobbyn. *Nytt spel* för bolaget | `provaRegler` ur etapp 4 steg 6. 5.1 PR 3a och 5a, 5.3 PR 1 |
| 6 | 5.1 PR 6a → 6b och 8 | En hel hand i studion, med docka och med film | Etapp 4 steg 6 |
| 7 | 5.2 PR 1 → 3 → **4a** → 4b och 6 → 7 | **Första handen.** Sedan delning och försäkring, docka, film | Etapp 4 steg 7 |
| 7 | 5.3 PR 7 | Fungerar spelet? Kontrollera kortleken | 5.2 PR 4a, 5.3 PR 3b, 4 och 6 |

24 av de 36 går in utan spelbordet och spelservern (räknat). De 18 förarbetena som inte syns står i [dorrar-5.md](dorrar-5.md), del 4.

## Måste in i etapp 4 först

| Steg | Vad | Utan det |
|---:|---|---|
| 3 | `spelarkonto`: spelaren läser sitt eget saldo och bolag | **Bordssidan kan inte släppa in någon** |
| 3 | `spelarrundor`: listan med spelade händer | Historiken visar bara summor |
| 4 | Sidlistan tar adresser med namn i. Scouts sidor måste säga vilken vy och rätt som krävs | Varje bolagssida blir ett undantag. En utvecklare kan nå ekonomin av misstag |
| 5 | `lasSpelnamn`, också för borttagna spel | Rapporten säger *Borttaget spel* |
| 6 | `provaRegler` först, i en egen liten PR | **Inget spel går att lägga ut förrän hela steg 6 är klart** |
| 6 | Bord också åt spel som redan är utlagda | Demospelen får läggas ut på nytt |
| 7 | Signeringen (del B) direkt efter steg 1 | **Inloggningen väntar på spelservern** |

Tre mindre saker till står i [dorrar-5.md](dorrar-5.md), del 2.

## De fem största riskerna

Sannolikhet (S) och påverkan (P), 1 till 5, skattat.

| Risk | S | P | Så tas den |
|---|---:|---:|---|
| En vanlig telefon orkar inte med dockan i 3D | 3 | 5 | Första handen går att spela helt utan 3D. Telefonen får en lättare bild, eller en stillbild |
| Film med genomskinlig bakgrund fungerar inte på telefon. På dator och på en iPhone gör den det (mätt 29 december, största formatet) | 2 | 5 | Kvar att mäta innan filmkoden skrivs: de två mindre formaten och en enkel Android. Faller det väljs ett annat format. Filmen stryks inte utan ditt ord |
| Ett svar försvinner när servern redan har sparat, och spelaren satsar igen | 3 | 5 | Samma nummer på samma tryck, så att pengar aldrig dras två gånger. Eget prov |
| Ett verkligt personnamn följer med från de gamla repona till det publika | 3 | 5 | Namnen tvättas före första sparningen, och en lokal namnlista körs mot varje ändring |
| Inloggningen blir sen, eller en dörr i etapp 4 ändras. 24 PR:er väntar på inloggningen (räknat) | 3 | 4 | Egen byggare, före allt annat. Namnen jämförs på nytt innan bygget börjar |

## Frågor till ägaren

Förvalet gäller om inget annat sägs. Det som kostar eller ändrar något i molnet görs först efter ett ja.

| # | Fråga | Förval | Behövs före |
|---:|---|---|---|
| 1 | Får studion ett eget projekt hos Vercel? Då kan den aldrig läsa webbens nycklar till pengar och konton | Ja | 5.0 PR 4 |
| 2 | Får provkontona och de två demospelen läggas i databasen i molnet, så att du kan logga in på webben? | Ja | 5.0 PR 3a |
| 3 | Två fillager i molnet, ett öppet för bilder, dockor och film och ett låst för original? | Ja | 5.1 PR 3b på webben |
| 4 | Kan du öppna en provsida på en iPhone och på en enkel Android? | Ja, så snart det går | 5.1 PR 4 |
| 5 | Spelservern på Render, med en månadskostnad? Beloppet kommer innan du svarar | Ja, när etapp 4 är klar | 5.2 PR 4a på webben |
| 6 | Ett konto hos en mejltjänst? Behövs bara för att bjuda in riktiga personer | Ja, efter inloggningen | 5.3 PR 2 på webben |
| 7 | Spelarens eget val av bakgrund, som du har bett om? | Efter första handen. Bordet byggs så att det går att lägga till | – |
