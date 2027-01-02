# Etapp 5: ytorna

**Det här får du se, i den här ordningen**

1. **Först, utan att vänta på något:** startsidan i casinos utseende, och en klickbar visning av rollvalet, chefens översikt, *Nytt spel* och studions fem steg i två avdelningar, *Skapa dealer* och *Studion*. Bordet och dealern i 3D på en provsida.
2. **Sedan inloggningen:** du väljer *Chef* eller *Utvecklare*. Utvecklarens app har en sida för varje steg, under två menyer.
3. **Sedan sidorna med riktiga uppgifter:** lobbyn, chefens ekonomi, bolagets tre menyval, och studions scen med gröna bordet, studion, alla rum och dina egna filmklipp. I steg 3 ligger kartan över klippen: vad som finns, vad som saknas, och klippen går att spela.
4. **Sedan spel att lägga ut:** två demospel i lobbyn, bolaget väljer dealer, bakgrund och bord och lägger ut egna, och en hel hand i studion med docka eller film.
5. **Sist, när spelservern är klar:** du spelar en hand på dator och telefon, först utan 3D, sedan med docka och film. Vid bordet byter du bakgrund och bord i menyn. Dealern är bordets och byts inte där.

**67 av 67 PR:er ligger på `main` (100 %, 2 januari).** Sist gick 5.1 PR 5c in: hand 3 och 4, med rörelserna ur ditt nya paket. Ett fält i databasen återstår efter den (5.1-5c-dorrar), så att studion kan visa en rörelse också när en annan hand än den senaste delas. Vid spelbordet ger dealern korten till hand 3 och 4, men själva delningen görs utan dealerns hand, också den till hand 2. Det gäller tills rörelsens fil säger i vilken ruta kortet byts, och ingen PR har det än. Före den gick 5.1 PR 7 in: *Prova egen docka* (#1596) och *Prova eget bord* (#1604). Egen sko och slask är strukna ur raden, som [plan-5-1](plan-5-1.md) tillåter. Planerna är rättade efter tre granskningar, och 30 december kom dina beslut och svar in: två avdelningar, kartan, klippmetoden, de sex reglerna om scen och bolag, och svaren på sju frågor (sist i dokumentet). **67 PR:er, varav 40 syns och 27 är förarbeten** (räknat). Nio kom med rörelsepaketet 30 december ([rorelsepaketet.md](rorelsepaketet.md)): åtta förarbeten i 5.1, och 5.1 PR 4 delades i 4a och 4b. Omkring 47 300 rader med prov (skattat). En granskare är förvalet, två för pengar och behörighet.

**Förplanen för etapp 6, studion, finns:** [PLAN-6.md](../etapp-6/PLAN-6.md). Den beställer tolv saker av etapp 4 och 5. Fyra är inskrivna i 5.1 PR 5a, och fyra till i 5.1 PR 5d, PR 8 och F10 och i 5.0 PR 4. Av de fyra till etapp 4 tar etapp 6 två, en fanns redan, och en kom med hela spelbordet.

**Antalen klipp är inte låsta.** Nivå 1 till 3 i games är grunden (ditt svar 30 december). Fler nivåer och klipp är öppet, och du ser över vilka de blir och hur de sätts samman. Tal som 183 klipp och 124 kortplatser gäller games vid frysningen och räknas om vid nästa intag. Inga fasta antal står i planer och prov.

## Leveranserna

Alla på samma rad kan byggas samtidigt, om inte en pil visar ordningen. Fetstil är det som andra väntar på.

| | PR | Det som syns | Väntar på |
|---:|---|---|---|
| 1 | **5.0 PR 1 → 6a → 6b** (inne) | Startsidan, visningen med två avdelningar och kartan som bild, knappar och dialoger | Inget |
| 1 | 5.1 PR 1, 2b, 4a och 2 (inne) | Bord, bakgrunder, dealer och kort på provsidan, och en hel runda med rörelsepaketets filmer (4a) | Måtten (5.1 F9) och bakningen (5.1 F10), som är inne |
| 2 | **5.0 PR 2** → 2b (inne, med bolagets provkonto) | Skyddade sidor. Provkonton för chef, utvecklare och bolag | Etapp 4 steg 4. Signeringen ur steg 7 är inne |
| 3 | **5.0 PR 3a** → 4 (inne) | Inloggning, rollval, studions fem steg i två avdelningar | Etapp 4 steg 3 och 5, som är inne |
| 3 | 5.2 PR 2 (inne) | Lobbyn, Scouts och bolagets | 5.0 PR 2b och etapp 4 steg 5, som är inne |
| 3 | 5.1 PR 3a → 5a (inne) → 5c (inne) | Tre färdiga scener att välja på | Etapp 4 steg 5, som är inne |
| 4 | 5.0 PR 3b och 5 (inne) | Nytt lösenord. Skapa konto | 5.0 PR 3a |
| 4 | 5.3 PR 1 → 2, 4 och 5 → 6 (inne) | Chefens ekonomi, bolag och konton. Bolagets spel, rapport och team | 5.0 PR 3a, 5.2 PR 2 |
| 4 | 5.2 PR 5 (inne) | Spelarens profil och historik | 5.0 PR 3a och 6b |
| 4 | 5.1 PR 3b → 4b och 5b → 7 (inne) | Scenen i studion: rum, filmklipp, klicka ett kort, prova en egen docka och ett eget bord | 5.0 PR 4, 5.1 PR 3a |
| 4 | 5.1 PR 5d → 5e (inne) | Kartan över klippen i studions steg 3, först för läsning, sedan med uppspelning | 5.0 PR 4, 5.1 PR 5a |
| 5 | 5.2 PR 2b. 5.3 PR 3a → 3b (inne) | Två demospel i lobbyn. *Nytt spel* för bolaget, med tre rader med bilder: dealer, bakgrund och bord | Etapp 4 steg 6, som `provaRegler` kommer med. 5.1 PR 3a och 5a, 5.3 PR 1 |
| 6 | 5.1 PR 6a → 6b och 8 (inne) | En hel hand i studion, med docka och med film | Etapp 4 steg 6 |
| 7 | 5.2 PR 1 → 3 → **4a** → 4b och 6 → 6b och 7 (inne) | **Första handen.** Sedan delning och försäkring, docka, byte av bakgrund och bord, film | Etapp 4 steg 7 |
| 7 | 5.3 PR 7 (inne) | Fungerar spelet? Kontrollera kortleken | 5.2 PR 4a, 5.3 PR 3b, 4 och 6 |

27 av de 40 går in utan spelbordet och spelservern (räknat). Förarbetena som inte syns står i [dorrar-5.md](dorrar-5.md), del 4, och de åtta som kom med rörelsepaketet i [plan-5-1.md](plan-5-1.md), avsnitt 6. Ett av förarbetena är 5.1 F13, härledningen (`harled.ts`), som är inne: kort 2 till 7 räknas fram ur kort 1, med båda vägarna hem, och marker in är marker ut baklänges. Det är logiken du bad om, som ger fler klipp ur redan filmade. Ditt rörelsepaket har egna rörelser för korten till alla fyra händerna (5.1 PR 5c), så härledningen behövs bara för det paketet saknar. Talen 60 filmade och 87 framräknade av standardens 161 (54 %) gäller games vid frysningen, före paketet.

**Scen och bolag, sex regler** (underlag: [scen-och-bolag](../malbild/scen-och-bolag.md)). Regel 3 och 5 har ny lydelse efter ditt svar 30 december:

| Nr | Regel | Var i etapp 5 |
|---:|---|---|
| 1 | En scen är ett färdigt paket: dealer, bord och bakgrund, med namn och bild | 5.1 PR 3b: sko och slask under *Fler val*, och ljuset bara på bakgrunden |
| 2 | Utvecklaren trycker *Lägg ut* en gång och väljer bolag, med Scout förvalt | Steg 5 byggs i etapp 6. Till dess har chefens lista *Lägg till* (5.3 PR 2). Det är ledarens avgörande 30 december: utan knappen kan inget nytt bolag publicera i etapp 5 |
| 3 | Bolaget väljer dealer, bakgrund och bord var för sig, med bild, och trycker *Publicera*. Scenen är förvalet: den som väljer en dealer får scenens bakgrund och bord tills valet ändras | 5.3 PR 3a: *Nytt spel* med tre rader med bilder. Valutan visas inte som ett val, och en återkallad scen stoppar bara nya val. Visningen är byggd med en scen att välja och får de tre raderna i en liten uppföljning (förplan 5.3, avsnitt 6) |
| 4 | En ändrad scen följer med i alla spel vid nästa runda | Koden kommer i etapp 6, tillsammans med *Lägg ut*. 5.3 PR 3b har ingen text om en uppdaterad scen |
| 5 | Spelaren byter bakgrund och bord i spelets meny. Förvalet är det bolaget valde för spelet | 5.2 PR 6b, med samma läsning som *Nytt spel* (5.1 F7) |
| 6 | Inga versioner, id:n eller filnamn syns | Ordet *version* i ordlistan (5.0 PR 2) |

**Det låsta är fast.** En utlagd scen pekar på en fast uppsättning rörelser och klipp. Ett schema går ändå att utöka: fler klipp ger en ny version under huven, *Lägg ut* gör den av sig självt, ingen ser versionerna och spelen följer med vid nästa runda. Kravet står på databasfil `060` (5.1 F6).

## Måste in i etapp 4 först

| Steg | Vad | Utan det |
|---:|---|---|
| 3 | `spelarkonto`: spelaren läser sitt eget saldo och bolag. **Inne** | **Bordssidan kan inte släppa in någon** |
| 3 | `spelarrundor`: listan med spelade händer. **Inne** | Historiken visar bara summor |
| 4 | Sidlistan tar adresser med namn i. Scouts sidor måste säga vilken vy och rätt som krävs. **Inne** | Varje bolagssida blir ett undantag. En utvecklare kan nå ekonomin av misstag |
| 5 | `lasSpelnamn`, också för borttagna spel. Inne (#1474), och spelarens historik läser den (#1482) | Rapporten säger *Borttaget spel* |
| 5 | Bolagets val av bakgrund och bord i spelversionen: två kolumner som får vara tomma (databasfil `032`, del D), och dörren som publicerar prövar valet. **Inne** | *Nytt spel* kan bara lägga ut scenens egen bakgrund och bord |
| 6 | `provaRegler` först, i en egen liten PR. Kom för sent: spelbordet byggs som ett steg | **Inget spel går att lägga ut förrän hela steg 6 är klart**, och så blir det |
| 6 | Bord också åt spel som redan är utlagda | Demospelen får läggas ut på nytt |

Signeringen ur steg 7 (del B) är inne på `main` (30 december), så inloggningen väntar inte på spelservern. Hela etapp 4 är inne sedan 31 december. Tre mindre saker till står i [dorrar-5.md](dorrar-5.md), del 2.

## De fem största riskerna

Sannolikhet (S) och påverkan (P), 1 till 5, skattat.

| Risk | S | P | Så tas den |
|---|---:|---:|---|
| En vanlig telefon orkar inte med dockan i 3D | 3 | 5 | Första handen går att spela helt utan 3D. Telefonen får en lättare bild, eller en stillbild |
| Film med genomskinlig bakgrund fungerar inte på telefon. På dator och på en iPhone gör den det (mätt 29 december, största formatet) | 2 | 5 | Kvar att mäta innan filmkoden skrivs: de två mindre formaten och en enkel Android. Faller det väljs ett annat format. Filmen stryks inte utan ditt ord |
| Ett svar försvinner när servern redan har sparat, och spelaren satsar igen | 3 | 5 | Samma nummer på samma tryck, så att pengar aldrig dras två gånger. Eget prov |
| Ett verkligt personnamn följer med från de gamla repona till det publika | 3 | 5 | Namnen tvättas före första sparningen, och en lokal namnlista körs mot varje ändring |
| Inloggningen blir sen, eller en dörr i etapp 4 ändras. 27 PR:er väntar på inloggningen (räknat) | 3 | 4 | Egen byggare, före allt annat. Namnen jämförs på nytt innan bygget börjar |

## Frågor till ägaren

**Det här har du redan sagt ja till.** De tre första 29 december, spelservern och mejlet 30 december. Var och en görs först när en leverans behöver den, och ledaren säger till då.

| Vad | Behövs av |
|---|---|
| Studion som eget projekt hos Vercel | 5.0 PR 4 |
| Provkonton och två demospel i databasen i molnet | 5.0 PR 3a, 5.2 PR 2b |
| Två fillager i molnet, ett öppet och ett låst | 5.1 PR 3b på webben |
| Spelservern på Render. Ditt ja täcker tjänsten `spelserver`, dess miljövariabler och den första utrullningen, som en åtgärd. Ledaren säger till innan (etapp 4 steg 7). Senare ändringar kräver ett nytt ja | 5.2 PR 4a på webben |
| Mejl, troligen genom Resend (ditt ord 30 december, inte läst mot tjänsten). Kontot läses före 5.0 PR 3b. Inget nytt konto | 5.0 PR 3b, 5.3 PR 2 på webben |

**Läget 1 januari:** allt i tabellen är gjort utom mejlet. Koden för det är inne (5.0 PR 3b), men nyckeln och avsändaren saknas. Utrullningar av det som ligger på `main` gör ledaren sedan 1 januari utan ett nytt ja, och säger till efteråt.

**Det här svarade du på 30 december.** Sju frågor som stod öppna är avgjorda.

| Fråga | Ditt svar | Så byggs det |
|---|---|---|
| Vilka nivåer och grundklipp ska in från games? | Nivå 1 till 3 är grunden. Fler nivåer och klipp är öppet, och du ser över dem | Inga fasta antal i planer och prov. Härledningen är 5.1 F13 |
| Ska köpt, genererad film finnas som metod? | Något förbud har aldrig funnits. Det är en metod bland andra | Fälten för metod läggs in nu (5.1 F6 och PR 4b). Varje köp kräver ditt ja när det är dags, med skattad kostnad. Det första som köps är skarvprovet T1 och T2, i etapp 6 |
| Är skrivsättet för den läsbara raden rätt? | Ledaren bestämmer | `GIV A2.3-P2H1C1-A2.3` för grundklippet och `GIV A2.3-P2H1C1-A2.3-tappa-kort` för en variant. Raden räknas ur klippets fält och är ett namn för människor, ingen nyckel (5.1 PR 5a) |
| Ska bakningen av rörelser flytta till Studion? | Ja | Bakningen körs som jobb från Studion, inte i games (etapp 6) |
| Vad är Sprites 2? | En tjänst som kan ta över rollen som regissör, lik OpenClaw | I etapp 5 byggs bara sömmen: valet av variant är en funktion med slumpen som förval (5.1 PR 6a). Dörren och minnet byggs efter etapp 6, och vilken tjänst det blir avgörs då |
| Ska ett bolag kunna sätta ihop en egen kombination av dealer, bakgrund och bord? | Bolaget väljer dealer, bakgrund och bord, och kanske småval. Inom kort ska bolaget kunna skapa en egen dealer | Regel 3 och 5 ovan (5.3 PR 3a och 5.2 PR 6b). Sko och slask ligger under *Fler val*. Egen dealer kommer senare, efter 6.8 i etapp 6 |
| Din lapp om casinos grunddocka | Ingen grunddocka tas från casino | Dockan och rörelserna kommer ur games, nivå 1 till 3. Ur casino tas utseendet, bordet med kameran och platsernas ringar, och filmspelaren. Kortens lägen för hand 1 och 2 kommer ur games (5.1 F9). Kvar att prova: handledens väg bär den gamla grunddockans mått. Ett lokalt prov utan kostnad görs före första köpet, först i 6.8 |

**Det här är öppet.** Ingen fråga stoppar arbetet, och förvalet byggs tills du svarar. Listan står i [målbilden](../MALBILD.md), avsnitt 14, och numren är dess. Här står de tre som märks först i etapp 5, och under tabellen de fyra om rörelsepaketet.

| # | Fråga | Förval | Märks först i |
|---:|---|---|---|
| 7 | Får stadiet TILLBAKA och klipp som slutar vid kortet strykas? Det ändrar ditt beslut 2 december. Ditt rörelsepaket använder båda | De står kvar tills du har svarat | 5.1 F6 |
| 8 | Bytet till den nyare kopian av games (`4819a13`) är ledarens tolkning av dina ord om var logiken finns. Är den rätt? | Koden läses ur `4819a13` | 5.1 F5 |
| 9 | Kan du göra resten av telefonprovet? | Bygget går vidare på det som är mätt. Kvar: de två mindre formaten, 3D-proven och en enkel Android | 5.1 PR 4b |

Fyra frågor till kom med rörelsepaketet 30 december, 11 till 14 i målbilden: om nästa paket kan bära handling och mål som fält, om games fryses en gång till med koden som byggde paketet, om marker och hand 3 och 4 kommer i ett senare paket, och om paketets filmer får visas för spelare. Förvalen står i [rorelsepaketet.md](rorelsepaketet.md), avsnitt 7.
