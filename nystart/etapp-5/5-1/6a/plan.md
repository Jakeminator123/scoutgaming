# PR 6a: ordningen

**Slutsats:** omkring 1 480 rader med prov (skattat), i tre delar. Efter leveransen blir serverns händelser moment, varje moment får ett klipp eller ett steg i reservtrappan, och en inspelad hand spelas på provsidan med korten i rätt ordning. Servern avgör allt. Inget nytt yttre beroende, ingen databasfil, en rad i `granser.json`. Beställningen är rad 6a i [plan-5-1.md](../../plan-5-1.md), avsnitt 6.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `visning/klippvaljare/valjare.ts` | Klipp för varje moment, och slumpen bland varianterna. Ren | 120 | klippvalet |
| `visning/klippvaljare/trappa.ts` | Klipp, variant, kast, direkt. Kortets bana i ett kast. Ren | 45 | klippvalet |
| `visning/scen3d/{typer,dockspelare}.ts` | Fyra frivilliga fält på ett led: `tar`, `kast`, `tidigast`, `fart` | 70 | klippvalet |
| `spel/blackjack/kontrakt/onskan.ts` | Regissörens önskan: en stämning ur en fast lista | 15 | ordningen |
| `spel/blackjack/klient/moment.ts` | Händelser till moment, och korten som låg före planen | 130 | ordningen |
| `spel/blackjack/klient/valj-rorelse.ts` | Dörren: slumpen, tidslinjen, komma ikapp, önskan till vikter | 150 | ordningen |
| `spel/blackjack/klient/vilosignal.ts` | När dealern vilar, och varför | 35 | ordningen |
| `spel/blackjack/spelbord/provhand.ts` | Tolv fasta händer genom riktiga regler, ett steg i taget | 100 | provhanden |
| `prov/klick/sida/handen.ts` | Scenen *En hand* | 100 | provhanden |
| `prov/klick/{dockmappen,provsida,kontrakt}.ts`, `sida/{mall,lista,start}.ts` | Klippraderna, adressen till ett steg, listan | 70 | provhanden |
| `package.json` (fyra), låsfilen, `LAS-MIG.md` (fyra), `dorr.test.ts` | Avsnitt 5 | 65 | alla |
| Prov | Avsnitt 4 | 580 | alla |

**Avgöranden**

1. **Moment.** `momentUr` vet inte om dealern är docka eller film, så samma kort ger alltid samma moment. Ett kort är upp till tre: `dra-kort` A2.3 → A2M, `ge-kort` A2M → A3, `hand-hem` A3 → A2M när nästa händelse i samma plan är ett kort, annars A3 → A2.3. Varje plan börjar och slutar i vilan A1. Titt, vändning, delning, försäkring och pek görs från A1. Ett moment bär bara kortets dragnummer.
2. **Svepet** ligger i samma väntan som given (`leadMs`), på vägen A1 → A2.3 i rundans första plan. Saknas det spelas `till-skon`.
3. **Klippet.** En rad får täcka flera moment i följd när den börjar och slutar i deras ankare. Två klipp i följd möts i namn och version. Överlapp väljs bara när både det här och nästa kort har film för det, annars hel giv, sedan kedjan dra, ge och hem. Dealerns kort har inget överlapp i dagens lista.
4. **Slumpen.** Förval, *Ofta*, *Ibland* och *Sällan* har var sitt inre tal. Under rundan räknas slumpen ur spelversion, rundans id, sändningens nummer och ordningen, i vilan ur insatsfönstret och en tidslucka på serverns klocka. En variant kommer aldrig två gånger i rad i en sändning. Valet görs alltid för hela planen från början, aldrig ur anslutningens tid eller vilka filer som är hämtade. Den som kommer sent får därför samma klipp och ställs på rätt ruta.
5. **Trappan.** Närmaste variant på samma väg. Sedan kast: kortet glider själv från skons mynning medan dealern står still. Sist läggs kortet direkt. En rad vars fil inte är framme när planen börjar kastas, utan att valet räknas om. En handling utan kort hoppas över, men korten på bordet ändras ändå. Marker, försäkring och hand 3 och 4 går alltid den här vägen i dag.
6. **Tiden.** Varje kort har sitt fönster ur `korttider`, och `KORT_MED_OVERLAPP_MS` bara när kortet fick en film med överlapp. Farten är högst 1,5. Räcker det inte utgår först det som inte krävs, sedan kastas kort. Ett kort ligger senast när dess summa syns. `klocka.ts`, `bordsvy.ts` och knapparna läser aldrig ordningen och väntar aldrig på den.
7. **Kort som byter plats.** Delning, titt, vändning och insamling behöver ta bort ett kort innan det läggs igen, annars nekar kortlagret bilden. Därför får ledet `tar`. Det kräver `dockspelare.ts` och `typer.ts`, som inte står i beställningen.
8. **Provhanden** svarar med ett steg i taget, så att det dolda kortet inte finns i webbläsaren före steget där det vänds. Ett okänt id eller steg nekas. Hand 12 är hand 1 med ett annat dolt kort.
9. **Dörrens namn** är `./spelbord/provhand`, som i [dorrar-5.md](../../dorrar-5.md) rad 98 och 193. Förplanen skriver `./provhand`.
10. **Regissören** är bara ett frivilligt argument. Önskan ändrar vikten på rader som har stämningen och *får styras utifrån*. Den är ett färdigt värde, aldrig ett löfte, så den kan inte försena något.

