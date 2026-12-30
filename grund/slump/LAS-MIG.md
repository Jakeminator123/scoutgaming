# Slumpen

All slump som avgör ett spelutfall dras här, på servern, och varje dragning får ett kvitto som går att räkna om. `kvitto.ts`, `generator.ts` och `kalla.ts` läser inget utanför mappen utom `node:crypto`. Labbets verktyg läser också filer och startar git.

| Dörr | Släpper ut | Läses av |
|---|---|---|
| `@scout/grund-slump/kvitto` | Typerna, `RandomPortError`, kvitton och kedja (`receiptOf`, `chainOf`, `verifyJournal`), `digest`, `journaledDraw`, `rngReceipt`. Ren kod | Spelkärnan och alla andra |
| `@scout/grund-slump/kalla` | `secureRandom`, porten i drift | Spelservern och prov |
| `@scout/grund-slump/generator` | `createRng` och `MAX_RANGE`. Drar slump i alla tre lägena och läser `NODE_ENV` | Bara prov. I mappen också `kalla.ts` och labbets verktyg |

`stickprov.ts` är labbets verktyg och står inte i dörren.

## Det mappen aldrig gör

- Väljer aldrig en annan källa när den säkra fallerar. Felet kastas vidare, och ingen drar om.
- Skapar aldrig en förutsägbar generator när `NODE_ENV` är `production`, och tar aldrig emot en ur en omärkt port. Se [Spärren](#spärren-mot-förutsägbar-slump).
- Släpper aldrig in `kalla.ts` eller `generator.ts` i en speltyps `karna` eller `kontrakt`. Kärnan får slumpen som argument.
- Slår aldrig ihop `canonicalJson`, som sorterar nycklarna, med `digest`, som inte gör det. Kvitton bygger på den ena och sparade skobevis på den andra.

## Källa

| Läge | Källa | Används till |
|---|---|---|
| `secure` | `crypto.randomFillSync` i Node: OpenSSL:s kryptografiska generator, som får sitt frö ur operativsystemet | Alla utfall i drift |
| `seeded` | HMAC-SHA256 i räknarläge | Prov, återspelning och labbets kontroll av algoritmen |
| `replay` | Inspelade 32-bitarsord genom samma skalning och blandning | Efterhandskontroll av ett säkert utfall |

- Varje ord hämtas med ett eget anrop. Inga framtida utfall ligger i processens minne.
- `seeded` och `replay` kräver `allowDeterministic: true`, och `secure` nekar frö, inspelade ord och flaggan. Läget står i varje journalpost.
- I drift används bara porten `secureRandom()`. Den tar inga val alls.
- Nonce och id är inga utfall och kommer direkt ur `node:crypto`.

**Fröets ström.** Block *i* = HMAC-SHA256(nyckel = fröets bytes, meddelande = texten `game-rng/1/seeded` följd av *i* som 64 bitar big-endian), *i* = 0, 1, 2 … Ett frö i text kodas som UTF-8. Varje block på 32 byte ger åtta ord, big-endian, i ordning. Journalen bär fröets SHA-256 (`seedHash`), aldrig fröet.

## Spärren mot förutsägbar slump

| Var | Nekar | Gäller |
|---|---|---|
| `createRng` | `seeded` och `replay`, också med flaggan | När `NODE_ENV` är `production` |
| `journaledDraw` | Varje generator som inte är `secure`, vem som än byggt den, om porten inte bär `allowDeterministic: true` | Alltid. `kvitto.ts` är ren och läser aldrig miljön |
| `granser.json`, raderna i `mappar` | Att `kalla` läses av någon annan än spelservern: `ytor`, `visning`, `innehall`, `grund/spelbord`, en speltyps `spelbord`, realtidskanalen och dealerworkern. `generator` nekas dem och alla tjänster | I `npm run granser`. `karna` och `kontrakt` stoppas av regeln om ren kod |
| `granser.json`, listan `utan_egen_slump` | `Math.random`, `randomInt`, `randomFill` och `getRandomValues` i spelservern, `grund/spelbord` och en speltyps `spelbord` | I `npm run granser` |
| `verktyg/granser.ts` | Orden `createRng` och `allowDeterministic` i all kod utom den här mappen och prov | I `npm run granser` |

- De två första kastar `RandomPortError`, och kärnan svarar `INVALID_INPUT`.
- Bara prov sätter `allowDeterministic` på en port. De färdiga portarna i `prov/fixtur` har den, och ett prov som bygger en egen port sätter den själv.
- **Det spärren inte ser:** en egen generator som ljuger och säger `secure`, till exempel en som räknar fram tal ur `randomBytes`. Därför kopplar spelservern bara in `secureRandom()`.

## Skalning

`int(min, maxExclusive)` med *r* = maxExclusive − min, där 1 ≤ *r* ≤ 2³² − 1:

1. Gränsen är *L* = *r* · ⌊(2³² − 1) / *r*⌋, en multipel av *r*.
2. Ett ord *w* < *L* ger min + (*w* mod *r*). Ett ord *w* ≥ *L* kastas och ett nytt dras.

I [0, *L*) finns exakt *L*/*r* ord för varje rest, så alla utfall är lika troliga. Risken att ett ord kastas är mindre än *r*/2³², för en sko på 416 kort under en på tio miljoner. Kastade ord räknas i `rejections`.

`float()` ger 53 slumpbitar i [0, 1): (⌊*w*₁/2⁵⌋ · 2²⁶ + ⌊*w*₂/2⁶⌋) / 2⁵³. Kort dras aldrig med `float()`.

## Blandning och dragning

- `shuffle(items)`: Fisher–Yates på en kopia. För *i* = *n* − 1 ned till 1 dras *j* ur 0 till *i*, och platserna byter innehåll.
- `drawWithoutReplacement(items, k)`: samma sak från början, *k* olika element i dragordning.
- `fillUint32(target)`: råa ord till labbets filer och självtestet. Aldrig ett spelutfall. Orden räknas i `proof()` men journalförs inte.

Gränsen och bytesordningen är desamma som i skobevisets egen återspelning (`replayShuffle` i `spel/blackjack/karna/skobevis.ts`).

## Kvitto och kedja

Generatorn anropar `journal(post)` för varje dragning innan utfallet lämnas ut.

| Fält | Innehåll |
|---|---|
| `rngVersion`, `mode`, `seedHash` | Version, läge och, bara i `seeded`, fröets SHA-256 |
| `sequence` | Löpnummer från 1 i just den här generatorn |
| `op`, `min`, `max`, `size`, `count` | Dragningens sort (`int`, `float`, `shuffle` eller `draw`) och storlek |
| `words`, `rejections` | Dragna ord, de kastade inräknade, och antalet kastade |
| `outcome` | Utfallet |
| `receipt` | SHA-256 av `game-rng/1⏎<op>⏎<kanonisk JSON av utfallet>` |
| `chain` | SHA-256 av `<föregående kedja>⏎<kvitto>`. Startvärdet är SHA-256 av `game-rng/1⏎<läge>⏎<seedHash eller tomt>` |
| `samples` | Alla dragna ord i ordning, bara med `recordSamples: true` |

⏎ är ett radbyte (`\n`), och avtrycken skrivs som gemen hex. Kanonisk JSON sorterar nycklarna och tar bara null, booleska värden, ändliga tal, strängar, listor och vanliga objekt.

- `verifyJournal(poster)` räknar om varje kvitto och kedjan från löpnummer 1. Den finner ändrade utfall, luckor, omkastad ordning och byte av källa.
- En journal som kastar stoppar dragningen. Löpnumret har ändå gått fram, så luckan syns.
- `journaledDraw(port, dragning)` är vägen för spel. Den kör exakt en dragning på en ny generator och lämnar ut utfallet först när posten går att räkna om.
- **Kedjans räckvidd:** en generator per dragning ger en kedja med en post. Kedjan bevisar en dragning men binder inte ihop flera. En dragning i en transaktion som rullas tillbaka lämnar ingen post. Ordningen mellan dragningar ska komma ur spelbordets revisionskedja.
- **Visningen rör aldrig utfallet (P6):** ett fel i visningen får aldrig stoppa eller rulla tillbaka ett utfall. En kasserad dragning lämnar inget spår här, så ett nytt försök vore en omdragning som ingen ser.
- `rngReceipt(post)` är det som får sparas bredvid ett hemligt utfall. Kvittot är ett avtryck utan salt. Ett utfall med få möjliga värden går att gissa ur det, så ett sådant kvitto får aldrig visas före utfallet. Skons kvitto hålls hemligt tills skon är stängd.

## Versionslås

`RNG_VERSION` står i varje post. En ändring som kan ändra ett utfall, ett kvitto eller antalet dragna ord höjer versionen i samma PR. Proven räknar om blocken och kvittona ur beskrivningen här, och `prov/facit.json` låser 20 frön mot den gamla koden.

Den kodmängd ett labb provar är mappens Git-träd: `git rev-parse <commit>:grund/slump` ger samma värde på alla plattformar.

## Så kör ett labb proven

Verktyget kräver Node 24 och inga installerade paket. Råströmmen kommer alltid ur `secure`. Kör från repots rot.

```text
# Inbyggt självtest: 10 prov, vart och ett underkänns vid p < 0,0001
node grund/slump/stickprov.ts --self-test
node grund/slump/stickprov.ts --self-test --scale 10

# NIST SP 800-22 STS: 100 strömmar à 1 000 000 bitar = 3 125 000 ord
node grund/slump/stickprov.ts --count 3125000 --out sts.bin --bits sts.txt

# Dieharder: stor binärfil, 4 byte per ord
node grund/slump/stickprov.ts --count 1000000000 --out dieharder.bin
dieharder -a -g 201 -f dieharder.bin

# Skalade utfall, här platserna i en sko på 416 kort
node grund/slump/stickprov.ts --count 10000000 --out stream.bin --ints sko.txt --range 0:416
```

| Fil | Innehåll |
|---|---|
| `--out` | Källans byteström oförändrad. Läst som 32-bitarstal är den little-endian på x86-64 och arm64 |
| `--bits` | Samma bytes som tecknen `0` och `1`, mest signifikant bit först i varje byte, utan avskiljare |
| `--ints` | Lika många separata `int(min, maxExclusive)`, ett decimaltal per rad |
| `<out>.json` | `rngVersion`, läge, antal ord, byte- och bitordning, `packageTree` och `packageClean` (mappens Git-träd och om arbetskopian avviker), versionerna av Node och OpenSSL, tidpunkt samt storlek och SHA-256 per fil |

- Alla filer öppnas innan något dras. Ett stickprov som avbryts tar bort sina filer. En fil utan `<out>.json` är inget underlag.
- **NIST STS:** kör `assess` med strömlängden 1 000 000, välj filinmatning, ange `sts.txt` som ASCII eller `sts.bin` som binär och 100 strömmar. Sammanställningen hamnar i `experiments/AlgorithmTesting/finalAnalysisReport.txt`.
- **Dieharder:** `-g 201` läser en rå binärfil. Är filen för kort spolar Dieharder om och varnar, och då räknas inte resultatet. Hela sviten `-a` behöver flera GB.
- **Skalningen:** prova `--ints` mot en jämn fördelning, till exempel med chi-två per värde.
- **Självtestet** kör chi-två på `int(0, 3)`, `int(0, 10)`, `int(0, 416)`, `int(0, 37)` och 100 klasser av `float()`, andelen under 2³⁰ i `int(0, 3 · 2³⁰)`, frekvens och runs på en miljon råa bitar (formlerna ur NIST SP 800-22) samt chi-två över alla 120 ordningar av fem element och över kort × plats i en lek på 52 kort. En frisk generator underkänns ungefär en gång på tusen. Kör då om: ett upprepat fel i samma prov är ett fynd. `--seed <text>` gör körningen förutsägbar men provar inte källan i drift.

De tunga sviterna körs av labbet, inte i CI. Självtestet och proven i repot visar att koden gör det som står här. De är ingen certifiering.

## Vad ett labb brukar begära

- Källkoden för den låsta versionen: den här mappen och spelets `karna`, som anropar den.
- Beskrivningen av källa, skalning och blandning, alltså den här filen.
- Råa strömmar ur samma källa och version som i drift, med metadata, och skalade utfall för varje intervall ett spel använder.
- Hur ett utfall hindras från att kastas och dras om, och hur kvitton räknas om.

Så räknas en stängd sko om: kör `createRng({ mode: 'replay', samples, allowDeterministic: true })` med skobevisets `samples` och `shuffle` på kortleken i ordningen lek, färg (♠ ♥ ♦ ♣), valör (A till K) med `serial` 1 till 416. Kvittot ska bli detsamma, `verifyJournal([{ ...rng, outcome }])` ska godkänna det, och `rng.mode` ska vara `secure`.

## Prov

| Fil | Visar |
|---|---|
| `prov/slump.test.ts` | Generatorn enligt beskrivningen ovan, och vad filerna får importera |
| `prov/kvitto.test.ts` | `journaledDraw` nekar allt som inte går att bevisa och varje förutsägbar generator ur en omärkt port, och `digest` håller nycklarnas ordning |
| `prov/kalla.test.ts` | Bara den säkra källan i drift, inga val i porten och ingen reservkälla |
| `prov/stickprov.test.ts` | Labbets filer, också när ett stickprov avbryts, statistiken och att självtestet fäller en generator med modulo |
| `prov/facit.test.ts` | De 20 fröna ur den gamla koden |

Paketets prov använder inte `@scout/prov-fixtur`, eftersom fixturen läser det här paketet.
