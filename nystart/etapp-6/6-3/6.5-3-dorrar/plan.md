# 6.5-3-dorrar: dörrarna för klipp ur en tagning

**Slutsats:** en dörr som sparar en tagnings klipp, tre läsningar, jobbtypen `kapa-tagning` med sin uppgift, och en rättighet till dealerworkern. Två delar, omkring 900 rader med prov (skattat; uppdraget säger 700). Ingen databasfil, inget nytt beroende, ingen skärm, ingen rutt och ingen jobbkod. Planen bygger på läsning: inget är kört än.

## 1. Innehåll

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `grund/databas/roller/03-rattigheter.sql`, `matris.ts` | `INSERT (take_id, cut_version, cut_position)` på `studio.film_clips` till `dealerworker` | 6 | kontraktet |
| `grund/databas/prov/roller-matris`, `roller-bestallning`, `LAS-MIG.md` | Vem som får fylla kolumnerna | 45 | kontraktet |
| `grund/jobb/typer.ts`, `jobbtyper.ts`, `koder.ts`, två prov, `LAS-MIG.md` | Typen `kapa-tagning` och målordet `tagning` | 20 | kontraktet |
| `tjanster/dealerworker/prov/leverantor.test.ts` | Typen är fri från köp | 1 | kontraktet |
| `innehall/filmklipp/kapjobb.ts` (ny) | Jobbets uppgift och mål | 30 | kontraktet |
| `innehall/filmklipp/klippid.ts` (ny) | Klippets id, räknat | 20 | kontraktet |
| `innehall/filmklipp/ledrorelse.ts` (ny) | Från rörelsens avtryck i ledet till rörelsens id och version | 35 | kontraktet |
| `innehall/filmklipp/package.json`, tre prov av de nya filerna | Tre rader sist i `exports`, och proven | 125 | kontraktet |
| `innehall/filmklipp/lagring.ts` | Sparningen och de tre läsningarna, sist i filen | 210 | dorrarna |
| `innehall/filmklipp/LAS-MIG.md` | Dörrarna, rollerna och vem som inte får läsa | 35 | dorrarna |
| `innehall/filmklipp/prov/tagningsvarld.ts`, `kapade-klipp.test.ts`, `kartfilmer.test.ts` (två nya) | Världen och de farliga proven | 400 | dorrarna |

**Avgöranden**

| Sak | Så blir det | Skäl |
|---|---|---|
| Vad anroparen säger | Bara det som den ensam vet: ledets nummer, filerna, rörelsen, bilden och de två rutorna för handen. Rutor, handling, mål, ankare, metod, kvalitet, kamera, bordsform, takt, original, dockans film och beställning läser dörren själv ur tagningen och snittet | Det som inte skickas in kan inte bli fel |
| Granskning och rättighet | Nämns aldrig i insättningen. Databasens förval är `pending` och `unclear` | Rollen får inte heller skriva dem |
| Generationen | Ett argument: 1 till 40 tecken, små bokstäver, siffror och bindestreck, aldrig ett UUID | Nytt räknesätt ger nya klipp utan att dörren ändras |
| Uppslaget av rörelsen | `lasListansRorelser` räcker, så ingen ny SQL. Jobbet skickar in listan, och en ren funktion letar i radernas kedjor | Förslaget i 6.5-F2, att gå via rörelsens referensfil, håller inte: alla paketets rörelser delar listans fil |
| Rättighetens plats | En egen rad under rubriken *tagningar (069)*, inte i listan under 061 | Två prov lägger in databasen utan 069 och väntar att felet nämner `film_take…`. I listan under 061 hade kolumnen troligen fallit först |
| Kartans urval | Samma klipp som `lasDealernsFilmklipp` visar, utan dem vars filer inte går att visa. Spärrade, raderade och tillbakadragna är alltså inte med | Annars spelar kartan ett klipp som den inte har |

**Lämnas:** jobbet och knappen (6.5-3), hålet vid kortet (6.5-4), mjuk skarv (6.5-6). `lasTagningensKlipp`, `lasFilmdealrarnasKlipp` och `lasScenklipp` ändras inte.

## 2. Det ägaren ser

Inget, och inget nytt går att öppna. På den egna datorn: `node prov/databas/kor.ts innehall/filmklipp`, samma med `grund/jobb` och `grund/databas`, och `node verktyg/prov.ts tjanster/dealerworker/prov/leverantor.test.ts`.

