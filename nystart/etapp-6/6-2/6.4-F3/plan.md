# 6.4-F3: dealerworkerns skal

**Slutsats:** omkring 1 430 rader med prov (skattat), i fyra delar. Programmet som hämtar jobb ur kön, ger varje jobb en egen mapp och tömmer den. Inget yttre beroende, ingen databasfil och inget riktigt jobb.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `grund/jobb/mappar.ts`, `index.ts` | Raderna i `studio.job_workdirs`: öppna, svara, läsa de öppna | 60 | A |
| `grund/databas/rollkrav.ts`, `index.ts` | `kravRoll` och `databasensTid` | 40 | A |
| `tjanster/dealerworker/package.json`, `typer.ts` | Beroenden, och typerna i avsnitt 3 | 85 | A |
| `prov/hjalp.ts` | Fixturen, ett köat jobb genom `koa`, läsning av facit | 50 | A |
| `LAS-MIG.md` i dealerworkern, raderna i `grund/jobb` och `grund/databas` | Start, miljö, regler, hur en jobbkod läggs till | 75 | A |
| `miljo.ts` | De tre variablerna, ur värdet som skickas in | 45 | B |
| `logg.ts` | En rad JSON per händelse, bara fält och koder ur en lista | 55 | B |
| `mapp.ts` | Mappens id, spärren mot två processer, en mapp per jobb, tömning som läses tillbaka | 130 | B |
| `felkod.ts` | Ett fel blir en `Felkod` och ett ja eller nej till omtag | 35 | C |
| `forsok.ts` | Ett försök: livstecken, tidsgräns, avbrott, `klart` eller `vanta`, tömning | 150 | C |
| `slinga.ts` | Hämta, vila, vänta efter fel, stopp | 95 | C |
| `program.ts`, `start.ts`, `jobb/index.ts` | Startordningen, signalerna, den tomma listan över jobbkoder | 110 | D |
| `prov/pahittad.ts` | Samma program med en påhittad jobbkod. Används av proven och av titten i avsnitt 2 | 35 | D |
| `prov/klick/startprogram/dealerworker.ts`, `start.ts`, `databasen.ts`, `typer.ts`, `LAS-MIG.md`, `prov/databas/starta.ts` | Dealerworkern i startprogrammet | 105 | D |
| Proven i avsnitt 4 | | 360 | A till D |

**Lämnas**

| Vad | Till |
|---|---|
| Container, `farRullasUt`, molnets fillager, stoppgränsen hos tjänsten | 6.4-F4, 5.1 F11 |
| `steg.ts` (underprocess) och mappens sökväg till en sådan | 6.5-F1 |
| Städningen i vila | 6.3-F4 |
| Flaggan `--typer` | 6.4-3, den första som behöver den |
| Riktiga jobbkoder, lås på person och dealer | 6.3-2 och framåt |

**Över 1 500 rader:** titten i avsnitt 2 och dess rad i `LAS-MIG.md` flyttas till 6.4-F4.

## 2. Det ägaren kan se

Inget på en sida. `node prov/klick/start.ts` startar dealerworkern tillsammans med webben, och programmet faller om den inte kommer igång. Den har inga jobbkoder än och vilar.

Ett påhittat jobb, från repots rot:

```
node prov/klick/startprogram/dealerworker.ts
```

Kommandot startar provdatabasen och dealerworkern med `prov/pahittad.ts`, köar ett jobb med `koa` och visar loggen: `startad`, `jobb_hamtat`, `mapp_oppnad`, `jobb_klart`, `mapp_tom`, `stoppad`. Sedan stängs allt. Webben byggs inte.

## 3. Dörrar

