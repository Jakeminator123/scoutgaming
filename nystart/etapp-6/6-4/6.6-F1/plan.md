# 6.6-F1: kontraktet justerad

**Slutsats:** en rörelse kan säga att den är justerad och bära sitt recept. Databasen tar emot ordet, och `flyttaKort` räknar fram kort ur en justerad källa. Två delar, omkring 220 rader med prov (skattat). Ingen räkning av justeringar: den är 6.6-F3.

## 1. Innehåll

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `innehall/rorelser/format.ts` | Typen `Andring`. `GjordUr` blir två former: den gamla, och `justerad` med `andringar` | 25 | formatet |
| `innehall/rorelser/kontroll.ts` | `provaRorelse` prövar receptet, reglerna nedan | 40 | formatet |
| `innehall/rorelser/harled.ts` | `inspelad()` släpper igenom en justerad källa, men bara för `flyttaKort` | 6 | formatet |
| `innehall/rorelser/LAS-MIG.md` | Receptet, reglerna och vilka källor som tas | 12 | formatet |
| `innehall/rorelser/prov/{kontroll,harled}.test.ts` | Proven i avsnitt 4 | 100 | formatet |
| `innehall/rigg/baka.ts` | En post i `TILLAGG`: `justerad: 'justerad'`. Utan den faller typkontrollen | 1 | formatet |
| `innehall/rigg/prov/baka.test.ts` | Nyckeln för en justerad rörelse | 4 | formatet |
| `grund/databas/schema/063-justerad.sql` | Byter regeln för `motion_versions.derived_by`, se nedan | 7 | databasen |
| `grund/databas/schemakrav.ts` | Summan för 63, sist i `SUMMOR` under en egen rubrik | 3 | databasen |
| `grund/databas/LAS-MIG.md` | En rad sist i tabellen över nummer | 1 | databasen |
| `grund/databas/prov/schema-scenyta.test.ts` | Två rader: rörelsen får vara justerad, filmklippet får det inte | 3 | databasen |

**Reglerna i kontrollen**
- `andringar` krävs när sättet är `justerad`, med minst en ändring. Vid de två andra sätten får fältet inte finnas.
- `sida` är R eller L för hand och armbåge, och tom för blicken. `huvud` får bara vara sant för blicken.
- `tid` är från 0 till sista rutans tid, `varar` är över 0, och `flytt` är tre tal. Okända fält nekas, som överallt i formatet.
- Ett brutet recept ger en mening med ändringens nummer.

**Databasfilen** är en enda `ALTER TABLE` som tar bort `motion_versions_derived_by_check` och lägger den igen med samma namn och `justerad` sist. Ordet är detsamma i formatet och databasen. Filen skapar ingen tabell, kolumn eller funktion, så `roller/`, `matris.ts` och `granser.json` är orörda. Den kräver bara 060 och går att köra oavsett om 033, 040, 061 och 062 finns.

**Avgöranden**
- **En tom lista nekas.** En justering utan ändringar är ingen ny rörelse. I 6.6-F3 svarar `justera` med källan själv när listan är tom.
- **`baklanges` tar fortfarande bara inspelat.** Förplanen släpper bara in `justerad` i `flyttaKort`.
- **Ett flyttat kort ur en justerad källa bär inte receptet.** Det pekar på den justerade rörelsen och dess version, där receptet ligger.
- **`flyttaKort` ligger i `innehall/rorelser`.** Ingen rad i `spel/blackjack` ändras.

**Lämnas till senare**

| Vad | Var |
|---|---|
| `justera`, vikten, gränserna, regeln att en justerad inte justeras igen, och att `flyttad()` delas inom paketet | 6.6-F3 |
| `./handprov`, `visaPose`, `punkt` och mätningen av armbågen | 6.6-F2 |
| Att spara en variant i databasen, och *Gäller också de andra korten* | 6.6-2 |

## 2. Det ägaren ser

Inget. Det är ett förarbete till *Justera* på kartan (6.6-1). Inget nytt går att öppna på den egna datorn.

## 3. Dörrar

Inga nya dörrar i `package.json`. `./format` ändras, och signaturerna för `provaRorelse` och `flyttaKort` är oförändrade.

