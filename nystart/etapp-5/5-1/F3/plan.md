# Plan 5.1 F3: `prov/klick` med provsidan och provdockan

**Slutsats:** ett nytt paket, `@scout/prov-klick`, i tre delar. Efter det finns en sida på den egna datorn där en docka av klossar rör sig vid ett enkelt bord, och ett prov som öppnar sidan i Chrome. PR 1, 2, F5 och F10 bygger vidare på det. Omkring 1 350 rader med prov (skattat).

## 1. Innehåll

| Fil i `prov/klick/` | Gör | Del | Rader (skattat) |
|---|---|---|---:|
| `package.json`, `LAS-MIG.md` | Paketet, dörren `./provdocka` och hur man startar | A | 60 |
| `kontrakt.ts` | Typerna mellan sidan, scenerna och webbläsarproven | A | 40 |
| `provdocka/typer.ts`, `index.ts` | Dörrens typer, och dörren | A | 50 |
| `provdocka/skelett.ts` | Lederna i en lista: standardens 45 och halsen, plus nyckelben, två ryggleder, `eye.L`, `eye.R` och underarmarnas fyra vridleder | A | 100 |
| `provdocka/spar.ts` | Tre provspår, räknade ur ledvridningar, så att spåret och dockans animation har samma facit | A | 170 |
| `provdocka/glb.ts` | Skriver en GLB i minnet: nät, hud, ansiktsformer, animationer | A | 130 |
| `provdocka/docka.ts`, `bord.ts` | Klossdockan och bordet som GLB | A | 150 |
| `provdocka/provdocka.test.ts` | Se avsnitt 4 | A | 150 |
| `provsida.ts` | Kommandot och servern. Bara fasta adresser, ingen fil läses ur en adress | B | 130 |
| `sida/lista.ts`, `sida/mall.ts` | Scenerna med sina val, och sidans HTML | B | 90 |
| `sida/start.ts`, `sida/provdockan.ts` | Koden i webbläsaren: startar vald scen, ritar dockan och bordet med three | B | 150 |
| `provsida.test.ts` | Se avsnitt 4 | B | 90 |
| `webblasare.ts` | Startar datorns Chrome med mjukvarugrafik, samlar fel ur konsolen, stänger allt | C | 60 |
| `startat/provsida.test.ts` | Webbläsarproven | C | 110 |
| `verktyg/prov.ts`, `prov.test.ts`, en rad i `verktyg/LAS-MIG.md` | Hoppar över `prov/klick/startat` när ingen mapp anges, och säger det | C | 60 |

**Avvikelser från förplanen**

- **Bara `prov/klick/startat/` hoppas över, inte hela paketet.** Provdockans och serverns prov behöver ingen webbläsare och körs då alltid, också i CI. Det är strängare än förplanen.
- **Kommandot heter `provsida.ts`.** `start.ts` tillhör 5.0 PR 2b och `demo.ts` tillhör 5.2 PR 2b.
- **Måtten är egna och runda.** Den riktiga dockans mått skrivs inte av, eftersom rättigheten till dem är oklar.

**Lämnas:** bordets riktiga form, filt, bakgrund och en lokal mapp för 3D-filer (PR 1). Paus, stega och Dator, Telefon, Enkel (PR 2). Spårens riktiga format och bakningen (F10). Riktiga mått (F9). Filmtestet (PR 4). CI-jobbet (F12). Webb, databas och tjänster (5.0 PR 2b, 5.0 PR 4, 5.2 PR 1).

**Blir det över 1 500 rader:** `bord.ts` flyttar till PR 1 först. Sidan ritar då bordet som en platt låda.

## 2. Det ägaren kan se

`node prov/klick/provsida.ts` från repots rot, sedan `http://localhost:4410`. Med `--telefon` skrivs också adressen för en telefon i samma nät. Är porten upptagen tas nästa, till och med 4419, och rätt adress skrivs ut. Stäng med Ctrl+C.