```ts
// @scout/grund-jobb (ny fil, egen commit före resten)
oppnaMapp(db: Las, hamtat: Hamtat, nu: Date): Promise<void>            // forlorat om jobbet inte är arbetarens
svaraTom(db: Las, { jobbId, arbetare, nu }): Promise<void>             // cleared_at = greatest(opened_at, nu), bara på en öppen rad
lasOppnaMappar(db: Las, arbetare: string): Promise<readonly string[]>  // jobbens id:n

// @scout/grund-databas
kravRoll(fragare: Fragare, roll: Roll): Promise<void>                  // Lagringsfel 'fel_roll', 503 (ny Lagringskod)
databasensTid(fragare: Fragare): Promise<Date>

// tjanster/dealerworker/typer.ts. exports är fortfarande tom
type Jobbkod = (val: {
  hamtat: Hamtat; db: Databaspool; privat: PrivatLager; mapp: Jobbmapp; avbryt: AbortSignal;
  framsteg(nytt: Framsteg): void;                                      // skickas med nästa livstecken
}) => Promise<Resultat>;
type Resultat =
  | { lage: 'klart'; las?(tx: Tx): Promise<void>; spara?(tx: Tx): Promise<void> }
  | { lage: 'vanta'; till: Date };
type Jobbkoder = Readonly<Partial<Record<Jobbtyp, Jobbkod>>>;
type Jobbmapp = { plats(namn: string): Promise<string> };              // skapar mapparna ovanför filen
class Jobbstopp extends Error { constructor(kod: Felkod, val?: { omtag?: boolean }) }
type Mappar = {
  arbetare: string;
  oppna(jobbId: string): Promise<Jobbmapp>;                            // alltid tom, annars Jobbstopp 'lagring' med omtag
  tom(jobbId: string): Promise<boolean>;                               // sant först när mappen är läst och borta
  kvar(): Promise<readonly string[]>;
  slapp(): Promise<void>;
};
type Logg = (handelse: Handelse, falt?: { jobb?: string; typ?: Jobbtyp; forsok?: number; lage?: Jobblage; kod?: Loggkod; antal?: number }) => void;

oppnaMappar(rot: string): Promise<Mappar>                              // mapp.ts
lasMiljo(miljo: NodeJS.ProcessEnv): { databas: string; mapp: string; filmapp: string }   // miljo.ts
skapaLogg(skriv: (rad: string) => void, nu?: () => Date): Logg         // logg.ts
skapaSlinga({ db, jobbkoder, mappar, privat, logg, nu?, tider? }): { kor(): Promise<void>; stoppa(skal: 'stopp' | 'krasch'): Promise<void> }
korDealerworker({ jobbkoder, miljo }): Promise<0 | 1>                  // program.ts
```

| Variabel | Bär |
|---|---|
| `DEALERWORKER_DATABAS_URL` | Adressen för rollen `dealerworker` |
| `DEALERWORKER_MAPP` | Mappen för jobbens filer. Full sökväg, utanför repot |
| `DEALERWORKER_FILMAPP` | Mappen för den lokala filklienten. Får inte ligga i mappen ovan, och inte tvärtom |

**Avgöranden**

