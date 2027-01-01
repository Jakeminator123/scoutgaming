# 6.2-F2: klippvalens lagring och rutt

**Slutsats:** hela vägen från en begäran till databasens två tabeller: val, direktiv och flytt, med reglerna för vad som passar. Ingen skärm och ingen databasfil. Tre delar, omkring 1 250 rader med prov (skattat).

## 1. Innehåll

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `innehall/rorelsescheman/format.ts` | Typerna i avsnitt 3. `niva` blir ett öppet tal, och raden får `lugn` | 85 | kontraktet |
| `…/kontroll.ts` | `passar`, `nyttVal`, `provaSchema` med nivå 1 och uppåt | 75 | kontraktet |
| `…/blackjack/standard-1.ts` | `listansRad`: raden som en rörelse i paketet hör till | 20 | kontraktet |
| `innehall/filmklipp/uppgift.ts`, `lagring.ts` (nya) | `somUppgift` och `lasFilmuppgift` | 65 | kontraktet |
| `…/rorelsescheman/lagring.ts` | `lasKlippval`, `sparaKlippval`, `sparaDirektiv`, och `calm` i `frysSchema` | 330 | lagringen |
| `ytor/studio/klippvalsrutter.ts`, `app/api/klippval/{route,rutt,indata}.ts` (nya), `app/api/ruttrad.ts` | `PUT /api/klippval`, och `'PUT'` som metod | 130 | rutten |
| Proven, se avsnitt 4 | | 520 | alla |
| `package.json` i tre paket, låsfilen, `granser.json`, `LAS-MIG.md` | Se avsnitt 5 | 25 | alla |

**Regler i lagringen**
- **Lås:** personen delat, dealern ensamt, sedan läses båda om. Raderas personen nekas allt, också under `erasing`, som databasen släpper igenom. Fick dealern en person under väntan blir svaret `inaktuell`.
- **Rätt klipp:** dockans dealer väljer rörelser och filmdealern filmklipp. En rörelse ska vara paketets eller den egna dealerns, annars `saknas`. Det prövas vid varje skrivning, och stänger det som 6.2-F1 lämnade öppet.
- **Känt kort:** kortet i en begäran är en väg i `STANDARD_1`, en av kontraktets handlingar med rätt mål mellan två av listans ankare (också ett hål, som hand 3), klippets egen plats eller ett kort som dealern redan har. Raderingen tömmer inte handling och ankare, så fri text får aldrig nå dem.
- **Passar:** förval och variant kräver `passar`. `bortvald` går alltid. Ett filmklipp ligger bara på ett kort med samma handling och mål. Dockans klipp får kortets handling.
- **Krav på kortet:** bordsformen är `MATT.form`. Dockans ankarversioner kommer ur `STANDARD_1`, filmens versioner och kamera ur kortets förval. Finns inget förval ställs inget sådant krav.
- **Nytt förval:** det gamla blir först variant, också när det är vilande.
- **Fast rad:** en tillbakadragen eller raderad rad ger 409. Ett sparat val väcker en vilande rad.
- **Två fönster:** fel revision ger `inaktuell`. Är raden redan som begärt blir svaret 200 utan skrivning.
- **Fel ur databasen** byts med `saktDatabasfel`, för de kan bära text ur raden.

**Avtrycket** är källans: filens för en egen rörelse och ett filmklipp. Paketets rörelser delar en listfil, så där räknas det ur raden i `STANDARD_1`: filmens avtryck, eller SHA-256 av kedjans bitar (avtryck, start, rutor). Finns raden inte i dagens lista blir svaret `inaktuell`.

**Ta bort valet:** databasen har inget tomt val. `val: null` skriver därför standardlistans val på listans kort, och `bortvald` för ett klipp som listan saknar. Har kortet ett annat förval blir klippet variant. Svaret bär varje ändrad rad som den var och som den blev, så *Ångra* är högst två nya begäranden.

**Lämnas till senare**

| Vad | Var |
|---|---|
| Kartan, standardlistan under valen, klippets granskning och frysningen | 6.2-1 |
| Direktivets fält, dra och flytta, orden för varje besked | 6.2-2, 6.2-3 |
| Dra tillbaka, radera, och att första varianten tar över | 6.2-4 |
| Göra ett val vilande, *Flytta över valen* | 6.2-5 |

Blir leveransen mycket större flyttas `sparaDirektiv` med sitt slag i rutten till 6.2-2.

## 2. Det ägaren ser

Inget. Leveransen är ett förarbete till valen på kartan (6.2-1), och inget nytt går att öppna på den egna datorn.

## 3. Dörrar

