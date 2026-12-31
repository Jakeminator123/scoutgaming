# 6.4-F5: köpspärren i grund/jobb

**Slutsats:** omkring 1 470 rader med prov (skattat; förplanen sade 800) i tre delar som byggs samtidigt. Ingen ny databasfil: `068` används inte. Inget yttre beroende. Inget köps, och inget syns på skärmen. Spärren är stängd med tre lås, se avgörande 8.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `grund/jobb/typer.ts`, `fel.ts`, `jobbtyper.ts`, `koder.ts`, `index.ts` | Typerna i avsnitt 3, fem felkoder, felkoden `leverantor`, den kostnadsfria typen `red-ut-kop`, målordet `kop` | 90 | A |
| `grund/jobb/leverantorer.ts` (ny) | `PRISLISTOR` per leverantör och jobbtyp. **Tom.** `planera` | 50 | A |
| `grund/jobb/kop.ts` (ny) | `godkannKop`, `kopLage` och räkningen av taket | 130 | A |
| `grund/jobb/koa.ts`, `bestall.ts`, `las.ts` | `koa` nekar en betald typ, bara `godkannKop` köar den. Köpets spärrar i `NEJ`. `lasKop` | 45 | A |
| `grund/jobb/skicka.ts` (ny) | `skickaKop`, med `markeraSkickat` och `sparaUppgift` inuti | 100 | B |
| `grund/jobb/red-ut.ts` (ny) | `redUt`, `avslutaKop` | 80 | B |
| `grund/jobb/stada.ts`, `ko.ts` | Köpet stängs när jobbet är slut. Beviset utan krav på att jobbet pågår | 30 | B |
| `innehall/personer/lagring.ts` | `dealerbevis` | 25 | C |
| `tjanster/dealerworker/leverantor/typer.ts`, `skicka.ts` (nya) | Gränssnittet, och `skickaKop` med personens ja inkopplat | 65 | C |
| `LAS-MIG.md` i de tre mapparna | Reglerna, hur spärren är stängd, ordningen vid utrullning | 75 | A, C |
| Prov | Avsnitt 4 | 780 | A, B, C |

**Avgöranden**

1. **Ett köp per jobb.** `step` är alltid `kop`, så databasens `purchases_job_step` nekar ett andra. Behövs flera betalda anrop blir det flera jobb i samma beställning, med `efter`.
2. **`godkannKop` gör allt i ett anrop**, i låsordningen: beställningens rad, köptakets rad `FOR UPDATE`, jobbet köas, målet prövas, taket räknas, köpet skrivs. Finns beställningens jobb redan ges dess köp tillbaka. Varje nej släpps ut, så att inget sparas.
3. **Priset räknas ur jobbets payload**, det som arbetaren gör, och jämförs med avtrycket som sidan visade. Skiljer de sig blir det `andrad_plan`. Ingen anropare kan skicka med ett eget pris. Krediter är heltal.
4. **Målet:** ett köp i `submitted` eller `unknown` på samma mål, eller ett `approved` vars jobb inte är slut, nekar det nya, över alla jobb och jobbtyper. Provet görs efter köandet, med de gamla jobbens rader låsta och köpen lästa i en egen fråga. Målet måste börja med `dealer/<beställningens dealer>/` och får inte ha `:`, för `a/b` och `a:b` hade varit två mål för samma sak.
5. **Taket:** `hogst` prövas mot `per_purchase`. Mot `per_day` räknas rullande 24 timmar: avslutade köp med det verkliga beloppet, öppna och oklara med högsta priset **hur gamla de än är**. Ett misslyckat med nummer men utan belopp räknas med högsta priset. Saknad rad nekar.
6. **Det enda sättet att skicka är `skickaKop`.** Den prövar personens ja, låser jobbet, sparar `submitted`, anropar en gång och sparar numret.
   - `transaktion()` på en pool som redan har en öppen transaktion delar den, och då hade inget varit sparat före anropet. Därför nekas anropet när `pagar(db)` är sant.
   - Har det gått mer än 30 s sedan `submitted` sparades skickas inget: en dator som sov får inte vakna och köpa.
   - Anropet får 15 s och **avbryts inte av ett stopp**. Det ryms i de 20 s som koden har på sig. Ett stopp innan köpet är sparat prövas sist i transaktionen, och då är köpet orört.
   - Taket läses igen i samma transaktion, så ett köp i kön stoppas när raden är borta eller sänkt.
   - Bara ett säkert nej är ett nej: inget är köpt, och leverantören har inget kvar av det som skickades. Allt annat blir `unknown`. Ett nummer som kommer sent sparas även om jobbet är förlorat.
