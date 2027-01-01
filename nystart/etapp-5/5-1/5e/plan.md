# PR 5e: spela på kartan

**Slutsats:** omkring 1 000 rader med prov (skattat; förplanen sa 400), i tre delar. I klippkortet på steg 3 går det valda klippet att spela med dockan, för sig eller med klippet före och efter. Mer än förplanen, för ingen sida i studion visar dockan än: startprogrammet måste lämna ut en docka och hennes rörelser. Ingen rutt, ingen databasfil, inget yttre beroende.

## 1. Innehåll

Allt utan mapp ligger i `ytor/studio/app/(studion)/3-rorelser/`.

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `grannar.ts` | Ren kod: rundans ordning, och klippet före och efter en väg | 110 | rakningen |
| `leden.ts` | Ren kod: filens namn, korten som ligger och läggs, och var en följd måste delas | 110 | rakningen |
| `ytor/studio/texter/kartan.ts` | Orden, sist i filen | 25 | rakningen |
| `ytor/studio/sidor.ts`, `filer.ts` | Regeln för 3D på steg 3. En valfri inställning till, `DOCKFILER` | 10 | rakningen |
| `ytor/studio/package.json`, låsfilen, `ytor/studio/LAS-MIG.md` | Raden för `innehall/rigg`, avsnittet *Steg 3* och inställningen | 30 | rakningen |
| `dockscen.ts` | Utan React: hämtar 3D-koden, bordet, dockan och rörelserna, spelar en följd och säger läget | 170 | spelrutan |
| `spelruta.tsx` | Ytan, *Spela*, *Spela med grannarna*, raden om vad som spelas och *Försök igen* | 120 | spelrutan |
| `hogerruta.tsx`, `kartan.tsx`, `page.tsx` | Spelrutan i klippkortet. Den valda vägen flyttar upp ett steg, så att spelrutan ser den | 35 | spelrutan |
| `prov/klick/startprogram/filerna.ts`, `flaggor.ts`, `studion.ts`, `prov/klick/start.ts` | Lämnar ut dockan och rörelserna. Flaggan `--docka <mapp>`, samma mapp som provsidan tar | 70 | startprogrammet |
| `prov/klick/dockmappen.ts`, `provbakning.ts` | Filens namn ur dess huvud. Provdockans givar från skon till skon, till varje plats, gjorda i kod först när de hämtas: alla på en gång tar flera sekunder | 70 | startprogrammet |
| `prov/klick/startat/sidan/spela-pa-kartan.ts`, `start.test.ts`, `prov/klick/LAS-MIG.md` | Klickprovet och flaggan | 90 | startprogrammet |
| Prov, avsnitt 4 | | 260 | alla |

**Avgöranden**

1. **Rundans ordning är inte rutnätets.** Rutnätet går plats för plats, men dealern ger kort 1 till varje plats och sig själv, sedan kort 2. `grannar.ts` har en rad per handling: vila, svep, till skon, kort 1 och 2 runt bordet, titta, försäkring, peka, kort 3 till 7 plats för plats, delningen med hand 2 till 4, från skon, vänd, dealerns kort 3 till 7, samla in, marker. En ny handling utan rad fälls av typkontrollen.
2. **Grannen är närmaste klipp före och efter som finns i det valda urvalet** (*Det som krävs* eller *Allt*, och nivån). Hål hoppas över, och sidan skriver namnen på dem som spelas. Har grannen flera vägar tas den som möter det valda klippet, annars dess första.
3. **Ett kort i delar hör ihop.** *Dra kort* och hemvägarna är inga grannar till en hel giv, som redan har dem i sig. Men börjar eller slutar det valda mitt i ett kort är grannen kortets egen del: dra, ge, hem.
4. **Insamlingen** börjar med vägen från vilan och slutar med vägen dit, fast båda står i samma ruta. Bara rundans första och sista klipp har en enda granne.
5. **Möts två klipp inte** (ankarets namn eller version i de bakade filerna) delas följden, och nästa bit börjar när den förra är klar. Dealern går då över vilan. `spela` i scenen kastar annars.
6. **Spelas gör vägens första klipp,** alltså förvalet. Är vägen bortvald går den ändå att spela, så att man ser vad som valdes bort. Ett hål utan klipp har ingen knapp.
7. **Inget 3D hämtas före första trycket.** Sedan behålls scenen medan man byter ruta. Den stängs när ingen ruta är vald eller sidan lämnas. Det senaste trycket gäller, så en långsam hämtning går aldrig före ett senare tryck. Bilden och raden syns bara så länge klippet man tryckte på är valt. Knapparna ligger ovanför bilden, och bilden rullas fram vid trycket.
8. **Ett fel stannar i rutan.** Kartan läser aldrig spelrutans läge.

