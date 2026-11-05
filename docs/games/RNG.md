# Slumpgeneratorn (game-rng)

`packages/game-rng` är spelens enda slumpkälla: ett ESM-paket utan andra beroenden än `node:crypto`. Det blandar skor och snurrar hjulet på servern, loggar varje utfall med ett hashbart kvitto och kan skriva råströmmar till ett provningslabb. Jakobs beslut är att spelkärnan ska klara vanlig labbprovning av RNG: kryptografiskt säker källa, skalning utan modulo-bias, Fisher–Yates-blandning, slump bara på servern, loggade utfall, versionslåst källkod och statistisk provbarhet via råström.

## Läge

- All spelavgörande slump i motorn går genom biblioteket: blandningen av det delade bordets sko (V3) och nativeskon samt roulettens ficka ([Spelvägarna](#spelvägarna)). Klienten blandar och drar inget. Nonce och id är inga utfall och kommer direkt från `node:crypto`.
- Varje avgjord runda har ett kvitto i en varaktig logg med rundans id, skrivet i samma transaktion som pengarna: det delade bordet (V3) i auditkedjan, nativebordet i ledgern och rouletten i eventet och ledgern ([Spelvägarna](#spelvägarna)).
- En importgräns i CI håller kärnan liten och slumpen i biblioteket, och `/__cloud/version` visar kärnans `coreSha` bredvid `commitSha` ([Versionslås](#versionslås)). Deterministiska lägen finns bara i prov; motorn nekar dem i produktion.
- Proven i CI och självtestet visar att implementationen beter sig som beskrivet. De är ingen certifiering; den görs av ett labb mot en låst version.
- Kvar: presentationens veto kan fortfarande rulla tillbaka en transaktion där en sko blandats om ([MOTORKARNA](../plans/MOTORKARNA.md) steg 6). En sådan kasserad blandning lämnar inget spår, eftersom kedjan bara gäller en dragning ([Kedjans räckvidd](#kedjans-räckvidd)).

## Källa

| Läge | Källa | Användning |
| --- | --- | --- |
| `secure` | `crypto.randomFillSync` i Node, alltså OpenSSL:s kryptografiska slumpgenerator i processen, som seedas från operativsystemets entropikälla | Alla spelutfall i drift |
| `seeded` | HMAC-SHA256 i räknarläge (nedan) | Prov, återspelning och labbets kontroll av algoritmen |
| `replay` | Inspelade 32-bitarsord matas tillbaka genom samma skalning och blandning | Efterhandskontroll av ett säkert utfall |

- Varje 32-bitarsord hämtas med ett eget anrop till källan; inga framtida utfall väntar i en buffert i processen. Ett fel från källan kastas vidare. Det finns ingen reservkälla och ingen användning av JavaScript-motorns egen slumpfunktion; provet kontrollerar statiskt att biblioteket bara importerar `node:crypto`.
- `seeded` och `replay` kräver flaggan `allowDeterministic: true` och nekas annars. `secure` nekar seed, inspelade ord och flaggan. Läget står i varje loggpost, så ett deterministiskt utfall syns i loggen.
- Spelstatens slump dras bara på servern. Biblioteket körs i Node och skickas inte till webbläsaren.

**Seeded-källan.** Block *i* = HMAC-SHA256(nyckel = seedens bytes, meddelande = ASCII-texten `game-rng/1/seeded` följd av *i* som 64-bitars big-endian), för *i* = 0, 1, 2 … En sträng som seed kodas som UTF-8. Varje block på 32 byte ger åtta 32-bitarsord, big-endian, i ordning. Seedens SHA-256 (`seedHash`) står i loggen; seeden själv gör det inte. Konstruktionen är dokumenterad för återspelning och kontroll, inte en standardiserad DRBG, och används aldrig för utfall i drift. Provet räknar om de första blocken med Nodes `createHmac`.

## Skalning till intervall

`int(min, maxExclusive)` med *r* = maxExclusive − min, där 1 ≤ *r* ≤ 2³² − 1:

1. Gränsen är *L* = *r* · ⌊(2³² − 1) / *r*⌋, en multipel av *r*.
2. Ett ord *w* < *L* ger min + (*w* mod *r*). Ett ord *w* ≥ *L* kastas och ett nytt dras.

Intervallet [0, *L*) innehåller exakt *L*/*r* ord för varje rest, så alla utfall har samma sannolikhet: ingen modulo-bias. Sannolikheten att ett ord kastas är (2³² − *L*)/2³² < *r*/2³²; för en sko med 416 kort är den under en på tio miljoner. Antalet kastade ord loggas (`rejections`).

Gränsen och bytesordningen är desamma som i skobevisets återspelning (`replayShuffle` i `services/game/games/blackjack/shoe-proof.mjs`). Inspelade ord från biblioteket ger därför samma skoordning i den befintliga kontrollen, och provet visar det.

`float()` ger (⌊*w*₁/2⁵⌋ · 2²⁶ + ⌊*w*₂/2⁶⌋)/2⁵³, alltså 53 slumpbitar i [0, 1). Kort och fickor dras aldrig via `float()`.

## Blandning och dragning

- `shuffle(items)`: Fisher–Yates på en kopia, från sista positionen. För *i* = *n* − 1 ned till 1 dras *j* = `int(0, i + 1)` och platserna *i* och *j* byter element. Varje permutation får sannolikheten 1/*n*! när källan är jämn. Indata ändras inte.
- `drawWithoutReplacement(items, k)`: partiell Fisher–Yates från början; *k* olika element i dragordning.
- `rouletteSpin(wheel)`: fickan med index `int(0, wheel.length)`; utfallet är `{ index, pocket }`.
- `fillUint32(target)`: råa källord för statistisk export och självtest. Aldrig ett spelutfall; orden räknas i `proof().words` men loggas inte.

## Logg och kvitto

`createRng({ mode, journal })` anropar `journal(post)` synkront för varje `int`, `float`, `shuffle`, `drawWithoutReplacement` (`op: 'draw'`) och `rouletteSpin`, innan resultatet lämnas ut.

| Fält | Innehåll |
| --- | --- |
| `rngVersion`, `mode`, `seedHash` | Version, läge och (bara i `seeded`) seedens SHA-256 |
| `sequence` | Löpnummer från 1 för just den här generatorn |
| `op`, `min`, `max`, `size`, `count` | Operationen och dess storlek |
| `words`, `rejections` | Dragna 32-bitarsord, inklusive kastade, och antalet kastade |
| `outcome` | Utfallet: talet, den blandade ordningen, de dragna elementen eller `{ index, pocket }` |
| `receipt` | SHA-256 av `game-rng/1⏎<op>⏎<kanonisk JSON av utfallet>` |
| `chain` | SHA-256 av `<föregående chain>⏎<receipt>`; startvärdet är SHA-256 av `game-rng/1⏎<mode>⏎<seedHash eller tomt>` |
| `samples` | Bara med `recordSamples: true`: alla dragna ord i ordning |

⏎ står för ett radbrytningstecken (`\n`), och hashvärdena skrivs som gemen hex. Kanonisk JSON sorterar objektens nycklar och tillåter bara JSON-data (null, booleska värden, ändliga tal, strängar, listor och vanliga objekt), så kvittot beror bara på värdena.

- `proof()` ger `{ rngVersion, mode, seedHash?, operations, words, rejections, receipt }`, där `receipt` är den senaste `chain`, alltså ett kvitto över hela utfallssekvensen.
- `verifyJournal(poster)` räknar om varje kvitto och kedjan från löpnummer 1 och rapporterar ändrade utfall, luckor och omkastad ordning.
- En journal som kastar stoppar operationen, och utfallet lämnas inte ut. Löpnumret har ändå räknats upp, så luckan syns. Inom en generator kan ett utfall alltså inte tyst kasseras och dras om; det är samma krav som gör att presentationens veto mot ett utfall ska bort ur kärnan. Spelvägarna använder en generator per dragning ([Kedjans räckvidd](#kedjans-räckvidd)).
- Efterhandskontroll: i `seeded` ger samma seed och samma anropsföljd samma poster. I `secure` sparas `samples` med posten; `replay` med samma ord ger samma utfall och samma kvitto utan att någon seed behövs.

## Versionslås

- `RNG_VERSION` (`game-rng/1`) står i varje post och i `proof()`. En ändring som kan ändra ett utfall, ett kvitto eller antalet dragna ord (källa, skalning, blandningsordning, kvittoformat) höjer versionen i samma PR. Proven räknar om HMAC-blocken och kvittona från beskrivningen här och fångar en oavsiktlig ändring.
- Den certifierade kodmängden är bibliotekets Git-träd: `git rev-parse <commit>:packages/game-rng` ger samma SHA på alla plattformar. `tools/rng-sample.mjs` skriver den som `packageTree` (och `packageClean: false` om arbetskopian avviker) tillsammans med Node- och OpenSSL-version i varje metadatafil, så att varje provfil hör till en bestämd version.
- `croupier-v3` byggs från en låst commit (`node tools/render-deploy.mjs --commit <sha>`) med `ops/cloud/Dockerfile.game`, som kopierar hela `packages/` och kör den pinnade Node-versionen. Bibliotekets träd-SHA och Node-versionen beskriver därmed slumpkällan i drift, och varje loggpost bär `rngVersion` och läget.
- **coreSha.** Kärnans kodmängd står i `services/game/games/core-boundary.json`: alla `.mjs` under `services/game/games` utom presentationen och roulettens HTTP- och åtkomstfiler, plus biblioteket, skoreglerna och transaktionskontexten. Mängden omfattar också undantagens importmål (presentationsfilerna som koordinatorn och nativeborden anropar i kärnans transaktioner, där vetot kan rulla tillbaka en blandning) så länge undantagen finns. `coreSha` är SHA-256 av `scoutgaming-core/1⏎` följt av en rad `<sökväg>⇥<SHA-256 av filen>⏎` per fil och för manifestet, sorterade på sökväg, med LF som radslut, så samma Git-träd ger samma värde på Windows och Linux (⇥ är ett tabbtecken). Motorn räknar den vid start över filerna i imagen, och `GET /__cloud/version` svarar `{schemaVersion:1, provider:"render", commitSha, coreSha}` (`coreSha: null` om den inte kunde räknas). `node tools/core-boundary.mjs --sha` i en arbetskopia av samma commit ger samma värde och listar filerna. En ändring utanför listan, till exempel i tal eller i presentation som kärnan inte importerar, ändrar inte `coreSha`.

## Prov i repot

`test/games/rng/game-rng.mjs` och `test/games/rng/rng-sample.mjs` provar biblioteket, `test/games/rng-integration.mjs` och `test/games/core-boundary.mjs` spelvägarna och gränsen. Alla körs i sviten `gameplay` (`sh .githooks/pre-commit-full gameplay`). De visar att:

- `int` är jämn över intervall som inte är tvåpotenser (3, 10, 37, 416) med fast seed, och att andelen under 2³⁰ i intervallet 3 · 2³⁰ stannar på 1/3, där modulo-reduktion ger 1/2;
- kastade ord är exakt de som ligger på eller över gränsen *L*;
- `shuffle` når alla 24 ordningar av fyra element lika ofta, medan en naiv blandning underkänns av samma prov;
- samma seed ger samma sekvens, poster och kvitto, en annan seed inte;
- två säkra generatorer aldrig ger samma sekvens;
- kvitton och kedja är exakt formlerna ovan, och `verifyJournal` hittar ändrade utfall, luckor och omkastad ordning;
- inspelade säkra ord spelas upp till samma utfall och till samma ordning som skobevisets återspelning;
- biblioteket bara importerar `node:crypto` och inte innehåller `Math.random`;
- självtestet godkänner seeded-källan och underkänner en generator med modulo-reduktion, och verktygets filer stämmer mot sin metadata;
- produktionsporten nekar seed, inspelade ord och `allowDeterministic`, en sko ur den har läget `secure` i sitt kvitto, och med `NODE_ENV=production` nekas en seedad port även när den kopplats in;
- samma seed i `seeded`-läge ger samma skor, samma rundor och samma roulettefickor, en annan seed inte;
- inspelade ord från en säker sko, en nativesko och en roulettedragning återspelas till samma utfall och samma kvitto;
- `engine.start` bär rundans id och skons kvitto, kedjan verifieras, kvittot når varken spelarnas händelser eller outbox medan skon är öppen, och `verifyShoe` underkänner ett ändrat kvitto i ett stängt bevis;
- nativebordet loggar varje avgjord runda och varje ersatt sko, och en återspelning av loggens ord ger varje rundas kort på dess positioner, med samma kvitto, över en omblandning; `verifyJournal` över en återspelad nativesko godkänner kvittot, eftersom kvitto och återspelning båda täcker `{ r, s, serial }`;
- loggraderna tränger inte undan 100 pengarader ur Admins journal och räknas inte i summorna, och `filter=utfallslogg` hämtar dem separat (`test/storage/postgres-native-table.mjs` på PGlite);
- importgränsen godkänner repot och underkänner i en fixtur en medvetet felaktig import, också i kompakt syntax (`import{a}from`, sidoeffektimport, `export … from`, flera satser på en rad), `Math.random` (också `Math['random']`), `getRandomValues`, `randomInt`, `randomBytes` utanför porten, global `crypto` (också via `globalThis`), `createRng` utanför porten, deterministiskt läge, `require`, `getBuiltinModule`, `eval`, `fetch`, `WebSocket`, produktkod som importerar prov eller biblioteket direkt, och en kvarlämnad undantagspost;
- `coreSha` ändras när en kärnfil eller ett undantags importmål ändras men inte av CRLF eller av filer utanför kärnan, och motorn startar med samma värde som verktyget.

## Så kör ett labb proven

Verktyget kräver Node 24 och inga installerade beroenden. Råströmmen kommer alltid från `secure`.

```text
# Inbyggt självtest: 10 prov, vart och ett underkänns vid p < 0,0001
node tools/rng-sample.mjs --self-test
node tools/rng-sample.mjs --self-test --scale 10

# NIST SP 800-22 STS: 100 strömmar à 1 000 000 bitar = 3 125 000 ord
node tools/rng-sample.mjs --count 3125000 --out sts.bin --bits sts.txt

# Dieharder: stor binärfil (4 byte per ord)
node tools/rng-sample.mjs --count 1000000000 --out dieharder.bin
dieharder -a -g 201 -f dieharder.bin

# Skalade utfall, till exempel roulettens 37 fickor
node tools/rng-sample.mjs --count 10000000 --out stream.bin --ints roulette.txt --range 0:37
```

| Fil | Innehåll |
| --- | --- |
| `--out` | Källans byteström oförändrad, 4 byte per ord. Läst som 32-bitarstal är den little-endian på x86-64 och arm64. |
| `--bits` | Samma bytes som ASCII-tecknen `0` och `1`, mest signifikant bit först i varje byte, utan avskiljare. |
| `--ints` | Lika många separata `int(min, maxExclusive)`-dragningar, ett decimaltal per rad. |
| `<out>.json` | `rngVersion`, läge, antal ord, byte- och bitordning, `packageTree`, `packageClean`, Node- och OpenSSL-version, tidpunkt samt storlek och SHA-256 för varje fil. |

- **NIST STS.** Kör `assess` med strömlängden 1 000 000, välj filinmatning, ange `sts.txt` som ASCII eller `sts.bin` som binärt format och 100 bitströmmar. STS skriver sammanställningen till `experiments/AlgorithmTesting/finalAnalysisReport.txt`.
- **Dieharder.** `-g 201` läser en rå binärfil. Dieharder spolar om en för kort fil och varnar; sådana resultat räknas inte, så filen behöver vara flera GB för hela sviten `-a`.
- **Skalningsbevis.** `--ints` provas mot likformig fördelning över intervallet, till exempel med chi-två per ficka eller kortvärde.
- **Självtestet** kör chi-två på `int(0, 3)`, `int(0, 10)`, `int(0, 416)`, 37 roulettefickor och 100 klasser av `float()`, andelen under 2³⁰ i `int(0, 3 · 2³⁰)`, frekvens- och runs-prov på en miljon råbitar (samma formler som i NIST SP 800-22) samt chi-två över alla 120 ordningar av fem element och över kort × position i en blandad kortlek med 52 kort. Varje prov underkänns vid p < 0,0001 och kommandot avslutas då med kod 1. Med tio prov underkänner en frisk generator ungefär en körning på tusen; kör om, och ett upprepat fel i samma prov är ett fynd. `--seed <text>` gör körningen deterministisk men provar då inte driftkällan; `--scale` multiplicerar alla stickprovsstorlekar.

## Vad ett labb brukar begära

Exakt underlag beror på labb och marknad. Typiskt begärs:

- källkoden för den låsta versionen (biblioteket och de kärnfiler som anropar det) och hur den byggs och driftsätts;
- en beskrivning av slumpkällan, skalningen och blandningen, det vill säga det här dokumentet;
- råströmsfiler från samma källa och version som i drift, med metadata;
- skalningsbevis: formeln, motiveringen och skalade utfall för varje spelintervall (kort i skon, fickor på hjulet);
- blandningsbevis: algoritmen och prov på permutationernas jämnhet;
- versionskontroll: träd-SHA, Node- och OpenSSL-version och hur en ändring av den certifierade koden upptäcks i drift;
- var slumpen anropas: bara på servern, utan klientslump eller reservkällor, och hur ett utfall hindras från att kasseras och dras om;
- loggar och kvitton för spelade utfall och hur de verifieras (`verifyJournal`, återspelning).

## Spelvägarna

**Porten.** [`services/game/games/secure-random.mjs`](../../services/game/games/secure-random.mjs) är spelens slumpport: `secureRandom()` ger `{ rng(options), nonce(), uuid() }`, där `rng` alltid skapar en generator i `secure`-läge och nekar seed, inspelade ord och andra val. Porten är den enda kärnfil som får importera `randomBytes` och `randomUUID` (för nonce och id). `journaledDraw(port, operation)` kör exakt en operation på en ny generator med `recordSamples: true` och lämnar ut utfallet först när journalposten finns, verifieras med `verifyJournal`, har generatorns läge och har utfallet som kvitto. Med `NODE_ENV=production`, som imagen sätter (`ops/cloud/Dockerfile.game`), nekar den generatorer i `seeded`- och `replay`-läge. Ett fel från källan kastas vidare utan reserv.

| Spelväg | Dragning | Kvittot sparas | Kopplat till runda |
| --- | --- | --- | --- |
| Delat bord, blackjack V3 ([`core.mjs`](../../services/game/games/blackjack/core.mjs)) | `rng.shuffle` över 416 kort vid ny sko | Skobeviset (`proof.rng`), den privata `shoe.opened`-händelsen i auditkedjan och vid stängning `shared_table_shoes` | `engine.start` i auditkedjan bär rundans id (`round_id`) och skons kvitto; `draws` anger positionerna |
| Nativebordet, partner-API:t och Provspel ([`native/shoe-game.mjs`](../../services/game/games/blackjack/native/shoe-game.mjs)) | `rng.shuffle` över 416 kort vid ny sko | Spelstaten (`blackjack_tables`: `shoe.rng`, `shoe.samples`) medan skon är öppen; ledgerraden `blackjack_shoe` med kvitto och ord när skon ersätts | Ledgerraden `blackjack_round` när rundan avgörs: rundans id, sko-id, skons kvitto och varje kort med position |
| Roulette ([`roulette/index.mjs`](../../services/game/games/roulette/index.mjs)) | `rng.rouletteSpin` över fickorna 0–36 i nummerordning, så index = nummer | Eventet `roulette.spin.resolved` (`rng`: hela posten med ord) och `transactions.meta` i samma transaktion som avräkningen | Eventets `roundId`, `roomId` och `operatorId` |

- **Nativebordets utfallslogg.** `command()` i `shoe-game.mjs` returnerar loggraderna, och varje anropare skriver dem i `transactions` (belopp 0, `meta` som JSON med `log: "native-blackjack-log/1"`) i samma transaktion som pengar och spelstate: `postgres-native-table.mjs` (`/api/table`), partner-API:t (`/api/v1/table`) och Provspelets bord i minnet. `blackjack_round` skrivs av kommandot som avgör rundan (given vid en naturlig blackjack, annars åtgärden eller försäkringen) och bär `roundId`, `shoeId`, skons `rng` (kvitto och kedja, utan ord), `draws` (`position`, valör, färg) i dragordning samt `hands` och `dealer` som positioner med insats och utfall. Rundans id är `<sko-id>:<första position>`; varje sko-id är ett nytt UUID, och sko-id och positioner står redan i spelarens vy. Position 1 är brännkortet, och kortet på position *p* är `replayShuffle(samples)[p − 1]`. `blackjack_shoe` skrivs när en ny sko blandas och bär `shoeId`, `dealt`, `rng` och `samples`: orden blir varaktiga när ingen längre kan dra ur skon. Den öppna skons ord finns under tiden bara i `blackjack_tables`. Raderna är inga pengarörelser: spelarens resultat läser bara raderna med `meta = 'server blackjack'`, och Admins ekonomijournal (de 100 senaste) och dagens summor filtrerar bort `blackjack_round` och `blackjack_shoe`, så loggen aldrig tränger undan pengarader. Loggen hämtas separat med `GET /studio/api/admin/transactions?filter=utfallslogg` (de 100 senaste loggraderna). En återspelning av ett tidigare kommando och en läsning skriver inget.
- **Skon.** Postens `samples` blir skobevisets `samples` oförändrade. Innan skon öppnas kontrollerar kärnan att skobevisets oberoende `replayShuffle` bygger samma ordning ur samma ord, och att orden ryms i transkriptgränsen 10 000. `verifyShoe` kontrollerar för bevis med `rng` att kvittot stämmer med den återspelade ordningen (`game-rng receipt matches the replayed shuffle`); sparade v1- och v2-bevis utan `rng` verifieras som förut. Kvittot är en hash av skons ordning utan nonce och hålls därför, liksom orden, borta från spelarnas händelser och outbox tills skon stängs.
- **Klienten.** `services/game/public/blackjack.mjs` exporterar bara `handValue`. Nativeformens runda (`NativeRound`) ligger på servern i `shoe-game.mjs` och kräver alltid en sko. Chattens statuskontroll läser en ny spelares tillstånd utan att blanda en sko som aldrig sparas.
- **Roulettens kvitto** är en osaltad hash av `{ index, pocket }` och kan räknas fram ur 37 möjliga värden. Det är ofarligt bara för att kvittot publiceras tillsammans med utfallet. Ett roulettekvitto får aldrig publiceras före utfallet; ett förhandsåtagande kräver ett salt eller en nonce, som skobevisets commitment.
- **Prov.** Ingen anropare kan skicka in ett utfall; prov injicerar en port i `seeded`- eller `replay`-läge (`test/fixtures/game-random.mjs`), och läget står i varje kvitto. Blackjackprovens SHA-256-ström (`test/fixtures/blackjack/deterministic-random.mjs`) matas genom `replay`-läget, så regressionsvektorerna behåller sina exakta ord, nonce och commitments. Tre spärrar håller de lägena borta från drift: produktionsporten tar inga val, `journaledDraw` nekar dem med `NODE_ENV=production`, och gränskontrollen nekar produktkoden runt kärnan (`services/game` och `ops/cloud`) att importera prov eller `packages/game-rng` direkt och att skapa generatorer. `verifyShoe` godkänner kvitton i alla lägen, eftersom proven verifierar seedade skor; ett labb kontrollerar därför också att `proof.rng.mode` är `secure`.

### Kedjans räckvidd

En generator per dragning ger varje journal exakt en post med löpnummer 1, och `chain` är SHA-256 av startvärdet och kvittot. Kedjan bevisar alltså en dragning men binder inte ihop dragningar: det finns ingen global sekvens per bord eller rum. En dragning i en transaktion som rullas tillbaka (presentationens veto i koordinatorn, ett nativekommando som kastar efter blandningen) lämnar ingen post, och en ny blandning syns inte som en lucka i någon kedja. Ordningen mellan dragningar kommer i stället från de varaktiga loggarna: V3:s hashkedjade auditkedja (`verifyChain`) med `nextShoeId` i varje skoavslut, nativebordets ledgerrader och rouletteeventen. Ett varaktigt löpnummer eller en kedja per bord är inte byggt; vetot tas bort i [MOTORKARNA](../plans/MOTORKARNA.md) steg 6.

## Vad ett labb kan verifiera

1. **Version.** `GET /__cloud/version` ger `commitSha` och `coreSha`. `node tools/core-boundary.mjs --sha` i en arbetskopia av `commitSha` ska ge samma `coreSha` och listar filerna; `git rev-parse <commitSha>:packages/game-rng` ger bibliotekets träd.
2. **Gräns.** `node tools/core-boundary.mjs` läser importerna med en liten lexer, så också kompakt syntax räknas. Den godkänner bara kärnfiler som importerar varandra, biblioteket, skoreglerna och `node:crypto` (namngivet `createHash`; i porten också `randomBytes` och `randomUUID` för nonce och id). Den nekar i kärnan `Math.random`, `getRandomValues`, `randomInt`, `randomFill`, global `crypto` (också via `globalThis`), `createRng` utanför porten, `seeded` eller `replay`, modulladdning utanför statiska importer (`require`, `getBuiltinModule`, `eval`) och nät (`fetch`, `WebSocket`). Produktkoden runt kärnan (`services/game` och `ops/cloud`, utom tredjepartskod och prov) får inte importera prov eller `packages/game-rng` direkt och inte skapa generatorer. Kända avvikelser (presentationen i koordinatorn och nativeborden) står med skäl i manifestet och får bara bli färre. CI kör samma kontroll.
3. **Kvitton och återspelning.** För en stängd V3-sko: ta `samples` och `rng` ur beviset, kör `createRng({ mode: 'replay', samples, allowDeterministic: true })` och `shuffle` på kortleken i ordningen lek, färg (♠ ♥ ♦ ♣), valör (A–K) med `serial` 1–416. Ordningen ska ge samma `receipt`, och `verifyJournal([{ ...rng, outcome }])` ska godkänna kvitto och kedja. `verifyShoe` gör samma sak tillsammans med commitment, dragningar och avslut. Rundorna hittas via `engine.start` med samma kvitto och `round_id`; auditkedjan kontrolleras med `verifyChain`. För nativebordet: ta `samples` och `rng` ur ledgerraden `blackjack_shoe` (eller ur `blackjack_tables` medan skon är öppen). Samma återspelning på samma kortlek med `serial` ger kvittot, så `verifyJournal([{ ...rng, outcome: replayShuffle(samples).reverse() }])` godkänner skon (spelstatens kort sparas som `{ r, s }`; serienumret på position *p* är `replayShuffle(samples)[p − 1].serial`), och varje `blackjack_round` med samma `shoeId` och `rng` har sina kort på `replayShuffle(samples)[position − 1]`. För rouletten räcker posten i `transactions.meta`: `verifyJournal([rng])` och återspelning av `samples` med `rouletteSpin` ger samma ficka och kvitto. I alla tre ska `rng.mode` vara `secure`.
4. **Determinism.** Samma seed i `seeded`-läge ger samma skor, rundor och fickor; produktionsporten nekar seed. Proven ovan visar båda.

## Det som inte görs här

- Presentationens veto flyttas inte här; det tas bort i [MOTORKARNA](../plans/MOTORKARNA.md) steg 6.
- Inget varaktigt löpnummer eller ingen kedja per bord eller rum ([Kedjans räckvidd](#kedjans-räckvidd)), och nativebordet har inget commit/reveal-skobevis som V3. Nativebordets produktstatus är fortfarande MOTORKARNA:s öppna beslut 1.
- Inga statistiska sviter (STS, Dieharder) körs i CI; de är för tunga och körs av labbet mot filerna ovan.
- Inga spelregler, sannolikheter eller utbetalningar ändras.
