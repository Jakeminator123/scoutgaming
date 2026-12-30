# F8: bordets tider

**Slutsats:** `leadMs` blir 4 700 och `cardMs` 2 500, räknade ur paketets lista med grafen. Tiden per kort med överlapp, 1 700, läggs som en egen konstant bredvid. Provet faller när ett tal är för kort för paketets filmer. Omkring 200 rader med prov (skattat), ett bygge i en del. Beställningen är rad F8 i [planen](../../plan-5-1.md) och i [rorelsepaketet.md](../../rorelsepaketet.md), avsnitt 4.

## 1. Innehåll

| Fil i `spel/blackjack` | Gör | Rader (skattat) |
|---|---|---:|
| `kontrakt/tider.ts` | Talen byts, den nya konstanten läggs till, och `PROVTAL` byts mot var talen kommer ifrån och hur de räknas om | 15 |
| `prov/tider.test.ts` | Ny. De tre tidsproven flyttar hit ur `granser.test.ts`, och provet av rörelsernas tider skrivs om | 160 |
| `prov/granser.test.ts` | De tre tidsproven och deras importer tas bort. Raden om frysta objekt läser fortfarande `ROOM_GAME_TIMERS` och `RORELSETIDER` | −20 |
| `LAS-MIG.md` | Raden för `tider.ts` i tabellen, och en rad under "När ett nytt rörelsepaket tas in" | 3 |

**Så räknas talen.** Räknat 30 december med ett tillfälligt skript på den incheckade listan. Skarvrutan räknas en gång per följd, så som `kedja` gör. Byggaren räknar om dem i provet.

| Tal | Längsta kedja | Räknat | Kontraktet |
|---|---|---:|---:|
| `leadMs` | Vilan till skon, med det längsta av: bara vägen (0,87 s), delningen (1,50 s) och vändningen (4,67 s) | 4,67 s | 4 700 |
| `cardMs` | Skon till skon, ett kort. Spelarna 2,07 till 2,50 s, dealern 1,27 till 1,63 s | 2,50 s | 2 500 |
| `KORT_MED_OVERLAPP_MS` | Handbytet till handbytet, ett kort. Spelarna 1,27 till 1,70 s, dealern 1,40 till 1,63 s | 1,70 s | 1 700 |

- Vändningen är 3,83 s från vila till vila. Den räknas till skon, för korten räknas från skon och den vägen måste också rymmas.
- Dealerns andra kort går inte att lägga med överlapp till nästa kort, för kedjan stannar. Det är rätt: det är givens sista.

**Lämnas till senare:** att bordet använder tiden för överlapp (6a), egna tider per scen (etapp 6). Insamlingen räknas inte in, enligt målbilden. Ingen ändring i `Speltider`, databasen, `grund/`, `prov/fixtur` eller `spelbord/`.

## 2. Det ägaren kan se

Ingen ny skärm. Från repots rot, utan paketet: `node verktyg/prov.ts spel/blackjack`. Provet skriver de tre talen med längsta kedja och marginal, och en rad per händelse i tabellen nedan. Tiden vid bordet märks när ett spel publiceras efter bytet. Redan publicerade spel behåller sina frysta tal.

## 3. Dörrar

`@scout/spel-blackjack/kontrakt/tider` finns redan. Namnen och formen står kvar, och en konstant är ny:

```ts
export const ROOM_GAME_TIMERS: Readonly<{ betMs: number; actionMs: number }>;   // oförändrad
export const RORELSETIDER: Readonly<{ leadMs: number; cardMs: number }>;        // 4700 och 2500
/** Används först när ordningen (5.1 PR 6a) vet att dealern har överlapp. Fryses inte i spelversionen. */
export const KORT_MED_OVERLAPP_MS: number;                                      // 1700
export type Speltider = { insatsMs: number; beslutMs: number; ledMs: number; kortMs: number }; // oförändrad
export function speltider(): Speltider;                                         // oförändrad
```

Filen är ren och läser aldrig listan. Bara provet läser `@scout/innehall-rorelser/paket/{graf,lista,format}`.

## 4. Proven

Ur de gamla repona: 0 fall. Inom mappen flyttar 3 fall ur `granser.test.ts`, två oförändrade och ett omskrivet. Nya, i `prov/tider.test.ts`:

1. **Talen rymmer listans längsta kedja**, i varje läge. Lägena räknas med `kedja` över varje kort (mål och kortplats) och varje delning som listan har, aldrig ur ett antal. Jämförelsen görs i hela tal: `rutor * 1000 <= ms * bilderPerSekund`. Vägen till skon, vändningen, och varje kort från skon till skon måste gå utan lucka och stopp, annars faller provet. Med överlapp mäts de kort som har en sådan film. Resten går över skon och skrivs ut, och har inget kort en sådan film används inte talet (ändrat efter granskningen, F8-1). Marginalen skrivs med `t.diagnostic`, och är paketet kortare händer inget mer.
2. **Formen:** `leadMs` och `cardMs` är enda nycklarna, och de tre talen är hela hundratal.
3. **Ingen rörelse spelas fortare än 1,5 gånger** (planens rad S4). Händelserna skrivs med `steg()` ur `provrundor.ts`, utan väntan. Varje händelse som servern gör i ett svep jämförs med `leadMs + kort * tid per kort`, i båda lägena. Raderna är tabellens sex och de fem där mer än en sak sker före eller efter korten: giv, titt och vändning, titt och vändning, kort och vändning, kort, vändning och ett dealerkort, och delning och vändning.
4. **Räkningen på ett litet paket i koden**, med påhittade id:n, handräknade rutor och en annan bildhastighet än listans: skarvrutan räknas en gång, och rätt film är längst i varje läge.
5. **Fälls:** på det lilla paketet ger precis det räknade talet inget fel och 1 ms mindre ett fel som säger vilket tal det gäller, för vart och ett av de tre. En förlängd film fäller. En kortare film fäller inte. En saknad film för vändningen fäller.