```ts
// innehall/rorelsescheman/format (Schemarad: niva: number, lugn?: boolean, utelämnat är nej)
type Klippkort = Uppgift & { fran: Ankarnamn; till: Ankarnamn };
type Klippref = { slag: 'rorelse'; id: string; version: number } | { slag: 'film'; id: string };
type Klippuppgift = Uppgift & { slag: Klippref['slag']; fran: Ankare; till: Ankare; rutor: number; bilderPerSekund: number;
  bordsform: string; kamera: string | null; rattighet: 'unclear' | 'cleared' | 'blocked' };
type Kortkrav = Klippkort & { versioner: { fran: string; till: string } | null; bordsform: string; kamera: string | null; hogstMs: number | null };
type Besked = 'fel_handling' | 'fel_mal' | 'fel_ankare' | 'fel_ankarversion' | 'for_langt' | 'fel_bordsform' | 'fel_kamera' | 'sparrad';
type Valfalt = Pick<Schemarad, 'hurOfta' | 'slutord' | 'styrs' | 'beskrivning' | 'stamning'>;
type Valrad = Valfalt & { klipp: Klippref; avtryck: string; kort: Klippkort | null; val: Klippval; vilande: boolean;
  lage: 'kvar' | 'tillbakadragen' | 'raderad'; revision: number };
type Kortrad = { kort: Klippkort; beskrivning: string | null; stamning: string | null; lugn: boolean; revision: number };
type Andrad<R> = { fore: R | null; efter: R };
type Valsvar = { utfall: 'sparat' | 'oforandrat'; andrade: readonly Andrad<Valrad>[] } | { utfall: 'passar_inte'; besked: readonly Besked[] };
type Direktivsvar = { utfall: 'sparat' | 'oforandrat'; andrad: Andrad<Kortrad> };
// innehall/rorelsescheman/kontroll, ren kod
passar(uppgift: Klippuppgift, krav: Kortkrav): readonly Besked[];
hogstMs(kort: Klippkort, tider: Klipptider): number | null;
arUppgift(uppgift: Uppgift): boolean; // kontraktets handling med rätt mål, också när listan saknar klipp
type Kortval = { klipp: string; val: Klippval };
nyttVal(pa: readonly Kortval[], klick: Kortval): readonly { klipp: string; val: Klippval | null }[]; // bara det som ändras
// innehall/rorelsescheman/blackjack/standard-1
listansRad(rorelse: Uppgift & { fran: Ankare; till: Ankare; rutor: number }): Schemarad | null;
HANDLINGARNAS_MAL: Readonly<Record<string, { ska?: readonly (keyof Klippmal)[]; kan?: readonly (keyof Klippmal)[] }>>; // kontraktet äger den
// innehall/rorelsescheman/lagring. Utelämnade fält ändras inte. revision null: raden finns inte än.
lasKlippval(db: Las, dealerId: string): Promise<{ kort: readonly Kortrad[]; val: readonly Valrad[] }>;
type LasFilm = (db: Las, val: { id: string; dealerId: string }) => Promise<{ uppgift: Klippuppgift; avtryck: string } | null>;
sparaKlippval(tx: Tx, ny: { dealerId: string; klipp: Klippref; revision: number | null; kort?: Klippkort; val?: Klippval | null }
  & Partial<Valfalt>, lasFilm: LasFilm): Promise<Valsvar>;
sparaDirektiv(tx: Tx, ny: Omit<Kortrad, 'revision'> & { dealerId: string; revision: number | null }): Promise<Direktivsvar>;
// innehall/filmklipp/uppgift och innehall/filmklipp/lagring
somUppgift(klipp: Pick<Filmklipp, 'handling' | 'plats' | 'hand' | 'kort' | 'riktning' | 'fran' | 'till' | 'rutor'
  | 'bilderPerSekund' | 'kamera' | 'bordsform' | 'rattighet'>): Klippuppgift;
lasFilmuppgift: LasFilm;
// ytor/studio/klippvalsrutter: PUT /api/klippval, yta scout, vy utvecklare, rätt innehall.skriva
type Klippvalsbegaran = { dealerId: string; revision: number | null } & (
  | ({ slag: 'val'; klipp: Klippref; val: Klippval | null } & Partial<Valfalt>)
  | ({ slag: 'flytt'; klipp: Klippref; kort: Klippkort; val: Klippval } & Partial<Valfalt>)
  | ({ slag: 'direktiv' } & Omit<Kortrad, 'revision'>));
```

- `sparaKlippval` får `lasFilm` inskickad, eftersom schemapaketet inte får läsa filmklipp. `knytPerson` gör likadant.
- `nyttVal` är klicket på skärmen: samma val igen tar bort det. Rutten tar emot det färdiga valet och växlar aldrig, annars hade ett omförsök tagit bort det.
- Rutten svarar 422 `passar_inte` med beskeden, 409 `inaktuell` och 404 `saknas`. Den läser om kontot efter lagringens lås. Ingen journalrad: valen är utkast tills *Lägg ut*.

## 4. Prov

**Flyttas:** ett fall av 13 ur casinots `studion/tester/klippval-karta.test.ts` (samma val igen tar bort det, ett annat ersätter det). Resten hör till kartan. Allt annat är nytt. **S** ska ses falla en gång.

