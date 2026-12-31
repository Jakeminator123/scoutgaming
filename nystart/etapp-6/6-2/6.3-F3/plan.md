# 6.3-F3: personerna i innehall/personer

**Slutsats:** omkring 1 350 rader med prov (skattat; förplanen sade 650) i tre delar som byggs samtidigt. Leveransen är biblioteket som utfärdar beviset, startar raderingen och avslutar den, plus databasfil `067`. Inget syns på skärmen. Själva jobbet `radera-person` byggs i 6.3-2. Inget yttre beroende.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `innehall/personer/format.ts` (ny) | Samtyckets två koder, personens lägen, typerna. Ren kod | 40 | B |
| `innehall/personer/kontroll.ts` (ny) | Prövar namn, textversion och sätt. Felet bär fältets namn, aldrig värdet | 45 | B |
| `innehall/personer/fel.ts` (ny) | `PersonFel` | 25 | B |
| `innehall/personer/lagring.ts` | Funktionerna i avsnitt 3. Låsen från F3a ändras inte | 290 | B |
| `innehall/personer/package.json`, `LAS-MIG.md` | Dörrarna, två syskon, ordningen i en radering | 50 | B |
| `grund/filer/radering.ts`, `index.ts`, `LAS-MIG.md` | `begarPersonensRadering`, `markeraDealerfiler`, och `kvarAttRadera` läser `person_files` | 75 | A |
| `grund/jobb/koa.ts`, `ko.ts`, `LAS-MIG.md` | Regeln om målet. Kommentaren vid `klart` | 25 | A |
| `tjanster/dealerworker/typer.ts`, `forsok.ts`, `LAS-MIG.md` | `taBort` öppnas för `radera-person` | 25 | A |
| `grund/bolag/journal.ts` | `person.erased` kräver `scouts('jobbId')` i stället för `true` | 1 | A |
| `grund/databas/schema/067-dealerns-filslag.sql` (ny), `schemakrav.ts`, `LAS-MIG.md` | Spärren mot fel slag av fil (K02) | 70 | C |
| Prov | Avsnitt 4 | 700 | A, B, C |

**Avgöranden**

