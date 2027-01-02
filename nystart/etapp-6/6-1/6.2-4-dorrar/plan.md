# 6.2-4, dörrarna: dra tillbaka och radera ett klipp

**Slutsats:** Fyra dörrar som *Radera* behöver. Ett klipp dras tillbaka eller raderas i en ändring, studion får veta vilka låsta scener som har det och vilka filer som är dess egna, och en fil kan begäras bort fast gamla, fria scenversioner pekar på den. Ingen skärm, ingen rutt, ingen databasfil, inget nytt beroende. Skattning: 1 150 rader, varav 730 prov, i tre delar. Det är mer än ledets 700, för provlistan är lång.

## 1. Innehåll

| Fil | Vad | Rader |
|---|---|---:|
| `innehall/rorelsescheman/format.ts` | `Klippfoljd`, `Borttagning` och `Borttagen` | 20 |
| `innehall/rorelsescheman/urval.ts` | `eftertradaren`, ren kod | 35 |
| `innehall/rorelsescheman/lagring.ts` | `taBortKlipp`. `skrivVal` skriver också läget | 110 |
| `innehall/scener/format.ts`, `lagring.ts` | `Klippscen`, `lasKlippscener`, `taKlippfiler`. Villkoret i `lasBolagsval` bryts ut och delas | 130 |
| `innehall/filmklipp/lagring.ts` | `taFilmklippfiler`, `ocksaBorta` i `lasDealernsFilmklipp`, en rättad kommentar vid `lasTagningensKlipp` | 70 |
| `grund/filer/radering.ts` | `friaVersioner` i `begarRadering` | 20 |
| `LAS-MIG.md` i de fyra mapparna | Dörrarna och låsordningen | 35 |
| Proven, avsnitt 4 | | 730 |

**Dörr 1, `taBortKlipp`.** Körs under personens lås (delat) och dealerns (ensamt), med revisionen som skärmen visade.

- Är klippet redan i det begärda läget blir svaret `oforandrat`, också med en gammal revision. Annars ger en gammal revision `inaktuell`. Tillbakadraget går att radera, raderat går aldrig tillbaka.
- Saknar klippet rad skrivs den i samma ändring, på kortet och med valet som kartan visar. Revisionen höjs på varje ändrad rad.
- Radering tömmer beskrivning, stämning och slutord i samma ändring. Kortets direktiv står kvar.
- **Ett förval blir variant i samma ändring,** i båda lägena: databasens regel om ett förval per kort räknar också tillbakadragna och vilande rader. Klippets rad skrivs först, sedan efterträdaren. Håller en vilande rad platsen blir den variant före efterträdaren.
- **Efterträdaren** räknas av `eftertradaren`, som förkontrollen också använder: första varianten i kartans ordning som är godkänd och har `garAttValja`. Listans eget förval går före, för det blir förval av sig självt och behöver ingen rad. Det står i det nya fältet `viker` i `Kartklipp`, som `urvalet` sätter. Det går inte att läsa ur `listans`, för en filmdealers version har låst samma klipp som variant. Finns ingen blir kortet ett hål. Med `vantad` blir det `inaktuell` när följden inte är den som skärmen visade.
- Dealerns klipp av paketets rörelse går samma väg: raden raderas för henne, paketets rörelse rörs aldrig. Ett okänt klipp och en annan dealers ger samma `saknas`.

**Dörr 2, scenerna och dockans filer.** `lasKlippscener` ger låsta versioner där klippet inte är bortvalt, samma urval som i vyn `locked_scene_assets`. `valbar` är sant när ett bolag kan välja scenen i just den versionen. Villkoret är det som `lasBolagsval` har, som delad SQL. Svaret bär aldrig ett bolag. Delar klippet fil med ett redan raderat klipp, hos samma dealer eller en annan, är det klippets versioner med, annars hade filen aldrig blivit fri.

`taKlippfiler` ger den egna rörelsens fil och dealerns bakade filer i varje dockversion och bakning. `taFilmklippfiler` (dörr 3) ger visningsfilen och kortspåret, aldrig originaltagningen. Båda tar låsen, låser filraderna i id-ordning och söker sedan delade filer i en egen fråga. En fil hålls kvar när en tagning, en stillbild, en ankarbild, en annan rörelse eller ett annat klipp som inte är raderat har den, hos den här dealern eller en annan, och när en egen rörelse som är gjord ur den finns kvar. En fil i repot och en som redan är begärd bort är inte med.