7. **Köpet stängs av städningen när jobbet är slut:** `approved` blir `failed`, för det skickades aldrig, och `submitted` utan nummer blir `unknown`. Utan det första väntar raderingen av en person för alltid på ett avbrutet köp (`erase_person`, `062`). `submitted` med nummer står kvar tills resultatet är hämtat.
8. **Stängd med tre lås:** `PRISLISTOR` är tom, ingen jobbtyp är betald, och `purchase_limits` saknar rad (ingen roll får lägga till en). `prov/kop-avstangd.test.ts` faller om något av dem öppnas, och LAS-MIG säger vad som ska vara klart först.
9. **Att reda ut är ett kostnadsfritt jobb**, för studion får inte ändra ett köps läge. Det går bara när köpets eget jobb är slut. Det har inget bevis utan dealern i målet, så det går att köa också när personen raderas, och det går inte att avbryta.
10. **Samma nej:** okänd beställning, en annans beställning och ett konto som inte är det utpekade ger alla `saknas`, utan fält. Studion har inga bolag: dealrar, jobb och köp saknar bolag i databasen, och ingen bolagsroll har `jobb.kopa` (finns, med prov). Rutten prövar rätten i 6.4-5.

**Lämnas**

| Vad | Till |
|---|---|
| Rutten `kop/[id]/red-ut`, dess jobbkod, köprutan, samtyckets skärm, fältet för ett nummer som bara leverantören har | 6.4-5 |
| Kommandot som skriver taket och kontot. Det byggs när ägaren har sagt ja till ett belopp, så att inget i repot kan öppna spärren innan | 6.7-6 |
| Riktiga leverantörer, betalda jobbtyper, prislistor, väntan på resultatet, raderingen hos leverantören | 6.7-F7, 6.8-F2 |

## 2. Det ägaren kan se

Inget på skärmen. På den egna datorn visar `node prov/databas/kor.ts grund/jobb` ett köp mot en påhittad leverantör: två klick, för högt pris, ett avbrott i varje steg, ett oklart köp som spärrar och hur det reds ut. Först syns det i 6.4-5, som *Köp är avstängt*.

## 3. Dörrar

