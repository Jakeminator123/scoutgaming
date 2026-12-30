# 6.4-F2: `grund/jobb`, kön och beställningen

**Slutsats:** omkring 1 450 rader med prov (skattat), i tre delar. Ett nytt paket utan yttre beroende. Ingen databasfil: tabellerna kom med `061`. Ingen sida ändras.

## 1. Innehåll

| Fil i `grund/jobb` | Gör | Rader | Del |
|---|---|---:|---|
| `package.json`, `index.ts` | Dörrarna `.`, `./typer` och `./utfarda` | 45 | A |
| `typer.ts` | Typerna i avsnitt 3, listorna över lägen, sätt och felkoder. Ren, det enda skärmen når | 95 | A |
| `jobbtyper.ts` | En rad per typ: försök, tidsgräns, lease, betald, går att avbryta, ändamål. De sex kostnadsfria typerna i förplanens avsnitt 2 | 45 | A |
| `koder.ts` | `provaKoder`: nekar allt utom id:n, avtryck, tal och koder | 45 | A |
| `personbevis.ts`, `utfarda.ts` | Beviset, prövningen, och dörren för utfärdaren | 45 | A |
| `fel.ts` | `JobbFel` med fast kod och status, som `FilFel` | 35 | A |
| `LAS-MIG.md` | Dörrar, regler, hur en jobbtyp läggs till | 60 | A |
| `bestall.ts` | `bestall` | 65 | B |
| `koa.ts` | `koa`, `begarAvbrott` | 95 | B |
| `las.ts` | `lasJobb`, `lasBestallningar` | 95 | B |
| `ko.ts` | `hamta`, `livstecken`, `vanta`, `klart`, `farRullasUt` | 150 | C |
| `stada.ts` | Det `hamta` gör först: avbrutna, brutna kedjor och jobb utan livstecken | 65 | C |
| `prov/` | Avsnitt 4 | 610 | A, B, C |

**Lämnas**

| Vad | Till |
|---|---|
| `kop.ts` och de betalda typernas rader. Kön känner köpens tabell redan nu (avgörande 5) | 6.4-F5, 6.7, 6.8 |
| `mappar.ts`: öppna och tömma en rad i `job_workdirs` | 6.4-F3, ny fil i samma paket |
| `kravPerson` och det riktiga utfärdandet | 6.3-F3 |
| `farRullasUt` i utrullningen · rutterna | 6.4-F4 · 6.3-2 och framåt |

**Över 1 500 rader:** `lasBestallningar` med prov flyttas till 6.4-F5. Den läses först av 6.4-5.

## 2. Det ägaren kan se

Inget på en sida. Kön syns första gången i 6.3-2. Proven visar den, från repots rot:

```
node prov/databas/kor.ts grund/jobb
```

## 3. Dörrar

