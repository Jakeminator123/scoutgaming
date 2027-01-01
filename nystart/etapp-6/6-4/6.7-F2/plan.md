# 6.7-F2: databasfilen dockbyggen

**Slutsats:** en databasfil, `070`, med `doll_builds` och `doll_build_files`, rättigheterna, formatet `byggformat.ts` och lagringens dörrar. Tre delar, omkring 1 200 rader med prov (skattat; förplanen säger 600, utan dörrarnas prov). Filen ersätter vyn `studio.dealer_files` och inget annat. Den rör inte `erase_person`, tar inte bort data och ändrar ingen rad. Inget nytt beroende.

## 1. Innehåll

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `grund/databas/schema/070-dockbyggen.sql` (ny) | Tabellerna, spärrarna och vyn | 170 | databasfilen |
| `grund/databas/roller/03-rattigheter.sql`, `matris.ts` | Rättigheterna, sist under en egen rubrik | 35 | databasfilen |
| `grund/databas/schemakrav.ts`, `LAS-MIG.md`, `granser.json` | Summan, nummerraden, reglerna, två ägarrader | 25 | databasfilen |
| `grund/databas/prov/schema-baslinje`, `roller-matris`, `roller-nekas` | Nycklar utan index, vem som når vad | 60 | databasfilen |
| `grund/databas/prov/schema-dockbygge.test.ts` (ny) | Tabellernas regler och personens gräns | 230 | proven |
| `grund/databas/prov/hjalp-person.ts`, `raderingslista.ts`, `filslag`, `schema-person`, `schema-tagning` | Den påhittade personen får ett bygge, och tabellerna in i listorna | 90 | proven |
| `innehall/dockor/byggformat.ts` (ny), `prov/byggformat.test.ts` (ny) | Källor, steg, filslag och prövningen. Går att läsa i webbläsaren | 130 | dörrarna |
| `innehall/dockor/lagring.ts`, `package.json`, `LAS-MIG.md` | Dörrarna i avsnitt 3, sist i filen | 210 | dörrarna |
| `tjanster/dealerworker/jobb/dockbyggen.test.ts` (ny) | Lagringen mot databasen. `innehall/dockor` får inte ha databasprov (dess `LAS-MIG.md`), så den ligger bredvid `dealern.test.ts` | 250 | dörrarna |

| Tabell | Kolumner |
|---|---|
| `doll_builds` | `id`, `dealer_id`, `dealer_kind` (alltid `docka`), `person_id` (får vara tom), `source` (`surface`, `inputs`), `rig_id`, `hand_profile`, `created_by`, `created_at`, `closed_at` |
| `doll_build_files` | `id`, `build_id`, `dealer_id`, `kind`, `view` (får vara tom), `asset_id`, `job_id` (får vara tom), `created_at`, `chosen_at`, `chosen_by` |

| Sak | Så blir det | Skäl |
|---|---|---|
| `dealer_id` också i filerna | Sammansatt nyckel `doll_build_files_build` till bygget | Spärrarna i `062` och `067` läser dealern ur raden, som för stillbilderna i `069` |
| Byggets person | Är dealerns när raden skrivs, också när den saknas (`build_person_follows_dealer`). `inputs` kräver en person (`doll_builds_inputs_has_person`) | Som beställningen. Får dealern sin person senare hittas bygget genom dealern |
| Ingen fri text | `kind`, `view` och `hand_profile` är koder med formkrav. Listan över slag står i koden | Ett nytt slag kräver ingen databasfil, och raderingen har inget att tömma |
| Filerna är privata | Regeln `doll_build_files_private` | De kan visa ansiktet. De lätta, publika filerna hör till dockans version |
| Ett öppet bygge per dealer | Unikt index `doll_builds_one_open` | **Avvikelse:** förplanen säger radlås, men två som startar samtidigt har ingen rad att låsa |
| Ett val per slag och vinkel | Radlås på bygget i koden, och unikt index `doll_build_files_one_chosen` | Två val samtidigt ger ett val |
| Samma fil i samma bygge | En rad (`doll_build_files_one_row`) | Ett jobb som körs om ger ingen andra rad |
| En fil till ett stängt bygge | Sparas, men går inte att välja | Den kan vara betald. Utan rad hittas den inte när en dealer utan person raderas |
| Dealern får sin person | Egen utlösare på `studio.dealers` nekar en fil ur paketets rörelser | Som `069`: funktionen i `067` känner inte tabellen |