**Lämnas till senare:** rutten och studions vy (6b), dockan vid spelarens bord (5.2 PR 6), filmspelaren vid bordet, ljud, hämtning av klipp i förväg, marker som rör sig, och gester vid vinst. **Blir det större än 1 500 rader** går `vilosignal.ts` med sitt prov (60 rader) till 5.2 PR 6, som är först med att använda den.

**Utfall vid hopsättningen:** leveransen blev omkring 2 500 rader utan plan och kvitton, mot skattade 1 480. `vilosignal.ts` stannar ändå här: `valj-rorelse.ts` läser slumpen därifrån, och en flytt hade sparat omkring 60 rader. Scenen väntar 3 s efter avräkningen, så att det vända kortet syns innan korten samlas in.

**Avvikelse efter granskningen:** `valjare.ts`, `trappa.ts` och korten som typer ligger i ett eget paket, `visning/klippvaljare`, i stället för i `visning/scen3d`. Läste klienten scenens paket räknade CI-planen hela scenen till databasproven, och `verktyg/ci.test.ts` blev röd. Scenen läser paketet, och släpper ut samma typer som förut.

## 2. Det ägaren ser

```
node prov/klick/provsida.ts --docka <mapp med den lätta dockan och de bakade filerna> --filer <mapp med bord.glb> --port 4840
```

Öppna `http://127.0.0.1:4840/?scen=handen`. Välj en av tolv händer, till exempel *Två grannar delar till fyra* eller *Dealern har blackjack*, och tryck på *Spela*. Under bilden står varje moment i klartext och hur det löstes: klipp, variant, kast eller direkt. *Utan klipp* spelar samma hand med alla filer borta. Utan `--docka` visas provdockan, som bara har film för ett kort. Resten kastas.

**Titta på:** (1) kommer korten i rätt ordning och till rätt plats, (2) ligger alla andra kort still när en hand delas, (3) är det dolda kortet dolt tills det vänds, (4) syns ett hopp mellan två rörelser.

## 3. Dörrar

Alla fält är `readonly`. Nya dörrar: `@scout/visning-klippvaljare`, `@scout/spel-blackjack-klient/valj-rorelse`, `@scout/spel-blackjack/kontrakt/onskan` och `/spelbord/provhand`.

