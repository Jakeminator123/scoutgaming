# PR 3a: lagringen

**Slutsats:** omkring 1 480 rader med prov (skattat), i fyra delar. Ingen ny databasfil, inget nytt yttre beroende och inget nytt lås. Den lokala filklienten finns redan (etapp 4 steg 5), så här läggs bara de prov till som saknas. Startinnehållet är fyra bord, två fasta bakgrunder, 20 rum och en låst stillbildsscen.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `grund/filer/bildform.ts` | Läser bildens form ur innehållet: PNG, WebP och JPEG. Ren kod utan importer | 135 | A |
| `grund/filer/pekare.ts` | Låser filernas rader innan en ny pekare sparas, och nekar en raderad fil | 35 | A |
| `innehall/bord/lagring.ts` | Sparar ett bord och ett tillbehör | 80 | B |
| `innehall/bakgrunder/lagring.ts` | Sparar en bakgrund, och läser en med dess filer | 95 | B |
| `innehall/bakgrunder/rummen.ts` | Listan över rummen: fil, avtryck, källa, licens, ljus, horisont, vridning, spegling, oskärpa | 90 | B |
| `innehall/scener/lagring.ts`, `ur-rad.ts` | Skapar en scen, låser en stillbildsversion, läser underlaget | 100 | C |
| `innehall/scener/format.ts`, `kontroll.ts`, `startscen.ts` | `Scenunderlag`, `provaScen`, och startscenens fasta id | 75 | C |
| `tjanster/dealerworker/jobb/startinnehall.ts` | Kommandot: argument, spärrar, en rad per sak | 90 | D |
| `tjanster/dealerworker/jobb/startinnehall/{id,bord,bakgrunder,scener}.ts` | En fil per slag, och de fasta id:na | 135 | D |
| `package.json`, `package-lock.json`, `granser.json`, `LAS-MIG.md` | Avsnitt 5 | 85 | A, B, C, D |
| Prov | Avsnitt 4 | 560 | Alla |

**Avgöranden**

1. **Gränsen för bilder är 4 096 punkter per sida, som förut.** 18 av rummen är 4096 × 2048, två är 1774 × 887 (mätt). Det enda som vidgas är att JPEG godkänns, både vanlig och progressiv.
2. **Radlås, inget nytt transaktionslås.** `pekare` läser raden med `FOR SHARE`, i id-ordning. En radering ändrar samma rad och väntar. Rollen `studio` har rätten redan. Klass 10 är fortfarande ledig.
3. **Avtrycket i rumslistan är originalets.** En annan bild med samma namn läggs inte in, eftersom källan och licensen inte gäller den.
4. **De två byggda rummen har ingen bild.** De är 3D-kod i casino. De står i listan med skälet, och kommandot säger det på var sin rad.
5. **Telefonens bild görs nu** (2048 × 1024, WebP, med `sharp` som dealerworkern redan har). Bakgrundens rad kan inte ändras efteråt. Ett rum som är mindre än så får ingen.
6. **Filerna går till det publika lagret,** annars når de aldrig spelaren. Filen skrivs före raden. Avbryts kommandot däremellan används filen nästa gång.
7. **Två körningar:** id:na är fasta. Finns raden och dess filer görs ingenting. Finns raden men inte filen skrivs filen på nytt. Annat innehåll på samma id är ett fel, aldrig en tyst ändring.
8. **Bara den egna datorn.** Kommandot nekar en annan värd än `localhost` och `127.0.0.1`, en annan roll än `studio`, `production` och en filmapp i repot. Annars får databasen i molnet rader till filer som inte finns där.
9. **Startscenen** är bordet Grafit, bakgrunden Grön, en sko och en slask utan fil (koden ritar dem) och ingen stol. Stillbilden är tom: ingen bild finns att visa.
10. **`provaScen` nekar docka och film** med en brist tills 5a. `krav` läses inte för en stillbild.
11. **Scenen prövas efter skrivningen,** i samma transaktion, och allt rullas tillbaka om något saknas. Det kräver `grund/databas/LAS-MIG.md`.
12. **Namntvätt.** Fotografernas namn följer inte med: licensen är CC0, och källan blir tjänsten och bildens adress. För de egna bilderna står *egen bild*, sättet och datum. Inga uppdragsnummer.