Fel pekar ut en film med `pekaUt` ur `tackning.ts`, aldrig med paketets id.

**Planens tabell omräknad** (sekunder, vilan till skon efter sista kortet, det längsta över platserna, räknat med samma skript; givens rad för 3 platser är det längsta av fyra uppsättningar i stigande ordning; byggaren räknar given i kärnans ordning, plats 7 först):

| Händelse | Rörelser utan överlapp | Med överlapp | Bordet väntar (4,7 och 2,5) | Fart utan | Med tiden för överlapp (4,7 och 1,7) | Fart med |
|---|---:|---:|---:|---:|---:|---:|
| Giv, 1 plats | 8,40 | 7,53 | 14,7 | 0,57 | 11,5 | 0,66 |
| Giv, 3 platser | 17,20 | 13,53 | 24,7 | 0,70 | 18,3 | 0,74 |
| Giv, 7 platser | 33,93 | 24,17 | 44,7 | 0,76 | 31,9 | 0,76 |
| Ett kort till | 3,33 | 3,33 | 7,2 | 0,46 | 6,4 | 0,52 |
| Delning och två kort | 6,43 | 5,57 | 9,7 | 0,66 | 8,1 | 0,69 |
| Vändning och fem dealerkort | 12,67 | 12,67 | 17,2 | 0,74 | 13,2 | 0,96 |
| Giv till 1 plats, titt och vändning | 15,03 | 14,17 | 14,7 | 1,02 | 11,5 | 1,23 |
| Titt och vändning, inget kort | 5,83 | 5,83 | 4,7 | 1,24 | 4,7 | 1,24 |
| Kort och vändning | 7,97 | 7,97 | 7,2 | 1,11 | 6,4 | 1,24 |
| Kort, vändning och ett dealerkort | 10,40 | 10,40 | 9,7 | 1,07 | 8,1 | 1,28 |
| Delning och vändning | 11,07 | 10,20 | 9,7 | 1,14 | 8,1 | 1,26 |

Fart över 1 betyder att rörelserna måste spelas fortare än de är filmade. Slutar händelsen med en vändning räknas den till vilan.

## 5. Beroenden och granser.json

Inget nytt beroende och ingen ny rad. `spel/blackjack` har redan `@scout/innehall-rorelser` som provberoende sedan F15.

## 6. Delarna

En del, `tiderna`. Kontraktet och provet är för små för att delas och hänger ihop. Kontroller: `npm run typer`, `npm run lint`, `npm run granser`, `npm run form`, `node verktyg/repo.ts`, `node verktyg/prov.ts spel/blackjack` och `node verktyg/prov.ts innehall/rorelser`.

## Till ledaren

- **Bordet väntar längre än rörelserna i en giv:** 44,7 s mot 33,9 s på sju platser utan överlapp. Varje kort får tiden för den längsta filmen, och `leadMs` bär vändningen fast given inte har någon. Med provtalen var det 52 s. Planens "omkring 34 s" är rörelsernas tid, inte bordets.
- **Fem händelser är längre än väntan** (de sista raderna i tabellen), för `leadMs` rymmer den längsta av sakerna och inte två i rad. Farten når högst 1,24 med bordets tal, under gränsen 1,5. Ska allt rymmas i fart 1 behöver `leadMs` vara omkring 6 100. Det är ledarens val, och leveransen följer avgörandet.
- **Inget prov och ingen fixtur bär 4 000 och 3 000** som bordets tider utom `granser.test.ts` indirekt. `prov/fixtur/innehall.ts` rad 428 och 429 och `grund/databas/prov/schema-publicering.test.ts` rad 41 och 42 har egna tal och läser inte kontraktet.
- **Dokument som säger provtal eller de gamla talen:** `nystart/MALBILD.md` rad 314 och 461, `nystart/etapp-5/plan-5-1.md` rad 10, 212 och 517 till 530, `nystart/etapp-5/dorrar-5.md` rad 86, `nystart/etapp-5/plan-5-2.md` rad 561, `nystart/etapp-5/rorelsepaketet.md` rad 159, `nystart/etapp-4/plan-5.md` rad 514, `nystart/etapp-4/dorrar.md` rad 1245 och `nystart/flyttlista/LISTA.md` rad 89. Kvittona i `nystart/etapp-4/steg-2/` är historik.