**Dörr 4, `begarRadering`.** Pekar en låst version utanför `friaVersioner` på filen blir det `anvands`. Utan listan är allt som i dag. Ordningen lås, sök, sätt tiden står kvar.

**Ordningen som ytan följer i 6.2-4,** och som proven kör:

1. Läsande transaktion: `lasKlippscener`, `lasAnvandning`, bolagen ur svaret.
2. Skrivande: bolagens lås i id-ordning. Sedan `taKlippfiler` eller `taFilmklippfiler`: personen, dealern, filraderna i id-ordning.
3. `lasKlippscener` och `lasAnvandning` igen. Den sista tar kontots lås. Ett bolag som inte är låst ger `inaktuell`, och inget skrivs.
4. Inget spel och ingen `valbar`: `taBortKlipp` med `raderad` och `begarRadering` med versionerna. Annars `taBortKlipp` med `tillbakadragen`, och ingen fil rörs.

**Lämnas**

| Vad | Var |
|---|---|
| Förkontrollen och *ta bort* som rutter, skärmen, orden, filtret *Väntar på radering*, raderna i journalen, och att *Lägg ut* tar bort det som blivit fritt | 6.2-4 |
| Vilande klipp | 6.2-5 |

## 2. Det ägaren ser

Inget nytt. Kartan i steg 3 ska vara som förut: `node prov/klick/start.ts --port 4800 --med-spel` från repots rot, sedan Studion och steg 3. Raderingen hela vägen går att köra som prov: `node prov/databas/kor.ts innehall/scener`.

## 3. Dörrar

```ts
// @scout/innehall-rorelsescheman/format
type Klippfoljd = { slag: 'inget' } | { slag: 'tar-over'; klipp: Klippref } | { slag: 'hal' };
type Borttagning = { dealerId: string; klipp: Klippref; revision: number | null; lage: 'tillbakadragen' | 'raderad'; av: string; vantad?: Klippfoljd };
type Borttagen = { utfall: 'sparat' | 'oforandrat'; andrade: readonly Andrad<Valrad>[]; foljd: Klippfoljd }; // klippet först

// @scout/innehall-rorelsescheman/urval
eftertradaren(kartan: readonly Kartklipp[], klipp: Klippref): Klippfoljd;

// @scout/innehall-rorelsescheman/lagring. kartan läses under låset: lasDealernsRorelser eller lasDealernsFilmklipp
taBortKlipp(tx: Tx, val: Borttagning, las: { film: LasFilm; kartan: (db: Las) => Promise<readonly Kartklipp[]> }): Promise<Borttagen>;

// @scout/innehall-scener/format och /lagring. En Klippscen går rakt in i lasAnvandning och friaVersioner
type Klippscen = { sceneId: string; sceneVersion: number; valbar: boolean };
lasKlippscener(db: Las, val: { dealerId: string; klipp: readonly Klippref[] }): Promise<readonly { klipp: Klippref; scener: readonly Klippscen[] }[]>;
taKlippfiler(tx: Tx, val: { dealerId: string; klipp: readonly Klippref[] }): Promise<readonly string[]>;

// @scout/innehall-filmklipp/lagring
taFilmklippfiler(tx: Tx, val: { dealerId: string; klipp: readonly string[] }): Promise<readonly string[]>;
lasDealernsFilmklipp(db: Las, dealerId: string, val?: { ocksaBorta?: boolean }): Promise<readonly Kartklipp[]>; // läget står i rad.lage

// @scout/grund-filer
begarRadering(tx: Tx, val: { ids: readonly string[]; friaVersioner?: readonly { sceneId: string; sceneVersion: number }[] }): Promise<void>;
```

## 4. Prov

0 flyttas: de gamla repona raderar inget klipp under ett spel. Nya eller utökade, omkring 30 fall, i PostgreSQL. **S** ska ses falla en gång.

