# Allt på den egna datorn

Startprogrammet, provsidan, provdockan och de prov som behöver något startat. Paketet ligger utanför lagren, byggs aldrig av Vercel och följer aldrig med till spelaren. Därför är alla beroenden utvecklingsberoenden.

## Starta hela spelet

```
npm ci
node prov/klick/start.ts --med-spel
```

Startar databasen, spelservern, realtidskanalen, webben, studion och dealerworkern. Efter någon minut skrivs adressen, oftast `http://localhost:4440`, båda lobbyernas adresser och två konton med användarnamn och lösenord ut. Stäng med Ctrl+C. Då försvinner allt i databasen.

| Flagga | Gör |
|---|---|
| `--med-spel` | Fyller lobbyn: tre spelbord hos Provbolaget, varav *Dealerbordet* med en dealer i 3D, och två påhittade bolag till. Ger också Provbolaget fem scener till att välja i *Nytt spel*, varav två är rum som spelaren kan byta till vid *Dealerbordet*, studions tagningsplan en påhittad filmdealer med en tagning att göra klipp av, och studions karta två klipp att granska på *Kort 1 till plats 2*. Utan den är lobbyn tom |
| `--egen-docka` | Lägger in *Provdocka på kartan*, en egen docka att välja överst i studions karta, så att *Beställ ett klipp* går att prova utan en ny docka. Hon har allt i listan färdigt utom *Kort 1 till plats 2*, där *Gör klar* står, och ett direktiv på det kortet. Hon har inga filer: hon går inte att spela, och jobbet som *Gör klar* köar slutar som *Gick inte*. Hon syns också på steg 2 och i *Dina dealrar*. Går bara ihop med `--med-spel` |
| `--utan-bygge` | Startar det som redan är byggt |
| `--filer <mapp>` | Visar bordets riktiga fil i studion och vid *Dealerbordet*, `bord.glb` i mappen. Utan den visas provbordet |
| `--bilder <mapp>` | Visar rummens riktiga bilder i studion, och med `--med-spel` de två som går att välja vid *Dealerbordet*. Utan den ritas enkla provrum |
| `--docka <mapp>` | Visar den riktiga dockan och hennes bakade rörelser på studions karta, och med `--med-spel` också vid *Dealerbordet*. Samma mapp som provsidan tar. Kartan nöjer sig med 3D-filen och de rörelser som finns, men med `--med-spel` ska mappen vara hel, med `docka.json` och en bakad fil per rörelse. Annars stannar starten före bygget. Utan flaggan visas provdockan |
| `--film <mapp>` | Lägger in den filmade dockan som *Standarddealern på film*. Hon delar vid *Filmbordet*, Provbolagets fjärde spelbord, och finns i studions scen under *Film*. Mappen gör du själv, se [Filma dockan](#filma-dockan). Går bara ihop med `--med-spel`. En mapp som inte är hel stannar starten före bygget |
| `--port <nr>` | Adressen får den porten, och resten de fyra närmast efter, se tabellen nedan. Högst 65531. Databasen väljer själv. Utan den tas lediga portar från 4440 |
| `--paket <mapp>` | Låter dealerworkern läsa rörelserna ur det uppackade rörelsepaketet, samma mapp som provsidan tar. Då går *Gör klara rörelserna* på steg 2 att prova. Mappen ska ligga utanför repot, och finns den inte stannar starten före bygget. Utan flaggan blir svaret *Gick inte*, med skälet |

| Port | Utan `--port` | Med `--port N` |
|---|---|---|
| Adressen för allt | 4440–4444 | N |
| Webben | 4445–4449 | N+1 |
| Studion | 4450–4454 | N+2 |
| Spelservern | 4455–4459 | N+3 |
| Realtidskanalen | 4460–4464 | N+4 |

| Adress | Då händer |
|---|---|
| `/` och `/visning` | Som på webben |
| `/lobby` | Lobbyn, utan konto: välj spelbolag och spelbord |
| `/provbolaget` | Provbolagets egen lobby. Inget annat bolag syns |
| `/provbolaget/blackjack/kvallsbordet` | Spelbordet, för en inloggad spelare hos Provbolaget eller Scout. Finns med `--med-spel` |
| `/provbolaget/blackjack/dealerbordet` | Spelbordet där dealern delar ut i 3D, se [Spela vid Dealerbordet](#spela-vid-dealerbordet). Finns med `--med-spel` |
| `/provbolaget/blackjack/filmbordet` | Samma spel med dealern på film, se [Spela vid Filmbordet](#spela-vid-filmbordet). Finns bara med `--film` |
| `/api/halsa` | Säger `klar: true` |
| `/logga-in` | Samma formulär för alla konton. Den som redan är inloggad går vidare: logga ut innan du provar det andra kontot |
| `/logga-in/registrera?bolag=provbolaget` | Skapa ett spelarkonto hos Provbolaget. Utan `bolag` gäller kontot hos alla spelbolag. *Skapa konto* i lobbyerna leder hit |
| `/logga-in/roll` | Scouts konto väljer *Chef* eller *Utvecklare* |
| `/logga-in/glomt` | *Glömt lösenordet?* på inloggningen leder hit, se [Glömt lösenordet](#glömt-lösenordet) |
| `/chef` | Översikten med menyn. Utan inloggning kommer man till `/logga-in` och sedan tillbaka |
| `/chef/bolag` | De riktiga bolagen: läge, öppna spel och veckans resultat. Tryck på ett för dess spel, resultat och scener |
| `/studio` | Studions första sida, bara för den som är utvecklare: *Skapa dealer*, *Studion* och de tre senast sparade scenerna med *Fortsätt*. Webben skickar vidare till studions egen process |
| `/studio/1-input` | Personerna: *Ny person* med ett påhittat namn, *Läs texten* och *Samtycket är lämnat*. Texten är ett utkast, så kortet står kvar på *Samtycke saknas*. *Radera allt om personen* tar bort personen, inom omkring 15 sekunder. *Ta emot en docka* tar en färdig docka och leder till steg 2. Svara *Nej* på om en verklig person syns, för ingen person blir klar medan texten är ett utkast. *Ny filmdealer* längst ned sparar en dealer utan klipp, och *Visa i Grå studio* visar den i listan |
| `/studio/4-gra-studio` | Den grå studion: bordet i 3D, med bakgrund, bord, sko och slask att välja, och under *Film* de filmdealrar som är skapade på steg 1. Valen står i adressen. *Spela en hel hand* låter dockan dela en hand till slutet. Under *Visa mer* väljer du hand, stegar, läser vad dockan gjorde, trycker på ett kort och läser vad som saknas |
| `/studio/5-lagg-ut` | *Lägg ut* för scenen som du sparade i steg 4: välj bolag, läs vad som händer och tryck. Scenen visas i 3D, och en bild av den tas vid trycket: den syns på kortet i *Dina scener*, i lobbyn och i *Nytt spel*. Kvittot leder till Scouts lobby. Kräver `--med-spel`, annars säger sidan att dealern inte är inlagd. Ett rum som inte är inlagt är också en brist |
| `/studio/bibliotek/scener` | *Dina scener*: de sparade scenerna med bild, namn och läge. *Öppna* går till steg 4, och *Lägg undan* flyttar kortet till *Undanlagda*. Med `--med-spel` finns utlagda scener |
| `/studio/bibliotek/dealrar` | *Dina dealrar*: ett kort per dealer med bild, namn, slag och läge. *Ta ur listan* och *Ta tillbaka*, och *Radera dealern*, som är låst så länge en utlagd scen har dealern. Med `--med-spel` är Standarddealern låst av Dealerbordets scen, och *Provdealer på film* går att radera. Den har inga filer. En dealer med filer får en rad under *Raderas*, som står kvar: städningen väntar minst ett dygn |
| `/studio/3-rorelser/tagningsplan` | Tagningsplanen: tagningar, direktiv, sekunder och pris. *Provdealer på film* finns med `--med-spel`. Inget går att köpa |
| `/studio/3-rorelser/tagning` | Ladda upp en tagning: välj *Provdealer på film*, som finns med `--med-spel`, och släpp en MP4 eller MOV. Kräver FFmpeg på datorn. Den läses inom omkring 15 sekunder, och sedan syns längd, takt och remsan med strecken: flytta dem, *Spela skarven*, och *Radera tagningen* under *Mer*. Med `--med-spel` ligger redan en tagning där: en ritad figur mot grönt, utan kort. *Gör klippen* gör tre av dess fyra delar till klipp, och den fjärde säger att rörelsen till kortet inte är färdig |
| `/studio/2-docka` | Dockorna som är mottagna på steg 1. Den man väljer står stilla bakom bordet, och under den syns hur kontrollen gick, inom omkring 15 sekunder. Känns händerna inte igen väljer man handstorlek där. Sedan spelas rörelseprovet i tre närbilder, med påhittade rörelser. Sätt tre bockar och tryck *Godkänn dealern*, som också börjar göra rörelserna klara. Kortet *Rörelserna* säger hur många som är klara. *Gör klara rörelserna* räknar ut dem med förlopp och *Avbryt*, och sedan finns *Gör om*. Det kräver `--paket` och `--med-spel`, som lägger in listan |
| `/studio/3-rorelser` | Kartan över klippen: rundan, given som plats gånger kort, och hålen. Tryck på en ruta och läs klippkortet. *Spela* och *Spela med grannarna* visar rörelserna med dockan. Med `--med-spel` går klippen att godkänna och välja, och *Kort 1 till plats 2* har två nya hos dockan. De har ingen fil att spela: är ett av dem förval eller variant säger *Lägg ut* att en rörelse inte är gjord för dockan än. Välj bort dem först. Med `--egen-docka` finns *Provdocka på kartan* att välja överst: på *Kort 1 till plats 2* öppnar *Gör klar* rutan *Beställ ett klipp*, och på ett hål, till exempel *Vänta vid skon* under *Redo* och *Allt*, öppnar *Beställ* samma ruta, som säger varför inget går. För Scouts docka säger rutan att hon inte får nya rörelser |
| `/lokala-filer/bord.glb` och `/lokala-filer/rum/<id>` | Filerna till den grå studion. Allt annat därunder ger 404 |
| `/lokala-filer/docka/docka.glb` och `/lokala-filer/docka/<rörelsens namn>` | Dockan och hennes rörelser till kartan, till exempel `ge-kort.p2.h1.k3.A2.3-A2.3`. Ett namn som inte finns ger 404 |
| `/lokala-filer/docka/figur.glb` och `/lokala-filer/docka/<rörelsens namn>.spar` | Det som *Justera* räknar ur: dockan som figurmodellen läser, och rörelsen som spår. Bara för provdockan. Studion får namnen på rörelserna i `DOCKSPAR`, och på de andra säger *Justera* *Kommer*. Med `--docka` är listan tom |
| `/lokala-filer/publikt/…` | Dealerns, rörelsernas och bordets filer till *Dealerbordet*, med samma sökväg som i det publika lagret, och filmdealerns filmer, också klippen som dealerworkern gör. Webben får vägen i `FILVAG` och studion i `FILMFILER` |
| `/lokala-filer/lager/…` | Studions fillager. Bara för en signerad adress eller nyckeln, annars 403 |
| `/spelbolag` | Bolagets konto väljer Provbolaget eller Scout. Ett konto utan bolag får *Du har inte tillgång* |
| `/spelbolag/provbolaget` | Provbolagets spel och lobbyadressen med *Kopiera*, bara för den som är med i bolaget. Ett annat bolag och ett som inte finns ger samma *Du har inte tillgång* |
| `/chef/bolag/provbolaget/spel/kvallsbordet/kortleken` och `/spelbolag/provbolaget/spel/kvallsbordet/kortleken` | *Kontrollera kortleken*. Visar en kortlek när någon har spelat en hand. *Kontrollera* kommer först när kortleken är slut, efter 312 kort: låt `medspelaren.ts` gå, se [Spela en hand](#spela-en-hand). Den stannar efter tio minuter, när bordets anslutning förnyas: starta den igen |
| `/shared-room/halsa` | Säger `lever: true`: realtidskanalen är igång |
| `/shared-room/<bord>` | Bordets ramar över en WebSocket, `ws://localhost:<port>`, för en inloggad spelare hos bordets bolag |
| `/api/shared-room/<bord>/command` | `POST`. Webben signerar och skickar vidare till spelservern, som svarar |
| `/historik` och `/profil` | Spelarens rundor och saldo, och namn och språk. Utan inloggning kommer man till `/logga-in` och sedan tillbaka |

| Konto | Är | Når |
|---|---|---|
| `scout-prov` | Scout, med chefens och utvecklarens vy | `/logga-in/roll`, `/chef` och `/studio` |
| `bolag-prov@provbolaget.test` | Administratör i två bolag: Scouts eget och Provbolaget, med adressen `provbolaget` | `/spelbolag` och båda bolagens sidor |

**Så startar en ny leverans allt:**

| Hur | Skriv |
|---|---|
| För hand och till skärmbilder | `node prov/klick/start.ts --med-spel --port 4720`, sedan `http://localhost:4720`. Spelserverns hälsa är `http://127.0.0.1:4723/halsa` och ska säga `klar: true` |
| I ett prov | `startaAllt({ medSpel: true })` ur `start.ts` ger `adress`, `konton`, `databas`, `spelserver.adress`, `kanal.port`, `breven` och `stang()`. Bara i de sju filerna som redan startar allt: lägg ett fall i en av dem, se [Provet av hela webben](#provet-av-hela-webben) |

- **Öppna alltid `localhost`,** aldrig `127.0.0.1`: spelservern, kanalen och webben prövar att ursprunget är exakt den utskrivna adressen.
- **Bordets id och en anslutning i ett prov:** `bordetFor`, `anslut` och `handslag` i `startat/sidan/spelet.ts`. Borden finns bara med `--med-spel` eller efter `laggUtSpelen`.
- **Lösenorden** är nya vid varje start, skrivs ut en gång och sparas ingenstans.
- **Bolagets konto går genom de vanliga dörrarna,** i `startprogram/konton.ts`: Scouts konto loggar in, skapar bolaget och bjuder in, och lösenordet väljs med länken ur brevet. Breven stannar i minnet, för programmet har ingen mejltjänst. Ett konto eller ett bolag till skapas på samma sätt, aldrig med egen SQL. Undantaget är provet, som lägger in fyra konton och ett bolag i sin egen databas med `startprogram/matris.ts`: *chief* och *developer* går inte att bjuda in än.
- **Bygget delas** av alla som startar ur samma arbetskopia, i `startprogram/bygget.ts`. En bygger i taget. Den som kommer medan det pågår väntar, och är koden densamma används bygget som det är. Måste det byggas om medan ett annat startprogram kör det gamla säger starten nej: stäng det andra först. Dödas ett startprogram släpper datorn låset. På Mac är låset en fil bland de tillfälliga filerna: blir den kvar säger starten vad filen heter, och tar aldrig bort den själv. Dödas ett startprogram medan det bygger lever byggets egna processer kvar en stund utan lås: vänta tills de är klara innan nästa start. `npm run bygg` går förbi låset, så kör det inte samtidigt.
- **Tio fel lösenord** på ett konto stänger det i en kvart. Starta om, så är räkningen borta.
- **Aldrig molnet:** databasen ligger alltid på den egna datorn. Programmet läser ingen adress ur miljön och nekar varje annan värd. Webben och studion ärver inte heller något, och en lokal miljöfil kan inte koppla in en annan spelserver eller studio.
- **Inget mejl:** webben får `MEJL_NYCKEL`, nyckelns gamla namn `RESEND_API_KEY` och `MEJL_AVSANDARE` som tom text, så att en lokal miljöfil aldrig kan skicka ett riktigt mejl. Länken till ett nytt lösenord går i stället till startprogrammets process, i `startprogram/brevladan.ts`.
- **Öppna på telefon går inte:** inloggningens kakor kräver https eller `localhost`.
- **Studion har en egen databasadress,** för rollen `studio`, och vet webbens adress men aldrig webbens databas eller hemligheten till spelservern. Webben vet bara var studion ligger. `startprogram/webben.test.ts` prövar det.
- **Spelservern** är `tjanster/spelserver/start.ts`, oförändrad, som egen process och med rollen `spelserver`. `startprogram/stoppa.ts` laddas före den och gör en bruten kanal till `SIGTERM`, eftersom Windows inte har någon utifrån. Dess logg visas inte, bara varför den inte startade. Den tar porten först när den har prövat databasen och sig själv. Hinner ett annat program före provas nästa port, och med `--port` faller starten. Klar är den bara när den egna processen svarar: hälsan är öppen, så `startaSpelservern` prövar också sin signatur.
- **Realtidskanalen** går i startprogrammets egen process, genom dörren `skapaRealtidskanal`.
- **Webben, spelservern och kanalen får samma fyra värden,** ur `ingressmiljo` i `startprogram/spelservern.ts`: läget `lokalt`, de två adresserna och en hemlighet som är ny vid varje start och aldrig skrivs ut. Ge aldrig spelservern eller kanalen `NODE_ENV=production`: då nekas läget.
- **Dealerworkern** startas sist, som rollen `dealerworker`, med den lokala filklienten, studions fillager och en egen tillfällig arbetsmapp. Den har nio jobbkoder, `radera-person`, `las-tagning`, `kapa-tagning`, `ta-emot-docka`, `tvatta-bild`, `latta-varianter`, `kopa-vyer`, `kopa-yta` och `baka-rorelser`, och tar inga andra jobb. De två köpen har ingen koppling till någon tjänst, så inget köps. `las-tagning` och `kapa-tagning` kräver FFmpeg på datorn, och `baka-rorelser` mappen i `--paket`: bara dealerworkern får veta var den ligger, i `DEALERWORKER_RORELSEPAKET`. När kön är tom vilar den upp till 15 sekunder, så ett nytt jobb kan dröja så länge. Dess logg visas inte, bara ett fel.
- Webben, studion, spelservern, dealerworkern och databasen är egna processer. Dör en av dem stängs allt med slutkod 1. Dödas startprogrammet städar de efter sig själva. Undantaget är dealerworkern: dess mapp, med certifikatet, ligger då kvar bland datorns tillfälliga filer. Dödas databasens process står klustret kvar tills nästa start, som tar bort det.
- Databasen startas som en fil, `prov/databas/starta.ts`. Importera den aldrig, och lägg aldrig till `@scout/prov-databas` i `package.json`: då flyttas alla prov härifrån till databaskörningen, som saknar Chrome.
- Webben och studion körs med Nexts anrop för en egen server, inte `next start`. Det tror att besökaren skrev in dess egen port, och då svarar webben 403 bakom fördelaren. Processen står i `startprogram/ytan.ts` och är lika för båda.

**Filerna till den grå studion, kartan och Dealerbordet** lämnas ut av `startprogram/filerna.ts`, framför fördelaren. Studion får adresserna i `BORDSFIL`, `RUMSBILDER` och `DOCKFILER`, och i `DOCKSPAR` vilka rörelser som har ett spår. Webben vet inget om dem. Webben får bara `FILVAG`, vägen till det publika lagrets filer.

- **`bord.glb`** görs med `latt-bord.ts`, se Bordets fil.
- **Rummens bilder** ligger i mappen med samma namn som i `RUMMEN` i `@scout/innehall-bakgrunder/rummen`. Alla ska finnas, och en bild med ett annat avtryck stoppar starten.
- **Rörelsens namn** är handlingen, målet och ankarna, räknat ur filens huvud av `rorelsenamn.ts`. Filen får heta vad som helst. Studion räknar samma namn ur kartan, och `dockmappen.test.ts` faller när de två skiljer sig. Har två filer samma namn gäller den första.
- **Provdockan** kan vila, gå till och från skon och ge kort 1 till 7 till hand 1 och till sig själv. Resten ger 404, och kartan säger att rörelsen saknas. Hennes hand går alltid till samma ställe, men kortet landar på sin plats. En rörelse görs först när den hämtas.
- **Det publika lagrets filer** läggs till med `laggTillPublika` när *Dealerbordet* läggs ut, alltså medan servern redan går. De är egna kopior med lagrets sökvägar: kartan läser dem aldrig, och bordet läser aldrig kartans.
- **Allt annat läses före bygget** och ligger i minnet. Starta om med `--utan-bygge` när en fil är ny.
- **Inget filnamn läses ur en adress,** och en adress svarar bara på GET.
- Kopiera aldrig in filerna i repot. Provbordet och provrummen görs i kod vid varje start, och varje provrum har sin egen färg.

**Studions fillager** svarar framför fördelaren, i `startprogram/fillagret.ts`, och sparar i en egen tillfällig mapp genom `skapaLokalKlient` i `grund/filer`. Protokollet står överst i `ytor/studio/lager.ts`. Filerna försvinner när allt stängs, också kopiorna som studion har visat: de ligger i dess egen mapp. Dödas startprogrammet ligger fillagrets mapp kvar bland datorns tillfälliga filer, som `scout-fillager-…`: ta bort den för hand.

| Inställning till studion | Värde |
|---|---|
| `FILLAGER` | Adressen och `/lokala-filer/lager` |
| `FILLAGER_NYCKEL` | Ny vid varje start, och skrivs aldrig ut |
| `PERSONFILER_OPPNA` | Tom. `ja` bara när den som startar själv har satt den till exakt `ja` i sitt terminalfönster, och då säger utskriften det |

- **Utan `ja` nekar studion varje fil med en verklig person,** också beviset för samtycket. Skriv aldrig in värdet i en fil, och öppna bara mot den egna databasen. Det finns inget förval och ingen flagga.
- **Webbläsaren** får bara lägga upp den fil som adressen är signerad för: rätt sökväg, typ, storlek och tid. En fil skrivs aldrig över, och en avbruten sändning lämnar ingen. Allt annat kräver nyckeln, och nejet är detsamma vare sig filen finns eller inte.
- **Ett klipp som dealerworkern gör** sparas i fillagrets publika del. Det lämnas ut under `/lokala-filer/publikt` utan nyckel, som i molnet, men bara slaget `filmklipp` och bara ur den publika delen. En uppladdad film är privat och ger 404 där.
- **Dealerworkern läser samma fillager,** så att en radering tar bort det som laddades upp i studion. Den stängs före fillagret. Utan studion får den ett eget.
- **Spåren till rörelseprovet** ligger där från starten, och rörelsernas rader i databasen. Jobbet som tar emot en docka bakar provet, och utan dem faller det. Spåren är påhittade, ur `provpaket.ts`. Med `--med-spel` kommer raderna i stället med *Dealerbordet*.

**En ny tjänst** läggs in i `startaAllt()` i `start.ts`: starta den, lägg dess `stang` i `attStanga` och dess port i `portar` under namnet i `services` i `vercel.json`. Reglerna läser fördelaren själv. En regel av ett slag den inte kan stoppar starten. Studion står inte där: den är ett eget projekt, och webben skickar själv `/studio` dit.

## Glömt lösenordet

```
node prov/klick/start.ts --port 4780
```

1. Öppna `http://localhost:4780/logga-in`, tryck *Glömt lösenordet?* och skriv bolagets användarnamn ur utskriften.
2. Länken skrivs ut i startprogrammets fönster. Öppna den: koden försvinner ur adressen.
3. Välj ett lösenord och tryck *Logga in*. Det nya går, det gamla inte. Samma länk igen ger *Länken gäller inte längre*.

- **Länken gäller i 2 timmar och en gång.** En ny ersätter den förra. Ett konto får be om tre på en kvart: starta om, så är räkningen borta.
- **Ett påhittat namn** ger samma besked, men ingen länk. Scouts provkonto har ingen e-postadress och får inte heller någon.
- **Brevlådan** tar bara emot ett meddelande som är exakt `{ typ: 'lokalt-brev', till, adress }`, med en adress på `http://localhost` och vägen `/logga-in/valj-losenord`. Typen står också i `ytor/webb/mejl.ts`: ändra båda.
- **Bara kommandona skriver ut länken,** `start.ts` och `demo.ts`, med `visaBrev`. `startaAllt()` gör det aldrig själv, så ett prov läser `breven` och länken hamnar aldrig i loggen från CI.

## Spela en hand

```
node prov/klick/start.ts --med-spel --port 4780
```

1. Öppna `http://localhost:4780/provbolaget`. Skriv alltid `localhost`, aldrig `127.0.0.1`: där nekas inloggningen och bordet.
2. Välj *Kvällsbordet*, *Spela* och *Skapa konto*, eller logga in som en spelare du redan har skapat. Kontot får 1 000 kronor i låtsaspengar.
3. Tryck på en ruta. Du har 20 sekunder på dig från den första insatsen: tryck på en mark, 50 eller 100 kronor, och sedan på *Redo*.
4. *Ta kort* eller *Stanna* när raden säger *Din tur*. Du har 15 sekunder.
5. Raden säger resultatet med belopp, och saldot överst är ändrat. *Nästa runda* börjar om.
6. *Lämna bordet* och *Till lobbyn*: samma saldo står i huvudet.
7. *Historik* i huvudet: handen står överst med insats, tillbaka och resultat. *Profil* byter namn och språk.

**Med tangentbordet:** Tab till en ruta, en mark eller en knapp och Enter. H tar kort och S stannar när det är din tur och fokus ligger bland knapparna under bordet.

**Med en medspelare**, i ett annat terminalfönster:

```
node prov/klick/medspelaren.ts http://localhost:4780/provbolaget/blackjack/kvallsbordet
```

Medspelaren skapar ett eget konto, tar en ruta, satsar en marker, säger *Redo*, tackar nej till försäkring och stannar. Den spelar en runda i taget tills du stänger med Ctrl+C, och lämnar då sin ruta. En runda tar omkring 20 sekunder.

- **Samma dörrar som en webbläsare:** registreringen, bordets sida, kommandona och kanalen. Uteblir ett svar skickas samma kommando igen med samma `commandId`, så insatsen dras aldrig två gånger.
- **Bara `http://localhost`.** Varje annan adress nekas innan något skickas.
- **I ett prov:** `nyMedspelare(adress)` ger samma steg ett i taget. `redo()` och `stanna()` ger läget med tiderna i `plan`.

## Spela vid Dealerbordet

```
node prov/klick/start.ts --med-spel --docka <mapp med den lätta dockan och de bakade filerna> --filer <mapp med bord.glb>
```

1. Starta med raden ovan. Utan mapparna syns den grå provdockan vid provbordet, och utskriften säger det.
2. Öppna adressen efter *Dealerbordet, med dealern* i utskriften, skapa ett spelarkonto hos Provbolaget och gå till `/provbolaget/blackjack/dealerbordet`.
3. Ta en ruta, satsa och tryck *Redo*. Hon delar ut korten i samma ordning som de hamnar på bordet.
4. Ladda om mitt i given. Rätt kort ligger direkt, och hon fortsätter därifrån.
5. Spela klart. Saldot stämmer med *Historik*.

- **Byt bakgrund och bord under *Mer*,** när som helst. Bilden byts direkt och valet ligger kvar efter en omladdning. Listan är det som finns i Provbolagets scener: startscenen, de två ur `egna-scener.ts` och de två rummen ur `rumsscener.ts`. `--bilder` ger de riktiga rummen.
- **Kvällsbordet och Nattbordet är platta,** och har därför inget val av bakgrund och bord. Deras scen har filer som inte finns på någon dator.
- **Saknas eller stoppas en fil** blir bordet platt resten av besöket, och går att spela vid som vanligt. Dealern avgör aldrig något.
- **Mappen prövas före bygget,** med samma `lasDockfiler` som dealerworkerns kommando `startinnehall.ts` sedan använder: en fil som saknas eller hör till en annan docka stoppar starten med en mening. Dockan godkänns av den som startar, och allt försvinner vid Ctrl+C.
- **Kortet landar när summan ändras.** Ges ett kort i samma stund som dealerns vända kort visas ligger det upp till en sekund före.
- **Provdockan** ger korten till rätt plats, men hennes hand går samma väg varje gång. Hennes händer vilar över hennes egna kort: läs dem i scenens övre vänstra hörn. Det vända kortet byts utan hennes hand, också med den riktiga dealern.

## Spela vid Filmbordet

Filma dockan och starta med `--film`, se [Filma dockan](#filma-dockan). Öppna adressen efter *Filmbordet, med dealern på film*, skapa ett konto hos Provbolaget och ta en av rutorna för plats 1 till 4, räknat från skon.

1. Det första kortet till platsen delas på film. De andra har ingen film och läggs direkt, på sin tid.
2. Ladda om mitt i given. Det som är givet ligger, och knapparna kommer när servern säger det, aldrig när filmen är klar.
3. Gör om det i telefonens bredd, 390 punkter.
4. Byt dealer på spelet: *Ändra* på Provbolagets sida, och *Standarddealern*. Handen spelas klart med filmen, och nästa runda delar dockan. **Gör det här sist.** Filmen går inte att välja tillbaka förrän du startar om.

- **Startprogrammet går runt två regler,** i `startprogram/filmbordet.ts` och bara i sin egen databas. En filmdealer blir aldrig `ready` av sig själv än, och `provaScen` nekar varje filmscen. Överallt annars går en filmscen inte att lägga ut. Bolaget kan därför byta dealer på *Filmbordet*, men inte ändra gränsen eller språket och behålla filmen.
- **Saknas, hänger eller är en film trasig** läggs kortet ändå. Servern avgör allt.

## Filma dockan

```
node prov/klick/filma-dockan.ts --ut <ny mapp utanför repot> [--docka <mapp>] [--filer <mapp med bord.glb>] [--grafikkort]
node prov/klick/start.ts --med-spel --film <samma mapp> [--docka <samma mapp>] [--filer <samma mapp>]
```

1. Den första raden filmar dockan i en enda tagning och kapar den till fyra klipp: kort 1 till plats 1 till 4. Den skriver ut hur långt den har kommit, och till sist tiden och storleken. Ingen port används, och inget hämtas från nätet.
2. Den andra raden startar allt med filmen inlagd och godkänd.
3. Öppna *Filmbordet*, vars adress skrivs ut, och [spela en hand](#spela-vid-filmbordet). I studion finns hon också: logga in som utvecklare, öppna `/studio/4-gra-studio` och välj *Standarddealern på film* under *Film*.

- **Samma docka i båda raderna.** Utan `--docka` gäller provdockan i båda. Filmen visar den docka som filmades, och Dealerbordet den i `--docka`. Följer filmen rörelser som inte finns längre stannar starten med en mening: filma om.
- **`--grafikkort`** ritar med datorns grafikkort. Utan den räknar processorn bilden, och då blir den lika varje gång.
- **Mappen skrivs hel eller inte alls.** Ctrl+C avbryter och städar, och en film som redan låg där är orörd. Vad mappen innehåller står i `tjanster/dealerworker/LAS-MIG.md`.
- **Scenen med filmen går inte att lägga ut i ett spel än,** utom av startprogrammet vid *Filmbordet*. Studions *Lägg ut* säger nej till den. I studion väljer man filmdealern, inte scenen.
- *Provdealer på film* är något annat: en påhittad filmdealer utan klipp, till tagningsplanen.

## Se ett påhittat jobb

```
node prov/klick/startprogram/dealerworker.ts
```

Startar databasen och dealerworkern med `tjanster/dealerworker/prov/pahittad.ts`, köar ett jobb som bara skriver en liten fil och stänger allt. Webben byggs inte. Det här syns, en rad JSON för varje:

| Rad | Betyder |
|---|---|
| `startad` | Miljön, rollen, schemat och klockan är prövade |
| `jobb_hamtat` | Jobbet är taget ur kön |
| `mapp_oppnad` | Jobbet har en egen tom mapp, och databasen vet om den |
| `jobb_klart` | Resultatet är sparat |
| `mapp_tom` | Mappen är tömd och läst tillbaka, och databasen har fått svaret |
| `stoppad` | Processen är på väg att sluta |
| `stadning_klar` | Dygnets städning är gjord, och `antal` är filerna som togs bort. Kommer när kön är tom, så den kan utebli |

## Se provsidan

```
node prov/klick/provsida.ts
```

Adressen skrivs ut, oftast `http://127.0.0.1:4410`. Stäng med Ctrl+C.

| Flagga | Gör |
|---|---|
| `--telefon` | Sidan går också att öppna från en telefon i samma nät |
| `--filer <mapp>` | Visar bordets riktiga fil, `bord.glb` i mappen |
| `--paket <mapp>` | Scenen Paketfilmen visar rörelsepaketets riktiga filmer |
| `--gammal <mapp>` | Scenen Gammalt och nytt visar riktiga filmer. Kräver också `--paket` |
| `--port <nr>` | En bestämd port. Välj en annan än 4410 till 4419, som proven tar själva |
| `--docka <mapp>` | Scenen Dealern visar den riktiga dockan och hennes bakade rörelser |

## Bordets fil

Bordets 3D-fil ligger aldrig i Git. Den skrivs av ett kommando till en mapp utanför repot, ur casinos färdiga bord:

```
node tjanster/dealerworker/jobb/latt-bord.ts <casinos standardbord_live.glb> <mapp utanför repot>
node prov/klick/provsida.ts --filer <samma mapp>
```

Sidan lämnar ut den på den fasta adressen `/bord.glb`. Inget annat i mappen går att nå. Filen läses varje gång, så ladda om sidan när den är gjord på nytt. Utan filen visas provbordet på samma adress, och sidan säger det.

## Scenen Bordet

- Valen kommer ur `BORDEN` i `@scout/innehall-bord/filtar` och `FASTA` i `@scout/innehall-bakgrunder/fasta`. En ny post där syns på sidan och prövas av sig själv.
- Ett val med `egenFarg` i `sida/lista.ts` tar också en färg, skriven som `#1a7f4b`. I adressen skrivs `#` som `%23`.
- En yta som är smalare än 600 punkter ritas på nivån *telefon*, annars *dator*.
- Bordet står still: det har en ruta, och `punkt()` ger ett fel. Proven når också `bytBord`, `bytBakgrund`, `vidPlatser` och `visaPose`. Uppspelarens `punkt` heter `skarmpunkt` här.

## Scenen Korten

- Samma bord, filt och bakgrund som Bordet, och samma uppstart: `sida/korten.ts` bygger på `sida/bordet.ts`.
- *Kort* väljer hur många som ligger ute, och *Visa* om de ligger, vänds eller samlas in. Alla val går att blanda.
- Scenen vet inget om tid. `korten.ts` räknar rutorna, 60 i sekunden, och lägger hela bilden med `lagg` när rutan är ny.
- `stall(ruta)` stannar rörelsen och ger alltid samma bild. Den som har valt mindre rörelse på sin enhet ser ruta 0.
- Proven lägger egna kort med `lagg`. Det stannar också rörelsen.
- Dealerns andra kort har inget motiv förrän det börjar vändas, som i spelet.

## Scenen Paketfilmen

En hel runda med en spelare på plats 2 och dealern, från vilan tillbaka till vilan. Dealern och kortet i handen är filmade, korten som ligger på bordet är våra.

```
node prov/klick/provsida.ts --paket <mapp med uppackat paket> --filer <mapp med bord.glb> --port 4520
```

Öppna `http://127.0.0.1:4520/?scen=paketfilmen`. Bakgrunden är Studio tills man väljer en annan.

- **Utan `--paket`** spelas samma runda med ritade bilder, och sidan säger det. Så körs scenen i proven och i CI. Utan `--filer` visas provbordet.
- **Filmens bakgrund** väljer sättet. *Grön film* är paketets. *Film med mask* visar samma runda med en mask under bilden, och den är alltid ritad, också med `--paket`.
- **Filmens egna saker:** kortet i handen är vitt tills vårt kort tar över, och skon och slasken har tunna streck i kanten. Sidan säger det.
- **Insamlingen:** filmerna visar inga kort där, så våra följer handen längs hållpunkterna i `sida/rundan.ts`. De är inställda för ögat för plats 2. Byts filmerna: titta på insamlingen igen.
- **Rätt paket:** mappen måste ha just det paket som listan i `innehall/rorelser/paket` är gjord ur. Annars startar inte sidan, och felet säger det.
- **Adressen** är `/film/`, de tolv första tecknen i filmens avtryck och `.mp4`. Bara filmer i listan lämnas ut, och bara när innehållet stämmer med avtrycket. Inget fel säger var en fil ligger.
- **Med `--telefon`** når alla i samma nät också filmerna. Använd det bara i ett eget nät.
- **Paketet kopieras aldrig in i repot,** och varken filnamn eller id:n ur det skrivs i kod, prov eller kvitton.

Det gröna i filmerna mäts i Chrome, i den första bilden av en film ur varje mapp och kategori:

```
node prov/klick/mat-gront.ts --paket <mapp med uppackat paket> --port 4520
```

Den skriver nivån, avvikelsen från den första filmen och om det gröna ryms i toleransen, aldrig vilken film det var. Den kräver paketet och körs därför bara på en egen dator, aldrig i CI. Slutkod 1 betyder att något är utanför.

## Scenen Gammalt och nytt

Samma giv två gånger: ur en äldre kopia av games till vänster och ur rörelsepaketet till höger. I telefonens bredd ligger de över varandra. Båda sidor visar alltid samma ruta.

```
node prov/klick/provsida.ts --paket <mapp med uppackat paket> --gammal <mapp med äldre games> --port 4520
```

Öppna `http://127.0.0.1:4520/?scen=jamfor`. Spåren läses in i bakgrunden från starten, oftast på under en minut. Så länge står sidan på *Laddar*.

Titta på fem saker:

1. Greppet när kortet är i luften.
2. Tummen när kortet landar.
3. Om kortet ligger rakt och på sin plats när det landar: ruta 38 för *Plats 2, kort 1* och ruta 34 för *Dealerns kort 3*.
4. Handens väg hem för *Dealerns kort 3*.
5. Bordets och skons utseende.

- **Avståndet** går från den närmaste fingertoppen, på någon av händerna, till kortets yta. Det räknas ur spåret, aldrig ur bilden. Punkten sitter mitt i fingret, så några millimeter betyder att de rör vid varandra. När kortet har landat mäts det mot kortet där det ligger.
- **När handen släpper** syns inget kort: filmerna slutar visa det i rutan efter landningen. Ramen ritas i landningens läge och ligger därför alltid still. Om kortet rör sig när handen släpper går alltså inte att se här.
- **Dockans fingrar** anpassas efter spåret när filmen görs. Ett glapp som syns men inte mäts kommer därifrån.
- **Samma ruta:** draget ur skon och given börjar samtidigt på båda sidor. Är ett led kortare på en sida väntar den i sin sista ruta. Skiljer takten räknas rutan om i tid.
- **Samma skala:** de gamla filmerna är tagna längre ifrån. Varje sida har sin egen kamera, och lika många centimeter av bordet syns på båda.
- **Samma giv** hittas utan namn ur mapparna: klippen går mellan samma ställningar, och kortet landar inom en millimeter från samma kortplats. Finns ingen sådan giv säger felet i terminalen det.
- **Den gamla mappen** måste ha färdiga filmer, spår och registret som pekar ut dem. En kopia med bara kod nekas vid starten. Ingen kod i mappen körs.
- **Filmerna** svarar på samma adress som paketets, bara när de står i registret och har rätt avtryck. Givarna svarar på `/giv/`, kortets id och `.json`, bara för valen i `sida/lista.ts`.
- **Utan båda mapparna** visas en giv som är byggd i kod, med ritade bilder, och sidan säger det. Så körs scenen i proven och i CI.
- **En giv till** är en rad i `sida/lista.ts`, med kortets id. Dealerns kort 2 går inte att välja, eftersom det saknar eget drag.
- **Med `--telefon`** når alla i samma nät också de gamla filmerna.

## Scenen Dealern

Den neutrala dealern står i vila vid bordet. Välj en rörelse i listan och tryck på *Spela*. *Pausa* stannar, och *En ruta bak* och *En ruta fram* stegar. *Dator*, *Telefon* och *Enkel* är länkar som de andra valen.

```
node prov/klick/provsida.ts --docka <mapp med den lätta dockan och de bakade filerna> --filer <mapp med bord.glb> --port 4530
```

Öppna `http://127.0.0.1:4530/?scen=dealern`. Mappen skrivs av `innehall/dockor/prova-docka.ts`, se `innehall/dockor/LAS-MIG.md`.

Titta på:

1. Går handen mjukt till filten i dealerns kort 3 till 7?
2. Går en hand någonsin ner i bordet?
3. Håller fingrarna i kortet, eller svävar det?
4. Syns ett hopp mellan två rörelser, eller in i vilan?
5. Byter kortet läge när det landar?

- **Listan** görs ur filernas huvud: hela kort i tre delar (dra, ge, hem), hela kort i ett svep, dealerns kort med draget, och sist vägarna hem. En kedja finns bara när ankarna möts, med samma namn och version. En del som börjar eller slutar med kortet i handen står bara för sig när den saknas i de längre raderna.
- **Utan `--docka`** visas provdockan med *Ge ett kort* delad i tre, och sidan säger det. Så körs scenen i proven och i CI. `provbakning.ts` lägger om kortets väg så att det landar på plats 4.
- **Mappen** ska ha precis en 3D-fil och hur många `.bakad` som helst. Den läses en gång vid starten, så starta om sidan när en fil är gjord på nytt.
- **En trasig fil** stoppar inget. Den finns inte i listan, och sidan säger hur många som inte gick att läsa. En rörelse som inte har kommit på 15 s räknas också som trasig: kortet läggs ändå, och nästa *Spela* hämtar den igen.
- **Det senaste trycket gäller.** *Pausa*, ett steg eller en annan rad medan en rörelse hämtas gör att den inte börjar.
- **Vilan** är slutet på den första rörelse som går att läsa och som slutar i vilan. Går ingen att läsa syns bara bordet tills en rörelse spelas, och sidan säger det.
- **Första raden** räknas i förväg medan sidan laddar, så att *Spela* svarar genast. Ett avbrott mitt i en rörelse räknar en ny övergång.
- **Adresserna** är `/dealer/docka.glb` och `/dealer/<löpnummer>.bakad`. Bara nummer ur listan svarar. Inget filnamn, ingen sökväg och ingen nyckel syns på sidan, i en adress eller i ett fel.
- **Med `--telefon`** når alla i samma nät också dockan. Använd det bara i ett eget nät.
- Filerna ur mappen läggs aldrig i Git.
- **Skon** finns inte på bordet än, så ett draget kort syns först under handen vid relingen.
- **Känt hack:** i dealerns kort 1 och 3 till 7 sträcks fingrarna och handen lyfts 6 till 14 mm på en tredjedels ruta, strax innan kortet landar. Det ligger i de bakade filerna.

De tre lägena och handens höjd över filten mäts med datorns grafikkort. Slutkod 1 betyder att en hand går under filten, eller att en rad inte gick att spela:

```
node prov/klick/mat-dealern.ts --docka <mapp med den lätta dockan och de bakade filerna> --filer <mapp med bord.glb> --port 4531
```

## Scenen En hand

En hel hand genom de riktiga reglerna, från första kortet till insamlingen. Välj en av de tolv händerna och tryck på *Spela*. *Utan klipp* spelar samma hand där varje kort glider själv till sin plats.

```
node prov/klick/provsida.ts --docka <mapp med den lätta dockan och de bakade filerna> --filer <mapp med bord.glb> --port 4840
```

Öppna `http://127.0.0.1:4840/?scen=handen`. Under bilden står varje moment och hur det löstes:

| Ord | Betyder |
|---|---|
| `klipp` | Förvalets rörelse |
| `variant` | En annan rörelse på samma väg |
| `kast` | Ingen rörelse finns eller hinner: kortet glider ur skon till sin plats |
| `direkt` | Inget kort att kasta, eller för lite tid: bordet ändras utan rörelse |

- **Händerna** ligger i `spel/blackjack/spelbord/provhand.ts` och stannar på servern. Sidan hämtar ett steg i taget på `/hand/<id>/<steg>.json`, så det dolda kortet finns inte i webbläsaren före vändningen.
- **Rörelserna** är de i `--docka` som har en handling ur `kontrakt/handlingar.ts` och går mellan kända ankare. Den första på en väg är förvalet, och de andra kommer ibland. Vilka studion har valt vet sidan inte.
- **En fil som hänger eller är trasig** stoppar inget. Efter 2 s spelas planen utan den, kortet kastas och raden säger *för rörelsen kom inte fram*. Nästa hand hämtar den igen.
- **På en långsam dator** går rörelsen långsammare än planen, och handen väntar så länge dealern rör sig. Kommer inga bilder alls, som i en dold flik, läggs korten direkt och handen går vidare.
- **Utan `--docka`** har provdockan bara film för kort 1 till plats 4. Allt annat är kast eller direkt.
- **Efter avräkningen** ligger korten kvar i 3 s, så att det vända kortet syns före insamlingen.

## Kör proven

| Kommando | Kör |
|---|---|
| `node verktyg/prov.ts` | Allt utom `prov/klick/startat`. Varken webbläsare eller startad webb behövs |
| `node verktyg/prov.ts prov/klick` | Hela paketet, också `startat/`. Kräver Chrome och FFmpeg på datorn |
| `node verktyg/prov.ts prov/klick/startat` | Webbläsarproven, filmproven, och de sju filerna som startar allt: `start.test.ts`, `spelaren.test.ts`, `spelarens-rundor.test.ts`, `studion.test.ts`, `gra-studion.test.ts`, `dealern.test.ts` och `egna-filer.test.ts` |
| `node verktyg/prov.ts prov/klick/startat/studion/gra-studion.test.ts` | Bara den filen. Flera provfiler efter varandra går också |
| `node verktyg/prov.ts prov/klick/startat/film` | Bara filmproven. Kräver FFmpeg och Chrome på datorn |

Saknas Chrome faller webbläsarproven. De hoppas aldrig över.

Saknas FFmpeg eller Chrome hoppas proven som behöver det över, med skälet *FFmpeg finns inte på datorn* eller *Chrome finns inte på datorn*, och kommandot slutar ändå med ett fel. I CI hoppas de aldrig över.

`npm run kontroll` kör inte `startat/`. Har du ändrat något som syns på provsidan eller i startprogrammet: kör också `node verktyg/prov.ts prov/klick`.

## Provet av hela webben

Sju filer startar allt, `sidan/start.test.ts`, `sidan/spelaren.test.ts`, `sidan/spelarens-rundor.test.ts`, `studion/studion.test.ts`, `studion/gra-studion.test.ts`, `studion/dealern.test.ts` och `studion/egna-filer.test.ts` i `startat/`, var och en en gång och med en enda Chrome. De tål att köras samtidigt: bygget delas, och de har var sina portar, databas och mappar.

| Fil | Prövar | Portar |
|---|---|---|
| `start.test.ts` | Hälsan, inloggningen, varje sida mot sju konton, bolagets och chefens sidor, samma bygge utan databas, och stängningen | De vanliga, från 4440 |
| `studion.test.ts` | Studion: de fem stegen, personerna och en ny filmdealer på steg 1, dubbel textstorlek, utloggningen på ett steg, valen på dockans klipp i steg 3 och 4, och samma bygge utan studion eller dess databas | 4540–4564, fem i taget. De två sista fallen startar också en webb på de vanliga |
| `gra-studion.test.ts` | Den grå studion, steg 4: valen, ett nekat konto, ett kort som klickas, en hel hand med dockan, att spara en scen och lägga ut den, steg 5, och *Dina dealrar* | 4565–4589, fem i taget |
| `dealern.test.ts` | Dealern i studion: en egen docka från steg 1 till steg 2, handstorleken, kortet *Rörelserna*, rörelseprovet och *Godkänn dealern*, kartan, *Justera* och tagningarna på steg 3, tagningsplanen, och en hel hand med en filmdealer på steg 4, med valet och granskningen av hennes klipp | 4615–4639, fem i taget |
| `egna-filer.test.ts` | Egna filer i den grå studion, steg 4: egna filmklipp, *Prova egen docka* och *Prova eget bord*. Sist ett klipp som beställs från kartan i steg 3 | 4640–4664, fem i taget |
| `spelaren.test.ts` | Spelarens väg: lobbyn, registreringen och vem som når bordet. Sedan det vid bordet som inte kräver en spelad runda: sidoinsatsen, *Mer*, *Ångra*, dealern och valet av bakgrund och bord. En hel hand vid *Filmbordet*. Och stängningen | 4490–4514, fem i taget |
| `spelarens-rundor.test.ts` | Rundorna som spelas på riktig klocka, och det som räknas ur dem: en annans runda, en hel hand, historiken, profilen och bolagets rapport | 4590–4614, fem i taget |

- **Ett nytt fall för studion** om egna filer i den grå studion, som bara väljs och aldrig laddas upp, läggs i `egna-filer.test.ts`. Andra läggs i den av `studion.test.ts`, `gra-studion.test.ts` och `dealern.test.ts` vars jobb har mest luft, också när det börjar i chefens sidor. Luften står i [tabellen](#uppmätt-tid-för-studion). Är det nästan jämnt går ämnet före: den grå studion, eller dockan, rörelserna och filmen. Det som fallet kräver av fallen före står i nästa punkt. Ett för chefen eller bolaget läggs i `start.test.ts`, och ett för spelaren, lobbyn eller bordet i `spelaren.test.ts`. Spelar fallet en runda vid Kvällsbordet, eller läser det spelade händer, läggs det sist i `spelarens-rundor.test.ts`. Handen vid *Filmbordet* ligger i `spelaren.test.ts`: den kräver *Dealerbordet*, och där finns det mer tid. I `start.test.ts` och `spelaren.test.ts` läggs det före det sista fallet, som stänger.
- **Ordningen i `studion.test.ts`:** de fem stegen, personerna, raderingen och filmdealern bygger på varandra. Ett fall som lägger till en person eller en dealer ska ligga efter dem. Valen på klippen lägger in startinnehållet, och ligger efter alla som inte ska ha det. De två sista startar en webb till och står kvar sist. I `gra-studion.test.ts` hör de två första fallen ihop: det andra fortsätter i det förstas fönster, för fliken minns valen. Att lägga ut en scen ligger efter de andra, för det lägger in startinnehållet och öppnar ett spel hos Scout. Handen med dockan ligger före: den läser att dockans dealer inte är inlagd än. *Dina dealrar* ligger sist: det kräver det spelet, och lägger in och raderar en egen filmdealer.
- **Ordningen i `dealern.test.ts`:** där finns ingen person, och uppladdningen och fallet där en docka tas emot kräver det. Uppladdningen lämnar *Provdocka B* efter sig, och fallet om rörelserna sin lista. Fallet som godkänner en docka kräver båda. Kartans tre fall ligger först, före den första dealern. Tagningsplanen, tagningarna och klippen ur en tagning lägger själva in filmdealern de behöver. Handen med film lägger in en till och ligger sist.
- **Ordningen i `egna-filer.test.ts`:** de tre första fallen räknar med att ingen dealer är inlagd. Beställningen från kartan ligger sist, för den lägger in startinnehållet. Den hör inte till egna filer: fallet ryms inte i `klick-studion-1`, och `klick-studion-4` har mest luft.
- **Ordningen i `spelarens-rundor.test.ts`:** historiken och rapporten läser händerna som fallen före har spelat, så de fyra stannar i samma fil. Ett fall som spelar vid ett annat spelbord ändrar rapporten.
- **Det som alla sju behöver** ligger i `startat/sidan/allt.ts`: `startaProvet` startar och ger kontona, poolen, `skicka`, `oppna`, `kakaFor` och fönstren.
- **Spelen läggs ut en gång i varje fil,** med `laggUtSpelen`: i `start.test.ts` i det första fallet av bolagets sidor, i `spelaren.test.ts` i det fjärde av lobbyn, efter de två fallen som kräver att lobbyn är tom, och i `spelarens-rundor.test.ts` före det första fallet.
- **Tar en av filerna mer än 3 minuter i CI:** dela en gång till. En ny fil behöver egna portar, och får aldrig hamna i samma jobb som en av de andra. Provet i `verktyg/ci.test.ts` faller annars.

- **Varje sida och rutt mot sju konton:** ingen, spelare, bolag, bolag utan medlemskap, `chief`, `developer` och `admin`. En byggd rad i `sidor.ts`, i `ytor/webb` eller `ytor/studio`, och en `rutt.ts` bredvid en `route.ts` i `ytor/webb` kommer med av sig själva. Det väntade räknas ur skyddet i raden, i `startprogram/matris.ts`. En ny platshållare, som `[bolag]`, behöver ett exempel i `EXEMPEL` där.
- **En skrivande rutt** får en tom kropp. Släpps kontot in blir svaret 422 och ingenting ändras.
- **Ett nytt fönster** öppnas med `fonster()` eller `iChrome()`, i samma Chrome men med egna kakor. En Chrome till tar flera sekunder.
- **Lösenorden** fylls i med `fyllHemligt`. Playwright skriver annars ut det ifyllda när något går fel.
- **Konsolen ska vara tom.** `utanSidbytet` i `webblasare.ts` räknar bara bort hämtningar som avbryts och Chromes egen fråga efter `/favicon.ico`. Den frågan kan komma när Next byter ikonens länk strax efter adressen, oftast på en långsam dator. Därför kräver provet av varje sida att den har en ikon som svarar.
- **Utan databasens adress,** och utan studion, startas samma bygge en gång till, med `oppnaWebben` ur `start.ts`. Utan `spelserver` i dess databas startas varken spelservern eller kanalen. Utan studion säger *Utvecklare* att den kommer, som i produktionen innan studion finns där.
- **Registreringen** prövas mot den riktiga databasen: sex samtidiga anrop med samma namn, samma begäran en gång till, upptagna namn och stängda bolag. Varje fall räknar allt som kan ha sparats, med `raknaAllt` och `lasSparad` i `registreringen.ts`. En ny spelare har alltid exakt en rad i bokföringen: startkrediten.
- **Ett bolag som provet stänger** är alltid `ANNAT_BOLAG`, som inget annat prov är med i, och det öppnas igen i `finally`.
- **Den grå studion** prövas för sig, med hjälpen i `startat/sidan/gra-studio.ts`, som spelarens och bolagets steg också använder. Bordet ritas av processorn och tar omkring 12 sekunder per sidladdning, så lägg ett nytt påstående i en sida som redan är öppen.
- **Att klicka ett kort i den grå studion** prövas med `startat/studion/klicka-kort.ts`, i ett fall på omkring tio sekunder i `gra-studion.test.ts`: kort 1 till plats 1, 4 och 7 med bara tangentbordet, inget av dockan hämtat före trycket, en rörelse på hand 2 som ger 404, hand 4 med sina rutor, och 390 och 320 punkter. Det väntar på `data-varv` och läser `data-spelade` och bilden i samma anrop, aldrig på en tid. Nivån är *Enkel*, och 3D-koden hålls tills den är vald, så att scenen bara byggs en gång. Bildernas klocka går fyra gånger fortare, så fallet säger inget om dockans fart. Konsolen läses före steget med 404.
- **En hel hand i den grå studion** prövas med `startat/studion/hel-hand.ts`, i samma öppna sida direkt efter stegen ovan, på omkring fem sekunder: den kortaste handen med *Stega* och *Nästa steg* till slutet, korten i bilden och ett tomt bord efteråt, utfallet, att fokus och den öppna raden under *Rundan* är kvar, meningen om att klippen inte går att välja när dockans dealer inte är inlagd, och 390 och 320 punkter. Det väntar på `data-hand`, `data-steg` och `data-kort` och läser dem och bilden i samma anrop, aldrig på en tid. Provdockan har bara en del av rörelserna, så konsolen har 404 för resten och inget annat. Vad som händer utan rörelser, docka eller server prövas i `ytor/studio`, och vem som får fråga rutten i `uppladdningen.test.ts`.
- **En hel hand med en filmdealer** prövas med `startat/studion/film-hand.ts`, i ett eget fall i `dealern.test.ts`, på omkring 15 sekunder och i 390 punkter. I samma fall som ovan hade flödet tagit över 30 sekunder på en lastad dator. Sidan öppnas på *Enkel* med `oppnaEnkel` ur `klicka-kort.ts`, och handen är den i `hel-hand.ts`: en dealer med ett enda klipp som inte går att spela, handen ändå klar med rätt kort och utfall, varje fil hämtad en gång, och ett byte av dealer mitt i handen. När handen är klar görs klippet till variant under *Rundan*, och varken handen eller raden börjar om. Sist underkänns klippet på kartan, under *Mer*, och godkänns igen, med `provaFilmklippet` ur `valen-pa-kartan.ts`. Det väntar på `data-hand`, `data-steg` och `data-klipplage`, aldrig på en tid. Fallet lämnar en filmdealer efter sig, med klippet som variant.
- **Uppladdningen av en egen docka** prövas genom Chrome, webben och studion i ett fall, från rutan på steg 1: filen, frågan, slutanropet, och hämtningen med och utan rätten. Det bevisar att värden skrivs om rätt på vägen.
- **En färdig docka** prövas med `startat/studion/ta-emot.ts`, i två fall i `dealern.test.ts`. Det första: en trasig fil med sin mening, en grön med bara tangentbordet och dubbelt Enter, dockan stilla på steg 2, en omladdning, två länkar som inte stämmer, och 320 och 390 punkter. Det andra, `provaHandstorlek`: en docka vars händer ligger mellan profilerna, jobbets svar skrivs i databasen, den närmaste storleken är vald, och valet når servern. De väntar på `data-docka`, aldrig på jobbet, för dealerworkern kan vila i 15 sekunder. Dockorna görs i kod av provdockan. Jobbet prövas i dealerworkern, och rutterna i `uppladdningen.test.ts`.
- **Rörelserna på steg 2** prövas med `startat/studion/rorelserna.ts`, i fallet efter handstorlekens: ett förlopp som går från 1 till 2 av 3, *Avbryt*, hur många som blev klara, också efter en omladdning, och två tryck på *Försök igen*, med bara tangentbordet och i 1280 och 390 punkter. Det tar omkring 10 sekunder, för sidans väntan mellan frågorna om jobbet går fyra gånger fortare just där. Listan med tre rörelser och dockan läggs in av `provlistan.ts`. Listan har samma id som den riktiga, så inget fall i filen får lägga in startinnehållet. Provet spelar arbetaren: jobbet köas och hämtas i samma transaktion, så dealerworkern tar det aldrig. Jobbet efter *Försök igen* kan den ta, så stegen säger inget om hur det går. Fallet lämnar listan, dockan och det jobbet efter sig. Jobbet prövas i dealerworkern, och rutten i `uppladdningen.test.ts`.
- **Rörelseprovet och *Godkänn dealern*** prövas med `startat/studion/rorelseprovet.ts`, i fallet efter det: dockan öppnas ur listan, provet syns, de tre bockarna, *Godkänn dealern* och *Spela provet* med bara tangentbordet, omladdning och 390 punkter. Minskad rörelse är på, så provet vilar till trycket: att rita tre närbilder utan grafikkort under tiden fördubblade tiden. Den första bocken och godkännandet trycks två gånger medan frågan hålls, och inget får stå som sparat innan servern har svarat. Stegen läser `data-docka` och `data-prov` och väntar aldrig tills rörelserna har spelats. Dockan togs emot långt tidigare i filen, så fallet väntar inte på dealerworkern. Det kräver provlistan från fallet före, för godkännandet ska byta *Gör klara rörelserna* mot jobbet. Hur jobbet går prövas inte: filerna till rörelserna saknas, så det slutar som *Gick inte*. Vem som får bocka och godkänna, och att en bock bara gäller filerna som visades, prövas i `uppladdningen.test.ts`, och de andra lägena i `ytor/studio`.
- **Riggens rad** läggs in vid varje start, av `startprogram/riggen.ts`. Utan den går ingen docka att ta emot.
- **Rörelseprovets rader** läggs in före provdockans rörelser, och samma rad med ett annat handbyte nekas. Därför är handbytet i `startprogram/rorelseprovet.ts` provdockans. `provpaket.test.ts` faller när de två skiljer sig.
- **Personerna på steg 1** prövas med `startat/studion/personerna.ts`, i ett fall på omkring 4 sekunder: dubbelklick, texten, samtycket, omladdning och 320 punkter. Fallet ska ligga efter det som går igenom stegen, för det kräver att ingen person finns.
- **Raderingen av en person** prövas med `startat/studion/raderingen.ts`, i fallet efter: rutan och dubbelklick på *Radera för gott*, fel namn på ett annat kort medan det väntar, omladdning, 320 punkter och *Raderad*. Personerna gör den själv. Fallet tar omkring 4 sekunder, och upp till 20 när dealerworkern hinner vila. Vad som raderas, och vem som får, prövas i `uppladdningen.test.ts` och i dealerworkern.
- **En ny filmdealer** prövas med `startat/studion/filmdealern.ts`, i fallet efter raderingen, på omkring 8 sekunder: med bara tangentbordet från steg 1 till listan i steg 4, ett tomt namn, dubbelt Enter, omladdning, 320 och 390 punkter. Stegen väntar på text och val, aldrig på scenen i steg 4. Fallet lämnar en filmdealer efter sig. Vem som får spara, och vad som sparas, prövas i `uppladdningen.test.ts`.
- **Justera på steg 3** prövas med `startat/studion/justera.ts`, med bara tangentbordet. Det väntar på `data-justera` och på texten, aldrig på att en rörelse spelas klart, och räknar att bara `GET` har gått och ingen fråga till en rutt.
- **Kartan på steg 3** prövas med `startat/studion/kartan.ts`, i ett fall under tio sekunder. Det väntar på attributen `data-stadium`, `data-ruta` och `data-vald`, aldrig på en tid, och nämner inget antal ur listan. Vad kartan räknar prövas i `ytor/studio`.
- **Att spela på kartan** prövas med `startat/studion/spela-pa-kartan.ts`, i ett fall under tio sekunder direkt efter kartans: inget hämtas före trycket, ett klipp och sedan tre i följd, en rörelse som ger 404, och 320 punkter. Det väntar på `data-varv` och läser `data-spelade` i samma stund, aldrig på en tid: utan grafikkort går en rörelse flera gånger långsammare. Bildernas klocka går fyra gånger fortare i just det fallet, och det säger därför inget om dockans fart. Konsolen läses före steget med 404.
- **Att spara en scen** prövas med `startat/studion/scenerna.ts`, i ett fall av `gra-studion.test.ts`: med tangentbordet från steg 4 till *Dina scener* och tillbaka, omladdningen, *Ångra*, *Lägg undan*, krocken i två flikar och 390 punkter. Stegen håller inne 3D-koden och väntar bara på text och val. Fallet lämnar en sparad scen efter sig. Vem som får spara, och vad som sparas, prövas i `scenrutterna.test.ts` bredvid.
- **Att lägga ut en scen** prövas med `startat/studion/lagg-ut.ts`, i fallet näst sist i `gra-studion.test.ts`: med bara tangentbordet från steg 4 till Scouts lobby, ett bolag till, dubbelt Enter, kvittot, 390 och 320 punkter, och scenens bild på spelets kort i lobbyn. Startinnehållet med provdockan läggs in under inloggningen. 3D-koden hålls inne i steg 4 och släpps i steg 5, där stegen väntar på `data-scen` före trycket. Resten väntar på text och val. Fallet lämnar en utlagd scen och ett öppet spel hos Scout efter sig, så ett fall som kräver en tom lobby ska ligga före. Vem som får lägga ut, och vad som skrivs, prövas i `scenrutterna.test.ts`.
- **Dina dealrar** prövas med `startat/studion/biblioteket.ts`, i det sista fallet av `gra-studion.test.ts`: med bara tangentbordet från menyn till listan, rutan för Standarddealern med låst knapp och spelets och scenens namn, *Ta ur listan* och *Ta tillbaka*, raderingen av filmdealern ur `film-hand.ts` med dubbelt Enter, *Raderas* också efter en omladdning, samma tryck i en andra flik, och 390 och 320 punkter. Stegen väntar på text och fokus. Vem som får, och vad som raderas, prövas i `uppladdningen.test.ts`.
- **Valen på klippen** prövas med `startat/studion/valen-pa-kartan.ts`, i två fall av `studion.test.ts` före flyttens och de två sista, på omkring 14 och 15 sekunder. I ett fall hade flödet tagit över 30 sekunder på en lastad dator. Det första är kartan, `provaValen`, och det andra Rundan, `provaRundansVal`, som läser valen som det första lämnar. Startinnehållet med provdockan läggs in under inloggningen, med `laggInProvdockan` ur `lagg-ut.ts`. Med bara tangentbordet: en av dockans rörelser godkänns utan att få en *Ångra*, ett tryck utan nät lämnar sidan kvar, ett nytt förval gör listans till variant, *Välj bort* och *Ångra*. Sedan samma val under *Rundan* i steg 4. Ett byte där läser om sidan: handen och raden står kvar, och rutan i *Korten* följer valet. Kartan i 390 och 320 punkter och Rundan i 390. Sist i det första fallet öppnas ett hål i 320 punkter, *Vänta vid skon* under *Allt*: texten i *Så här gör dealern* står kvar när sidan laddas om mitt i den, och sparas när fältet lämnas. Stegen väntar på `data-klipplage` och `data-hand`, aldrig på en tid. Dockans två nya klipp kommer ur `startprogram/provklipp.ts`. Vem som får spara prövas i `klippvalen.test.ts`.
- **Flytten av ett klipp** prövas med `startat/studion/flytten.ts`, i fallet efter de två om valen i `studion.test.ts`, och läser klippen som de lämnar. Provklippet passar bara på ett enda annat kort, vägen hem för samma kort, som står i ett annat stadium: med musen lyfts klippet, släpps på ett kort där det inte passar, släpps efter Escape och läggs på kortet i raden som följer med, med fingret en gång till genom Chromes egna pekhändelser, och i 390 punkter med bara tangentbordet genom *Flytta till …*. Efter varje flytt tar *Ångra* tillbaka den. Stegen väntar på `data-vald`, `data-klipplage` och texten, aldrig på en tid, och räknar att sex begäranden har gått till rutten och ingen mer. Vad som lyser och vad ett släpp ger prövas i `ytor/studio`.
- **Ett klipp som beställs från kartan** prövas med `startat/studion/bestall-pa-kartan.ts`, i det sista fallet av `egna-filer.test.ts`. Dockan får rörelserna ur startinnehållets lista, som läggs in under inloggningen med `laggInProvdockan` ur `lagg-ut.ts`. Provet lägger in kartdockan med `laggInKartdockan` ur `startprogram/kartdocka.ts`: en egen docka med allt i listan färdigt utom *Kort 1 till plats 2*, och ett direktiv på kortet. Med bara tangentbordet: *Gör klar* öppnar rutan, ifylld med dealern, kortet och direktivet, två Enter ger en fråga, en beställning och ett jobb, klippet står som *Klippet görs* och fokus är kvar på kortet. Provet spelar arbetaren: svaret till sidan hålls tills jobbet är taget, så dealerworkern hinner aldrig göra något som syns, och sedan skrivs raden som jobbet hade skrivit. Sist öppnas hålet *Vänta vid skon*: provet skriver först på kortet och trycker *Beställ* direkt, med sparningen hållen tills rutan har visat det skrivna. Rutan säger att rörelsen saknas, och Escape lämnar tillbaka fokus. Rutan och klippet i 390 och 1280 punkter. Stegen väntar på `data-bestall`, `data-ofardig` och text, aldrig på en tid, och sidans väntan mellan frågorna om jobbet går fyra gånger fortare, som i `rorelserna.ts`. Fallet lämnar dockan, beställningen och ett klart jobb. Rutterna prövas i `uppladdningen.test.ts`, och rutans lägen i `ytor/studio`.
- **Studions rutter för filer** prövas i `startat/studion/uppladdningen.test.ts`: rutternas egna filer mot en riktig databas och fillagret, utan webb och Chrome. Där står grinden för filer med en person, samtycket, slutanropet och vem som får hämta. Också tagningarnas fyra rutter: en ny tagning, strecken, klippen och raderingen. Stegen för klippen står i `startat/studion/klipprutten.ts`. Stegen för en egen docka, beviset och knytningen står i `startat/studion/mottagningen.ts`, och de för rutten som gör rörelserna klara i `startat/studion/gor-klara.ts`. Stegen för de två rutterna som planerar och beställer ett klipp står i `startat/studion/bestallningen.ts`: kontona, två tryck och två flikar, avbrottet mellan filen och beställningen, grinden och personens ja, ett kort som spelet inte har, en nyckel vars jobb inte gick, ett raderat klipp, och att ett klipp som görs inte går att välja. De fallen går att köra om och i vilken ordning som helst efter att listan är inlagd. *Räkna fram* lämnar en giv till plats 4 i provlistan och spår i lagret: ett fall i filen räknar aldrig med hur många rörelser listan har. Stegen för bockarna och godkännandet av en docka står i `startat/studion/granskningen.ts`. Dealerns läge och radering har sina steg i `startat/studion/dealrarutterna.ts`, och fallen ligger sist i filen. En ny rutt för filer prövas där, med ett avtryck av tabellerna före och efter varje nej. De är inte med i provet av varje rutt mot sju konton, som bara läser webbens.
- **Studions rutter för klippvalen och granskningen av ett filmklipp** prövas i `startat/studion/klippvalen.test.ts`, på samma sätt: vem som får spara, de fem slagen, omförsöket, varje nej och kropparna med fel form. Och vem som får granska, och svaret när någon annan hann före.
- **Studions tagningsplan** prövas i `startat/studion/tagningsplanen.test.ts`, på samma sätt: vem som ser den, rätt dealers klipp och direktiv, och samma svar för ett okänt id, en docka och en pensionerad dealer.
- **Ladda upp en tagning** prövas med `startat/studion/tagningen.ts`, i ett fall på omkring 8 sekunder efter tagningsplanens: med bara tangentbordet från steg 3, en trasig film som stoppas innan något skickas, en film som laddas upp och köas med svaren på skärmen, en avbruten läsning som provet lägger in och *Försök igen*, en tagning som provet lägger in, remsan, och 1280 och 390 punkter. Dealerworkern tar jobbet när den vaknar, ibland mitt i stegen, och då faller det, för filmen har inga bilder. Stegen kräver därför aldrig att jobbet står i kö. Jobbet prövas i `startat/film` och i dealerworkern, och rutten i `uppladdningen.test.ts`.
- **Att flytta ett streck och radera tagningen** prövas med `startat/studion/strecken.ts`, i fallet efter uppladdningens, på omkring 19 sekunder: ett rött hopp som blir grönt efter två steg, *Spela skarven*, webbläsarens fråga när ett flyttat streck inte är sparat, sparat och omladdat, nejet med klippets namn, och raderingen, med bara tangentbordet och i 1280 och 390 punkter. Provet gör filmen i Chrome och lämnar själv ut den: varje ruta bär sitt nummer i bilden, så att provet ser att det är rätt ruta som visas. Klippet läggs in direkt i databasen. Nejet skriver en rad i konsolen, 409, och bara just den får stå där. Regeln för rutan och hoppet prövas i `ytor/studio`, och rutterna i `uppladdningen.test.ts`.
- **Klippen ur en tagning** prövas med `startat/studion/klippen-ur-tagningen.ts`, i fallet efter streckens, på omkring 8 sekunder och med bara tangentbordet: *Gör klippen* köar ett jobb, klippet syns som nytt på kartan, *Spela* säger att filmen inte går att visa, och *Gör om* leder tillbaka till strecken, i 1280 och 390 punkter. Ingen FFmpeg behövs: provet lägger in tagningen och ett färdigt klipp. Dealerworkern tar jobbet när den vaknar och då faller det, för filmen finns inte i lagret. Stegen kräver därför aldrig ett läge. Jobbet prövas i `startat/film/kapa-tagning.test.ts`, och rutten i `uppladdningen.test.ts`.
- **Studions övriga steg** klickas igenom i dator- och telefonbredd. Får ett steg en knapp eller ett fält som gör något: ta bort steget ur kravet i `provaSidan`, och pröva knappen.
- **Dubbel textstorlek och tvingade färger** prövas på studions sidor och `/chef`. Skärmbilder tagna med Playwright visar inte tvingade färger rätt: läs de uträknade färgerna i stället.
- **Bolagets och chefens sidor** prövas med `startat/sidan/bolagen.ts`. `provaSidan` där kräver att sidan bara har de knappar och fält som provet räknar upp. Får en sida en knapp eller ett fält till: lägg till det i listan, och pröva den. Scenen som chefen tar bort läggs in direkt i databasen, för ingen sida i webben ger ett bolag en scen.
- **Nytt spel** prövas med `startat/sidan/nytt-spel.ts`, i ett fall under tio sekunder som ligger efter bolagets team: med bara tangentbordet från *Era spel* till *Publicera*, och sedan beskedet, kortet hos bolaget och kortet i lobbyn. Provbolaget har ett spel mer efteråt.
- **Ändra spel, Pausa och Öppna** prövas med `startat/sidan/andra-spel.ts`, i fallet efter *Nytt spel* och på spelet därifrån: nytt namn och ny gräns på samma adress, frågan före pausen, lobbyn och bordet utan konto i varje läge, och *Öppna* med tangentbordet. Spelet heter *Lördagsspelet* och är öppet efteråt. Vad pausen gör med en runda prövas i `prov/hand`.
- **Driftraden och Kontrollera kortleken** prövas med `startat/sidan/kortleken.ts`, i fallet efter *Ändra spel*, på under tio sekunder. Provet lägger in två kortlekar i Kvällsbordet direkt i databasen, utan att någon spelar: en som används nu, och en som är slut med ett trasigt bevis. Svaret ska vara *Kortleken stämmer inte*, från den riktiga spelservern. Kvällsbordet har dem kvar efteråt, och en kortlek går aldrig att ta bort. Vem som når bordet prövas i `bolagsgrans.test.ts`, och en spelserver som är borta eller äldre i `ytor/webb/delar/prov/spelservern.test.ts`.
- **Chefens sida Konton** prövas med `startat/sidan/konton.ts`, i ett kort fall före stängningen: sökningen, startkrediten, *Spärra*, *Öppna* och *Personal*, i 390 och 1280 punkter. Spelaren är `spelare-prov`, som har ett fast id (`SPELAREN` i `startprogram/matris.ts`). Lämna kontot öppet.
- **Chefens kontroll** prövas med `startat/sidan/kontrollen.ts`: pausa, öppna och ta bort ett spel, stänga och öppna bolaget, byta dess namn, och journalen. Fallet ligger sist av dem som använder Provbolaget, för det tar bort Nattbordet för gott och ger bolaget ett nytt namn. Lägg nya fall som behöver båda spelen före det. Att ta bort ett bolag prövas i `bolagsskrivning.test.ts`.
- **Glömt lösenordet** prövas med `startat/sidan/glomt.ts`, i fallet före stängningen, på omkring nio sekunder: hela vägen med bara tangentbordet, återvägen till lobbyn, koden borta ur adressen och aldrig med i en begäran, två tryck och två samtidiga val som ger ett byte, samma svar för ett känt och ett okänt namn till taket, och sessionerna. Det väntar på text och på `breven`, aldrig på en tid. Det byter lösenordet på bolagets konto och tar slut på kontots tre begäranden: lägg varje nytt fall som loggar in före det. Länken, koden och lösenorden får aldrig stå i ett fel, så jämför antal.
- **Rutterna som ändrar ett bolag, en spelare eller personalen** prövas för sig i `startat/sidan/bolagsskrivning.test.ts`: rutternas egna filer mot en riktig databas, utan webb och Chrome. Provet jämför ett avtryck av tabellerna före och efter varje nej. En ny sådan rutt får en rad i `VAGAR` och en kropp i `KROPPAR` där. `bolagsgrans.test.ts` gör samma sak med sidornas läsningar, också chefens konton: ett bolag får samma nej för sin egen spelare, en annans och en som inte finns.
- **Spelservern och kanalen** prövas med `startat/sidan/spelet.ts`: utan inloggning, med en spelare hos Provbolaget och med ett annat bolags bord. Jämför aldrig hela hälsan, läs `klar`: den får nya fält. Slutar den vara `klar` efter `laggUtSpelen` är det borden i `startprogram/spelen.ts` som ska rättas.
- **Bordet** prövas med `startat/sidan/bordet.ts` och `medspelaren.ts`, i fall efter `laggUtSpelen` i båda spelarens filer. Bordets rad i `sidor.ts` är därför inte med i det stora provet av varje sida, men prövas med samma `vantadSida`. Medspelarens runda går på riktig klocka, omkring 15 sekunder. Ett kort eller en summa före sin tid fäller alltid. För sent prövas bara som att det kommer. En åskådare tar plats mitt i rundan med tangentbordet, och pekar efteråt på samma punkt gång på gång (`sammaPunkt`) i 1280 och 390 punkter: markerna får inte flytta sig, och ett tryck för mycket på *Ångra* får inte träffa något.
- **En hel hand** prövas med `startat/sidan/handen.ts`: två spelare i samma runda, från inloggningen till lobbyn, en med tryck i 390 punkter och en med bara tangentbordet. Fallet tar omkring 40 sekunder och ska hållas under 45: lägg ett nytt påstående i det, inte en runda till. Skon är lagd, så varje kort och utfall är känt. `styrNatet` bryter nätet på riktigt: utan nät låter Chrome en öppen anslutning stå kvar och vara tyst, så provet bryter den i båda ändar.
- **Lämna bordet** ligger under *Mer*: öppna det först, och ta sedan `iMer(sida, 'Lämna bordet')`. Dialogen stängs när ett nytt insatsfönster öppnar, 4 sekunder efter resultatet, så vänta in fönstret före. Mer finns också för den som bara tittar. Vänta därför på raden med `harLamnat`, aldrig på att knapparna försvinner.
- **Hela spelet** prövas med `startat/sidan/hela-spelet.ts`, i ett fall på 6 till 9 sekunder: sidoinsatserna under *Fler val*, *Rensa*, *Mer* och pausfrågan mot det riktiga bordet, sedan delade händer och försäkring. De två sista är ramar som provet skriver på väg till sidan, för en riktig giv tar minst 14,7 sekunder: de prövar bara hur vyn ser ut och vart fokus går. Reglerna och pengarna prövas i `prov/hand`. Varje vy mäts i 320, 390, 860 och 1280 punkter, med vanlig och dubbel text, och med tvingade färger.
- **Skon läggs** med `laggSko` när medspelaren har satsat och innan den säger *Redo*. Korten står i den ordning de dras.
- **Stängningen** prövas på det egna: fördelaren, webbens, studions och spelserverns process, kanalens port, databasen och mapparna. Räkna aldrig mappar eller portar som andra startprogram på datorn delar.
- **Spelarens egna sidor** prövas med `startat/sidan/spelaren.ts`, med kontot `hand.telefon` som vann i provet av en hel hand. Fallet ska därför ligga efter det provet, i `spelarens-rundor.test.ts`. Lägg ett nytt påstående i stegen, inte ett fall till.
- **Bolagets rapport och chefens översikt** prövas med `startat/sidan/rapporten.ts`, sist i `spelarens-rundor.test.ts`: talen räknas ur `play.settlements` för händerna som filen redan har spelat, och ska stå lika hos bolaget, i översikten och på chefens sida för bolaget. Fallet tar omkring 6 sekunder. Spelar ett nytt fall vid ett annat spelbord eller bolag: ändra `avraknat` där. Vem som når rapporten prövas i `bolagsgrans.test.ts`.
- **Läsningarna bakom Profil och Historik, och rutten som sparar** prövas i `startat/sidan/uppgifterna.test.ts`, mot en databas och utan webb och Chrome. En ny skrivande rutt för spelaren prövas där, med ett avtryck av kontona, spelarna och bokföringen före och efter varje nej.
- **Ångra efter en omladdning** prövas med `startat/sidan/angra.ts`, i ett fall på några sekunder: insats, *Rensa*, ny sida och *Ångra* vid det riktiga bordet, med ett eget konto som sedan lämnar. Tappade svar, en omstart och två spelare prövas i `prov/hand`.
- **Dealern vid bordet** prövas med `startat/sidan/dealern.ts`, i ett fall på omkring 12 sekunder på en dator med mycket annat igång, varav 4–5 är utläggningen av *Dealerbordet*. Utan dealerns fil blir bordet platt (`data-scen="platt"`) och går att spela vid. Efter en omladdning mitt i given har scenens lista (`data-scenkort`) sidans egna kort. Listan är räknad ur planen och säger inte vad som är ritat: titta själv när rörelserna ändras. Dealerns kort och den stora handen ska gå att läsa i 390 och 1280 punkter (`lasbara`). Given är ramar som provet skriver, med minuter mellan korten, så att inget nytt kommer medan provet läser. Vänta på `data-scen`, aldrig på en tid. Att en rörelse aldrig ändrar pengar prövas i `prov/hand`.
- **Valet av bakgrund och bord** prövas med `startat/sidan/utseendet.ts`, i fallet efter dealerns, som lägger ut *Dealerbordet*. Det tar omkring 12 sekunder på en dator med mycket annat igång. Webbläsaren bär ett annat bolags bakgrund från början, och då syns förvalet. Mitt i given byts bakgrunden med fingret och bordet med tangentbordet, och efter en omladdning är båda kvar. Bilden läses ur ytan med `sparaBilden`, aldrig ur en skärmbild: då skriver Chrome ibland ett grafikfel i konsolen. Lägg ett nytt påstående i fallet, inte en omladdning till. Trasiga val och bilder som saknas prövas i klientens och webbens egna prov.
- **Filmdealern vid bordet** prövas med `startat/sidan/filmen.ts`, i fallet före stängningen i `spelaren.test.ts`: en hel riktig hand vid *Filmbordet* i 390 punkter, på riktig klocka. Chrome gör filmen med `MediaRecorder`, bilden överst och masken under, så inget behöver FFmpeg och ingen film ligger i Git. Inspelningen går på riktig klocka: ritar en annan sida samtidigt på processorn, som rummet på startsidan, tar filmen slut för tidigt. Därför lämnas startsidan först, och en film som inte är hel görs om. Kort 1 har film, och filmen till kort 2 finns i databasen men lämnas aldrig ut: bara den får stå i konsolen. Filmen har två egna färger, en som syns i varje ruta och en som kommer först när den har gått en bit. Så går det att se i bilden att den visas, att den spelas, och att den inte spelas om efter omladdningen. Bytet till dockan görs i bolagets egen rutt medan rundan pågår. Lägg ett nytt påstående i fallet, inte en runda till. Det som hänger eller är trasigt prövas i klientens egna prov, och att filmen aldrig ändrar pengar i `prov/hand`.

## Klickjobben i CI

| Jobb | Kör |
|---|---|
| `klick-bordet-1` | `node verktyg/prov.ts prov/klick/startat/bordet --del 1/2` |
| `klick-bordet-2` | `node verktyg/prov.ts prov/klick/startat/bordet --del 2/2` |
| `klick-sidan-1` | `node verktyg/prov.ts prov/klick/startat/sidan --del 1/5` |
| `klick-sidan-2` | `node verktyg/prov.ts prov/klick/startat/sidan --del 2/5` |
| `klick-sidan-3` | `node verktyg/prov.ts prov/klick/startat/sidan --del 3/5` |
| `klick-sidan-4` | `node verktyg/prov.ts prov/klick/startat/sidan --del 4/5` |
| `klick-sidan-5` | `node verktyg/prov.ts prov/klick/startat/sidan --del 5/5` |
| `klick-studion-1` | `node verktyg/prov.ts prov/klick/startat/studion/studion.test.ts` |
| `klick-studion-2` | `node verktyg/prov.ts prov/klick/startat/studion/gra-studion.test.ts prov/klick/startat/studion/klippvalen.test.ts prov/klick/startat/studion/scenrutterna.test.ts prov/klick/startat/studion/tagningsplanen.test.ts prov/klick/startat/studion/uppladdningen.test.ts` |
| `klick-studion-3` | `node verktyg/prov.ts prov/klick/startat/studion/dealern.test.ts` |
| `klick-studion-4` | `node verktyg/prov.ts prov/klick/startat/studion/egna-filer.test.ts` |
| `klick-film` | `node verktyg/prov.ts prov/klick/startat/film` |

Ett klickjobb körs bara när ändringen ligger i något som dess prov når, se *Vad som körs när* i [verktyg](../../verktyg/LAS-MIG.md). Ett överhoppat jobb är alltså inte ett fel, och loggen för jobbet `plan` säger varför ett jobb kördes. Når ett prov kod på ett nytt sätt: skriv hela sökvägen i en sträng, så att planen ser den.

De körs på GitHubs maskin, i den Chrome som redan finns där. `klick-film` installerar FFmpeg ur Ubuntus eget paket, i den version som står i `ci.yml`. Finns inte just den versionen längre blir steget *Installera FFmpeg* rött: byt den då i både `ci.yml` och `verktyg/ci.test.ts`. Vart och ett får ta 5 minuter, och checken `CI` kräver alla som planen har med. `--del 1/n` väljer var n:te fil ur den sorterade listan, så en ny provfil i `bordet/` eller `sidan/` hamnar i ett av jobben av sig själv. De tre filerna i `sidan/` som startar allt står bredvid varandra i listan och hamnar därför aldrig i samma jobb: `spelaren` i `klick-sidan-3`, `spelarens-rundor` i `klick-sidan-4` och `start` i `klick-sidan-5`. `scenlistan.test.ts`, som också är lång, står precis före dem. Lägg ingen ny fil mellan de fyra. En ny fil före dem flyttar alla lika mycket. Studions fyra jobb räknar i stället upp sina filer, för med `--del` hade två av filerna som startar allt kunnat hamna i samma jobb. En ny provfil i `studion/` som inte startar allt skrivs in i `klick-studion-2`, som redan kör flera, på två ställen: `JOBB` i `verktyg/ciplan.ts` och `ci.yml`. Glöms den blir `verktyg/ci.test.ts` rött. Resten av paketet körs i jobbet `kod`. Chrome startas utan sandlåda, eftersom Ubuntu 24.04 kan neka den. Proven öppnar bara våra egna sidor på den egna datorn.

När ett jobb är rött:

1. Sist i loggen står varje rött prov med fil och namn, om körningen hann klart. Kör samma kommando på den egna datorn.
2. Är det grönt där: läs raden med Chromes version i loggen för klickjobbet. Maskinen kan ha en annan Chrome än du, och den har andra teckensnitt och färre processorer. En bild kan då dröja längre än en väntan i ett prov: vänta på bilden, inte på tiden.
3. Tar proven mer än 4 minuter avbryter köraren sig själv och skriver ut filen som hängde och varje rött prov. En fil som inte hann starta står också som röd. Avbröts jobbet ändå av GitHub efter 5 minuter säger loggen varken vilken fil som var långsam eller vilka prov som var röda i filerna efter den: kör då mappen på den egna datorn. Gör sedan proven lättare, eller dela mappen och jobbet. Höj inte taket. Fler filer i samma jobb hjälper inte: maskinen har fyra trådar och kör tre filer åt gången, så den fjärde väntar, och varje start av bordet eller korten tar omkring 12 sekunder av en tråd.

En gräns i ett prov ändras bara med ett uppmätt skäl.

### Uppmätt tid för studion

Budgeten är högst 30 sekunder för ett flöde och 200 för vart och ett av jobben `klick-studion-1` till `klick-studion-4`. `verktyg/ci.test.ts` räknar ihop raderna för varje jobb och blir rött när ett fall i jobbets startfil saknar rad där, när ett flöde är för långt och när summan inte får plats. Dela då filen och jobbet, höj aldrig talen. Budgeten prövas aldrig mot klockan, så en långsam maskin fäller inget. Det som stoppar en körning som hänger är körarens 4 minuter och jobbets 5.

Sekunderna är den längsta tiden i fem gröna körningar i CI den 1 januari 2027: PR 1574, som gav scenerna riktiga bilder, och `main` efter PR 1575, 1573, 1572 och 1569. Där går studion i två jobb: provsteget tog 122 till 162 sekunder i det första och 101 till 144 i det andra. De längsta tiderna kom inte i samma körning, så summan av raderna är högre än en verklig körning.

- **Starten** är provsteget utan fallen: 22 till 33 sekunder i `klick-studion-1` och 33 till 48 i `klick-studion-2`, där fyra filer till går samtidigt. **Hämtningen** är resten av jobbet, 15 till 22 sekunder.
- **`klick-studion-3` är långsammare i CI än raderna säger.** De är mätta i de två filer där fallen låg förut. Med de längsta tiderna ur sex gröna körningar, PR 1596 fyra gånger och `main` efter PR 1597 och 1596, blir summan omkring 177 i stället för 165, alltså 23 i luft. Kartans fall ligger först och öppnar Chrome, och tog 5,6 till 15,2. Räkna med det tills raderna är rättade.
- **Bara mätt på den egna datorn:** *rörelserna görs klara* och *dockan får sina tre bockar* i `klick-studion-3`. Den andra tog 7,5 till 9,7 sekunder. Rätta raderna efter den första körningen i CI.
- **`klick-studion-4` har inte gått i CI än.** Starten är den längsta av sex på en lastad egen dator, 12,6 till 43,7 sekunder. I CI har de andra jobben med en enda startfil tagit 24 till 35. Två av fallen är mätta i CI i filerna där de låg: *en egen docka* i fem gröna körningar, PR 1596 fyra gånger och `main` efter den, 13,6 till 16,5, och *egna filmklipp* i dem och i `main` efter PR 1597, 4,0 till 7,7. Filmklippen ligger nu först och öppnar Chrome. På den egna datorn tog de två i den nya filen 9,6 till 11,4 och 19,2 till 29,9, det sista nära gränsen på 30. *Ett eget bord* är bara mätt på den egna datorn: raden är den längsta av två körningar av hela filen, 17,8 och 20,1 sekunder, och ungefär hälften är handen som delas. Rätta raderna efter den första körningen.
- **Bara mätt en gång:** *steg 5*, sedan bilden kom till. Utan bilden tog det 4,1 till 6,7 sekunder i de fyra andra.
- **Ett flöde har gått över 30 sekunder i CI tre gånger den 1 januari:** *från rollvalet genom studions fem steg* tog 32,5, 49,9 (PR 1566) och 30,7 (`main` efter PR 1570). Vid 49,9 var de andra fallen inte långsammare än vanligt. Raden är den längsta i de fem körningarna ovan, 29,5. Flödet ska delas, och det är inte gjort än.
- **Den grå studion med bara tangentbordet** var ett fall och tog som mest 39,6 sekunder. Det är nu de två första i `klick-studion-2`. Delningen ligger före *Nästa: Lägg ut*.
- **De andra filerna** i `klick-studion-2` går samtidigt och räknas inte, men de gör starten längre där. Den längsta, `scenrutterna.test.ts`, tog 18 till 48 sekunder på en lastad egen dator.
- **Inte mätta i CI än:** de två fallen om valen på klippen i `klick-studion-1`. Talen är de längsta av tre körningar på en lastad egen dator (6,7 till 10,5 och 12,2 till 15,4). Det första fick sedan ett steg till, texten på ett hål, som tog 3,4 sekunder av fallet och är lagt till i raden. Hela fallet tog då 21 till 53 på en fullt lastad dator, och omkring 14 när den var ledigare. Tiden följer lasten, och inget steg väntar på en tidsgräns. Inte heller *en hel hand med en filmdealer* i `klick-studion-3`, sedan valet under *Rundan* och granskningen på kartan kom till: talet är det längsta av två körningar på samma dator (16,3 och 17,0). Utan dem tog fallet som mest 10,8 i CI. Rätta raderna efter första körningen.
- **Inte mätt i CI än:** *ett klipp flyttas* i `klick-studion-1`. Raden är den längsta av tre körningar av hela filen på den egna datorn, 17,2 till 19,7 sekunder. Vid 19,7 var datorn hårt lastad, och fallet före tog 51. Utan inloggningen tog stegen 9,7 till 12,0 i en sida som redan var startad. Rätta raden efter den första körningen i CI.
- **Bara mätt på den egna datorn:** *Gör klar från kartan* i `klick-studion-4`. Raden är den längsta av fyra gröna körningar: 16,3 och 11,4 sekunder i `studion.test.ts`, där fallet låg först, och 8,2 och 9,4 i `egna-filer.test.ts`, där det också lägger in startinnehållet. Rätta raden efter den första körningen i CI.
- **Inte mätt i CI än:** *Dina dealrar* i `klick-studion-2`. Raden är den längsta av sju körningar på den egna datorn, 6,2 till 11,7 sekunder. Två till, på en hårt lastad dator, tog 14,1 och 19,2 och är inte inräknade. Rätta raden efter den första körningen i CI.
- **Inte mätt i CI än:** klippen ur en tagning i `klick-studion-3`. Raden är satt efter den egna datorn: 7,1 sekunder när annat arbete gick samtidigt, och 18,6 när datorn var hårt lastad och fallen bredvid tog dubbelt så lång tid som i CI. Rätta raden efter den första körningen i CI.

**Ett nytt fall om egna filer i den grå studion** läggs i `klick-studion-4`. **Andra nya fall** läggs i det av de tre andra jobben som har mest luft, och i `klick-studion-4` först när de inte ryms där. Räkna om tabellen när du lägger till en rad.

| Jobb | Startfil | Summan av raderna | Luft till 200 |
|---|---|---:|---:|
| `klick-studion-1` | `studion.test.ts` | 185,3 | 15 |
| `klick-studion-2` | `gra-studion.test.ts` | 159,3 | 41 |
| `klick-studion-3` | `dealern.test.ts` | 173,3 | 27 |
| `klick-studion-4` | `egna-filer.test.ts` | 126,3 | 74 |

Fallet får en rad hos sitt jobb, med namnet som det står i provet. Sekunderna står efter namnet i jobbets logg. Kör första gången på den egna datorn och rätta raden efter CI.

#### `klick-studion-1`

| Del | Sekunder |
|---|---:|
| Hämtningen och `npm ci` | 22 |
| Starten med bygget, och stängningen | 33 |
| studions svar har en enda säkerhetsregel, sparas aldrig, och en adress som inte finns ger 404 | 0,5 |
| från rollvalet genom studions fem steg, till chefens sidor och tillbaka, och ut, i dator- och telefonbredd | 29,5 |
| studion ryms med dubbel textstorlek på en telefon, och knapparna syns med tvingade färger | 7,1 |
| utloggad på ett av studions steg: ett vidareskick till inloggningen, och ett tillbaka till steget | 6,7 |
| steg 1: Ny person med dubbelklick ger ett kort, texten går att läsa och säga ja till, och namnet står aldrig i en adress | 3,4 |
| steg 1: rutan säger vad som försvinner, fel namn låser knappen, och efter Radera för gott blir kortet Raderad | 19,3 |
| steg 1: Ny filmdealer med bara tangentbordet ger en dealer, som går att välja under Film i steg 4 | 7,2 |
| steg 3: klippen godkänns, väljs och ångras med bara tangentbordet, och ett tryck utan nät lämnar sidan kvar | 13,9 |
| steg 4: Rundan har samma val som kartan, och ett val där börjar inte om handen | 15,4 |
| steg 3: ett klipp flyttas med musen, med fingret och med bara tangentbordet, och Ångra lägger det tillbaka | 19,7 |
| utan studions adress säger Utvecklare Kommer och är ingen länk, och /studio ger 404 | 3,2 |
| når studion inte sin databas kan den som bara har studion logga ut på felsidan | 4,4 |

#### `klick-studion-2`

| Del | Sekunder |
|---|---:|
| Hämtningen och `npm ci` | 22 |
| Starten med bygget, och stängningen | 48 |
| den grå studion med bara tangentbordet: varje val byter bild och adress, och ett okänt id ger det vanliga | 18,4 |
| valen i den grå studion ligger kvar efter nästa steg och en omladdning, och länken ger ett annat konto samma scen, också på en telefon | 25,0 |
| den grå studion nekar ett konto utan utvecklarens vy, också med val i adressen | 0,7 |
| steg 4: ett kort till plats 1, 4 och 7 med bara tangentbordet, inget hämtas före trycket, en rörelse som saknas stör inte sidan, och en hel hand går klart | 14,9 |
| spara scenen: med bara tangentbordet till Dina scener och tillbaka, Ångra, och krocken i två flikar, också i 390 punkter | 8,2 |
| steg 5: med bara tangentbordet från steg 4 till Scouts lobby, ett bolag till, två tryck ger en utläggning, och scenens bild syns i lobbyn | 10,4 |
| dina dealrar: med bara tangentbordet är den i ett spel låst, en annan tas ur listan, tillbaka och raderas, och två flikar ger samma läge | 11,7 |

#### `klick-studion-3`

| Del | Sekunder |
|---|---:|
| Hämtningen och `npm ci` | 22 |
| Starten med bygget, och stängningen | 33 |
| steg 3: summan är stadiernas, en ruta väljs med bara tangentbordet, ett hål säger varför, och ett bolag ser inget | 4,3 |
| steg 3: det valda klippet och dess grannar spelas med dockan, inget hämtas före trycket, och en rörelse som saknas stör inte kartan | 10,7 |
| steg 3: Justera med bara tangentbordet: handen flyttas, talet säger vad som blev, Ångra och Klar, och inget sparas | 9,4 |
| en egen docka laddas upp genom webben och studion, går att hämta i delar, och nekas utan rätten eller med en person | 3,5 |
| steg 1 och 2: en trasig docka får sin mening, en grön tas emot med bara tangentbordet, och hon står stilla bakom bordet också efter en omladdning | 15,0 |
| steg 1 och 2: känns händerna inte igen är den närmaste handstorleken vald, och valet når servern | 9,1 |
| steg 2: rörelserna görs klara med förlopp, Avbryt säger hur många som blev klara, och två tryck på Försök igen ger ett jobb | 9,8 |
| steg 2: dockan får sina tre bockar med bara tangentbordet, två tryck på Godkänn dealern ger ett godkännande, och det står kvar efter en omladdning | 9,7 |
| tagningsplanen: från studions första sida, byte till filmdealern visar direktiven, och inget går att köpa, också i 390 punkter | 2,7 |
| steg 3: Ladda upp en tagning med bara tangentbordet, en trasig film ger en mening, en som duger köas, och en tagning visar sina bilder och snitt | 7,1 |
| steg 3: ett streck flyttas, skarven spelas och flytten ligger kvar, och tagningen raderas först när inget klipp använder den | 12,0 |
| steg 3: Gör klippen med bara tangentbordet köar ett jobb, det nya klippet syns på kartan och säger om filmen inte går, och Gör om leder tillbaka | 8,0 |
| steg 4: en hel hand med en filmdealer går klart fast filmen inte går att spela, och bordet blir tomt när man byter dealer mitt i den | 17,0 |

#### `klick-studion-4`

| Del | Sekunder |
|---|---:|
| Hämtningen och `npm ci` | 22 |
| Starten med bygget, och stängningen | 43,7 |
| egna filmklipp i den grå studion: Film öppnar rutan, en fil av fel slag får en rad, och Docka tömmer den | 7,7 |
| steg 4: en egen docka provas med bara tangentbordet i 390 punkter: den delar en hel hand, en trasig fil får ett skäl, och inget laddas upp | 16,5 |
| steg 4: ett eget bord provas med bara tangentbordet i 390 punkter: fel höjd får sitt skäl, en hel hand delas på ett som passar, och inget laddas upp | 20,1 |
| steg 3: Gör klar från kartan med bara tangentbordet, två Enter ger ett jobb, och ett hål utan väg säger varför | 16,3 |

### Uppmätt tid för sidan

Sikta på högst 150 sekunder i provsteget. Köraren stannar vid 240, och taket höjs aldrig. Inget prov räknar de här raderna, så räkna själv innan du lägger till ett fall: fallens summa och 55 sekunder för hämtningen, starten med bygget och stängningen, som i tabellen för `klick-studion-1`.

Spelarens två filer var en till och med den 1 januari 2027. Provsteget tog då 206 sekunder i en av körningarna, och jobbet 228.

| Jobb | Provfiler | Fall i startfilen | Fallens summa | Provsteget |
|---|---|---:|---:|---:|
| `klick-sidan-1` | `bolagsgrans`, `provsida`, `uppgifterna` | – | – | 30 |
| `klick-sidan-2` | `bolagsskrivning`, `scenlistan`, `webblasare` | – | – | 119 |
| `klick-sidan-3` | `jamfor`, **`spelaren`** | 23 | 116, före det nyaste | 153, före det nyaste |
| `klick-sidan-4` | `masken`, **`spelarens-rundor`** | 4 | 78 | 107 |
| `klick-sidan-5` | `paketfilmen`, **`start`** | 27 | – | 148 |

De långa fallen hos spelaren:

| Fall | Fil | Sekunder |
|---|---|---:|
| en hel hand på film vid Filmbordet | `spelaren` | 42,7 |
| två spelare och en hel hand | `spelarens-rundor` | 39,9 |
| en runda som en annan spelare spelar | `spelarens-rundor` | 34,4 |
| bakgrunden och bordet byts under Mer | `spelaren` | 14,9 |
| utan dealerns fil är bordet platt | `spelaren` | 10,8 |
| går lobbyn inte att läsa svarar sidan 500 | `spelaren` | 9,3, bara mätt på den egna datorn |
| lobbyn från startsidan till Ditt val | `spelaren` | 6,5 |
| filmens fyra fall i `masken`, som går samtidigt | `masken` | 18,2, 15,1, 9,5 och 4,9 |

- **Mätt i CI:** provsteget i de andra fyra jobben, en gång, i den första körningen efter delningen den 1 januari 2027. De hela jobben tog 49, 143, 124 och 167 sekunder. Fallens tider där är de längsta av den körningen och den förra.
- **`klick-sidan-3`** är det längsta i samma fem körningar som studions rader. Provsteget tog 115 till 153 sekunder och hela jobbet 135 till 170, så det längsta är över siktet. En hel hand på film tog 38,6 till 42,7. Det mesta är given, som går på riktig klocka, så fallet blir inte kortare av att delas.
- **`klick-sidan-5` ligger vid siktet.** Nästa fall i `start.test.ts` ska räknas först, och filen delas som spelarens när den går över.
- **På den egna datorn,** med mycket annat igång, tog `spelaren` 171 sekunder (133 till 220 med Filmbordet) och `spelarens-rundor` 124, med allt.

## Var saker ligger

| Fil eller mapp | Innehåll |
|---|---|
| `kontrakt.ts` | Typerna mellan sidan, scenerna och webbläsarproven |
| `start.ts`, `startprogram/` | Startprogrammet: databasen, webben, studion, spelservern, kanalen, dealerworkern, kontona, spelen och fördelaren framför allt. `ytan.ts` bygger och startar en yta, och `webben.ts` och `studion.ts` säger vad den får veta. `matris.ts` är bara till provet |
| `startprogram/bygget.ts` | Ett bygge i taget, och samma bygge när koden är densamma. Här står också låset |
| `startprogram/filerna.ts` | Bordets fil, rummens bilder och dockan med hennes rörelser till studion, ur mapparna eller gjorda i kod, och det publika lagrets filer till webben |
| `startprogram/fillagret.ts` | Studions fillager: den signerade adressen, nyckeln den tillfälliga mappen, och klippen som lämnas ut under `/lokala-filer/publikt` |
| `startprogram/bilderna.ts` | Scenernas bilder: studion lägger upp dem med samma nyckel, och de lämnas ut med det publika lagrets filer |
| `startprogram/spelservern.ts`, `startprogram/stoppa.ts` | Spelserverns miljö och process, de fyra gemensamma värdena, och det som stoppar processen i ordning |
| `startprogram/kanalen.ts` | Realtidskanalen på 127.0.0.1 |
| `startprogram/klar.ts` | `vantaPaKlar` väntar på en hälsa, och `ledigPort` hittar en port |
| `startprogram/portkrock.ts` | Ett annat program som tar spelserverns port mitt i starten. Bara till proven |
| `startprogram/flaggor.ts` | Flaggorna som har ett värde efter sig. De andra läses i `start.ts` |
| `startprogram/spelen.ts` | `laggUtSpelen` fyller lobbyn med fixturens två bolag och två spelbord hos Provbolaget. Klickprovet och `--med-spel` använder den |
| `startprogram/egna-scener.ts` | `geEgnaScener` ger ett bolag startscenen och två stillbilder till, som går att lägga ut. Körs efter `laggUtSpelen` |
| `startprogram/dealerbordet.ts` | `laggUtDealerbordet`: dockan, den filmade dockan, bordet med 3D-fil, scenen och Provbolagets tredje spelbord. Grafit läggs också in med filen, på startinnehållets id: därifrån tar Lägg ut i studion 3D-filen till varje bord. Körs efter `laggUtSpelen` och en gång per databas |
| `startprogram/filmbordet.ts` | `laggUtFilmbordet`: en låst scen med en filmdealer vid Dealerbordets bord, och ett spelbord med den. Tar vilken filmdealer som helst med en godkänd version, efter namnet. Körs efter `laggUtDealerbordet` och en gång per databas. Här står de två reglerna som startprogrammet går runt. `--film` och klickprovet använder den |
| `startprogram/rumsscener.ts` | `geRumsscener` ger ett bolag två scener med varsitt rum och bord, och med `annat` ett annat bolag en egen bakgrund. Körs efter `laggUtDealerbordet`. Går att köra om. Bara kommandot `start.ts --med-spel` och klickprovet använder den, aldrig `startaAllt`: andra prov räknar Provbolagets scener |
| `startprogram/dockmapp.ts` | Provdockan som en dockmapp, gjord i kod i en tillfällig mapp: en bakad fil per rad i dockans första rader |
| `startprogram/filmdealern.ts` | `laggInFilmdealern` lägger in en påhittad filmdealer med fyra direktiv, till studions tagningsplan. Går att köra om. Klickprovet och `--med-spel` använder den. `laggInProvtagningen` ritar en grön film med FFmpeg och köar läsningen av den, bara för `--med-spel`. Figuren är ritad så att den aldrig täcker ett kort som delas ut i filmen, och det prövar `filmdealern.test.ts`. Saknas FFmpeg hoppas filmen över och utskriften säger det |
| `startprogram/kartdocka.ts` | `laggInKartdockan` lägger in en egen docka på studions karta, med allt i listan färdigt utom ett kort och utan någon fil. Kräver startinnehållet. En gång per databas |
| `startprogram/provklipp.ts` | `laggInProvklipp` lägger två påhittade, ogranskade rörelser på dockans *Kort 1 till plats 2*, utan någon fil. Kräver startinnehållet. Går att köra om, och sparade val ligger kvar. Klickprovet och `--med-spel` använder den |
| `filma-dockan.ts`, `sida/filma.ts` | Kommandot som filmar dockan, och sidan i Chrome som ritar rutorna åt det |
| `startprogram/riggen.ts` | `laggInRiggen` lägger in riggens rad, med samma id som dealerworkerns startinnehåll. Körs vid varje start, med kontona. Går att köra om |
| `startprogram/rorelseprovet.ts` | `laggInRorelseprovet` lägger spåren ur `provpaket.ts` i studions fillager, och rörelsernas rader i databasen. Körs vid varje start, före dealerworkern. Går att köra om |
| `demo.ts`, `demo/` | Demospelet: kommandot, flaggorna, frågorna i terminalen och utläggningen. Se avsnittet Demospelet |
| `provsida.ts`, `sida/` | Servern, listan över scener och koden i webbläsaren |
| `paketet.ts`, `mat-gront.ts` | Filmerna ur det uppackade paketet, och mätningen av det gröna i dem |
| `gammalt.ts` | Registret, filmerna, spåren och kamerorna i den äldre kopian av games |
| `given.ts` | Parar ihop samma giv ur båda mapparna och räknar ut rutan där kortet landar |
| `dockmappen.ts`, `provbakning.ts` | Dockan och de bakade rörelserna ur mappen i `--docka`, och provdockans egna när mappen saknas. `provbakning.ts` gör också samma rörelser som spår till *Justera* |
| `rorelsenamn.ts` | Namnet på en bakad rörelse, som studions karta frågar efter |
| `mat-dealern.ts` | Mäter scenen Dealern i de tre lägena, och handens höjd i varje rad |
| `medspelaren.ts` | En annan spelare vid spelbordet, som kommando och till provet. Se avsnittet Spela en hand |
| `webblasare.ts` | Startar Chrome, öppnar fönster och samlar felen ur konsolen |
| `startat/bordet/` | Webbläsarproven av scenerna Bordet, Korten, Dealern och En hand |
| `startat/sidan/` | Webbläsarproven av provsidan och scenlistan, och `start.test.ts`, `spelaren.test.ts` och `spelarens-rundor.test.ts`, som startar allt |
| `startat/studion/` | Studion genom den startade webben, i `studion.test.ts`, `gra-studion.test.ts`, `dealern.test.ts` och `egna-filer.test.ts`, och proven av studions rutter mot en databas |
| `startat/sidan/allt.ts` | Det som de sju startfilerna har gemensamt: starten, kontona, anropen, fönstren och vad som ska vara borta efteråt |
| `startat/sidan/lobbyn.ts` | `loggaInSpelaren` loggar in en spelare i Chrome och `brister` mäter sidan |
| `startat/sidan/spelet.ts` | Ett handslag, en anslutning och bordets id, till proven av spelservern och kanalen |
| `startat/sidan/bordet.ts` | Lägger skon, noterar när varje kort och summa kommer på sidan, och mäter rutorna |
| `startat/sidan/handen.ts` | Hjälpen till provet av en hel hand: tryck och tangenter, nätet som bryts, måtten, när utfallet syns och det som är sparat |
| `startat/sidan/registreringen.ts` | `lasSparad`, `raknaAllt` och bolagets läge, till proven av registreringen |
| `startat/sidan/bolagen.ts` | Stegen på bolagets och chefens sidor, och `provaSidan`: knappar, fokus, telefonbredd och tvingade färger |
| `startat/sidan/nytt-spel.ts` | Stegen i *Nytt spel*: valen som följer dealern, ett tomt namn, frågan om osparat, och beskedet och kortet efteråt |
| `startat/sidan/andra-spel.ts` | Stegen i *Ändra spel*, *Pausa* och *Öppna*: beskedet, kortet, lobbyn och bordets adress efter varje steg |
| `startat/sidan/kortleken.ts` | Stegen för driftraden och *Kontrollera kortleken*, hos chefen och bolaget, och nejet till ett annat bolag |
| `startat/sidan/konton.ts` | Stegen på chefens sida Konton |
| `startat/sidan/kontrollen.ts` | Stegen för chefens kontroll: ett spel, bolaget och journalen |
| `startat/sidan/gra-studio.ts` | Hjälpen till provet av den grå studion: väljer, och läser vad ytan visar |
| `startat/studion/justera.ts` | Stegen i läget *Justera* på steg 3: handen med tangentbordet, talet, *Ångra*, 390 punkter och *Klar* |
| `startat/studion/kartan.ts` | Stegen på studions steg 3: summan, en ruta med tangentbordet, ett hål, 320 punkter, och nejet till ett bolag |
| `startat/studion/personerna.ts` | Stegen på studions steg 1: personen, texten och samtycket |
| `startat/studion/raderingen.ts` | Stegen på samma sida när en person raderas |
| `startat/studion/filmdealern.ts` | Stegen från *Ny filmdealer* på samma sida till listan i steg 4 |
| `startat/studion/ta-emot.ts` | Stegen när en färdig docka tas emot, från rutan på steg 1 till dockan på steg 2. `gronDocka` är en docka utan brister |
| `startat/studion/klicka-kort.ts` | Stegen på att klicka ett kort i den grå studion: tre kort med tangentbordet, en rörelse som saknas, och 390 och 320 punkter |
| `startat/studion/hel-hand.ts` | Stegen på en hel hand i den grå studion, efter `klicka-kort.ts` |
| `startat/studion/egen-docka.ts` | Stegen när en egen docka provas i den grå studion: beskedet, samma hand som i `hel-hand.ts`, en trasig fil och *Ta bort* |
| `startat/studion/eget-bord.ts` | Stegen när ett eget bord provas i den grå studion: fel höjd, ett bord som passar med samma bild som det vanliga, en trasig fil, samma hand som i `hel-hand.ts` och *Ta bort bordet* |
| `startat/studion/film-hand.ts` | Stegen på en hel hand med en filmdealer, samma hand som i `hel-hand.ts` |
| `startat/studion/planen.ts` | Stegen på studions tagningsplan: länken, byte av dealer, direktiven, priset och 390 punkter |
| `startat/studion/scenerna.ts` | Stegen för att spara en scen: steg 4, *Dina scener* och krocken i två flikar |
| `startat/studion/tagningen.ts` | Stegen för att ladda upp en tagning, och tagningen som provet lägger in |
| `startat/studion/klippen-ur-tagningen.ts` | Stegen från *Gör klippen* till kartan och tillbaka, och klippet som provet lägger in |
| `startat/studion/klipprutten.ts` | Stegen för rutten som köar klippen mot databasen, till `uppladdningen.test.ts` |
| `startat/studion/lagg-ut.ts` | Startinnehållet med provdockan, och stegen för att lägga ut en scen: från steg 4 till Scouts lobby, med bilden |
| `startat/studion/valen-pa-kartan.ts` | Stegen på valen: kortets klipp på kartan, och samma val under *Rundan* i steg 4 |
| `startat/studion/flytten.ts` | Stegen på flytten av ett klipp: med musen, med fingret och med *Flytta till …* från tangentbordet, och *Ångra* |
| `startat/studion/bestall-pa-kartan.ts` | Stegen när ett klipp beställs från kartan: *Gör klar* med tangentbordet, två Enter, klippet som görs och ett hål utan väg. Till `egna-filer.test.ts` |
| `startat/studion/bestallningen.ts` | Stegen för planen och beställningen av ett klipp mot databasen, till `uppladdningen.test.ts` |
| `startat/studion/lagg-ut-rutterna.ts` | Stegen för bilden, förkontrollen och *Lägg ut* mot databasen, till `scenrutterna.test.ts` |
| `startat/studion/biblioteket.ts` | Stegen i *Dina dealrar*: den låsta rutan, ur listan och tillbaka, och raderingen i två flikar |
| `startat/studion/dealrarutterna.ts` | Stegen för dealerns läge och radering mot databasen, till `uppladdningen.test.ts` |
| `startat/sidan/spelaren.ts` | Stegen på Historik och Profil: handen med belopp, menyn, frågan om osparat, namn och språk, och ut |
| `startat/sidan/angra.ts` | Stegen till provet av *Ångra* efter *Rensa* och en omladdning |
| `startat/sidan/dealern.ts` | Stegen till provet av dealern vid bordet, och given som provet skriver |
| `startat/sidan/utseendet.ts` | Stegen till provet av spelarens val av bakgrund och bord |
| `startat/sidan/filmen.ts` | Filmen som Chrome gör, filmdealern med den, och stegen till provet av en hel hand vid *Filmbordet* |
| `startat/film/` | Proven av `film/ffmpeg.ts`, `film/tagningen.ts` och `film/kapa.ts` i dealerworkern. FFmpeg ritar filmerna i en tillfällig mapp. Det av klippen tar omkring 6 sekunder ensamt, och 7 till 24 på en lastad dator. Och av kommandot som filmar dockan, med påhittade rutor och till sist provdockan i Chrome |
| `provdocka/` | Dörren `@scout/prov-klick/provdocka`: en docka av klossar, ett bord och tre rörelser. `provdocka({ andmarkorer: true })` ger varje finger en ändmarkör i toppen, som i games standard. Utan valet är filen densamma som förut |
| `provpaket.ts` | Dörren `@scout/prov-klick/provpaket`: påhittade spår för rörelseprovets sex filmer, räknade ur provdockans, i samma form som i det privata lagret |

**Ett nytt prov** som öppnar en sida eller startar allt läggs i `startat/bordet/`, `startat/studion/` eller `startat/sidan/`, och ett som behöver FFmpeg i `startat/film/`. Ligger det direkt i `startat/` faller `verktyg/ci.test.ts`, eftersom inget jobb kör det. Alla andra prov läggs bredvid koden de prövar.

**Bara sju filer startar allt,** `start.test.ts`, `spelaren.test.ts`, `spelarens-rundor.test.ts`, `studion.test.ts`, `gra-studion.test.ts`, `dealern.test.ts` och `egna-filer.test.ts`. En start tar omkring 50 sekunder i CI, med bygget och stängningen, så ett prov som behöver den startade webben är ett fall i en av dem, och dess hjälp ligger i en fil bredvid. Vilken av dem står i [Provet av hela webben](#provet-av-hela-webben).

**En ny scen** är en rad i `sida/lista.ts`, en rad i `sida/start.ts` och en egen fil. `startat/sidan/scenlistan.test.ts` öppnar varje scen och val i listan. Den kräver också att `stang()` lämnar tillbaka allt, så att `minne()` blir noll, och att scenen går att starta igen.

## Provdockan

Den ersätter den riktiga dealern i prov, eftersom inga dockor får ligga i Git. Måtten är egna och runda.

- Filten är y = 0, +x är dealerns vänstra sida och +z är mot spelarna. Allt är i meter.
- `skelett.ts` har lederna. `spar.ts` räknar varje ruta ur ledvridningar, så spårets punkter är facit för animationen.
- *Vila* och *Ge ett kort* är riktiga rörelser. *Handen för lågt* är fel med flit: fingrarna är över filten i ruta 14 och 15 men under den emellan. Bakningen ska rätta det.
- three.js tar bort punkten i `eye.L` och `eye.R`. Filens namn ligger i `userData.name`.
- Koden är ren: varken three, Node eller webbläsaren utanför provfilen. Spara aldrig en `.glb` i repot.

## Demospelet

```
npm ci
node prov/klick/demo.ts
```

Startar allt som `start.ts` och lägger ut ett riktigt spelbord hos Scout och ett hos Provbolaget, på nivån *Mellan*. Kör det i ett vanligt terminalfönster, på Windows i PowerShell och inte i Git Bash. Det frågar efter ett lösenord till provspelaren, två gånger, och skriver sedan ut adresserna. Stäng med Ctrl+C. Då försvinner allt.

| Flagga | Gör |
|---|---|
| `--utan-bygge` | Startar det som redan är byggt |
| `--port <nr>` | Som i `start.ts` |
| `--vard <värd>` och `--databas <namn>` | Lägger ut i en databas som redan finns, se nedan. Går inte ihop med de två andra |

| Konto | Är | Lösenord |
|---|---|---|
| `scout-prov` | Scout. Lägger ut *Demobordet* hos Scout | Nytt vid varje start, skrivs ut |
| `bolag-prov@provbolaget.test` | Administratör. Lägger ut *Provbordet* hos Provbolaget | Nytt vid varje start, skrivs ut |
| `provspelare` | Spelare hos Scout, så att kontot går hos båda. Har bara startkrediten. Är namnet redan en spelare hos ett annat bolag stannar kommandot, och kontot lämnas orört | Det du skriver in, minst 12 tecken |

- **Skillnaden mot `--med-spel`:** den flaggan fyller lobbyn med fixturen och påhittade gränser. Här kommer talen ur `provaRegler` och scenen ur `provaScen`, och spelen har bord som spelservern kan öppna.
- **Kommandot går att köra om** mot samma databas. Det som finns lämnas orört, också ett spel som är pausat, omdöpt eller borttaget. Bara när scenen, talen eller tiderna är nya får spelet en ny version, en gång. Går de sedan tillbaka till något som redan har lagts ut ligger den senaste versionen kvar, och kommandot säger att spelet visar en senare version än demots. Samma sak när bolaget har lagt ut en egen.
- **Lösenord** syns inte när de skrivs, inte heller hur långa de är. De tas aldrig emot som argument, ur miljön, ur en fil eller genom ett rör. Kan ingen skriva in dem säger kommandot nej innan något startas.
- **Allt går genom webbens dörrar** som rollen `webb`, aldrig med egen SQL. Stegen står i `demo/utlaggning.ts`, flaggorna i `demo/val.ts` och frågorna i `demo/inskrivning.ts`.
- **Slutkod 0** är klart. 1 är ett fel eller ett avbrott med Ctrl+C innan allt var klart. Felet är en egen mening eller en fast kod, aldrig databasens text.

**En databas som redan finns.** Mot molnet kör bara ledaren det, efter ägarens ja. Webben startas inte och inget startinnehåll läggs in.

1. Databasfilerna och Scouts första konto ska redan finnas.
2. Lägg in startscenen, en gång per databas och igen när `startscen.ts` har fått en ny version. Lägg studions adress i miljön: `$env:SCOUT_STUDIO_ADRESS = Read-Host -MaskInput`. Kör `node tjanster/dealerworker/jobb/startinnehall.ts --vard <värd> --databas <namn> --konto <Scoutkontots id>` och ta bort adressen: `Remove-Item Env:SCOUT_STUDIO_ADRESS`. Vad som läggs in står i [dealerworkern](../../tjanster/dealerworker/LAS-MIG.md#startinnehållet). Saknas scenen stannar demokommandot innan något är skrivet.
3. Lägg webbens adress i miljön utan att den syns, i PowerShell 7: `$env:SCOUT_WEBB_ADRESS = Read-Host -MaskInput`. Rollen ska vara `webb`.
4. Kör `node prov/klick/demo.ts --vard <värd> --databas <namn>`. Båda ska vara exakt de i adressen, annars blir det nej.
5. Skriv in Scoutkontots namn och lösenord. Första gången väljs sedan lösenord till bolagets konto (minst 8 tecken) och till provspelaren (minst 12), två gånger var. Nästa gång skrivs samma lösenord in, en gång var.
6. Ta bort adressen: `Remove-Item Env:SCOUT_WEBB_ADRESS`.

Här är bolagets konto bara med i Provbolaget, inte hos Scout. Avbryts kommandot görs steget som pågår klart, och nästa börjar aldrig. Det som är gjort ligger kvar: kör det igen.
