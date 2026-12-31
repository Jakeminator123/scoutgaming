# PR 5a-2: standard-1 och de tre scenerna

**Slutsats:** omkring 1 350 rader med prov (skattat; ledaren räknade med 950), i tre delar. standard-1, täckningen, lagringen av schema och docka och scenernas kod blir klara. **De tre scenerna låses i prov men inte i en riktig databas:** ingen kod får spara en rörelse än, för `innehall/rorelser/lagring.ts` finns inte och mappen är bara läsning för ledet. Dörren står ordagrant under *Till ledaren*. Ingen databasfil och inget nytt yttre beroende.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `innehall/rorelsescheman/format.ts` | `Schemarad`, `Uppgift`, `Klipptider` | 45 | schemat |
| `innehall/rorelsescheman/blackjack/standard-1.ts` | `standardUr(lista)`, `STANDARD_1`, `KRAVDA` | 110 | schemat |
| `innehall/rorelsescheman/lasbar-rad.ts` | Fält till rad, och raden tillbaka till fält | 60 | schemat |
| `innehall/rorelsescheman/kontroll.ts` | `provaSchema`, `uppgifter`, `saknas`, `forLanga` | 110 | schemat |
| `innehall/rorelsescheman/lagring.ts` | `frysSchema` | 95 | schemat |
| `innehall/dockor/lagring.ts` | `sparaDockversion`, `sparaBakning`, `godkannDockversion`, `dockanKlar` | 150 | dockan |
| `innehall/scener/{format,kontroll,lagring}.ts` | Underlaget bär målen, och `provaScen` prövar varje plats och kort | 60 | dockan |
| `tjanster/dealerworker/jobb/startinnehall/dockscener.ts`, `id.ts`, `startinnehall.ts` | De tre scenerna | 90 | scenerna |
| `granser.json`, fem `package.json`, låsfilen, fyra `LAS-MIG.md` | Avsnitt 5 | 90 | alla |
| Prov | Avsnitt 4 | 540 | alla |

**Avgöranden**

1. **En rad per väg.** En väg är handling, mål, från och till. Först kommer varje korts hela giv från skon till skon, räknad med `kedja` i F15:s graf: draget, kortet och vägen hem. Sedan kommer varje tolkad film i listan, också delarna. Är vägen redan med blir det ingen rad till.
2. **Dealerns kort 3 till 7** får draget framför och slutar vid skon. Grafen kapar filmen i skarven, så raden bär filmens avtryck, startruta och antal rutor. `helGiv` ger samma rutor när rörelsen bakas.
3. **Val och nivå.** Listans nivå 1 till 3 blir förval. En parkerad film med handling blir nivå 4 och bortvald. Får en väg två filmer i ett senare paket blir den första förval och de andra bortvalda, tills studion väljer (6.2). En film utan handling får ingen rad: databasen kräver en handling, och kartan (5d) läser de filmerna ur listan.
4. **`required`.** Varken `innehall` eller dealerworkern får läsa `spel`. standard-1 har därför `KRAVDA`, och ett prov i `spel/blackjack/prov` faller om den skiljer sig från `HANDLINGAR.kravs`. Kontraktet äger kravet. Stadiet kommer på samma sätt in som argument i den läsbara raden.
5. **Täckningen.** `uppgifter` är målen i standard-1 för en handling, för hand 1 och för det som inte har någon hand. Hand 2 till 4 finns bara efter en delning, och den krävs inte. `lasScenunderlag` lägger dem i underlaget, så `scener/kontroll.ts` drar aldrig in listan i webbläsaren. En lucka nekar bara att scenen läggs ut. Den ändrar aldrig vilka kort som delas.
6. **`krav.tider` läses fortfarande inte i `provaScen`** (avvikelse från 5a-1). Rollen `webb` får inte läsa en rörelses rutor och takt. `frysSchema` prövar tiderna i stället, som rollen `studio`: en giv som slutar vid skon eller i handbytet ryms i `kortMs`, och vägen till skon, vändningen och delningen ryms var för sig i `ledMs`. Hela kedjor mäts redan i `spel/blackjack/prov/tider.test.ts`.
7. **Den läsbara raden** följer ledarens skrivsätt. En delning skrivs `P4H2`, inte `P4H2C1` som i målbildens exempel: raden räknas ur fälten, och delningen har inget kort. Riktningen skrivs inte och kommer därför inte tillbaka. Ett ankare som inte går att skilja från en placering nekas.
8. **Godkännandet är ett eget steg.** `sparaDockversion` sparar alltid en version som väntar. `godkannDockversion` tar dealerns lås ensamt och sätter dealern till `ready`. Startinnehållet godkänner aldrig själv.
9. **Tre scener, en docka:** Takvåningen med Casinogrön, Brasrummet med Vinröd och Akvariet med Nattblå. Rummen är Scouts egna bilder. Ingen stol och ingen stillbild än, för båda kräver filer. Scenerna pekar fast på dockans version 1, bakning 1 och schemats version 1, så en ny körning ändrar aldrig något. Saknas rummet, dockan eller schemat skriver kommandot en rad med skälet och låser inget.
10. **Stillbilder i stället för dockan valdes bort.** De hade gått att låsa i dag, men är inte det raden 5a säger och hade blivit kvar i molnet för alltid.

