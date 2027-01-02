# Införandet av games och casino

Avgjort 2 januari 2027 av en beslutande agent, på ägarens uppdrag. Ledaren utför. Planen säger vem som äger vad i de tre repona, hur en tagg tas in och i vilken ordning arbetet går. Hur repona hänger ihop står i [kartan](../../KARTA.md), avsnitt 5.

## Slutsatsen

- Införandet är ett nytt intag genom dörrar som redan finns. Ingenting byggs om.
- **Ur games** tas riggens kod och rörelselistan in ur taggen `scoutgaming`, i en och samma PR, efter en liten ändring av kontraktet. Sedan blir den nya neutrala dockan standard, bakad som person i 173 cm.
- **Ur casino** tas ingen kod och inga filer. Utseendet skrivs om här med casino som förebild, som ett eget led efter stopp B.
- Kärnan är 5 PR:er och omkring 3 700 rader (skattning). Omkring 2 260 av dem skrivs av intagskommandona. Ingen databasfil och inget nytt beroende behövs.
- Ägarens ja krävs på ett ställe i kärnan: uppladdningen till produktionens lager.
- Efter kärnan följer byggkedjan i Python (3 PR:er), marker på dockan (2 PR:er) och utseendet (10 PR:er).

| Repo | Tagg | Commit | Används som |
|---|---|---|---|
| games | `scoutgaming` | `f36c21ae2fd7332102a4e2fe41bd583e150e8770` | Källa för rigg, rörelser och byggmetod |
| casino | `scoutgaming` | `83a6bc85510c0849e14e64411629d078b2750e4d` | Förebild för utseende, scen och film |

En tagg flyttas aldrig. Nästa leverans från games, `scoutgaming-2` (commit `7f2e8f0848d70aeeddc923fa20c32e3cff3d0a0c`), togs in den 2 januari 2027: riggen, rörelselistan och byggkedjan i Python är ur den. Därefter tog scoutgaming över riggen och rörelserna, på ägarens beslut: de ändras här, och ingen fil i riggen är låst. Byggkedjan i Python är fortfarande speglad. En senare leverans får en ny tagg.

## 1. Fördelningen

Inget anrop och inget paket går mellan repona. Det som ska hit kopieras in ur en tagg, med ett kvitto.

| Sak | Ägs av | Så finns den i scoutgaming |
|---|---|---|
| Dockans skelett, hud, mimik och handprofiler | scoutgaming, sedan `scoutgaming-2` | `innehall/rigg`. Ändras där, efter mappens dokument |
| Styrkoden som ställer dockan: grepp, vilohand, sarg och armbåge | scoutgaming, sedan `scoutgaming-2` | `innehall/rigg/figur`. Facit räknas ur vår egen kod |
| Rörelserna: spår, poser och Levels | scoutgaming, sedan `scoutgaming-2` | Listan och kvittot i `innehall/rorelser/paket`. Spåren i det privata lagret. Ett nytt paket kan komma ur games, och listan skrivs bara av kommandot |
| Personmodellernas anpassning, också höjden på scenen | games | Scoutgaming följer: alla står i 173 cm |
| Metoden att bygga en persons docka (Python) | games | Speglad i `tjanster/dealerworker/python`, låst till taggen. Övertagandet gäller inte den |
| Grunddockan, den neutrala | games bygger den | Filen tas emot. Den byggs aldrig här |
| Bordet som rörelserna är gjorda mot | games mäter | `innehall/bord` jämförs med ett kommando vid varje intag |
| Bakningen: rörelse och docka blir en fil för webbläsaren | scoutgaming | `innehall/rigg/baka.ts`. Games bakade modell är bara facit |
| Spelmotorn, utfallet och saldot | scoutgaming | `spel/` och `grund/planbok`. Spelmotorerna i games och casino är labb |
| Studion, webben, spelservern, dealerworkern och Sprites | scoutgaming | `ytor/` och `tjanster/` |
| Kö, köp, jobb och skärmar kring personbygget | scoutgaming | Egen kod i TypeScript |
| Utseendet: färg, typsnitt, rörelser och glas | scoutgaming, med casino som förebild | Skrivs om i `visning/utseende` |
| Scen, kamera, film och kapning | scoutgaming i produktionen. Casino är labb | Casinos regler läses som förebild |
| Klippens läsbara namn | scoutgaming | `innehall/rorelsescheman`. Games namnförslag är inspiration. Ett namn är aldrig en nyckel |
| Casinos egna Levels, poser och kortplatser | ingen | Labbkopior som ingen håller i takt. Games gäller |