| Prov | Fall |
|---|---|
| `rorelsescheman/prov/ta-bort-klipp.test.ts` (ny) | **S** Förvalet raderas: första godkända varianten tar över i samma ändring, listans förval kommer tillbaka utan rad, och utan variant blir det ett hål. Förkontrollens svar är skrivningens. Klipp utan rad. Tömda texter. **S** Samma begäran igen ändrar inget. Gammal revision och fel `vantad` ger `inaktuell`. **S** Ett raderat klipp går inte att välja, flytta, ångra fram eller dra tillbaka. En annan dealers klipp är som ett okänt. **S** Ett avbrott mellan skrivningarna ändrar inget. Låst schema lika före och efter. Rollen `webb` nekas |
| `rorelsescheman/prov/klippval-person.test.ts` | Nekas medan personen raderas. **S** Två som raderar samma klipp samtidigt ger en ändring |
| `filer/prov/radering.test.ts`, `radering-samtidigt.test.ts` | **S** En enda version utanför listan ger `anvands`, och ingen fil får en tid. Alla i listan går. Utan lista som förut: de gamla fallen ändras inte. En scen som låses under väntan nekar |
| `filmklipp/prov/klippfiler.test.ts` (ny), `lagring.test.ts` | **S** Originaltagningen är aldrig med. En delad fil hålls tills det sista klippet är raderat. `ocksaBorta` ger båda lägena, och schemat och kartan får dem aldrig utan den |
| `filmklipp/prov/granska.test.ts` | **S** Efterträdaren före trycket är kartan efteråt, också när en version har låst förvalet som vek som variant |
| `scener/prov/klippscener.test.ts` (ny) | **S** `valbar` är detsamma som `lasBolagsval` svarar, för varje skäl: återkallad, undanlagd, dealern inte klar, äldre version, underkänd, spärrad. Bortvalt räknas inte. Film som docka. Dockans filer i två versioner och två bakningar, delad fil, egen rörelse med sitt sista klipp, paketets fil orörd. **S** En fil som två dealrar delar blir fri när båda har raderat klippet och bådas låsta scener är fria |
| `scener/prov/radera-klipp.test.ts` (ny), två anslutningar | Hela ordningen ovan. **S** Öppet spel, pausat spel, äldre version vid ett bord och valbar scen utan spel dras tillbaka, och inget av dem raderas. **S** Radering mot publicering och mot en ny låst scen, åt båda hållen: ingen låser sig. **S** En undanlagd scen som tas tillbaka efter raderingen nekas när ett bolag väljer den. Två gånger ger en ändring och en tid. **S** Avbrott före sista steget lämnar allt orört. En ny bakning av ett raderat klipp spelas aldrig. De låsta raderna lika före och efter |

## 5. Beroenden och `granser.json`

Inga. Mapparna har redan sina beroenden och får redan läsa tabellerna. Rollen `studio` har redan rätt att skriva läget.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `schemat` | `innehall/rorelsescheman`. Typerna och signaturerna i avsnitt 3 **först av allt** | Inget |
| `filerna` | `grund/filer` och `innehall/filmklipp`. Signaturen för `friaVersioner` först | Inget |
| `scenerna` | `innehall/scener` | Typerna. `radera-klipp.test.ts` blir grönt när de andra två är klara |

## Till ledaren

1. **Ingen databasfil.**
2. **Gör klar rörelserna stannar på en raderad rörelse.** Läst i koden, inte provkört. Samma docka och rörelse ger samma fil-id, och registret släpper aldrig tillbaka en fil som är begärd bort. Jobbet slutar då med `underlag`, och de rörelser i listan som kommer efter görs inte. Steg 2 visar också rörelsen som saknad. Jobbet och steg 2 måste hoppa över dealerns raderade klipp, som står i `lasKlippval`. Koden ligger i `tjanster/dealerworker/jobb/baka-rorelser.ts`, `ytor/studio/gor-klara.ts` och sidan för steg 2, utanför den här leveransen. **Det ska in före eller med 6.2-4.**
3. **Rörelseprovet blir tomt** när en av dess rörelser raderas, för dess fil är då begärd bort. 6.2-4 bör säga det före trycket.
4. **En spärrad version räknas som valbar** när alla scenens versioner är spärrade, precis som i `lasBolagsval`. Klippet dras då tillbaka i stället för att raderas.
5. **Filmens väg provas i två halvor,** scenerna i `innehall/scener` och filerna i `innehall/filmklipp`. Hela vägen i ett prov hade krävt ett nytt beroende, och en scen med film går inte att lägga ut än. 6.2-4 har båda paketen och kan prova den.
