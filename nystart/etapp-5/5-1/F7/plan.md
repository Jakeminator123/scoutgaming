# F7: scenlistan och läsningen av valen

**Slutsats:** fyra läsningar i `innehall/scener/lagring.ts`, omkring 950 rader med prov (skattat), i två delar. Ingen databasfil, inga nya rättigheter och inget paket utifrån. Inget syns på en sida än. Bolagets val räknas ur dess tilldelade scener i en enda läsning, som både *Nytt spel* och spelets meny använder.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `innehall/scener/lagring.ts` | All SQL och de fyra läsningarna | 200 | A |
| `innehall/scener/ur-rad.ts` | Ren kod: rader till `Bordsscen`, och scener till bolagets val | 140 | A |
| `innehall/scener/format.ts` | Nya typer: `Scenval`, `Bolagsval`, `Placering`. De gamla ändras inte | 50 | A |
| `innehall/scener/prov/ur-rad.test.ts` | Omvandlingen, utan databas | 110 | A |
| `innehall/scener/{package.json,LAS-MIG.md}`, `granser.json`, `package-lock.json` | Dörren `./lagring` och raderna i avsnitt 5 | 40 | A |
| `prov/fixtur/{innehall,innehall.test,format.test}.ts`, `package.json`, `LAS-MIG.md` | Scenversionernas `placement` och en stol | 40 | B |
| `innehall/scener/prov/hjalp.ts` | Nya scenversioner, en filmdealer, tilldelningar, och poolen som rollen `webb` | 110 | B |
| `innehall/scener/prov/{publik-scen,scenval,bolagsval}.test.ts` | Proven i avsnitt 4 | 260 | B |

**Avgöranden**

1. **Riggens, måttens och kortplatsernas version läses ur `scene_versions.placement`,** med nycklarna `riggversion` (bara docka), `mattversion` och `platsversion`. Ingen annan kolumn som webben får läsa har dem. Andra nycklar där följer aldrig med ut.
2. **Stolen slås upp i `table_props`** (slaget stol, samma fil som scenens). Då vaktar databasen kopplingen. Finns ingen sådan rad blir stolen tom.
3. **Den som anropar säger hur en fil blir en adress,** genom argumentet `adress`. Värden för det publika lagret finns bara i ytans miljö, och på den egna datorn är det en lokal mapp. En fil i det privata lagret ger ingen adress.
4. **En scen som inte går att visa ger `null`.** Den går alltid genom `provaBordsscen`. En okänd version, ett rum eller en docka utan fil, en gammal scen utan sko och en sko i fel form ger alla `null`. En stillbild eller telefonbild som saknas blir bara ett tomt fält.
5. **`lasPublikScen` prövar varken tilldelning, granskning eller status.** Ett spel som redan använder scenen ska fortsätta, också när den är återkallad. Den som anropar har redan prövat spelaren.
6. **Senaste godkända version** är den högsta där dockans eller filmdealerns version är godkänd. En stillbild har ingen dealer att godkänna. Är den nyaste inte godkänd gäller den förra.
7. **Rättigheten är den sämsta** bland rörelserna i dockans schema eller klippen i filmdealerns version. Bortvalda räknas inte, eftersom de aldrig spelas. En stillbild är `cleared`. En docka eller film utan rader är `unclear`.
8. **Läsningen av valen tar bolagets id** och läser tilldelningarna själv. Då kan ingen yta glömma att en scen är återkallad, och spelets meny behöver ingen rätt hos bolaget: den tar `operatorId` ur spelets version. Id:t kommer aldrig ur webbläsaren.
9. **Bara en scen som går att visa ger val.** Den ska också vara aktiv, och gälla i sin senaste godkända version. En dealer med rättigheten `blocked` är inget val, för publiceringen nekar den ändå. Dess bakgrund och bord är kvar.
10. **En dealer visas en gång,** också när den finns i flera scener. Då gäller den scen bolaget fick först, så att förvalet inte hoppar när en ny scen läggs till. En scen utan dealer är ett eget val med scenens namn.
11. **`lasAllaScener` tar bara aktiva scener.** `lasScenval` svarar för alla id:n den får, också pensionerade, eftersom ett spel kan använda dem.

