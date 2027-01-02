# Spelservern

Tar emot spelarnas kommandon, kör bordens klocka och skickar läget till dem som sitter vid bordet. Den enda processen som ändrar ett saldo, och det gör den genom plånbokens dörr.

| Fil | Innehåll |
|---|---|
| `start.ts` | Processen. Den enda filen som läser miljön och kopplar in slumpen |
| `server.ts` | Dörren `@scout/tjanster-spelserver`: `skapaSpelserver`, alltid med de riktiga delarna. Den enda filen med `createServer` |
| `rutter.ts` | De sex vägarna över HTTP, var och en `skyddad()` eller `oppen()` |
| `spellista.ts` | En post per speltyp. Den enda filen som importerar `@scout/spel-*` som kod |
| `skobevis.ts` | Chefens och bolagets rutt för skons bevis, med samma fråga och samma svar |
| `bokkontroll.ts` | Driftkontrollen av bokföringen: när den går, det senaste utfallet och chefens rutt |
| `miljo.ts`, `startkontroll.ts` | Prövningen av miljön, databasen och den egna servern före start |
| `uppgradering.ts` | `kopplaServer`: ingressen före varje anrop och varje uppgradering. Den enda lyssnaren på `request` och `upgrade` |
| `avstangning.ts` | Ordningen vid stopp |
| `logg.ts`, `karnsumma.ts` | De tillåtna loggraderna och koden för ett okänt fel, och summan över filerna som avgör spelet |
| `typer.ts` | Typerna som filerna delar |
| `Dockerfile` | Avbilden som värden bygger och kör, se [Avbilden](#avbilden) |
| `kanal/tilltrade.ts` | `provaBindning`, den enda prövningen av tillträdet, och `behorig` under låsen |
| `kanal/bolagsbord.ts` | `arBolagetsBord`: står bordet hos ett bolag där den inloggade är aktiv medlem? |
| `kanal/kommando.ts`, `kanal/http.ts` | Kommandots kropp och felkoder, och vägen mellan Nodes anrop och `Request` |
| `kanal/anslutning.ts`, `kanal/bordskanal.ts` | Handslaget med sina tak, och vilka som lyssnar på ett bord |
| `kanal/ursprung.ts`, `kanal/tjanst.ts` | Den publika adressen som enda ursprung, och det som håller ihop kanalen |
| `bordsbild/bordsbilder.ts` | När en bild av bordet byggs, läsningarna och raderna i loggen, se [Bordsbilden](#bordsbilden) |
| `bordsbild/bilden.ts` | Det bilden visar, räknat ur synliga lägen. Ren kod |
| `bordsbild/spelarna.ts` | Spelarens referens, namn och historik, i minnet |
| `bordsbild/sandning.ts` | Bilden som väntar, versionen och avslagen |
| `bordsbild/anrop.ts` | Ett anrop till Sprites, för bilden och för glömskan |
| `glomska/kommandot.ts` | Formen på glömskans kommando och svar, se [Glömskan](#glömskan) |
| `glomska/glomskan.ts` | Tar emot begäran: raden i kön, historiken och tiden mellan två |
| `glomska/sandaren.ts` | Varvet som tömmer kön, omförsöken och raderna i loggen |

## Starta

| Kommando i den här mappen | Gör |
|---|---|
| `node start.ts` | Hela starten. Porten är öppen tills `SIGTERM` eller `SIGINT` kommer |
| `node start.ts --prova` | Prövar bara inställningarna. Öppnar varken databasen eller en port |

Starten går i fyra steg, och ett fel i ett steg stoppar resten:

1. `miljo`: varje variabel, och att databasens adress har rätt roll, värd, namn och krav på certifikat.
2. `databas`: en riktig anslutning, och att databasfilerna 1, 10, 11, 30, 32, 33, 40 och 75 är körda. Listan är `DATABASFILER` i `startkontroll.ts`. Med `SPRITES_ADRESS` krävs också 76, glömskans kö (`SPRITESFILER`).
3. `korning`: bordens klocka och kanalen.
4. `lyssna`: sju frågor till den egna servern på 127.0.0.1 och en ledig port. Sedan öppnas den publika porten.

- En nekad start slutar med koden 1 och en rad på stderr: `Spelservern startade inte. <kod>: <variabel>`. Raden säger aldrig en variabels värde. Ett annat fel ger sin kod, och saknas den sin text: högst 200 tecken, med varje adress maskad.
- Processen läser ingen fil med inställningar. Sätt variablerna i skalet eller i värdens inställningar.
- Har databasen ett eget certifikat, som en lokal databas, pekar `NODE_EXTRA_CA_CERTS` ut filen. Kravet på certifikat går inte att stänga av.
- Kör lokalt mot en databas från `grund/databas`, aldrig mot en databas på nätet. `prov/avstangning-process.ts` och provet "hela processen" i `prov/start.test.ts` visar hela kedjan mot en provdatabas.
- Startas processen med den riktiga klockan mot fixturen måste sessionernas `expires_at` flyttas till det närmaste dygnet. De är satta till 2030.

Vid stopp:

1. Nya anrop och anslutningar nekas. Körningen får 60 sekunder på sig och HTTP 5, samtidigt.
2. Databasen stängs, inom 10 sekunder. Hann körningen inte klart stängs den inte, för den är det sista stället körningen kan spara i.

Tillsammans ryms det i värdens 90 sekunder. Slutkoden är 0 när allt hann klart, annars 1. Loggraden `stopp` säger vilket steg som fastnade. Ett fel som ingen fångar ger `Spelservern föll. <kod>` och koden 1. Har felet ingen kod står namnet på dess typ, aldrig dess text: den kan bära en spelare eller ett belopp.

## Avbilden

```
docker build --file tjanster/spelserver/Dockerfile --build-arg SPELSERVER_COMMIT=<40 hex> .
```

Kontexten är repots rot, där `.dockerignore` ligger. Avbilden startar med `node start.ts` i den här mappen, som användaren `node`.

- Node är versionen i `engines` i rotens `package.json`, låst med tagg och summa.
- Beroendena installeras ur rotens låsfil med `npm ci` för den här arbetsytan, utan utvecklingsberoenden och utan skript.
- Bara paketen som spelservern når kopieras in, på samma plats som i repot: `karnsumma.ts` läser kärnans mappar därifrån. Proven och speltypens klient tas bort av `.dockerignore`.
- Avbilden sätter `NODE_ENV` till `production`, annars lyssnar servern på 127.0.0.1 inne i containern. Då krävs också `SPELSERVER_DATABAS_VARD` och `SPELSERVER_DATABAS_NAMN`.
- `SPELSERVER_COMMIT` är ett byggargument och blir en miljövariabel i avbilden. Utan argumentet är den tom, och då gäller värdens `RENDER_GIT_COMMIT`. Inget annat är ett byggargument, så ingen hemlighet hamnar i avbilden.
- Avbilden har varken FFmpeg, prov eller något ur `ytor/`, `visning/` och `innehall/`.
- Hälsofrågan är `GET /halsa` med spelserverns värd i `host`, den som står i `SPELSERVER_ADRESS`. En annan värd får 421.
- Värden stoppar med `SIGTERM` och ska vänta 90 sekunder, se stoppet ovan.

Ett nytt beroende till ett paket i repot behöver två rader `COPY` i Dockerfilen. [verktyg/avbild.test.ts](../../verktyg/LAS-MIG.md#avbilden-för-spelservern) säger vilka, och jobbet `spelserver` i CI bygger avbilden och startar den mot en provdatabas.

## Miljön

Bara `start.ts` läser miljön. En tom text räknas som osatt.

| Variabel | Krav |
|---|---|
| `PORT` | 1–65535 |
| `NODE_ENV` | `production` lyssnar på 0.0.0.0. Osatt lyssnar på 127.0.0.1. Allt annat nekas |
| `PUBLIK_ADRESS`, `SPELSERVER_ADRESS`, `INGRESS_HEMLIGHET` | Alla tre krävs, se [ingressen](../../grund/ingress/LAS-MIG.md) |
| `INGRESS_LAGE` | Osatt, eller `lokalt` när båda adresserna och databasen ligger på den egna datorn, se [ingressen](../../grund/ingress/LAS-MIG.md). Allt annat nekas. Sätts aldrig i molnet: med `NODE_ENV=production` eller ett annat tecken på molnet startar servern inte |
| `SPELSERVER_DATABAS_URL` | Rollen `spelserver`, och `sslmode` är `require`, `verify-ca` eller `verify-full`. Certifikatet prövas alltid. Med `INGRESS_LAGE=lokalt` ska värden vara `127.0.0.1`, `localhost` eller `::1` |
| `SPELSERVER_DATABAS_VARD`, `SPELSERVER_DATABAS_NAMN` | Det som adressen ska peka på. Krävs i `production`. Tillägget `-pooler` i värdens första led räknas inte |
| `SPRITES_ADRESS` | Slår på [bordsbilden](#bordsbilden) och [glömskan](#glömskan). Osatt skickas ingenting. Bara ursprunget, utan väg, och `https`. `http` går bara till den egna datorn, och aldrig med `NODE_ENV=production` |
| `SPRITES_NYCKEL` | Krävs med `SPRITES_ADRESS`. Samma nyckel som i [Sprites](../sprites/LAS-MIG.md), minst 32 tecken utan blanksteg |
| `SPRITES_REFERENSHEMLIGHET` | Krävs med `SPRITES_ADRESS`. Gör kontots id till spelarens referens och används till inget annat. Minst 32 tecken utan blanksteg, och aldrig samma värde som nyckeln eller `INGRESS_HEMLIGHET`. Byts den hittar glömskan inte det gamla minnet |
| `SPELSERVER_COMMIT` | 40 hexsiffror. Är den osatt används värdens egen `RENDER_GIT_COMMIT`, och saknas båda svarar `/version` 503 |

## Vägarna

Ingressen prövar varje anrop före allt annat. Ett nej är 421 eller 405, utan cache, och rör varken en session eller databasen.

| Väg | För | Svar |
|---|---|---|
| `GET /halsa` | Alla | `{ lever, klar, commit, coreSha }`. 200 tills stoppet börjar, sedan 503. `klar` är falskt när bordens klocka har fallit eller hänger, och då tas inga kommandon emot. Det ändrar inte statusen, för annars startar värden om servern vid ett kort databasfel |
| `GET` och `HEAD /version` | Alla | `{ schemaVersion: 1, commitSha, coreSha }`. 503 utan commit |
| `POST /api/shared-room/<bord>/command` | Spelaren | Kommandot, högst 16 384 byte JSON. Koderna står i [blackjackens kontrakt](../../spel/blackjack/LAS-MIG.md). `op: 'glom'` är [glömskan](#glömskan), och når aldrig speltypen |
| `GET /api/shared-room/<bord>/skobevis` | Scouts chef med `skobevis.lasa` | `{ skor, vald }` för alla bord. Utan fråga är `vald` `null`, och med `?sko=<sko>` är det skons redovisning |
| `GET /api/shared-room/<bord>/bolagsbevis` | Bolagets administratör och läsare | Samma svar och samma fråga, men bara för bolagets egna bord |
| `GET /api/drift/bocker` | Scouts chef med `oversikt.lasa` | `{ senast: { vid, avvikelser } \| null, misslyckad }`, se [Bokföringen](#bokföringen) |
| `GET /shared-room/<bord>` som uppgradering | Spelaren | Kanalen, bara för läsning. Utan ett riktigt handslag 426 |

### Skons bevis

- **En öppen sko** har `skoId`, `commitment`, `oppnad` och `stangd: null`, i listan och som vald. Listan har bordets 50 senaste skor och bär aldrig ett bevis. Beviset kommer bara med en vald sko som är stängd och vars prövning höll.
- **Två vägar,** för en rutt läser bara sin egen ytas kaka. Bolagets kaka får 401 på chefens väg, och chefens på bolagets.
- **Bolaget läses ur bordets rad,** aldrig ur adressen, frågan eller ett huvud. Medlemskapet och bolagets läge läses om vid varje anrop, innan någon sko läses. Ett pausat eller borttaget spel går att läsa.
- **Nejet säger inget om vad som finns.** Ett annat bolags bord, ett okänt bord, en sko från ett annat bord, en avstängd medlem och ett avstängt bolag ger samma 404 `saknas`.
- En trasig fråga stannar i ingressen med 421. Ett fel i läsningen är 503 `bordet_otillgangligt`.
- **Ett skobevis läses åt gången** i hela processen, för chefen och bolagen tillsammans, och åtta får vänta. Läsningen av en vald sko bär alla bords rader under skons tid, högst 10 000, och utan kön kunde ett bolag göra spelet långsamt för de andra. Är kön full är svaret 503 `bordet_otillgangligt`: fråga igen senare, och fråga efter en sko i taget.
- Bolagets väg kräver att rollen `spelserver` får läsa `identity.operator_memberships`, se [rollerna](../../grund/databas/LAS-MIG.md). Saknas rätten svarar bara den vägen 503.

### Bokföringen

Spelservern går genom alla spelare med plånbokens `kontrolleraNastaSpelare`, och webben visar utfallet på chefens driftrad.

- **När:** en minut efter starten, sedan en timme efter varje kontroll som stämde. Efter en avvikelse går nästa efter tio minuter. Efter ett fel också, men varje fel till i rad dubblar väntan, högst till en timme. Väntan börjar när kontrollen är klar, så en långsam kontroll får aldrig en till i kö.
- **Kontrollen ändrar och stannar inget.** Varje spelare prövas i en egen läsande ögonblicksbild, där databasen nekar varje skrivning. Det enda låset är det som varje `SELECT` tar, och den använder högst en av poolens anslutningar åt gången. Vid stopp slutar den efter spelaren som prövas.
- **En spelare i taget,** för databasen avbryter en sats efter 15 sekunder. Gränsen gäller då en spelares rundor, inte hela bokföringen. Hela kontrollens tid växer ändå med antalet spelare och rundor: `tidMs` i loggraden `bokforing` säger hur lång den är.
- **Ett fel är ett utfall.** `misslyckad` är då tiden för försöket, och `senast` är kvar från kontrollen före: en avvikelse försvinner inte för att databasen var borta. Hittade den avbrutna kontrollen fler avvikelser än den före är det de som står i `senast`. Spelarna efter den som inte gick att läsa är då inte prövade.
- **Svaret och loggen har bara antalet.** Vilken spelare, runda och summa det gäller ger `kontrolleraBocker` för den som kör den mot databasen.
- **Rutten läser bara minnet.** Att ladda om sidan startar ingen kontroll. Efter en omstart är `senast` `null` tills den första har gått, och två servrar under en utrullning har var sitt utfall.
- **Indexet `ledger_table_debits`, databasfil 75, krävs vid start.** Kontrollen läser bordets senaste insats ur det, med en rad. Utan indexet läser samma fråga hela ledgern för varje runda utan avräkning.
- En runda som pågår är ingen avvikelse. Har servern stått still mer än ett dygn mitt i en runda är den det tills rundan är avräknad, se [planboken](../../grund/planbok/LAS-MIG.md).

Efter ett 503 på ett kommando vet klienten inte om det sparades. Den försöker igen med samma `commandId`.

Har bordens klocka fallit nekas nya kommandon med 503 `inte_igang` och nya anslutningar med 503. Den som redan är inne står kvar: läget läses, tillträdet prövas och närvaron räknas, så att ingen förlorar sin plats på ett avbrott hos servern. Ett försök till och sedan 1011 gäller bara när läsningen själv faller.

Klockan räknas som fallen också när ett varv har pågått i 10 sekunder: då väntar det på databasen, och ingen runda avräknas. Den är igång igen när ett varv har lyckats.

- **Poolen väntar högst 18 sekunder på ett svar,** `LANGSTA_SVAR_MS` i `start.ts`. Det är längre än serverns egna gränser, 15 sekunder för en sats och 5 för ett lås, så en frisk fråga bryts aldrig härifrån. Tystnar nätet utan att anslutningen bryts faller varvet i stället för att vänta för alltid, som ett driftfel.
- **Varje svar på ett kommando har en kod ur kontraktet.** Går sessionen inte att läsa, till exempel för att raden är låst, är svaret 503 `bordet_otillgangligt`, aldrig lagringens 423 eller 409.

`coreSha` är summan över filerna som avgör spelet: kärnan, kontraktet, spelbordet, slumpen, plånboken, transaktionen i `grund/databas` och spelversionen i `grund/publicering`. Listan står i `karnsumma.ts`.

- Ett paket som kärnan importerar ska stå i listan, och ett prov kräver det. Undantaget är `grund/bolag`, som bara publiceringen läser: det avgör vem som får publicera, inte hur en runda går.
- Prov, radslut och databasfilerna (`.sql`) räknas inte. Databasfilerna säger hur databasen ser ut, och starten prövar dem för sig.
- Går filerna inte att läsa är den `null`. Servern startar ändå, och loggraden `karnsumma_saknas` säger varför. `ENOENT` är en mapp som saknas i avbilden, `tom_mapp` en mapp utan källfiler.

## Bordsbilden

När något syns vid ett bord skickar servern en bild av bordet till [Sprites](../sprites/LAS-MIG.md), så att dealern vet vad som händer. Formen är `Bordsbild` i `tjanster/sprites/kontrakt.ts`, den enda filen som läses därifrån.

**Den är avstängd** tills `SPRITES_ADRESS` är satt. Två saker ska vara klara innan den slås på i produktens miljö, och ledaren kör dem i den här ordningen:

1. **Databasfil 76 är körd i produktens databas.** Utan glömskans kö startar servern inte när adressen är satt.
2. **Rollernas fil är körd efter den.** Rollen `spelserver` når då kön. Rollen `spelserver` läser kolumnerna `scene_id`, `version`, `dealer_id` och `film_dealer_id` i `studio.scene_versions`, och inget annat i schemat `studio`. Rätten står i [03-rattigheter.sql](../../grund/databas/roller/03-rattigheter.sql), och `prov/bordsbild-databas.test.ts` prövar den med den riktiga rollen. Utan rätten får inget bord någon bild.

**Känd följd:** den som inte har bytt visningsnamn heter som sin inloggning, och det namnet går då till Sprites och sparas där.

| Fas | När bilden skickas | Korten |
|---|---|---|
| `insatser` | Direkt, efter varje sparad ändring | Inga |
| `giv` | När given har börjat | Inga. Fasen har ingen sluttid, för den hade sagt hur många kort som är på väg |
| `forsakring`, `spelarens_tur`, `dealerns_tur` | När allt i planen har visats | De som har visats |
| `avgjord` | När rundan är bokförd och har visats | Alla, ur spelarnas kvitton |

- **Bilden byggs ur samma urval som kanalen skickar,** ett synligt läge per spelare, aldrig ur det råa. Det dolda kortet, skon och ett utfall som inte är bokfört finns inte där. Medan något annat än given rör sig skickas ingen bild.
- **Saldot tiger om försäkringen** tills alla har svarat. Ett ja drar halva insatsen direkt, men svaret är spelarens eget så länge, och beloppet läggs därför tillbaka i bilden.
- **Spelaren är en referens:** HMAC-SHA256 av kontots id med `SPRITES_REFERENSHEMLIGHET`. Den är densamma vid alla bord och i alla bolag. Kontots id går aldrig över dörren.
- **Namnet** kommer från spelarens anslutning eller kommando. En e-postadress blir `p***`, utan domän. Ett namn som inte duger, eller som servern inte har hört sedan starten, blir `Spelare` och platsens nummer.
- **Historiken** är de tio senaste händerna och sittningens antal och netto, per spelare, dealer och bolag. Den ligger bara i minnet, börjar om tom efter en omstart och efter glömskan, och glöms när spelaren reser sig. Servern minns högst 5 000 spelare.
- **Dealern** är den i bordets utlagda spelversion, läst med `lasVersionensDealer` i `grund/publicering`. Går den inte att läsa, eller har scenen ingen, får bordet ingen bild, och skälet loggas en gång per bord.
- **Spelet väntar aldrig.** Läsningarna går i bakgrunden, en i taget för hela servern. Per bord är högst ett anrop på väg, i högst 3 sekunder, och en bild väntar. En nyare ersätter den som väntar. Vid stopp bryts anropet.
- **Versionen** är det större av den förra plus ett och klockan i ms, så den börjar aldrig om.
- **`skickad` är tiden då bordet var läst,** inte då anropet gick. En bild som har väntat medan spelaren glömdes är då äldre än glömskan, och Sprites sparar inget ur den.

| Svar | Servern |
|---|---|
| `gammal_version` | Höjer versionen, en minut första gången och dubbelt för varje nej i rad. Nästa bild går som vanligt |
| `okant_bord` | Skickar en ny bild direkt, högst en gång på 5 sekunder |
| `klockan_skiljer` och alla andra fel | En rad i loggen, högst en per orsak och minut. Inget nytt försök |

## Glömskan

Spelaren ber att bli glömd hos [Sprites](../sprites/LAS-MIG.md#minnet), i kanalen där bordets andra kommandon går:

```text
POST /api/shared-room/<bord>/command   { "op": "glom", "vad": "dealern" }   eller   { "op": "glom", "vad": "helt" }
```

| `vad` | Glömmer | Kräver |
|---|---|---|
| `dealern` | Allt hos dealern vid bordet, i bordets bolag | Att spelaren sitter vid bordet, annars 409 `NOT_SEATED` |
| `helt` | Allt hos alla dealers i alla bolag | Bara sessionen. Bordet i adressen används inte |

| Svar, 200 | Betyder |
|---|---|
| `{ op, utfall: "tagen" }` | Begäran är skriven i databasen, och skickas tills Sprites har glömt |
| `{ op, utfall: "nyss", igenOmMs }` | Samma begäran togs för mindre än 10 sekunder sedan. Inget nytt är skrivet |
| `{ op, utfall: "avstangd" }` | `SPRITES_ADRESS` är inte satt, eller så har bordets scen ingen dealer. Inget är skrivet |

- **Bara den inloggade själv.** Referensen räknas ur sessionens konto, och bolaget och dealern läses ur bordet. Ett fält till i begäran ger 400 `felformad`, så den kan inte ens nämna någon annan.
- **Ordningen:** raden skrivs, historiken och sittningen börjar om i minnet, en bild som väntar kastas, och sedan byggs en ny och spelaren får sitt svar. Tryck som kommer samtidigt delar samma rad och svar. Kan raden inte skrivas är svaret 503, och inget är glömt.
- **Rundan vet ingenting.** Ett bord som spelar spelar klart, med samma utfall och saldo.
- **Den som bygger kontoraderingen anropar den hela glömskan** (`helt`) medan sessionen gäller, alltså innan kontot stängs. Ingen gör det i dag.

### Kön

Tabellen är `play.forget_requests` (`076`), och dess SQL står i [grund/spelbord](../../grund/spelbord/LAS-MIG.md#glömskans-kö). Raden bär referensen, slaget, bolagets och dealerns id för `dealern`, när den skrevs, antalet försök, tiden för nästa och när den blev klar. Aldrig konto, namn eller e-post.

- **Varvet** går vid starten, direkt efter en begäran och sedan var femte sekund. Det tar en rad i taget, den äldsta först, och två servrar får aldrig samma rad under ett anrop.
- **Väntan till nästa försök** skrivs när raden tas: 6 sekunder, sedan dubbelt för varje försök, högst 5 minuter. Det finns inget tak för antalet. Anropet får ta 5 sekunder.
- **Raden är klar först när svaret är `Klart`.** Faller servern dessförinnan skickas samma glömska en gång till, och det är tillåtet.
- **De andra servrarna ser begäran** så snart den är skriven, och börjar om sina egna historiker. En server som inte har kunnat läsa kön på fem minuter börjar om alla.
- **En klar rad ligger kvar i tio minuter** efter svaret, och tas sedan bort. Den nya bilden efter glömskan väntar bara i minnet, så varje server beställer sin egen när den först ser raden. Stannar servern som skickade glömskan gör därför nästa det, eller en som redan är igång.
- **Tas adressen bort står raderna kvar** och skickas när den är tillbaka. Den som ber om glömska så länge får `avstangd`, och det som redan ligger hos Sprites gallras då av dess egna 30 dagar.

| Svar från Sprites | Servern |
|---|---|
| `Klart` | Raden är klar. 4,5 sekunder senare går en ny bild av spelarens bord, från varje server som är igång, för Sprites släpper inte in spelaren i en bild från de första 2 sekunderna |
| 500, inget svar, ett sent svar eller skräp | Samma glömska igen efter väntan. Resten av kön väntar till nästa varv |
| 400, 413 eller 415 | Felet är i vår kod: `felbyggd` i loggen, och nästa försök efter 30 minuter. De andra raderna går ändå |
| 401 eller 403 | `nyckeln_nekas` i loggen, högst en gång i minuten, och samma glömska igen efter väntan |

**Bilden läser kön sist,** efter bordet. Står där något nytt läses bordet om, för annars kunde en hand från före glömskan räknas in efter den. Går kön inte att läsa skickas ingen bild.

**Den nya bilden går alltid,** också när den visar samma sak som den förra. Pågår en läsning när den ska gå läses bordet om, för den läsningen kan vara från de första 2 sekunderna. Är en bild på väg räknas inte svaret på den. Varje server beställer den en gång per glömska. Faller anropet görs inget nytt försök, och spelaren är då borta ur bilden hos Sprites tills något ändras vid bordet.

## Stängningskoderna

| Kod | Skäl | När |
|---:|---|---|
| 1008 | `utloggad`, `spelet_stangt`, `spelaren_stangd` eller `nekad` | Tillträdet saknas eller gäller inte längre. `nekad` också när webbläsaren skickar ett meddelande eller för många ping |
| 1011 | `otillganglig` | En läsning gick inte, läget och presentationen fick aldrig samma version, eller samma version med olika fönster |
| 1012 | `omstart` | Servern stänger |
| 1013 | `fullt` | Taket för öppna anslutningar, kontots nionde anslutning (den äldsta stängs) eller för mycket som väntar på att skickas |

Efter 1008 hjälper det inte att ansluta igen utan att något har ändrats. Efter de andra tre gör det det.

Saknar en inloggad spelare tillträde till bordet får webbläsaren 101 och sedan 1008, för annars når skälet den aldrig. Allt annat nekas före 101 med en status: ingressens 421 eller 405, 404 för hälsan och versionen, 401, 403, 409 eller 429 från sessionen, 504 när handslaget tog för lång tid och annars 503.

## Taken

| Vad | Tak | Sedan |
|---|---|---|
| Ett handslag | 2 s | 504 |
| Handslag i kö | 128 | 503 |
| Öppna anslutningar | 128 | 1013 |
| Öppna anslutningar för samma konto | 8 | Kontots äldsta stängs med 1013, och den nya kommer in |
| Meddelanden in | Inga | 1008, och 1009 över 1 024 byte |
| Ping in | 10 på 10 s | 1008 |
| Byte som väntar ut | 262 144 | 1013 |
| En läsning | 4 s, och ett försök till efter 250 ms | 1011 |
| Väntan på samma version av läge och presentation | 10 s | 1011 |
| Frågor om spelarens saldo, för varje anslutning | En på 2 s | Nästa väntar |
| Läsningar av skobevis i hela processen | En åt gången, och 8 i kö | 503 |

Bara de som är inne räknas, aldrig en nekad eller en som håller på att stängas.

- **Ett läst läge som går att skicka skickas alltid,** också när bordet ändrades under läsningen. Sedan läses det om. Kommer ändringarna tätare än en läsning tar får lyssnaren ändå ett läge för varje läsning, och väntan på samma version har sina 10 sekunder.
- **Saldot är ett för alla bord.** En annan server säger bara till sina egna lyssnare. När ett bord får en ny version frågar därför varje anslutning vid de andra borden efter sitt saldo, och läser om när det inte är det som skickades. En insats som en annan server sparade syns inom ett varv, 250 ms, och högst 2 sekunder till.

Servern skickar en ping var 25:e sekund och skriver spelarens närvaro var tionde. Den som inte har svarat på en ping när nästa ska gå stängs med 1011, så att en förbindelse som dog utan att stängas inte håller en plats eller en närvaro. En stängd anslutning bryts efter en sekund. En vilande HTTP-förbindelse lever i 120 sekunder, längre än nätet framför håller den.

## Loggraderna

En rad är JSON på stdout. `logg.ts` släpper bara igenom de här raderna och fälten. Ett okänt fält faller bort, och en okänd rad skrivs inte.

| `slag` | Fält | Högst per timme |
|---|---|---:|
| `bord_ansluten` | `anslutning`, `tidMs` | 2 000 |
| `bord_stangd` | `anslutning`, `av`, `kod`, `skal`, `orsak`, `alderMs`, `ramar`, `senasteLasningMs`, `lasningMs`, `lassteg` | 2 000 |
| `bord_lasning` | `anslutning`, `utfall`, `orsak`, `omforsok`, `totalMs`, `provaMs`, `lageMs`, `presentationMs`, `vantandeMax` | 500 |
| `kommando` | `op`, `provaMs`, `transaktionMs`, `omforsok` | 5 000 |
| `kommando_fel` | `op`, `kod`, `status`, `efterCommit` | 500 |
| `korning_fel` | `kod`, `bordId`, `orsak` | 500 |
| `bokforing` | `utfall` (`stammer`, `avviker` eller `gick_inte`), `avvikelser`, `kod`, `tidMs` | 50 |
| `bordsbild` | `orsak` (ett avslag ur kontraktet, `bilden_nekad`, `tidsgrans`, `nas_inte`, `status`, `trasigt_svar`, `lasning`, `dealern_saknas` eller `dealern_gar_inte_att_lasa`), `kod`, `falt`, `status`, `bordId`, `bolagId`, `tidMs`, `antal` | 500 |
| `glomska` | `form` (`hos_dealern` eller `helt`), `bolagId`, `dealerId`, `forsok`, `tidMs` | 500 |
| `glomska_fel` | `orsak` (`felbyggd`, `nyckeln_nekas`, `tidsgrans`, `nas_inte`, `status`, `trasigt_svar`, `kon` när kön inte går att läsa eller skriva, eller `begaran`), `kod`, `status`, `form`, `bolagId`, `dealerId`, `forsok`, `tidMs`, `antal` | 500 |
| `konto_fel` | `rad`, kontonas egen tvättade rad, högst 4 000 tecken | 200 |
| `karnsumma_saknas` | `kod` | 50 |
| `start`, `stopp` | `steg`, `utfall`, `tidMs` | 50 |

- Ett ord i loggen är högst 63 bokstäver, siffror och understreck. Ett id, en kaka eller en adress har aldrig den formen.
- `skal` skrivs bara när servern stängde. Webbläsarens eget skäl är fri text.
- `bordsbild` skrivs bara när en bild inte kom fram. `falt` är den del av formen som nekades, aldrig dess värde, och `antal` hur många som har samlats sedan den förra raden med samma orsak.
- `glomska` skrivs när Sprites har glömt, och `glomska_fel` högst en gång per orsak och minut. Ingen av dem säger vem det gäller.
- Ett nytt fält behöver en rad i `logg.ts` och en här.

## Proven

`node prov/databas/kor.ts tjanster/spelserver` i roten kör dem mot en riktig PostgreSQL.

- `prov/hjalp.ts` är för prov utan databas: en signerad fråga, låtsad tid, en låtsad anslutning, en pool som nekar allt och en som bara svarar på frågan om sessionen.
- `prov/starta.ts` är för prov med databas. `nyBas(t)` ger fixturen och prövar böckerna efter provet. `startaSpelserver(t, bas)` ger en server på en ledig port, med `fraga` och `anslut`.
- `prov/bildhjalp.ts` är för bordsbilden: ett bord i minnet med den riktiga koordinatorn, där provet lägger skon och ser varje bild och glömska som går över dörren. `minnesko` är kön i minnet.
- `prov/glomskan-databas.test.ts` startar den riktiga tjänsten Sprites som en egen process på en ledig port, med en tillfällig disk.
- `kopplaServer` tar en låtsad tjänst eller egna rutter. Bara mappens egna prov når den: dörren tar inte emot några.
- Fixturens tid börjar 2030, och sessionerna gäller ett dygn. Därför går provserverns klocka därifrån.

## Det mappen aldrig gör

- Den har ingen SQL och äger ingen tabell. Glömskans kö hör till `grund/spelbord`.
- Den läser aldrig `visning/`, `innehall/`, `grund/filer`, `grund/jobb` eller en speltyps klient.
- Den läser bara kontraktet i `tjanster/sprites`. Ingen runda, ingen spelare och inget stopp väntar på ett svar därifrån.
- Den skickar aldrig ett rått läge. Allt går genom speltypens urval, och först efter commit.
- Den skriver aldrig en spelare, ett konto, en session, en kaka, ett belopp eller en adress i loggen.
