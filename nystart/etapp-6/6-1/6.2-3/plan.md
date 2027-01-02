# 6.2-3: dra ett klipp till ett kort som lyser, eller Flytta till …

**Slutsats:** Ett godkänt klipp i steg 3 går att lägga på ett annat kort, med mus, finger eller bara tangentbord. Korten som passar lyser och står i ord, ett kort som inte passar säger varför, och *Ångra* tar tillbaka allt eller inget. Spela en hel hand i steg 4 spelar klippet på kortet det ligger på. Ingen databasfil, inget nytt beroende, ingen ny rutt. Skattning: 2 300 rader med prov.

## 1. Innehåll

| Fil (under `ytor/studio` om inget annat står) | Vad |
|---|---|
| `app/(studion)/3-rorelser/underlag.ts` | `flyttmal`: för varje klipp som går att välja räknar servern `passar(uppgift, kortkravet(…))` mot rutorna med klippets mål, med rutans handling och mål och klippets egna ankare. Regeln kräver samma mål, så de andra rutorna får beskedet om målet utan att prövas, och provet jämför genvägen med regeln för varje par. Bara rutornas id, ankarnas namn och beskeden skickas |
| `app/(studion)/3-rorelser/flytt.ts` (ny) | Ren kod: beskedet för en ruta, begäran som en flytt ger, och dragets lägen (lyft, över, släpp, avbryt) |
| `app/(studion)/3-rorelser/dra.tsx` (ny) | Handtaget på klippets rad, raden som följer med medan man drar, och *Flytta till …* under *Mer* |
| `app/(studion)/3-rorelser/kartan.tsx`, `ruta.tsx` | Rutorna lyser eller tonas ned, och kartan följer klippet till sitt nya kort |
| `app/(studion)/3-rorelser/hogerruta.ts`, `hogerruta.tsx`, `klippen.tsx`, `page.tsx` | Knappen `flytta` under *Mer*, handtaget på raden och vägen där det flyttade klippet ligger |
| `app/(studion)/3-rorelser/grannar.ts` | En ruta vars förval saknar fil spelas med dealerns andra väg som har en, så att grannarna och kartan svarar lika |
| `delar/klippforsok.ts`, `delar/klippval.tsx` | `flytta`, *Ångra* genom slaget `aterstall` (en begäran, allt eller inget) och `visatForval` med *Förval*. Läget `halvvags` försvinner |
| `texter/kartan.ts`, `texter/klippval.ts`, `texter/gra-studio.ts`, `texter/studio.ts` | Orden för flytten och för listans vägar i steg 4. Beskeden är de som redan finns i `passarInte` |
| `app/(studion)/4-gra-studio/handrader.ts` | `dealernsHandrader`: listans rader med dealerns klipp på korten de ligger på nu |
| `app/(studion)/4-gra-studio/ledklipp.ts` | `bortvalda` räknar per kort och fil, och `handensBort` är raden ur `gra-studio.tsx` som ren funktion |
| `app/(studion)/4-gra-studio/gra-studio.tsx`, `vagval.tsx`, `kortval.ts` | Handen får dealerns rader, räknade ur kartorna i varje svar, och raden till `bortvalda` är `handensBort`. Listans vägar står under egen rubrik, och en bortvald egen väg syns men spelas inte: regeln är `vagknappar` i `kortval.ts` |
| `LAS-MIG.md`, och `prov/klick/LAS-MIG.md` | Det nya |

**Avvikelser från förplanen, med skäl**

- **Regeln ligger kvar i `innehall/rorelsescheman`.** Sidan får bara id och besked, så ingen kopia av regeln når webbläsaren.
- **Ett kort som passar men inte syns går ändå att släppa på.** Medan man drar står de korten i raden längst ned. Provklippets enda andra kort ligger i ett annat stadium, och utan det hade draget aldrig nått fram.
- **Ett flyttat klipp blir förval på ett kort utan förval, annars variant.** Det står före trycket. Inget eget val i listan: de tre knapparna på raden finns kvar efteråt.
- **Handen spelar ett flyttat klipp bara som förval.** Varianter i Spela en hel hand hör till 6.7-9.
- **`dockhallaren.ts` rörs inte.** Den läser handens rader när dockan skapas, så en flytt som görs i en annan flik medan steg 4 står öppet gäller först när sidan öppnas igen. Dörren som behövs står i kvittot, under `till_ledaren`.

## 2. Det ägaren ser

`node prov/klick/start.ts --port 4800 --med-spel` från repots rot, logga in som utvecklare, Studion, steg 3. Välj *Allt* och stadiet *Redo*, öppna *Till skon* och ta klippet i handtaget: korten som passar lyser, och raden längst ned säger hur många och har dem som inte syns. Släpp på ett som lyser, och tryck *Ångra* på klippets rad på det nya kortet. I *Giv*, på *Kort 1 till plats 2*: släpp klippet på kortet under och läs varför det inte passar. Enter på handtaget öppnar *Flytta till …* under *Mer*, för samma sak med tangentbordet, varje gång, också efter att *Mer* har stängts för hand.

En hel hand efter en flytt: lägg klippet på *Från skon* på *Titta på sitt kort* med listan, låt flytten stå kvar, öppna steg 4 och spela handen *Dealern har blackjack*. Under *Rundan* står *Titta på sitt kort* nu med *Dockan* och klippet *Från skon till vilan*, märkt *Användes*. Före flytten stod det *Utan rörelse*.

