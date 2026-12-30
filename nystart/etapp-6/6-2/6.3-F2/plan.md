# 6.3-F2: raderingen i grund/filer

**Slutsats:** omkring 800 rader med prov (skattat; förplanen sade 600), i två delar. Allt ligger i `grund/filer`. Ingen databasfil, inget nytt beroende och ingen ny låsklass. En fil i en låst scen går inte att begära bort. Raderingen av en hel person och listan per dealer behöver vyerna i 6.3-F1 och lämnas dit.

## 1. Innehåll

| Fil i `grund/filer` | Gör | Rader | Del |
|---|---|---:|---|
| `radering.ts` (ny) | Begär, listar det som är kvar, markerar som borta, föräldralösa och deras gravsten, personens sista tillstånd | 150 | B |
| `pekare.ts` | Ny: `lasScenensFiler`, för den som låser en scen | 20 | B |
| `fel.ts`, `index.ts` | Koden `anvands` (409), och de nya namnen i dörren | 10 | B |
| `LAS-MIG.md` | Raderingens steg, radlåset i låstabellen, det som inte går | 45 | B |
| `lager.ts`, `publikt.ts`, `leverantor.ts`, `typer.ts` | `taBort` i båda lagren, och kort livslängd på publika filer | 85 | A |
| Prov | Avsnitt 4 | 490 | A, B |

**Avgöranden**

1. **Begäran är porten.** Den går inte att ångra (`asset_deletion_is_final`), och efter den nekar `lasFilerForPekare`. Därför prövas användningen där, inte när filen tas ur lagret.
2. **Ordningen är: lås raden, sök, sätt tiden.** `begarRadering` låser med `FOR UPDATE` i id-ordning och söker sedan i `studio.scene_files` med en ny fråga. Den som sparar en pekare samtidigt har då antingen sparat, och syns, eller väntar och nekas. Att sätta tiden före sökningen går inte: vyn döljer en begärd fil, så sökningen hade alltid svarat att filen är fri.
3. **Används betyder att filen visas i någon låst scenversion,** hos vilket bolag som helst och också i en gammal version. Spelets egna val av bakgrund och bord kommer ur låsta scener och täcks. Är en fil i anropet använd nekas hela anropet, och ingen tid sätts.
4. **En föräldralös fil är en uppladdning som aldrig fick en rad i registret** och vars tillstånd har gått ut. Så säger förplanens prov: städningen rör aldrig en fil med rad. En fil som har en rad men som inget innehåll pekar på räknas inte.
5. **En föräldralös fil får en gravsten:** en rad i registret som är begärd bort från början. Sedan går den samma väg som andra, listas inte igen nästa dygn, och ett sent slutanrop får `saknas`. `dealerworker` har redan rätten.
6. **Ingen väntar i en transaktion.** Begäran sparas, sedan anropas lagret, sedan markeras raden. Varje steg går att göra om. Två städare samtidigt gör ingen skada.
7. **Tillståndet håller raden.** `markeraRaderad` nekar medan ett tillstånd för sökvägen gäller, annars kan filen läggas upp igen efter borttagningen. `kvarAttRadera` säger hur länge.
8. **Kort livslängd är förvalet.** Publika filer av slagen `dockor`, `rorelser`, `scener` och `filmklipp` sparas med en timme, om den som sparar inte säger att dealern saknar person. Den som glömmer får alltså det säkra. Andra slag behåller leverantörens förval.

**Lämnas**

| Vad | Till |
|---|---|
| Begära bort en persons filer fast de ligger i låsta scener, och personens publika filer. Kräver att personen är under radering, och det kan `grund/filer` inte läsa | 6.3-F1 (vyn) och 6.3-2 |
| Lista och radera per dealer | 6.3-F1 (`dealer_files`), sedan 6.7-10 |
| Slingan som städar varje dygn | 6.3-F4 |
| Pröva att den publika adressen nekar efter en radering | 6.3-2 |
| Filer utan både rad och tillstånd, till exempel efter ett avbrutet kommando. Leverantörens dörr har ingen lista | Till ledaren |

## 2. Det ägaren kan se