När samma sak finns på två ställen gäller det här:

- **Rigg, hand och rörelse:** scoutgaming gäller. En ändring görs här. Det som games ändrar efter `scoutgaming-2` kommer inte hit av sig självt.
- **Metoden att bygga en persons docka (Python), och grunddockan:** games gäller. En ändring görs där och kommer hit i nästa tagg.
- **Pengar, utfall, behörighet och drift:** scoutgaming gäller. Inget sådant hämtas utifrån.
- **Casino är aldrig källa.** Det som är bra där, i rörelser eller utseende, skrivs om här.

## 2. Intagets regel

1. **Källan är en tagg.** Ett intag görs bara ur en namngiven tagg i games. Kvittot bär taggens hela commit.
2. **Läskopian.** Taggen checkas ut i en mapp utanför projektmappen. Mappen ändras aldrig. Ett av våra kommandon kör games kod i en tillfällig kopia, för bordets tal. Inget annat ur games körs.
3. **Ordningen:**
   1. `node innehall/bord/ta-in.ts <mapp>` jämför bordets mått. Ett ändrat mått förs in för hand, med höjd version, före resten.
   2. Har taggen nya fält i ett format går de in i en egen PR först.
   3. Riggen tas inte in. Ska något i den följa med skrivs det om här, efter [riggens dokument](../../innehall/rigg/LAS-MIG.md).
   4. `node innehall/rorelser/ta-in.ts <paket> --namnlista <fil utanför Git> --skriv` skriver listan och kvittot.
   5. Proven körs i `innehall/rigg`, `innehall/rorelser`, `innehall/dockor`, `innehall/rorelsescheman` och `spel/blackjack`.
4. **Ett nytt paket bakas på vår docka före intaget.** Det är gjort med games rigg, och inget prov jämför den med vår. Listan och dess kvitto går in i samma PR. Till och med `scoutgaming-2` gick också riggen in där, och ett prov band dem till samma version.
5. **Riggen ändras här, listan och Pythonkedjan aldrig för hand.** I riggen gäller: ändra, kör proven, gör om facit och höj kodversionen. Ett prov fäller ett ändrat facit under samma version. Listan och dess kvitto skrivs bara av kommandot. **Pythonkedjan i `tjanster/dealerworker/python` förblir speglad:** den skrivs bara av sitt kommando, och ska den bli annorlunda är det en regel i dess `regler.ts` eller en beställning till games.
6. **Nästa tagg** tas in på samma sätt, i en ny PR. Listan byts i sin helhet. Det som är utlagt eller låst rörs inte: nya dockor, scheman och scener får nya versioner, och det gamla paketets spår ligger kvar i lagret.
7. **Uppladdningen är ett eget steg.** Intaget i Git laddar inte upp något. Spår, docka och film går till produktionens lager först efter ägarens ja.

Det här följer aldrig med in i Git:

- Filmer, bilder, spår, dockor och andra 3D-filer. De ligger i det privata lagret.
- Personnamn. Namnlistan ligger utanför Git och prövas mot allt som skrivs.
- Paketets id:n, filnamn, antal och fria text, utöver det som listan och kvittot redan bär.
- Verkliga personers dockor och foton. De stannar där de är tills ägaren säger ja för en viss person.
- Något ur casino som fil: ingen kod, inga medier och ingen hämtning i kod eller CI.
- Bygget av grunddockan, och games bakade modell som källa.

De här stegen står också i [riggens](../../innehall/rigg/LAS-MIG.md) och [rörelsernas](../../innehall/rorelser/LAS-MIG.md) egna dokument. De säger samma sak som punkt 4 och 5.

## 3. Avgörandena

