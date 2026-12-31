# PR 5a-1: scenernas lagring och lås

**Slutsats:** omkring 1 300 rader med prov (skattat; ledaren räknade med 800), i två delar. Ingen databasfil, inget nytt yttre beroende och ingen ny låsklass. Skillnaden mot skattningen är proven med två samtidiga transaktioner och `frysDocka`, som behövs för att pröva en docka hela vägen.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `innehall/scener/format.ts`, `ur-rad.ts` | `Scenunderlag` får `docka` och `nyare`. Dockans två filer får ord | 55 | scenerna |
| `innehall/scener/kontroll.ts` | `scenbrister` och `provaScen` prövar en docka. Film nekas som förut | 60 | scenerna |
| `innehall/scener/lagring.ts` | Dealerlåset i `lasScenunderlag`, `frysDocka`, och det den delar med `frysStillbild` | 170 | scenerna |
| `innehall/dockor/format.ts`, `kontroll.ts`, `lagring.ts` | `Dealer`, `provaDealer`, `skapaDealer` | 95 | dealern |
| `innehall/rigg/lagring.ts`, en konstant i `format.ts` | `sparaRigg`: raden i `rigs` och filen `leder.json` i lagret `repo` | 70 | dealern |
| `tjanster/dealerworker/jobb/startinnehall/{dealern,id}.ts`, `startinnehall.ts` | Riggen och en neutral dealer | 50 | dealern |
| `granser.json`, fyra `package.json`, låsfilen, fyra `LAS-MIG.md` | Avsnitt 5 | 80 | båda |
| Prov | Avsnitt 4 | 720 | båda |

**Avgöranden**

1. **Låset.** I en skrivande transaktion läser `lasScenunderlag` först dealerns id ur scenversionen (raden är låst och ändras aldrig), tar dealerlåset delat och läser sedan allt i en ny fråga. I en läsande transaktion tas inget lås. En stillbild har ingen dealer och tar inget.
2. **K03.** Underlaget får `nyare`: numret på en senare version med godkänd dealer. `provaScen` svarar då *Scenen har fått en nyare version. Välj den igen.* Den som väntade på låset får alltså nej på den gamla versionen, och nästa försök får den nya hel. Det är en brist och inget kastat fel: `publiceraVersion` prövar nyckeln före `godkand`, så ett omförsök av något som redan är publicerat svarar fortfarande `upprepad`. Bristen ligger inte i `scenbrister`, så en ny körning av startinnehållet kan pröva en gammal version.
3. **En docka läggs ut** när dealerversionen är godkänd, båda dockfilerna och alla valda rörelser finns i det publika lagret, varje rörelse är bakad och `krav.handlingar` täcks. Bortvalda rörelser räknas inte. En dockfil som saknas och en som är raderad ger samma brist, för rollen `webb` ser inte skillnaden. `krav.tider` läses i 5a-2, med täckningen per plats och hand.
4. **`frysDocka`** (inte i förplanen) skriver scenversionen för en docka. Den tar personernas lås delat och dealrarnas **ensamt**, i id-ordning, för den nya dealern och dem som scenens tidigare versioner har. Sedan `lasFilerForPekare`, raden, `lasScenensFiler` (samma anrop som raderingen möter) och prövningen. Utan den hade låset och prövningen bara provats mot rader som provet skrivit själv.
5. **Riggens version** i scenens placering läses ur `studio.rigs`. Därför blir `innehall/scener` läsare av tabellen. Att i stället importera `innehall/dockor` hade dragit in `sharp` och `three` i webben.
6. **Dealerns `slug`** är `dealer-` och tolv tecken ur id:t, aldrig ur namnet: den går inte att ändra och hade överlevt en radering. De gamla reglerna för reserverade namn utgår därför.
7. **`person` har typen `null`** tills 6.3-F3 ger samtyckesprövningen. Ett annat värde nekas också i körningen. `agare` är alltid Scout.
8. **`skapaDealer` två gånger:** samma id och slag ger `fanns`, också när studion har bytt namnet. Ett annat slag ger `inaktuell`. Läget blir `draft`.
9. **Riggens namn och sökväg bär versionen** (`standardrigg-1`). En ändrad ledlista på samma version ger `inaktuell`, aldrig en tyst ändring.
10. **Databasproven för `skapaDealer` och `sparaRigg` ligger i `tjanster/dealerworker/jobb`,** hos den enda som anropar dem. Får `innehall/dockor` och `innehall/rigg` `@scout/prov-databas` flyttar alla deras 120 prov av 3D-filer till databasjobben i CI.

