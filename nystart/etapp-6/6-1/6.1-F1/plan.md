# 6.1-F1: journalens nya ord och rätten att köpa

**Slutsats:** ett ändrat kontrakt i två paket, `grund/bolag` och `grund/konton`, och en rad i `granser.json`. Två delar som inte skriver i samma filer, omkring 200 rader med prov (skattat). Ingen databasfil, inget nytt beroende och ingen ändring i ytorna.

**Databasen räcker som den är (läst).** `identity.journal` prövar bara ordets form och längd (`001-baslinje.sql`), och listan ägs av `grund/bolag`. Alla sexton orden har rätt form.

**Ändrat efter granskningen (rattning.json):** kravet på de nya orden är strängare än det som står nedan. Varje ord har en sluten lista över fält, en kod kommer ur en fast lista, radens `slag` är ordets första led, och bara `game.followed` får bära ett bolags id. `LAS-MIG.md` i `grund/bolag` gäller före den här planen.

Underlag: [plan-6-1](../../plan-6-1.md) avsnitt 5 och 7, och [dorrar-6](../../dorrar-6.md) avsnitt 1, som går före.

## 1. Innehåll

| Fil | Vad | Del |
|---|---|---|
| `grund/bolag/typer.ts` | De sexton orden sist i `Handling` | journal |
| `grund/bolag/journal.ts` | Orden sist i den slutna listan, märkta `'utan_text'`, och formkravet på deras rader | journal |
| `grund/bolag/prov/journal.test.ts` | Listan är 47 ord i stället för 31. Tre nya prov | journal |
| `grund/bolag/LAS-MIG.md` | Avsnittet *Journalen*: formkravet, och när en rad får bära ett bolags id | journal |
| `grund/konton/roller.ts` | `jobb.kopa` i `BARA_ADMIN`, och skälet i kommentaren | ratt |
| `grund/konton/LAS-MIG.md` | Raden om `BARA_ADMIN`: också rätten som kostar pengar hos en leverantör | ratt |
| `grund/konton/prov/roller.test.ts`, `skydd.test.ts` | Facit och rutten | ratt |
| `grund/bolag/prov/krav.test.ts` | Samma nej genom `kravBehorighet` | ratt |
| `granser.json` | En rad, se avsnitt 5 | ratt |

**Orden:** `scene.released`, `game.followed`, `clip.withdrawn`, `clip.removed`, `person.created`, `person.consented`, `person.withdrawn`, `person.erasure_started`, `dealer.received`, `dealer.approved`, `purchase.approved`, `dealer.person_denied`, `dealer.person_linked`, `dealer.retired`, `dealer.removed`, `take.removed`.

**Formkravet.** Listan har i dag ingen typ för detaljerna: `Journalrad.detalj` är `object`. Journalen kan aldrig ändras, så ett namn där överlever en radering av personen. Därför prövar `skrivJournal` raderna med de nya orden:

- `id` är ett uuid eller ett avtryck (64 hexadecimala tecken), aldrig en `slug`.
- Varje fält i `detalj` är ett uuid, ett avtryck, ett ändligt tal, sant eller falskt, `null`, en kod, eller en lista av sådana. En kod är högst 40 tecken: små bokstäver a till z, siffror, punkt, streck och understreck, och den börjar med en bokstav. Inga objekt i objekt.
- Allt annat kastar `BolagsFel('lagring')`, som en okänd handling. De 31 gamla orden ändras inte: `game.renamed` bär spelets namn med flit.

Kravet stoppar inte ett ensamt förnamn i små bokstäver. Det står i `LAS-MIG.md` som en regel för den som anropar.

**Lämnas:** alla anrop med orden (6.1-2 och framåt), alla rutter som kräver `jobb.kopa` (6.4-5, 6.7-6, 6.8-2, 6.8-4), förarbetet i `skyddad` (6.1-F2) och publiceringen (6.1-F3).

## 2. Det ägaren kan se

Inget på skärmen. I dag går bara rollen `admin` att dela ut (läst i `scoutkonton.ts`), så ingen som har ett konto förlorar något. På den egna datorn, från repots rot:

- `node verktyg/prov.ts grund/konton` visar *bara admin får köpa*.
- `node verktyg/prov.ts grund/bolag` visar att de nya orden går in och att ett namn nekas.

## 3. Dörrar

Inga nya funktioner. Namnen som `prov/dorr.test.ts` låser i båda paketen är oförändrade.

```ts
// @scout/grund-bolag
export type Handling = /* de 31 i dag */ | 'scene.released' | 'game.followed' | /* … */ | 'take.removed'; // 47
export const JOURNALHANDLINGAR: readonly Handling[]; // 47
export const skrivJournal: Journalskrivare;          // samma signatur, med formkravet på de nya orden

// Inre i journal.ts. En handling utan rad är fortfarande ett typfel.
const HANDLINGAR: Readonly<Record<Handling, true | 'utan_text'>>;

// @scout/grund-konton/regler
export function scoutHarRatt(roll: unknown, vy: unknown, ratt: unknown): boolean;
// 'jobb.kopa': sant bara för admin i vyn Utvecklare. Förut också för developer.
```

`scoutHarRatt` är den enda prövningen av Scouts rätt (läst). `skyddad`, `provaSida`, spelserverns kanal, `kravScoutratt` och `kravBehorighet` går genom den, så ändringen gäller överallt på en gång.

## 4. Prov

Inget flyttas ur de gamla repona: 0 fall. Alla är ändrade eller nya, och varje nytt prov ses falla en gång mot koden före ändringen.