| Nr | Fråga | Val | Skäl |
|---:|---|---|---|
| 1 | Standarddockans läge | Person, 173 cm | Games bakar sin egen grunddocka så. Uppmätt i underlaget: 0,0 mm mot games bakade modell i de jämförda rutorna, mot flera centimeter i kroppen med läget docka |
| 2 | Kroppslängd för personer | 173 cm för alla. Den verkliga längden sparas som uppgift | Höjden på scenen hör till personmodellernas anpassning, som games äger. Rörelserna är gjorda mot den höjden. Enligt ledarens anteckningar finns ingen persons docka i produktionen, så inget som syns ändras |
| 3 | Spårfilens formatnummer | Står kvar på 1 | De nya fälten är valfria och skrivs bara när de finns. Prövat: alla 231 prov i `innehall/rorelser` är gröna med numret kvar, också det som låser filens byte. Ett nytt paket får ändå egna filer. Ordningen gör det säkert: fälten går in före listan, och spår läggs bara i lagret ur listan i repot |
| 4 | Raden i `granser.json` | Samma PR som riggen | Kontrollen läser PR:ens egen fil, och ingen annan väntar på raden |
| 5 | Kopplingen på rörelsens id | Efter listan, före första uppladdningen | Listan i Git stoppas inte av den. Men de flesta gamla rörelser har samma nyckel som en ny rad, och ingen av dem har samma film (räknat). Den ska därför in före uppladdningen, före 6.2-5 och före nästa tagg |
| 6 | Den bakade filens form | Läsaren tar form 1 och 2. Bara filer med saker på bordet får form 2 | Då väntar uppladdningen inte på marker. En bakad kortrörelse blir samma fil som förut. En gammal klient nekar bara markerfiler, och då gäller reservtrappan |
| 7 | Vem som äger riggen, rörelserna och personbygget | Scoutgaming äger riggen och rörelserna sedan `scoutgaming-2` (ägarens beslut). Games äger metoden att bygga en person: Pythonkedjan förblir speglad här, låst till taggen, och körs bara för personer i produktionen | Det som ändras här ska också ägas här. Pythonkedjan har en enda ägare, för två kopior som ändras var för sig glider isär. Kö, köp, jobb och skärmar är redan egen kod här |
| 8 | Standarddockans källfil | Sparas i det privata lagret från början, med version 1 | En låst dockversion kan inte få en källa i efterhand. Utan källa kan molnet aldrig baka om henne |
| 9 | Riggen och listan | En PR, med ett prov som binder dem. Gällde till och med `scoutgaming-2` | Annars hänger samma ursprung på att två PR:er mergas i rätt ordning |
| 10 | Kortvändningens variant | Väntar på `scoutgaming-2`. Fälten den behöver går in i formatet nu | Games har anmält ett fel i den levererade varianten och gör en ny. Originalet är standard |

Det här följer av valen:

- **Läge och längd står på ett ställe.** Dockprovet, startinnehållet, Justera och molnets bakjobb läser samma konstant.
- **Dockprovets mätning ställer facit med bakarens egen ruta.** Annars faller varje rörelse i läget person, fast bakningen är rätt.
- **Justera följer läget person.** Prövat på provdockan: 120 till 220 ms per ändring, mot 4 till 25 ms i läget docka. Sargens plan återanvänds därför medan man drar och räknas om när man släpper.
- **Meningen om formatnumret** i rörelsernas dokument skrivs om, så att den säger när numret höjs: när en fil som redan kan ligga i ett lager skulle få annat innehåll.
- **Bakjobbet i molnet bakar standarddockan med samma bakare som den egna datorn.** Ett prov jämför de två.

## 4. Stegen