| Prov | Vad |
|---|---|
| `rorelsescheman/prov/passar.test.ts` | **S** Ett fall per besked, och ett klipp som passar. Exakt gränsen ryms, en ruta till gör det inte. Film med fel handling nekas, dockan gör det inte |
| `…/nytt-val.test.ts` | Det flyttade fallet. **S** Nytt förval gör det gamla till variant, och det blir aldrig två |
| `…/kontroll.test.ts`, `standard-1.test.ts` (ändrade) | Nivå 5 godtas och 0 nekas. Varje rad i listan hittas av `listansRad`, och en okänd väg ger null |
| `…/klippval-lagring.test.ts` | **S** Aldrig två förval, också med ett vilande. **S** Direktivet står kvar när alla avtryck byts. **S** Ett påhittat namn i handling eller ankare nekas. **S** Ett hål tar ett direktiv, och fel mål nekas. Fel revision, samma begäran två gånger, flytt, `val: null`, *Ångra*, avtrycket för en film och en kedja. **S** Nivå 5 och `lugn` fryses och läses tillbaka |
| `…/klippval-person.test.ts` | **S** En annan dealers rörelse nekas, före och efter `knytPerson`. **S** Under och efter raderingen skrivs inget, och ingen text finns kvar. Knyts personen under väntan blir det `inaktuell` |
| `spel/blackjack/prov/standard-1.test.ts` (ändrat) | **S** `HANDLINGARNAS_MAL` är kontraktets handlingar och mål |
| `filmklipp/prov/uppgift.test.ts`, `lagring.test.ts` | Varje fält följer med. **S** Ett klipp hos en annan dealer, eller med en annan dealers beställning, ger null |
| `prov/klick/startat/sidan/klippvalen.test.ts` | **S** Utloggad, spelare och bolagskonto får 401 och chefen 403, och tabellerna är orörda. De tre slagen, 404, 409 och 422, och felformad kropp. **S** En flytt ångras med svarets rader. Ruttens egen fil mot en databas, utan Chrome och utan webben. De två tunga proven i mappen hamnar fortfarande i var sitt klickjobb |
| `ytor/studio/prov/rutter.test.ts` | Prövar den nya raden av sig självt |

## 5. Beroenden och `granser.json`

Inga yttre beroenden. Mellan paketen:

| Paket | Läggs till |
|---|---|
| `innehall/rorelsescheman` | `innehall-personer`. För proven: `prov-databas`, `prov-fixtur` |
| `innehall/filmklipp` | `grund-databas`, `innehall-rorelsescheman`, dörrarna `./uppgift` och `./lagring`. För proven: samma två |
| `ytor/studio` | `innehall-rorelsescheman` |

I `granser.json` blir `innehall/rorelsescheman` läsare av `studio.dealers` och `studio.persons`, och `innehall/filmklipp` av `studio.orders`. Raden `innehall/filmklipp/lagring.ts` stryks ur `vantar`. `far_lasa` räcker som den är.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `kontraktet` | `format.ts`, `kontroll.ts`, `blackjack/`, `package.json` och de rena proven i `innehall/rorelsescheman`, hela `innehall/filmklipp`, `ytor/studio/package.json`, `granser.json`, `package-lock.json` | Inget. Skriver typerna, dörrarna och paketen **först av allt** |
| `lagringen` | `lagring.ts`, `LAS-MIG.md` och `prov/klippval-*.ts` i `innehall/rorelsescheman` | Typerna. Provens hjälpfil under tiden |
| `rutten` | `klippvalsrutter.ts`, `app/api/klippval/`, `app/api/ruttrad.ts`, `prov/rutter.test.ts` och `LAS-MIG.md` i `ytor/studio`, samt `klippvalen.test.ts` och `LAS-MIG.md` i `prov/klick` | Typerna. Ruttprovet blir grönt när lagringen är klar |

## Till ledaren

- **En regel till databasen, utan nummer:** `studio.orders` får `UNIQUE (id, dealer_id)`, och `studio.film_clips (order_id, dealer_id)` pekar dit. Ett klipp utan beställning går igenom. I dag stoppar inget ett filmklipp med en annan dealers beställning. Här nekas det när klippet väljs. Den leverans som börjar spara filmklipp (6.5-F3) ska också pröva det.
- ***Ny, inte granskad* kommer inte tillbaka** när ett val tas bort, för en rad går inte att radera. Ska den göra det krävs en databasfil.
- **`lugn` är valfritt i `Schemarad`**, så att ledet som bygger ordningen i `spel/blackjack/klient` inte går sönder. Standardlistans rader är aldrig lugna. Annars stämmer det låsta schemat inte längre.
- **Delade filer:** `granser.json`, `package-lock.json`, `ytor/studio/package.json` och `app/api/ruttrad.ts` får små ändringar.
- **6.2-1 måste kunna skicka PUT.** Studions hjälp `delar/posta.ts` skickar bara POST i dag.