**Lämnas**

| Vad | Till |
|---|---|
| Listor över alla bord och bakgrunder för studions sida | 3b, som visar dem |
| Ta bort plats och kamera ur en bild. Rummens bilder har inga sådana fält (mätt), och listan släpper bara in kända avtryck | 6.3-3, första uppladdningen |
| Bilder över 4 096 punkter | 6.3-3 |
| Docka och film i `lasScenunderlag` och `provaScen`, dealerlåset, resten av lagringen | 5a |
| `@vercel/blob`, och startinnehållet i molnet | F11 |
| Raderingsjobbet | Etapp 6 steg 3 |

**Blir det över 1 500 rader:** telefonens bild (omkring 40 rader med prov) flyttas till 3b. Rummen läggs då in utan den, och får nya rader när den kommer.

## 2. Det ägaren kan se

Leveransen syns inte i sig. Rummen syns i 3b och demospelet i 5.2 PR 2b. Det som går att köra på den egna datorn:

```
node prov/databas/kor.ts innehall/scener
node tjanster/dealerworker/jobb/startinnehall.ts --filer <mapp utanför repot> --konto <Scoutkontots id> --bilder <mapp med rummens bilder>
```

Det första startar en egen databas, kör kommandot två gånger och lägger ut ett spel med scenen. Det andra lägger in allt i en databas som redan är installerad på datorn. Adressen läses ur `SCOUT_STUDIO_ADRESS`, certifikatet ur Nodes egen `NODE_EXTRA_CA_CERTS`, och bilderna kan också pekas ut med `SCOUT_RUMSBILDER`. Svaret är en rad per sak, till exempel *Saloonen: inlagd*, *Saloonen: fanns redan* och *Spelhall: saknas, rummet är byggt i kod och har ingen bild*. Ett rum som saknas är inget fel, och resten läggs in.

## 3. Dörrar

