# 6.6-F2: handprovet, en färdig pose i uppspelaren och mätningen av armbågen

**Slutsats:** tre delar, omkring 600 rader med prov (skattat, förplanen sa 350). Uppspelaren får två funktioner och riggen en ny dörr. Armbågen är provmätt med ett tillfälligt skript: på en persons docka blir 2 till 15 procent av det begärda av, så gränsen i förplanen ser inte ut att nås.

## 1. Innehåll

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `innehall/rigg/handprov.ts` | Ny dörr: släpper ut `handFaults`, `handledensFel`, `HANDLED` och typen `Fault` ur `figur/hand-rule.ts`. Inget annat | 5 | riggen |
| `innehall/rigg/avlas.ts` | Ny, ut genom `./figur`: läser av en ställd figur som en `Stallning`. Flyttad ur `baka.ts` | 35 | riggen |
| `innehall/rigg/baka.ts`, `figur/index.ts` | Använder och släpper ut `avlasare`. Samma bakade filer, så `KODVERSION` står kvar | 10 | riggen |
| `innehall/rigg/package.json`, `LAS-MIG.md` | Dörren, avläsningen och kommandot för armbågen | 25 | riggen |
| `granser.json` | Raderna i avsnitt 5 | 3 | riggen |
| `innehall/rigg/prov/handprov.test.ts`, `prov/avlas.test.ts` | Avsnitt 4 | 80 | riggen |
| `innehall/rigg/prov/armbagen.ts` | Mätningen, som funktion och kommando | 120 | armbagen |
| `innehall/rigg/prov/armbagen.test.ts` | Avsnitt 4 | 50 | armbagen |
| `innehall/rorelser/package.json` | En rad sist i `exports`: `./prov/provspar`. Bara prov får läsa prov, det fäller `granser.ts` | 1 | armbagen |
| `visning/scen3d/typer.ts`, `index.ts` | `Pose`, `Posedel`, `Skarmpunkt`, `visaPose` och `punkt`, i egna rader sist i sina typer och listor | 60 | visningen |
| `visning/scen3d/dockspelare.ts`, `platser.ts` | Posen mitt i ett förlopp. Skalan på skärmen vid en punkt | 45 | visningen |
| `visning/scen3d/prov/pose.test.ts`, fall i `dockspelare.test.ts` och `platser.test.ts`, `LAS-MIG.md` | Avsnitt 4 | 140 | visningen |
| `prov/klick/kontrakt.ts`, `sida/dealern.ts`, `startat/bordet/dealern.test.ts` | Ett fall i Chrome. `sida/bordet.ts` bara om det behövs | 40 | visningen |

**Avgöranden**
- **En färdig pose är en `Stallning`, inte svaret från `poseOfFrame`.** Det svaret är punkter, och bara figurmodellen kan göra leder av dem. Studion kör `figur.pose(poseOfFrame(...))`, läser av med `avlasare` och skickar in ställningen. Därför följer `avlasare` med här. Avviker från förplanens ord men håller dess gräns.
- **Blickpunkten skickas med i posen.** Den är ingen led, så uppspelaren kan inte veta var den är.
- **`punkt` svarar också med hur många meter en punkt på skärmen är.** Utan det går ett drag inte att räkna om till en flytt.
- **`visaPose` stannar rörelsen.** `stall` och `fortsatt` går tillbaka till förloppet, och `spela` börjar från posen som syns. Korten på bordet ligger kvar. Kortet i handen visas med baksidan.
- **`Docka` får inget nytt.** Den som inte använder tillägget ändrar inget.

**Lämnas till senare**

| Vad | Var |
|---|---|
| Drag, ångra, *Spela*, *Jämför*, och personens tillägg till posen (`tillagget` i `baka.ts`) | 6.6-1 |
| Vridtillägget för armbågen, som görs i games först | 6.6-3 |
| Mätning på ägarens rörelsepaket och en riktig docka | Ledaren, före 6.6-3 |

## 2. Det ägaren ser

Inget. Provsidans scen Dealern ser ut som förut.

## 3. Dörrar

```ts
// @scout/innehall-rigg/handprov: når aldrig webben, bordets klient eller uppspelaren
export { HANDLED, handFaults, handledensFel } from './figur/hand-rule.ts';
export type { Fault } from './figur/hand-rule.ts';

// @scout/innehall-rigg/figur, ny rad
/** Läser av figuren som den står. Samma lednamn och former som i en bakad fil. */
export function avlasare(figur: Figure): (kort: Stallning['kort']) => Stallning;

// @scout/visning-scen3d
export type Pose = { readonly stallning: Stallning; /** Punkten hon ser på, i meter. */ readonly blick?: Punkt };
export type Posedel = 'hand' | 'armbage' | 'blick';
/** CSS-punkter från ytans övre vänstra hörn. `meter` är en CSS-punkts längd på det avståndet från kameran. */
export type Skarmpunkt = { readonly x: number; readonly y: number; readonly meter: number };

export type Uppspelare = {
  // ... som förut, och sist:
  /** Visar en färdig pose på dockan som står framme. Kastar en mening som går att visa, och då är inget ändrat. */
  visaPose(pose: Pose): void;
  /** Null utan docka, utan yta, bakom kameran, och för blicken när posen inte har någon. `sida` är null för blicken. */
  punkt(del: Posedel, sida: 'R' | 'L' | null): Skarmpunkt | null;
};
```