```ts
// @scout/grund-jobb/typer
type Jobbtyp = 'radera-person' | 'ta-emot-docka' | 'tvatta-bild' | 'latta-varianter' | 'baka-rorelser' | 'filma-docka';
type Satt = 'gor-klar' | 'rakna-fram' | 'ladda-upp-rorelse' | 'docka-filmad';
type Jobblage = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
type Felkod = 'avbruten' | 'forlorad' | 'foregaende' | 'tidsgrans' | 'stoppad' | 'lagring' | 'databas' | 'underlag' | 'samtycke' | 'okant';
type Koder = { readonly [falt: string]: null | boolean | number | string | Koder | readonly (number | string | Koder)[] };
type Framsteg = { steg: string; tal: Readonly<Record<string, number>> };
type Bestallning = { id; nummer: number; dealerId; personId: string | null; metod: Satt; recept: Koder; notering: string | null; skapadAv; skapad: Date };
type Jobb = { id; typ: string; lage: Jobblage; mal: string | null; bestallningId: string | null; personId: string | null; forsok: number; hogstForsok: number;
  framsteg: Framsteg | null; fel: Felkod | null; avbrottBegart: Date | null; skapadAv; skapad: Date; tidigast: Date; startad: Date | null; slut: Date | null };
type Hamtat = { id; typ: Jobbtyp; payload: Koder; mal: string | null; bestallningId: string | null; personId: string | null; skapadAv;
  arbetare: string; forsok: number; hogstForsok: number; startad: Date; tidsgransS: number };
type Utfall = { lage: 'klart' } | { lage: 'avbrutet' } | { lage: 'misslyckat'; kod: Felkod; omtag: boolean };

// @scout/grund-jobb: studion. Personbevis, Andamal, JobbFel och typerna ovan släpps också ut här
bestall(tx: Tx, { nyckel, dealerId, metod, recept, notering: string | null, person: Personbevis | null, skapadAv, nu: Date }): Promise<{ bestallning: Bestallning; ny: boolean }>
koa(tx: Tx, { typ, payload, bestallning: string | null, mal: string, person: Personbevis | null, efter: string | null, skapadAv, nu: Date }): Promise<{ jobb: Jobb; ny: boolean }>
begarAvbrott(tx: Tx, { jobbId, kontoId, nu: Date }): Promise<'begart' | 'redan_klart' | 'gar_inte'>
lasJobb(db: Las, urval: { id } | { bestallningId } | { typ; mal } | { personId; dealerIds }): Promise<Jobb[]>
lasBestallningar(db: Las, urval: { id } | { dealerId?; foreNummer?; hogst }): Promise<(Bestallning & { jobb: Jobb[] })[]>

// @scout/grund-jobb: dealerworkern och utrullningen
hamta(db: Databaspool, { typer: readonly Jobbtyp[], arbetare, nu: Date }): Promise<Hamtat | null>
livstecken(db: Las, hamtat, { framsteg: Framsteg | null, nu: Date }): Promise<'kvar' | 'avbryt' | 'forlorat'>
vanta(db: Las, hamtat, till: Date): Promise<void>
klart(tx: Tx, hamtat, utfall: Utfall, nu: Date): Promise<Jobblage>
farRullasUt(db: Las): Promise<{ ja: boolean; skal: string | null }>

// @scout/grund-jobb/utfarda: bara innehall/personer
type Andamal = 'bygga' | 'leverantor' | 'radera';
utfardaPersonbevis(tx: Tx, { personId, andamal }: { personId: string; andamal: Andamal }): Personbevis
```

`JobbFel`: `felformad` 400 · `fel_person` 403 · `saknas` 404 · `annan_bestallning`, `pagar_redan`, `avbryts`, `forlorat`, `avbrutet` 409.

**Avgöranden**