```ts
// @scout/grund-jobb/typer
export type Plan = { leverantor: string; typ: Jobbtyp; vantat: number; hogst: number; vantatCent: number; hogstCent: number; prislista: string; avtryck: string };
export type Koplage = 'approved' | 'submitted' | 'unknown' | 'succeeded' | 'failed';
export type Kop = { id: string; jobbId: string; dealerId: string; personId: string | null; leverantor: string; hogst: number; debiterat: number | null;
  lage: Koplage; uppgift: string | null; godkandAv: string; godkand: Date; slut: Date | null };
export type Koputfall = { lage: 'lyckat' | 'misslyckat'; krediter: number } | { lage: 'aldrig_skickat' };
// JobbFelKod, nya: 'kop_avstangt' | 'andrad_plan' | 'over_taket' (falt perKop eller perDygn) | 'oklart_kop' | 'redan_skickat', alla 409

// @scout/grund-jobb, rollen studio
planera(val: { leverantor: string; typ: Jobbtyp; recept: Koder }): Plan;                       // kop_avstangt utan prislista
godkannKop(tx: Tx, val: { bestallningId: string; leverantor: string; typ: Jobbtyp; payload: Koder; mal: string; efter: string | null;
  visat: string; person: Personbevis | null; kontoId: string; nu: Date }): Promise<{ kop: Kop; jobb: Jobb; ny: boolean }>;   // beviset gäller leverantor
kopLage(db: Las, val: { leverantor: string; nu: Date }): Promise<{ avstangt: boolean; perKop: number; perDygn: number; anvant: number; kvar: number; kvarCent: number }>;
lasKop(db: Las, urval: { id: string } | { jobbId: string } | { bestallningId: string }): Promise<Kop[]>;
redUt(tx: Tx, val: { kopId: string; hur: 'hamta' | 'aldrig-skickat'; kontoId: string; nu: Date }): Promise<{ jobb: Jobb; ny: boolean }>;
// Rollen dealerworker
skickaKop(db: Databaspool, hamtat: Hamtat, val: { prova: (tx: Tx, kop: Kop) => Promise<Personbevis | null>;
  skicka: (signal: AbortSignal) => Promise<Leverantorssvar>; avbryt: AbortSignal; nu: () => Date }): Promise<{ lage: 'skickat'; uppgift: string } | { lage: 'nekat' | 'oklart' }>;
export type Leverantorssvar = { svar: 'mottagen'; uppgift: string } | { svar: 'nekad'; ingetKvar: true };      // ett kastat fel är oklart
avslutaKop(tx: Tx, hamtat: Hamtat, val: { kopId: string; utfall: Koputfall; nu: Date }): Promise<void>;   // köpets eget jobb, eller red-ut-kop för just det köpet

// @scout/innehall-personer/lagring: beviset för dealerns person, eller null när dealern saknar person. Tar personens och dealerns lås delat
dealerbevis(tx: Tx, val: { dealerId: string; andamal: 'bygga' | 'leverantor'; nu: Date }): Promise<Personbevis | null>;

// tjanster/dealerworker/leverantor/typer.ts
export interface Leverantor { skicka(payload: Koder, signal: AbortSignal): Promise<Leverantorssvar>;
  hamta(uppgift: string, signal: AbortSignal): Promise<{ lage: 'pagar' } | { lage: 'klart' | 'misslyckat'; krediter: number }>;
  radera(uppgift: string, signal: AbortSignal): Promise<Koder>; }                               // svaret sparas som bevis
```

**Avvikelser från förplanen och `dorrar-6.md`:** `markeraSkickat` och `sparaUppgift` släpps inte ut, för då går det att anropa en leverantör utan att ha sparat först. `planera` tar också typen. `godkannKop` köar jobbet själv, så att taket låses före jobbet, och tar det visade avtrycket i stället för en plan. En rutt hämtar två bevis i samma transaktion: `bygga` till `bestall` och `leverantor` till `godkannKop`.

## 4. Prov

**Skrivs om:** 10 fall. Sex ur `dealer-forge.test.mjs` (förplanens avsnitt 6) och fyra ur games `test_flode.py` (taket per köp, dygnet, dubbel beställning, tappat svar).

| Provfil | Fall | Antal | Del |
|---|---|---:|---|
| `grund/jobb/prov/kop.test.ts` | Sent klick ger samma köp. Ändrat pris. Taket i varje läge och ålder, saknad rad, precis i taket. Samma mål över andra jobb och typer, i varje läge. Målets form. De tre `saknas` är lika. `koa` nekar en betald typ. Fel och glömt bevis. Rollerna `dealerworker`, `webb`, `spelserver` nekas | 11 | A |
| `grund/jobb/prov/kop-samtidigt.test.ts` | Två anslutningar, första sparas och första ångras: samma nyckel · samma mål med olika nycklar · två köp som ryms var för sig men inte ihop | 3 | A |
| `grund/jobb/prov/kop-avstangd.test.ts` | De tre låsen, genom dörren och mot en nyinstallerad databas | 3 | A |
| `grund/jobb/prov/skicka.test.ts` | **Processen dör vid varje fråga i tur och ordning**, både när frågan aldrig kom fram och när bara svaret försvann: högst ett anrop, jobbet hämtas aldrig igen, och ett skickat köp blir aldrig `failed`. Säkert nej, fel, för sent, sent nummer, öppen transaktion, begärt avbrott, `studio` nekas | 8 | B |
| `grund/jobb/prov/skicka-samtidigt.test.ts` | Åt båda hållen: sändning mot avbrott · sändning mot ett nytt köp av samma mål · två `skickaKop` för samma jobb ger ett anrop | 3 | B |
| `grund/jobb/prov/red-ut.test.ts` | Oklart, ny nyckel nekas, utrett åt vart håll, ny nyckel går. Gamla nyckeln ger alltid det gamla. Jobbet pågår än: nekas. Fel jobb eller fel köp nekas | 4 | B |
| `grund/jobb/prov/ko.test.ts` (utökas) | Städningen stänger köpet. `farRullasUt` säger nej för godkänt och skickat, ja när jobbet är slut och köpet oklart | 2 | B |
| `innehall/personer/prov/leverantor.test.ts` | Bara `bygga-och-visa`, eller utan bevisfil: inget köp. Återkallat medan jobbet står i kön: inget anrop. Återkallelse mot sändning, åt båda hållen. Dealern fick sin person efter köpet: inget anrop. Raderingen blir klar efter ett avbrutet köp | 5 | C |
| `tjanster/dealerworker/prov/leverantor.test.ts` | Stopp mitt i anropet: numret är sparat och jobbet slut. Oklart ger ett enda anrop genom slingan. Mappen `leverantor/` har bara de två filerna, och ingen betald typ har en kod | 3 | C |

