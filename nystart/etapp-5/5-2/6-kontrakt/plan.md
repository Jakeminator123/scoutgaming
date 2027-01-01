# 5.2 leverans 6-kontrakt: det som dockan vid bordet behöver få veta

**Slutsats:** scenen får bära dockans rörelser och bordets 3D-fil, och klienten släpper ut läget och planen till den som ritar en scen. Inget ritas. Bordet ser ut och fungerar precis som i dag. Omkring 700 rader med prov (skattat), i två delar som byggs samtidigt.

## 1. Innehåll

**Gränsen.** Det som ändrar en form som två mappar delar ligger här. Det som kopplar in 3D ligger i leverans 6.

| Lucka | Stämmer mot koden | Var |
|---|---|---|
| 1. Ingen väg ut ur `oppnaBordet` för läget och planen | Ja. `taEmot` släpper dessutom presentationen av slaget `window`, och i den ligger `idle`, som är dealerns insamling av korten | Här |
| 2. Scenen bär varken schemats rader eller filernas adresser | Ja. Rollen `webb` får inte heller läsa ankare och rutor, som klippvalet kräver | Här |
| 3. Bordets 3D-fil krävs men har ingen adress | Ja | Adressen här, att filen finns är ledarens |
| 4. Lagrets värd och 3D i säkerhetshuvudena | Ja, `ytor/webb/delar/lager.ts` och `proxy.ts` | 6 |
| 5. Bordssidan skickar alltid `scen={null}` | Ja | 6 |
| 6. `verktyg/ci.test.ts` rad 312–319 | Faller först när klienten eller webben får 3D-beroendet | 6 |
| 7. Ny: bolagets eget val av bakgrund och bord når inte `lasPublikScen` | Spelaren hade fått scenens rum i stället för bolagets | Här |

| Fil | Ändring |
|---|---|
| `innehall/scener/format.ts` | `Scenrorelse`, `Spelscen`, `Scenbyte`. `Bordsscen` ändras inte |
| `innehall/scener/lagring.ts` | `lasPublikScen` läser rader, adresser och bolagets val. Kopplingen mellan schemats rader och de bakade filerna bryts ut ur `DOCKAN`, så att den står en gång |
| `innehall/scener/ur-rad.ts`, `kontroll.ts` | `spelscenUr` och `provaSpelscen`, ovanpå `scenUr` och `provaBordsscen` |
| `grund/databas/roller/03-rattigheter.sql`, `matris.ts` | En rad var: `webb` får läsa fem kolumner till i `studio.motion_versions` |
| `spel/blackjack/klient/bordslage.ts`, `uppstart.ts`, `index.ts` | `Scenram`, `Scenkalla` och `Bordet.scenen` |
| `spel/blackjack/klient/Spelbord.tsx` | `scen` och `hamtaScen` får typen `Spelscen`. Inget läser dem än |
| `LAS-MIG.md` i båda mapparna, och prov | Dörrarna och reglerna |

**Lämnas:** `Dealerbild`, hämtning av filer, vilan, säkerhetshuvudena och bordssidan (6). `GET /api/spelare/scen` och film (7). Spelarens egen bakgrund och eget bord (6b).

## 2. Det ägaren ser

Inget nytt, och det är meningen. `node prov/klick/start.ts --med-spel --port 4820` visar bordet som förut. Proven visar det nya: `node prov/databas/kor.ts innehall/scener` och `node verktyg/prov.ts spel/blackjack/klient`.

## 3. Dörrar

```ts
// @scout/innehall-scener/format
export type Scenrorelse = Pick<Schemarad, 'handling' | 'mal' | 'kravs' | 'fran' | 'till' | 'rutor' | 'val' | 'hurOfta'
  | 'slutord' | 'stamning' | 'styrs'> & { readonly fil: string };
export type Spelscen = Bordsscen & {
  readonly filer: { readonly bord: string | null; readonly dockaTelefon: string | null };
  readonly rorelser: readonly Scenrorelse[];          // i schemats ordning, tom för film och stillbild
};
/** Bolagets val ur spelets version. Null är scenens egen. */
export type Scenbyte = { readonly bakgrund: string | null; readonly bord: string | null };

// @scout/innehall-scener/lagring och ./kontroll
lasPublikScen(db: Las, sceneId: string, version: number, adress: Filadress, val?: Scenbyte): Promise<Spelscen | null>;
provaSpelscen(varde: unknown): readonly string[];     // nekar okända fält, som provaBordsscen

// @scout/spel-blackjack-klient
export type Scenram = Readonly<{ lage: Bordslage; presentation: Presentation | null; ny: boolean; forsta: boolean }>;
export type Scenkalla = { las(): Scenram | null; nu(): number; lyssna(gor: () => void): () => void };
export type Bordet = /* som i dag */ { readonly scenen: Scenkalla };
```