| Nr | Steg | Mappar | Storlek (skattning) | Väntar på | Risk | Ägarens ja |
|---:|---|---|---|---|---:|---|
| 0 | **Dokumenten rättas:** taggarna som källa, stängda frågor och äldre källversioner | `nystart/`, `KARTA.md` | 1 PR, 150 rader | Inget | 1 | Nej |
| 1 | **Kontraktet:** rörelseformatet bär stödet mot kanten på armen och tre greppfält på kortet. Listans kvitto bär styrkodens avtryck | `innehall/rorelser` | 1 PR, 150 rader | Inget | 1 | Nej |
| 2 | **Intaget ur taggen:** bordet jämförs, riggen speglas med tre nya filer och en rad i `granser.json`, facit görs om, listan och kvittot skrivs, dockkontrollen rättas för det nya skelettet, och provet som binder rigg och paket kommer till | `innehall/rigg`, `innehall/rorelser`, `innehall/dockor`, `granser.json` | 1 PR, 2 600 rader, varav 2 260 skrivna av kommandona | Steg 1 | 2 | Nej |
| 3 | **Standarddockan som person i 173 cm,** med källfilen sparad | `innehall/dockor`, `tjanster/dealerworker/jobb`, `ytor/studio`, `prov/klick` | 1 PR, 400 rader | Steg 2 | 3 | Nej |
| 4 | **Personernas dockor:** 173 cm för alla, och handprofilen naturlig | `innehall/dockor`, `ytor/studio`, `tjanster/dealerworker` | 1 PR, 300 rader | Steg 3 | 3 | Nej. En verklig persons fil kräver ja |
| 5 | **Kopplingen på id:** databasens rörelse hittar listans rad på rörelsens id | `innehall/rorelsescheman`, `tjanster/dealerworker/jobb`, `ytor/studio` | 1 PR, 250 rader | Inget. Byggs samtidigt med steg 1 till 4 | 3 | Nej |
| 6 | **Dockan visas på den egna datorn:** dockmappen görs, startinnehållet läggs i en lokal databas, dockan filmas och ägaren tittar | Ingen kod | Ingen PR. Omkring en timme | Steg 2 till 5 | 2 | Nej |
| 7 | **Uppladdningen:** spåren, dockan med källfil, hennes rörelser och filmen, sedan startinnehållet | Kommandon | Ingen PR | Steg 1 till 6 | 4 | **Ja** |
| 8 | **6.2-5,** valen följer med ett nytt paket, se [plan-6-1](../etapp-6/plan-6-1.md). Den nya listan är första verkliga fallet | Enligt planen | 1 PR | Steg 5 och 6.2-4 | 3 | Nej |
| 9 | **Byggkedjan i Python,** 6.7-F4 till F6 i [plan-6-4](../etapp-6/plan-6-4.md): kropp och skelett, mun, mätning. Den tas in med ett kommando och ett kvitto | `tjanster/dealerworker/python`, `.github/workflows`, `verktyg` | 3 PR:er, 9 000 flyttade rader och 800 nya | F4 efter steg 2. Samtidigt med steg 3 till 8 | 4 | Nej. Köp, en verklig person eller en större maskin kräver ja |
| 10 | **Marker på dockan:** den bakade filens form 2. Kontraktet först, sedan bakning, uppspelare och val av rörelse | `innehall/rigg`, `visning/scen3d`, `visning/klippvaljare`, `spel/blackjack/klient` | 2 PR:er, 250 och 700 rader | Steg 2 | 3 | Nej |
| 11 | **Utseendet,** se avsnitt 5 | `visning/`, `ytor/`, `spel/blackjack/klient` | 10 PR:er, omkring 5 300 rader | Typsnitt och tokens när som helst. Resten efter stopp B | 3 | Nej |
| 12 | **Intaget av `scoutgaming-2`,** enligt regeln i avsnitt 2 | Som steg 2 | 1 eller 2 PR:er | Games leverans, steg 5 och 8 | 3 | Ja, för spåren |

- **Samtidigt:** steg 0, 1, 5 och 9 kan börja direkt. Steg 3 och 4 byggs av samma agent, i den ordningen. Högst tre agenter bygger åt gången: intaget och dockan (steg 1 till 4), kopplingen (steg 5 och sedan 8) och Python (steg 9).
- **Kontrakt före kod:** steg 1 före steg 2, handprofilens lista i steg 3 före steg 4, och formen i steg 10 före koden som bakar marker.
- **Nytt beroende:** bara typsnittet i steg 11, i en egen PR.
- **Databasen:** inget steg i kärnan behöver en databasfil. Behövs en senare delar ledaren ut numret.
- **Mellan steg 2 och steg 7** svarar läsningen av spår i molnet att de saknas. Det märks inte, eftersom ingen docka finns där. Ledaren läser produktionens databas före steg 7: är den tom på docka, rörelser och schema blir den nya dockan version 1, annars får hon nästa nummer.