| Det här går fel | Det här händer |
|---|---|
| En rörelse saknas, är trasig eller tar över 15 s | Dess kort läggs direkt, resten spelas, och raden säger vilken som inte gick. Nästa tryck hämtar den igen |
| Dockans fil | Bordet och korten visas, och raden säger att dockan inte gick att hämta |
| 3D-koden, bordet eller grafiken, också när 3D-koden eller bordet tar över 30 s | En mening och *Försök igen* |
| Ingen inställning för bordet eller dockan | *Dockan går inte att visa här än*, utan knappar |

9. **Nivån är `enkel`,** utan skugga. Rutan är omkring 350 punkter bred, och hela utseendet visas i steg 4. Byts med ett ord i `dockscen.ts`.
10. **Filens namn räknas ur vägen:** `ge-kort.p2.h1.k3.A2.3-A2.3`. Ingen lista skickas, och varken avtryck, segment, kategori, mapp eller den bakade filens nyckel står på sidan, i en adress eller i ett fel.

**Lämnas:** film på kartan (PR 8). Spela en variant för sig (6.2-1, som bygger raden för klippet). Paus, stega och halv fart, som förplanen redan har som strykbara. Dockan ur databasen, se *Till ledaren*.

## 2. Det ägaren kan se

```
node prov/klick/start.ts --port 4870 --docka <mapp med den lätta dockan och de bakade filerna> --filer <mapp med bord.glb>
```

Utan de två mapparna visas provdockan vid provbordet. Hon kan vila, gå till och från skon och ge korten 1 till 7 till hand 1 och till sig själv. Handen går alltid till samma ställe, men kortet hamnar rätt. För resten säger rutan att rörelsen saknas. Logga in på `http://localhost:4870/logga-in` med Scoutkontot, välj *Utvecklare* och öppna steg 3, *Rörelser*.

1. Välj *Giv* och rutan *Kort 1 till plats 4*. Tryck *Spela*: dockan ger kortet.
2. Tryck *Spela med grannarna*: plats 3, 4 och 5 i följd, utan stopp emellan.
3. Välj *Vila*, rundans första: där spelas bara två klipp.
4. Byt ruta och spela igen. Det går fort, för scenen är redan hämtad.

## 3. Dörrar

Inget pakets `exports` ändras. Mellan delarna:

```ts
// grannar.ts, ren kod
export type Vald = { readonly ruta: Ruta; readonly vag: Vag };
export function forstaVagen(ruta: Ruta, urval: Urval): Vag | null;              // flyttar hit ur hogerruta.tsx
/** Null när det valda är rundans första eller sista. */
export function grannarna(rutor: readonly Ruta[], vald: Vald, urval: Urval): { readonly fore: Vald | null; readonly efter: Vald | null };

// leden.ts, ren kod
export const VILANS_FIL: string;                                                 // 'vila.A1-A1'
export function filnamn(vald: Vald): string;                                     // `${ruta.id}.${fran}-${till}`
export type Led = { readonly fil: string; readonly namn: string; readonly lagger: Bordskort | null; readonly tar: readonly KortId[] };
/** Leden i ordning, och korten som redan ligger när det första börjar. */
export function planera(folj: readonly Vald[]): { readonly led: readonly Led[]; readonly bord: Bordsbild };
/** Delar där två bakade led i följd inte möts. Ett led utan bakning delar aldrig. */
export function delaDarDeInteMots(led: readonly Dockled[]): readonly (readonly Dockled[])[];

// dockscen.ts
export type Spelunderlag = { readonly bordsfil: string; readonly dockfiler: string; readonly bord: Bord; readonly sko: Tillbehor; readonly slask: Tillbehor };
export type Spellage =
  | { readonly slag: 'tom' | 'hamtar' }
  | { readonly slag: 'spelar' | 'klar'; readonly spelade: readonly string[]; readonly namn: readonly string[]; readonly saknas: readonly string[]; readonly utanDocka: boolean }
  | { readonly slag: 'fel'; readonly mening: string };
/** `hamta` och `ladda` är till för provet: nätet och 3D-koden. */
export function skapaDockscen(yta: HTMLCanvasElement, underlag: Spelunderlag, vidLage: (lage: Spellage) => void,
  val?: { hamta?: typeof fetch; ladda?: () => Promise<Pick<typeof import('@scout/visning-scen3d'), 'skapaUppspelare'>> }):
  { spela(folj: readonly Vald[]): Promise<void>; stang(): void };

// spelruta.tsx och hogerruta.tsx. `spelas` är null när inställningarna saknas.
export function Spelruta(p: { vald: Vald | null; rutor: readonly Ruta[]; urval: Urval; spelas: Spelunderlag | null }): ReactNode;
export function Hogerruta(p: { ruta: Ruta | null; rutor: readonly Ruta[]; urval: Urval; spelas: Spelunderlag | null; onTillKartan: () => void; ref?: Ref<HTMLDivElement> }): ReactNode;

// ytor/studio/filer.ts: början på adressen, bara på den egna adressen, som RUMSBILDER
export const lasFiler: (miljo?: Miljo) => { bord: string | null; rum: string | null; docka: string | null };
```

- **Under `DOCKFILER`** ligger `docka.glb` och en fil per väg, med namnet ur `filnamn`. Startprogrammet sätter `/lokala-filer/docka/`.
- **Till klickprovet:** ytan har `data-scen` (`laddar`, `klar`, `fel`), `data-spelning` (`Spellage.slag`), `data-spelade` (filnamnen i följden, med blanksteg emellan) och `data-varv`, som räknas upp när en följd är klar. Alla skrivs i samma rendering.

## 4. Prov

Flyttade ur de gamla repona: 0 fall. **S** = ska ses falla en gång.