**Scenens regler**
- En bortvald rad är aldrig med. En rad vars fil saknas eller är privat är inte heller med. Klippvalets reserv tar då över, lika för alla vid bordet.
- Ankarnas versioner byts mot små nummer. Ut går aldrig person, källa, licens, rättighet, namn på en rörelse eller dess id.
- Saknas bordets fil är `filer.bord` null och resten av scenen kvar. Saknas dockans fil är scenen null, som i dag.
- Går bolagets val inte att visa är scenen null, alltså det platta bordet. Den visar aldrig något annat än det bolaget valde.
- **Bolagets gräns:** `lasPublikScen` prövar ingen spelare, som i dag. Id, version och val kommer alltid ur `lasSpelstart` för spelets eget bolag, aldrig ur webbläsaren.
- De nya kolumnerna läses bara i `lasPublikScen`. Sidorna från 5.3 använder `lasBolagsval` och fungerar också innan rättigheten är körd i produkten.

**Klientens regler**
- `lage` är läget med den behållna rundan, och `presentation` är serverns egen, av alla slag.
- Scenen får en kopia och hörs efter bordets egna lyssnare. Kastar den händer inget med bordet. `bordsvy`, `klocka` och `tryck` får aldrig veta att den finns.
- En scen som börjar läsa sent räknar sin första ram som `forsta`: korten ligger direkt på plats.

**Behörigheten:** `start_anchor`, `start_anchor_version`, `end_anchor`, `end_anchor_version` och `frames`, bara läsning. `webb` läser redan motsvarande för filmklippen. Ingen ny databasfil, för rättigheterna körs om vid varje installation. Bortvalt: att läsa ankarna ur de bakade filerna i webbläsaren. Då hade valet berott på vilka filer som hunnit fram, och två spelare hade sett olika. Raderna får en egen commit.

## 4. Prov

Flyttade från gamla repon: 0. **S** = ska ses falla en gång.

| Var | Prov | Fall (skattat) |
|---|---|---|
| `innehall/scener/prov` | De befintliga för `lasPublikScen` får `filer` och `rorelser` | 0 nya |
| | Raderna i ordning med adress. Bortvald, privat och raderad fil är borta | 3 |
| | **S** Svaret bär inget privat: fixturens namn, källor, licenser och id:n för rörelser finns inte i texten | 1 |
| | **S** Bolagets val av bakgrund och bord syns, och ett annat bolags spel med samma scen har sitt eget | 2 |
| | **S** En scen som inte är tilldelad går inte att lägga ut, och ett annat bolags spel ger ingen scen | 2 |
| | **S** Utan den nya rättigheten fungerar `lasBolagsval` | 1 |
| | `provaSpelscen`: okänt fält, fel adress, fel ankare | 1 |
| `grund/databas/prov` | Matrisen mot databasen, befintligt prov | 0 nya |
| `spel/blackjack/klient/prov` | **S** En scen som kastar, eller skriver i sin ram, ändrar varken knappar, kort eller utfall | 2 |
| | `window` med `idle` når scenen, `ny` och `forsta` efter en återanslutning, tyst efter `stang` | 3 |
| | `Scenrorelse` ger samma val i `valjRorelser` som `FORSTA_RADERNA` | 1 |

## 5. Beroenden och `granser.json`

Inga nya beroenden, inga nya rader i `granser.json` och ingen ändrad låsfil.

**Till ledaren**
- Kör rättigheterna i produktens databas innan leverans 6 mergas. Inget nytt nummer behövs. Till dess anropar ingen sida `lasPublikScen`.
- Borden är sparade utan 3D-fil, och låsta rader ändras inte. Filen kräver nya bord med fil och nya scenversioner. Till dess är `filer.bord` null.
- Kommentaren om att `webb` inte får läsa ankarna i `innehall/rorelsescheman/lagring.ts` blir gammal. Mappen är inte ledets.
- Ett annat led ändrar också `03-rattigheter.sql` och `matris.ts`, på andra rader.

**Till leverans 6:** en fråga som faller avbryter sidans hela transaktion. Läs scenen i en egen, så att bordet visas platt i stället för inte alls.

## 6. Delar

| Del | Skriver i | Rader (skattat) |
|---|---|---|
| `scenen` | `innehall/scener/`, och raderna i `grund/databas/roller/` | 450 |
| `klienten` | `spel/blackjack/klient/` | 250 |

`scenen` skriver typerna i `format.ts` först av allt. `klienten` börjar med `bordslage.ts`, som inte behöver dem, och läser dem sedan.