**Ägarens ja** krävs för uppladdningen i steg 7 och för spåren i steg 12. Inget steg behöver en verklig persons filer, ett köp eller en ny resurs som kostar. Räcker inte dealerworkerns maskin för Python mäts det först i CI, och frågan ställs bara om det behövs. Inget raderas i molnet: ett nytt paket ger nya filer bredvid de gamla.

**Etapp 6** räknar steg 8 och 9. Steg 9 släpper fram 6.7-1 till 6.7-5. Armbågen i 6.6-3 mäts om i steg 2. Kapningen i 6.5-3 och ankarprovet i 6.8-2 läser casinos regler som förebild. Steg 0 till 7, 10 och 11 har ingen rad i etappens räkning och ändrar inte procenten. Hand 3 och 4 (5.1 PR 5c) hör till etapp 5 och väntar på `scoutgaming-2`.

**Beställningen till games** för `scoutgaming-2` rättas: hand 3 och 4, den nya varianten av kortvändningen, och fälten handling, plats, riktning och variant i manifestet, tillsammans med games commit. Paketet ska bära sin styrkod som i dag. Marker finns redan i taggen. Det som saknas för marker ligger här, i steg 10.

## 5. Casino och utseendet

Ägaren har sagt två saker. Hela produkten ska se ut som casinos publika sajt, den animerade. Och studion, med menyerna till vänster, ska bli mycket snyggare och byggas i modern Next och React som casinos.

Studion kör redan samma Next, React och Tailwind som casinos studio, och `visning/utseende` har samma byggstenar för dialoger och menyer. Det här är alltså ett utseendearbete, inget byte av ramverk. Ingen fil flyttas. Varje del skrivs om här mot `visning/utseende`, med casinos fil öppen som förebild.

| Led | Vad | Förebild i casino | Skrivs i | Storlek (skattning) | Väntar på | Risk |
|---|---|---|---|---|---|---:|
| U1 | Typsnittet Big Shoulders. Först beroendet, sedan bordets tryck | `studion/entre/typsnitt.css`, `studion/sidor/app/visningen/Ram.tsx` | `visning/utseende`, `visning/scen3d` | 2 PR:er, 100 rader | Inget | 2 |
| U2 | Rörelserna som tokens: ett tiotal animationer, kurvor, glaspanel och sken. Dialog, panel och meny får den nya tonen | `studion/sidor/app/globals.css`, `studion/entre/entre.css`, `studion/sidor/components/ui/Dialog.tsx` | `visning/utseende` | 1 PR, 500 rader | U1 | 2 |
| U3 | Studions ram: menyn till vänster, sidhuvudet, ordlistan och flikens titel. Sedan studions sidor i den nya ramen | `studion/sidor/components/shell/`, `studion/sidor/lib/verkstader.ts` | `ytor/studio`, `visning/utseende` | 2 PR:er, 1 500 rader | U2 och stopp B | 3 |
| U4 | Den levande scenen: kameraväg, entréljus, rörlig vila och paus när sidan är dold. Kontraktet först | `studion/entre/scen.mjs`, `studion/entre/film.mjs`, `studion/webb/Levande.tsx` | `visning/scen3d` | 2 PR:er, 1 000 rader | U2 och steg 3, för vilan kommer ur taggens rörelser. I produktionen syns den först efter steg 7 | 4 |
| U5 | Webben: entré, inloggning och lobby på den levande bakgrunden, med stillbild som reserv. Chef och spelbolag i samma ton | `studion/webb/Entre.tsx`, `studion/entre/sida.mjs`, `studion/sidor/app/visningen/visningen.css` | `ytor/webb` | 2 PR:er, 1 500 rader | U2 och U4 | 3 |
| U6 | Spelbordet: kort, konsol, nedräkning och utfall får rörelserna | `studion/entre/giv.mjs`, `studion/entre/bord.mjs` | `spel/blackjack/klient` | 1 PR, 650 rader | U2 | 3 |