| Fil | Prov | Slag |
|---|---|---|
| `journal.test.ts` | Databasen tar emot varje ord, nu 47. En okänd handling kastar. Provet av länken går redan igenom hela listan | ändrat |
| `journal.test.ts` | De sexton orden, skrivna för hand: id:n, tal, koder och listor går in oförändrade. Text med blanksteg, versal, å eller snabel-a, ett objekt, för lång kod och en `slug` som `id` kastar `lagring`, och inget skrivs. `game.renamed` med ett namn går in som förut | nytt |
| `journal.test.ts` | **Bolagsgränsen:** varje nytt ord skrivet för bolag A, för bolag B och utan bolag. Bolag A:s administratör ser bara A:s rader och får `saknas` för B. Läsaren och vyn Utvecklare får `nekad` för hela journalen, och ser inget av orden i urvalet publiceringar | nytt |
| `journal.test.ts` | Rollen `studio` skriver ett nytt ord men läser det inte | utökat |
| `roller.test.ts` | Facit: `jobb.kopa` i `BARA_ADMIN`, och antalet ja blir 29 + 13 + 27 + 12. Matrisen jämför varje roll, vy och rätt mot ett facit för hand, så en annan rätt som flyttats på köpet fäller provet | ändrat |
| `roller.test.ts` | *Bara admin får köpa:* `admin` i vyn Utvecklare får. `admin` i vyn Chef, `chief`, `developer`, `operator` och `player` nekas i båda vyerna. `developer` har kvar sina tolv andra rätter, utskrivna. Provet *kan aldrig göra en administratör* går i dag igenom hela `BARA_ADMIN` i vyn Chef, och får de två kontorätterna utskrivna i stället | nytt och ändrat |
| `skydd.test.ts` | En skrivande rutt med `jobb.kopa`: `admin` får 200. `developer` och `chief` får 403 och `gor` körs aldrig. Samma `developer` får 200 med `innehall.skriva`. Provet som går igenom alla rätter räknar med `scoutHarRatt` själv och märker därför inte ändringen | nytt |
| `krav.test.ts` | Genom `kravBehorighet`, i en egen värld: en `developer` nekas `jobb.kopa` för ett bolag och för alla, men får `innehall.skriva`. En `admin` i vyn Utvecklare får båda | nytt |

`matris.test.ts` och `behorighet.test.ts` i `grund/bolag` nämner eller räknar rätterna men provar Scout bara som `admin`. De ändras inte och ska vara gröna. Ingen rutt, sida eller prov i ytorna lutar sig på `jobb.kopa` (sökt i hela repot).

## 5. Beroenden och granser.json

Inget nytt beroende. En rad: `"grund/filer/radering.ts"` i `aldrig_i_webblasaren`. [plan-6-2](../../plan-6-2.md) avsnitt 3 namnger filen, listan räknar upp `grund/filer` fil för fil, och en fil som saknas fäller inget (läst i `granser.ts`).

De andra dörrarna i 6.1 till 6.3 täcks redan: `innehall/*/lagring.ts`, `grund/publicering` och läsordningen mellan innehållsslagen (läst).

| Raden som väntar | Leverans | Skäl |
|---|---|---|
| Tabellen och vyerna i 6.3-F1. Klippvalens två tabeller med läsare | 6.3-F1, 6.2-F1 | Varje databasfil lägger in sina tabeller |
| `innehall/personer` läser `studio.dealers`. `innehall/dockor` läser `studio.scene_versions` | 6.3-F3, 6.3-3 | Den PR som först läser en tabell lägger till läsaren |
| `innehall/personer/*` och `innehall/dockor/*` stryks ur `vantar` | Den som skapar filen | En byggare stryker sin egen rad (dorrar-6, *Delade filer*) |
| `grund/jobb`, `studio.orders`, `studio.job_workdirs` och dörren för personbeviset | Ledet som bygger kön | Rörs inte här |

## 6. Delarna

Två delar, samtidigt. Ingen behöver den andras kod.

1. **journal** skriver `grund/bolag/typer.ts`, `journal.ts`, `LAS-MIG.md` och `prov/journal.test.ts`.
2. **ratt** skriver `grund/konton`, `grund/bolag/prov/krav.test.ts` och `granser.json`.

**Hopsättningen kör:** typer, lint, granser och form. `node verktyg/repo.ts`. `node verktyg/prov.ts` för `grund/bolag`, `grund/konton`, `ytor/webb` och `verktyg`, en i taget. `node prov/databas/kor.ts grund/bolag grund/konton grund/databas`. `npm run bygg` en gång, eftersom `ytor/webb` läser båda paketen.

## Till ledaren

- **Formkravet på de nya orden är mitt val.** Det är omkring 25 rader (skattat) och går att stryka utan att något annat ändras.
- **En rad med ett bolags id syns för det bolagets administratör, med detaljerna** (läst i `journallasning.ts`). Orden om person, dealer, klipp, tagning och köp ska därför skrivas med `operatorId: null`. Bara `game.followed` bär spelets bolag. Det skrivs i `LAS-MIG.md`, och varje rutt som använder ett ord provar det.
- **Två händelser i plan-6-2 saknar ord bland de sexton:** kommandot som stänger en arbetsmapp när datorn är borta (avsnitt 4, "med ägarens konto i journalen") och *red ut* ett köp (6.4-5). Inget läggs till här.
- plan-6-1 avsnitt 7 säger raderna för dörrarna "i 6.1 till 6.4". Ledarens avgörande för leveransen säger 6.1 till 6.3, och det gäller.
