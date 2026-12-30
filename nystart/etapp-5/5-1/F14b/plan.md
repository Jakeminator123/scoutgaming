# F14b: uppföljningen av paketintaget

**Slutsats:** nio rättningar i `innehall/rorelser`, i tre delar. Omkring 480 rader med prov (skattat). Inget nytt beroende, ingen ny dörr och ingen ändring i `granser.json`. Provat i förväg på det riktiga paketet: dealerns kort 3 till 7, med draget före och kapade vid skon, godtas alla av `provaRorelse`. I dag nekas alla.

## 1. Innehåll

| Fil i `innehall/rorelser/` | Gör | Fynd | Del |
|---|---|---|---|
| `paket/format.ts` | Bara typerna: `Slag`, och två nya fält i `Kvitto` (avsnitt 3) | 5, 8 | 1 |
| `paket/las.ts` | Gränser för spåret. Dealerns lagda kort som ställning. Okända värden i `antal` | 4, 5 | 1 |
| `ta-in.ts` | `--skriv` kräver `--namnlista`. Namnlistan prövas också utan prickar. Kvittots nya fält | 1, 2, 5 | 1 |
| `LAS-MIG.md` | Reglerna nedan, kort | alla | 1 |
| `paket/rader.ts` | Avståndet mäts till filmens mål. `bordsavtryck`. Ställningarna läses i namnordning | 3, 6, 8 | 2 |
| `paket/spar.ts` | `helGiv` kapar vid skon, och kräver skon i båda ändar | 7, 9 | 3 |
| `prov/` | Avsnitt 4 | alla | 1–3 |
| `paket/kvitto.ts` | Skrivs om av kommandot i hopsättningen, aldrig för hand | 5, 8 | hopsättningen |

**Reglerna**

1. **Skriva:** `taIn` med `skriv` men utan `namnlista` nekar före allt annat: slutkod 2, en rad som säger varför, och inget skrivet. Det gäller också när inget skiljer. Raden "Namnlistan är inte körd …" stryks, för den kan inte längre visas.
2. **Prickar:** varje rad prövas som den står och utan sina prickar och accenter (`normalize('NFD')` utan `\p{M}`). Har raden inga blir det ett uttryck som i dag. Går formen utan prickar inte att läsa nekas raden med sitt nummer. Texterna som skrivs har bara a till z, så det är formen utan prickar som kan träffa. LAS-MIG säger ändå att båda formerna ska stå i listan.
3. **Målet:** ett lagt kort i en film med mål mäts mot närmaste kortplats som stämmer med målets fält. `ge-kort` pekar ut precis en, `dela` handen, och ett mål med bara `kort` är dealerns rad. Fel plats räknas då i `utanfor` och `storstaMm`. Visar flera filmer samma bild gäller det största avståndet. `lagger` säger som förut var kortet faktiskt ligger. En film utan mål mäts som i dag.
4. **Spåret:** högst 256 MiB uppackat och högst 64 Ki tecken per rad. Radgränsen prövas för varje bit som läses, så att en rad utan slut aldrig växer i minnet. Felen är `Paketfel` utan text ur paketet. Gränserna är säkerhetstak med god marginal, inte tal ur paketet.
5. **Två former som inte längre stoppar:** ett lagt kort utan både `plats` och `hand` är dealerns, och `mal` blir `{ kort }`. Finns bara det ena nekas paketet. Ett värde i `antal` som inte är ett heltal från 0 skrivs i kvittot med nyckel och slag, aldrig värdet. Heter nyckeln som en av manifestets listor nekas paketet, för då säger det fel om sig självt. Nyckeln lyder under teckenregeln och namnlistan, och räknas som en nyckel ur paketet i `FRIA_NYCKLAR`.
6. **Ordningen:** har två ställningar samma bild vann den som stod först i filen. Nu vinner den första i namnordning.
7. **Skon till skon:** givens första och sista bild ska vara bilden för `SKON` (ur `graf.ts`). Bilden jämförs, inte namnet.
8. **Bordets avtryck:** 16 tecken av kamerans åtta jämförda tal och varje kortplats som jämförelsen söker bland, avrundade till en miljondel så att alla datorer räknar lika. Andra mått, som ringarna, ingår inte: jämförelsen använder dem inte.
9. **Kapningen:** slutar sista klippet inte vid skon kapas det vid sin första skarv där efter landningen. Biten slutar i skarvens första ruta, som i grafen. `till` är då skon. Första klippet kapas aldrig, och inget klipp mitt i kedjan.

**Lämnas:** kort till hand 3 och 4 (5c), scenerna (5a), bakningen (F10), och storleksgräns för paketets JSON-filer. F13:s filer, `graf.ts`, `kontroll.ts` och `tolka.ts` rörs inte.

## 2. Det ägaren kan se

Ingen skärm. På datorn med paketet, från repots rot: `node innehall/rorelser/ta-in.ts <mapp med uppackat paket>` svarar "Inget skiljer.", och med bara `--skriv` till säger det att namnlistan saknas. Dealerns hela givar syns först på dockan (F10) och i scenerna (5a).

## 3. Dörrar

`exports` är oförändrat, och `lasSpar` och `helGiv` har samma signaturer.

