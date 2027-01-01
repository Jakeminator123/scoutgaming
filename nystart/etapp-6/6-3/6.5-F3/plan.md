# 6.5-F3: databasfilen tagningar

**Slutsats:** en databasfil, `069`, med `film_takes`, `film_take_stills`, `film_take_cuts` och klippets pekare till snittet, dess rättigheter, och lagringens dörrar för tagningar och snitt. Tre delar, omkring 1 100 rader med prov (skattat; förplanen säger 450, utan dörrarna). Filen ersätter vyn `studio.dealer_files` och funktionen `studio.film_clip_files_apart`. Den rör inte `erase_person` och tar inte bort data. Inget nytt yttre beroende.

## 1. Innehåll

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `grund/databas/schema/069-tagningar.sql` (ny) | Tabellerna, kolumnerna, spärrarna och vyn | 180 | filen |
| `grund/databas/roller/03-rattigheter.sql`, `matris.ts` | Rättigheterna, sist under en egen rubrik | 40 | filen |
| `grund/databas/schemakrav.ts`, `LAS-MIG.md`, `granser.json` | Summan, nummerraden, reglerna, tre ägarrader | 30 | filen |
| `grund/databas/prov/schema-baslinje`, `roller-matris`, `roller-nekas` | Fasta tabeller, nycklar utan index, vem som når vad | 70 | filen |
| `grund/databas/prov/schema-tagning.test.ts` (ny) | Tabellernas regler, vakten och personens gräns | 240 | proven |
| `grund/databas/prov/hjalp-person.ts`, `filslag.test.ts`, `raderingslista.ts`, `schema-person.test.ts` | Den påhittade personen får en tagning, och tabellerna in i listorna | 110 | proven |
| `innehall/filmklipp/tagning.ts`, `lagring.ts` | `provaTagning`, och dörrarna i avsnitt 3 sist i filen | 220 | dörrarna |
| `innehall/filmklipp/package.json`, `LAS-MIG.md`, låsfilen | Två beroenden inom repot, och hur tagningen sparas | 35 | dörrarna |
| `innehall/filmklipp/prov/tagning.test.ts`, `tagning-lagring.test.ts` (ny) | Proven av dem | 200 | dörrarna |

**Tabellerna** är förplanens, med de här avgörandena:

| Sak | Så blir det | Skäl |
|---|---|---|
| `dealer_id` också i `film_take_stills` och `film_take_cuts` | Sammansatt nyckel till tagningen | Spärrarna i `062` och `067` läser `dealer_id` ur raden. Utan den hade en stillbild gått förbi dem utan ett ord |
| Klippets pekare | `take_id`, `cut_version`, `cut_position`: alla tre eller ingen. Nyckeln går till snittversionen **med dealern** | Ett klipp kan då aldrig peka på en annan dealers tagning |
| En film är en tagning | `original_asset_id` är unik | Ett jobb som körs om ger ingen andra tagning, och *Radera tagningen* tar aldrig en annans film |
| Alla filer ligger i det privata lagret | Regeln `film_take_files_private` | De kan visa ett ansikte, och lagret når ingen spelare. Därför ändras inte `scene_files` |
| Vakten `film_clip_files_apart` | Prövar original, dockfilm och stillbilder åt båda hållen: nytt klipp mot tagningar, och ny tagning mot klipp | Gäller innan något klipp är kapat |
| Dealern får sin person | En egen utlösare på `studio.dealers` nekar om tagningen har en fil ur paketets rörelser | Den i `067` känner inte tabellerna, och funktionerna där skrivs bara av `067` |
| `measured` får vara tom | – | Mätningen svarar null när filmen saknar grön bakgrund |

**Raderingen:** tabellerna har ingen fri text, så `erase_person` ur `068` och tömningen ur `064` är orörda. Filerna tas genom vyn, med delarna `take_original`, `take_processed` och `take_still`. Vyn skrivs ordagrant av ur `065`, som har den senaste. Raderna ligger kvar efteråt som filmklippens: utan namn och text, och varje fil de pekar på är borta.

