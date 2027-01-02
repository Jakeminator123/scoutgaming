# Dealerworkern

Programmet som gör studions tunga jobb på en egen dator: det hämtar ett jobb ur kön, ger det en egen mapp, gör det klart och tömmer mappen. `exports` har fem dörrar, och de läses utifrån bara av `prov/klick`: `./film/ffmpeg`, `./film/tagningen` och `./film/kapa` av dess prov, `./jobb/dockan` av startprogrammet, som prövar dockans mapp innan det bygger och lägger in rörelseprovets rader, och `./filma` av kommandot som filmar dockan och av startprogrammet, se [Filma dockan](#filma-dockan).

Det finns tio jobbkoder: `radera-person`, se [Raderingen av en person](#raderingen-av-en-person), `las-tagning`, se [Läsningen av en tagning](#läsningen-av-en-tagning), `kapa-tagning`, se [Klippen ur en tagning](#klippen-ur-en-tagning), `ta-emot-docka`, `tvatta-bild` och `latta-varianter`, se [Ta emot en docka](#ta-emot-en-docka), `baka-rorelser`, se [Rörelserna görs klara](#rörelserna-görs-klara), `bygg-docka`, se [Dockan byggs av en yta](#dockan-byggs-av-en-yta), och `kopa-vyer` och `kopa-yta`, se [Köpet av vyer och yta](#köpet-av-vyer-och-yta). **Köpen är avstängda.** I övrigt startar programmet, prövar allt, städar en gång per dygn och vilar. Det som jobben ska starta program med finns redan, och fyra kommandon körs för hand från den egna datorn: munnens förval, bordets fil, dockans mapp och startinnehållet, se [Munnens förval](#munnens-förval) och sist.

| Fil | Gör |
|---|---|
| `start.ts`, `program.ts` | Startordningen, signalerna och slutkoden |
| `miljo.ts` | Läser variablerna ur processens miljö och väljer läge, grinden för filer med en verklig person, modelltjänstens adress och nyckel, och rörelsepaketets mapp |
| `lagren.ts` | Öppnar fillagren: en mapp på den egna datorn, eller [molnets två lager](#molnets-lager) |
| `slinga.ts` | Hämtar jobb, städar när kön är tom, vilar och stannar |
| `stadning.ts` | Tar bort filer en gång per dygn, se [Städningen](#städningen) |
| `forsok.ts`, `felkod.ts` | Ett försök från hämtat jobb till tom mapp, och vilken kod ett fel får |
| `mapp.ts` | En mapp per jobb, spärren mot två processer, tömningen och tidpunkten för städningen |
| `logg.ts` | En rad JSON per händelse |
| `typer.ts` | Typerna, och listorna över loggens händelser och koder |
| `jobb/index.ts` | Vilka jobbtyper som har en kod |
| `jobb/radera-person.ts` | Raderar en person: tar filerna, väntar in resten och tömmer namnen |
| `jobb/las-tagning.ts` | Gör en uppladdad film till en tagning med stillbilder och det första snittet |
| `jobb/kapa-tagning.ts`, `jobb/rakna-kort.ts` | Gör ett frilagt klipp av varje led i ett snitt och lägger det i det publika lagret, och räknar var kortet är i klippet |
| `jobb/ta-emot-docka.ts` | Prövar en uppladdad docka, tvättar bort personens namn, gör de två lätta filerna, bakar rörelseprovet och sparar en version |
| `jobb/latta-varianter.ts` | Gör om de två lätta filerna ur en versions källa, som en ny version med sitt eget rörelseprov |
| `jobb/tvatta-bild.ts` | Gör en ren kopia av en bild av en person och lägger den i personens underlag |
| `jobb/baka-rorelser.ts` | Räknar ut en dockas rörelser, en i taget: listans, och dealerns egna när de är valda. Nya sparas var och en, och de som görs om byts i ett steg |
| `jobb/dockbygge.ts` | Bygger en docka av en färdig yta: kör kedjan, sparar filen ur varje steg i bygget och gör den färdiga filen till en version |
| `jobb/munnens-forval.ts`, `jobb/lagg-in-forval.ts` | Munnens förval ur det privata lagret till jobbets mapp, och kommandot som lägger in dem |
| `utanfor-git.ts` | Säger om en plats ligger i en arbetskopia, genom länkar. Läses av de kommandon som skriver det som aldrig får in i Git: `lagg-in-forval.ts` och `python/ta-in.ts` |
| `jobb/sparkalla.ts` | Var jobben som bakar rörelser hämtar spåren: mappen på den egna datorn, annars det privata lagret |
| `jobb/dockversion.ts`, `jobb/filer.ts` | Det som de fyra har gemensamt: dealerns person, rörelseprovet, versionen, filerna och vilket stopp ett nej blir |
| `jobb/provets-rorelser.ts` | Rörelseprovets rader i schemat, och listans fil. Rörelsernas id kommer ur `innehall/rorelsescheman/rorelse-id` |
| `jobb/modellkop.ts` | Ett köps väg hos modelltjänsten: pröva, köp en gång, vänta, hämta hem, pröva filerna, spara och avsluta. `hamtaKopet` är slutet av vägen och köper aldrig |
| `jobb/vyer.ts`, `jobb/yta.ts` | Jobben `kopa-vyer` och `kopa-yta`: vilka filer som går, vad som kommer tillbaka och vad som duger |
| `leverantor/typer.ts` | Vad en yttre leverantör ska kunna: `filer`, `skicka`, `leta`, `hamta` och `radera` |
| `leverantor/skicka.ts` | `skickaTillLeverantor`: den enda vägen till ett köp, med grinden, personens ja och filernas person inkopplade |
| `leverantor/underlag.ts` | `lasUnderlag`: läser filerna till ett köp ur det privata lagret, innan köpet görs |
| `leverantor/klient.ts` | Det som klienterna delar: beställ en gång, leta efter ett tappat svar, läs läget och radera |
| `leverantor/film.ts` | Filmtjänstens klient. Den har ingen väg ut på nätet, och bara proven använder den |
| `leverantor/modell.ts` | Modelltjänstens klient, för vyerna och ytan. Den har ingen väg ut på nätet |
| `jobb/latt-bord.ts` | Gör bordets 3D-fil lätt nog för en telefon och prövar den mot måtten |
| `jobb/gor-docka.ts` | Gör dockmappen till `--docka` ur basdockans 3D-fil och det uppackade rörelsepaketet: den lätta dockan, en bakad fil för varje av dockans första rader och `docka.json`. Körs för hand på den egna datorn, rör ingen databas och godkänner inget |
| `jobb/startinnehall.ts` | Lägger in det som ska finnas från början: borden, bakgrunderna med rummen, riggen, en dealer, en låst stillbildsscen, dockan med sina rörelser, tre låsta scener med henne, och samma docka som filmdealer med en låst scen |
| `jobb/startinnehall/` | En fil per slag. `id.ts` ger de fasta id:na, `rad.ts` raderna som skrivs ut och `lagret.ts` filerna i det publika lagret |
| `steg.ts` | Startar ett program: ren miljö, tidsgräns, avbrott och data genom rör |
| `film/ffmpeg.ts` | Läser en films uppgifter och rutor med FFmpeg, och skriver en film av rutor |
| `film/tagningen.ts` | Det som `las-tagning` läser ur filmen: takten, storleken, det gröna, stillbilderna och snittet. Utan kö och databas |
| `film/kapa.ts` | Det som `kapa-tagning` gör med filmen: läser den en gång, frilägger varje led och kodar det. Utan kö och databas |
| `filma/` | Filmar dockan i en enda tagning och kapar den till klipp. `plan.ts` räknar ut rutorna och snitten, `index.ts` filmar och `mapp.ts` skriver och prövar filmmappen |
| `far-rullas-ut.ts` | Kommandot före bytet till en ny version, se [Utrullningen](#utrullningen) |
| `Dockerfile`, `Dockerfile.dockerignore` | Avbilden, och det som aldrig följer med i bygget, se [Containern](#containern) |
| `som-node.sh` | Avbildens början: ger arbetsmappen på disken till `node` och kör sedan kommandot som `node`, se [Containern](#containern) |
| `prov/avbild.ts` | CI-jobbet `dealerworker`: bygger avbilden, läser den, startar den och mäter minnet |
| `prov/pahittade-rorelser.ts` | Två påhittade rörelselistor av olika form, till proven av klippen |
| `prov/tung-docka.ts`, `prov/minne.ts` | Minnesprovet: en påhittad tung docka, och mätningen av dess lätta varianter |
| `prov/filmprov.ts` | Provar FFmpeg i containern: skriver en film och läser den |
| `python/matning.txt`, `python/rigg.txt` | Låsfilerna för de två Pythonmiljöerna i avbilden, se [Blender och Python](#blender-och-python) |
| `python/prov/` | `lasfiler.test.ts` prövar låsfilerna utan docker. `blenderprov.py` och `miljoprov.py` körs i containern. Inget av det följer med i avbilden |
| `python/bygge/`, `python/matning/`, `python/prov/bygge/`, `python/prov/matning/`, `python/kvitto.ts` | Spegeln av byggkedjan och mätningen i games och dess prov, och kvittot. Skrivs bara av `ta-in.ts`, se [Byggkedjan i Python](#byggkedjan-i-python) |
| `python/ta-in.ts`, `python/regler.ts`, `python/rensa.ts` | Kommandot som hämtar spegeln, listan över filer och ändringar, och det som tar bort kommentarerna |
| `python/kor.ts`, `python/utan_nat.py` | Startar ett steg i kedjan, och stänger nätet för det |
| `python/mat_person.py` | Ordningen i [mätningen](#mätningen-av-en-persons-bilder-och-film): en mätning per fil, urvalet och de valda bilderna |
| `python/prov/kedjan.ts` | CI-jobbet `pythonkedjan`. `natprov.py`, `dorrprov.ts` med `dorrprov.py`, `korprov.py`, `pahittad_docka.py`, `dockprov.ts` med `kroppsprov.ts` och `pahittade-forval.ts`, och `matprov.ts` med `pahittade_bilder.py` körs av det i containern |

## Starta

`node prov/klick/start.ts` startar dealerworkern tillsammans med provdatabasen och webben. Ett påhittat jobb, utan webben, visas av `node prov/klick/startprogram/dealerworker.ts`.

För sig startas den med `node tjanster/dealerworker/start.ts`. `NODE_ENV=production` väljer molnets lager, och allt annat en mapp på den egna datorn:

| Variabel | När | Bär |
|---|---|---|
| `DEALERWORKER_DATABAS_URL` | Alltid | Adressen för rollen `dealerworker` |
| `DEALERWORKER_MAPP` | Alltid | Mappen för jobbens filer. Full sökväg, utanför repot |
| `DEALERWORKER_FILMAPP` | Bara lokalt | Mappen för den lokala filklienten, samma som studion laddar upp till. Ingen av de två mapparna får ligga i den andra |
| `DEALERWORKER_RORELSEPAKET` | Bara lokalt, valfri | Mappen med det uppackade rörelsepaketet. Full sökväg, utanför repot. Utan den läses spåren ur det privata lagret |
| `DEALERWORKER_PRIVAT_NYCKEL` | Bara i produktionen | Nyckeln till det privata lagret |
| `DEALERWORKER_PRIVAT_VARD` | Bara i produktionen | Värden till studions privata lager, utan `https://`. Skrivs av hos studions lager, aldrig ur nyckeln |
| `DEALERWORKER_PUBLIK_NYCKEL` | Bara i produktionen | Nyckeln till det publika lagret |
| `DEALERWORKER_PUBLIK_VARD` | Bara i produktionen | Det publika lagrets värd, utan `https://`. Samma värde som sidornas `FILVARD` |

- Värdena läses bara ur processens miljö, aldrig ur en fil. Saknas en variabel säger felet vilken, aldrig ett värde.
- `PERSONFILER_OPPNA` är grinden för filer med en verklig person, samma variabel som i studion. Bara exakt `ja` öppnar, och utan den är den stängd. Den sätts aldrig i en fil i repot, och `prov/klick/start.ts` skickar den inte vidare hit.
- `DEALERWORKER_MODELLTJANST_ADRESS` och `DEALERWORKER_MODELLTJANST_NYCKEL` hör till modelltjänsten. De är valfria, har inget förval och läses först när ett köp ska göras. Saknas någon av dem går inget att köpa, och allt annat går som vanligt. Inget av dem är satt någonstans, och de räcker inte ensamma: koden har ingen koppling till tjänsten.
- Starten nekas med en annan roll, ett schema utan de versioner som behövs, en klocka som skiljer mer än 60 s från databasens, en annan process på samma mapp och okända poster i mappen `jobb/`. I produktionen nekas den också av det som står under [Molnets lager](#molnets-lager).
- Före det första jobbet töms det som en tidigare process lämnade, och varje rad som blev öppen får sitt svar.
- Slutkod 0 är ett snällt stopp. 1 är en nekad start eller ett avbrott som nästa start får städa efter.

## Molnets lager

I produktionen öppnar `lagren.ts` det privata och det publika lagret hos leverantören, med en nyckel per lager. Det privata bär personers filer.

- **Bara nyckeln avgör vilket lager en fil tas ur.** Med fel nyckel svarar leverantören att filen är borta fast den ligger kvar, och raden hade sagt det för alltid. Därför prövas båda lagren vid varje start, före det första jobbet: en påhittad fil sparas, läses och tas bort. I det publika lagret läses den på sin publika adress, högst fem gånger med en sekund emellan.
- **Starten nekas med `miljo`** när en av de fyra variablerna saknas eller har fel form, när nycklarna hör till samma lager, när en värd inte är den som nyckelns lager har, när `DEALERWORKER_FILMAPP` eller `DEALERWORKER_RORELSEPAKET` är satt och när ett namn som leverantörens paket läser på egen hand är satt: allt som börjar på `BLOB_`, `VERCEL_BLOB_` eller `NEXT_PUBLIC_VERCEL_BLOB_`, samt `DEBUG` och `NEXT_PUBLIC_DEBUG`.
- **Starten nekas med `lagring`** när prövningen av ett lager faller eller tar mer än 60 s. Ett avbrott mitt i kan lämna en påhittad fil på några byte i lagret, utan rad.
- **`adressenNekar` frågar den publika adressen på nätet,** utan nyckel, utan att följa en omdirigering och högst 15 s. 404 och 410 är ja, 200 är nej. Allt annat blir `lagring`: ett lager som inte svarar bevisar inte att filen är borta. Lokalt svarar den att filen är borta ur mappen.
- **Inget fel och ingen rad i loggen** bär en nyckel, en adress eller leverantörens text.
- **Värden säger vilket lager som menas.** En nyckel till ett annat projekts lager är av rätt sort och klarar prövningen, men där är varje fil borta. Därför jämförs den med värden vid varje start, också när bara nyckeln har bytts.
- **Hör både nyckeln och värden till fel projekt frågar starten registret,** se [Lagret mot registret](#lagret-mot-registret). Den ser det inte alltid. Jämför därför `DEALERWORKER_PRIVAT_VARD` med studions privata lager före den första starten och före varje byte av värden. Städningen går från den första starten, så efteråt är det för sent.

### Lagret mot registret

När båda lagren är prövade läser `provaMotRegistret` de senaste filerna i registret, högst 20 och högst en per transaktion, och frågar det privata lagret om de finns. Ingen fil laddas ned, och prövningen slutar vid den första som finns. Den får ta 60 s och görs aldrig mot filer på den egna datorn.

| Lagret svarar | Starten |
|---|---|
| En fil finns | Går vidare |
| En fil finns med annan storlek eller typ | Går vidare. Sökvägen bär filens id och avtryck, så lagret är rätt och filen trasig |
| Registret är tomt | Går vidare |
| Minst tre filer, och alla saknas | Nekas med `lagring` |
| En eller två filer, och alla saknas | Går vidare, med `lagret_obekraftat` i loggen |
| Inget, eller ett fel, innan en fil är funnen | Nekas med `lagring`. Ett fel är inte ett nej |

- **Tre, för att raden sparas före filen.** En eller två avbrutna uppladdningar får inte stoppa tjänsten. En rad med ogiltig post hoppas över och räknas inte. Finns bara sådana står också `lagret_obekraftat` i loggen.
- **Nekas starten fast lagret är rätt** har de senaste uppladdningarna avbrutits. Ladda upp en fil i studion och starta igen.
- **Det här ser den inte:** fel lager medan registret är tomt eller har en eller två filer, ett lager som är en kopia av det rätta, och fel publikt lager. Då går städningen ändå. Den säger inte heller om alla filer finns, eller om innehållet är rätt.

## Reglerna

- **Raden före filen.** `oppnaMapp` sparas innan mappen skapas, och `svaraTom` anropas först när mappen är läst och borta. Går den inte att tömma står raden öppen, och tömningen görs om.
- **Namnet i kön hör till mappen, inte till processen.** Det slumpas första gången och ligger på disken. Tas `DEALERWORKER_MAPP` bort får arbetaren ett nytt namn, och ingen kan längre svara för den gamlas rader.
- **En sökväg lämnar aldrig jobbets mapp.** En jobbkod får sina platser genom `mapp.plats(namn)` och bygger aldrig en egen.
- **Det fillagret hämtar ligger i jobbets mapp** och töms med den. En jobbkod använder bara den `privat` som den får, aldrig ett eget lager.
- **Ingen jobbkod får ta bort en fil ur lagret,** utom koden för `radera-person`. Bara den har `privat.taBort` och `privat.publikt.taBort`, i typen `Raderingslager` och när den kör. En annan typ får aldrig samma undantag.
- **Bara `kapa-tagning` får lägga en fil i det publika lagret,** med `privat.sparaFilmklipp` i typen `Klipplager`. Där nekas allt som inte är ett publikt filmklipp utan personens märke, och varje kopia på nätet lever högst en timme. Den och `radera-person` har `privat.adressenNekar`, som säger om en publik fil är borta. Ett nytt jobb som vill lägga ut något publikt får en egen snäv väg och ett eget svar på hur raderingen av personen hittar filen.
- **Det sista framsteget sparas också före `vanta`,** så att studion ser vad jobbet väntar på. Kön tömmer det när jobbet hämtas nästa gång.
- **När koden har svarat eller fallit är försöket slut.** Då bryts `avbryt`, och `privat` och `mapp.plats` nekar allt nytt. Mappen töms först när de anrop till `privat` som redan pågår har slutat.
- **Ett svar från databasen får dröja högst 18 s.** Sedan byts anslutningen ut, och slingan gör som efter andra fel i databasen.
- **Ett stopp lämnar tillbaka jobbet** utan att försöket räknas. En krasch räknas, annars snurrar den för alltid.
- **Ett stopp bryter aldrig ett anrop som är skickat till en leverantör.** Köpet är kanske betalt, och utan svaret är numret borta. Anropet får 15 s och ryms i de 20 s nedan. Numret sparas, jobbet blir `stoppad` och köpet reds ut av ett eget jobb. Ett stopp innan köpet är sparat som skickat, också medan koden väntar på ett lås, skickar inget.
- **En kod som inte slutar inom 20 s** gör att processen avslutas utan att svara för mappen. Nästa start tömmer den. Resultatet får ta 40 s att spara, och allt som är kvar efter ett stopp lika länge. Därtill högst 5 s för att stänga databasen. En mapp som någon skriver i räknas aldrig som tom.
- **Loggen bär bara id:n, tal och koder** ur listorna i `typer.ts`. Den tar aldrig emot ett fel. `last_error` får bara en `Felkod`.
- Programmet läser aldrig konton, bolag, plånbok, publicering, spelbord eller `spel/`. Rollen `dealerworker` når dem inte heller.

## Städningen

En gång per dygn, när kön är tom, tar dealerworkern bort filer ur lagret. Det går inte att ångra.

- **Bara två sorter tas:** filer som är begärda bort, och uppladdningar som aldrig fick en rad. Listorna kommer ur [grund/filer](../../grund/filer/LAS-MIG.md#ta-bort-en-fil). Städningen listar aldrig lagret, så en fil som ingen har begärt bort kan inte komma med.
- **En låst scen skyddas där filen begärs bort,** inte här. Lägg aldrig till en egen väg in i listan.
- **Ett dygn efter att tillståndet gick ut, tidigast.** En uppladdning som började i tid kan bli klar efteråt. En fil utan tillstånd, som en stillbild ur en tagning, väntar ett dygn från begäran: jobbet som skrev raden kan lägga upp filen först efteråt, på en annan dator, och inget jobb får pågå så länge. Databasens klocka avgör det. Datorns klocka styr bara hur ofta det städas.
- **En fil per varv i slingan.** Ett jobb som köas under städningen väntar högst på en fil.
- **Tidpunkten står i filen `stadad` i `DEALERWORKER_MAPP`** och skrivs före den första filen, så en omstart städar inte igen. Går den inte att skriva städas inget det dygnet. Är den trasig städas det.
- **Ett fel på en fil räknas,** och nästa fil tas. Den som föll tas nästa dygn, liksom resten efter ett stopp.
- **Lagret och databasen ska höra ihop:** lokala filer städas bara mot en databas på den egna datorn, och molnets lager bara mot en som inte ligger där. Annars hade lagret svarat att filer är borta som det aldrig har haft, och raden hade sagt det för alltid. Då loggas `stadning_avstangd` en gång. Jobben går som vanligt, utom `radera-person`, som inte hämtas.
- **En publik fil markeras som borta först när dess adress nekar.** I molnet kan en delad cache ha den kvar en stund efter att den togs. Då står raden kvar utan att räknas, och filen tas igen nästa dygn.
- **Den når bara `taBort` och `adressenNekar`,** i typen `Stadlager`, i det privata och det publika lagret. Dess cachemapp är `stadcache` i `DEALERWORKER_MAPP` och är alltid tom.
- **Loggen bär bara antal och kod:** `stadning_klar` med filerna som togs, och `stadning_fel` en gång per kod.

## Raderingen av en person

Studion köar `radera-person`, och databasen säger vad som är kvar. Ett försök är ett varv:

1. `korRadering` pausar spelen och begär bort alla personens filer, i en egen transaktion. Är inget kvar töms namnen direkt. Får ett bolag till scenen just då (40001), eller väntar två på varandra (40P01), körs hela transaktionen om.
2. Filerna vars tillstånd gick ut för minst en timme sedan tas ur sitt lager. En uppladdning som aldrig fick en rad får en gravsten först och tas likadant.
3. En publik fil markeras som borta först när dess adress nekar. En delad cache kan ha den kvar en stund.
4. `korRadering` igen. Är något kvar sparas antalen i framsteget, och jobbet lämnas tillbaka i högst 10 s, eller tills nästa fil kan tas. Annars är det klart.

- **Jobbet skriver utanför `las` och `spara`.** Det väntar på annat mellan stegen, så stegen kan inte dela transaktion. Varje steg är sparat för sig och går att göra om. `las` ställer frågan en sista gång, i samma transaktion som avslutet, och får samma svar.
- **Väntan räknas inte som ett försök.** Den kan ta drygt en timme efter den senaste uppladdningen: ett tillstånd gäller en kvart, och en sändning som började i tid kan bli klar efteråt (`SENASTE_SANDNINGEN`). Togs filen tidigare kunde den komma tillbaka utan att någon letade efter den. Jobbet väntar också på jobb som pågår och på mappar som inte är tömda, på vilken dator som helst.
- **En fil utan tillstånd tas i varje varv så länge ett annat av personens jobb pågår** eller har kvar sin mapp. Det jobbet kan ha skrivit filens rad och lägga upp filen först efter att den togs. Raden markeras därför i det första varvet utan sådana jobb, när filen är tagen en sista gång. Tills dess räknas den i `filer`.
- **Framsteget är** `{ steg: 'vantar', tal: { filer, tillstand, kop, jobb, mappar } }`.
- **Tiderna för tillstånden är databasens,** och kön jämför med datorns. Därför räknas väntan om till en stund från nu.
- **En fil som faller stoppar inte de andra.** Felet kommer efter den sista, och nästa försök tar resten.
- **Inget namn och ingen sökväg** får stå i loggen eller i ett fel. `jobb/radera-person.test.ts` prövar det efter varje varv.
- **Hämtas bara när lagret och databasen hör ihop,** av samma skäl som städningen. Vad `adressenNekar` frågar står under [Molnets lager](#molnets-lager).

## Läsningen av en tagning

Studion köar `las-tagning` för en film som är uppladdad. Uppgiften är `Tagningsjobb` i [innehall/filmklipp](../../innehall/filmklipp/LAS-MIG.md), och målet bär dealern.

1. Är filmen redan en tagning är jobbet klart, utan att något läses eller skrivs. Hör tagningen till en annan dealer blir det `underlag`.
2. Filmen ska vara en MP4 eller MOV av slaget `filmklipp` i det privata lagret, med samma person som jobbet. Har den en person ska grinden vara öppen. Sedan hämtas den till jobbets mapp.
3. `lasTagningsfilm` prövar filmen med samma regler som webbläsaren och läser rutorna en enda gång, 640 punkter breda.
4. Bilderna får sina rader och laddas upp, 25 i taget. Personens ja prövas om före varje omgång.
5. `las` prövar personens ja en sista gång. `spara` skriver tagningen, pekarna på bilderna och snittet.

- **Bildernas rader skrivs före `las` och `spara`, i egna korta transaktioner.** En fil får inte laddas upp inne i en transaktion, och utan rad hade en bild av ett ansikte kunnat ligga kvar utan att raderingen av personen såg den. Skriv aldrig något annat där. Lägg aldrig upp en fil före dess rad.
- **Ett försök till ger inga nya filer.** Bildens id räknas ur filmen, rutan och innehållet, så samma rad och fil används igen. En fil som redan är uppe läses om och jämförs.
- **Faller jobbet för gott står bilderna kvar** i registret och lagret utan tagning. Nästa jobb för samma film använder dem. Har dealern en person tar raderingen av henne dem också.
- **Koderna:** `underlag` är en film som inte duger, är borta eller redan är någon annans tagning. `samtycke` är en stängd grind, ett ja som saknas och en film som inte är dealerns persons. Skärmen gör meningen.
- **Framsteget är** `{ steg, tal }` med stegen `hamtar`, `laser` och `sparar`. Bara `sparar` har tal: `klara` och `alla`, i bilder.
- **Går följden inte ihop sparas tagningen utan snitt.** Det är inget fel: snittet görs då för hand.
- Lokalt får dealerworkern aldrig `PERSONFILER_OPPNA` av `prov/klick/start.ts`, så en film, en docka eller en bild av en person ger `samtycke` där.

## Klippen ur en tagning

Studion köar `kapa-tagning` för en snittversion. Uppgiften och målet är `kapjobb` i [innehall/filmklipp](../../innehall/filmklipp/LAS-MIG.md), och varje led blir högst ett klipp: dealern frilagd på svart med masken under, och ett kortspår när ledet har ett kort.

1. Tagningen ska vara dealerns och finnas kvar, snittversionen ska finnas och `kaphinder` ska svara nej. Originalet prövas som i `las-tagning`, med samma regler för personen och grinden.
2. Varje led prövas innan filmen hämtas. Har klippet en rad och filerna ligger i lagret är ledet gjort. Annars räknas kortspåret ur ledets knutar och rörelsen som filmen följer.
3. `kapaFilmen` läser filmen en enda gång och ger ett klipp i taget. En skarvruta kommer med i båda klippen.
4. **Raderna för klippet, filmen och spåret skrivs i en transaktion som prövar personens ja. Sedan läggs filerna upp, spåret först.** Före varje fil prövas ja:et igen, och att filen inte är begärd bort.

- **Lägg aldrig upp en fil före klippets rad.** En publik fil bär aldrig personens id, så raderingen av henne hittar den bara genom klippet.
- **Ett försök till, och ett nytt jobb, gör bara det som saknas.** Samma klipp och innehåll ger samma id och samma sökväg. Saknas filmen kodas klippet om, och blir byten inte radens läggs inget upp: skälet blir `saknar-fil`. Saknas bara spåret läses filmen inte. En fil som är begärd bort räknas som gjord och kommer aldrig tillbaka.
- **Lagret skriver aldrig över.** Nekar det en fil som redan ligger där har någon hunnit före, eller så kom bara svaret bort. Då är den gjord.
- **Ett led som inte går stoppar inte de andra,** och jobbet blir klart ändå. Skälen står i `KAPSKAL`: ledet saknar handling, kortets plats går inte att räkna, friläggningen hade gjort ett hål i dealern, databasen tar inte emot klippet, någon annan hann före, eller så saknas en fil.
- **`annan-fil` och `saknar-fil` är två olika saker.** I båda finns klippets rad redan, med andra byte än de här. Ligger radens filer i lagret hann någon annan före, och klippet finns: `annan-fil`. Saknas någon av dem går klippet inte att visa: `saknar-fil`, och då säger studion aldrig att klippen är klara.
- **Kortets plats gissas aldrig.** Saknar paketet rörelsen, eller säger den inte var kortet är när det landar, blir ledet `utan-spar`. Kortet ritas av spelaren, så ett klipp utan spår hade visat en hand utan kort.
- **Framsteget är** `{ steg, tal }` med stegen `hamtar` och `klipper`. Talen är `tillTal`: `satt` som är `KAPSATT`, `klara`, `alla`, och `led<nr>` för varje led som inte gick. Det sista framsteget bär alla skäl. Studion läser `satt` för att se om jobbet räknade som vi gör nu.
- **Koderna:** `underlag` är en tagning, ett snitt eller en film som inte duger eller är borta. `samtycke` är som i `las-tagning`. Ett lager som inte svarar ger `lagring` och ett nytt försök.
- **Höj `KAPSATT` i [innehall/filmklipp](../../innehall/filmklipp/LAS-MIG.md)** när friläggningen, storleken, kvaliteten eller något annat i räkningen ändras, och när avbilden får en annan FFmpeg. Annars ger samma klipp andra byte, och ett avbrutet jobb får `saknar-fil`. Efter en höjning går det att göra klippen på nytt ur varje tagning.

## Ta emot en docka

Studion köar jobben när en fil är uppladdad. Kontrollen i webbläsaren räknas inte: allt räknas om ur filen i lagret, med koden i [innehall/dockor](../../innehall/dockor/LAS-MIG.md#ta-emot-en-färdig-docka).

| Jobb | Payload | Mål |
|---|---|---|
| `ta-emot-docka` | `dealer`, `fil` och `handprofil` (`man`, `prov70`, `kvinna` eller `null`) | `dealer/<id>/fil/<id>` |
| `latta-varianter` | `dealer` och `version` | `dealer/<id>/<version>` |
| `tvatta-bild` | `fil`, och `dealer` när bilden följde med en docka | `person/<id>/fil/<id>` |

Saknas `dealer` eller `fil` i payload läses id:t ur målet. `dealer` hos en bild är bara för steg 2 i studion, som säger hur det gick.

- **Ett nej om filen är ett svar, aldrig ett fel.** Jobbet blir klart, och svaret är steget i dess sista framsteg (`Docksvar`). Kastar koden skickas framsteget aldrig, och skärmen hade inte fått veta varför. `Jobbstopp` är bara för lagret, personens ja och ett underlag som är borta.
- **Talen i framsteget:** `ogonMun` och `namnBort` är 1 när det gäller. `version` är numret. `narmast` är platsen i `HANDPROFILER` och kommer bara med svaret `handstorlek`.
- **Versionens nummer räknas ut före avslutet,** för framsteget skickas innan raden skrivs. Tar någon annan numret emellan sparas inget, och jobbet görs om.
- **Grinden för filer med en person prövas igen,** innan jobbet läser en fil av en person och före varje ny fil. Studion prövade den när jobbet köades. Är den stängd blir det `samtycke`, som för en film.
- **Personens ja prövas när jobbet börjar, före varje fil och i transaktionen som sparar.** Låsen tas i ordningen person, dealer, filer.
- **Filens rad skrivs före filen, i en egen transaktion** (`sparaFil`). Bryts jobbet mitt i hittar raderingen av personen filen ändå. En fil utan person hittas bara genom det som pekar på den. `bygg-docka` skriver den raden i samma transaktion (`Knyt`). `ta-emot-docka`, `latta-varianter` och `baka-rorelser` gör det inte än: avbryts de före slutet hittar Radera dealern inte de nya filerna. Id:t räknas ur innehållet och den som filen hör till, så ett omförsök ger samma fil.
- **Alla nya filer är privata** och bär personens märke. Originalet ligger kvar: bara raderingen av personen får ta bort det.
- **En bild** tas emot som JPEG, PNG eller WebP och behåller sitt slag. Kopian är rätt vänd och högst 4 096 punkter, utan plats, kamera och tid. En SVG nekas, för den kan bära text och hämta annat.
- **Inget namn, filnamn eller sökväg** får stå i loggen eller i ett fel. `jobb/mottagningen.test.ts` prövar det efter varje varv.

### Rörelseprovet

`ta-emot-docka`, `latta-varianter` och `bygg-docka` bakar de fem rörelser som den som granskar dockan ser (`RORELSEPROVET` i innehall/dockor): vila, tillbaka, till skon, ett kort till plats 4 och hem. Resten av rörelserna görs av `baka-rorelser`, se nedan.

- **Spåren** hämtas som för `baka-rorelser`, med `oppnaSparkalla`: ur mappen i `DEALERWORKER_RORELSEPAKET`, annars ur jobbets privata lager. `skapaTaEmotDocka` och `skapaLattaVarianter` tar en annan källa som argument.
- **Före det första jobbet** ska spåren ligga i lagret (`innehall/rorelser/lagg-i-lagret.ts`) och rörelsernas rader i databasen (startinnehållet med `--docka`). På den egna datorn gör startprogrammet båda.
- **Saknas spår eller rader sparas inget,** varken version eller fil. Jobbet får felet `lagring` och görs om. Allt läses och bakas före den första filen. Ett nej om filen, och `handstorlek`, svaras innan spåren läses.
- **Att raderna finns** syns på listans fil (`LISTANS_FIL`), för `laggInRader` sparar den i samma transaktion som raderna. Saknas bara någon av dem faller jobbet först när provet ska sparas. Också då är felet `lagring`, och ingen version sparas.
- **Provet sparas i samma transaktion som versionen,** med ett enda anrop till `laggTillBakad`. Har versionen redan fler rörelser följer de med. En version som redan är underkänd, och en dealer ur bruk, får inget prov, men versionen är svaret ändå. Filerna är privata och bär personens märke.
- **Rör sig inte ögonen eller munnen bakas inget.** Dockan får sin version men går inte att godkänna, och `baka-rorelser` nekar den innan något är sparat.
- **Klarar dockan inte en av rörelserna** är svaret `ror-sig-inte`, och inget sparas. Dit räknas bara en hand som går under filten och inte går att lyfta. Varje annat fel i bakningen, till exempel i ett spår, fäller jobbet med `okant`. Då går samma fil att skicka igen när felet är rättat.

## Dockan byggs av en yta

Jobbet `bygg-docka` gör en docka av ytan som är vald i bygget, se [Dockbygget](../../innehall/dockor/LAS-MIG.md#dockbygget). Payloaden är `{ bygge, steg }` och målet `dealer/<id>/bygge/<id>`. Stegen är `kropp`, `mun`, `tal` och `slut`, och kedjan är `byggDockan` i `python/kor.ts`, se [Byggkedjan i Python](#byggkedjan-i-python).

- **Ordningen:** dealerns person och hennes ja, bygget, programmen, munnens förval, ytan, kedjan och sist versionen. Programmen och förvalen frågas det efter före ytan, som kan vara 250 MB. Är munnen redan klar frågas det inte efter förvalen.
- **Filen ur varje steg sparas så snart den är klar.** Filens rad och dess rad i bygget (`sparaByggfil`) skrivs i samma transaktion, som prövar personens ja, och sedan läggs filen i lagret. Därför skriver jobbet rader utanför `spara`. Tar hon tillbaka sitt ja mellan två steg sparas inget mer, och jobbet slutar med `samtycke`.
- **Varje fil som jobbet sparar har en rad i bygget,** också den tvättade dockan, de lätta filerna (`docka`) och rörelseprovet (`prov`). En fil utan person har inget märke, så utan raden hittar Radera dealern den inte när jobbet avbryts före versionen. Spara en ny fil med `iBygget`.
- **Ett omförsök gör bara det som saknas,** se `valjByggstart`. Bröts uppladdningen finns raden men inte filen: då räknas inte raden, och steget görs om (`valjStart`). Kedjan ger samma fil av samma underlag, så ett nytt jobb på samma bygge ger samma filer och inga nya rader.
- **Ett bygge som stängs medan jobbet går** tar ändå emot filerna. Byter någon vald yta under tiden fortsätter ett omförsök med den som jobbet började med.
- **Slutet är som för en uppladdad docka:** `taEmotDocka`, rörelseprovet och `medVersion`. Känns händerna inte igen tas den närmaste storleken. Byggets handprofil är bara startvärdet, och versionens rad gäller.
- **Rör sig inte ögonen eller munnen sparas ingen version.** Svaret är `ror-sig-inte`. Spärren i innehall/dockor mot att godkänna en sådan läser bara jobbet `ta-emot-docka`, så ändra inte det här utan att ändra den.
- **Ett nej om ytan är ett svar** (`BYGGSVAR`), som i [Ta emot en docka](#ta-emot-en-docka). Talen: `klara` och `alla` under arbetet, `steg` med `steget-gick-inte` (platsen i `BYGGSTEG`), och `version`, `namnBort` och ibland `narmast` med `klar`.
- **En slutkod från Python är ett svar om ytan.** Dog programmet utan slutkod, tog tiden slut eller svarade inte lagret faller jobbet med omtag. Dör Blender inne i ett steg slutar Python ändå med en slutkod: det läses i stegets logg (`DATORNS_FEL`) och ger också omtag.
- **Loggen ur ett steg och kedjans feltexter** kan bära en sökväg eller ett filnamn. De når aldrig framsteget, loggen eller databasen.
- **Minnet släpps före varje steg** (`slappMinnet`). Ytan läses in en gång för att prövas, och varje stegs fil för att sparas. Uppmätt behåller Node annars hela ytan, 250 MB, så länge det väntar på Blender. En ny stor läsning före ett steg ska också släppas. Lika mycket som en fil ligger ändå kvar från det första sparade steget, se tabellen under [Blender och Python](#blender-och-python).
- **En yta med bilder på 8 192 punkter ryms inte i maskinens 2 GB.** Linux dödar då ett program i steget kropp, och jobbet faller efter sina försök med koden `okant`. Det gäller ytan som köps med fler detaljer, se [Köpet av vyer och yta](#köpet-av-vyer-och-yta).
- **Proven** ligger i `jobb/dockbygge.test.ts` och kör en påhittad kedja. `skapaByggDocka` tar kedjan, förvalen, programmen och spåren som argument. Hela jobbet med den riktiga kedjan är bara kört för hand, se tabellen under [Blender och Python](#blender-och-python).

## Rörelserna görs klara

Jobbet `baka-rorelser` räknar ut rörelserna för en dockas version. Uppgiften och målet står i [`bakjobb.ts`](../../innehall/dockor/bakjobb.ts) i innehall/dockor: `dealer`, `version` och `rorelser`, som är tom för hela listan. Annars är det valda id:n ur listan eller bland dealerns egna. Målet är `dealer/<id>/version/<nr>`, så en version har ett enda jobb åt gången.

1. Listan är den senaste låsta versionen av `standard-1` i databasen. *Lägg ut* lägger dealerns egna val över samma lista. En rörelse som bara dealern har står inte i den och görs bara när den är vald, se [Dealerns egna](#dealerns-egna-rörelser). Dockans tunga fil läses ur lagret, med versionens handprofil.
2. Det som ska göras är rörelserna som saknas i den högsta bakningen, eller vars rad har andra mått eller en äldre kod.
3. En rörelse i taget: räkna ut, pröva avbrottet, spara filen. Rörelsen görs av `provenUr` i `gor-docka.ts`, som startinnehållet också använder.
4. En rörelse som saknades får sin rad direkt. De som görs om får sina rader i ett enda steg sist.

- **Raderna sparas i egna korta transaktioner,** och inte i `spara`. Ett avbrott lämnar det som är klart läsbart och resten saknat. Skriv inget annat där än raderna från `laggTillBakad`.
- **En rörelse som går att spela försvinner aldrig.** När något görs om står den gamla raden kvar tills alla nya är räknade, och den som inte gick att göra om behåller sin. Vid ett avbrott eller ett fel byts de som hann bli klara. Bara när processen dör mitt i är inget bytt, och då räknar nästa försök om dem.
- **Omförsöket har inget eget minne.** Punkt 2 läses om varje gång. Samma rörelse ger samma fil och samma rad, så inget blir dubbelt.
- **Dealerns person och personens ja prövas när jobbet börjar och före varje fil,** under dealerns lås (`kravDealerperson`). En dealer som har fått sin person sedan jobbet köades får ingen fil till. `sattDealerperson` nekar knytningen så länge jobbet står i kön eller går.
- **Personens ja prövas också i radernas transaktion,** där med `kravPerson`. Använd inte `dealerbevis` där: det tar dealerns lås delat, och `laggTillBakad` tar det ensamt. Två jobb som byter upp sig låser fast varandra.
- **Avbrottet prövas direkt efter räkningen,** som kan ta flera sekunder och inte går att bryta. Koden har 20 s på sig att sluta.
- **Spåren** läses ur mappen i `DEALERWORKER_RORELSEPAKET`, hela paketet en gång, eller ur det privata lagret, en rörelses klipp i taget. Saknas mappen eller har paketet fel form blir det `underlag`.
- **En rörelse som inte går att göra stoppar inte de andra,** till exempel när handen går under filten eller ett av dess klipp saknas i lagret. Den räknas i `gickInte`. Går ingen av dem blir det `underlag`. Svarar inte lagret görs jobbet om.
- **Framsteget är** `{ steg, tal }`: `bakar` med `klara` och `alla`, och sist `klar` som också har `gickInte`. Det som var klart från början räknas i `klara`.
- **Koderna:** `underlag` är också en docka utan tung fil, en docka vars ögon eller mun inte rör sig, en underkänd version och en dealer som är tagen ur bruk. `samtycke` är ett ja som saknas eller en stängd grind. `okant` är en uppgift med fel form, eller en vald rörelse som varken står i listan eller är dealerns egen.
- Filerna är privata, av slaget `rorelser`, och bär personens märke.

### Dealerns egna rörelser

Ett valt id utanför listan slås upp med `lasEgna` i innehall/rorelser, med jobbets dealer som villkor.

- **En annan dealers rörelse, ett okänt id och en vars fil är begärd bort ger samma svar,** `okant`, innan någon fil är läst eller skriven. Ett hål utan rörelse startar därför aldrig en bakning.
- **Ett tomt val är listan,** aldrig de egna. De som redan är bakade följer med i nästa nummer som alla andra rader.
- **Filen** läses ur det privata lagret med `lasPost` och `lasInnehall`, och prövas av `lasEgenfil`. Den ska bära jobbets person. Storleken prövas på raden mot `STORSTA_EGENFIL`, före hämtningen.
- **Nyckeln i den bakade filen räknas ur den egna filens avtryck.** Två kort ur samma film har samma handling och ankare, och hade annars fått samma nyckel. Raden sparas på databasens id. Slå aldrig upp en rörelse på nyckeln.
- **En egen fil som är trasig, för stor eller borta ur lagret** räknas i `gickInte`, som ett klipp som saknas. Svarar inte lagret görs jobbet om.
- **Paketets spår öppnas inte** när bara egna rörelser ska göras.
- Proven ligger i `jobb/egna-rorelser.test.ts`.

## Containern

```
docker build --file tjanster/dealerworker/Dockerfile .
```

Kontexten är repots rot. Avbilden har Node, FFmpeg, Blender, två Pythonmiljöer, koden och dess beroenden. Se [Blender och Python](#blender-och-python).

- **Basen är `node:24.22.3-trixie-slim`, låst med avtryck.** Spelserverns `bookworm` duger inte: där är FFmpeg 5.1, och flaggorna i `film/ffmpeg.ts` är provade i 6.1 och 9.0. Trixie har 7.1. Node ska vara samma version som `engines` i rotens `package.json`.
- **FFmpeg är låst två gånger:** versionen `7:7.1.5-0+deb13u1`, och datumet 2026-12-25 i Debians arkiv `snapshot.debian.org`. Den vanliga källan tar bort en version när nästa kommer, och då hade samma commit inte gått att bygga igen.
- **Byt versionen och datumet tillsammans.** Välj en dag då arkivet har den nya versionen i trixie, och ändra båda i samma `RUN`. Höj `KAPSATT` samtidigt, se [Klippen ur en tagning](#klippen-ur-en-tagning). Jobbet i CI provar resten.
- **Varje paket som `package.json` drar in, i alla led, har två `COPY`:** en för dess `package.json` före `npm ci`, och en för koden efter. Får dealerworkern, eller ett paket den drar in, ett nytt syskon ska det ha båda. `prov/avbild.test.ts` säger vilken rad som saknas.
- **Ignorefilen ligger bredvid,** och Docker läser den i stället för rotens. Rotens utelämnar `innehall`, som behövs här. En ny rad i rotens ska också in här. Hemligheter, Git, prov och `node_modules` följer aldrig med.
- **Inget `ARG`.** En värd kan ge sina miljövariabler som byggargument, och då hade en hemlighet kunnat fastna i avbilden.
- **Ingen öppen port.** Programmet frågar databasen, och ingen ringer till det.
- **Koden ägs av root, och programmet kör som `node`.** Det kan läsa koden men inte ändra den.
- **Avbilden börjar som root, i `som-node.sh`.** Värden monterar disken ägd av root, och där får `node` inte skapa sin mapp. Filen skapar därför mappen i `DEALERWORKER_MAPP`, ger den till `node` och kör sedan kommandot som `node`. Går det inte att byta till `node` körs inget. Startas containern redan som någon annan än root körs bara kommandot.
- **Bara en mapp under `/data` får ny ägare,** aldrig `/data` självt, det som ligger i mappen eller något som nås genom en länk. Saknas disken, eller går den inte att skriva i, körs kommandot ändå, och tjänsten säger själv nej till starten.
- **`/data` är platsen för disken.** `DEALERWORKER_MAPP` är en egen mapp där, till exempel `/data/arbete`. Den har inget förval: glöms disken bort får arbetaren ett nytt namn vid varje start, ingen kan svara för den gamlas mappar, och raderingen av en person väntar för alltid.
- **Tjänsten körs i molnet sedan 1 januari 2027,** se [Utrullningen](#utrullningen). Avbilden säger `NODE_ENV=production`, och där krävs nycklarna. CI har inga, så jobbet kör både kommandot före bytet och tjänsten med `NODE_ENV=development` och filerna på disken.

**Jobbet `dealerworker` i CI** kör `node tjanster/dealerworker/prov/avbild.ts`, som kräver Docker:

1. Bygger avbilden.
2. Läser den: inte root, koden går inte att ändra, rätt Node, ingen port, inga okända variabler och precis Gits filer utan prov.
3. Startar den med en disk som root äger, utan `/data`, med en disk som inte går att skriva i och med en länk på disken. Varken Node eller Blender är root i något av fallen.
4. Skriver och läser en film med FFmpeg, utan nät, och jämför versionen med den låsta.
5. Startar en provdatabas, kör kommandot före bytet utan disken, startar tjänsten med en disk som root äger och stoppar den. Båda ska sluta med 0.
6. Gör den tunga dockan och mäter två lätta varianter av den, med 2 GB minne och en kärna. Raden `Minnesprov:` i loggen har talen. Jobbet blir rött bara om mätningen dör eller tar över 240 s.

Proven ligger aldrig i avbilden. De monteras in när de ska köras där.

**Minnesprovet utan container,** från repots rot. Då är minnet inte begränsat:

```
node tjanster/dealerworker/prov/tung-docka.ts <fil.glb utanför repot>
node tjanster/dealerworker/prov/minne.ts <samma fil>
```

## Blender och Python

De ligger i avbilden för bygget av en dealer, och startas genom `python/kor.ts`, se [Byggkedjan i Python](#byggkedjan-i-python). Jobbet [bygg-docka](#dockan-byggs-av-en-yta) gör det. Mätningen har inget jobb än. Inget hämtas från nätet när containern startar, och proven av dem går utan nät.

| Vad | Plats i avbilden | Version | Källa | Lås | Licens |
|---|---|---|---|---|---|
| Blender | `/opt/blender/blender` | 5.3.0, Linux x64 | `download.blender.org`, annars en av tre speglar | sha256 `dacb8264197a3f7fda6001285a5a506fc97ee943881261c2c3bd63c882f22e05` | GPL 3 eller senare |
| Python | `/usr/bin/python3.13` | 3.13.5, `python3.13-venv=3.13.5-2+deb13u5` | Debians arkiv, samma datum som FFmpeg | Version och datum | PSF |
| Mätningen av bilder och film | `/opt/python/matning/bin/python` | mediapipe 1.2.2, numpy 2.5.4, opencv-contrib-python 5.0.0.93, pillow 13.0.0, och 15 paket som mediapipe drar in | PyPI | sha256 per paket i `python/matning.txt` | Apache 2.0, BSD, MIT-CMU. certifi har MPL 2.0 |
| Bygget av kropp och skelett | `/opt/python/rigg/bin/python` | numpy 2.4.4, scipy 1.17.1, opencv-python 4.13.0.92, pillow 12.1.1 | PyPI | sha256 per paket i `python/rigg.txt` | BSD, Apache 2.0, MIT-CMU |
| Mätmodellerna för ansikte, kropp och händer | `/opt/matmodeller/*.task`, 42 MB | Version 1, `float16` | `storage.googleapis.com/mediapipe-models` | sha256 per fil, i `Dockerfile`, i `python/bygge/lokalt.py` och, för de två som mätningen läser, i `python/kor.ts`. `prov/avbild.test.ts` och `python/prov/kor.test.ts` jämför dem | Apache 2.0 |

- **Blender har flera källor,** för den officiella nekar ibland byggmaskiner i molnet: den svarade 403 i CI:s första körning och lämnade ut filen i nästa. Speglarna står i Blenders egen lista, `mirror.blender.org/<sökvägen>?mirrorlist`. Avtrycket är låset, inte källan: det prövas på varje hämtad fil innan den packas upp, och ger ingen källa rätt fil stannar bygget.
- **Blenders licens gäller programmet.** Det startas som ett eget program och byggs aldrig in i vår kod. Licenstexterna ligger i `/opt/blender/license`. OpenCV-paketen bär egna kopior av FFmpeg (LGPL 2.1) och Qt 5 (LGPL 3).
- **Miljöerna är två** för att mätningen och bygget kräver olika versioner av numpy, pillow och OpenCV, och båda OpenCV-paketen lägger modulen `cv2`. Blender har dessutom en egen Python med eget numpy. Den rörs inte, och inget installeras i den.
- **Inget byggs ur källkod.** Låsfilen har avtrycket för ett enda färdigt paket per rad, för Python 3.13 på Linux x64. Avbilden går därför bara att bygga för `linux/amd64`. Saknas ett paket i listan, eller skiljer ett avtryck, stannar bygget.
- **mediapipe skickar mätvärden till Google när en mätning körs.** Det står i paketets egna uppgifter (Privacy Notice), och dess programbibliotek har adressen `play.googleapis.com/log`. Värdena gäller prestanda och användning. Bilderna stannar på datorn, enligt samma text, och den som använder paketet svarar för samtycket. Vi har inte hittat något sätt att stänga av det i paketet. Jobbet `pythonkedjan` mäter bara en påhittad docka, utan nät.
- **Inget som körs i miljön `matning` når nätet.** Dealerworkern har nät, för databasen, så ett program som den startar har det också. Därför går varje steg genom `python/utan_nat.py`: Linux nekar sedan varje ny socket, för programmet och allt det startar, och det går inte att ångra. Går det inte att stänga startar inget. Starta aldrig miljöns Python på ett annat sätt, inte heller för hand. Proven i containern är undantaget: den är själv utan nät.
- **Munnens förval ligger varken i Git eller i avbilden.** Jobbet hämtar dem ur det privata lagret. Steget mun går inte att köra i produktionen förrän de ligger där, se [Munnens förval](#munnens-förval).
- **Allt ägs av root.** `node` kan köra programmen men inte ändra dem eller installera något.
- **Systembiblioteken** i Dockerfile är de som filerna i Blender och i paketen själva säger att de läser. Blender behöver dem också utan skärm.
- **Lagren ligger före koden,** så att en lokal ombyggnad bara gör om det som har ändrats. CI har ingen cache och bygger allt varje gång.

**Kör dem alltid så här,** genom `steg.ts`, och kedjans steg genom `korSteg` i `python/kor.ts`:

| Program | Flaggor | Varför |
|---|---|---|
| Blender | `--background --factory-startup --disable-autoexec --offline-mode --python-exit-code 1` | Ingen skärm, inga egna inställningar, inga skript ur filen som öppnas och inget nät. Utan den sista ger ett fel i skriptet slutkod 0 |
| Python | `-I -B`, genom `utan_nat.py` | Inget läses ur miljön eller mappen där det startas, och inga filer skrivs bredvid koden. Flaggorna stänger inte nätet, det gör `utan_nat.py`. Program som ett steg själv startar har bara `-B`, men ärver den rena miljön och det stängda nätet |

Blender skriver `Blender quit` sist på stdout. Ett svar från ett skript behöver därför en egen början på raden, som `SVAR `.

**Byta Blender:** ta adressen till den nya versionen och avtrycket ur källans lista `blender-<version>.sha256` i samma mapp. Byt avtrycket och sökvägen i alla källor tillsammans, i samma `RUN`, och se att speglarna har filen. Kedjan kräver 5.3, och en annan serie ska också ändras i `prov/avbild.test.ts`.

**Byta ett Pythonpaket:**

1. Ändra raden i låsfilen. Avtrycket står på paketets sida på PyPI, vid filen för `cp313` (eller `abi3`, eller `py3-none-any`) och `manylinux` `x86_64`. Välj `manylinux_2_28` där den finns.
2. Läs vad den nya versionen kräver, och byt eller lägg till raderna för det den drar in.
3. Är det ett av kedjans egna paket, eller ändras antalet: ändra i `python/prov/lasfiler.test.ts` också.
4. Pröva listan från repots rot, mot en tom mapp utanför repot. Den laddar ner allt för Linux, också på en annan dator:

```
python3.13 -m pip download --require-hashes --only-binary=:all: --implementation cp --python-version 3.13 --abi cp313 --abi abi3 --abi none --platform manylinux_2_28_x86_64 --platform manylinux_2_27_x86_64 --platform manylinux2014_x86_64 --platform manylinux_2_17_x86_64 -r tjanster/dealerworker/python/matning.txt -d <mapp>
```

**Vad molnet måste klara.** Tjänsten finns sedan 1 januari 2027. Talen från CI är ur den första gröna körningen av jobbet `dealerworker` med Blender, den 1 januari 2027. Där hade båda miljöerna Python 3.13.5, med 19 paket i `matning` och 4 i `rigg`.

| Vad | Tal | Hur vi vet det |
|---|---|---|
| Blender, uppackad | 1,3 GB | Mätt, ur arkivet |
| Avbilden, uppackad | 3 060,8 MB. Jobbet i CI blir rött över 4 000 | Mätt i CI |
| Bygget och alla prov av avbilden | 2 minuter och 5 sekunder för hela jobbet, av högst tio minuter | Mätt i CI, utan cache |
| Avbilden, komprimerad | Under värdens gräns på 10 GB | Skattat. Gränsen är läst i värdens dokumentation |
| Minnet när Blender skriver och läser det lilla provet | Högst 434,3 MB | Mätt i CI, raden `Blender:` |
| Minnet när Blender läser den tunga dockan, 339 096 trianglar | Högst 1 206,8 MB i processen och 1 020,6 MB i containern, av 4 295 | Mätt i CI, raden `Blenderminne:`. På Windows, utan minnesgräns, 972 MB |
| Steget kropp på den påhittade dockan, 325 324 trianglar | 52,7 s med en kärna och högst 958,0 MB av 2 147,5 i containern. Hela jobbet `pythonkedjan` tog 3 min 11 s, av högst tio | Mätt i CI, i första körningen av jobbet, raden `Tid och minne:`. På en hårt lastad egen Linux 2,5 till 5 minuter |
| Stegen mun, tal och slut på samma docka | I CI: 29,1, 14,8 och 0,8 s, och högst 416,8, 561,3 och 194,9 MB i programmen. Hela dockan tog 111,9 s med en kärna, varav kropp 67,2 s, och högst 792,1 MB av 2 147,5 i containern. På en hårt lastad egen Linux: 44 till 62, 29 till 47 och 2 till 6 s, när kropp tog 180 till 258 s | Mätt i CI i första körningen med hela dockan, raden `Tid och minne:`, och två gånger på egen Linux med 2 GB och en kärna |
| Hela jobbet `bygg-docka` på samma docka med tre bilder på 4 096 punkter, en yta på 103,7 MB | 7 min 4 s med en kärna: kropp 282,8 s, mun 82,7, tal 37,8, slut 4,7 och versionen 16,0. Högst 1 197,6 MB i containern under kropp och 1 330,8 i slutet, av 2 147,5. Node höll omkring 190 MB av det i början av kropp och 320 till 350 MB efter. Mappen blev 1,3 GB | Mätt på egen Linux med 2 GB, den riktiga kedjan och påhittade förval. Databasen gick utanför. Talen är utan filernas cache |
| Samma jobb med en färgbild på 8 192 punkter, en yta på omkring 245 MB | **Ryms inte.** Med 2 GB dödade Linux ett program i kropp efter 145 s, och jobbet gick tillbaka till kön. Med 8 GB: högst 2 433,3 MB under kropp, 1 905,1 under mun, 1 857,8 under tal, 1 241,3 under slut och 1 918,7 när versionen gjordes. Hela jobbet tog 8 min 51 s. Node höll omkring 240 MB i början av kropp och 440 till 460 efter. Mappen blev 2,4 GB | Mätt på samma sätt |
| Samma jobb hela vägen till en version, på en glesare påhittad yta med 196 840 trianglar | 6 min 8 s på en hårt lastad dator, och högst 956,2 MB. Svaret blev `klar` | Mätt på samma sätt, med 2 GB. De två ytorna ovan fick svaret `for-tung`: deras händer och huvud är så täta att den lätta dockan fick 130 612 trianglar, av högst 100 000 |
| Mätningen av 15 ritade bilder, varav åtta ur två filmer | I CI: 4,1 s med en kärna, och högst 328,2 MB i programmen och 362,3 MB av 2 147,5 i containern. På egen Linux 4 till 8 s och högst 444,9 MB | Mätt i CI i första körningen med mätningen, raden `Mätningens tid och minne:` |
| Hela jobbet `pythonkedjan` med bygget av dockan och mätningen | 6 min 15 s, av högst tio. Bygget av hela dockan tog 171,6 s med en kärna och högst 964,8 MB av 2 147,5 i containern | Mätt i CI, samma körning, raden `Tid och minne:` |
| Mätningen av en film i 1080 x 1920 | 0,2 till 0,3 s per bildruta med en kärna, och högst 452 MB. En minut med 30 bilder i sekunden tar då 6 till 9 minuter. Stegets 30 minuter räcker till ungefär 6 000 bildrutor: drygt tre minuter med 30 bilder i sekunden, och hälften med 60 | Mätt på egen, hårt lastad Linux, med 150 och 600 bildrutor |
| Mätningen av en film i 4K och HLG, som en telefon kan spara den | 0,9 s per bildruta, och högst 1 454 MB av maskinens 2 147,5. Stegets 30 minuter räcker till ungefär 2 000 bildrutor: drygt en minut med 30 bilder i sekunden | Mätt på egen Linux, med 30 bildrutor. Ett foto på 24 megapixel tog 32 s och 482 MB |
| mediapipe 1.2.2 på värdens datorer | Okänt | CI prövar bara GitHubs Linux. Förlagan casino har 0.10.35 i sin container, för att 1.2.2 avbröt när värden byggde den (`NumCPUs`) |

## Byggkedjan i Python

Kedjan gör en köpt yta till en dealer som går att röra. Metoden ägs av games. Här ligger en spegel av den, låst till en commit, och **ingen ändrar en speglad fil för hand**: `python/prov/ta-in.test.ts` fäller det. Delarna i den ordning de körs, samma fyra steg som `BYGGSTEG` i `innehall/dockor/byggformat.ts`:

| Del i `DELAR` | Gör | Går att köra |
|---|---|---|
| `kropp` | Skelett, hudvikter, blinkning, mimik och armbågar på personens egen yta | Ja, `byggKroppen` |
| `mun` | Läpparna skiljs åt. Munhåla, tänder, tunga, käke, blick och leenden | Ja, `byggMunnen` |
| `tal` | Munformerna för tal, och resten av ansiktets uttryck | Ja, `byggMunformerna` |
| `slut` | Underarmens vridleder, axlar, hals och höft, och slutprovet mot standardskelettet och mimikens ordning | Ja, `gorFardig` |
| `matning` | Före de fyra stegen: mäter en persons bilder och film, och väljer bästa bild per vinkel och personens egna miner | Ja, `matPersonen`, se [Mätningen](#mätningen-av-en-persons-bilder-och-film) |
| `prov`, `matprov` | Förlagans egna prov av skelett och vikter, och av mätning och urval. Våra egna prov av `mat_person.py` ligger i `prov/egna` och speglas inte | Ja, `prov/korprov.py` |

**Bygga en docka.** `byggDockan({ yta, ut, beteckning, forval, minbilder, mapp, avbryt, efter, klart })` i `python/kor.ts` går hela vägen, från den köpta ytan till dockans fil med avtryck, antal leder och antal ansiktsformer. Ytan är en enda nät utan skelett i stående A-pose. `beteckning` hamnar i filen: skicka ett id, aldrig ett namn.

| Uppgift | Vad |
|---|---|
| `ut` | En ny mapp. Varje steg får en egen mapp i den, med stegets namn |
| `forval` | Hela sökvägen till [munnens förval](#munnens-förval) |
| `minbilder` | Personens egna miner, `{ min, fil, sha256 }` var, ur [mätningen](#mätningen-av-en-persons-bilder-och-film). Utan dem har alla miner den förvalda storleken |
| `klart(steg, fil)` | Körs efter varje steg, innan nästa startar. Här sparas filen och förloppet |
| `efter: { steg, modell, sha256 }` | Ett steg som redan är klart. Bygget börjar på nästa, så ett omtag gör inte om det som är gjort |
| `avbryt` | Stoppar steget som körs, och inget nytt startar |

Varje steg går också att köra för sig. `byggMunnen`, `byggMunformerna` och `gorFardig` tar filen från steget före med sitt avtryck. Har filen ändrats startar inget, och ett kvitto som inte gäller filen in, filen ut och godkända kontroller nekas. En ny del får sin egen funktion ovanpå `korSteg`.

- **Stegen läser bara** ytan och filen från steget före, munnens förval, personens minbilder, `innehall/rigg` och sin egen kod. Ledlistan och standardskelettet har ingen egen kopia här.
- **Referenskroppen,** `python/bygge/referenskropp.json`, är en påhittad kropp som games har gjort med reglage i ett program. Ingen person är mätt. Steget slut läser två tal i den: höftens bredd, och hur högt över höften roten sitter. Personens egen höftbredd skalar dem.
- **Ytans bild ändras aldrig,** och efter steget kropp är också punkterna och normalerna desamma, byte för byte. Provet kräver det. Steget mun delar huden mellan läpparna.
- **Samma fil in ger samma fil ut.** Provet gör om steget slut och jämför avtrycken.
- **Ett steg som misslyckas** kastar `Stegfel` med det sista som det skrev. Där kan sökvägar stå, så det hör inte hemma i ett svar.

**Ta in en ny version ur games,** från repots rot, med en ren kopia av games på rätt commit:

```
node tjanster/dealerworker/python/ta-in.ts <mapp med games> --fran <hela commiten>
node tjanster/dealerworker/python/ta-in.ts <mapp med games> --fran <hela commiten> --namnlista <fil utanför Git> --skriv
node tjanster/dealerworker/python/ta-in.ts <mapp med games> --fran <hela commiten> --namnlista <fil utanför Git> --utanfor <mapp utanför Git>
```

Den första raden visar bara skillnaden. Den sista skriver bara [munnens förval](#munnens-förval), i mappen utanför Git. Slutkod 0 är att inget skiljer, eller att allt är skrivet. 1 är att något skiljer, och 2 att intaget nekas. Då är inget skrivet.

1. Byt commiten, läs skillnaden och kör med `--skriv`. Namnlistan ska med: kommandot nekar en träff och säger fil och rad, aldrig namnet.
2. Stannar det på en regel i `regler.ts` har förlagan ändrats där. Läs stället och rätta regeln. Antalet träffar är låst, så en regel slutar aldrig gälla i tysthet.
3. Stannar det på en fil som inte står i listan: lägg den i rätt del av `DELAR`. Är det en datafil: läs först var talen kommer ifrån. Mått, medelvärden och exempel från en verklig person läggs i `UTANFOR_GIT`. En ny modul läggs i `moduler`, aldrig en som når nätet.
4. Kör `node --test tjanster/dealerworker/python/prov/ta-in.test.ts`. Jobbet `pythonkedjan` i CI bygger dockan.

- **Kommentarer och fria texter följer inte med.** De kan bära namn, och de hör till förlagan. Varje Pythonfil får i stället en rad om vad den gör. En datafil kan inte bära en sådan rad, så den skrivs som den är. Kod som läser sin egen dokumenttext nekas, för den är borta här.
- **En fil i `UTANFOR_GIT` skrivs aldrig i repot.** Den läses, tvättas och får sitt avtryck i kvittot, med skälet. En fri text i den tas bort med en regel.
- **En skillnad mot games är en regel eller en beställning.** Ska metoden ändras görs det i games, och kommer hit med nästa commit.
- **Kvittot** har commiten, och avtrycken av varje fil före och efter.
- **Hålls utanför:** verktygen som gör grunddockan, köpet av förlagor, som är omskrivet i `jobb/vyer.ts` och `jobb/yta.ts`, och sidorna med rapporter, förhandsbilder och godkännande. Det gör studion här.

**Jobbet `pythonkedjan` i CI** kör `node tjanster/dealerworker/python/prov/kedjan.ts`, som kräver Docker. Alla containrar är utan nät:

1. Bygger avbilden.
2. Visar att sju vägar ut går utan `utan_nat.py` och nekas med den, i båda Pythonmiljöerna.
3. Startar ett steg genom `korSteg` i båda miljöerna, och visar att nätet är stängt för det. Samma steg utan `korSteg` får skapa en socket.
4. Kör förlagans egna prov, i byggets och i mätningens Python, och våra av `mat_person.py`.
5. Gör en påhittad yta ur formler, med känt skelett. Ingen bild och ingen person ligger bakom den.
6. Bygger hela dockan ur den och ur påhittade förval genom `byggDockan`, med 2 GB minne och en kärna. Lederna jämförs med ytans, och den färdiga dockan med standardskelettet, föräldrarna och mimikens ordning. Läpparna ska gå isär när käken öppnas. Raden `Tid och minne:` i loggen har talen, och raderna under den varje steg.
7. Ritar bilder och två filmer av den färdiga dockan, i kända vinklar och med kända miner. Den ena filmen är som en telefons: vriden, och i HLG.
8. Mäter dem genom `matPersonen`, med samma 2 GB och en kärna. Varje vinkel ska få rätt bild, en oskarp kopia blir bara reserv, en bild utan ansikte, en med två och två trasiga filer sägs rakt ut, och steget mun ska mäta de valda minerna. Raden `Mätningens tid och minne:` har talen.

### Mätningen av en persons bilder och film

`matPersonen({ underlag, ut, mapp, avbryt })` i `python/kor.ts` mäter varje bild och varje bildruta i en mapp, och väljer. Metoden är förlagans. `python/mat_person.py` är vår egen: den håller ihop en mätning per fil, urvalet över alla och de valda bilderna.

| Uppgift | Vad |
|---|---|
| `underlag` | En mapp med bara bilder (jpg, jpeg, png, webp) och filmer (mp4, mov, webm, avi, mkv). **Varje fil heter som ett id, aldrig som personen**, för svaret nämner filerna. Annat i mappen nekas. En jpg med en extra bild i samma fil, som en del telefoner sparar, läses som sin första bild. HEIC läses inte |
| `ut` | En ny mapp. Där ligger bara de valda bilderna och `matning.json` efteråt |

| I svaret | Vad |
|---|---|
| `vinklar` | `rakt-fram`, `hoger-25`, `hoger-45`, `vanster-25` och `vanster-45`, med högst tre bilder var och den bästa först. Saknas en vinkel är listan tom. Höger är personens egen högra sida |
| `miner` | Personens egna miner: `blick-upp`, `blick-ner`, `mimik-oppen-mun`, `mimik-slutna-ogon`, `mimik-leende` och `mimik-leende-tander`, de som syns. Utan en bild rakt fram finns inget att jämföra med, och då är listan tom |
| `kallor` | Varje fil som gick att läsa, med antal `bilder`. `medAnsikte` är de med precis ett ansikte, och bara de kan väljas. `flerAnsikten` är de med två eller fler. Är båda 0 hittades inget ansikte |
| `olasta` | Filerna som inte gick att läsa, med skälet. De fäller inte de andra. En full disk, ett minne som tog slut eller ett program som inte svarar är inte filens fel: då faller steget, och jobbet kan göras om |
| `fil`, `sha256` | `matning.json`. Den passar slaget `matning` i `BYGGFILER`, och bilderna slaget `vy` med samma id:n som ovan |

- **En människa väljer.** Den bästa bilden är bara ett förslag. Anmärkningarna vid bilden säger vad som kunde vara bättre.
- **Vidare till munnen:** den valda bilden rakt fram som `{ min: 'rakt-fram', fil, sha256 }`, och minerna ur svaret, i `minbilder`. Där ska ansiktet i vila alltid vara med, och en bild som är ändrad nekas. En min utan bild, eller där inget ansikte hittas, får den förvalda storleken. Munnens kvitto säger vilka som är mätta.
- **Uppgifter om en person:** bilderna och `matning.json` går bara till det privata lagret, och aldrig till en logg, ett prov eller Git. Dörren läser ingen databas, laddar inte upp något och skriver bara i `ut`.
- **Mätmodellerna** ligger i `/opt/matmodeller`. Saknas en, eller har den fel avtryck, startar inget. Filerna läggs aldrig i Git.
- **En film mäts bildruta för bildruta,** så tiden växer med längden, se tabellen ovan. Ett steg får ta 30 minuter, och det gäller allt i mappen tillsammans. Tar det längre faller hela steget med skälet `tid`, och inget svar finns. Den som startar mätningen räknar därför bildrutorna först och nekar för mycket film. Förlagans egna klockor, 600 sekunder för en film och 90 för att läsa dess tider, är borttagna med regler: de tappade en lång film som om den var trasig.
- **Kamerans session,** med sin lista över övningar, läses inte än. Det kommer med 6.7-5.

### Munnens förval

Filen `forval.json` säger hur stora minerna blir när personens egna bilder saknas. Den läggs aldrig i Git, för förvalen bygger på mätningar av verkliga personer.

- **Vid körningen** ger den som anropar hela sökvägen i `forval`, och steget mun läser den ur `MUNNENS_FORVAL`. Avbilden byggs ur repot och kan inte bära filen. Den ligger därför i det privata lagret, och jobbet `bygg-docka` hämtar den till sin egen mapp (`jobb/munnens-forval.ts`), som töms med jobbet.
- **Steget mun går inte att köra i produktionen** förrän ledaren har lagt filen där, med ägarens ja. Tills dess svarar jobbet `forval-saknas` innan något steg startar.
- **Filens id räknas ur avtrycket,** så ingen rad pekar på den. Slaget är `rorelser`, typen JSON, och den har ingen person. Studions rutt för filer lämnar aldrig ut JSON av det slaget. Nya förval får ett nytt avtryck i kvittot, och då ett nytt id: lägg in den nya filen innan koden rullas ut.
- **Avtrycket är låst** i `utanforGit` i `python/kvitto.ts`. Saknas filen, eller är den en annan, säger `byggDockan` nej innan något steg startar. Är munnen redan klar läses den inte.
- **Filen görs** med `ta-in.ts` och `--utanfor`, se ovan. Bara den tvättade filen har kvittots avtryck, inte den som ligger i games.
- **Proven gör egna förval** i `python/prov/pahittade-forval.ts`: samma nycklar och form, men tal ur en enkel formel. De ges som `{ pahittade: <sökväg> }`, och det nekas när `NODE_ENV` är `production`, som i avbilden. Ändras filens form i games ändras de med. Ta aldrig ett tal ur den riktiga filen.

**Lägga in filen.** Kommandot prövar avtrycket, skriver raden och skriver aldrig ut innehållet. Det går att köra flera gånger. Adressen står i `SCOUT_STUDIO_ADRESS`, med rollen `studio`.

```
node tjanster/dealerworker/jobb/lagg-in-forval.ts --fil <forval.json> --filer <filmappen>
node tjanster/dealerworker/jobb/lagg-in-forval.ts --fil <forval.json> --vard <värd> --databas <namn>
```

- Den första är för den egna datorn: filen läggs i filmappen. Både den och förvalen ska ligga utanför varje arbetskopia, och en länk följs innan det prövas (`utanfor-git.ts`).
- Den andra är för en databas som redan finns. Den laddar inte upp något utan svarar med platsen som filen ska ha i det privata lagret. Mot molnet kör bara ledaren den, efter ägarens ja. Saknas filen på platsen är svaret från jobbet fortfarande `forval-saknas`.

## Utrullningen

Kör `node far-rullas-ut.ts` före bytet, i den nya versionen och med tjänstens variabler. Det frågar kön om bytet får ske, skriver inget i databasen och behöver ingen disk. Svaret är en rad utan id:n och adresser.

| Slutkod | Betyder |
|---|---|
| 0 | Ja. Inget betalt jobb pågår eller väntar |
| 2 | Nej. Ett betalt jobb pågår eller väntar, och raden säger vilket. Försök igen senare, eller avbryt det som väntar |
| 1 | Det gick inte att fråga: en variabel saknas, rollen, schemat eller klockan är fel, eller databasen svarar inte |

- **Allt utom 0 stoppar bytet.** Miljön, rollen, schemat och klockan prövas först, med samma kod som i starten. En version som inte kan starta får därför aldrig ett ja, utom i ett fall: lagren öppnas inte här. En nyckel som inte gäller, eller som hör till fel lager, märks först när tjänsten startar.
- **Ett kostnadsfritt jobb hindrar inte.** Den gamla arbetaren lämnar tillbaka det när den stoppas, och den nya kör om det.
- **Ett betalt jobb vars livstecken har tystnat** ger nej tills en arbetare går nästa varv. Då stängs det som misslyckat, när leasen har gått ut, och svaret blir ja. Går ingen arbetare alls står det kvar: starta den gamla versionen igen.
- **Svaret gäller bara när det ges.** Den gamla arbetaren hämtar jobb tills den stoppas och kan ta ett betalt efter svaret. Köpen är avstängda, så det kan inte hända än. Innan de öppnas behövs ett sätt att sluta hämta jobb först.

**På Render.** Tjänsten finns sedan 1 januari 2027, med de här inställningarna. Ledaren rullar ut det som ligger på `main` och säger till efteråt.

| Inställning | Värde |
|---|---|
| Typ | Bakgrundstjänst, en instans, med `tjanster/dealerworker/Dockerfile` och repots rot som kontext |
| Utrullning | För hand, aldrig av sig själv vid en merge |
| Kommando före bytet | `sh som-node.sh node far-rullas-ut.ts` |
| Startkommando | Tomt, så att avbildens eget gäller |
| Disk | På `/data`, med `DEALERWORKER_MAPP` som en mapp i den, aldrig `/data` självt |
| Tid från stopp till avslut | Minst 120 s. Ett stopp får ta 105 s, se [Reglerna](#reglerna) |

**Före den första starten i molnet** (gjort 1 januari 2027, och gäller igen för en ny tjänst):

1. Det privata lagret, det publika lagret som sidorna läser ur och en nyckel till vart och ett finns.
2. Databasens filer till och med `071` är körda.
3. Tjänsten har `DEALERWORKER_DATABAS_URL`, `DEALERWORKER_MAPP`, `DEALERWORKER_PRIVAT_NYCKEL`, `DEALERWORKER_PRIVAT_VARD`, `DEALERWORKER_PUBLIK_NYCKEL` och `DEALERWORKER_PUBLIK_VARD`. `NODE_ENV` står i avbilden och sätts inte.
4. `DEALERWORKER_PRIVAT_VARD` är jämförd med det privata lager som studion laddar upp till.
5. Tjänsten har varken `DEALERWORKER_FILMAPP`, `DEALERWORKER_RORELSEPAKET` eller något av paketets egna namn, se [Molnets lager](#molnets-lager). Koppla därför inte lagren till den med leverantörens färdiga variabler.

I loggen står då `lagren_provade` och sedan `startad`, utan `stadning_avstangd`. Står `lagret_obekraftat` emellan gick lagret inte att bekräfta mot registret: stoppa tjänsten och jämför värden igen. Annars står `start_nekad` med en kod, och en mening om varför. **Från den starten tas filer bort på riktigt,** en gång per dygn och vid varje radering av en person.

Tjänsten startade på den nya disken, och kommandot före bytet fick samma variabler som tjänsten. Det körs utan disken, och det gör inget. `sh som-node.sh` står i kommandot för att vi inte vet om värden kör det genom avbildens början: gör den det ändrar orden inget, och annars hade kommandot kört som root.

## Lägga till en jobbkod

1. Typen ska finnas i kön, se [grund/jobb](../../grund/jobb/LAS-MIG.md).
2. Skriv koden som en `Jobbkod` i `jobb/<typen>.ts`, och lägg den i listan i `jobb/index.ts`. För `radera-person` är det en `Jobbkod<Raderingslager>`, och för `kapa-tagning` en `Jobbkod<Klipplager>`. Bara typer i listan hämtas.
3. Läs databasen genom `db`, men skriv bara i `las` och `spara`. `las` tar låsen på person och dealer. `spara` skriver resultatets rader, i samma transaktion som avslutet. Faller något där sparas inget. `avbryt` är redan brutet när de körs. Undantagen är `radera-person`, `baka-rorelser`, `kapa-tagning` och `bygg-docka` som sparar rörelserna, klippen och stegen medan det går, filernas rader i `las-tagning`, `kopa-vyer` och `kopa-yta`, och raden för en ny fil, som `sparaFil` i `jobb/filer.ts` skriver innan filen sparas.
4. Skicka `avbryt` vidare till allt som tar tid, och pröva den i egna slingor. Vänta in allt du startar: faller en gren av flera fortsätter de andra tills de själva slutar.
5. Kan jobbet inte göras: kasta `Jobbstopp` med en kod ur `FELKODER`. Sätt `omtag` bara när ett nytt försök kan gå bättre. Ett annat fel blir `okant` utan omtag, om det inte kom ur databasen eller fillagret.
6. Ett försök kan ha avbrutits var som helst, så koden ska tåla att köras om från början. Mappen är alltid tom då.

## Köpa hos en leverantör

Ingen riktig leverantör finns. `leverantor/film.ts` och `leverantor/modell.ts` är klienter utan ledning: den som skickar frågorna vidare till tjänsten finns bara i proven, som en påhittad tjänst i minnet. Vad som ska vara klart innan köpen öppnas står i [grund/jobb](../../grund/jobb/LAS-MIG.md#öppna-spärren).

| Lås | Var |
|---|---|
| Ingen prislista, inget tak, och bara två betalda typer | `grund/jobb`, prövat i dess `prov/kop-avstangd.test.ts` |
| Ingen koppling till en tjänst, och inget svar på vad som är beviset för en persons ja. `jobb/index.ts` lägger in de två jobbkoderna utan dem. Saknas något av dem slutar jobbet med `leverantor` innan något läses | Här, prövat i `prov/leverantor.test.ts` |

`prov/leverantor.test.ts` faller också om en fil läggs till i `leverantor/`, om något i den eller i köpens jobbkoder når nätet, om programmet läser filmklienten eller om en betald typ till får en kod.

**Jobbkoden**

- Den läser filerna med `lasUnderlag(val, filer)` och köper sedan med `skickaTillLeverantor(val, leverantorer)`. Den anropar aldrig `skickaKop` eller leverantörens `skicka` själv: då prövas varken personens ja eller filerna. Grinden läses ur processens miljö, och ingen kan skicka med ett eget svar.
- Svaret är leverantörens nummer. Allt annat är ett `Jobbstopp` utan omtag, se tabellen. Fånga det inte, och försök aldrig igen i koden.
- Köpet säger vilken leverantör det gäller. Nyckeln i `leverantorer` är samma namn som i prislistan.

| Kod | När |
|---|---|
| `samtycke` | Personens ja saknas, eller en fil hör till någon annan än köpets person. En fil utan märke som ändå hör till någon nekas alltid. En fil av slaget `personer` nekas om den inte är en vald vy i köpets eget öppna bygge, om den är beviset för ett ja, och om ingen kan svara på det |
| `underlag` | En fil saknas, är på väg bort, är trasig eller ligger inte i det privata lagret. Bara PNG, JPEG, WebP och MP4, högst 50 MB tillsammans. En bild ska gå att läsa till slutet och ha högst 100 megapixel |
| `leverantor` | Köpet har en person och grinden är stängd, svaret är nej eller oklart, eller taket är borttaget eller sänkt |

Grinden, personens ja och filernas person prövas i samma transaktion som sparar köpet. Ett nej där skickar inget.

**En bild går iväg utan sina uppgifter.** `lasUnderlag` vrider den rätt och skriver om den, för en kamera eller ett bildprogram kan ha lagt namnet, platsen och en text i filen. Originalet i lagret är orört. **En film skickas som den är,** med sina uppgifter. Ingen jobbkod skickar någon än, och innan filmköpen öppnas ska också filmen tvättas.

**Beviset för personens ja skickas aldrig.** Det bär namn och underskrift eller röst, och ja:et gäller bara bilder, filmer och dockan. Beviset är alltid av slaget `personer`, men det är personens egna bilder också, och ingen dörr skiljer dem åt. Därför nekas hela slaget, med ett enda undantag: en vy som en människa har valt, i det öppna bygge som payloaden pekar ut och som hör till köpets dealer. Det läses i samma transaktion som sparar köpet. Någon kan ha valt beviset som en vy. Därför frågar `kravFiler` också `arBevis`, och utan den går ingen fil av slaget. Bara proven har en: den riktiga ska vara dörren `arSamtyckesbevis` i `innehall/personer`, som inte finns än. Den som kopplar in tjänsten ger båda i `Kopval`.

**Klienten**

- **Referensen är köpets id** och följer med beställningen. En leverantör som inte går att fråga på vår referens duger inte: då går ett tappat svar inte att reda ut.
- **Beställ en gång, leta sedan.** Är svaret borta, sent eller oläsligt frågar klienten med `leta`, inom samma signal. Den beställer aldrig igen. Hittas inget kastar den, och köpet blir oklart.
- **`saknas` är inte ett bevis** för att inget köptes. Beställningen kan komma fram senare.
- **Också ett nej prövas med `leta`.** Leverantören kan ha tagit emot beställningen och ändå svarat med ett fel. Finns den där är köpet skickat med sitt nummer. Går det inte att fråga blir köpet oklart.
- **Ett nej till en beställning med filer blir aldrig säkert.** `{ svar: 'nekad', ingetKvar: true }` svaras bara när leverantören har sagt nej, har svarat att den inte har vår referens och inte kan ha kvar något av underlaget. Har den fått en fil går det sista inte att veta. Raderingen av en person frågar aldrig leverantören om ett nekat köp.
- **Ett belopp som inte går att läsa blir aldrig 0.** På ett lyckat köp är det ett fel. På ett misslyckat är det `krediter: null`. Bara tjänstens eget ord för misslyckat räknas, i ett svar 200 med köpets nummer: ett uteblivet svar, 408, 425, 429 och 5xx är en ny fråga, vad som än står i svaret. Krediter är hela tal, och klienten räknar inga belopp.
- **Ett fel bär bara koden,** aldrig leverantörens text, numret eller referensen.

## Köpet av vyer och yta

Dockans yta görs av tre köp, ett per jobb. Mellan dem väljer en människa. Payloaden är `{ bygge, steg, filer }`, och ytan får också ha `detalj`.

| Jobb | Steg | Skickas, i ordning | Kommer tillbaka | Krediter |
|---|---|---|---|---:|
| `kopa-vyer` | `front` | `rakt-fram`, `hoger-25`, `hoger-45`, `vanster-25`, `vanster-45` | En bild, vinkeln `front` | 12 |
| `kopa-vyer` | `vyer` | `front`, `hoger-45`, `vanster-45` | Tre bilder, `vy-1` till `vy-3` | 12 |
| `kopa-yta` | `yta` | `front`, sidan och ryggen. De två sista är valda bland `vy-1` till `vy-3` | En GLB av slaget `yta` | 30, med `detalj` 40 |

Krediterna är lästa i games och står inte i koden. De läses om hos tjänsten innan prislistan skrivs. Taken ska vara 100 krediter per köp och 400 per dygn.

1. Saknas kopplingen, `arBevis`, adressen eller nyckeln blir det `leverantor`, innan något läses. Har köpet en person och grinden är stängd blir det samma kod, innan någon bild läses.
2. Payloadens filer ska vara exakt byggets valda vyer i tabellens ordning, i ett öppet bygge med köpets dealer och person. Annars `underlag`. Har någon valt om sedan köpet godkändes skickas alltså inget.
3. `lasUnderlag` läser filerna, och `skickaTillLeverantor` köper. Där prövas grinden, personens ja, valet och taket en gång till.
4. `hamtaKopet` frågar tjänsten var femte sekund, hämtar filerna och prövar dem: alla eller ingen. Kommer inget svar, eller är tjänsten upptagen eller nere (408, 425, 429 och 5xx), frågar den så länge jobbet har tid. Efter fem svar i rad som inte går att läsa ger den upp.
5. Filernas rader skrivs före filerna, med personens märke. Id:t räknas ur köpet och innehållet, så en hämtning till ger samma filer.
6. `las` tar låsen på person och dealer, sparar filerna i bygget och avslutar köpet, allt i en transaktion. Ingen fil blir vald av sig själv.

- **Inget köps om.** Tar tiden slut (30 och 60 minuter), stoppas jobbet eller faller något efter köpet, står köpet kvar som skickat med sitt nummer. `hamtaKopet` hämtar det då från ett `red-ut-kop`, med köpets egen payload. Den avslutar köpet i `las`, för ett `red-ut-kop` måste göra det före `klart`.
- **En bild duger** när den går att läsa till slutet som PNG, JPEG eller WebP, inte rör sig, har minst 32 punkter på varje sida, högst 40 megapixel och högst 20 MB. Två lika bilder duger inte.
- **En yta duger** när filen är en hel GLB med bara trianglar och minst en färgbild, utan skelett och klipp, och högst 250 MB.
- **Ett köp utan fil är ändå klart.** Jobbet lyckas, köpet är misslyckat med beloppet som drogs, och framsteget är `{ steg, tal: { krediter } }`. Är beloppet okänt sparas null på köpet, det räknas med högsta priset i 24 timmar, och `tal` är tomt. Skärmen gör meningen:

| Steg | Betyder |
|---|---|
| `misslyckades` | Tjänsten kunde inte göra det |
| `misslyckades-okant-belopp` | Tjänsten kunde inte göra det och sa inte vad det kostade. Visa aldrig 0 |
| `duger-inte` | Det som kom hem var trasigt, för stort eller för få. Inget är sparat |
| `sparas-inte` | Personen raderas. Inget är sparat i bygget. Köpet är avslutat, men raderingen väntar tills tjänsten har raderat sitt och beviset står på köpet. Den koden finns inte än (6.8-2) |
| `over-priset` | Filerna är sparade, men tjänsten drog mer än det högsta priset som godkändes |

- **Drogs mer än det högsta priset** står skillnaden i `tal.over`, vilket av stegen det än är. Det verkliga beloppet sparas på köpet och räknas mot dygnets tak. Köpet är redan gjort, så det går inte att neka.
- **Annars är steget** `vantar`, `hamtar` eller `sparar`, utan tal.
- **Koderna:** `leverantor` är också ett lyckat köp med ett belopp som inte går att läsa. Det blir aldrig 0: köpet står öppet och räknas med högsta priset. `samtycke` efter köpet betyder att ja:et till att bygga saknar sin bevisfil. Också då står köpet kvar.
- **Stängs grinden medan tjänsten arbetar** hämtas inget hem om en person. Jobbet slutar med `leverantor`, och köpet står kvar med sitt nummer tills grinden är öppen igen. Raderas personen avslutas köpet ändå.
- **Ett återkallat ja till leverantören** stoppar nya köp, men det som redan är köpt hämtas hem. Det som ligger kvar hos tjänsten tas bort med klientens `radera`.
- **Filernas rader skrivs före `las`, i en egen kort transaktion,** av samma skäl som i `las-tagning`. Skriv aldrig något annat där.

## Prov

`node prov/databas/kor.ts tjanster/dealerworker` kör allt. Molnets lager prövas mot `prov/pahittat-moln.ts`: leverantörens riktiga paket med ett utbytt nät och påhittade nycklar, så inget prov når leverantören. `prov/hjalp.ts` köar jobb som rollen studio och läser facit som admin. `prov/hjalp-leverantor.ts` lägger in köp, personer och filer, och `prov/pahittad-filmtjanst.ts` och `prov/pahittad-modelltjanst.ts` är tjänsterna som proven styr. De slår aldrig ihop två beställningar med samma referens, så ett dubbelt köp syns.

## Bordets fil

```
node tjanster/dealerworker/jobb/latt-bord.ts <casinos standardbord_live.glb> <mapp utanför repot>
node prov/klick/provsida.ts --filer <samma mapp>
```

Det första kommandot skriver `bord.glb` i mappen och säger hur tung den blev. Det andra visar bordet.

- Bara delar som heter `bord_` i källan följer med. Kort, sko, slask och markeringar faller bort.
- Delarna flyttas till bordets koordinater och slås ihop till ett nät per material: `filt`, `lader`, `tra` och `massing`. Vad filen ska uppfylla står vid `Bordsmaterial` i `innehall/bord/format.ts`.
- Filten vänds uppåt och tappar sin färgbild. Färgen kommer ur bordet som visas. Lädret blir mörkt och listen lime.
- En fil som inte stämmer med `MATT` skrivs aldrig. Kommandot säger då vad som är fel. Rätta källan eller kommandot, inte kontrollen.
- Högst 1,5 MB, och bilder i WebP på högst 1024 punkter.

3D-filer läggs aldrig i Git. Kommandot vägrar skriva i repot.

## Startinnehållet

```
node tjanster/dealerworker/jobb/startinnehall.ts --filer <mapp utanför repot> --konto <Scoutkontots id> --bilder <mapp med rummens bilder> --docka <dockans mapp> --film <filmens mapp>
```

| Flagga eller miljövariabel | Är |
|---|---|
| `--bilder` | Mappen med rummens bilder. Utan den saknas rummen |
| `--docka` | Dockans mapp, som `gor-docka.ts` har gjort. Utan den läggs varken rörelserna, schemat eller dockan in |
| `--godkann-dockan` | Godkänner dockan i kontots namn. **Skriv den först när någon har tittat på henne** |
| `--film` | Filmens mapp, som `prov/klick/filma-dockan.ts` har gjort av samma docka. Utan den läggs varken filmdealern eller hennes scen in, och svaret säger inget om dem |
| `--godkann-filmen` | Godkänner filmerna i kontots namn. **Skriv den först när någon har sett dem** |
| `--bord` | Bordets 3D-fil, eller mappen som `latt-bord.ts` skrev `bord.glb` i. Utan den läggs bara borden utan fil in, och svaret säger inget om filen |
| `SCOUT_STUDIO_ADRESS` | Databasens adress med rollen `studio`. Skrivs aldrig ut |
| `NODE_EXTRA_CA_CERTS` | Databasens certifikat. Node läser den själv |
| `SCOUT_RUMSBILDER` | Reserv för `--bilder`. Läses inte med `--vard` |

- **Bara den egna datorn,** utom med `--vard`, se nedan. Kommandot nekar en annan värd än `localhost` och `127.0.0.1`, en annan roll än `studio`, `production` och en filmapp i repot.
- **Svaret är en rad per sak:** *inlagd*, *fanns redan*, *saknas* eller *väntar* med skälet. Ett rum som saknas är inget fel, och resten läggs in.
- **Kör det hur många gånger som helst.** Id:na är fasta. En fil som är borta eller trasig skrivs på nytt. En borttagen bild kommer aldrig tillbaka.
- **Annat innehåll på samma id stoppar kommandot.** Det gäller också rummets bild: ett nytt avtryck i listan är annat innehåll. Ändra aldrig en rad som redan är inlagd. Ett ändrat bord eller rum får ett nytt id i sin lista, och en ändrad startscen en ny version. Har studion redan en egen version på det numret står den kvar, raden säger det och resten läggs in.
- **Riggen och dealern** står i `dealern.ts`. Riggens fil är ledlistan i repot, så bara dess rad skrivs. Dealern är ett utkast tills dockan är godkänd, och har studion bytt dess namn står det kvar. En ny ledlista ger en rigg till.
- **De tre scenerna med dockan** står i `dockscener.ts`: Takvåningen med Casinogrön, Brasrummet med Vinröd och Akvariet med Nattblå. De läggs in sist och pekar fast på dealerns version 1, bakning 1 och version 1 av schemat standard-1. En ny docka eller ett nytt schema får en ny scenversion i listan, aldrig ett ändrat nummer. Version 2 är upptagen: den är samma scen med bordets 3D-fil.
- **En scen väntar** tills rummet är inlagt, dockan är godkänd och bakad och schemat finns. Raden säger vad som fattas, och inget låses. Resten av startinnehållet läggs in ändå.
- En bild måste ha samma avtryck som i `innehall/bakgrunder/rummen.ts`. Annars gäller inte källan och licensen.
- Filen skrivs före raden. Är rummet bredare än 2048 punkter görs också en bild för telefonen.
- Ett nytt slag får en egen fil i `jobb/startinnehall/` och en rad i `laggInUtanFiler`, eller i `laggInMedFiler` om det har filer.
- Kommandot tilldelar ingen scen och lägger inte ut något spel. Vägen dit provas i `innehall/scener/prov/hela-vagen.test.ts`.

### Dockan

`dockan.ts` läser mappen: en lätt 3D-fil, en bakad fil per rad i `FORSTA_RADERNA` och `docka.json`.

- **Hela mappen prövas innan något skrivs,** också innan borden läggs in. Varje bakad fil paras med sin rad på handling, mål, ankare med version och antal rutor. En rad utan fil, en fil för mycket, en trasig fil och en fil för en annan docka stoppar kommandot. Meningen säger aldrig ett filnamn.
- **Rörelserna är paketets** och har ingen dealer. Deras fil är paketets lista i repot, så inget spår ur paketet lämnar datorn. Rättigheten är `unclear` tills studion ändrar den.
- **Schemat låses aldrig före sin docka.** Rörelserna och schemat är en transaktion, och dockan, hennes bakning och godkännandet nästa.
- **En fil som är gjord om stoppar kommandot,** när dockan redan är inlagd. Det gäller också en ny lista ur ett nytt paket. En ny docka blir nästa version.
- **Kommandot ser inte hur dockan ser ut.** Titta därför på henne med provsidan före `--godkann-dockan`. En låst scen går inte att ändra efteråt.

### Filmdealern

`filmdealern.ts` läser filmmappen och lägger in *Standarddealern på film*: samma docka som en egen dealer av slaget film, utan person. Scenen heter *Filmscenen* och har bakgrunden Studio, som inte har någon bild.

- **Hela mappen prövas innan något skrivs,** med `lasFilmmapp`. Meningen säger aldrig ett filnamn.
- **Två filer per klipp går till det publika lagret:** filmen och kortspåret. Spårets fil har bara `Kortspar`, aldrig resten av uppgifterna. Tagningen är källan och lämnar aldrig mappen.
- **En annan film på samma version nekas** med en mening, och ingen rad ändras. Också en film som är gjord om av samma docka är en annan. Nya filmer får ett nytt nummer i både `KLAR` och `FILMSCENEN`.
- **Allt väntar** tills dockans rörelser och schemat finns, och scenen väntar tills filmerna är godkända.
- **Scenen går inte att lägga ut än.** `provaScen` nekar varje film, och den går bara att se i studion. Dealern blir kvar som utkast, för statusen ägs av `innehall/dockor`.

### Bordet med 3D-fil

`bordsfilen.ts` läser filen efter `--bord`. Utan en sådan fil ser spelaren ett platt bord.

- **Filen prövas innan något skrivs,** med samma kontroll som `latt-bord.ts`: måtten, materialen och högst 1,5 MB. En fil som inte duger stoppar kommandot med en mening.
- **Ett bord som är sparat ändras aldrig.** De fyra borden utan fil står kvar, och filen ger fyra nya rader med samma namn och färger. Radens id räknas ur bordet och filens id. En ny fil ger alltså fyra rader till.
- **De tre scenerna med dockan får version 2,** lika med version 1 utom bordet. Ett nytt spel får den senaste versionen. Ett spel som redan visar version 1 fortsätter med den.
- **Har scenen redan en annan version 2,** från studion eller med en annan fil, står den kvar och raden säger det. Lägg då ut scenen från studion.
- **Startbordet och Filmscenen får inte filen.** Demokommandot lägger ut Startbordet i versionen ur `startscen.ts`, och det nekas när det finns en nyare. Filmscenen går inte att lägga ut än.

### En databas som redan finns

Mot molnet kör bara ledaren det, efter ägarens ja.

```
node tjanster/dealerworker/jobb/startinnehall.ts --vard <värd> --databas <namn> --konto <Scoutkontots id> --lager <det publika lagrets värd> --bilder <mapp> --docka <mapp> --film <mapp>
```

- **Utan `--lager`** läggs bara det in som inte har någon fil i ett lager: borden, skon, slasken, de fasta bakgrunderna, riggen, dealern och startscenen, i en transaktion. Faller något läggs inget in. Så läggs startscenen in där demokommandot ska köras. `--bilder`, `--docka`, `--film` och `--bord` nekas, och dockan och de tre scenerna väntar.
- **Med `--lager`** läggs också rummen, borden med 3D-fil, dockan, de tre scenerna och filmdealern in. Varje fil läses på sin publika adress och jämförs med den på datorn innan raden skrivs. Saknas den, eller är den en annan, säger raden att den inte finns i lagret än, och ingen rad i databasen pekar på den.
- **Kommandot laddar aldrig upp något** och behöver ingen nyckel till lagret.
- **Målet anges två gånger.** `--vard` och `--databas` ska vara exakt de i adressen, och databasen ska själv svara samma namn och rollen `studio`. Annars blir det nej innan något skrivs. Målet är den första raden i svaret.
- `--filer` nekas. En värd som inte är den egna datorn kräver `sslmode=verify-full`.

**Vägen till molnet, i fem steg:**

1. Gör dockans mapp: `node tjanster/dealerworker/jobb/gor-docka.ts <basdockans 3D-fil> <mapp med uppackat paket> <dockans mapp> --namnlista <fil utanför Git>`. Välj en ny, tom mapp varje gång. Är slutkoden 1 är något över sin gräns: läs *Över gränsen* innan mappen används.
2. Titta på henne: `node prov/klick/provsida.ts --docka <dockans mapp>`.
3. Kör mot en databas på den egna datorn, med `--filer`, `--bilder`, `--docka` och `--godkann-dockan`. Alla tre scenerna ska bli *inlagd*.
4. Ladda upp allt i `public/` i filmappen till det publika lagret, med samma sökvägar och rätt filtyp. `.gz` är `application/gzip`.
5. Kör mot databasen som redan finns, med `--lager`, samma två mappar och `--godkann-dockan`. Stanna på samma dator: telefonens bild blir inte alltid likadan med en annan version av bildverktyget.

Ska filmdealern med görs hennes mapp mellan steg 2 och 3, se [Filma dockan](#filma-dockan). Steg 3 och 5 får då också `--film` och `--godkann-filmen`, med samma mapp. Filma inte om däremellan.

Ska bordets 3D-fil med görs den före steg 3, se [Bordets fil](#bordets-fil). Steg 3 och 5 får då också `--bord`, med samma fil. Det går också att göra efteråt, i en databas som redan har allt annat: kör steg 3 till 5 igen, med `--bord` som enda val efter `--filer` och `--lager`. I steg 4 är det då bara filen under `bord/` som laddas upp, som `model/gltf-binary`.

## Filma dockan

```
node prov/klick/filma-dockan.ts --ut <ny mapp utanför repot> --docka <dockans mapp> --filer <mapp med bord.glb>
```

Dockan filmas av datorns Chrome i en enda tagning, fyra hela givar i följd: kort 1 till plats 1 till 4. Tagningen kapas där hon är vid skon, så klippen går att spela i vilken ordning som helst. Kommandot, flaggorna och hur man tittar på filmen står i `prov/klick/LAS-MIG.md`.

| Ur `./filma` | Är |
|---|---|
| `planeraTagning(docka)` | Tagningens uppgift, snitten, rutorna att rita och klippen med sina uppgifter. Allt kommer ur dockans bakade filer |
| `filmaDockan(val)` | Ritar rutorna med `rita`, skriver tagningen, kapar den och skriver mappen. Ger en `Filmpost` |
| `lasFilmmapp(mapp)` | Posten och klippen ur en hel mapp. Kastar `Stopp` med en mening när något saknas eller inte stämmer, och säger aldrig vad mappen heter |
| `Ritare` | Det som ritar en ruta: RGBA, den översta raden först och färgen gånger täckningen. Skickas in, så att dealerworkern aldrig når en webbläsare |
| `Filmpost`, `Filmklippsfil` | Innehållet i `tagning.json`, och ett klipp med sin film och sina uppgifter |

| Fil i mappen | Är |
|---|---|
| `tagning.mp4` | Hela tagningen, källan till klippen |
| `tagning.json` | En `Filmpost`: uppgiften, snitten och avtrycket på varje film |
| `<namn>.mp4` | Ett klipp, med masken i den undre halvan av bilden |
| `<namn>.json` | Klippets uppgifter med kortspåret, en `Uppgiftsfil` i `innehall/filmklipp` |

- **Hel eller inte alls.** Allt skrivs i en mapp bredvid och får sitt namn sist. En film som redan låg där är orörd om något faller, och en mapp med något annat i skrivs aldrig över.
- **Samma docka ger samma filer,** på samma dator och med samma Chrome och FFmpeg. Med `--grafikkort` lovas det inte.
- **En film hör till sin docka.** Görs dockan om ska hon filmas om. Startinnehållet prövar att klippens rörelser finns, men märker inte om filmen är gjord av en annan docka med samma rörelser.

## Starta ett program

Alla program startas med `korProgram`, `textUr` eller `raderUr` i `steg.ts`, aldrig med `spawn` direkt.

- **Miljön är tom** så när som på det programmet behöver för att starta. Workerns adresser och nycklar följer inte med. Behöver programmet något mer skrivs det i `miljo`.
- **`mapp` är jobbets egen mapp.** Den är också programmets hemmapp och dess plats för tillfälliga filer, så att allt försvinner med jobbet.
- **`tid` skrivs alltid ut.** Tar tiden slut, eller avbryts jobbet, dödas programmet och allt det har startat.
- **`textUr` är för korta svar,** högst 1 MB. Växer svaret med filen tar du `raderUr`: den ger en rad i taget, och du skriver själv ut taket. Över taket är skälet `for_manga_rader`.
- **Ett fel är ett `Stegfel`** med ett skäl. `logg` är det sista programmet skrev. Där kan filnamn stå: spara det aldrig i databasen.

## Filmer

| Funktion | Gör |
|---|---|
| `lasFilm` | Mått som filmen visas, antalet rutor, takten, om den är jämn, och om filmen har ljud. Läser hela filmen |
| `medRutor` | Ger rutorna från och med den första till och med den sista, räknat från 0. En bit är en ruta |
| `skrivFilm` | Skriver en H.264-film av rutor, utan ljud och utan uppgifter ur källan |

- **Rutor räknas, aldrig sekunder.** Därför stämmer de också i en film med ojämn takt. En ruta långt in tar längre tid att nå.
- **`lasFilm` tar långa filmer,** upp till omkring sju timmar med 60 rutor per sekund.
- **`medRutor` skalar** till det mått du ger. Ta måtten ur `lasFilm`, så blir det filmens egna.
- **Kommer det färre rutor kastar strömmen,** innan mottagaren är klar. Skriv därför alltid resultatet inne i `gor`.
- **Bara MP4, MOV, MKV och WebM från disken.** En spellista nekas, vad den än heter.
- **`skrivFilm` ger filen dess namn sist.** Finns filen är den hel.
- **`tradar` låser antalet trådar i `medRutor` och `skrivFilm`.** Samma rutor ger samma byte på en annan dator bara då. Utan den väljs antalet efter datorn, och det går fortare.
- **Flaggorna ska finnas i både FFmpeg 6.1 och 9.0.** CI har 6.1.1. Proven ligger i `prov/klick/startat/film` och kräver `ffmpeg` och `ffprobe` på datorn. Kontrollen av jämn takt provas utan dem i `film/ffmpeg.test.ts`, och jobben runt `lasTagningsfilm` och `kapaFilmen` i `jobb/las-tagning.test.ts` och `jobb/kapa-tagning.test.ts`.
