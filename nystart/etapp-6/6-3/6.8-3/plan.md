# 6.8-3: tagningsplanen

**Slutsats:** en sida i studion säger vilka tagningar en filmdealer behöver, kortens direktiv, sekunderna och priset i USD. Omkring 1 450 rader med prov i tre delar (skattat; förplanen säger 560). Ingen databasfil, inget beroende och ingen ändring i `grund/jobb`. **Inget går att köpa:** ingen knapp, ingen rutt och ingen väg till en leverantör.

Provat utanför repot på dagens lista: 74 rader behövs, 42 räknas fram och en ligger inne i en annan. Resten blir 5 tagningar, 50 sekunder och 14,11 USD, räknat på 0,9 s. Målbildens egen uträkning gav 51 sekunder.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `innehall/filmklipp/tagningsplan.ts` (ny) | Ren. Lägger uppgifterna i så billiga tagningar som den hittar | 170 | A |
| `innehall/filmklipp/filmuppgifter.ts` (ny) | Ren. Raderna som behövs, minus det som redan är filmat eller räknas fram | 110 | A |
| `innehall/filmklipp/tagningspris.ts` (ny) | Ren. Priset per tagning och summan, i hela tal | 45 | A |
| `innehall/filmklipp/package.json`, `LAS-MIG.md` | Tre rader i `exports`, ett avsnitt | 30 | A |
| `innehall/filmklipp/lagring.ts` | Läser filmdealrarna och en dealers klipp | 55 | B |
| `ytor/studio/tagningsplanen.ts` (ny) | Sätter ihop sidans svar på servern | 100 | B |
| `ytor/studio/filmpris.ts` (ny) | Det lästa priset, som en uppgift | 15 | B |
| `ytor/studio/sidor.ts`, `sida.ts` | En rad sist. `las` får sidans egna frågor | 15 | B |
| `ytor/studio/app/(studion)/3-rorelser/tagningsplan/` (ny) | Sidan, ritad på servern | 140 | C |
| `ytor/studio/texter/tagningsplan.ts` (ny), `app/page.tsx`, `LAS-MIG.md` | Orden, en länk från studions första sida, ett avsnitt | 80 | C |
| `prov/klick/startprogram/filmdealern.ts` (ny), `prov/klick/start.ts` | `--med-spel` lägger in en påhittad filmdealer med fyra direktiv | 65 | C |
| Proven, avsnitt 4 | | 625 | A, B, C |

**Avgöranden**

1. **Adressen är `/3-rorelser/tagningsplan`**, inte `bestall-film` som i förplanen: inget går att beställa. Stegets egen sida rörs inte.
2. **Dealern väljs med länkar** (`?dealer=<id>`). Utan val visas *En ny dealer*, där inget är filmat, så sidan fungerar innan någon filmdealer finns. Ett id som är okänt, en docka eller en pensionerad dealer ger samma besked och ingen plan.
3. **Det som behövs är `FORSTA_RADERNA`:** en vanlig runda med en hand per plats. Delning, försäkring och pek är inte med.
4. **Kort 1 per plats filmas, kort 2–7 räknas fram.** De visas i en egen lista, med orden att ett kort kan behöva egen film om handen måste flyttas för långt. Dealerns egna kort filmas alla.
5. **Klipp som finns planeras inte igen.** En uppgift är filmad när dealerns klipp tillsammans har alla dess bitar, med samma ankare och ankarversion. Ett klipp som är underkänt, spärrat, borttaget eller tillbakadraget räknas inte, och inte heller ett som servern nekar när ett klippval sparas: ett annat bord, eller för långt.
6. **Bilder:** skarven mellan två uppgifter och varje landning räknas, handbytet inte (som T1 i `klippmetoden.md`). Högst 8 bilder och 28 s, minst 3 s. Gränserna och ankarna kommer in som argument, för paketets prov fäller ett ankarnamn i koden.
7. **Sökningen har ett fast antal försök, aldrig en klocka.** Samma indata ger samma plan. Den räknar bara om de två tagningar som ett försök rör, och sidan minns de senaste planerna i processen. Räkningen görs efter läsningen, utanför transaktionen.
8. **Priset räknas på ett ställe, på servern.** Per tagning: hela sekunder × 282 / 10 cent, avrundat uppåt. Summan är summan av de avrundade raderna. Saknar en rad pris, skiljer valutorna sig eller går en uppgift inte att planera är summan *Okänt*, aldrig 0. En tom plan är två egna lägen: *Alla tagningar är filmade* när korten som räknas fram är kvar, och *Allt är klart* när de också finns.
9. **Priset ligger i studion, inte i `grund/jobb`.** En rad i `PRISLISTOR` hade öppnat ett av köpspärrens tre lås.
10. **`Prisruta` används inte än.** Den kräver ett högsta pris och det som är kvar av dagens tak, och inget av dem finns medan köpen är avstängda. Sidan använder `Nyckeltal`, `Kort` och `usd()`.