1. **Arbetarens namn hör till mappen, inte till processen.** Första starten skriver ett slumpat id i filen `arbetare` i `DEALERWORKER_MAPP`, och namnet är `dator-<id>`. Annars kan ingen ny process svara för den gamlas rader. Datorns namn används inte, för det kan bära ett personnamn.
2. **Bara en process per mapp.** Ett namngivet rör (Windows) eller en abstrakt adress (Linux) med mappens id. Systemet släpper den när processen dör, så ingen gammal låsfil kan stoppa en start. Provat på Windows: den andra får `EADDRINUSE`. Går abstrakta adresser inte i Node på Linux används en adress på den egna datorn, och kvittot säger det.
3. **Mappen är `jobb/<jobbets id>`.** Bara poster med ett uuid som namn raderas. Ligger något annat i `jobb/` vägrar programmet starta: då pekar variabeln fel. En länk följs aldrig.
4. **`plats` har en lista över det som får stå:** delar av `a-z`, `A-Z`, `0-9`, punkt, streck och understreck med `/` emellan. `..`, `\`, `:`, en full sökväg, ett namn som slutar med punkt och Windows reserverade namn nekas. Den verkliga sökvägen till mappen ovanför filen prövas också, så att en länk inte leder ut.
5. **Ordningen per jobb:** raden öppnas, mappen skapas, koden körs, `transaktion(las, klart, spara)`, mappen töms, raden svaras. Går mappen inte att tömma står raden öppen, `mapp_kvar` loggas och varje vila försöker igen.
6. **Start:** miljö, `kravRoll`, `kravSchema([1, 61])`, klockan, spärren, tömning av allt som blev kvar, svar för varje öppen rad vars mapp är borta. Sedan det första `hamta`. Klockan får skilja högst 60 s från databasens: leasen är 300 s och `nu` kommer från datorn.
7. **Slut på ett försök**

| Händelse | Kön får |
|---|---|
| Stopp (Ctrl+C, `SIGTERM`, bruten kanal) | `vanta` till nu: försöket räknas inte. Nekas det för att jobbet är betalt: `misslyckat`, `stoppad`, utan omtag |
| Ett fel som ingen fångade i processen | `misslyckat`, `okant`, med omtag. Försöket räknas, annars snurrar en krasch för alltid. Slutkod 1 |
| `avbryt` ur livstecknet, eller `avbrutet` ur `klart` | `avbrutet`, i en ny transaktion |
| `forlorat` | Inget. Mappen töms ändå |
| Tidsgränsen · tre livstecken i rad utan svar | `tidsgrans` · `databas`, med omtag |
| `Jobbstopp` · fel ur databasen · fel ur fillagret · allt annat | Dess egen kod · `databas` och `lagring` med omtag · `okant` utan |

8. **En kod som inte slutar när den ombeds får 20 s.** Sedan avslutas processen med slutkod 1 utan att tömma eller svara, och nästa start gör det. En mapp som någon skriver i får aldrig räknas som tom.
9. **Tider:** livstecken var 30:e s, vila 2 till 15 s, efter fel upp till 5 min. Proven skickar in korta. Utan jobbkoder frågas kön aldrig.
10. **Loggen tar inte emot ett fel,** bara fälten i typen, och prövar dem när den kör. `jobb` är ett uuid och koderna finns i en lista. Allt annat blir `okant`.

## 4. Prov

**Ur den gamla koden, omskrivna: 10 fall** av 26 i `worker.test.mjs` (16), `shutdown-budget` (5) och `shutdown-and-storage` (5, varav ett provar poolen som redan finns). Med: egen mapp per jobb, avbrott och förlorat jobb, krasch, tre livstecken, fel och tidsgräns, kort och långt jobb vid stopp, vila och väntan efter fel, miljön, loggens fält, stopp mitt i `hamta`. Resten hör till journalen, HTTP, containern och gamla jobbtyper.

| Fil | Nya fall | Del |
|---|---|---|
| `grund/jobb/prov/mappar.test.ts` | Öppna, svara, öppna igen. Fel arbetare nekas. En klocka som går efter bryter inte spärren. Två jobb ger två rader | A |
| `grund/databas/prov/rollkrav.test.ts` (riktig PostgreSQL) | `studio`, `migrator` och en roll bytt med `SET ROLE` nekas. `fel.test.ts` får en rad | A |
| `prov/miljo.test.ts`, `prov/logg.test.ts` | Felet nämner variabeln, aldrig värdet. Ett namn eller en adress i varje fält når inte raden | B |
| `prov/mapp.test.ts` | `..`, full sökväg, `C:x`, `\`, `a:b`, en länk ut. En låst fil ger inget svar. Samma id efter omstart. Två processer. Främmande fil i `jobb/` rörs inte | B |
| `prov/forsok.test.ts`, `prov/slinga.test.ts` (PGlite, rollen `dealerworker`) | Tabellen i avgörande 7, en rad i taget, med mappen läst från disken och raden ur databasen. **Ett fel med fri text når varken loggen eller `last_error`.** `spara` som faller lämnar inget halvt. En fil genom den lokala filklienten | C |
| `prov/program.test.ts` (egen process, riktig PostgreSQL) | **Dödad mitt i jobbet:** mappen och raden är kvar, nästa start tömmer och svarar före sitt första `hamta`. Snällt stopp: jobbet köat med samma antal försök, mappen borta, slutkod 0. Fel roll och saknad variabel: slutkod 1, och utdatan bär inget värde | D |
| `prov/klick/startprogram/dealerworker.test.ts`, `databasen.test.ts`, `prov/databas/starta.test.ts` | Miljön ärver inget. Beskedet har tre adresser med rätt roll | D |

Varje spärr bryts en gång med flit i en tillfällig kopia, och kvittot säger vilket prov som föll.

## 5. Beroenden och delade filer

Inget yttre beroende.

| Delad fil | Ändring |
|---|---|
| `granser.json` | `"grund/jobb/mappar.ts"` i `aldrig_i_webblasaren`, sist i styckets rader för `grund/jobb`. Inget annat: dealerworkern får redan läsa `grund/databas`, `grund/filer` och `grund/jobb` |
| `tjanster/dealerworker/package.json` | `@scout/grund-databas`, `@scout/grund-filer`, `@scout/grund-jobb`. För prov `@scout/prov-databas` och `@scout/prov-fixtur` |
| `prov/klick/package.json` | `@scout/grund-jobb`, för `koa` i titten. Aldrig `@scout/prov-databas` |
| `package-lock.json` | Bara de raderna |
| `prov/databas/starta.ts` och dess prov | Beskedet får `dealerworker` |
| `prov/klick/start.ts` | En import, starten sist efter webben, `slut` med i listan. Inget i flaggorna |

**Till ledaren**

- **`latt-bord.test.ts` byter körare.** Paketet får `@scout/prov-databas`, och då kör `prov/databas/kor.ts` alla dess prov, i CI jobbet `databas`.
- **Skillnad mot plan-6-2:** `grund/jobb` får tre dörrar till, och `grund/databas` en ny felkod.
- **Till 6.4-F4:** arbetarens namn ligger på disken. En container som tappar sin disk får ett nytt namn, och den gamlas öppna rader får aldrig ett svar, så en radering hade väntat för alltid. Mappen behöver en egen disk, eller så måste containern svara på ett annat sätt. Tjänstens stoppgräns måste vara längre än 20 s med marginal.
- **Till 6.4-F5:** ett stopp avbryter också ett betalt jobb. Ett skickat köp behöver en egen regel innan den första betalda typen finns.
- **Till 6.3-2:** en dator som är avstängd svarar först när den startas. En rad kan också stå öppen en stund efter att jobbet är klart.
- Efter en död process väntar jobbet på leasen, högst 5 minuter, innan det hämtas igen.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| A: `stommen` | `grund/jobb`, `grund/databas`, dealerworkerns `package.json`, `typer.ts`, `LAS-MIG.md` och `prov/hjalp.ts`, `granser.json`, `package-lock.json`, `prov/klick/package.json` | Inget. Skriver **`package.json`, länkarna, `typer.ts` och `mappar.ts` först av allt** |
| B: `mappen` | `miljo.ts`, `logg.ts`, `mapp.ts` och deras prov | Läser A:s `typer.ts` |
| C: `slingan` | `felkod.ts`, `forsok.ts`, `slinga.ts` och deras prov | Läser A:s filer. Provar mot typerna `Mappar` och `Logg` tills B:s filer finns, sedan mot dem |
| D: `programmet` | `program.ts`, `start.ts`, `jobb/index.ts`, `prov/pahittad.ts`, `prov/program.test.ts`, `prov/klick` utom `package.json`, `prov/databas/starta.ts` och dess prov | Läser A:s filer och signaturerna i avsnitt 3. Processproven körs när B och C är på plats |

**Commit:** först `grund/jobb` med raden i `granser.json`, sedan resten.