```ts
/** En ändring i ett recept. Helt just vid tiden, och mjukt in och ut så länge som `varar` säger, åt varje håll. */
export type Andring = {
  readonly del: 'hand' | 'armbage' | 'blick';
  readonly sida: 'R' | 'L' | null;                    // null för blicken
  readonly tid: number;                               // sekunder in i rörelsen
  readonly varar: number;                             // sekunder
  readonly flytt: readonly [number, number, number];  // meter i bordets riktningar
  readonly huvud: boolean;                            // blicken: vrid också huvudet
};

export type GjordUr =
  | { readonly rorelse: string; readonly version: number; readonly satt: 'flyttat kort' | 'baklänges' }
  | { readonly rorelse: string; readonly version: number; readonly satt: 'justerad'; readonly andringar: readonly Andring[] };
```

## 4. Prov

Inga prov flyttas ur de gamla repona. Källans editor har en annan form på ändringen, och dess räkning hör till 6.6-F3.

| Prov | Nytt eller ändrat | Faller om |
|---|---|---|
| `kontroll`: en justerad rörelse med hand, armbåge och blick godkänns, också efter en tur genom JSON | Nytt | Receptet inte går att spara |
| `kontroll`: varje fält och varje regel ovan bryts för sig och ger sin mening. Gränsen för `tid` prövas på sista rutan och strax efter | Nytt, omkring 15 fall i en tabell | En regel saknas |
| `kontroll`: `andringar` vid `flyttat kort` och `baklänges` nekas | Nytt | Formerna blandas |
| `kontroll`: meningen om sättet nämner tre ord | Ändrad rad | – |
| `harled`: en källa med en flyttad hand mitt i och sättet `justerad`, som hel giv och som överlapp. Kortet landar på målet, rutorna är desamma som ur samma spår utan ursprung, ursprunget pekar på den justerade, och `provaRorelse` är tom | Nytt | Källan nekas eller tolkas annorlunda |
| `harled`: flyttat kort och baklänges nekas än som källa, och `baklanges` nekar en justerad | En rad finns, två nya | Spärren öppnas för mycket |
| `baka`: nyckeln slutar på `-justerad` | Ny rad | Tillägget saknas |
| `schema-scenyta`: `motion_versions` tar `justerad`, `ritad` nekas än, och `film_clips` nekar `justerad` | Två nya rader, en finns | Fel tabell ändras |

**Körs lokalt:**
- `npm run typer`, `npm run lint`, `npm run granser`, `npm run form` och `node verktyg/repo.ts`
- `node verktyg/prov.ts innehall/rorelser` och `node verktyg/prov.ts innehall/rigg`
- `node --test --test-name-pattern="kontrollsumma i SUMMOR" grund/databas/prov/schemakrav.test.ts`
- `node --test --test-name-pattern="samma summa|nummerordning|fel namn" grund/databas/prov/installera.test.ts`

Databasproven, också raderna i `schema-scenyta`, lämnas till CI. Det skrivs i kvittot.

## 5. Beroenden och gränser

Inga nya beroenden, och ingen ändring i `granser.json` eller någon `package.json`.

**Delade filer som kan krocka vid intaget:** `SUMMOR` i `schemakrav.ts` och tabellen över nummer i `grund/databas/LAS-MIG.md`. Båda får bara rader sist. Kvittot listar varje ändrad rad.

**Till ledaren**
1. Databasfil 063 i molnet kräver ägarens ja. Ingen tjänst kräver den vid start förrän 6.6-2 skriver ordet, och då ska 63 stå i den tjänstens krav.
2. Två justeringar av samma rörelse får samma nyckel i den bakade filen, precis som två flyttade kort i dag. Den som sparar varianten (6.6-2) lägger till något eget i filnamnet, som `innehall/rigg/LAS-MIG.md` redan säger.
3. Ska *marker in* följa med när *marker ut* justeras måste också `baklanges` ta en justerad källa. Det står inte i förplanen. Det avgörs före 6.6-2.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `formatet` | `innehall/rorelser`, `innehall/rigg/baka.ts`, `innehall/rigg/prov/baka.test.ts` | Inget. Typerna i `format.ts` skrivs först |
| `databasen` | `grund/databas` | Inget. Ordet är `justerad` |

Delarna läser inte varandra och byggs samtidigt. Inget behöver flyttas till nästa leverans.