**Lämnas**

| Vad | Till |
|---|---|
| Köpknappen, `Prisruta`, prislistan, beställningar på väg | 6.8-4 |
| Ankarbilderna och "ändrat ankare nekar köpet" | 6.8-2 |
| Bildernas pris och omtagningar. Sidan säger att de inte är med | 6.8-2 |
| Delning, försäkring, pek och hand 2 | När rörelserna är klara |

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel`, logga in med Scouts konto, välj Utvecklare och tryck på *Tagningsplan* på studions första sida. På dator och på 390 punkter syns:

- antal tagningar, sekunder och pris: USD först, krediterna i liten text,
- per tagning: nummer, sekunder, pris och i ordning vad dealern gör, med kortets beskrivning, stämning och lugn, eller *Inget direktiv*,
- en rörelse som ligger inne i en annan, när den har ett direktiv,
- korten som räknas fram,
- raden *Priset är en uppgift. Inget köps här.* och dagen då priset lästes.

Ingen knapp finns på sidan.

## 3. Dörrar

```ts
// innehall/filmklipp/tagningsplan.ts
export type Filmuppgift = {
  readonly id: string; readonly fran: string; readonly till: string;          // ankare med version
  readonly rutor: number; readonly bilder: number; readonly bitar: readonly string[];
};
export type Filmregler = {
  readonly bilderPerSekund: number; readonly filmtakt: number; readonly minstSekunder: number; readonly hogstSekunder: number;
  readonly hogstBilder: number; readonly stilla: readonly string[]; readonly forsok: number;
};
export type Tagning = { readonly led: readonly { readonly id: string; readonly bara: 'uppgift' | 'vag' }[]; readonly sekunder: number };
export function planeraTagningar(uppgifter: readonly Filmuppgift[], regler: Filmregler):
  { readonly tagningar: readonly Tagning[]; readonly onadda: readonly string[] };

// innehall/filmklipp/filmuppgifter.ts: har är dealerns klipp. Förvalet är FORSTA_RADERNA och LISTA
export function filmuppgifter(har: readonly Klippuppgift[], rader?: readonly Schemarad[], lista?: Lista): {
  readonly filmas: readonly (Filmuppgift & { readonly rad: Schemarad })[];
  readonly raknasFram: readonly Schemarad[]; readonly finns: readonly Schemarad[]; readonly stilla: readonly string[];
  readonly vagar: readonly (Filmuppgift & { readonly rad: Schemarad })[]; readonly ingar: readonly Schemarad[];
};

// innehall/filmklipp/tagningspris.ts
export type Sekundpris = { readonly krediterPerTioSekunder: number; readonly centPerKredit: number; readonly valuta: string; readonly last: string };
export type Belopp = { readonly minsta: number; readonly valuta: string };
export function prisFor(sekunder: number, pris: Sekundpris | null): (Belopp & { readonly krediter: number }) | null;
export function summera(priser: readonly (Belopp | null)[]): Belopp | null;    // tom lista ger null

// innehall/filmklipp/lagring.ts
export function lasFilmdealers(db: Las): Promise<readonly { readonly id: string; readonly namn: string }[]>;
export function lasDealernsFilmer(db: Las, dealerId: string): Promise<readonly Klippuppgift[]>;

// ytor/studio/sida.ts: bara sidans egna frågor, redan rensade
las?: (tx: Tx, aktor: Scout, sok: URLSearchParams) => Promise<T>