**Lämnas:** `lasScenunderlag` och `provaScen` (3a, 5a), all skrivning (3a), en färdig `adress` för det publika lagret och den lokala mappen (3a), adresser till rörelser, filmklipp, dockan för telefon och bordets 3D-fil (`Bordsscen` har inga sådana fält; PR 2, 3a och 4), bolagets val i `game_versions` (`032`), och regeln att film kräver samma bordsform (5.2 PR 6b och publiceringen; F7 ger formen på båda).

**Blir det över 1 500 rader:** flytta `lasAllaScener` med sitt prov till 3a.

## 2. Det ägaren kan se

Ingen sida ändras. Från repots rot visar proven vid namn vad ett bolag får välja:

```
node prov/databas/kor.ts innehall/scener
```

Det syns först i bolagets lista (5.3 PR 1), vid bordet (5.2 PR 3), i *Nytt spel* (5.3 PR 3a) och i spelets meny (5.2 PR 6b).

## 3. Dörrar

```ts
// @scout/innehall-scener/format, nytt
export type Dealerslag = Scendealer['slag'];
export type Rattighet = 'cleared' | 'unclear' | 'blocked';
/** Det scenversionen bär i kolumnen placement. riggversion finns bara när scenen har en docka. */
export type Placering = { readonly mattversion: string; readonly platsversion: string; readonly riggversion?: string };
export type Scenval = { readonly sceneId: string; readonly version: number; readonly namn: string; readonly slag: Dealerslag;
  readonly stillbild: string | null; readonly rattighet: Rattighet };
/** `id` är dealerns, eller scenens när den saknar dealer. `scener` är alla bolagets scener med dealern, `sceneId` först. */
export type Dealerval = { readonly id: string; readonly namn: string; readonly slag: Dealerslag; readonly bild: string | null;
  readonly rattighet: Rattighet; readonly sceneId: string; readonly version: number; readonly scener: readonly string[];
  readonly form: string; readonly forval: { readonly bakgrund: string; readonly bord: string } };
/** `bild` är telefonens bild om den finns. Den är null för färg och studio, som ritas ur `visning`. */
export type Bakgrundsval = { readonly id: string; readonly namn: string; readonly bild: string | null; readonly visning: Bakgrundsvisning };
/** `bild` är stillbilden ur den första scenen med bordet. */
export type Bordsval = { readonly bild: string | null; readonly bord: Bord };
export type Bolagsval = { readonly dealers: readonly Dealerval[]; readonly bakgrunder: readonly Bakgrundsval[];
  readonly bord: readonly Bordsval[] };

// @scout/innehall-scener/lagring. Bara för servern.
/** Adressen till en fil, eller null när den inte får visas. */
export type Filadress = (fil: { readonly store: 'repo' | 'blob' | 'public'; readonly path: string }) => string | null;
export function lasPublikScen(db: Las, sceneId: string, version: number, adress: Filadress): Promise<Bordsscen | null>;
export function lasScenval(db: Las, sceneIds: readonly string[], adress: Filadress): Promise<readonly Scenval[]>;
/** Alla aktiva scener. Bara för chefens sidor. */
export function lasAllaScener(db: Las, adress: Filadress): Promise<readonly Scenval[]>;
/** Dealers, bakgrunder och bord ur bolagets tilldelade scener. Ett okänt bolag ger tre tomma listor. */
export function lasBolagsval(db: Las, operatorId: string, adress: Filadress): Promise<Bolagsval>;
```

Listorna med scener ordnas efter namn, valen efter när bolaget fick scenen. Lika avgörs av id.

## 4. Prov

Inga fall flyttas: de gamla repona hade andra tabeller och listor med två källor. Omkring 20 är nya. Alla databasprov läser som rollen `webb`, i PGlite.

