# F5: figurmodellen ur games

**Slutsats:** ett nytt paket, `innehall/rigg`, i tre delar. Omkring 950 nya rader med prov (skattat), omkring 200 rader flyttade prov (skattat) och 1 900 rader speglad kod (räknat på `4819a13`). Speglingen görs helt av ett kommando. Metoden är provad i en tillfällig kopia.

| Prövat i förväg | Utfall |
|---|---|
| Games kod mot repots typregler | 602 fel. Alla utom ett kommer av att vi kräver `!` vid läsning ur en lista |
| `!` insatt av ett skript där typkontrollen klagar | Omkring 670 sätts in på 5 s. Ett tjugotal ställen behöver en egen regel |
| Alla kommentarer bort | Personnamnen försvinner, utom en text i `doll.ts` och ett variabelnamn i `figure-model.ts` |
| Games kod oförändrad med provdockan ur `prov/klick` | Går i lägena docka och person: 16 poser på 0,1 s, alla tal ändliga |

`!` och kommentarer finns inte när Node kör koden. Därför är beteendet detsamma, utom där en regel ändrar något, och det prövar facit nedan.

## 1. Innehåll

| Fil i `innehall/rigg/` | Gör | Rader | Del |
|---|---|---:|---|
| `package.json`, `LAS-MIG.md` | Dörrarna, och hur nästa intag görs | 70 | A |
| `format.ts` | Typer för ledlista, mimik och handprofiler, och de tre JSON-filerna med typ | 40 | A |
| `kontroll.ts` | Släpper ut kontrollen av leder och hudvikter ur `glb.ts` | 5 | A |
| `figur/index.ts` | Dörren `./figur` | 20 | A |
| `figur/bordet.ts` | Ersätter games två kopior av måtten (`space.ts`, `table-live.ts`). Samma namn som där, men talen kommer ur `@scout/innehall-bord`. Två tal är riggens egna: axlarnas mitt och sitsens höjd | 70 | A |
| `ta-in.ts`, `regler.ts` | Kommandot. Listan över filer och de ändringar som inte är `!` | 330 | B |
| `leder.json`, `mimik.json`, `handprofiler.json`, `glb.ts` | Speglade. `glb.ts` läser bara ledlistan och ligger utanför `figur/`, så att `./kontroll` når webbläsaren | 280 | B |
| `figur/{figure-model,doll,hand-rule,hand-pose,armbage,korttumboj,fingertopp,armbagslyft,bordskontakt,fingergrepp,individuell,handmatt,sarg,hand,rigg,hojd,spar}.ts` | Speglade, samma filnamn, i en mapp. `hojd` och `spar` är två små filer som de sexton läser | 1 700 | B |
| `figur/kvitto.ts` | Källans commit, och avtryck av varje fil före och efter | 30 | B |
| `prov/` | Avsnitt 4 | 600 | B, C |

**Så arbetar `ta-in.ts`.** Det kör aldrig games kod, bara läser den.

1. Tar bort alla kommentarer med TypeScripts egen läsare, och skriver ett eget huvud: varifrån filen kommer, vad den gör, och att den inte ändras för hand. Förklaringarna finns kvar i games.
2. Skriver om importerna och kör reglerna. Varje regel ska träffa så många gånger som den säger, annars stannar kommandot och nämner regeln. En regel bär aldrig ett personnamn: den pekar ut stället med koden runt om.
3. Sätter in `!` där typkontrollen kräver det, tills inget fel är kvar. Blir något kvar skrivs inget.
4. Visar vad som skiljer. Med `--skriv` skrivs filerna och kvittot. Nya ord i namn och texter visas på skärmen, så att granskaren läser dem. De står aldrig i kvittot.

**Reglerna vid det här intaget:** `about`-texterna i `doll.ts` stryks (inget läser dem). Personlistan och `persondocka` stryks (listan är tom i games). Variabeln i `figure-model.ts` får namnet `aldreExport`. `import * as T` blir namngivna importer, `new Array(n)` blir `Array.from`, frågan efter `document` går genom `globalThis` och två oanvända importer stryks. Lint eller typer kräver de fyra sista. Fältnamn som läses ur 3D-filen ändras aldrig.