```ts
// @scout/grund-filer/bildform (ny, ren, når webbläsaren)
export type Bildform = { readonly contentType: 'image/png' | 'image/jpeg' | 'image/webp'; readonly bredd: number; readonly hojd: number };
export const STORSTA_SIDA = 4096;
/** null: ingen hel stillbild av de tre slagen, något efter bildens slut, eller en sida över gränsen. */
export function lasBildform(bytes: Uint8Array): Bildform | null;

// @scout/grund-filer/pekare (ny, bara servern)
/** Låser raderna tills transaktionen är klar. Okänd, raderad eller av fel slag ger FilFel 'saknas'. En läsande transaktion ger 'ogiltigt'. */
export function lasFilerForPekare(tx: Tx, filer: readonly { id: string; slag: Slag }[]): Promise<readonly Fil[]>;

// @scout/innehall-bord/lagring (ny). SakertFel: 'ogiltigt' 422 vid en brist, 'inaktuell' 409 vid annat innehåll på samma id
export type Sparat = 'ny' | 'fanns';
export function sparaBord(tx: Tx, bord: Bord, val?: { fil?: string | null }): Promise<Sparat>;
export function sparaTillbehor(tx: Tx, tillbehor: Tillbehor, val: { kameror: readonly string[]; fil?: string | null }): Promise<Sparat>;

// @scout/innehall-bakgrunder/lagring (ny). Samma fel. filer är id:n i studio.assets, och null för färg och studio
export type NyBakgrund = Omit<Bakgrund, 'visning'> & { readonly visning: UtanFiler<Bakgrundsvisning>;
  readonly filer: { readonly bild: string; readonly telefonbild: string | null } | null };
export function sparaBakgrund(tx: Tx, bakgrund: NyBakgrund): Promise<'ny' | 'fanns'>;
export function lasBakgrundsfiler(db: Las, id: string): Promise<{ bild: Fil | null; telefonbild: Fil | null } | null>;   // null: raden finns inte

// @scout/innehall-bakgrunder/format: export type UtanFiler<V> = V extends unknown ? Omit<V, 'bild' | 'telefonbild'> : never;
// @scout/innehall-bakgrunder/rummen (ny). fil är vägen i mappen med bilder, till exempel kasino/saloon.jpg
export type Rum = { readonly id: string; readonly namn: string; readonly ursprung: Ursprung; readonly fil: string; readonly sha256: string;
  readonly visning: UtanFiler<Extract<Bakgrundsvisning, { slag: 'rum' }>> };
export const RUMMEN: readonly Rum[];
export const UTAN_BILD: readonly { readonly namn: string; readonly skal: string }[];

// @scout/innehall-scener/lagring (nya funktioner)
export function skapaScen(tx: Tx, scen: { id: string; namn: string; skapadAv: string }): Promise<'ny' | 'fanns'>;
/** Skriver en låst version av slaget stillbild och prövar den. stol och stillbild är filer, de andra är rader. */
export function frysStillbild(tx: Tx, scen: { sceneId: string; version: number; bord: string; bakgrund: string; sko: string; slask: string;
  stol: string | null; stillbild: string | null; skapadAv: string }): Promise<'ny' | 'fanns'>;
export function lasScenunderlag(tx: Tx, sceneId: string, version: number, valtBord: string | null): Promise<Scenunderlag>;   // 'saknas' 404

// @scout/innehall-scener/format, /kontroll, /startscen
export type Scenunderlag = { readonly sceneId: string; readonly version: number; readonly slag: Dealerslag; readonly rattighet: Rattighet;
  readonly bordsform: string; readonly valtBordsform: string | null; readonly scen: unknown; readonly raderade: readonly string[] };
export function provaScen(underlag: Scenunderlag, krav: { handlingar: readonly string[]; tider: Tider }): Scenprov & { readonly brister: readonly string[] };
export const STARTSCEN: { readonly sceneId: string; readonly version: 1; readonly namn: string };

// tjanster/dealerworker/jobb/startinnehall.ts (ingen dörr: exports är tom)
export function laggInStartinnehall(val: { pool: Databaspool; klient: BlobKlient; bilder: string | null; skapadAv: string;
  rum?: readonly Rum[] }): Promise<readonly string[]>;                                            // raderna som kommandot skriver ut
```

`godkand` är sant bara när `brister` är tom. `raderade` är de delar som raderna pekar på men som vyn `studio.scene_files` inte visar, också det valda bordets 3D-fil. Läsningen går med rollerna `webb` och `studio`.

## 4. Prov

| Prov | Kan falla när |
|---|---|
| **Flyttas, två fall:** ett om signatur och hela filen, med tolv kontroller (`operator-portal-postgres.mjs`), och ett om att en raderad fil nekas (`runtime-object-retirement.mjs`, fall 3 av 8), omskrivet mot rader. Allt nedan är nytt | – |
| `bildform`: varje slag ger rätt mått, JPEG i båda formerna. SVG och HTML nekas. 4 096 går, 4 097 nekas i varje slag. Avkortad fil, fel kontrollsumma, bytes efter slutet och rörlig WebP nekas | En gräns tas bort |
| `pekare`, mot PostgreSQL med två anslutningar: en radering väntar på den som sparar, och den som sparar efter en radering nekas. Okänd fil, fel slag, läsande transaktion | Låset försvinner |
| `lokal`: absolut sökväg, enhetsbokstav, omvända snedstreck och `..` mitt i sökvägen nekas i alla fyra anropen (`..` först finns redan) | En fil hamnar utanför mappen |
| Bord, tillbehör och bakgrund: ett av varje slag sparas och läses, igen ger *fanns*, annat innehåll nekas, en brist nekas, en raderad fil nekas. Allt som rollen `studio` | Fel kolumn, dubblett |
| Rummen: varje rad går genom `provaBakgrund`, id:n och avtryck är unika, inget uppdragsnummer | En rad bryter mot formatet |
| Underlag och `provaScen`: godkänd stillbild, en scen per brist, raderad bakgrund, raderad fil i det valda bordet, valt bord med annan form, okänt bord, docka och film nekas. Som rollen `webb` | En ofärdig scen går att lägga ut |
| Startinnehållet med tre små bilder gjorda i kod: två körningar ger samma rader och filer. Saknad mapp, saknad bild, fel avtryck och en bild som saknas första gången men finns den andra. Filen borta men raden kvar | Dubblett, eller ett rum stoppar resten |
| Kommandots spärrar: annan värd, annan roll, mapp i repot, okänt konto. Lösenordet syns aldrig i svaret | Molnet nås |
| **Hela vägen** (`innehall/scener/prov/hela-vagen.test.ts`): kommandot körs två gånger som egen process mot en provdatabas. Sedan `tilldelaScen`, `skapaSpel`, `lasScenunderlag`, `provaScen`, `publiceraVersion` och `sattLage` genom dörrarna, som rollen `webb`, med scenens eget bord och med ett valt. `lasPublikScen` ger scenen. En andra stillbildsscen har ett rum vars fil raderas, och då blir svaret `scen_ej_godkand` | Demokommandot (5.2 PR 2b) går inte att bygga |

