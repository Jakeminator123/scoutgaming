# Slumpgeneratorn (game-rng)

`packages/game-rng` är spelens slumpkälla: ett ESM-paket utan andra beroenden än `node:crypto`. Det drar kort, blandar skor och snurrar hjulet på servern, loggar varje utfall med ett hashbart kvitto och kan skriva råströmmar till ett provningslabb. Jakobs beslut är att spelkärnan ska klara vanlig labbprovning av RNG: kryptografiskt säker källa, skalning utan modulo-bias, Fisher–Yates-blandning, slump bara på servern, loggade utfall, versionslåst källkod och statistisk provbarhet via råström.

## Läge

- Biblioteket, proven och labbverktyget finns. Ingen spelväg använder biblioteket ännu: blackjack V3, nativebordet och rouletten har kvar sina nuvarande slumpkällor tills integrationen (avsnittet [Integration i kärnan](#integration-i-kärnan)) är gjord.
- Proven i CI och självtestet visar att implementationen beter sig som beskrivet. De är ingen certifiering; den görs av ett labb mot en låst version.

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
- En journal som kastar stoppar operationen, och utfallet lämnas inte ut. Löpnumret har ändå räknats upp, så luckan syns. Ett utfall kan alltså inte tyst kasseras och dras om; det är samma krav som gör att presentationens veto mot ett utfall ska bort ur kärnan.
- Efterhandskontroll: i `seeded` ger samma seed och samma anropsföljd samma poster. I `secure` sparas `samples` med posten; `replay` med samma ord ger samma utfall och samma kvitto utan att någon seed behövs.

## Versionslås

- `RNG_VERSION` (`game-rng/1`) står i varje post och i `proof()`. En ändring som kan ändra ett utfall, ett kvitto eller antalet dragna ord (källa, skalning, blandningsordning, kvittoformat) höjer versionen i samma PR. Proven räknar om HMAC-blocken och kvittona från beskrivningen här och fångar en oavsiktlig ändring.
- Den certifierade kodmängden är bibliotekets Git-träd: `git rev-parse <commit>:packages/game-rng` ger samma SHA på alla plattformar. `tools/rng-sample.mjs` skriver den som `packageTree` (och `packageClean: false` om arbetskopian avviker) tillsammans med Node- och OpenSSL-version i varje metadatafil, så att varje provfil hör till en bestämd version.
- `croupier-v3` byggs från en låst commit (`node tools/render-deploy.mjs --commit <sha>`) med `ops/cloud/Dockerfile.game`, som kopierar hela `packages/` och kör den pinnade Node-versionen. Bibliotekets träd-SHA och Node-versionen beskriver därmed slumpkällan i drift. Integrationen gör versionen synlig per utfall (nedan).

## Prov i repot

`test/games/rng/game-rng.mjs` och `test/games/rng/rng-sample.mjs` körs i sviten `gameplay` (`sh .githooks/pre-commit-full gameplay`). De visar att:

- `int` är jämn över intervall som inte är tvåpotenser (3, 10, 37, 416) med fast seed, och att andelen under 2³⁰ i intervallet 3 · 2³⁰ stannar på 1/3, där modulo-reduktion ger 1/2;
- kastade ord är exakt de som ligger på eller över gränsen *L*;
- `shuffle` når alla 24 ordningar av fyra element lika ofta, medan en naiv blandning underkänns av samma prov;
- samma seed ger samma sekvens, poster och kvitto, en annan seed inte;
- två säkra generatorer aldrig ger samma sekvens;
- kvitton och kedja är exakt formlerna ovan, och `verifyJournal` hittar ändrade utfall, luckor och omkastad ordning;
- inspelade säkra ord spelas upp till samma utfall och till samma ordning som skobevisets återspelning;
- biblioteket bara importerar `node:crypto` och inte innehåller `Math.random`;
- självtestet godkänner seeded-källan och underkänner en generator med modulo-reduktion, och verktygets filer stämmer mot sin metadata.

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

## Integration i kärnan

Nästa PR, efter att flytten av `services/game`-roten (#964) har landat. Fil:rad nedan gäller `main` före flytten.

1. **Blackjack V3.** `games/blackjack/secure-random.mjs` (rad 4–11) och blandningen i `games/blackjack/core.mjs` (`shuffle`, rad 55–81) använder `rng.shuffle` med `recordSamples: true`. Postens `samples` blir skobevisets `samples` oförändrade, så `verifyShoe` fortsätter att godkänna sparade v1- och v2-bevis. Journalposten (version, kvitto, kedja) sparas med skon. Nonce och id:n är inga spelutfall och kan fortsatt komma direkt från `node:crypto`.
2. **Rouletten.** `crypto.randomInt` i `games/roulette/index.mjs` (rad 45) ersätts av `rng.rouletteSpin(hjulet)`, och journalposten skrivs i samma transaktion som avräkningen (`games/roulette/storage.mjs`).
3. **Nativebordet.** Slumpen i `public/blackjack.mjs` (`randInt` rad 10–15, `freshShoe` rad 16–25 och `Round`s standardsko rad 28) flyttas till servern: `shoe-game.mjs` blandar med `rng.shuffle`, och dess användare (`postgres-native-table.mjs`, `preview-table.mjs`, `server.mjs`) får skon därifrån. `public/blackjack.mjs` exporterar därefter bara visningsfunktioner som `handValue`; ingen slumpfunktion ligger kvar under `public/`.
4. **Version per utfall.** Spelloggen bär `rngVersion` och bibliotekets träd-SHA, till exempel skriven som byggfil före Docker-bygget eller som hash av paketfilerna vid start.
5. **Prov.** Spelens prov får sin slump från `seeded`-läget i stället för egna attrapper, och en importgräns ser till att kärnfilerna bara får slump via biblioteket.

## Det som inte görs här

- Inget i `services/game` ändras och ingen spelväg kopplas in; de tre befintliga slumpkällorna finns kvar till integrationen.
- Inga statistiska sviter (STS, Dieharder) körs i CI; de är för tunga och körs av labbet mot filerna ovan.
- Inga spelregler, sannolikheter eller utbetalningar ändras.