**Lämnas med flit**

| Vad | Till |
|---|---|
| Bakningen, dockans två lägen, hand mot filt mellan rutorna, prov på den riktiga dockan | F10 |
| Spårets format i `innehall/rorelser` | F13. Till dess bär `figur/spar.ts` typen |
| `lagring.ts` | 5a |
| De två filmade förlagornas egna kroppsmått. Koden läser bara medelvärdet, så bara det följer med | Tas aldrig in |

**Blir det nya över 1 500 rader:** mimik och handprofiler i `format.ts` flyttas till F10.

## 2. Det ägaren kan se

Inget på en sida. På den egna datorn:

```
node verktyg/prov.ts innehall/rigg
node innehall/rigg/ta-in.ts <mapp med games> --fran 4819a13
```

Det andra kommandot ska svara *Inget skiljer.* När games har ändrats nämner det filerna. Dockan syns i PR 2.

## 3. Dörrar

```ts
// @scout/innehall-rigg/format och /kontroll får nå webbläsaren
export type Ledlista = { version: number; leder: readonly string[]; hals: readonly string[];
  hand: { handled: number; fingrar: readonly string[]; styrleder: readonly number[]; spets: string } };
export type Mimiklista = { gemensam: readonly string[]; personextra: readonly string[];
  blickprov: { namn: string; tider: readonly number[]; ner: readonly number[]; upp: readonly number[]; blink: readonly number[] } }; // och filens övriga kurvor
export type Handprofil = { langd: number; handrygg: number; bredd: number; tjocklek: number; fingerbredd: number };
export const LEDLISTA: Ledlista; export const MIMIK: Mimiklista;
export const HANDPROFILER: { version: number; referensMm: number; profiler: Readonly<Record<string, Handprofil>> };
export function kontrolleraLeder(data: Uint8Array): { antal: number; prefix: boolean; /* och dokumentet */ };
export function kontrolleraHud(data: Uint8Array): { leder: number; ytor: number; former: number; exporterbar: boolean };

// @scout/innehall-rigg/figur når aldrig spelarens webb eller bordets klient
export function forScen(data: Uint8Array, utanTexturer?: boolean): ArrayBuffer;
export function loadFigure(url: string | ArrayBuffer, val?: { person?: boolean; provLangdCm?: number | 'fil'; doll?: string;
  arm?: number; twistBones?: boolean; upright?: boolean }): Promise<Figure>;
export function poseOfFrame(ruta: Spar['frames'][number], hoft: number[]): FigurePose;
export function lyftkurva(rutor: readonly { L: { p: number[][] } }[], fps: number): number[];
export function dealerlage(kurva: readonly number[], ruta: number, plattformCm: number):
  { anpassning: 'individuell'; roll: 'staende-dealer'; plattformCm: number; vansterLyftCm: number };
export function fotstod(cm: number | null): number;
export function planeraSarg(figur: Figure, bild: (n: number) => { f: Spar['frames'][number]; spar: Spar },
  lyft: readonly number[], fps: number, stod: number): [number, number][];
export type { Figure, FigurePose, Riggroll, Spar };
```

`figur/bordet.ts` är intern: `CARD`, `LIVE`, `LIVE_CAMERA`, `liveShoeCard()`, `Vec3` och de sju vektorfunktionerna, bara med de fält de speglade filerna läser. `ta-in.ts` och `bordet.ts` står inte i `exports`.

## 4. Prov

**Flyttade: 19 fall** (`prov/{armbagslyft,bordskontakt,handmatt,anpassning,standard,glb}.test.ts`)

| Ur games `tester/` | Fall med | Lämnas |
|---|---:|---|
| `armbagslyft` | 2 av 4 | Filmer och en persons docka |
| `bordskontakt` | 4 av 7 | Spår och personers dockor |
| `handmatt` | 5 av 6 | Kameran, som finns i `innehall/bord` |
| `anpassning` | 4 av 8 | Spår och personers dockor |
| `dealerstandard` | 2 av 3 | Kameran. Raderna om personers id stryks |
| `bank`, bara om `glb.ts` | 2 av 7 | Resten är spel. Hudvikterna prövas på provdockan i stället för på en hemlig fil |