1. **Samma nyckel ger samma beställning.** Skiljer sig avtrycket, noteringen eller kontot blir det `annan_bestallning`. Avtrycket i `plan_hash` räknas på dealer, sätt och recept, aldrig på noteringen: avtrycket kan inte tömmas, och ett namn går att gissa ur det.
2. **`mal` krävs alltid.** I ordning: (a) har beställningen redan ett jobb med samma typ och mål ges det tillbaka, också när det är klart, så att ett sent andra klick inte kör om. (b) `ON CONFLICT (kind, target_key) WHERE status IN ('queued','running') DO NOTHING`. (c) Vid krock: utan beställning ges jobbet som pågår tillbaka. En annan beställning får `pagar_redan`, och den nya beställningen rullas tillbaka med transaktionen. (d) Är jobbet som krockar begärt avbrutet blir det `avbryts`: det får aldrig se ut som det nya.
3. **Ett begärt avbrott är slutgiltigt.** Studion får bara skriva begäran (rättigheterna), så ett köat jobb stängs av nästa `hamta`. Efter begäran nekas `klart` med `avbrutet`, och resultatets rad rullas tillbaka. `misslyckat` blir då `cancelled`, aldrig köat. Två jobb svarar `gar_inte`: `radera-person`, för personen hade fastnat halvvägs, och ett jobb vars köp är skickat (`purchases.state` är inte `approved`). Ett svar och inget fel, så att raderingens egen transaktion går vidare.
4. **Arbetaren äger jobbet genom id, arbetare, försök och starttid.** Starttiden behövs: `vanta` räknar ned försöket, så samma arbetare kan få samma nummer igen. `klart` anropas **före** resultatets rader, efter lås på person och dealer. Så är också låsordningen i [dorrar-6](../../dorrar-6.md), avsnitt 4.
5. **Ett betalt jobb köas aldrig om,** varken av `vanta`, `omtag` eller ett uteblivet livstecken. Betalt är en typ med `betald`, en typ som koden inte känner, eller ett jobb med en rad i `studio.purchases`. `vanta` på ett sådant ger `JobbFel`, och ett uteblivet livstecken ger `failed`. Samma fråga styr `farRullasUt`: nej när ett sådant jobb är köat eller pågår. Är köpet skickat godtas `klart` också efter ett begärt avbrott, annars kastas ett betalt resultat.
6. **Beviset bär person och ändamål och gäller bara i sin transaktion** (`WeakMap`, som `Lasbevis`). `radera-person` kräver ändamålet *radera*, och det beviset duger inte till något annat. `null` är ett uttalat val: dealern har ingen person.
7. **`provaKoder` prövar `payload`, `recept` och `framsteg`.** En text är ett uuid eller ett hexavtryck. En kod (`ge-kort`, `A3P1C1`) får bara stå i ett fält ur listan `KODFALT` och har aldrig blanksteg eller å, ä, ö. `last_error` är alltid en `Felkod`. Felet nämner fältet, aldrig värdet.
8. **`hamta` är en transaktion:** städa, sedan ta det äldsta med `FOR UPDATE SKIP LOCKED`. Omtag väntar 30 s, 60 s, 120 s, högst 15 min. Ett jobb med `efter` hämtas när det föregående har lyckats, och stängs med `foregaende` om det inte gjorde det.

## 4. Prov

**Ur de gamla repona, omskrivna: 10 fall.** `studio-job-queue-sql-checks.mjs` 7 av 9 (utan anroparens egen klient, som `Tx` ersätter, och utan död process med samma nyckel: leasen är 5 min i stället för 15). `contract.test.mjs` 2 av 6 (gränser per typ, framsteg och felkod). `studio-jobs-api.test.mjs` 1 av 5 (avbryt en gång). Resten hör till rutterna, filerna och 6.4-F3.

**Nya: omkring 22 fall.** Allt mot databasen körs med rollerna `studio` och `dealerworker`. `admin` lägger bara in rader och läser facit.

| Fil | Fall | Del |
|---|---|---|
| `prov/hjalp.ts` | Person A och B, dealer 1 och 2, ett jobb direkt i tabellen, `bevis(tx, …)` genom `utfarda` | A |
| `koder.test.ts`, `jobbtyper.test.ts` | Namn, blanksteg, å, kod i fel fält och okänd felkod nekas. Felet bär inte värdet. Betald ger ett försök | A |
| `personbevis.test.ts` | Påhittat, kopierat, ur en annan transaktion och fel ändamål nekas. Glömt bevis är ett typfel. Dörren `.` släpper inte ut utfärdandet | A |
| `koa.test.ts` (PGlite) | Samma nyckel, ändrat innehåll, sent klick efter klart, annan beställning på samma mål, jobb som avbryts, fel person, avbrott på köat, pågående, avslutat, `radera-person` och skickat köp, urvalen i `las.ts` | B |
| `tva-klick.test.ts` (två anslutningar) | Samma nyckel. Samma mål utan beställning. Två nycklar för samma mål. Var och en där den första sparar och där den ångrar, och målet när det första jobbet hinner bli klart | B |
| `ko.test.ts` (PGlite) | Ordning, okänd typ, livstecken i alla tre svaren, sen arbetare, samma arbetare efter `vanta`, väntan 25 gånger med 20 försök, omtag, kedjan, `klart` med resultatets rad. Betalt genom köprad och genom okänd typ: alla tre vägarna, och `klart` efter ett sent avbrott | C |
| `ko-samtidigt.test.ts` (två anslutningar) | Två `hamta`. `klart` mot `begarAvbrott`, livstecken mot städningen, `hamta` mot `begarAvbrott`, åt båda hållen | C |
| `verktyg/granser.test.ts` | En rad i listan över dörrar: `innehall/dockor` nekas `utfarda`, `innehall/personer` får | A |