`Regelprov` byggs i provet med en typomvandling, som i publiceringens egna prov, tills `provaRegler` finns.

## 5. Beroenden och delade filer

| Fil | Ändring |
|---|---|
| `granser.json` | `grund/filer/pekare.ts` sist i `aldrig_i_webblasaren`. `innehall/bakgrunder/lagring.ts` och `innehall/bord/lagring.ts` stryks ur `vantar`. Inget annat |
| `grund/filer/package.json` | Dörrarna `./bildform` och `./pekare` |
| `innehall/bord`, `innehall/bakgrunder` | Dörren `./lagring` (bakgrunder också `./rummen`). `grund-databas`, `grund-filer`, och `prov-databas` för prov |
| `innehall/scener` | Dörren `./startscen`. `grund-filer` och `grund-publicering` (bara typer), och `grund-bolag` för prov |
| `tjanster/dealerworker` | `grund-databas`, `grund-filer`, `innehall-bakgrunder`, `innehall-scener`, och `prov-databas` och `prov-fixtur` för prov |
| `package-lock.json` | Bara de egna paketen, med `npm install --package-lock-only --ignore-scripts` |

Paketen `bord`, `bakgrunder` och `dealerworker` får databasprov. Deras prov körs därför av `prov/databas/kor.ts` och inte längre av `npm run prov`.

**Till ledaren**

1. Underlagets signatur bär bolagets valda bord men inte den valda bakgrunden. Är bakgrundens fil raderad märks det inte i `provaScen`. Behövs före 5.3 PR 3a.
2. `prov/databas/starta.ts` skickar adresserna för `migrator` och `webb`. Demokommandot behöver också `studio`: en rad, i 5.2 PR 2b eller 5.0 PR 4.
3. Skon och slasken följer scenens bord. Ett valt bord med en annan form får dem fel. Det finns bara en form i dag, så inget prövar det än.
4. `./bildform` och `./pekare` ska in i `nystart/etapp-4/dorrar.md`, avsnitt 2.8. Inget befintligt i den ändras.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| A `filerna` | `grund/filer`, `granser.json`, `package-lock.json` och alla `package.json` | Inget. Skriver först `package.json`, låsfilen, `granser.json` och `pekare.ts` |
| B `bord-och-rum` | `innehall/bord`, `innehall/bakgrunder` utom `package.json` | A:s `pekare.ts` |
| C `scenen` | `innehall/scener` utom `package.json` och `prov/hela-vagen.test.ts` | A:s `pekare.ts`. Proven lägger in bord och bakgrund med provhjälpen, inte med B |
| D `startinnehallet` | `tjanster/dealerworker` utom `package.json`, och `innehall/scener/prov/hela-vagen.test.ts` | Skriver mot signaturerna i avsnitt 3 och kör proven när B och C är klara |

Hopsättningen kör ledarens namnlista mot hela ändringen och mot filmappen efter en körning med de riktiga bilderna.