1. **Beviset** utfärdas bara i `kravPerson` (`bygga`, `leverantor`) och i `borjaRadera` (`radera`), genom `@scout/grund-jobb/utfarda`. `kravPerson` tar personlåset delat och kräver aktiv person och ett samtycke som inte är återkallat och har en bevisfil. `kravPerson` ger aldrig `radera`.
2. **Samtycket** är två koder: `bygga-och-visa` och `leverantor`. Det andra kräver att det första gäller. Texten som personen godkänner skrivs i 6.3-1; här sparas bara dess version. Bara `leverantor` går att dra tillbaka för sig. Att dra tillbaka det första är en radering.
3. **Alla jobb om en dealer ska gå att hitta.** Alla sex jobbtyper rör en dealer. `koa` nekar därför med `felformad` (fältet `mal`) när beställning och bevis saknas och målet inte har `dealer` eller `person` följt av ett id. Raden `fil/<id>` i `koa.test.ts`, som i dag visar gränsen, blir ett prov av nejet. Databasen prövar det inte: `erase_person` hittar jobben på samma tre sätt.
4. **`borjaRadera`** tar låsen (person, sedan dealrar i id-ordning, båda ensamt) och prövar sedan namnet och kvittot under dem. Kvittot är en summa av det som raderas, så en ändrad plan tar ingenting. Sedan: läget `erasing`, samtyckena återkallas, avbrott begärs för varje jobb i `lasJobb`, och raderingen köas med målet `person/<id>`. Raderas personen redan ges det öppna jobbet tillbaka, eller ett nytt om det förra misslyckades. Varje tryck begär avbrott igen, för ett jobb som bara har dealern i målet kan köas medan raderingen pågår (granskningens fynd G2).
5. **`korRadering`** anropar `erase_person` först. Är något kvar begärs alla personens filer bort i samma transaktion, och svaret säger antalen. Är allt borta anropar jobbet `klart` sist i samma transaktion. Körningens steg `las` ligger redan före `klart`, så bara kommentaren i `ko.ts` ändras, inte koden. Är svaret i `las` inte klart ska jobbet kasta, så att inget sparas. `40001` tas om av anroparen, hela transaktionen.
6. **`knytPerson` skriver inte i `studio.dealers` själv.** Tabellen ägs av `innehall/dockor`, och gränsregeln låter bara ägaren skriva. Dockor läser personer, så åt andra hållet blir det en cirkel. Den som anropar ger därför skrivningen som ett argument, och `knytPerson` läser efteråt att varje dealer fick personen. Ordning: `kravPerson`, dealrarnas lås ensamt, dealrarna, sist filerna genom `grund/filer`. Den tar en lista, så att dealrar som delar rörelser knyts i samma transaktion. Ett nej kan komma vid commit.
7. **`067` är en egen funktion.** Ingen funktion ur `062` ersätts. Utlösare vid ny rad på `dealer_versions`, `motion_bakes`, `film_clips` och `motion_versions` (när rörelsen har en dealer) nekar slagen `rigg`, `bord` och `bakgrunder` med regeln `dealer_file_kind`. Det är en nekalista, för proven i `062` använder andra slag fritt. Scenens stillbild är undantagen som ett uttryckligt val, och det står i filen. Filen stannar om en sådan rad redan finns. **Efter granskningen (G1)** har filen också `studio.package_file_has_no_person`: en dealer med person får ingen fil som står i paketets rörelser, och en dealer som har en sådan fil går inte att knyta. Regeln är `file_has_one_person`, samma som `062` redan har åt andra hållet.
8. **`only_active_person` i `NEJ` är redan rättad** på main (#1454), med prov i `koa.test.ts` och `tva-klick.test.ts`. Inget görs här.

**Lämnas**

| Vad | Till |
|---|---|
| Skärmen, rutterna, samtyckets text | 6.3-1 |
| Jobbet `radera-person`: slingan, det publika lagret, väntan på tillstånd, leverantörens radering, bolagets text | 6.3-2 |
| `sattDealerperson` i `innehall/dockor/lagring.ts`, som ges till `knytPerson` | 6.3-3 |

## 2. Det ägaren kan se

Inget på skärmen. På den egna datorn kör `node prov/databas/kor.ts innehall/personer` hela vägen med en påhittad person: samtycke, ett jobb som pågår, radering, och en granne som är orörd. `node prov/databas/kor.ts grund/databas` visar spärren. Först syns det i 6.3-1.

## 3. Dörrar

```ts
// @scout/innehall-personer/format och /fel
export type Samtycke = 'bygga-och-visa' | 'leverantor';
export type Personfelkod = 'felformad' | 'saknas' | 'samtycke_saknas' | 'person_raderas' | 'raderad' | 'andrad_plan' | 'fel_namn' | 'annan_person';

// @scout/innehall-personer/lagring. Allt med ett Tx nekar en läsande transaktion. Rollen studio, utom korRadering.
skapaPerson(tx: Tx, val: { id: string; namn: string; kontoId: string; nu: Date }): Promise<{ id: string; ny: boolean }>;   // slug ur id:t, aldrig ur namnet
lamnaSamtycke(tx: Tx, val: { personId: string; samtycke: Samtycke; textversion: string; satt: string; bevisFilId: string | null; kontoId: string; nu: Date }): Promise<{ samtyckeId: string }>;
draTillbaka(tx: Tx, val: { personId: string; nu: Date }): Promise<void>;                    // bara leverantor
kravPerson(tx: Tx, val: { personId: string; andamal: 'bygga' | 'leverantor'; nu: Date }): Promise<Personbevis>;
raderingsfoljd(db: Las, personId: string): Promise<{ lage: Personlage; filer: number; dealrar: number; jobb: number; kvitto: string }>;
borjaRadera(tx: Tx, val: { personId: string; namn: string; kvitto: string; spelIds: readonly string[]; kontoId: string; nu: Date }): Promise<{ jobbId: string; ny: boolean }>;
/** Rollen dealerworker. Enda anropet av studio.erase_person. */
korRadering(tx: Tx, val: { personId: string; jobbId: string }): Promise<Raderingslage>;
export type Raderingslage = { klar: boolean; filer: number; tillstand: number; kop: number; jobb: number; mappar: number };
export type SkrivDealerperson = (tx: Tx, val: { dealerId: string; personId: string }) => Promise<void>;
knytPerson(tx: Tx, val: { dealerIds: readonly string[]; personId: string; nu: Date }, skrivDealer: SkrivDealerperson): Promise<void>;

// @scout/grund-filer
/** Rollen dealerworker. Bara när personen är erasing, annars ogiltigt. Tar också filer i låsta scener. Ger antalet nya. */
begarPersonensRadering(tx: Tx, val: { personId: string }): Promise<number>;
/** Rollen studio. Märker dealrarnas privata filer som saknar person. En fil som bara är stillbild lämnas omärkt. */
markeraDealerfiler(tx: Tx, val: { dealerIds: readonly string[]; personId: string }): Promise<number>;
kvarAttRadera(db, { personId })   // samma signatur, men nu också dealerns publika filer

// tjanster/dealerworker/typer.ts. Bara koden för radera-person får den, i typen och när den körs
export type Raderingslager = Jobblager & Pick<PrivatLager, 'taBort'>;
```

`spelIds` prövas inte mot bolagens spel här: ett id som inte visar dealern gör ingenting i `erase_person`. Rutten i 6.3-2 prövar dem.

## 4. Prov

**Skrivs om:** 3 av 8 fall ur casino `lagret/tester/radera-person.test.ts` (ändrad plan, fel namn eller låst person tar ingenting · bara den granskade versionen · aktiva jobb är spärrar). Tre är redan omskrivna i 6.3-F1. De andra gäller filer på disk.

| Provfil | Fall | Antal | Del |
|---|---|---:|---|
| `innehall/personer/prov/samtycke.test.ts` | Utan samtycke, utan bevisfil, återkallat, en annan persons bevisfil, person under radering. Beviset gäller inte i nästa transaktion. Dubbelt tryck ger en person | 9 | B |
| `innehall/personer/prov/radering.test.ts` | De tre omskrivna. **Ett jobb som pågår, med öppen mapp:** avbrott begärs, svaret säger ett jobb och en mapp kvar, livstecknet säger avbryt, sedan klar och `klart` i samma transaktion. Dubbelt tryck ger ett jobb. En fil i en låst scen tas också. Grannens rader och filer är orörda. Inget fel bär ett namn | 10 | B |
| `innehall/personer/prov/knyt.test.ts` | Dealern och filerna i ett. Redan knuten till en annan. Skrivningen uteblir. **Nejet vid commit** när en annan dealer använder rörelsen, och ja när båda knyts samtidigt | 6 | B |
| `innehall/personer/prov/roller.test.ts` | `webb`, `spelserver`, `lasning` och `dealerworker` nekas varje skrivning, `studio` nekas `korRadering`. A:s bevis på B:s dealer nekas av kön | 4 | B |
| `grund/filer/prov/radering.test.ts` (utökas) | Aktiv person nekas, en låst scen hindrar inte, publika filer är med, grannen är orörd, stillbilden är omärkt | 6 | A |
| `grund/jobb/prov/koa.test.ts`, `dealerworker/prov/forsok.test.ts`, `bolag/prov/journal.test.ts` | Målets regel · raderingen får `taBort`, en annan typ får den inte, och efter försökets slut är den stängd · formkravet | 5 | A |
| `grund/databas/prov/filslag.test.ts` (ny) | Varje filkolumn (läst ur katalogen) nekar de tre slagen när raden skrivs. Paketets rörelse och stillbilden går igenom. Efter `done = true` har varje fil i dealerns råa kolumner `deleted_at`, läst utan vyn | 5 | C |
| `grund/databas/prov/schema-person.test.ts` (utökas) | Paketets fil nekas i varje filkolumn hos en persons dealer, och en dealer utan person som har den går inte att knyta | 1 | Rättningen |

- Två prov i `schema-studio.test.ts` lägger i dag `bord`, `rigg` och `bakgrunder` i dealerns kolumner (*varje del av scenen visar bara sitt eget slag av fil*, *vyn visar aldrig ett underlag*). De ska nu vänta sig nejet. Det vyn bevisade prövas vidare med ett tillåtet slag.
- **Konto och bolag:** en person hör till Scout, inte till ett bolag, och de här funktionerna tar inget konto att pröva. Här prövas databasens roller och en annan persons rader. Provet med ett konto utan rätt hör till rutterna i 6.3-1 och 6.3-2.
- Varje gräns tas bort en i taget för hand, och minst ett prov ska falla. Databasproven körs en mapp i taget.

## 5. Beroenden och granser.json

- `innehall/personer/package.json`: `@scout/grund-filer` och `@scout/grund-jobb`. Låsfilen som `npm install --ignore-scripts --no-audit --no-fund` lämnar den.
- `granser.json`: `innehall/personer` som läsare av `studio.dealers`, sist i listan. Raderna `format.ts` och `kontroll.ts` stryks ur `vantar`. Dörren `grund/jobb/utfarda.ts` finns redan.

**Till ledaren**

1. **`knytPerson` har fått ett argument** jämfört med `dorrar-6.md`, se avgörande 6. 6.3-3 bygger `sattDealerperson`.
2. **`067` i molnet kräver ägarens ja.** Studion och dealerworkern ska kräva `62` och `67` i sin lista över schemat innan 6.3-1 och 6.3-2 rullas ut. Dealerworkern kräver i dag 1 och 61.
3. **`064` och `065`:** körs före `067` i en ny databas och efter den i molnet. De får inte ersätta dess funktion, och provet `raderingslista.test.ts` behöver varsin rad i `SENARE_AN`.
4. **Paketets filer: luckan är stängd i `067`** (granskningens fynd G1). `062` nekade bara när paketet fick en persons fil, inte när personens dealer fick paketets eller när en dealer med en sådan fil fick sin person. Raderingen svarade då klart med filen kvar. Följden: en dealer som delar en fil med paketet går inte att knyta till en person, och raderna är fasta. Dealern görs då om med egna filer. 6.3-3 behöver en egen text för det nejet (`file_has_one_person`).
5. K02 i granskningens statusfil och låsens leverans i `dorrar-6.md` och `plan-5-1.md` uppdateras av ledaren.

## 6. Delarna

| Del | Skriver bara i | Väntar på |
|---|---|---|
| A `ko-och-filer` | `grund/filer`, `grund/jobb`, `tjanster/dealerworker`, `grund/bolag` | Inget. Skriver signaturerna i `grund/filer/radering.ts` och `index.ts` **först av allt** |
| B `personerna` | `innehall/personer`, `granser.json`, `package-lock.json` | A:s två nya funktioner i `grund/filer` |
| C `sparren` | `grund/databas` | Inget |

Gränsen var 1 500 rader, och över den skulle `knytPerson` med `markeraDealerfiler` och `knyt.test.ts` flyttas till 6.3-3. **Utfallet blev omkring 2 000 rader, och `knytPerson` är kvar.** Skälen: ledarens ord för leveransen kräver den och provet av nejet vid commit, den är färdig och prövad, och leveransen hade ändå blivit över gränsen (omkring 1 750). Två tredjedelar av raderna är prov.