**Ett flyttat klipp spelas bara där dealerns hand står på klippets början.** Klippet behåller sina egna ankare, och regeln `passar` prövar inte var handen står i en hand. *Till skon* lagt på *Från skon* passar, men spelas inte där, och *Till skon* går då utan rörelse. Listan och raden som följer med medan man drar säger det i ord. Regeln är inte ändrad.

## 3. Dörrar

Ingen dörr i en mapp under `innehall/` eller `grund/` ändras. Inom `ytor/studio`:

```ts
// 3-rorelser/flytt.ts
type Klippflytt = {
  readonly klipp: string; readonly fran: string; readonly till: string; readonly ligger: string | null;
  readonly passar: readonly string[]; readonly hinder: Readonly<Record<string, readonly Besked[]>>; readonly annars: readonly Besked[];
};
beskeden(flytt: Klippflytt, ruta: string): readonly Besked[];            // tom: det passar, eller så ligger klippet redan där
flyttbegaran(ruta: Pick<Ruta, 'handling' | 'mal' | 'vagar'>, rad: Pick<Klipprad, 'klipp'>, flytt: Pick<Klippflytt, 'fran' | 'till'>): { kort: Klippkort; val: Klippval; visatForval: Visatforval | null };
skapaDrag(vidLage: (lyft: Lyft | null) => void): { lage(); lyft(flytt: Klippflytt | null): boolean; over(ruta: string | null): void; slapp(ruta: string | null): Slappt | null; avbryt(): void };

// 3-rorelser/underlag.ts
flyttmal(karta: Serverkarta | null, rutor: readonly Ruta[]): readonly Klippflytt[];

// delar/klippforsok.ts
flytta(rad: Klipprad, kort: Klippkort, val: Klippval, visatForval: Visatforval | null): Promise<boolean>;
valj(rad: Klipprad, val: Klippval, pa?: readonly Klipprad[]): Promise<boolean>;  // med pa skickas visatForval med Förval
sagPassarInte(rad: Klipprad, besked: readonly Besked[], pa: string): void;       // släppt på ett kort som inte passar

// 4-gra-studio
dealernsHandrader(listans: readonly Handrad[], dealerns: readonly Klipprad[], forra?: readonly Handrad[]): readonly Handrad[];
handensBort(val: { karta: Dealerkarta | null; medFilm: boolean; rader: readonly Handrad[] }): ReadonlySet<string>;
vagknappar(ruta: Ruta): readonly { vag: Vag; grupp: 'hennes' | 'listans'; lage: 'spelas' | 'bortvald' | 'ofardig' }[];   // kortval.ts

// 3-rorelser/hogerruta.ts: läget för listan Flytta till … och för Mer
flyttlistan(lage: { klipp: string | null; bett: number }, hande: { slag: 'handtag'; klipp: string } | { slag: 'knapp'; klipp: string | null } | { slag: 'mer-stangd' }): { klipp: string | null; bett: number };
merOppnas(forra: { oppen: boolean; bett: number }, nu: { oppen: boolean; bett: number }): boolean;
```

## 4. Prov

0 flyttas. **S** ses falla en gång.

| Prov | Fall |
|---|---|
| `3-rorelser/prov/flytt.test.ts` (ny) | **S** Vilka kort som lyser för dockans rörelse och för ett filmklipp, och ett fall per besked. **S** Escape och släpp utanför skickar inget, och två släpp ger en begäran. Samma begäran ur draget och ur listan |
| `3-rorelser/prov/hogerruta.test.ts` | *Flytta till …* ligger under *Mer* på ett godkänt klipp, och högst en knapp är fylld. **S** Handtaget öppnar listan varje gång, och en *Mer* som stängs för hand stänger listan |
| `4-gra-studio/prov/kortval.test.ts` | **S** Vägknapparna: listans vägar i sin egen grupp, och en bortvald egen väg som syns men inte spelas |
| `3-rorelser/prov/grannar.test.ts` | Förval utan fil och en variant med fil på en annan väg: rutan är med |
| `delar/prov/klippforsok.test.ts` | **S** *Ångra* efter en flytt är en begäran med alla rader. Ett tappat svar på flytten och på *Ångra*. Ett förval med en stämning som rutten inte tar emot ger inget *Ångra* |
| `4-gra-studio/prov/handrader.test.ts`, `ledklipp.test.ts`, `handen.test.ts` | **S** Handen följer flytten och utfallet är detsamma. **S** Ett bortvalt flyttat klipp lämnar det gamla kortet i fred. Utan ändring är raderna samma objekt |
| `prov/klick/startat/studion/klippvalen.test.ts` | Fallen om två flikar följer den nya *Ångra* |
| `prov/klick/startat/studion/studion.test.ts` och `flytten.ts` (ny) | Ett fall: dra med mus, dra med pekskärm, *Flytta till …* med tangentbordet, och *Ångra* |

## 5. Beroenden och `granser.json`

Inga.

## Lämnas

Film på kartan, radering (6.2-4), *Passar inte längre* (6.2-5), och stämning och varianter i Spela en hel hand (6.7-9).
