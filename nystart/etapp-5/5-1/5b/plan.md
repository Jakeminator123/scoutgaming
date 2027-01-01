# PR 5b: klicka ett kort

**Slutsats:** omkring 1 000 rader med prov (skattat; förplanen sa 940), i tre delar. I den grå studion trycker utvecklaren på en ruta, kort gånger plats, och dockan delar just det kortet vid bordet som redan visas. Det som saknas står i klartext. Bara läsning: ingen rutt, ingen databasfil, inget nytt beroende, ingen ändring i `granser.json`.

**Förutsättning:** *Spela på kartan* (PR 5e, #1528) är inne i grenen. Därifrån kommer `leden.ts`, `dockscen.ts`, `DOCKFILER`, provdockans filer och flaggan `--docka`. Inget av det byggs en gång till. Saknas den går typkontrollen inte igenom.

## 1. Innehåll

Allt utan mapp ligger i `ytor/studio/app/(studion)/4-gra-studio/`.

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `kortval.ts` | Ren kod: rutorna i rutnätet ur kartans rutor, och namnet på varje väg | 90 | rakningen |
| `saknas.ts` | Ren kod: det som saknas, i grupper, det som krävs först | 80 | rakningen |
| `ytor/studio/texter/gra-studio.ts` | Orden. `korten` och `dealerKommer` byts ut | 50 | rakningen |
| `3-rorelser/prov/underlag.test.ts` | En rad: också steg 4:s `page.tsx` får läsa kartans underlag på servern | 2 | rakningen |
| `ytor/studio/LAS-MIG.md` | Avsnittet *Steg 4* | 25 | rakningen |
| `dockan.ts` | Utan React: ger `skapaDockscen` den scen som redan visas, i stället för en egen | 70 | rutnatet |
| `dockhallaren.ts` | `useDockan`: en docka för hela sidan, läget och varvet | 50 | rutnatet |
| `korten.tsx`, `vagval.tsx` | Hand 1 eller 2, rutnätet, övriga rutor, vägarna som knappar, och raden om vad som hände | 160 | rutnatet |
| `tackning.tsx` | *Det som saknas* | 50 | rutnatet |
| `gra-studio.tsx`, `valj.tsx`, `page.tsx` | Kopplar ihop. Raden under *Dealer* | 40 | rutnatet |
| `prov/klick/startat/sidan/klicka-kort.ts`, `studion.test.ts`, `prov/klick/LAS-MIG.md` | Klickprovet | 110 | klickprovet |
| Prov, avsnitt 4 | | 260 | rakningen, rutnatet |

**Avgöranden**

1. **Rutnätet är kartans.** `Rutnat`, `Rutrad` och `Forklaring` läses ur `3-rorelser`, med samma tangenter. Raderna går därför från plats 1 till 7, inte 7 till 1 som i förplanen: två rutnät åt olika håll i samma studion förvirrar.
2. **Ett tryck på en ruta spelar den hela given,** från skon till skon. Finns ingen sådan spelas rutans första väg, ur `forstaVagen`. Sedan står rutans alla vägar som knappar under rutnätet: *Hel giv*, *Överlapp*, och för de andra var handen börjar och slutar. Varje knapp spelar sin väg. Antalet skrivs inte i rutan, av samma skäl som på kartan.
3. **Händerna är 1 och 2 och dealerns.** Övriga rutor är titta, vänd, dela till hand 2 och samla in. Hand 3 och 4 går inte att trycka på (5c väntar på ägaren), men står under *Det som saknas*.
4. **En ruta utan rörelse** är ihålig, som på kartan. Ett tryck säger *Rörelsen finns inte än* med rutans namn, och inget hämtas.
5. **Det som saknas** räknas ur kartans underlag, alltså kontraktet mot listan. Det läses på två ställen utan att trycka på en ruta: en mening under *Dealer*, som alltid syns, och hela listan under *Visa mer*. Där står först det en runda kräver, sedan resten, grupperat så att det går att läsa. Listan säger namn, aldrig en andel. Den gäller dockan. Under *Film* står i stället att det som saknas bland filmklippen inte visas här än.
6. **Korten och listan ligger under *Visa mer*,** som förplanens tabell säger. Meningen under *Dealer* säger att man hittar dem där.
7. **Ingen andra spelare.** `dockscen.ts` öppnar en egen scen. `dockan.ts` ger den i stället den öppna, genom argumentet `ladda`. Reglerna följer med: det senaste trycket gäller, en rörelse som inte kommer på 15 s räknas som saknad, och dess kort läggs ändå. Att stänga tar bort dockan och korten, aldrig scenen. Blir dockan klar efter det tas hon bort direkt.
8. **Inget nytt hämtas före trycket.** Dockan och rörelsen hämtas då, och sedan står hon kvar. *Film*, en ny nivå och en lämnad sida tar bort henne.
9. **Under *Film*** står *Välj Docka för att dela ett kort* i stället för rutnätet. Filmrutan lägger egna kort på samma bord.
10. **Till webbläsaren** går bara rutorna som visas, utan tagningar, avtryck, segment, kategori och mapp.

| Det här går fel | Det här händer |
|---|---|
| En rörelse saknas, är trasig eller hänger | Kortet läggs direkt. Raden säger vilken, med vägens namn när rutan har flera, och att kortet läggs ändå. Nästa tryck hämtar den igen |
| Dockans fil | Kortet läggs, och raden säger att dockan inte gick att hämta |
| Scenen är inte klar, eller har gått sönder | Rutan går att välja, och raden säger att bordet inte är framme. Resten av sidan fungerar |
| Ingen inställning för dockan, som i molnet i dag | Rutnätet, vägarna och *Det som saknas* syns. Raden säger *Dockan går inte att visa här än* |

**Lämnas:** hand 3 och 4 (5c). Hel hand, moment för moment, ljud, rutten och frågan `moment` i adressen (6b). Filmdealerns klipp, och det som saknas bland egna filmklipp och för en filmdealer (PR 8). Förplanens rad om egna filmklipp lovar det med 5b, men listan här räknas ur dockans rörelser. Byta förval och välja bort (6.2-1). Stega och hoppa till sista rutan: förplanens klickprov nämner det, men provet väntar i stället på att rörelsen är klar.

## 2. Det ägaren kan se

```
node prov/klick/start.ts --port 4840 --docka <mapp med den lätta dockan och de bakade filerna> --filer <mapp med bord.glb>
```

Utan mapparna visas provdockan vid provbordet. Hon har hela givar för hand 1 och för sig själv. För resten läggs kortet, och raden säger vilken rörelse som inte gick att hämta. Logga in på `http://localhost:4840/logga-in` med Scoutkontot, välj *Utvecklare* och öppna steg 4, *Grå studio*.

1. Under *Dealer* står om något som en runda kräver saknas.
2. Tryck *Visa mer* och på *Kort 1 till plats 4*: dockan kommer fram och ger kortet.
3. Tryck på *Överlapp* eller en annan väg under rutnätet.
4. Välj *Hand 2*, och läs *Det som saknas*.
5. Samma sak med tangentbordet (Tab in, pilarna, Enter), och på 390 punkter, där scenen följer med överst.

## 3. Dörrar

Inget pakets `exports` ändras. Mellan delarna:

```ts
// kortval.ts, ren kod som når webbläsaren. Ruta, Vag och Urval kommer ur 3-rorelser/karta.ts, Vald ur grannar.ts
export const URVALET: Urval;                                                  // { bara: 'allt', hogstaNiva: null }
export const HANDERNA: readonly [1, 2];
/** Rutorna i steg 4: hand 1 och 2 och dealerns. Utan tagningar. */
export function kortrutor(rutor: readonly Ruta[]): readonly Ruta[];
/** Den hela given, annars den första vägen. Null när rutan inte har någon rörelse. */
export function forvaldVag(ruta: Ruta): Vag | null;
export type Vagnamn = { readonly slag: 'hel-giv' | 'overlapp' } | { readonly slag: 'mellan'; readonly fran: string; readonly till: string };
export function vagnamn(ruta: Ruta, vag: Vag): Vagnamn;

// saknas.ts, ren kod
/** `platser` och `kort` är tomma när målet inte har dem. En grupp är alltid hel: varje plats gånger varje kort saknas. */
export type Saknadgrupp = {
  readonly kravs: boolean; readonly handling: Handling; readonly hand: number | null; readonly riktning: 'ut' | 'in' | null;
  readonly platser: readonly number[]; readonly kort: readonly number[];
};
export function detSomSaknas(rutor: readonly Ruta[]): readonly Saknadgrupp[];

// dockan.ts. Dockscen och Spellage kommer ur 3-rorelser/dockscen.ts
export function skapaDockan(uppspelare: Uppspelare, dockfiler: string, vidLage: (lage: Spellage) => void, val?: { hamta?: typeof fetch }): Dockscen;

// dockhallaren.ts. `spela` är null när det inte går att spela. 6b läser samma docka
export type Dockhallare = { readonly lage: Spellage; readonly varv: number; readonly spela: ((folj: readonly Vald[]) => void) | null };
export function useDockan(uppspelare: Uppspelare | null, dockfiler: string | null, vald: boolean): Dockhallare;

// sidans delar
export function GraStudio(p: { utbud: Utbud; bordsfil: string | null; dockfiler: string | null; rutor: readonly Ruta[]; saknas: readonly Saknadgrupp[] }): ReactNode;
export function Korten(p: { rutor: readonly Ruta[]; dockan: Dockhallare; dockaVald: boolean; harDockfiler: boolean }): ReactNode;
export function Tackning(p: { saknas: readonly Saknadgrupp[]; dockaVald: boolean }): ReactNode;
```

**Till klickprovet** har `Korten` `data-spelning` (`Spellage.slag`), `data-spelade` (filnamnen) och `data-varv`, som räknas upp när det är klart. Alla skrivs i samma rendering.

## 4. Prov

Flyttade ur de gamla repona: 0 fall. **S** = ska ses falla en gång.

| Fil | Nytt | Fall |
|---|---|---:|
| `4-gra-studio/prov/kortval.test.ts` | Mot kartans underlag: **S** varje ruta har lika många vägar som listan, med olika namn. Förvalet är den hela given när den finns. Ingen ruta för hand 3 eller 4. Inget avtryck och ingen tagning skickas. **S** En rörelse som inte kom sägs med sin väg | 4 |
| `4-gra-studio/prov/saknas.test.ts` | Grupperna ger tillbaka precis de rutor som är hål, varken fler eller färre. **S** Tas en rörelse som krävs bort ur underlaget står den först, med sitt namn. Inget som saknas ger en tom lista | 3 |
| `4-gra-studio/prov/dockan.test.ts` | Med påhittad scen och hämtning: inget hämtas före första `spela`, och dockan hämtas en gång. En rörelse som ger 404: kortet läggs och namnet sägs. **S** `stang` tar bort dockan och korten men stänger inte scenen, och en docka som blir klar efter det tas bort | 3 |
| `prov/klick/startat/sidan/klicka-kort.ts`, ett fall i `studion.test.ts` efter *Spela på kartan* | 390 punkter och nivån *Enkel*. Ingen begäran till dockans filer före trycket. Med tangentbordet till *Kort 1 till plats 1*, sedan plats 4 och 7: `data-spelade` stämmer, och bilden är en annan än det tomma bordet. **Konsolen är tom.** Sedan hand 2: rörelsen ger 404, raden säger vilken, och *Välj bord* fungerar fortfarande. `brister` är tom. Under *Film* visas inte dockans lista | 1 |

- Att en rörelse hänger och att det senaste trycket gäller prövas redan i `dockscen.test.ts`, och skyddet av sidan i `studion.test.ts`.
- Klickprovet väntar på `data-varv`, aldrig på en tid, och läser attributen och bilden i samma anrop. Bildernas klocka går fyra gånger fortare i fallet. Det ska ta under tio sekunder.

## 5. Beroenden och gränser

Inget nytt i `package.json`, låsfilen eller `granser.json`. `innehall/rigg` kom med 5e.

**Till ledaren**

- **Ta in `main` i grenen före bygget.** #1528 ligger på `main` men inte i grenen när planen skrivs. Utan den kan delarna bara skriva mot signaturerna.
- **En rad i `3-rorelser/prov/underlag.test.ts`** ändras, fast mappen är ett annat leds. Provet tillåter bara steg 3:s sida att läsa underlaget. Regeln att listan stannar på servern är kvar.
- **En dörr som vore bättre, i `3-rorelser/dockscen.ts`:** `skapaDockspel(uppspelare: Uppspelare, dockfiler: string, vidLage: (lage: Spellage) => void, val?: { hamta?: typeof fetch }): Dockscen`, som `skapaDockscen` själv använder. Då försvinner `dockan.ts` och dess typomvandling för ytan, som scenen redan har.
- **I molnet delar dockan inget** förrän `DOCKFILER` finns eller dockan läses ur databasen, som för 5e.
- **Delade filer:** `ytor/studio/LAS-MIG.md`, `prov/klick/LAS-MIG.md` och `studion.test.ts` ändras också av tagningsplanen (6.8-3). Raderna står i kvittot.

## 6. Delarna

| Del | Skriver i | Först av allt |
|---|---|---|
| `rakningen` | `kortval.ts`, `saknas.ts` med prov, `texter/gra-studio.ts`, raden i `underlag.test.ts`, `ytor/studio/LAS-MIG.md` | Typerna och signaturerna i avsnitt 3, och orden. De andra läser dem |
| `rutnatet` | `dockan.ts` med prov, `dockhallaren.ts`, `korten.tsx`, `vagval.tsx`, `tackning.tsx`, `gra-studio.tsx`, `valj.tsx`, `page.tsx` | `dockan.ts`, som inte behöver den första delen |
| `klickprovet` | `klicka-kort.ts`, en testrad i `studion.test.ts`, `prov/klick/LAS-MIG.md` | Stegen mot attributen i avsnitt 3. Körs när de andra är klara |