| Fil | Nytt | Fall |
|---|---|---:|
| `3-rorelser/prov/grannar.test.ts` | **S** Kort 1 till plats 7 följs av dealerns kort 1 och sedan kort 2 till plats 1. Första och sista har en granne, alla andra två. Hål, bortvalda och högre nivå hoppas över. Ett kort i delar: dra, ge, hem. Vägen som möter väljs. Mot standard-1: från *till skon* till sista spelarkortet möts varje par | 6 |
| `3-rorelser/prov/leden.test.ts` | Handens tidigare kort ligger, och ett kort som följden själv lägger ligger inte i förväg. Vändning och insamling tar rätt kort. **S** Olika ankare och olika version delar följden. Varje klipp i standard-1 får ett eget filnamn, utan tecken som stör i en adress | 4 |
| `3-rorelser/prov/dockscen.test.ts` | Med påhittad scen och hämtning: **S** inget hämtas före första `spela`. En rörelse som saknas, är trasig eller hänger: resten spelas och namnet sägs. Dockan saknas: korten läggs. 3D-koden saknas eller hänger: `fel`, och nästa försök går. Bara det som spelades står som spelat. **S** Det senaste trycket vinner. `stang` mitt i en hämtning startar inget | 7 |
| `ytor/studio/prov/sidor.test.ts`, `proxy.test.ts`, `miljo.test.ts`, `utbud.test.ts` | Steg 3 och 4 har regeln för 3D, och bara steg 4 har frågor. Den nya inställningen: rätt form, fel form, tom | 0 nya, ändrade |
| `prov/klick/startprogram/filerna.test.ts`, `webben.test.ts`, `prov/klick/start.test.ts`, `prov/klick/dockmappen.test.ts` | Dockan och en rörelse lämnas ut, ett okänt namn ger 404, och ett fel nämner aldrig mappen. Namnet är detsamma som `filnamn` i studion. Provgiven landar på kortets plats | 3 |
| `prov/klick/startat/sidan/spela-pa-kartan.ts`, ett fall i `start.test.ts` direkt efter steg 3 | Ingen begäran till `/lokala-filer/` före trycket. *Kort 1 till plats 4* spelas klart. *Spela med grannarna* ger plats 3, 4 och 5 i den ordningen. **Konsolen är tom.** Därefter svarar en rörelse 404: raden säger vilken, och kartan går att använda. Väljs en annan ruta döljs bilden och raden. 320 px utan `brister` | 1 |

- Klickprovet väntar på `data-varv` och `data-spelade`, aldrig på en tid, och ska ta under tio sekunder. Konsolen läses före 404-steget, för Chrome skriver själv en rad om det.
- `start.test.ts` körs inte lokalt. Stegen provas från en tillfällig fil utanför repot, och CI kör filen.
- Skyddet av sidan ändras inte. Provet från 5d, att en utloggad och bolagets konto inte får någon ruta, gäller fortfarande.

## 5. Beroenden och gränser

- `ytor/studio/package.json`: `@scout/innehall-rigg`, `0.0.0`, för läsaren av bakade filer. Bara `./bakfil`, aldrig figurmodellen. Låsfilen med `npm install --ignore-scripts --no-audit --no-fund`.
- `granser.json`: ingen ändring. Startprogrammets paket har redan allt.

**Till ledaren**

- **I molnet är spelrutan tom** tills `DOCKFILER` finns eller dockan läses ur databasen. Kartan fungerar som i 5d.
- **Dockan ur databasen:** 5.2 leverans 6-kontrakt låter en scen bära rörelserna med mål, ankare och adress. När den är inne och en scen med docka finns byts `dockfiler` mot de adresserna. Då behöver steg 3 veta vilken scen eller dealer som gäller, och det hör till 6.2-1.
- **Säkerhetsregeln:** steg 3 släpper nu fram det som 3D behöver, som förplanen säger. Skyddet av sidan är detsamma.
- **Delade filer:** `prov/klick/start.ts`, `start.test.ts`, `prov/klick/LAS-MIG.md`, `ytor/studio/package.json`, `ytor/studio/LAS-MIG.md` och låsfilen kan krocka vid intaget. Raderna står i kvittot.
- **`ytor/studio/filer.ts`** står inte i ledets lista, men dockans adress hör hemma bredvid bordets.

## 6. Delarna

| Del | Skriver i | Först av allt |
|---|---|---|
| `rakningen` | `grannar.ts`, `leden.ts`, deras prov, `texter/kartan.ts`, `sidor.ts`, `filer.ts`, studions prov av dem, `package.json`, låsfilen, `ytor/studio/LAS-MIG.md` | Beroendet, typerna och signaturerna i avsnitt 3, `lasFiler` och orden. De andra läser dem |
| `spelrutan` | `dockscen.ts` med prov, `spelruta.tsx`, `hogerruta.tsx`, `kartan.tsx`, `page.tsx` | `dockscen.ts` mot typerna, med påhittad scen |
| `startprogrammet` | `prov/klick` | Filerna under `/lokala-filer/docka/` med namnen ur avsnitt 3. Klickprovet sist, när de andra är klara |