Varje spärr bryts en gång med flit i en tillfällig kopia, och kvittot säger vilket prov som föll.

## 5. Beroenden och `granser.json`

Inget yttre beroende. `@scout/grund-databas`, och för prov `@scout/prov-databas` och `@scout/prov-fixtur`. Tabellernas ägare finns redan.

| Delad fil | Ändring |
|---|---|
| `granser.json` | `dorrar`, sist: `"grund/jobb/utfarda.ts": ["innehall/personer"]`. `aldrig_i_webblasaren`, eget stycke före `"pg"`: `bestall`, `fel`, `index`, `jobbtyper`, `ko`, `koa`, `koder`, `las`, `personbevis`, `stada`, `utfarda` (`.ts`), var för sig |
| `package-lock.json` | Paketet och dess länk, inget annat |
| `verktyg/granser.test.ts` | Raden ovan. Provet jämför hela listan och är rött utan den |

**Till ledaren**

- **Skillnader mot plan-6-2:** `livstecken` och `klart` tar `nu`. `klart` svarar med läget, och `begarAvbrott` kan svara `gar_inte`. `mal` är obligatoriskt. Beviset har ett ändamål.
- **Till 6.3-F3:** `borjaRadera` hittar jobben med `lasJobb({ personId, dealerIds })`, som ger alla köade och pågående, också genom beställningens dealer. `personId` räcker inte för jobb som skrevs innan dealern fick sin person.
- **Till 6.3-3 och 6.4-1:** ett jobb utan beställning har ingen dealer i databasen. Att beviset är dealerns person prövar bara den som köar.
- **Till 6.4-F3:** en arbetares klocka får gå fel med mindre än leasen. Annars tas `nu` ur databasen.
- **Till 6.4-F5:** `begarAvbrott` låser jobbets rad och läser sedan köpet. `markeraSkickat` måste låsa samma rad och neka vid begärt avbrott, annars går de om varandra. *Hämta resultatet* blir ett nytt, kostnadsfritt jobb.
- **Gräns:** ett förnamn i ett fält ur `KODFALT` går inte att skilja från en kod. Därför är listan kort, och varje nytt fält syns i granskningen.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| A: `stommen` | `package.json`, `index.ts`, `typer.ts`, `jobbtyper.ts`, `koder.ts`, `personbevis.ts`, `utfarda.ts`, `fel.ts`, `LAS-MIG.md`, tre provfiler, `prov/hjalp.ts`, de delade filerna | Inget. Skriver **`package.json`, länken, `typer.ts`, `fel.ts`, `jobbtyper.ts` och `prov/hjalp.ts` först av allt** |
| B: `bestallningen` | `bestall.ts`, `koa.ts`, `las.ts`, `koa.test.ts`, `tva-klick.test.ts` | Läser A:s filer. Lägger köade jobb framåt med `prov/hjalp.ts`, inte med C:s kod |
| C: `kon` | `ko.ts`, `stada.ts`, `ko.test.ts`, `ko-samtidigt.test.ts` | Läser A:s filer. Lägger in jobb med `prov/hjalp.ts`, inte med B:s kod |