Inget på skärmen. Det här är ett förarbete, och ingen knapp anropar det än. Först syns det i 6.2-4 (*Radera* på kartan) och 6.3-2 (*Radera allt om en person*). På den egna datorn visar `node prov/databas/kor.ts grund/filer` hela vägen: en fil läggs i en tillfällig mapp, begärs bort och försvinner, och grannens fil ligger kvar.

## 3. Dörrar

```ts
// @scout/grund-filer: nytt i PrivatLager och PubliktLager
taBort(path: string, avbryt?: AbortSignal): Promise<void>;
//  Bara vår egen form på sökvägen, annars ogiltigt. Tar filen och kopian i den egna processens cache, och läser sedan att
//  filen är borta. Är den kvar, eller svarar inte lagret, blir det lagring. En fil som redan är borta är inget fel.

// PubliktLager.spara: nytt tredje argument. Utan det får dealerns slag en timme
spara(fil: Fil, innehall: Uint8Array, val?: { dealerUtanPerson?: boolean }): Promise<{ url: string }>;
// BlobKlient.put: nytt frivilligt fält i val
livslangdSek?: number;

// @scout/grund-filer: radering.ts
export type Raderingsrad = Fil & { begard: Date; vantarTill: Date | null };   // när sökvägens tillstånd går ut
export type Foraldralos = { tillstandId: string; path: string; slag: Slag; personId: string | null; gickUt: Date };

/** Som rollen studio. Okänd: saknas. I repot: ogiltigt. I en låst scen: anvands. Redan begärd: inget händer. */
export function begarRadering(tx: Tx, begaran: { ids: readonly string[] }): Promise<void>;
/** Begärda men inte borta, äldst först. personId begränsar till filer som bär personens märke. */
export function kvarAttRadera(db: Las, urval?: { personId?: string }): Promise<readonly Raderingsrad[]>;
/** Efter taBort. false: redan markerad. Inte begärd: ogiltigt. Tillståndet gäller än: anvands. */
export function markeraRaderad(tx: Tx, id: string, nu: Date): Promise<boolean>;
export function sistaTillstandForPerson(db: Las, personId: string): Promise<Date | null>;
/** Tillstånd som gick ut före `fore` och saknar rad i registret. */
export function foraldralosa(db: Las, urval: { fore: Date }): Promise<readonly Foraldralos[]>;
/** Ny utöver dorrar-6. false: filen har redan en rad. Tillståndet gäller än: anvands. */
export function skrivGravsten(tx: Tx, begaran: { tillstandId: string; nu: Date }): Promise<boolean>;

// @scout/grund-filer/pekare. Efter att scenversionen är skriven, i samma transaktion. En fil på väg bort ger saknas.
export function lasScenensFiler(tx: Tx, scen: { sceneId: string; version: number }): Promise<readonly Fil[]>;
```

`begarRadering` tar tiden från databasen, eftersom dess signatur saknar `nu`. Alla funktioner som tar ett `Tx` nekar en läsande transaktion med `ogiltigt`.

**Raden i låstabellen** (skrivs i `LAS-MIG.md`, och ledaren lägger den i `nystart/etapp-4/dorrar.md`, avsnitt 3.3): *Filernas rader i `studio.assets`. Radlås i id-ordning: `FOR SHARE` av den som sparar en pekare eller låser en scen, `FOR UPDATE` av `begarRadering`. Efter bolag, person och dealer. Den som begär bort gör det sist i sin transaktion.*

## 4. Prov

**Skrivs om ur den gamla koden:** 6 fall ur `apps/admin/test/dealers/dealer-lifecycle.test.mjs`. Fem står i förplanen: tillståndet håller filen i 15 minuter, begäran är sparad före anropet, leverantörens fel tas om, ett gammalt tillstånd väcker inget, två raderingar ger en. Det sjätte är att databasen faller efter att filen är borta.