```ts
// ./paket/format
export type Slag = 'tal' | 'text' | 'ja-nej' | 'lista' | 'post' | 'tomt';   // tal: negativt eller med decimaler. tomt: null
// Kvitto får:
readonly uppgivetOtolkat: { readonly antal: number; readonly slag: Readonly<Record<string, Slag>> };   // efter uppgivet
// Kvitto.bordet får, efter platser:
readonly avtryck: string;

// Internt. las.ts:
export type Paketpos = { readonly bild: number; readonly mal?: { readonly plats?: Plats; readonly hand?: HandNr; readonly kort: number } };
// Paket får: readonly antalOtolkat: Readonly<Record<string, Slag>>;
export type Spargranser = { readonly uppackat: number; readonly rad: number };
export const SPARGRANSER: Spargranser;
export function varjeRad(sokvag: string, gor: (rad: string) => void, granser?: Spargranser): Promise<void>;
// Internt. rader.ts:
export function bordsavtryck(kamera?: Bordsmatt['kamera'], platser?: readonly { id: KortId; x: number; z: number }[]): string;
```

**Ändrat beteende i `helGiv`:** `[drag, dealerns kort 3]` ger nu en giv. En kedja från handbytet till handbytet nekas, också för ett dealerkort.

## 4. Proven

Inget flyttas ur de gamla repona. Omkring 14 nya fall (skattat). Varje rättning tas bort i minnet en gång, och kvittot säger vilka fall som blev röda.

| Fil | Nytt |
|---|---|
| `ta-in.test.ts` | `--skriv` utan namnlista: slutkod 2 och inget skrivet, i `taIn` och i en riktig körning. Ett påhittat ord med å, ä och ö i listan träffar texten utan prickar. Samma paket i en annan ordning (filmer, ställningar, `antal`, underlagets listor och nycklar, spårets rader), med två namn på en bild, ger samma lista byte för byte. Hela vägen med en ställning för dealerns kort. Hela vägen med nya nycklar i `antal`, ett fall per slag: värdet syns varken i filerna eller i utskriften |
| `paketformat.test.ts` | En för lång rad nekas genom `lasPaket`, med och utan radslut. För stort uppackat spår nekas, både med en liten gräns i `varjeRad` och med den riktiga gränsen genom `lasPaket` (hopfogade gzip-delar med tomma rader). Precis på gränsen går igenom. Bara `plats` eller bara `hand` nekas. Fel värde för en lista som finns nekas |
| `rader.test.ts` | Ett kort på en annan kortplats än målets räknas som avvikelse, också när en film utan mål visar samma bild. `dela` och dealerns kort prövas mot sina fält. `bordsavtryck` ändras av vart och ett av kamerans åtta tal och av en flyttad kortplats |
| `lista.test.ts` | Varje rad med mål lägger kortet på målets plats, och varje `ge-kort` lägger precis ett. Provet jämför själv och lånar inte regeln ur `rader.ts`. Kvittots avtryck är det som räknas om nu |
| `paketspar.test.ts` | Ett dealerkort som går förbi skon till vilan ger samma rutor som draget och kortet hem till skon, också när filmen står still vid skon i flera rutor. En skarv vid skon före landningen kapar inte. Från handbyte till handbyte nekas. Går klippet aldrig till skon nekas det |

**Fall som ändras med reglerna, inte för att bli gröna:** i `ta-in.test.ts` de fyra som skriver utan namnlista, och det som väntar ett uttryck per rad. I `paketspar.test.ts` meningen om hel giv, och fallet "behöver draget", som får en kedja från skon till skon. I `rader.test.ts` jämförelsen av hela `bordet`. Nya filmer till minipaketet läggs till i provet genom `kalla`: `minipaket.ts` ändras inte, för dess tal står i andra prov.

## 5. Beroenden och granser.json

Inget nytt beroende och ingen ny rad.

## 6. Delarna

Tre delar, samtidigt, utan gemensamma filer. **Del 1 skriver typerna i `paket/format.ts` först av allt**, och de andra läser dem där.

1. **intaget:** `paket/format.ts`, `paket/las.ts`, `ta-in.ts`, `LAS-MIG.md`, `prov/ta-in.test.ts`, `prov/paketformat.test.ts`.
2. **bordet:** `paket/rader.ts`, `prov/rader.test.ts`, `prov/lista.test.ts`.
3. **givarna:** `paket/spar.ts`, `prov/paketspar.test.ts`.

Till hopsättningen är `npm run typer` rött för `paket/kvitto.ts`, som saknar de två nya fälten, och två fall i `lista.test.ts` är röda. Ingen del rättar det för hand.

**Hopsättningen:** kör kommandot med `--namnlista` och `--skriv`, och sedan utan `--skriv`: "Inget skiljer." `git diff` på `paket/lista.json` ska vara tom. I dagens lista ligger varje `ge-kort` på sin plats, och ingen bild har två namn. Skiljer något ändå förklaras det, och provrundorna i `spel/blackjack` körs om. Pröva sedan `helGiv` med draget på varje dealerkort från nummer 3, genom `provaRorelse`, och på spelarnas givar som i F14. Utfallet går i kvittot, inte i kod.

Kontroller: `npm run typer`, `npm run lint`, `npm run granser`, `npm run form`, `node verktyg/repo.ts`, `node verktyg/prov.ts innehall/rorelser` och `node verktyg/prov.ts spel/blackjack`.

## Till ledaren

- `plan-5-1.md` saknar raden F14b, och `rorelsepaketet.md` säger inte att `helGiv` kapar. Båda ligger utanför leveransen.
- Bakningen läser `helGiv`: en kedja som inte börjar vid skon nekas nu alltid.
- Ändras kortplatserna eller kamerans tal i `innehall/bord` blir `lista.test.ts` rött tills kommandot är kört igen, också när versionen inte är höjd. Det är meningen, men det kräver paketet på datorn.