| Prov | Faller när |
|---|---|
| Fixturens två scener, båda versionerna, ger exakt väntad scen. Bakgrund 2 har ett eget tal i varje fält | Två fält har bytt plats |
| En stillbildsscen och en filmscen går att läsa, och tillbehören hamnar på rätt plats | Slaget eller en koppling är fel |
| Okänd version, fil på väg bort, privat fil utan adress, gammal scen utan sko, sko i annan form, tom `placement`: `null` | En trasig scen når bordet |
| Saknad stillbild, telefonbild och stol ger tomma fält, inte `null` för hela scenen | Ett bord släcks i onödan |
| Inget svar innehåller person, källa, licens, sökväg till underlag eller en extra nyckel ur `placement` | Något läcker till spelaren |
| `lasScenval` med tom lista ger tomt svar, och med ett id bara den scenen | Ett bolag ser andras scener |
| En nyare version som inte är godkänd ger den förra. Ingen godkänd: scenen är inte med. Provas för docka och film | En ofärdig dealer erbjuds |
| Rättigheten är den sämsta. Ett bortvalt klipp och ett klipp utanför scenens version ändrar inget | Fel märke, eller utkast läcker in |
| `lasAllaScener` ger båda scenerna, men inte en pensionerad. `lasScenval` ger den pensionerade | Listorna blandas ihop |
| Bolag A får bara scen 1:s val och Bolag B bara scen 2:s. Ett bolag utan tilldelning och ett okänt får inget | Ett bolag väljer ur en scen det inte har |
| En återkallad scen ger inga val. Finns bakgrunden också i en annan tilldelad scen är den kvar | Regel 3 bryts |
| Ett spel på den återkallade scenen läser fortfarande sin scen | Ett pågående spel släcks |
| Samma dealer i två scener blir ett val, med den första scenens förval. Samma bakgrund och bord likaså | Dubbletter, eller förval som hoppar |
| Varje förval finns i listorna. En scen som inte går att visa ger inga val, och en spärrad dealer är inget val | Bolaget väljer något som nekas |
| Fixturen: stolen går genom formatet, och `placement` har måttens och platsernas versioner | Fixturens scener går inte att visa |

## 5. Beroenden och `granser.json`

Inget nytt paket utifrån. `@scout/innehall-scener` får `@scout/grund-databas`, och för proven `@scout/prov-databas` och `@scout/prov-fixtur`. Mappens prov körs därmed av `prov/databas/kor.ts`. I `@scout/prov-fixtur` flyttas `@scout/innehall-bord` till vanliga beroenden, så att versionerna läses ur `matt.ts` och `platser.ts` och följer med vid nästa intag.

| `granser.json` | Rad |
|---|---|
| `publish.operator_scenes`, `lasare` | `"innehall/scener/lagring.ts"`. Så står raden i etapp 4:s `plan-5.md`, avsnitt 6 |
| Stryks ur `vantar` | `innehall/scener/lagring.ts` |

**Till ledaren**

- **Dörrarna har ett argument mer än i `dorrar-5.md`:** `adress`. Läsningen av valen heter `lasBolagsval`. Det besvarar två rader i avsnitt 5 där. F7 ändrar inte dokumentet.
- **Publiceringens dörr (steg 5 del D)** ska godta minst det som `lasBolagsval` erbjuder: aktiv scen, inte återkallad, senaste godkända version.
- **3a** måste skriva `placement` och lägga en rad i `table_props` för stolen. Utan `placement` går scenen inte att visa.
- **Rum och dockor måste ligga i det publika lagret** innan de syns på webben. Fixturens ligger i det privata, så proven har en egen `adress`.
- **Krockar:** `granser.json`, `package-lock.json` och `prov/fixtur` ändras också av andra led. Behåll bådas rader.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| A: `lagringen` | `innehall/scener` utom de fyra filerna i B, `granser.json`, `package-lock.json` | Inget. Skriver **först av allt** typerna i `format.ts`, de fyra signaturerna i `lagring.ts`, `package.json` och låsfilen, också B:s rad |
| B: `fixturen-och-proven` | `prov/fixtur`, och i `innehall/scener/prov` filerna `hjalp.ts`, `publik-scen.test.ts`, `scenval.test.ts`, `bolagsval.test.ts` | Skriver fixturen först. Läser sedan dörren som A har skrivit |