**Lämnas till senare:** jobbet `las-tagning` och uppladdningen (6.5-1). Att flytta snitt, *Radera tagningen* och skärmen (6.5-2). Att spara klipp ur en tagning (6.5-3; dockans film i 6.4-3).

## 2. Det ägaren ser

Inget, och inget nytt går att öppna. På den egna datorn: `node verktyg/prov.ts grund/databas` och `node verktyg/prov.ts innehall/filmklipp`.

## 3. Dörrar

Ingen dörr som finns ändras. `./tagning` får typen och prövningen, och går fortfarande att köra i webbläsaren:

```ts
export type Tagningsuppgift = Pick<Filmklipp, 'metod' | 'kvalitet' | 'kamera' | 'bordsform' | 'rutor' | 'bilderPerSekund' | 'bild'> & {
  /** Om filmen visar kort. */
  readonly kort: 'syns' | 'syns-inte';
  readonly gront: RentGront | null;
};
/** Varje brist är en mening, och en tom lista betyder godkänt. Det gröna får bara bära tal. */
export function provaTagning(v: unknown): readonly string[];
```

`./lagring`, bara för servern. De tre första skriver och äger inte transaktionen:

```ts
export type Tagning = Tagningsuppgift & {
  readonly id: string; readonly dealerId: string; readonly bestallningId: string | null;
  readonly original: string; readonly bearbetad: string | null; readonly skapad: Date; readonly borttagen: Date | null;
};
export type Stillbild = { readonly ruta: number; readonly filId: string };
export type Snittversion = { readonly version: number; readonly snitt: Snitt; readonly skapad: Date };

/** Rollen dealerworker. Samma film och uppgift en gång till ger `fanns`, annan uppgift eller dealer inaktuell. */
export function sparaTagning(tx: Tx, ny: {
  dealerId: string; bestallningId: string | null; original: string; bearbetad: string | null; uppgift: Tagningsuppgift; av: string;
}): Promise<{ readonly id: string; readonly utfall: 'ny' | 'fanns' }>;
/** Rollen dealerworker. */
export function sparaStillbilder(tx: Tx, val: { tagningId: string; bilder: readonly Stillbild[] }): Promise<void>;
/** `version` är den som läsaren såg, plus ett. Hann någon före blir det inaktuell. */
export function sparaSnitt(tx: Tx, ny: { tagningId: string; version: number; snitt: Snitt; av: string }): Promise<void>;

export function lasTagningar(db: Las, dealerId: string): Promise<readonly Tagning[]>;
export function lasTagning(db: Las, val: { id: string; dealerId: string }): Promise<Tagning | null>;
export function lasStillbilder(db: Las, tagningId: string): Promise<readonly Stillbild[]>;
/** Den senaste om ingen version anges. Prövas också när den läses. */
export function lasSnitt(db: Las, val: { tagningId: string; version?: number }): Promise<Snittversion | null>;
```

- Skrivningen prövar formen före första frågan, tar personens och dealerns lås delat i den ordningen, och låser filerna med `lasFilerForPekare` (slaget `filmklipp`).
- Felen är `ogiltigt`, `saknas` och `inaktuell`, utan värden. En borttagen tagning och en beställning för en annan dealer ger `saknas`.

| Roll | `film_takes` | `film_take_stills` | `film_take_cuts` | De tre kolumnerna i `film_clips` |
|---|---|---|---|---|
| `studio` | Läsa, fylla `removed_at` och `removed_by` | Läsa | Läsa, lägga till | Läsa, lägga till |
| `dealerworker` | Läsa, lägga till allt utom de två | Läsa, lägga till | Läsa, lägga till | Bara läsa, se sist |
| `webb`, `spelserver`, `lasning` | Inget | Inget | Inget | Inget |

## 4. Prov