## 3. Dörrar

Rena filer. `./kapjobb` går att köra i webbläsaren, `./klippid` bara på servern:

```ts
// ./kapjobb. Precis de tre fälten, annars null. Målet: dealer/<dealer>/tagning/<tagning>, utan snittversionen.
export type Kapjobb = { readonly dealer: string; readonly tagning: string; readonly version: number };
export function lasKapjobb(payload: unknown): Kapjobb | null;
export const kapmal: (val: Pick<Kapjobb, 'dealer' | 'tagning'>) => string;
// ./klippid. Ett UUID (version 8) ur SHA-256 av de fyra. `led` räknas från 1.
export function klippId(val: { readonly tagning: string; readonly version: number; readonly led: number; readonly generation: string }): string;
// ./ledrorelse. Null när ingen rad har filmen eller när ledet inte ryms i en bit av kedjan: klippet sparas ändå.
export type Listrorelse = { readonly id: string; readonly version: number; readonly rad: Schemarad | null };
export function rorelseForLed(rorelse: Ledrorelse | null, lista: readonly Listrorelse[]): Filmklipp['rorelse'];
```

`./lagring`, sist i filen:

```ts
export type Kapatklipp = Pick<Filmklipp, 'rorelse' | 'handbyte' | 'slappruta' | 'bild' | 'utsnitt' | 'genomskinlighet'> & {
  /** Ledets nummer i snittet, från 1. */
  readonly led: number;
  readonly film: string; readonly spar: string | null;
};
type Snittval = { readonly tagningId: string; readonly dealerId: string; readonly version: number; readonly generation: string };
/** Rollen dealerworker. Id:na i samma ordning som `klipp`. `fanns` när alla redan fanns och är lika. */
export function sparaTagningensKlipp(tx: Tx, ny: Snittval & { readonly klipp: readonly Kapatklipp[] }):
  Promise<{ readonly utfall: 'ny' | 'fanns'; readonly klipp: readonly string[] }>;
/** Rollen dealerworker: det som redan är gjort, i ledens ordning. */
export function lasGjordaKlipp(db: Las, sokt: Snittval): Promise<readonly { readonly id: string; readonly led: number }[]>;
/** Rollen studio, tagningens sida: alla klipp som är kapade ur tagningen. */
export function lasKapadeKlipp(db: Las, sokt: { readonly id: string; readonly dealerId: string }):
  Promise<readonly { readonly id: string; readonly led: number; readonly version: number; readonly generation: string; readonly granskning: Granskning }[]>;
export type Kartfilm = Dealerklipp & { readonly id: string; readonly tagning: string | null; readonly version: number | null };
/** Rollen studio, BARA kartan i steg 3. Har ogranskat och underkänt: steg 4, en scen och en spelare får aldrig läsa den. */
export function lasDealernsKartfilmer(db: Las, dealerId: string): Promise<readonly Kartfilm[]>;
```

**Sparningens ordning:** formen, dealerns lås delat (`taDealernsLas`), tagningen finns kvar, snittversionen är tagningens, rörelserna finns, alla filer låses i ett anrop med `lasFilerForPekare`, klippen prövas med `provaKlipp`, insättning med `ON CONFLICT (id) DO NOTHING`, omläsning och jämförelse. Jämförelsen tar också med original, dockans film, beställning, tagning, snittversion och led, som `sammaKlipp` inte ser.

| Fel | När |
|---|---|
| `ogiltigt` | Fel form, tom lista, samma led eller film två gånger, led utan handling, led med kort utan kortspår, film eller spår som är privat (också tagningens original och en stillbild) eller av fel sort, original eller dockfilm som inte är privat |
| `saknas` | Okänd, borttagen eller en annan dealers tagning. Okänd snittversion, led som inte finns, okänd rörelse, fil som är begärd bort |
| `inaktuell` | Ett klipp med samma id finns med annat innehåll |
| `ogiltig_data` | Databasens egna spärrar: personen raderas, REPEATABLE READ |

**Jaet prövar dörren inte**, precis som `sparaTagning`. Den som anropar gör det med `dealerbevis` i samma transaktion. Det skrivs vid dörren och prövas i 6.5-3.