- En docka av klossar bakom ett enkelt bord, i bläck och lime. Det är inte den riktiga dealern, och sidan säger det: *Det här är en provdocka. Den riktiga dealern kommer senare.*
- Ett val, **Rörelse**: *Vila*, *Ge ett kort*, *Handen för lågt*. Valet ligger i adressen (`?scen=provdockan&rorelse=ge-kort`). Ett okänt värde ger förvalet och en rad som säger det.
- Går 3D inte att starta står felet i klartext på sidan. Allt ryms på 390 punkter.

## 3. Dörrar

```ts
// @scout/prov-klick/provdocka. Ren kod för Node och webbläsaren, utan three. Meter.
// Filten är y = 0, +x är dealerns vänstra sida och +z är mot spelarna.
export type Punkt = readonly [x: number, y: number, z: number];
export type Vridning = readonly [x: number, y: number, z: number, w: number];
export type Provled = { namn: string; foralder: number; plats: Punkt };       // roten har -1, föräldern står alltid före
export type Provhand = { axel: Punkt; armbage: Punkt; handled: Punkt;
  punkter: readonly Punkt[] };                                                // 21: handleden, sedan fyra per finger från tummen
export type Provruta = { hoger: Provhand; vanster: Provhand; huvud: Punkt; blick: Punkt;
  kort: { mitt: Punkt; langs: Punkt; normal: Punkt } | null;
  vridningar: Readonly<Record<string, Vridning>> };                           // facit för bakningen, per led
export type SparId = 'vila' | 'ge-kort' | 'lag-hand';
export type Provspar = { id: SparId; bilderPerSekund: 30; fran: 'vila'; till: 'vila';
  slapp: number | null; hoft: Punkt; rutor: readonly Provruta[] };
export const PROVLEDER: readonly Provled[];
export const PROVSPAR: Readonly<Record<SparId, Provspar>>;
export function provdocka(): Uint8Array<ArrayBuffer>;                         // GLB med hud, fem ansiktsformer och tre animationer
export function provbord(): Uint8Array<ArrayBuffer>;                          // GLB med materialen "filt" och "kant"

// prov/klick/kontrakt.ts, inne i paketet
export type Provval = { id: string; namn: string; svar: readonly { id: string; namn: string }[] };  // det första är förvalet
export type Provscenrad = { id: string; namn: string; text: string; val: readonly Provval[] };
export type Provsida = { rutor: number; stall(ruta: number): void;            // stannar på en ruta och ritar om
  punkt(led: string): Punkt;                                                  // ledens plats, med GLB-filens lednamn
  farg(x: number, y: number): readonly [number, number, number];              // 0 till 1 från övre vänstra hörnet
  stang(): void };
export type StartaScen = (yta: unknown, val: Readonly<Record<string, string>>) => Promise<Provsida>;
// Sidan lägger { klar: Promise<Provsida> } på globalThis.provsida, och data-lage="laddar" | "klar" | "fel" på body.

// prov/klick/provsida.ts och webblasare.ts, inne i paketet
export function startaProvsida(val?: { telefon?: boolean }): Promise<{ adress: string; stang(): Promise<void> }>;
export function oppnaSida(adress: string, val?: { bredd?: number; hojd?: number }):
  Promise<{ sida: Page; fel: readonly string[]; stang(): Promise<void> }>;
```

En ny scen i PR 1 blir en rad i `sida/lista.ts`, en rad i `sida/start.ts` och en egen fil.

## 4. Prov

**Flyttas ur de gamla repona: 0 fall.** Proven av dockan, riggen och bakningen följer med sin kod i F5 och F10. Nya: omkring 22 fall.