**Lämnas**

| Vad | Till |
|---|---|
| `sparaDockversion`, bakningens rad, läget `ready`, standard-1, täckningen, hela rundor, de tre låsta scenerna, `lagring` och `kontroll` i `innehall/rorelsescheman` | 5a-2 |
| Villkoret `ready` i bolagets val | 5.3 PR 3a |
| Film i `provaScen` | 4b och etapp 8 |
| `oppenBakning` | 6.3-3 |

**Blir det över 1 500 rader:** riggen och dealern i startinnehållet (omkring 130 rader med prov) flyttas till 5a-2.

## 2. Det ägaren kan se

Inget nytt på skärmen. Det som går att köra på den egna datorn, från repots rot:

```
node prov/databas/kor.ts innehall/scener
node tjanster/dealerworker/jobb/startinnehall.ts --filer <mapp utanför repot> --konto <Scoutkontots id>
```

Det första startar en egen databas och visar bland annat att två samtidiga ändringar aldrig ger en blandad scen. Det andra skriver två nya rader, om riggen och dealern: *inlagd* första gången och *fanns redan* nästa.

## 3. Dörrar

```ts
// @scout/innehall-scener/format (ändrad)
export type Dockrorelse = { readonly handling: string; readonly lage: 'klar' | 'obakad' | 'borta' | 'privat' };
export type Dockunderlag = { readonly godkand: boolean; readonly rorelser: readonly Dockrorelse[] };
// Scenunderlag får två fält. slag, bordsform och valtBordsform läses ur raderna, som förut:
//   docka: Dockunderlag | null      null för en stillbild och en film
//   nyare: number | null            en senare version med godkänd dealer

// @scout/innehall-scener/kontroll (samma signatur, och krav.handlingar läses nu)
export function provaScen(underlag: Scenunderlag, krav: { handlingar: readonly string[]; tider: Tider }): Scenprov & { readonly brister: readonly string[] };

// @scout/innehall-scener/lagring
/** Oförändrad signatur. I en skrivande transaktion tar den dealerlåset delat. Anroparen har redan tagit bolagets lås. */
export function lasScenunderlag(tx: Tx, sceneId: string, version: number, valtBord: string | null): Promise<Scenunderlag>;
/** Ny. Anroparen har tagit bolagens lås. 'ogiltigt' 422 vid en brist, 'inaktuell' 409 vid annat innehåll på samma version. */
export function frysDocka(tx: Tx, scen: {
  sceneId: string; version: number; dealer: { id: string; version: number; bakning: number }; schema: { id: string; version: number };
  bord: string; bakgrund: string; sko: string; slask: string; stol: string | null; stillbild: string | null; skapadAv: string;
}): Promise<'ny' | 'fanns'>;

// @scout/innehall-dockor/format, /kontroll och /lagring (nya)
export type Dealerslag = 'docka' | 'film';
export type Dealer = { readonly namn: string; readonly slag: Dealerslag; readonly person: null; readonly agare: 'scout' };
export function provaDealer(dealer: Dealer): readonly string[];
/** Rollen studio. Utan id får dealern ett nytt. */
export function skapaDealer(tx: Tx, dealer: Dealer & { id?: string }): Promise<{ id: string; utfall: 'ny' | 'fanns' }>;

// @scout/innehall-rigg/lagring (ny)
export function sparaRigg(tx: Tx, rigg: { id: string; filId: string }): Promise<'ny' | 'fanns'>;
```

## 4. Prov

Flyttade ur de gamla repona: 0 fall. Det enda som fanns var reglerna för dealerns reserverade namn, och de utgår (avgörande 6).