## 4. Prov

Inga prov flyttas: de gamla repona har ingen tagning i en databas. **S** ska ses falla en gång.

| Prov | Vad |
|---|---|
| `kapade-klipp` (nytt, riktig PostgreSQL för samtidigheten) | **S** Två samtidiga sparningar ger ett klipp per led. **S** Radera tagningen och spara samtidigt, åt båda hållen: den som kommer sist nekas, och inget klipp pekar på en borttagen tagning. **S** En rad per nej i tabellen ovan, och 41 tecken i generationen. Samma anrop igen ger `fanns`, ett annat innehåll `inaktuell`. Två generationer ger två klipp per led som aldrig möts (`motas`). Ett klipp utan känd rörelse sparas. Sparningen rör inte `film_dealer_versions`, `film_dealer_clips` eller `clip_choices`. Rollerna `webb` och `spelserver` nekas av databasen. De två läsningarna av klippen |
| `kartfilmer` (nytt) | Ogranskat och underkänt är med. **S** Privat fil, begärd fil, raderad persons klipp och en annan dealers är inte med. Okänd dealer ger tom lista. `lasFilmdealrarnasKlipp` och `lasScenklipp` svarar likadant före och efter en sparning |
| `kapjobb`, `klippid`, `ledrorelse` (nya) | Ett fält för mycket eller för lite nekas. Samma fyra värden ger samma id, och varje ändrat värde ett annat. Filmens egen rad, en bit mitt i en kedja, okänt avtryck och rutor utanför, med påhittade avtryck |
| `roller-matris`, `roller-bestallning` (ändrade) | **S** Dealerworkern får fylla de tre kolumnerna men fortfarande inte `rights`, `remarks` eller `review`. Studio är oförändrad |
| `koder`, `jobbtyper`, `leverantor` (ändrade) | Målet godkänns. Typen har 3 försök och 30 minuter, är inte betald och har ändamålet `bygga` |

## 5. Beroenden och `granser.json`

Inga nya beroenden, ingen ändring i låsfilen och ingen i `granser.json`: `innehall/filmklipp` äger eller läser redan varje tabell som dörrarna använder, och har redan `rorelsescheman` som beroende.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `kontraktet` | `grund/databas`, `grund/jobb`, provet i `tjanster/dealerworker`, och i `innehall/filmklipp`: `kapjobb.ts`, `klippid.ts`, `ledrorelse.ts`, deras prov och `package.json` | Inget. Skriver rättigheten, `klippid.ts` och `exports` **först av allt** |
| `dorrarna` | I `innehall/filmklipp`: `lagring.ts`, `LAS-MIG.md`, `prov/tagningsvarld.ts` och de två nya proven av lagringen | `klippid.ts` och rättigheten |

Fler delar lönar sig inte: all SQL måste ligga i `lagring.ts`.

## Till ledaren

- **Molnet:** rättigheten läggs när `installera.ts` körs. Det ska ske efter mergen och före jobbet i 6.5-3, annars nekas varje sparning.
- **Generationen (6.5-3):** `motas` kräver samma generation. Räkna den ur räknesättets nummer och det som styr utseendet, inte ur tagningens id, annars möts aldrig klipp ur två tagningar av samma dealer.
- **Publik film utan klipp (6.5-3):** en publik fil kan inte bära personens märke. Registreras filmen i en egen transaktion och jobbet sedan bryts, finns en film som inget pekar på och som raderingen av personen därför inte hittar. Registrera filmerna i samma transaktion som `sparaTagningensKlipp`, och se till att städningen tar en uppladdning som aldrig fick en rad.
- **Två försök samtidigt (6.5-3):** har de laddat upp var sin film får det andra `inaktuell`. Jobbet läser då `lasGjordaKlipp` och är klart.
- **Också i 6.5-3:** `dealerbevis`, `overTaket`, `provaKortspar` och spärren `hal`. Inget av dem prövas av dörren.
- **Filmad docka:** ledet pekar på den bakade filen, inte på paketets film, så rörelsefälten blir tomma. Klippet fungerar ändå.
- **Krockar vid intaget:** sista raderna i `exports`, `lagring.ts` och `LAS-MIG.md` i `innehall/filmklipp`, och listorna i `grund/jobb`. Båda sidor behålls.