```ts
// visning/klippvaljare/valjare.ts
type Klipprad = Pick<Schemarad, 'handling' | 'mal' | 'kravs' | 'fran' | 'till' | 'rutor' | 'val' | 'hurOfta' | 'slutord' | 'stamning' | 'styrs'>;
type Slump = (nr: number) => number;                       // 0 till 1, utan 1
type Valt<R extends Klipprad> = { moment: readonly Moment[]; klipp: R | null; variant: boolean };
function valjKlipp<R extends Klipprad>(moment: readonly Moment[], rader: readonly R[], slump: Slump, vikt?: (rad: R) => number): readonly Valt<R>[];
// visning/klippvaljare/trappa.ts
type Trappsteg = 'klipp' | 'variant' | 'kast' | 'direkt';
function trappsteg(valt: Valt<Klipprad>, kvarMs: number): Trappsteg;
function kastbana(id: KortId, andel: number): Fyrhorning;
// visning/scen3d/typer.ts: Dockled får fyra frivilliga fält. Utan dem är allt som förut.
//   tar: från ledets första ruta när det också lägger ett kort, annars i den sista. tidigast: ms från planens början.
type Dockled = { bakning: Bakning | null; lagger: Bordskort | null; tar?: readonly KortId[]; kast?: boolean; tidigast?: number; fart?: number };
// spel/blackjack/klient/valj-rorelse.ts (momentUr bor i moment.ts, vilosignal och viloslump i vilosignal.ts)
function momentUr(presentation: Presentation, lage: Bordslage, ligger?: readonly Bordskort[]): readonly Moment[];
type Steg<R extends Klipprad> = { moment: readonly Moment[]; klipp: R | null; satt: Trappsteg; lagger: Bordskort | null; tar: readonly KortId[]; kast: boolean; tidigast: number; fart: number };
function valjRorelser<R extends Klipprad>(val: { presentation: Presentation; lage: Bordslage; rader: readonly R[];
  ligger?: readonly Bordskort[]; slump?: Slump; onskan?: Onskan | null }): { bord: Bordsbild; steg: readonly Steg<R>[] };
type Vilosignal = 'ledig' | 'insats' | 'val' | 'slut' | 'lang';
function vilosignal(lage: Bordslage, nu: number): Vilosignal | null;   function viloslump(lage: Bordslage, nu: number): Slump;
// spel/blackjack/kontrakt/onskan.ts
const STAMNINGAR = ['lugn', 'glad', 'lekfull', 'allvarlig'] as const;   type Onskan = { stamning: (typeof STAMNINGAR)[number] };
// spel/blackjack/spelbord/provhand.ts. Kastar på ett okänt id eller steg.
const PROVHANDER: readonly { id: string; namn: string; antalSteg: number }[];
function provhand(val: { id: string; steg: number; startAt: number }): { lage: Bordslage; presentation: Presentation };
```

`bord` är korten som låg före planen, `ligger` behövs bara vid insamlingen, och ett steg blir ett led med `{ ...steg, bakning }`. Provsidans adress är `/hand/<id>/<steg>.json`.

## 4. Prov

Inget flyttas (0 fall). Omkring 45 nya fall. Prov märkta **S** skyddar utfall, pengar eller det dolda kortet: de ses falla en gång, på en ändring som tas tillbaka och skrivs i kvittot.

| Fil | Visar | Fall |
|---|---|---:|
| `spel/blackjack/prov/provhand.test.ts` | **S** Hela svaret som text saknar det dolda kortet i varje steg före vändningen, för alla tolv, och samma sökning hittar det efter. **S** Hand 1 och 12 ger samma text fram till vändningen. Okänt id och steg nekas | 5 |
| `spel/blackjack/prov/ordningen.test.ts` | Alla tolv händer mot raderna i `FORSTA_RADERNA` och `STANDARD_1`: leden möts, farten är högst 1,5, varje kort läggs en gång på sin plats och i tid. **S** Alla klipp borta, eller ett val som kastar: samma bord, samma `bordsvy` och öppna knappar i tid. **S** Samma klipp för två olika dolda kort. Två grannar delar till fyra och inget annat kort flyttas. Den som kommer sent får samma val | 9 |
| `spel/blackjack/klient/prov/{moment,valj-rorelse,vilosignal}.test.ts` | Vägen hem i A3, svepet, `round: null`. Slumpens regler, önskan bara på rader som får styras, ordningen när tiden inte räcker | 15 |
| `visning/klippvaljare/prov/{valjare,trappa}.test.ts`, `visning/scen3d/prov/dockspelare.test.ts` | Överlapp bara med ett säkert nästa kort, version som inte möts, trappans fyra steg, kastets ändar. Färdiga steg spelas: `tar`, väntan, fart, sen anslutning | 13 |
| `prov/klick/provsida.test.ts`, `startat/bordet/handen.test.ts` | Adressen svarar bara på kända händer och steg. I Chrome: korten kommer i ordning, en fil som hänger stoppar inte handen, och utan svar från servern säger sidan att den stannade | 4 |

