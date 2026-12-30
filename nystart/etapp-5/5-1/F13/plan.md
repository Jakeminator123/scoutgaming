# F13: härledningen

**Slutsats:** ett nytt paket, `innehall/rorelser`, i två delar. Omkring 800 rader med prov (skattat). Inget nytt beroende. Regeln är provad i en tillfällig kod mot games riktiga spår, och den räcker till alla lägen på bordet.

| Prövat i förväg (alla kort 1 till 7, hand 1 till 4, plats 1 till 7, ur platsens kort 1) | Utfall |
|---|---|
| Spåren mot avtrycken i games `bank.json` | Alla stämmer. Spåren ligger inte i den frysta kopian (se *Till ledaren*) |
| Hemvägen till skon, med flytten borttonad till noll | Går för alla. Givens första ruta, handbytet och sista rutan är orörda, så ankarna håller |
| Rak väg till målet | Kortet går över en insatsring i 40 av 196 fall |
| Minsta omväg, sökt ur bordets mått | Hittas i alla 196. Störst 96 mm, till plats 1 hand 2 |
| Handens fart | Högst 61 mm per ruta. Källan har högst 42 |

Det visar siffrorna, inte hur det ser ut. Dockan prövar det först i F10.

## 1. Innehåll

| Fil i `innehall/rorelser/` | Gör | Rader | Del |
|---|---|---:|---|
| `package.json`, `LAS-MIG.md` | Dörrarna, och reglerna nedan | 60 | A |
| `format.ts` | Typerna för spår och rörelse. `Spar` har samma fält som `figur/spar.ts` i riggen, så att F10 kan lämna över spåret som det är | 90 | A |
| `kontroll.ts` | Prövar en rörelse: hela rutor, ändliga tal, 21 punkter per hand, rutorna i ordning, kortet stilla efter landningen. Varje brist är en mening | 110 | A |
| `harled.ts` | Flyttar ett kort med handen, och spelar en marker baklänges | 170 | B |
| `omvag.ts` | Söker den minsta omvägen runt ringarna. Intern | 90 | B |
| `prov/` | Avsnitt 4 | 280 | A, B |

**Så räknas ett flyttat kort**

1. Flytten är målets plats minus kortets plats när källan landar. Den gäller också kort 1, för games kort 1 ligger upp till 61 mm från sin plats i `platser.ts`.
2. Flytten tonas in från handbytet till landningen och bort från rutan efter landningen till två rutor före slutet. Höger hand och kortet följer hela flytten och armbågen halva. Når armen inte följer axlarna med, som i games `rack.ts`. Vänster hand, huvud och blick är källans.
3. **Hem till skon:** källan är en hel giv, A2.3 till A2.3. Kortet ligger kvar på målet i alla rutor efter landningen.
4. **Hem till handbytet:** källan är ett överlapp, A2M till A2M. När källans kort byts mot nästa kort ur skon gäller källans kort igen, orört.
5. Kommer kortet närmare den egna ringen än `ringar.friRadie`, eller en annan ring när det är under 10 mm högt, läggs en mjuk omväg till. Den minsta som går fritt väljs. Games har omvägen som utskrivna tal per plats. De skulle inte följa med när platserna ändras.
6. Källans takt är orörd, och källan ändras aldrig.

**Baklänges:** rutorna i omvänd ordning, ankarna och riktningen omvända, och rutan där markern ligger räknad från andra hållet. Gäller bara *ut*, för marker och försäkring.

**Nekas med ett fel i klartext:** en källa som själv är framräknad, en källa utan landning, ett mål som är vridet mer än 0,5 grader mot källan, och ett mål som ingen omväg når. Hellre stopp än en hand som släpper fel.

**Lämnas med flit**

| Vad | Till |
|---|---|
| Intaget av games spår: tempo, vila, ankarnas versioner, överlappets skarv (`utstrackt`), rutan där markern landar | 5a |
| `lagring.ts`, listan över klipp, rättighet och ursprung | 5a, F6 |
| Prov på dockan: grepp, armbåge, hand mot filt | F10 |
| Delning, dealerns kort 1 och 2, insamling | Räknas inte fram. 5a |
| Krock med andra kort som redan ligger | F10 tittar, 5b visar |

**Blir det över 1 500 rader:** `kontroll.ts` krymps till det `harled.ts` behöver, och resten går till 5a.

## 2. Det ägaren kan se

Inget på en sida. På den egna datorn: `node verktyg/prov.ts innehall/rorelser`. Ett framräknat kort 2 syns på dockan först i F10 och PR 2.

## 3. Dörrar