- Den påhittade leverantören, dess prislista och jobbtypen `kopt-prov` finns bara i `prov/hjalp-kop.ts`, som lägger dem i listorna i provets egen process. Del B och C behöver den bara i fallen där ett nytt köp görs. Annars räcker ett köp inlagt förbi koden.
- Proven med två anslutningar kräver att den andra **väntar**, som i `tva-klick.test.ts`. Varje spärr tas bort en i taget för hand, och minst ett prov ska falla.
- Läsarnas prov körs också: `innehall/personer`, `tjanster/dealerworker` och `prov/klick/startprogram/dealerworker.test.ts`.

## 5. Beroenden och granser.json

- `tjanster/dealerworker/package.json`: `@scout/innehall-personer`. Låsfilen som `npm install --ignore-scripts --no-audit --no-fund` lämnar den. Ingen ny rad behövs för läsriktningen.
- `granser.json`, sist i `aldrig_i_webblasaren`: `grund/jobb/kop.ts`, `leverantorer.ts`, `skicka.ts` och `red-ut.ts`.

**Till ledaren**

1. **`068` används inte.** Tabellerna, rättigheterna och spärrarna i `001`, `061` och `062` räcker.
2. **"Köpet räknas i hela kärnor" finns inte i förplanen.** *Hela kärnor* står bara i kvittot för 6.5-F1 och gäller containerns processor (6.4-F4). Här gäller hela krediter.
3. **Till 6.4-F4:** utrullningen stoppar först hämtningen, frågar sedan `farRullasUt` och rullar ut sist. Ett köp som godkänns efter svaret står då kvar i kön. Ordningen skrivs i LAS-MIG här. Koden finns inte än, för ingen utrullning av dealerworkern är byggd.
4. **Kommandot för taket** lades hit av planen för 6.4-F1 och flyttas till 6.7-6, se *Lämnas*.
5. **Till 6.7-F7 och 6.8-F2:** ett jobb per betalt anrop. Nya sätt i `SATT` och nya målord följer med dem. Nummer hos leverantörer är unika över alla leverantörer i databasen. Skickar två samma nummer blir det andra köpet oklart, aldrig dubbelt.
6. **Kvar med flit:** ett oklart köp utan nummer som ändå gick fram går inte att hämta förrän 6.4-5 har fältet för numret. Till dess spärrar det målet och räknas med högsta priset.

## 6. Delarna

| Del | Skriver bara i | Väntar på |
|---|---|---|
| A `godkannandet` | De filer i `grund/jobb` som tabellerna ovan ger A, `prov/hjalp-kop.ts`, `granser.json` | Inget. Skriver `typer.ts`, `fel.ts`, `jobbtyper.ts`, `koder.ts`, `index.ts` och `hjalp-kop.ts` **först av allt** |
| B `skickandet` | `skicka.ts`, `red-ut.ts`, `stada.ts`, `ko.ts` och deras prov | A:s typer. Skriver signaturerna i `skicka.ts` och `red-ut.ts` först, för `index.ts` släpper ut dem |
| C `samtycket` | `innehall/personer`, `tjanster/dealerworker`, `package-lock.json` | A:s typer och B:s signatur för `skickaKop` |

Blir leveransen över 1 500 rader flyttas `tjanster/dealerworker/leverantor/skicka.ts` med sitt prov av stoppet (omkring 100 rader) till 6.7-F7. Gränssnittet blir kvar.