// ytor/studio/tagningsplanen.ts
export function lasUnderlaget(tx: Tx, sok: URLSearchParams): Promise<Underlag>;   // databasen
export function planenFor(underlag: Underlag, pris?: Sekundpris | null): Plansvar; // ren
```

`Studiovag` får `'/3-rorelser/tagningsplan'`. Sidans rad har `sok: ['dealer']` och ingen 3D.

## 4. Prov

**S** ska ses falla en gång, genom att skyddet tas bort för hand.

| Prov | Fall | Del |
|---|---|---|
| `tagningsplan.test.ts`: de 7 fallen ur casino `filmen/tester/tagningsplan.test.ts` skrivs om med påhittade uppgifter | 7 | A |
| `tagningspris.test.ts`: tom lista, en rad utan pris **S**, avrundning per rad över 40 rader, två valutor läggs aldrig ihop **S**, trasiga tal ger null | 5 | A |
| `filmuppgifter.test.ts`: kort 2–7 räknas fram, ett filmat klipp försvinner, annan ankarversion räknas inte **S**, dagens lista går att planera helt | 4 | A |
| `innehall/filmklipp/prov/lagring.test.ts`: bara filmdealrar i bruk, bara den egna dealerns klipp **S**, inget underkänt, spärrat eller borttaget | 3 | B |
| `ytor/studio/prov/tagningsplanen.test.ts`: tom plan, okänt pris, en onådd uppgift ger okänd summa, summan är radernas | 4 | B |
| `ytor/studio/prov/` `sidor`, `steg`, `sida`: sju sidor, två med frågor, `las` får bara sidans egna | 1 ny | B |
| `prov/klick/startat/sidan/tagningsplanen.test.ts`, mot databasen som rollen `studio`: rätt dealer, okänt id och docka ger samma svar, och nej till bolagskonto, konto utan rätten och utloggad utan att något läses **S** | 3 | B |
| `ytor/studio/prov/tagningsplansidan.test.ts`: ingen knapp, inget formulär, ingen rutt, ingen webbadress, inget anrop och ingen läsning av `grund/jobb` i leveransens filer **S** | 1 | C |
| `prov/klick/startat/sidan/start.test.ts`: från länken till planen, byte av dealer, 390 punkter. Stegen i `planen.ts` | 1 | C |

- `start.test.ts` provar redan varje rad i `sidor.ts` mot varje slags konto, så den nya sidan kommer med av sig själv. Filen körs bara i CI. Del C provar sina steg med en tillfällig fil utanför repot.
- `grund/jobb/prov/kop-avstangd.test.ts` ska vara grön och oändrad. Ett tappat svar utan andra köp är provat i 6.8-F2 och upprepas inte.
- Inget prov mäter tid.

## 5. Beroenden och `granser.json`

Inga ändringar. `ytor/studio` läser redan `innehall/filmklipp` och `innehall/rorelsescheman`, och `innehall/filmklipp` får redan läsa `studio.dealers` och `studio.clip_choices`. Låsfilen ändras inte.

## 6. Delarna

Alla tre byggs samtidigt. **A och B skriver sina dörrar ur avsnitt 3 först av allt**, med typer och en funktion som kastar, så att de andra kan läsa dem.

- **A, räkningen:** de tre rena filerna i `innehall/filmklipp`, med prov, `package.json` och `LAS-MIG.md`.
- **B, läsningen:** det som rör behörighet och databas. Omkring 450 rader med prov.
- **C, sidan:** sidan, orden, länken, startprogrammet och klickprovet.

Riktmärket hålls. Växer leveransen flyttas den påhittade filmdealern i startprogrammet till nästa.

## Till ledaren

- **Delade filer:** `sidor.ts` får en rad sist, och `sida.ts` ett tredje argument till `las`. Kartan kan behöva samma. Talet sju i `prov/sidor.test.ts` krockar om kartan också lägger till en sida.
- **Ny filmdealer** kan bygga en egen lista över filmdealrar. Den som går in sist använder den andras.
- **Länken från steg 3** läggs in när kartan är inne. Till dess går vägen från studions första sida.
- **Priset ska finnas på ett ställe.** När 6.8-4 lägger in prislistan tas `filmpris.ts` bort.
- **28,2 krediter per sekund** är listpriset 14,1 ut plus 14,1 för dockans film in, i 1080p, läst i november 2026. Det bör läsas om före första köpet.