**Hopsättningen** skriver i kvittot: andelen klipp, kast och direkt per hand, och varje ändrad rad i en delad fil. Skärmbilder tas av given, en delning och vändningen, på dator och i telefonens format.

## 5. Beroenden

Bara egna paket, nedåt i lagren. `granser.json` får en rad: `visning/scen3d` får läsa `visning/klippvaljare`. Nya rader läggs sist i paketens listor.

| `package.json` | Rader |
|---|---|
| `visning/klippvaljare` (nytt) | `@scout/innehall-bord`, `@scout/innehall-rorelsescheman` (bara typer) |
| `visning/scen3d` | `@scout/visning-klippvaljare` |
| `spel/blackjack/klient` | `@scout/visning-klippvaljare`, `@scout/innehall-bord`. Dörren `./valj-rorelse` |
| `prov/klick` | `@scout/spel-blackjack-klient`, `@scout/visning-klippvaljare` |
| `spel/blackjack` | Dörrarna `./kontrakt/onskan` och `./spelbord/provhand`, med `prov/dorr.test.ts` i samma commit |

**Kvar:** `vand-kort` saknar landning i den bakade filen. Ordningen kan inte rätta det: schemaraden bär inte rutan, och listan får inte nå webbläsaren. Den sätts i `innehall/dockor/prova-docka.ts` (`delUr`), och `innehall/rorelser/kontroll.ts` nekar i dag en landning utan kortnummer. Rättas där, före nästa bakning. Till dess tar ordningen bort det dolda kortet i filmens första ruta och räknar med den sista, så inget kort syns två gånger.

**Till ledaren**

- Inget yttre beroende och inget nytt CI-jobb. Trädet i målbilden saknar `visning/klippvaljare`.
- **När 5.2 PR 6 kopplar scenen till klienten eller webben** ger varje ändring i `visning/scen3d` databasjobben, och `verktyg/ci.test.ts` blir röd igen (räknat med `valjJobb` för båda). Ledaren väljer då ett annat exempel i provet, eller håller scenen utanför det som databasproven når.
- `handen.test.ts` går i det jobb som redan kör `startat/bordet`.
- **5.2 PR 6 kopplar:** `skapaUppspelare({ yta, scen, filer, niva, fel })`, `uppspelare.docka({ fil, vila })`, och per plan `valjRorelser({ presentation, lage, rader })` till `docka.spela(steg.map((s) => ({ ...s, bakning })), { bord })`. Den som kommer sent: `stall(ruta)`, sedan `fortsatt()`. Startdockan kommer ur scenen.
- **5.2 PR 6 saknar:** (1) `oppnaBordet` lämnar bara den färdiga bilden, så läget och planen (`Underlag`) behöver en väg ut. (2) `Bordsscen.dealer` har varken schemats rader eller adresserna till de bakade filerna. (3) Adressen till bordets 3D-fil. (4) Lagrets värd i webben och dess säkerhetshuvuden. (5) Dockans filer i lagret.

## 6. Delarna

| Del | Skriver i |
|---|---|
| `klippvalet` | `visning/klippvaljare/` (hela). `visning/scen3d/`: `typer.ts`, `dockspelare.ts`, `package.json`, `LAS-MIG.md`, `prov/dockspelare.test.ts`. `spel/blackjack/klient/package.json`, `prov/klick/package.json`, `package-lock.json` |
| `ordningen` | `spel/blackjack/kontrakt/onskan.ts`. `spel/blackjack/klient/`: `moment.ts`, `valj-rorelse.ts`, `vilosignal.ts`, `LAS-MIG.md`, `prov/{moment,valj-rorelse,vilosignal}.test.ts` |
| `provhanden` | `spel/blackjack/`: `spelbord/provhand.ts`, `package.json`, `LAS-MIG.md`, `prov/{dorr,provhand,ordningen}.test.ts`. `prov/klick/`: `dockmappen.ts`, `provsida.ts`, `kontrakt.ts`, `sida/{handen,lista,start,mall}.ts`, `LAS-MIG.md`, `provsida.test.ts`, `startat/bordet/handen.test.ts` |

`klippvalet` skriver först av allt beroendena, låsfilen och typerna i avsnitt 3. `ordningen` skriver först `onskan.ts` och signaturerna i `valj-rorelse.ts`, `provhanden` först `provhand.ts`. Tills filerna finns gäller signaturerna här.