**Lämnas**

| Vad | Till |
|---|---|
| `innehall/rorelser/lagring.ts` | Ledaren avgör vem |
| Kommandot som lättar och bakar dockan ur paketet på ägarens dator, sparar allt genom dörrarna här och väljer vilka rader dockan får först | 5a-3, efter dörren ovan |
| Dockans filer i molnet | Efter 5a-3 och ägarens ja |
| Film i `provaScen`. Klippvalen | 4b och 8. 6.2-F2 |

**Blir det över 1 500 rader** flyttar `godkannDockversion` och `dockscener.ts` med prov till 5a-3 (omkring 250 rader).

## 2. Det ägaren kan se

Inget nytt på skärmen. Från repots rot:

```
node verktyg/prov.ts innehall/rorelsescheman
node --test spel/blackjack/prov/standard-1.test.ts
```

Det andra spelar hela rundor genom standard-1 och skriver ut dem som läsbara rader, till exempel `GIV A2.3-P2H1C1-A2.3`.

## 3. Dörrar

```ts
// @scout/innehall-rorelsescheman/format (nya typer; Ankare kommer ur @scout/innehall-rorelser/format)
export type Klippval = 'forval' | 'variant' | 'bortvald';
export type Uppgift = { readonly handling: string; readonly mal: Klippmal };
/** En film, eller en bit av den: från rutan `start`, så många rutor. */
export type Kedjebit = { readonly avtryck: string; readonly start: number; readonly rutor: number };
export type Schemarad = Uppgift & {
  readonly niva: 1 | 2 | 3 | 4; readonly kravs: boolean; readonly fran: Ankare; readonly till: Ankare;
  readonly kedja: readonly Kedjebit[]; readonly rutor: number;   // skarvrutan räknas en gång
  readonly val: Klippval; readonly hurOfta: 'sallan' | 'ibland' | 'ofta' | null; readonly slutord: string | null;
  readonly beskrivning: string | null; readonly stamning: string | null; readonly styrs: boolean;
};
export type Klipptider = { readonly ledMs: number; readonly kortMs: number };

// @scout/innehall-rorelsescheman/blackjack/standard-1
export const KRAVDA: ReadonlySet<string>;
export function standardUr(lista: Lista): readonly Schemarad[];
export const STANDARD_1: readonly Schemarad[];

// @scout/innehall-rorelsescheman/lasbar-rad
export type Radfalt = { readonly stadium: string; readonly fran: string; readonly till: string; readonly mal: Klippmal; readonly slutord: string | null };
export function lasbarRad(falt: Radfalt): string;
export function tolkaRad(rad: string): Radfalt | null;

// @scout/innehall-rorelsescheman/kontroll
export function provaSchema(rader: readonly Schemarad[]): readonly string[];
export function uppgifter(rader: readonly Schemarad[]): readonly Uppgift[];
export function saknas(har: readonly Uppgift[], ska: readonly Uppgift[]): readonly Uppgift[];
export function ospelbara(rader: readonly Schemarad[]): readonly Uppgift[];   // tillagd efter granskningen: vägen från vilan och tillbaka
export function forLanga(rader: readonly Schemarad[], tider: Klipptider, bilderPerSekund: number): readonly Schemarad[];

// @scout/innehall-rorelsescheman/lagring. Rollen studio. Rutor, takt och ankare läses ur rörelsens rad och ska stämma med schemats.
export function frysSchema(tx: Tx, schema: {
  id: string; version: number; namn: string; bordsform: string; tider: Klipptider;
  rader: readonly { readonly rad: Schemarad; readonly rorelse: { readonly id: string; readonly version: number } }[];
}): Promise<'ny' | 'fanns'>;   // 'ogiltigt' 422 vid en brist, 'inaktuell' 409 vid annat innehåll

// @scout/innehall-dockor/lagring (nya). Bakrad kommer ur @scout/innehall-rigg/baka, bara som typ
export function sparaDockversion(tx: Tx, docka: {
  dealerId: string; version: number; riggId: string; kalla: string | null; dator: string; telefon: string; kallhojdMm: number; rad: Bakrad;
}): Promise<'ny' | 'fanns'>;
export function sparaBakning(tx: Tx, bakning: {
  dealerId: string; version: number; bakning: number;
  rorelser: readonly { readonly id: string; readonly version: number; readonly filId: string; readonly rad: Bakrad }[];
}): Promise<'ny' | 'fanns'>;
export function godkannDockversion(tx: Tx, val: { dealerId: string; version: number; av: string }): Promise<void>;
export function dockanKlar(db: Las, val: { dealerId: string; version: number; bakning: number }): Promise<boolean>;

// @scout/innehall-scener/format (ändrad). provaScen och lasScenunderlag behåller sina signaturer
export type Dockrorelse = Uppgift & { readonly lage: 'klar' | 'obakad' | 'borta' | 'privat' };
export type Dockunderlag = { readonly godkand: boolean; readonly rorelser: readonly Dockrorelse[]; readonly uppgifter: readonly Uppgift[] };
```