| Fil | Nytt eller ändrat | Fall |
|---|---|---:|
| `scener/prov/kontroll.test.ts` | Docka: ej godkänd, obakad, borta, privat, inga rörelser, saknad handling, `nyare`. Fallet *en docka nekas* skrivs om till film | 7 |
| `scener/prov/underlag.test.ts` | Slag och båda bordens form ur raderna. Raderad docka, telefondocka och rörelse. Inget lås i läsläge. Två fall skrivs om | 6 |
| `scener/prov/frys-docka.test.ts` | Ny, fanns, inaktuell. En brist rullar tillbaka allt. Rollerna `webb` och `dealerworker` nekas. En fil som begärs bort samtidigt | 6 |
| `scener/prov/publicering-samtidigt.test.ts` | **K03, två anslutningar.** Publiceraren först: den gamla hel, och den som skriver väntar och ser sedan spelet. Skrivaren först: publiceraren väntar, får nej på den gamla och sedan den nya hel. Två publicerare väntar inte på varandra. Byte av dealer mellan versionerna. En stillbild väntar inte | 5 |
| `scener/prov/hela-vagen.test.ts` | En docka läggs ut. Ett annat bolag får `scen_ej_tilldelad`, och en roll utan rätt `nekad`. `laggUt` tar bolagets lås före underlaget | 3 |
| `dockor/prov/kontroll.test.ts` | Namn, slag, person, ägare | 2 |
| `dealerworker/jobb/dealern.test.ts` | `skapaDealer` och `sparaRigg`: ny, fanns, inaktuell, fel roll, `slug` utan namnet, filens avtryck mot kvittot | 7 |
| `dealerworker/jobb/startinnehall.test.ts` | Två körningar ger samma rader. Fyra fall ändras, för riggen registrerar en fil i lagret `repo` | 1 |

Fixturens filer ligger i ett privat lager. Provens hjälpfil lägger in publika kopior; `prov/fixtur` rörs inte. Allt körs med `node prov/databas/kor.ts <mapp>`, en mapp i taget, och `node verktyg/prov.ts innehall/dockor`.

## 5. Beroenden och gränser

- `granser.json`: ur `vantar` stryks `innehall/dockor/{format,kontroll,lagring}.ts` och `innehall/rigg/lagring.ts`. `studio.rigs` får läsaren `innehall/scener`.
- `innehall/scener`: `@scout/innehall-personer`. `innehall/dockor`: `@scout/grund-databas` och tre exporter. `innehall/rigg`: `@scout/grund-databas`, `@scout/grund-filer` och `./lagring`. `tjanster/dealerworker`: `@scout/innehall-dockor` och `@scout/innehall-rigg`. Låsfilen följer.
- Inget nytt yttre beroende.

**Till ledaren**

- **Den som publicerar tar bolagets lås före `lasScenunderlag`** (`lasBolagEnsam`), annars blir ordningen dealer, bolag. Det gäller 5.3 PR 3a och `prov/klick/demo/utlaggning.ts`. Demot bör också läsa senaste versionen när Startbordet får en version 2.
- **`innehall/rorelser/lagring.ts` har ingen ägare** och behövs före 5a-2: de låsta scenerna pekar på `studio.motion_versions`. Dörren: `sparaRorelse(tx, { id, slug, namn, handling, plats, hand, kort, riktning, version, fil }): Promise<'ny' | 'fanns'>`.
- **K03 är inte stängd för en stillbild,** som inte har något lås. Före 6.1-2 avgörs om scenens id ska stå för dealern i låset, som i publiceringens fråga.
- *Lägg ut* (6.1-2) använder `frysDocka`, som låser både den gamla och den nya dealern. Ett spel med en återkallad scen kan inte välja om den, så *Lägg ut* måste flytta med det (`foljScenen` gör det).
- Raden *Dealerlåset finns inte än* i `grund/publicering/LAS-MIG.md` och kommentaren i `lagring/folj.ts` blir inaktuella.
- **En ny körning av startinnehållet** mot en databas som redan har allt lägger till exakt tre rader: en i `studio.assets` (lagret `repo`), en i `studio.rigs` och en i `studio.dealers`.

## 6. Delarna

| Del | Skriver i | Först av allt |
|---|---|---|
| `dealern` | `innehall/dockor`, `innehall/rigg`, `tjanster/dealerworker`, `granser.json`, låsfilen, `innehall/scener/package.json` | Alla rader i avsnitt 5 och låsfilen, sedan signaturerna i avsnitt 3 |
| `scenerna` | `innehall/scener` utom `package.json` | Typerna i `format.ts`. Väntar bara på beroendet till `@scout/innehall-personer` |