`skapaUppspelare` läses av studions sida 4, `prov/klick/sida/bordet.ts` och två prov i `visning/scen3d`. Typen `Uppspelare` läses också av `prov/klick/kontrakt.ts`, med `Pick`. Ingen gör en egen `Uppspelare`, så två nya fält kräver ingen ändring där. Bordets klient läser inte scenen än.

## 4. Prov

Inget prov flyttas ur de gamla repona. Alla är nya.

| Prov | Faller om |
|---|---|
| `handprov`: dörren har precis tre värden, och de är samma som i den speglade filen | Dörren räknar själv eller släpper ut mer |
| `granser.json` har figurmodellen, bakningen och `handprov.ts` i raderna för webben, bordets klient och uppspelaren | Någon tar bort spärren |
| `avlasare`: den avlästa ställningen på en ny figur ger samma plats för varje led, och formerna följer med. Bakningens prov är gröna utan ändring | Studion visar något annat än det som bakas |
| En ruta genom `poseOfFrame`, `avlasare` och `laddaDocka`: händer och armbågar hamnar inom 0,1 mm från figuren | Posen inte går att visa som den är |
| `visaPose` mitt i en rörelse stannar den, lagda kort ligger kvar, och `stall`, `fortsatt` och `spela` går vidare rätt | Förloppet tappar sin ruta eller ett kort |
| `visaPose` i vila behåller kort som lagts med `lagg`. En pose för en annan docka kastar, och hon står kvar | Bordet töms, eller hon står halvt |
| `punkt`: hand, armbåge och blick, båda sidor, dator och telefon. En flytt på `meter` längs bilden flyttar en CSS-punkt. Null i varje fall ovan | Handtaget hamnar bredvid handen |
| I Chrome: bilden ändras efter `visaPose`, och på handens punkt syns handens färg | Scenen inte ritar om |
| Armbågen: median och kvartiler på kända tal. Tre rörelser ger över hälften på den neutrala dockan och under hälften på en person | Beslutet inte gäller längre, till exempel efter ett nytt intag ur games |

**Mätningen av armbågen.** `node innehall/rigg/prov/armbagen.ts` skriver tabellen. Flytten är 5 cm, med `justera` och `matJustering`, var tionde ruta där armen är fri, båda armarna.

| Val | Skäl |
|---|---|
| Rörelser: tre spår ur provdockan, och hel giv till de sju platserna (kort 1 och 2), ett överlapp och en marker ur `provspar.ts` | Den frysta kopian av games har bara namn och avtryck på sina rörelser, inga rutor (läst). Paketet öppnas inte |
| Två dockor: neutral, och person med bakningens tillägg | Dealrarna är personer, så **personen avgör** |
| Två riktningar: längs cirkeln som armbågen kan gå på, och rummets tre axlar | Längs cirkeln är det bästa som går. Räcker inte det räcker inget |
| Först medianen per rörelse, sedan medianen och kvartilerna över rörelserna | En lång rörelse väger inte mer |

Provmätt för planen, längs cirkeln: person 0,02 på 16 rörelser och 0,15 på provdockans tre, neutral 0,96 och 0,86. Byggaren mäter om och skriver sina egna tal i kvittot.

**Körs lokalt:** `npm run typer`, `npm run lint`, `npm run granser`, `npm run form`, `node verktyg/repo.ts`, `node verktyg/prov.ts` för `visning/scen3d`, `innehall/rigg`, `innehall/rorelser`, `innehall/dockor` och `ytor/studio`, och sist `node --test prov/klick/startat/bordet/dealern.test.ts`. Resten lämnas till CI.

## 5. Beroenden och gränser

Inga nya beroenden, och låsfilen är orörd. I `granser.json`, under `nar_aldrig`:

- `innehall/rigg/handprov.ts` sist i raderna `spel/*/klient` och `ytor/webb`.
- En ny rad sist: `"visning/scen3d/index.ts": ["innehall/rigg/figur", "innehall/rigg/baka.ts", "innehall/rigg/handprov.ts"]`. I dag fälls en väg genom uppspelaren först när webben eller klienten läser den, och det gör ingen än. Raden gäller bara dörren, så studion kan få egna filer i mappen. Provad: noll brott på dagens kod, och den fäller en nådd fil.

**Till ledaren**
1. Nås inte gränsen visas inte *Armbåge* i 6.6-1, och 6.6-3 behövs. Talen kommer ur påhittade rörelser och provdockan.
2. Bakningen lyfter en hand som hamnar under filten. `visaPose` gör inte det, så en låg hand kan skilja några mm från den bakade filen. 6.6-1 avgör om lyftet också behövs där.
3. Delade filer: `granser.json`, `package.json` i riggen och rörelserna, `visning/scen3d/index.ts` och `typer.ts`, och `prov/klick/kontrakt.ts`. Varje ändrad rad skrivs i kvittot.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `riggen` | `innehall/rigg` utom `prov/armbagen*`, och `granser.json` | Inget. Skriver först av allt `avlas.ts` och raden i `figur/index.ts` |
| `visningen` | `visning/scen3d`, och de namngivna filerna i `prov/klick` | Bara `avlasare`, till provet i `pose.test.ts` |
| `armbagen` | `innehall/rigg/prov/armbagen.ts` och `armbagen.test.ts`, `innehall/rorelser/package.json` | Inget |

Inget behöver flyttas till nästa leverans.