## 4. Prov

Flyttade ur de gamla repona: 0 fall. Casinos granskning av spelsteg skrivs om mot de nya typerna. Inget prov nämner ett antal ur paketet, och inget läser paketet.

| Fil | Nytt | Fall |
|---|---|---:|
| `rorelsescheman/prov/standard-1.test.ts` | Påhittad lista: hel giv ur tre delar, dealerkortet kapat vid skon, parkerad blir nivå 4 och bortvald, film utan handling ger ingen rad, två filmer på samma väg. Den riktiga listan: varje tolkad väg finns en gång, varje spelarkort och dealerkort har en hel giv, och kedjans bitar möts i samma ankare och version | 8 |
| `rorelsescheman/prov/lasbar-rad.test.ts` | Varje rad i standard-1 fram och tillbaka. Slutord, fel form, okänd placering, tvetydigt ankare | 5 |
| `rorelsescheman/prov/kontroll.test.ts` | Ett fall per brist, luckor per plats och kort, hand 2 krävs inte, för långa klipp på gränsen och en ruta över | 7 |
| `spel/blackjack/prov/standard-1.test.ts` | `KRAVDA` är `HANDLINGAR.kravs`. Varje handling har ett stadium. **Hela rundor:** raderna görs om till en lista och spelas med provrundorna och `tackning.ts`, och varje rad börjar i det ankare och den version där den förra slutade. Bortvalda spelas aldrig. Fälls: utan en rad, och med en annan ankarversion | 7 |
| `scener/prov/{kontroll,underlag}.test.ts`, `hjalp.ts` | Saknat kort till en plats, ett bakat men bortvalt kort, målen ur raderna. Provens gemensamma krav blir `vila`, där täckningen inte är det som provas | 4 |
| `dealerworker/jobb/dockscener.test.ts` | Mot databas, med påhittade spår. Rörelsernas rader läggs in av provet. `frysSchema`, `sparaDockversion`, `sparaBakning` och `godkannDockversion`: ny, fanns, inaktuell, fel roll, för långt klipp, fil på väg bort. Tre scener med samma docka men olika rum och filt. En körning till ger *fanns redan*. En låst version tar varken en rad i schemat eller en bakning till | 9 |
| `dealerworker/jobb/startinnehall.test.ts` | Utskriften får tre rader om att scenerna väntar, och inget låses | 1 |