Inga prov flyttas: de gamla repona har ingen sådan tabell. **S** ska ses falla en gång.

| Prov | Vad |
|---|---|
| `schema-tagning` (nytt) | Ett fall per regel i en tabell. Bara borttagningen går att fylla, hel och en gång. **S** Original, dockfilm och stillbild blir aldrig ett klipps film eller kortspår, åt båda hållen och utan ett kapat klipp. **S** Publik fil och fel eller glömt märke nekas i varje filkolumn. **S** Ett klipp pekar inte på en annan dealers tagning. Dealern får sin person efteråt: paketets fil nekas, och omärkta filer blir personens och stoppar raderingen tills de är borta. Filen går in i en databas med rader och ändrar ingen av dem |
| `roller-matris`, `roller-nekas` (ändrade) | **S** Bara `studio` och `dealerworker` når tabellerna och kolumnerna. Skrivningarna som sin riktiga roll, och tvärtom nekas |
| `filslag`, `raderingslista`, `schema-person` (ändrade) | De tre filkolumnerna nekar en delad fil. Varje kolumn har ett sätt. En person som raderas får ingen ny rad i någon av tabellerna. Vyn har de tre delarna |
| `tagning-lagring` (nytt) | Spara och läsa som rätt roll, omkörning, annan dealer, borttagen tagning, trasigt snitt. **S** Två som sparar samma version samtidigt: en vinner, den andra får `inaktuell` (riktig PostgreSQL) |

Den påhittade personen får en fil till. Därför körs hela `grund/databas`, `grund/filer`, `innehall/personer`, `innehall/filmklipp`, `innehall/rorelsescheman` och `innehall/scener`, en mapp i taget.

## 5. Beroenden och `granser.json`

- Inga nya yttre beroenden. `innehall/filmklipp` får `@scout/grund-filer` och `@scout/innehall-personer`. Läsriktningen är redan tillåten.
- Tre rader sist bland `studio`-raderna: `studio.film_takes`, `studio.film_take_stills` och `studio.film_take_cuts`, ägare `innehall/filmklipp`, inga läsare. Andra går genom dörrarna.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `databasfilen` | `schema/069-tagningar.sql`, `roller/`, `schemakrav.ts`, `grund/databas/LAS-MIG.md`, `granser.json` och proven `schema-baslinje`, `roller-matris`, `roller-nekas` | Inget. Skriver SQL-filen, rättigheterna och summan **först av allt** |
| `proven` | `schema-tagning`, `hjalp-person`, `filslag`, `raderingslista.ts`, `schema-person` | SQL-filen |
| `dorrarna` | `innehall/filmklipp` och låsfilen | SQL-filen för proven. Räkningen och dörrarna skrivs under tiden |

## Till ledaren

- **Ett beslut före 6.5-3 och 6.4-3:** förplanens tabell ger dealerworkern att lägga till klipp med de nya kolumnerna, och avgörandet för leveransen säger att den rätten inte ändras här. Jag följer avgörandet. Workern kan alltså spara ett klipp, men inte säga vilket snitt det kom ur, förrän den här raden finns i `03-rattigheter.sql`, med samma sak i `matris.ts`: `GRANT INSERT (take_id, cut_version, cut_position) ON studio.film_clips TO dealerworker;`
- **Körningen i molnet:** `069` är högst, lägger till tre tomma kolumner i `film_clips` och ändrar ingen rad. Nästa fil som ersätter `dealer_files` eller `film_clip_files_apart` utgår från `069`.
- **Krockar vid intaget:** 6.8-3 ändrar också början och slutet av `innehall/filmklipp/lagring.ts`. SQL får bara ligga i `lagring.ts`, så en egen fil går inte. Båda sidor behålls.
- **6.5-1, 6.5-2 och 6.4-3:** jobb om en tagning ska ha dealerns id i målet, annars ser raderingen dem bara om de bär personen. *Radera tagningen* tar dealerns lås ensamt.