U1 och U2 rör inga sidor och får byggas när som helst. U3 till U6 går efter stopp B, med studion först, eftersom ägaren pekade ut den. U4 går före U5. U6 går samtidigt med U3.

Det här gäller i alla led:

- Utfallet visas aldrig före kortet, och en rörelse fördröjer aldrig ett beslut. En avbruten animation ändrar ingenting.
- Ett belopp räknas aldrig upp som animation. Saldot visas som servern har sagt det.
- Mindre rörelse och tvingade färger gäller varje ny rörelse. Kontrastprovet får glasytan som bakgrund.
- 3D på en sida laddas efter att text och knappar syns. En sida som får rätt till 3D får ett eget prov.
- Casinos dealrar visar verkliga personer. Ingen av dem följer med, och startsidan visar den neutrala dockan.
- Casinos kortplatser skiljer sig från våra. Inga filmer, poser eller klipptider tas därifrån, och gränsvärden som är uppmätta där mäts om här.

## 6. Frågor till ägaren

Varje fråga går att svara på med ett ord. Utan svar gäller förvalet.

| Nr | Fråga | Förval |
|---:|---|---|
| 1 | Vill du se dockan på den egna datorn innan hon laddas upp till produktionen? | Ja |
| 2 | Får kortvändningens variant vänta på den nya i `scoutgaming-2`, eftersom den levererade har ett känt fel? | Ja |
| 3 | Ska den neutrala dockan stå på den nya startsidan? | Ja |
| 4 | Studions nya utseende: casinos publika sajt som förebild, med menyn till vänster kvar? | Ja |

Ägarens fem tidigare svar gäller och frågas inte om: kortvändningens original är standard, allt går in i Git nu och spåren laddas upp efter hans ja, den nya neutrala dockan är standard, byggkedjan i Python tas in från taggen, och reservtrappan gäller för hand 3 och 4 tills `scoutgaming-2`.

## 7. Det som inte görs

- Hand 3 och 4 räknas inte fram här. De väntar på `scoutgaming-2`.
- Kortvändningens variant byggs inte på den levererade versionen.
- Casinos spelmotor, studio, Levels, kortplatser, filmer och medier tas inte in.
- Games bakade modell blir inte källa. Vår egen bakning gäller, och modellen är facit.
- Grunddockan byggs inte här, och bygget av den följer inte med Pythonkedjan.
- Spårfilens formatnummer höjs inte.
- Manifestets nya fält blir inte nycklar. De läses som kontroll först när `scoutgaming-2` bär alla.
- Games förslag till klippnamn tas inte in som sanning. Produktens regel gäller: ett namn är för människor.
- Ingen verklig persons fil tas emot, inget köps och inget raderas i molnet.
- Ingen kod delas mellan repona som paket, och ingenting hämtas från games eller casino i CI.

## 8. Prövat inför planen

Allt är kört i en arbetskopia av `main` och återställt efteråt.

| Vad | Utfall |
|---|---|
| Riggens intag ur taggen, med tre nya rader i `regler.ts` och en i `granser.json` | 27 filer och kvittot skrevs. Inget personnamn syntes bland de nya orden. Namnlistan körs i steg 2 |
| `npm run typer` med taggens rigg | Grönt |
| Proven i `innehall/rigg` med taggens rigg | 119 av 121. De två röda är facit och sargprovet, som görs om i steg 2 |
| Proven i `innehall/rorelser` med de fyra valfria fälten och formatnumret kvar på 1 | 231 av 231 |
| Nyckeln som binder databasens rörelse till listans rad, gammal lista mot ny | De flesta gamla rörelser delar nyckel med en ny rad. Ingen av dem har samma film |
| Justera i läget person, på provdockan | 120 till 220 ms per ändring, mot 4 till 25 ms i läget docka |
| Paketets kopia av styrkoden mot taggen | Lika i varje fil, radslut undantagna. Alla speglade filer finns i kopian |

I underlaget till planen kördes dessutom hela kedjan ihop: alla dockans första rörelser bakades inom gränserna i läget person 173.

Inte prövat: om produktionens databas är tom på docka och rörelser, Justera i en webbläsare, Pythonkedjan på Linux, molnets bakning av standarddockan, och filmningen av den nya dockan.