**Raderingen:** filerna tas genom vyn, med delen `build_file`. Vyn skrivs av ordagrant ur `069`, med en `UNION` till. `erase_person` ur `068` är orörd: den räknar redan filerna genom vyn och svarar inte klart så länge en är kvar. Raderna ligger kvar som tagningarnas, utan namn och text, och varje fil de pekar på är borta.

**Lämnas till senare:** rutterna, jobbet `dockbygge` och förloppet (6.7-1), mätningen och att välja personens bilder (6.7-F6, 6.7-4), köpen (6.7-F7). Ingen tjänst kräver `070` vid start förrän 6.7-1.

## 2. Det ägaren ser

Inget, och inget nytt går att öppna. På den egna datorn: `node verktyg/prov.ts grund/databas`, `node verktyg/prov.ts innehall/dockor` och `node verktyg/prov.ts tjanster/dealerworker`.

## 3. Dörrar

Ny dörr, `@scout/innehall-dockor/byggformat`:

```ts
/** yta är en färdig yta utan leder, underlag är personens bilder och film. I databasen: surface och inputs. */
export type Byggkalla = 'yta' | 'underlag';
export const BYGGSTEG = ['kropp', 'mun', 'tal', 'slut'] as const;
export type Byggsteg = (typeof BYGGSTEG)[number];
export type Byggfilslag = 'yta' | 'vy' | 'matning' | Byggsteg;
/** vy: om raden ska ha en vinkel. valbar: bara yta och vy. filslag är personer för vy och matning, annars dockor. */
export const BYGGFILER: Readonly<Record<Byggfilslag, {
  readonly filslag: 'dockor' | 'personer'; readonly filtyper: readonly string[]; readonly vy: boolean; readonly valbar: boolean;
}>>;
export type Byggfil = {
  readonly id: string; readonly slag: Byggfilslag; readonly vy: string | null; readonly filId: string;
  readonly jobbId: string | null; readonly skapad: Date; readonly vald: boolean;
};
export type Bygge = {
  readonly id: string; readonly dealerId: string; readonly personId: string | null; readonly kalla: Byggkalla; readonly riggId: string;
  readonly handprofil: string; readonly skapad: Date; readonly stangt: Date | null; readonly filer: readonly Byggfil[];
};
/** Varje brist är en mening, och en tom lista betyder godkänt. */
export function provaByggfil(v: { readonly slag: unknown; readonly vy: unknown }): readonly string[];
/** Den valda för yta och vy, annars den senaste. */
export function gallandeFil(filer: readonly Byggfil[], slag: Byggfilslag, vy?: string | null): Byggfil | null;
```

Nytt i `./lagring`, bara för servern. De som skriver äger inte transaktionen:

```ts
/** Rollen studio. Prövar personens ja. Samma öppna bygge en gång till ger `fanns`, ett annat öppet bygge inaktuell. */
export function startaBygge(tx: Tx, ny: {
  dealerId: string; kalla: Byggkalla; riggId: string; handprofil: string; av: string; nu: Date;
}): Promise<{ readonly id: string; readonly utfall: 'ny' | 'fanns' }>;
/** Rollerna studio och dealerworker. Samma fil en gång till ger `fanns`, med ett annat slag, en annan vy eller ett annat jobb inaktuell. */
export function sparaByggfil(tx: Tx, ny: {
  byggId: string; slag: Byggfilslag; vy: string | null; filId: string; jobbId: string | null;
}): Promise<{ readonly id: string; readonly utfall: 'ny' | 'fanns' }>;
/** Rollen studio. Byter valet för radens slag och vy. Det senaste av två val gäller. Stängt bygge ger inaktuell. */
export function valjByggfil(tx: Tx, val: { byggId: string; byggfilId: string; av: string }): Promise<void>;
/** Rollen studio. En gång till ändrar inget. */
export function stangBygge(tx: Tx, byggId: string): Promise<void>;
export function lasBygge(db: Las, id: string): Promise<Bygge | null>;
/** Det nyaste först. Filer som är begärda bort är inte med, varken här eller i lasBygge. */
export function lasByggen(db: Las, dealerId: string): Promise<readonly Bygge[]>;
```