| Provfil | Nya fall | Skattat antal | Del |
|---|---|---:|---|
| `prov/ta-bort.test.ts` | Båda lagren: grannfilen ligger kvar, främmande sökväg nekas utan anrop, redan borta går bra, lagret säger klart men filen är kvar, tidsgräns, cachens kopia försvinner, två samtidiga | 9 | A |
| `prov/publikt.test.ts` (utökas) | En timme per dealerslag, förvalet för bakgrund och bord, `dealerUtanPerson` | 2 | A |
| `prov/radering.test.ts` | Tas **inte** bort: en fil i en låst scen, i ett annat bolags scen, i en gammal scenversion, i repot, en annan persons fil, en obegärd fil, en fil med gällande tillstånd. En använd bland flera: ingen får en tid. Rollerna `webb`, `spelserver`, `lasning` och `dealerworker` nekas att begära | 14 | B |
| `prov/radering-samtidigt.test.ts` | Två anslutningar: begäran mot den som sparar en pekare och mot den som låser en scen, åt båda hållen. Två som begär, två som markerar, två gravstenar, och gravsten mot slutanrop åt båda hållen | 8 | B |
| `prov/radering-hela-vagen.test.ts` | Lokal filklient: de sex omskrivna fallen, och en föräldralös fil från avbruten uppladdning till borta | 7 | B |

Varje gräns i koden tas bort en i taget för hand (användning, begärd, tillstånd, lås, id-ordning), och minst ett prov ska falla. Kommandona är de i ledarens avgörande om last.

## 5. Beroenden och granser.json

Inget nytt beroende, ingen ny dörr i `package.json`. De tre tabellerna och vyn som läses ägs redan av `grund/filer`. `granser.json` ändras inte här, se nedan.

**Till ledaren**

1. **`granser.json`, `aldrig_i_webblasaren`:** lägg till `"grund/filer/radering.ts"`. Filen nås bara genom `index.ts`, som redan står där.
2. **En lucka i `innehall/scener/lagring.ts` som måste stängas före 6.2-4.** `frysStillbild` låser stolens och stillbildens filer, men inte bakgrundens, bordets, skons och slaskens. Begärs en av dem bort i samma ögonblick blir scenen låst utan sin fil. Rad att lägga före `scenbrister(await lasScenunderlag(…))`: `await lasScenensFiler(tx, { sceneId, version });`. Samma rad behövs där 5.1 PR 5a låser en dockscen. I dag anropar ingen `begarRadering`, så luckan är inte öppen än.
3. **Regeln är strängare än 6.2-4 och 6.7-10 räknar med.** De vill radera det som inget spel använder längre, men en låst scenversion ligger kvar för alltid. Ett klipp som har lagts ut en gång går då bara att dra tillbaka. Förslag: en vy `studio.files_in_use (asset_id)` i 6.2-F1, med filerna i de scenversioner som ett spel eller en valbar scen använder. `begarRadering` byter då vy på ett ställe.
4. **6.3-F1, vyn `person_files`:** ge den kolumnerna `asset_id`, `person_id` och `person_status`. Då kan `grund/filer` begära bort en persons filer förbi låsta scener, men bara när läget är `erasing`, utan att läsa `studio.persons`.
5. **6.3-F1, spärren *bara aktiv person* på `studio.assets`:** släpp igenom en ny rad där `delete_requested_at` är satt. Annars går en gravsten inte att skriva under en persons radering.
6. **5.1 F11:** filklienten i molnet ska skicka `livslangdSek` som leverantörens `cacheControlMaxAge`. Att fältet räcker är antaget och provas mot det riktiga lagret.
7. **Kopior i andra processer:** `taBort` tömmer bara den egna processens cache. En nedladdad kopia kan ligga kvar på studions disk tills den rensas. Den lämnas aldrig ut, men 6.3-2 behöver ta ställning till den för en persons filer.
8. **`nystart/etapp-4/dorrar.md`, avsnitt 3.3:** raden om `studio.assets` ovan. Klass 10 är fortfarande ledig.

## 6. Delarna

| Del | Skriver bara i | Väntar på |
|---|---|---|
| A `lagret` | `typer.ts`, `lager.ts`, `publikt.ts`, `leverantor.ts`, `prov/ta-bort.test.ts`, `prov/publikt.test.ts`, `prov/hjalp-lager.ts` | Inget. Skriver `typer.ts` först av allt |
| B `registret` | `radering.ts`, `pekare.ts`, `fel.ts`, `index.ts`, `LAS-MIG.md`, `prov/radering*.test.ts`, `prov/hjalp-radering.ts` | A:s `typer.ts` för `taBort`, och A:s kod för provet av hela vägen |

Del A använder bara felkoder som redan finns, så den väntar inte på `fel.ts`. Blir leveransen över 1 500 rader flyttas livslängden till en egen PR. Inget annat här beror på den.