**Nya**

| Prov | Så kan det falla |
|---|---|
| **Facit:** åtta poser i två lägen (docka, och person med anpassning) på provdockan, tolv leders platser inom 0,01 mm från games egen kod | En regel, `bordet.ts` eller ett bordsmått ändrar en pose |
| Benens längd är oförändrad och handleden når sitt mål. Samma pose efter ett hopp i tiden | Läget från rutan före följer med |
| Avtrycken i kvittot stämmer, och `figur/` har inga andra filer än kvittots, `bordet.ts`, `index.ts` och kvittot | Någon har ändrat en speglad fil för hand |
| Intaget: kommentarer försvinner också bredvid mallar och reguljära uttryck. En regel som inte träffar stoppar. En ny import stoppar. Inget skrivs utan `--skriv` eller efter ett fel. Två körningar ger samma svar | Ett namn i en kommentar kommer in, eller en halv spegling skrivs |
| En fil utan regler är samma kod före och efter, när typer och mellanslag är borttagna | Intaget ändrar beteendet |

Facit skrivs av `node innehall/rigg/prov/gor-facit.ts <mapp med games>`. Det kör games kod i en tillfällig kopia som bara får läsa sig själv, med samma skydd som i `innehall/bord/ta-in.ts`, och jämför också riggens två egna tal. Det ligger i `prov/`, eftersom bara prov får läsa provdockan. Byggaren ändrar axlarnas mitt med 1 mm, ser facit falla och skriver det i kvittot.

`fingerHud()` går inte att pröva på provdockan: koden kan inte mäta alla tio fingertoppar på den (prövat). Det görs på den riktiga dockan i F10.

## 5. Beroenden och `granser.json`

`innehall/rigg/package.json`: `@scout/innehall-bord` och `three` 0.180.0. För utveckling `@scout/prov-klick`, `@types/three` 0.180.0 och `typescript` 7.0.2. Allt utom det egna paketet finns i låsfilen. I `package-lock.json` tillkommer bara det nya paketets rader.

I `granser.json` stryks tre rader ur `vantar`, inget annat: `"innehall/rigg/format.ts"`, `"innehall/rigg/kontroll.ts"` och `"innehall/rigg/prov"`.

**Till ledaren**

- Vid nästa frysning körs `innehall/bord/ta-in.ts` först, sedan `innehall/rigg/ta-in.ts --skriv` och sist `gor-facit.ts`.
- `ta-in.ts` använder TypeScripts läsare `typescript/unstable/*`. Den kan ändras när TypeScript höjs. Då behöver kommandot ses över, men ingen kod som körs för en spelare.
- `figure-model.ts` är 99 kB med kommentarer. Gränsen för kod i `innehall/` är 100 kB. Utan kommentarer finns det gott om plats.
- F13:s format för spår ska ha samma fält som `figur/spar.ts`. Då kan F10 byta till det utan ändrad kod.
- **Obesvarat:** får mått från de två filmade förlagorna användas i en publik produkt? Frågan ställdes i sidoprovets kontroll (avsnitt 3, punkt 1), och jag har inte hittat något svar. F5 bygger på ägarens svar att dockan kommer ur games (målbilden), men det svaret nämner inte rätten. Avgör det före merge.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| A: paketet och måtten | `package.json`, `LAS-MIG.md`, `format.ts`, `kontroll.ts`, `figur/{index,bordet}.ts`, `granser.json`, `package-lock.json` | Inget. Skriver **först av allt** `package.json`, `figur/bordet.ts` och `figur/index.ts` |
| B: intaget och speglingen | `ta-in.ts`, `regler.ts`, de tre JSON-filerna, `glb.ts`, övriga filer i `figur/`, `prov/{ta-in,spegel}.test.ts` | A:s första steg. Speglar tidigt, så att C kan köra |
| C: proven | Övriga filer i `prov/` | A:s första steg. Skriver mot games i en tillfällig kopia utanför repot tills B har speglat |

A:s typkontroll blir hel först när B har speglat. Hopsättningen kör ledarens namnlista mot hela ändringen, och kravet är noll träffar.