```ts
// @scout/innehall-rorelser/format
export type Arm = { s: number[]; e: number[]; w: number[]; p: number[][] };          // axel, armbåge, handled, 21 punkter
export type Spelkort = { c: number[]; l: number[]; n: number[]; b?: number[]; tumfas?: number; stack?: number; pinch?: number };
export type Sak = { slag: string; plats?: string; yaw?: number; antal: number; c: number[]; tumgrepp?: number };
export type Ruta = { R: Arm; L: Arm; h: number[]; g: number[]; hv?: number[]; hvSen?: number[]; ht?: number;
  a?: Record<string, number> | null; card?: Spelkort | null; bord?: Sak[] };
export type Spar = { hip: number[]; frames: Ruta[]; rests?: number; leavesShoe?: number; synligt?: boolean[] };
export type Ankare = { readonly namn: string; readonly version: string };
export type GjordUr = { readonly rorelse: string; readonly version: number; readonly satt: 'flyttat kort' | 'baklänges' };
export type Rorelse = {
  readonly id: string; readonly version: number; readonly namn: string;
  readonly handling: string;                       // listan över handlingar är spelets (F6)
  readonly plats: Plats | null; readonly hand: HandNr | null; readonly kort: number | null; // dealerns kort: plats och hand är null
  readonly riktning: 'ut' | 'in' | null; readonly bordsform: string;
  readonly fran: Ankare; readonly till: Ankare; readonly bilderPerSekund: number;
  readonly landning: number | null;                // kort och ut: första rutan där det ligger. In: sista rutan där markern ligger
  readonly handbyte: number | null;                // bara i en hel giv: där börjar klippet efter ett överlapp
  readonly gjordUr: GjordUr | null;                // null är inspelat
  readonly spar: Spar;
};
// @scout/innehall-rorelser/kontroll
export function provaRorelse(v: unknown): readonly string[];
// @scout/innehall-rorelser/harled
export type NyRorelse = { readonly id: string; readonly version: number; readonly namn: string };
export type Kortmal = NyRorelse & { readonly plats: Plats | null; readonly hand: HandNr | null; readonly kort: number; readonly lage: Kortlage };
export function flyttaKort(kalla: Rorelse, mal: Kortmal, matt: Bordsmatt): Rorelse;
export function baklanges(kalla: Rorelse, ny: NyRorelse): Rorelse;
```

`Plats`, `HandNr`, `Kortlage` och `Bordsmatt` kommer ur `@scout/innehall-bord/format`. Den som anropar hämtar målet med `kortplats('P2H1C2')`. Spårets fältnamn är games, eftersom figurmodellen läser dem.

## 4. Prov

**Ur games, omskrivna: 2 fall.** Ur `kortlagen.test.ts` 1 av 4: greppet håller till landningen, och nästa handbyte är orört. De andra tre gäller games egna listor. Ur `grannar.test.ts` bara regeln att kortet går fritt från ringarna.

**Nya.** Källorna är små spår som skrivs i kod (`prov/provspar.ts`): en hel giv, ett överlapp och en marker ut. Målen hämtas ur `platser.ts`, och inget prov skriver ut hur många klipp som finns.

| Prov | Så kan det falla |
|---|---|
| Varje plats, hand och kort i `platser.ts`, båda vägarna hem: kortet ligger på målet vid landningen och till slutet eller nästa kort | Handen släpper på fel ställe |
| Första rutan, handbytet och sista rutan är exakt källans | Dealern hoppar i ett ankare |
| Mellan två rutor rör sig handen aldrig mer än källans steg plus det som flytten och omvägen kräver. Efter landningen minskar flytten hela tiden | Vägen hem till skon hoppar |
| Tre fingertoppar har samma avstånd till kortet som i källan, fram till landningen | Kortet glider i handen |
| Överlappets nästa kort och vänster hand är källans | Flytten följer med in i nästa kort |
| Ringarna: fria på hela vägen. Ett mål utan hinder får ingen omväg. Ett mål mitt i en ring nekas | Kortet dras genom insatsen |
| Dealerns kort 4 ur kort 3 | Koden kräver en plats |
| Armens längd och avståndet mellan axlarna | Armen sträcks ut |
| Baklänges två gånger är originalets rutor. Markern ligger still till och med sin ruta | Markern syns två gånger |
| Varje nekande, och att källan är oförändrad (fryst i provet) | Fel släpps igenom |
| Kontrollen: en giltig rörelse, och en per brist | Ett trasigt spår når bakningen |

**En gång, utanför repot:** del B kör koden mot games riktiga spår och skriver utfallet i kvittot. På plats 3 till 5, hand 1, där games inte har någon omväg, ska handen och kortet i ett överlapp bli desamma som i games egen kod med samma källrutor, inom 0,1 mm (platserna är avrundade till 0,1 mm).

## 5. Beroenden och `granser.json`

`innehall/rorelser/package.json` har bara `@scout/innehall-bord`. Räkningen är plus och minus på punkter, så `three` behövs inte. I `package-lock.json` tillkommer bara det egna paketets rader.

I `granser.json` stryks tre rader ur `vantar`, inget annat: `"innehall/rorelser/format.ts"`, `"innehall/rorelser/kontroll.ts"` och `"innehall/rorelser/prov"`. Läsregeln för mappen finns redan.

**Till ledaren**

- **F10 behöver games spår.** De saknas i den frysta kopian `4819a13`, eftersom de aldrig ligger i Git. Ägarens egen mapp med games har dem, och alla avtryck stämmer med den frysta listan. Kopiera dem till en mapp utanför repot före F10.
- **Korten i hand 3 och 4 är 0,6 av full storlek på filten, men handen håller ett kort i full storlek.** Omvägen räknar med målets storlek. När kortet krymper är inte avgjort: 5c.
- Games kort har omkring 40 rutors hemväg. Tempot sätts i 5a, och härledningen följer det.
- Spår i games har personnamn i sina id:n och filnamn. Rörelsens id kommer alltid från den som anropar, aldrig från spåret.
- Mappen får inte läsa riggen. Att `Spar` passar `poseOfFrame` prövas därför med typkontrollen i F10.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| A: formatet | `package.json`, `LAS-MIG.md`, `format.ts`, `kontroll.ts`, `prov/{provspar,kontroll.test}.ts`, `granser.json`, `package-lock.json` | Inget. Skriver **först av allt** `package.json`, `format.ts` och `prov/provspar.ts` |
| B: härledningen | `harled.ts`, `omvag.ts`, `prov/{harled,omvag}.test.ts` | A:s första steg |