- **Låsen:** person, dealer, bygge. `startaBygge` går genom `dealerbevis` i `innehall/personer`, så ett saknat eller återkallat ja, och en person som raderas, stoppar bygget. De andra tar personens och dealerns lås delat. Val och stängning låser sedan byggets rad med `FOR UPDATE`.
- Felen är `ogiltigt`, `saknas` och `inaktuell`, och personens egna koder ur `dealerbevis`. Inget fel bär ett värde.

| Roll | `doll_builds` | `doll_build_files` |
|---|---|---|
| `studio` | Läsa, lägga till, fylla `closed_at` | Läsa, lägga till, ändra `chosen_at` och `chosen_by` |
| `dealerworker` | Läsa | Läsa, lägga till allt utom valet |
| `webb`, `spelserver`, `lasning` | Inget | Inget |

## 4. Prov

Inga prov flyttas: de gamla repona har ingen sådan tabell. **S** ska ses falla en gång.

| Prov | Vad |
|---|---|
| `schema-dockbygge` (nytt) | Ett fall per regel. Bara `closed_at` (en gång) och valet går att ändra. **S** Publik fil, fel märke och glömt märke nekas. **S** Byggets person är dealerns. **S** Köpt vy, yta och mätning stoppar raderingen en i taget tills de är borta, också omärkta hos en dealer som fick sin person efteråt. Efteråt finns ingen fil kvar, och grannens är orörda. Filen går in i en databas med rader och ändrar ingen |
| `roller-matris`, `roller-nekas` (ändrade) | **S** Bara `studio` och `dealerworker` når tabellerna. Dealerworkern väljer inget och stänger inget, och skriver aldrig `person_inputs.selected` |
| `filslag`, `raderingslista`, `schema-person` (ändrade) | Filkolumnen nekar en delad fil. Varje kolumn har ett sätt. En person som raderas får varken ett nytt bygge eller en ny fil |
| `schema-tagning`, `filslag` (ändrade) | De installerar äldre versioner. Rättigheterna nämner nu `070`, så de väntade felen och raderna ändras |
| `byggformat` (nytt) | Slag, vy och filen som gäller |
| `dockbyggen` (nytt) | Varje dörr som sin riktiga roll, omkörning, stängt bygge, fel filslag, återkallat ja. **S** Två starter samtidigt ger ett bygge, och två val samtidigt ett val (riktig PostgreSQL) |

## 5. Beroenden och `granser.json`

- Inga nya beroenden, varken yttre eller inom repot. Låsfilen ändras inte.
- Två rader efter `studio.film_take_cuts`: `studio.doll_builds` och `studio.doll_build_files`, ägare `innehall/dockor`, inga läsare. Studion och dealerworkern går genom `./lagring`, och raderingen genom vyn.

## 6. Delarna

| Del | Väntar på |
|---|---|
| `databasfilen` | Inget. Skriver SQL-filen, rättigheterna och summan **först av allt** |
| `proven` | SQL-filen |
| `dorrarna` | SQL-filen för databasprovet. Formatet och dörrarna skrivs under tiden |

## Till ledaren

- **«Ingen rad kvar», avgör före körningen i molnet:** uppdraget säger att ingen rad ska peka på personen efter en radering. Det gör byggets rad: `doll_builds.person_id` leder till personens tömda rad, och båda tabellerna har kvar dealerns id. Filerna är borta. Leveransen följer målbilden (*Radera en person*) och [plan-6-2](../../plan-6-2.md): raderna ligger kvar, filerna är borta. `person_id` ligger kvar på samma sätt i `dealers`, `orders`, `jobs` och `purchases` sedan `062`. Ska pekaren ändå bort måste `070` ändras innan den körs: ett undantag i `append_only` och i `doll_builds_inputs_has_person`, och en tömning i `erase_person` ur `068`.
- **Körningen i molnet:** `070` skapar två tomma tabeller, en utlösare på `studio.dealers` och vyn. Nästa fil som ersätter `dealer_files` utgår från `070`, och en som ersätter `erase_person` fortfarande från `068`.
- **6.7-1:** jobbets mål ska vara `dealer/<id>/bygge/<id>`, annars hittar raderingen inte ett jobb utan person. Ordet `bygge` saknas i `MALORD` i `grund/jobb/koder.ts`. Studion stänger bygget när dockan godkänns eller ägaren börjar om, för dealerworkern får inte.
- **6.7-4:** dörren som sätter `person_inputs.selected` saknas i `innehall/personer/lagring.ts`. Dealerworkern har sedan `062` rätt att lägga till underlag, utom valet. Den rätten ändras inte här.