Databasproven för schemat och dockan ligger i `tjanster/dealerworker/jobb`, av samma skäl som i 5a-1. De körs med `node prov/databas/kor.ts <mapp>`.

## 5. Beroenden och gränser

- `granser.json`: ur `vantar` stryks `innehall/rorelsescheman/{kontroll,lagring}.ts` och `innehall/rorelsescheman/prov`. Inga nya läsare.
- `innehall/rorelsescheman`: `@scout/grund-databas`, `@scout/innehall-bord`, `@scout/innehall-rorelser` och fyra exporter. `innehall/dockor`: `@scout/grund-filer` och `@scout/innehall-personer`. `innehall/scener`: `@scout/innehall-rorelsescheman`. `tjanster/dealerworker`: `@scout/innehall-rorelsescheman`, och `@scout/innehall-rorelser` om provet behöver den. `spel/blackjack`: `@scout/innehall-rorelsescheman`, bara för prov. Låsfilen följer.
- Provet i `spel/blackjack/prov` är en ny fil utanför ledets mappar. Bara där får kontraktet och standard-1 jämföras, och förplanen lägger täckningen där.

**Till ledaren**

- **Dörr som saknas**, i `innehall/rorelser/lagring.ts` (`./lagring`, rollen `studio`). Den äger `studio.motions` och `studio.motion_versions`:

```ts
export function sparaRorelse(tx: Tx, rorelse: {
  id: string; slug: string; namn: string; version: number; filId: string;
  handling: string; mal: { plats?: number; hand?: number; kort?: number; riktning?: 'ut' | 'in' };
  fran: Ankare; till: Ankare; bilderPerSekund: number; rutor: number; handbyte: number | null; bordsform: string;
  kalla: 'film' | 'editor' | 'drawn'; rattighet: 'unclear' | 'cleared' | 'blocked';
}): Promise<'ny' | 'fanns'>;
```

- **En ny körning mot molnets databas** lägger till exakt de tre raderna ur 5a-1 (ledlistans fil, riggen och dealern) om de inte redan finns. 5a-2 lägger till **noll rader** och skriver tre rader om att scenerna väntar.
- **5.3 PR 3a** får inga scener med docka ur startinnehållet förrän 5a-3 är inne och körd. Till dess finns startscenen och fixturens scener.
- **Rättigheten till paketets rörelser** måste avgöras före 5a-3: *oklar* går att låsa men följer med som märke till bolaget.
- Ska `provaScen` läsa tiderna behöver `webb` få läsa `frames` och `fps` i `studio.motion_versions`, i rollernas fil.

## 6. Delarna

| Del | Skriver i | Först av allt |
|---|---|---|
| `schemat` | `innehall/rorelsescheman`, `spel/blackjack/prov/standard-1.test.ts`, alla `package.json`, `granser.json`, låsfilen | Avsnitt 5, sedan typerna och signaturerna i avsnitt 3, så att de andra har en dörr att läsa |
| `dockan` | `innehall/dockor` och `innehall/scener`, utom `package.json` | Signaturerna i `dockor/lagring.ts` |
| `scenerna` | `tjanster/dealerworker`, utom `package.json` | Scenernas id:n och raderna. Databasproven sist, när de andra två är klara |