| Var | Fall | Så kan de falla |
|---|---:|---|
| `provdocka.test.ts` (Node) | 10 | Standardens 45 leder och halsen finns med rätt kedja. Hudvikterna blir ett. GLB:n är hel, utan yttre adresser, och läses av `GLTFLoader`. **Varje ruta i varje spår: armbåge, handled och fingertoppar i animationen ligger högst 0,1 mm från spåret.** Alla spår börjar och slutar i samma läge. *Vila* och *Ge ett kort* går aldrig under filten, inte heller mellan rutorna. *Handen för lågt* är över filten i två rutor efter varandra och minst 3 mm under mitt emellan. Kortet finns bara från skon till släppet och slutar på filten. Bordets filt ligger på y = 0. Två anrop ger samma byte |
| `provsida.test.ts` (Node) | 6 | Sidan har varje scen och val ur listan. Okänt värde ger förvalet och en rad. Okänd adress och `..` ger 404. Webbläsarens kod byggs, och en import av `node:fs` fäller bygget. Utan `--telefon` lyssnar servern bara på den egna datorn. Upptagen port ger nästa |
| `startat/provsida.test.ts` (Chrome) | 4 | De tre rörelserna i första, mittersta och sista rutan: handleden ligger rätt mot spåret. Filten och dockan har andra färger än bakgrunden. Trasig 3D-fil ger ett fel i klartext. Inga fel i konsolen, och ingen sidledes rullning på 390 punkter |
| `verktyg/prov.test.ts` | 2 | Utan mapp körs `startat` inte men nämns, och ett formfel där fälls ändå. Med mapp körs den, och ett rött prov ger rött |

Saknas Chrome faller webbläsarproven med ett besked. De hoppas aldrig över. Alla fyra klarar sig på under 60 sekunder. Hopsättningen kör `node verktyg/prov.ts prov/klick` tre gånger, eftersom `npm run kontroll` inte tar med `startat`.

**En gång, utanför repot:** del A läser provdockan med figurmodellen och hudkontrollen i läskopian av games, utan att ändra där. Då vet F5 och F10 att den duger. Utfallet står i kvittot.

## 5. Beroenden och granser.json

- `granser.json` ändras inte. `prov/` ligger utanför lagren, och en mapp i ett lager får läsa dörren från sina prov, med `@scout/prov-klick` som utvecklingsberoende.
- Alla beroenden är `devDependencies`: `playwright-core` 1.66.1 (nytt), och `esbuild` 0.28.2, `three` och `@types/three` 0.180.0 (samma versioner som redan finns i låsfilen).
- Rotens `tsconfig.json` ändras inte. Koden i `sida/` skriver själv de få typer den behöver för sidan. Provat: three går då igenom rotens typkontroll.

**Till ledaren**

1. `playwright-core` saknas i F1 och F2. Förplanen lägger det i F3. `dorrar-5.md` säger bara att F3 har beroenden, inte vilka. `AGENTS.md` vill ha en egen PR. Planen följer förplanen. Ska det gå för sig: lyft ut raden och låsfilen före F3.
2. Före PR 1 behöver rotens `tsconfig.json` raderna `visning/scen3d` och `prov/klick/sida` i `exclude`, och paketen egna `tsconfig.json` med webbläsarens typer.
3. Etapp 4 steg 1 ändrar också `verktyg/prov.ts`. F3 håller sin lista för sig. Den som går in sist lägger `startat` i provet som säger att varje provfil har precis en körare.
4. F12 kör `node verktyg/prov.ts prov/klick/startat`. Prov mot startade appar i 5.0 och 5.2 läggs i samma mapp.

## 6. Delar

| Del | Äger | Väntar på |
|---|---|---|
| A `provdocka` | `package.json`, `LAS-MIG.md`, `kontrakt.ts`, `provdocka/`, `package-lock.json` | Inget. Skriver **först av allt** `package.json` med `npm install`, `kontrakt.ts` och `provdocka/typer.ts` ur avsnitt 3 |
| B `provsida` | `provsida.ts`, `provsida.test.ts`, `sida/` | A:s tre första filer. Ritar en låda tills A:s GLB finns |
| C `webblasare` | `webblasare.ts`, `startat/`, `verktyg/prov.ts`, `verktyg/prov.test.ts`, `verktyg/LAS-MIG.md` | Inget för `verktyg/`. A:s tre första filer för resten. Webbläsarproven blir gröna när A och B är klara |
