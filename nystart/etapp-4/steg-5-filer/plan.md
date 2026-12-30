# Etapp 4, steg 5, första delen: filer

Planen gäller bara `grund/filer`. Publiceringen (del C–F i [plan-5.md](../plan-5.md)) byggs i en senare körning, när steg 4 finns. Säger planerna olika gäller [dorrar.md](../dorrar.md), utom på de punkter som står under "Rättat mot dorrar.md" i avsnitt 3.

Gamla sökvägar gäller facit `09a3002b`. Nya sökvägar gäller det här repot.

**Kort**

- 7 av stegets 34 rader ur flyttlistan. 29 av 32 gamla fall tas in.
- En förberedelse och två delar: **A lagret** och **B registret**. De skriver aldrig i samma fil.
- En ny tabell, `studio.upload_permits`, och en ny spärr på `studio.assets`: en persons fil kan aldrig ligga i det publika lagret.
- Inga nya beroenden. Leverantörens paket och de riktiga lagringsplatserna väntar på en egen PR och ägarens ja.

| Kontrollerat i förväg, utanför repot | Utfall |
|---|---|
| SQL för `031` i avsnitt 7, i PGlite ovanpå grundschemat och fixturen | Går in. 8 nekade och 3 godtagna rader gav rätt svar |
| Signaturerna i avsnitt 3 som deklarationer, med TypeScript 7.0.2 och repots `tsconfig.json` | Inga fel. En `repo`-fil går inte att lämna ut och ett påhittat `Filprov` går inte att skicka in |

Inga andra prov är körda. Antalet gamla fall är räknat i filerna.

## 1. Vad steget levererar

Paketet `@scout/grund-filer` i `grund/filer/`:

| Fil | Innehåll | Ägare |
|---|---|---|
| `package.json`, `LAS-MIG.md` | Dörrarna `.`, `./format` och `./lokal`, och mappens regler | A |
| `index.ts` | Dörren, bara utskrivna exporter | A |
| `typer.ts` | Alla typer som delarna delar: klient, lager, fil, tillstånd | A |
| `fel.ts` | `FilFel` | A |
| `format.ts` | Ren kod: slag, filtyper, största storlek, sökvägar, prövning av en filpost, publik adress | A |
| `leverantor.ts` | Internt: tidsgränser, kontroll av leverantörens adress och felens diagnos utan text. Delas av `lager.ts` och `publikt.ts` | A |
| `cache.ts` | Nedladdningscachen: tak i byte, äldst bort först, fil i bruk skyddas | A |
| `lager.ts` | Privat lager: spara, pröva metadata, pröva innehåll, öppna prövad fil | A |
| `utlamning.ts` | HTTP-svaret: Range, HEAD, ETag, CSP med sandbox, bilaga | A |
| `aterprov.ts` | 304 och cachehuvuden | A |
| `publikt.ts` | Publika lagret: avtrycket i namnet, aldrig överskrivning, aldrig en persons fil | A |
| `lokal.ts` | Filklient för lokal körning och prov, bakom samma gränssnitt som leverantören | A |
| `register.ts` | Rader i `studio.assets` | B |
| `tillstand.ts` | Uppladdningstillstånd: beställning, nyckel, prövning och slutanrop | B |
| `prov/` | Se avsnitt 4 | A och B |

I databasen: `grund/databas/schema/031-uppladdningar.sql` (B, skrivs i förberedelsen).

`publikt.ts` står på B i plan-5. Den ligger på A här, eftersom den delar klient, tidsgränser och felhantering med det privata lagret.

### Bakgrunder och bolag

Ägaren vill att det ska bli mycket lättare att para ihop bakgrunder med bolag. I det gamla repot skapade varje bolag egna rum med egna kopior. Registret gör sin del genom att aldrig känna till bolag:

- En bakgrund är **en fil och en rad**. Bolaget finns varken i sökvägen, i raden eller i tillståndet. Samma bild kan ligga i hur många scener som helst utan kopior.
- Bakgrunden väljs på **ett** ställe: i scenen (`studio.scene_versions.background_id`).
- Den enda kopplingen till ett bolag är att scenen tilldelas (`publish.operator_scenes`).

Det skrivs som regel i `LAS-MIG.md`. Vad publiceringen och studion behöver göra står i avsnitt 9.

## 2. Rad för rad ur flyttlistan

| Gammal fil | Ny fil | Sätt | Del | Vad som följer med |
|---|---|---|---|---|
| `packages/shared/studio-error.mjs` | `grund/filer/fel.ts` | flytta | A | Kod och status. Skrivs färdig i förberedelsen. Fri text följer inte med, felet bär bara en fast kod |
| `packages/studio-registry/server/private-media-contract.mjs` | `grund/filer/format.ts` | bind om | A | 1 GiB, prövning av posten, teckenkodning bara för JSON och glTF. Skrivs färdig i förberedelsen. Dealerns identitet, de äldre sökvägarna, ljudfiler och SVG stryks |
| `packages/studio-registry/server/blob-reader.mjs` | `grund/filer/cache.ts`, `lager.ts`, `utlamning.ts`, `leverantor.ts` | bind om | A | Hela beteendet, se listan nedan |
| `packages/studio-registry/server/private-media-revalidation.mjs` | `grund/filer/aterprov.ts` | flytta | A | 304 bara när identiteten stämmer. Fel sparas aldrig i cache |
| `apps/admin/test/media/registry/cloud-media-store.test.mjs` | `grund/filer/prov/lager.test.ts` | bind om | A | 20 av 23 fall |
| `apps/admin/test/media/registry/private-media-check.test.mjs` | `grund/filer/prov/cache.test.ts` | flytta | A | 5 av 5. Fixturens mp4 blir GLB |
| `test/media/private-media-revalidation.mjs` | `grund/filer/prov/aterprov.test.ts` | flytta | A | 4 av 4 |

Del B har ingen gammal rad. `register.ts` och `tillstand.ts` är nya och kommer ur [KRAV](../../slutdomar/KRAV.md) 1 och 2. Facit för villkoren är den gamla uppladdningstjänsten: 15 minuter, exakt en sökväg, en typ, en största storlek, ingen överskrivning.

**Beteendet i `blob-reader.mjs` som ska vara kvar:**

- **Cachen:** 400 MB om inget annat sägs, och ett oläsligt värde ger 400 MB. Räknas en gång per mapp från det som redan ligger på disk. `.part`-filer räknas och rensas aldrig. En fil som hämtas eller lämnas ut rensas aldrig. En rensning som misslyckas räknas tillbaka och fäller aldrig en utlämning.
- **Filens namn i cachen** är sha256 av sökvägen plus filslut. Mappen får inte vara en länk.
- **Nedladdningen:** skrivs till en `.part`-fil och får sitt namn först när storlek och sha256 stämmer. Två som vill ha samma fil delar en nedladdning, och den som ger upp avbryter inte den andra.
- **Tidsgränser:** 60 sekunder för att spara och hämta, 15 för metadata och borttagning.
- **Komprimerat svar eller saknad längd** godtas, men antal byte och sha256 efter uppackning måste stämma.
- **Leverantörens adress** måste vara `https`, rätt värd (`<namn>.private.blob.vercel-storage.com`) och exakt sökvägen. Annars nekas svaret.
- **Prövad fil:** beviset gäller filens id, storlek och tider på disk, högst 1024 bevis. Filen prövas igen efter att den har lämnats ut.
- **Sparandet** läser tillbaka filen. Går något fel tas bara det objekt bort som anropet själv skapade.
- **Diagnosen** av leverantörens fel har namn, kod, status, sort och ursprung. Aldrig meddelandet eller en adress.

Det som inte följer med: miljövariablerna (tjänsten skickar in nyckel och cachestorlek), `trustedProxyOrigin`, `onMetadata` och `deleteManagedMediaObject`. Den sista är radering av registrerade filer och hör till etapp 6, steg 3.

### Rader som hör till publiceringen

De 27 andra raderna tas i nästa körning av steg 5. **Skäl:** de prövar behörighet, tar bolagets lås och skriver journalen, och det finns i steg 4. Facit och detaljer står i plan-5, avsnitt 2.

| Gammal fil | Ny fil i `grund/publicering` | Sätt | Senare del |
|---|---|---|---|
| `apps/admin/lib/design-preview-catalog.mjs` | `lagring/chef.ts`, `lagring/spelbart.ts` | skriv om | F |
| `apps/admin/lib/partner-assignment.mjs` | `lagring/tilldelning.ts`, `lagring/publicera.ts` | skriv om | D |
| `apps/admin/lib/partner-table-api.mjs` | `lagring/lage.ts`, `lagring/publicera.ts` | skriv om | D |
| `apps/admin/lib/permanent-deletion-api.mjs` | `lagring/borttagning.ts` | skriv om | E |
| `apps/admin/lib/resource-lifecycle-api.mjs` | `lagring/lage.ts` | skriv om | D |
| `apps/admin/lib/rooms/presentation-room-api.mjs` | `lagring/skapa.ts` | skriv om | D |
| `apps/admin/lib/rooms/room-game-config-api.mjs` | `lagring/publicera.ts` | skriv om | D |
| `packages/navigation/game-entry.mjs` | `adress.ts` | bind om | C |
| `packages/navigation/table-address.mjs` | `adress.ts` | flytta | C |
| `packages/operators/server/operator-portal-store.mjs` | `lagring/adressbyte.ts` | skriv om | E |
| `packages/operators/server/public-rooms.mjs` | `lagring/lobby.ts` | skriv om | F |
| `packages/presentation/contracts/game-lane-id.mjs` | `adress.ts` | skriv om | C |
| `packages/presentation/contracts/operator-rooms-contract.mjs` | `lobbyform.ts` | skriv om | C |
| `packages/presentation/contracts/presentation-room.mjs` | `lagring/skapa.ts`, `adress.ts` | skriv om | D |
| `packages/presentation/server/game-entry-selector.mjs` | `lagring/uppslag.ts` | skriv om | F |
| `packages/presentation/server/room-game-publication.mjs` | `lagring/publicera.ts` | skriv om | D |
| `packages/shared/table-address-name.mjs` | `adress.ts` | flytta | C |
| `services/game/operators/public-operator-rooms.mjs` | `lagring/lobby.ts` | bind om | F |
| `services/game/operators/public-operators.mjs` | `lagring/lobby.ts` | bind om | F |
| `services/game/operators/table-address-api.mjs` | `lagring/uppslag.ts` | skriv om | F |
| `apps/admin/test/operators/partner-table-actions.test.mjs` | `prov/lage.test.ts`, `prov/publicera.test.ts` | bind om | D |
| `apps/admin/test/rooms/room-lifecycle.test.mjs` | `prov/lage.test.ts` | bind om | D |
| `test/fixtures/room-game-config-sql-checks.mjs` | `prov/samtidigt.test.ts` | skriv om | D |
| `test/operators/operator-portal-postgres.mjs` | `prov/adressbyte.test.ts` | bind om | E |
| `test/operators/public-operators.mjs` | `prov/lobby.test.ts` | bind om | F |
| `test/operators/table-address-api.mjs` | `prov/uppslag.test.ts` | bind om | F |
| `test/operators/table-address-postgres.mjs` | `prov/uppslag.test.ts` | bind om | F |

## 3. Dörrarna

### `@scout/grund-filer/format` (ren kod)

```ts
/** Samma lista som spärren på studio.assets.kind. rigg ligger i repot och laddas aldrig upp. */
export type Slag = 'personer' | 'dockor' | 'rorelser' | 'rigg' | 'bord' | 'bakgrunder' | 'scener' | 'filmklipp';
/** blob är det privata lagret. */
export type Filpost = { store: 'blob' | 'public'; path: string; sha256: string; bytes: number; contentType: string };

export const SLAG: readonly Slag[];
export const STORSTA_FIL: number;                              // 1 073 741 824 byte
export const FILTYPER: Readonly<Record<string, string>>;       // innehållstyp till filslut
export function filsokvag(slag: Slag, id: string, sha256: string, contentType: string): string;   // RangeError vid fel värde
export function lasFilsokvag(path: string): { slag: Slag; id: string; sha256: string; filslut: string } | null;
export function provaFilpost(varde: unknown): Filpost | null;  // null vid fel; servern kastar FilFel
export function sammaFiltyp(faktisk: string, vantad: string): boolean;
export function publikAdress(sokvag: string, vard: string): string;   // värden kommer ur tjänstens miljö; RangeError vid fel värde
```

- **Sökvägen** är `<slag>/<id>/<sha256>.<filslut>`. `id` är filens id i registret. Inget annat ryms i den, så varken bolag, person eller dealer syns. `rigg` ger ingen sökväg.
- **`FILTYPER`:** `image/png` png, `image/jpeg` jpg, `image/webp` webp, `video/mp4` mp4, `video/webm` webm, `video/quicktime` mov, `model/gltf-binary` glb, `model/gltf+json` gltf, `application/json` json, `application/pdf` pdf. SVG finns inte. En ny filtyp är en rad till.
- **`provaFilpost`** kräver att avtryck och filslut i sökvägen stämmer med posten, och nekar `personer/` i det publika lagret. Den ger ett nytt objekt med exakt de fem fälten. Andra fält tas bort i stället för att nekas, så att en `Fil` ur registret kan skickas rakt in.
- **`sammaFiltyp`** godtar tillägget `charset=utf-8` bara för JSON och glTF.
- **`publikAdress`** kräver en värd av formen `<namn>.public.blob.vercel-storage.com` och nekar `personer/`.
- Filen läser inte `fel.ts`, som drar in databaspaketet.

### `@scout/grund-filer` (servern)

```ts
import type { FileHandle } from 'node:fs/promises';
import { SakertFel, type Las, type Tx } from '@scout/grund-databas';

export type FilFelKod = 'felformad' | 'nekad' | 'saknas' | 'avbruten' | 'inaktuell' | 'for_stor' | 'fel_typ' | 'ogiltigt' | 'lagring';
export class FilFel extends SakertFel {
  override readonly name = 'FilFel';
  declare readonly kod: FilFelKod;
  constructor(kod: FilFelKod, val?: { orsak?: unknown });      // statusen följer av koden
}

/** De fyra anrop vi använder. head och get ger null när filen saknas. put skriver aldrig över och lägger aldrig till i namnet. */
export type Blobval = { nyckel: string; abortSignal: AbortSignal };
export type Blobobjekt = { url: string; pathname: string; contentType: string; size: number };
export interface BlobKlient {
  put(pathname: string, innehall: Uint8Array | ReadableStream<Uint8Array>,
    val: Blobval & { access: 'private' | 'public'; contentType: string }): Promise<Omit<Blobobjekt, 'size'>>;
  head(pathname: string, val: Blobval): Promise<Blobobjekt | null>;
  get(pathname: string, val: Blobval & { access: 'private' | 'public' }):
    Promise<{ stream: ReadableStream<Uint8Array>; headers: Headers; blob: Blobobjekt } | null>;
  del(pathname: string, val: Blobval): Promise<void>;
}
/** Leverantörens fel utan text och adress. slag är en av de fasta sorterna i leverantor.ts. */
export type Leverantorsfel = { namn: string | null; kod: string | null; status: number | null; slag: string; ursprung: string | null;
  orsak: { namn: string | null; kod: string | null } | null };
export type Lagerval = { klient: () => Promise<BlobKlient>; nyckel: () => string | null; cacheMapp?: string; cacheByte?: number;
  vidFel?: (fel: Leverantorsfel) => void };

export type PrivatLager = {
  spara(post: Filpost, innehall: Uint8Array | ReadableStream<Uint8Array>, avbryt?: AbortSignal): Promise<Filpost>;
  provaMetadata(post: Filpost, avbryt?: AbortSignal): Promise<200 | 404 | 409 | 503>;
  /** Läser hela filen och räknar sha256 utan att skriva den på disk. Kastar FilFel om något inte stämmer. */
  provaInnehall(post: Filpost, avbryt?: AbortSignal): Promise<void>;
  medProvadFil<T>(post: Filpost, gor: (fil: FileHandle) => Promise<T>, avbryt?: AbortSignal): Promise<T>;
  /** Prövar inte behörighet. Den som anropar gör det först och läser posten ur registret, aldrig ur adressen. */
  lamnaUt(post: Filpost, begaran: Request): Promise<Response>;
};
export type PubliktLager = { spara(fil: Fil, innehall: Uint8Array): Promise<{ url: string }> };
export function skapaPrivatLager(val: Lagerval): PrivatLager;
export function skapaPubliktLager(val: Lagerval): PubliktLager;
export function aterprova(svar: Response, begaran: Request, sha256: string, val?: { oforanderlig?: boolean }): Response;

/** store repo går att läsa ur registret men aldrig att lämna ut. */
export type Fil = Omit<Filpost, 'store'> & { store: Filpost['store'] | 'repo'; id: string; slag: Slag; personId: string | null };
export function registreraFil(tx: Tx, fil: Fil): Promise<Fil>;
export function lasFil(db: Las, id: string): Promise<Fil>;     // okänd, borttagen eller på väg bort: saknas

// Uppladdningen: korta transaktioner, och aldrig ett anrop till leverantören inne i en.
export type Tillstandsrad = Omit<Filpost, 'store'> & { id: string; gallerTill: Date };
/** Raden plus leverantörens nyckel i fältet token, samma form som i dorrar.md 2.8. */
export type Tillstand = Pick<Tillstandsrad, 'id' | 'path' | 'gallerTill'> & Readonly<Record<'token', string>>;
export type Utfardare = (villkor: { path: string; contentType: string; bytes: number; gallerTill: Date }) => Promise<string>;
declare const filprov: unique symbol;
export type Filprov = { readonly [filprov]: true; readonly path: string; readonly sha256: string; readonly bytes: number; readonly contentType: string };

/** 1. Skriver raden. Den ska vara sparad innan leverantören ger en nyckel. */
export function bestallTillstand(tx: Tx, begaran: { slag: Slag; personId: string | null; sha256: string;
  bytes: number; contentType: string; skapadAv: string; nu: Date }): Promise<Tillstandsrad>;
/** 2. Efter commit, utan transaktion. */
export function hamtaNyckel(utfardare: Utfardare, rad: Tillstandsrad): Promise<Tillstand>;
/** 3. När filen är uppe: läs raden. */
export function lasTillstand(db: Las, begaran: { tillstandId: string; skapadAv: string; nu: Date }): Promise<Tillstandsrad>;
/** 4. Utan transaktion. Får ta den tid det tar. */
export function provaUppladdning(lager: Pick<PrivatLager, 'provaInnehall'>, rad: Tillstandsrad, avbryt?: AbortSignal): Promise<Filprov>;
/** 5. Kort transaktion: låser tillståndet, jämför med provet och registrerar. */
export function slutforUppladdning(tx: Tx, begaran: { tillstandId: string; skapadAv: string; prov: Filprov; nu: Date }): Promise<Fil>;
/** Raderingen i etapp 6 väntar till efter den här tiden. */
export function sistaTillstand(db: Las, path: string): Promise<Date | null>;
```

`index.ts` släpper också ut allt i `./format`.

**Felen**

| Kod | Status | När |
|---|---:|---|
| `felformad` | 400 | Värdet har fel form: id, avtryck, antal byte |
| `nekad` | 403 | En persons fil mot det publika lagret, eller en ogiltig cachemapp |
| `saknas` | 404 | Okänd eller borttagen fil, okänt tillstånd eller någon annans tillstånd |
| `avbruten` | 408 | Den som frågade gav upp |
| `inaktuell` | 409 | Storlek, typ eller avtryck stämmer inte, eller tillståndet har gått ut |
| `for_stor` | 413 | Över 1 GiB |
| `fel_typ` | 415 | Typen finns inte i `FILTYPER`, till exempel SVG |
| `ogiltigt` | 422 | Filposten stämmer inte med sig själv, eller lagret är fel (`repo` eller `public` till det privata) |
| `lagring` | 503 | Leverantören svarar inte eller nyckeln saknas |

**Lagret**

- `lamnaUt` kastar aldrig. Felet blir ett svar med JSON som bara har koden. 405 (med `Allow`) och 416 (med `Content-Range`) finns bara som svar. Andra än GET och HEAD, främmande ursprung och fel intervall nekas innan leverantören tillfrågas.
- Alla svar har `private, no-store`, `nosniff`, `Cross-Origin-Resource-Policy: same-origin` och `Content-Security-Policy: default-src 'none'; sandbox`. Bild, film och GLB visas på plats. Allt annat får `Content-Disposition: attachment`.
- `spara` läser tillbaka filen: genom cachen när den ryms där, annars med `provaInnehall`. En ström räknas medan den skickas, och ett fel avtryck avbryter den.
- `provaInnehall`, och `spara` med en ström, har 60 sekunder per väntan på nästa bit i stället för 60 sekunder totalt. En fil på 1 GiB hinner annars inte.
- Det publika lagret nekar `personId` och slaget `personer` **innan** leverantören anropas. Annars är filen publik i samma stund som registret säger nej.

**Registret och tillstånden**

- `registreraFil` kräver för `blob` och `public` att sökvägens slag och id är filens egna. Samma fil en gång till ger samma rad. Samma id eller sökväg med annat innehåll ger `inaktuell`. Slaget `personer` kräver `personId`, och `rigg` går bara i `repo`.
- `lasFil` prövar inte sökvägens form, eftersom `repo` och fixturen har egna sökvägar.
- Tillståndets id blir filens id. Varje tillstånd får alltså en egen sökväg, och en ny beställning kan aldrig skriva på en gammal fil.
- Ett tillstånd gäller 15 minuter och alltid det privata lagret. `nu` är klockslaget då anropet kom in, och slutanropet använder samma `nu` i steg 3 och 5. En lång prövning gör alltså inte ett giltigt tillstånd gammalt.
- `lasTillstand` släpper igenom ett tillstånd som redan är avslutat, också efter att det gått ut. Den som inte fick svaret kan därför fråga igen och får samma fil.
- `slutforUppladdning` låser raden med `FOR NO KEY UPDATE`. Den andra av två samtidiga anrop väntar och får samma `Fil`.
- `Filprov` skrivs bara av `provaUppladdning`. Ett påhittat bevis nekas också i körning, med ett `WeakSet` som i `grund/databas/lasbevis.ts`.
- Att personen finns kvar och har samtyckt prövar den som beställer (`innehall/personer`). `grund/filer` får inte läsa `studio.persons`.

### `@scout/grund-filer/lokal`

```ts
/** Lagrar filer i en mapp på den egna datorn. Kastar FilFel när NODE_ENV är production. */
export function skapaLokalKlient(mapp: string): BlobKlient;
```

Filerna ligger i `<mapp>/private/` och `<mapp>/public/`. Adresserna är `https://lokal.private.blob.vercel-storage.com/<sökväg>` och motsvarande för det publika, så att samma adressprövning gäller. Bara sökvägar i vår egen form tas emot. Det är den enda filen i paketet som läser miljön, på samma sätt som `grund/slump`.

### Rättat mot `dorrar.md`

| Punkt | Här | Skäl |
|---|---|---|
| `PrivatLager.provaInnehall` är ny | `provaUppladdning` läser genom den | En fil på 1 GiB ryms varken i cachen på 400 MB eller i webbfunktionens 512 MB disk |
| Publika `spara` tar en `Fil`, inte en `Filpost` | Slag och `personId` följer med | Annars syns det inte att filen är en persons förrän den redan är publik |
| `Lagerval.vidFel` är ny | Bara för diagnos | Det gamla kravet att fel hos leverantören går att se utan text eller adress |
| `lasFilsokvag`, `SLAG` och `FILTYPER` är nya i `./format` | Registret och det publika lagret läser dem | Annars skrivs samma regel tre gånger |
| Dörren `./lokal` är ny | | Ledarens beslut om en lokal filklient |
| `provaUppladdning` tar bara `provaInnehall` av lagret | Ett `PrivatLager` passar | Del B kan byggas utan del A |
| `aterprova` är synkron, som i dorrar | Den gamla väntade på att kroppen stängdes | Avbrottet startas utan att väntas in, och ett fel i det fångas |

## 4. Proven

### Gamla prov

| Gammal provfil | Fall | Tas in | Ny plats | Del |
|---|---:|---:|---|---|
| `apps/admin/test/media/registry/cloud-media-store.test.mjs` | 23 | 20 | `grund/filer/prov/lager.test.ts` | A |
| `apps/admin/test/media/registry/private-media-check.test.mjs` | 5 | 5 | `grund/filer/prov/cache.test.ts` | A |
| `test/media/private-media-revalidation.mjs` | 4 | 4 | `grund/filer/prov/aterprov.test.ts` | A |
| **Summa** | **32** | **29** | | |

I `cloud-media-store` (raden är fallets första rad):

| Rad | Beslut |
|---|---|
| 26, publika alias | Stryks. Alias finns inte |
| 41, leverantörens egna omförsök | Väntar på PR:en med `@vercel/blob`. Provet kräver det riktiga paketet |
| 65, radering med gravsten | Skrivs om i etapp 6, steg 3 |
| 20 | Kvar mot den nya sökvägsformen |
| 78 | Kvar. SVG-raden vänds: SVG godtas aldrig |
| 272 | Kvar, utan `onMetadata` |
| 304 | Kvar. Miljödelen blir att `nyckel` ger `null` eller bara blanksteg: `lagring` |
| 342 | Kvar. Tar bort filen i den påhittade klienten direkt, eftersom borttagning inte har någon dörr |
| 356 | Kvar, mot `vidFel` |
| Övriga 14 | Kvar som de är. Ett fel jämförs på `kod`, inte på text |

`lager.test.ts` räknar anropen till leverantören (`put`, `get`, `head`, `del`). Behåll de talen, eftersom de visar att inget laddas ned i onödan.

### Nya prov

**S** betyder att provet ska ses falla en gång när skyddet tas bort. Skriv i kvittot vilket skydd det var.

| Fil | Krav | Fall | Del |
|---|---|---|---|
| `prov/format.test.ts` | KRAV 3 | SVG har ingen sökväg och är ingen giltig post. Fel avtryck, fel filslut, `..`, versaler och okänt slag nekas. `personer/` i `public` nekas | A (skrivs i förberedelsen) |
| `prov/format.test.ts` | Webbläsaren | `format.ts` importerar ingenting | A (förberedelsen) |
| `prov/lager.test.ts` | U8 | **S** Fil med rätt storlek och fel sha256 lämnas aldrig ut, varken från leverantören eller ur cachen | A |
| `prov/lager.test.ts` | KRAV 2 | `provaInnehall`: fel avtryck, fel storlek, fel typ, saknad fil och avbrott. Inget skrivs i cachemappen. En ström som sparas med fel avtryck lämnar inget kvar | A |
| `prov/utlamning.test.ts` | KRAV 5 | **S** Varje svar, också fel, 206, 304 och 416, har CSP med `sandbox` och `nosniff`. JSON, glTF och PDF går som bilaga. Bild, film och GLB gör det inte | A |
| `prov/utlamning.test.ts` | KRAV 3, D6 | SVG, `public` och `repo` lämnas inte ut. Inget fel innehåller sökväg, nyckel eller leverantörens text | A |
| `prov/publikt.test.ts` | Person | **S** En fil med `personId`, och en av slaget `personer`, nekas, och den påhittade klienten har fått noll anrop | A |
| `prov/publikt.test.ts` | Publikt | Avtrycket räknas före anropet. Ingen överskrivning. Fel värd eller sökväg i svaret nekas, och det nyskapade objektet tas bort | A |
| `prov/lokal.test.ts` | Lokal klient | Spara, läsa, metadata och ta bort genom de riktiga lagren. Andra gången på samma sökväg nekas. Sökväg utanför formen nekas. **S** Nekas i `production` | A |
| `prov/register.test.ts` | Person | **S** En persons fil i `public` eller `repo` nekas av `registreraFil`. Samma rad med ren SQL som rollerna `studio` och `dealerworker` nekas av `assets_person_private` | B |
| `prov/register.test.ts` | Registret | Samma fil två gånger ger en rad. Annat innehåll på samma id eller sökväg ger `inaktuell`. Borttagen, begärd borttagen och okänd ger `saknas`. En `repo`-fil går att läsa. Samma bakgrund kan användas av två scener utan ny filrad | B |
| `prov/tillstand.test.ts` | KRAV 2 | **S** Fel sha256, typ eller storlek, utgånget tillstånd, någon annans tillstånd, saknad fil och påhittat `Filprov`, ett fall var: ingen rad i `studio.assets` | B |
| `prov/tillstand.test.ts` | KRAV 2 | **S** Två samtidiga slutanrop på var sin anslutning ger en rad och samma svar. Ett omförsök efter tappat svar också | B |
| `prov/tillstand.test.ts` | KRAV 2 | **S** Långsamt lager: vilogränsen är 200 ms, lagret svarar efter 400 ms och poolen har en enda anslutning. Uppladdningen går igenom, och en annan fråga får anslutningen medan filen läses | B |
| `prov/tillstand.test.ts` | KRAV 1 | **S** `sistaTillstand` räknar använda och utgångna tillstånd. Fel hos leverantören efter beställningen: raden finns kvar och räknas | B |
| `prov/tillstand.test.ts` | KRAV 3 | SVG, `rigg`, 0 byte, över 1 GiB och `personer` utan `personId` får inget tillstånd | B |
| `prov/tillstand.test.ts` | Roller | `webb`, `spelserver` och `lasning` når inte `studio.upload_permits`. `dealerworker` läser bara. `studio` kan inte ändra sökväg eller tid, och inte radera | B |
| `prov/tillstand.test.ts` | Databasen | Spärrarna i `031` nekar var för sig: främmande sökväg, `personer` utan person, sluttid före start | B |

- Samtidighet och roller körs mot riktig PostgreSQL 18 med `nyProvdatabas`. Resten av B kan köras i `nyPglite`.
- Fixturen har ingen person och dess filer har gamla sökvägar. B:s prov lägger in sin egen person och sina egna filer. Ändra inte `prov/fixtur`.
- A:s prov behöver ingen databas och kan köras en fil i taget: `node --test grund/filer/prov/lager.test.ts`.
- Hela paketet körs med `node prov/databas/kor.ts grund/filer`, eftersom det har provdatabasen som beroende.

## 5. Beroenden

| Paket | Version | Sort | Varför |
|---|---|---|---|
| `@scout/grund-databas` | 0.0.0 | beroende | `Tx`, `Las`, `SakertFel` |
| `@scout/prov-databas` | 0.0.0 | utveckling | Databas i proven |
| `@scout/prov-fixtur` | 0.0.0 | utveckling | Konton i proven |

Inga nya beroenden utifrån. Resten är Node 24: `node:crypto`, `node:fs`, `node:stream`, `node:os`, `node:path`.

`@vercel/blob` hör till målbilden men går in i en egen PR. `npm view` den 29 december visar **3.0.1** som senaste version. Plan-5 säger 2.8.0. Version 3 kräver Node 22 eller senare. Dess `head` kastar när filen saknas, medan `get` ger `null`. Gränssnittet ovan ger `null` i båda, så PR:en behöver en liten översättning.

## 6. Ändringar i `granser.json`

Tre ställen, alla i förberedelsen:

```json
"rena": ["spel/*/karna", "spel/*/kontrakt", "grund/filer/format.ts"]
```

```json
"aldrig_i_webblasaren": [
  "spel/*/karna",
  "spel/*/spelbord",
  "innehall/*/lagring.ts",
  "grund/planbok",
  "grund/spelbord",
  "grund/databas",
  "grund/filer/index.ts",
  "grund/filer/lager.ts",
  "grund/filer/register.ts",
  "grund/filer/tillstand.ts",
  "grund/filer/publikt.ts",
  "pg",
  "node:*"
]
```

```json
"studio.upload_permits": { "agare": "grund/filer", "lasare": [] }
```

Den sista raden läggs direkt efter `studio.scene_files`. `mappar` ändras inte: `grund/*` får redan läsa `grund/databas`. `lokal.ts` stoppas redan av `node:*`.

Finns andra ändringar i listorna när arbetskopiorna slås ihop: behåll båda sidornas rader.

## 7. Förberedelsen

En byggare gör det här ensam, före delarna. Bara förberedelsen och hopsättningen rör filer som andra steg delar.

**I `grund/filer`:**

1. `package.json` med dörrarna `.` (`./index.ts`), `./format` (`./format.ts`) och `./lokal` (`./lokal.ts`), och beroendena i avsnitt 5. Formen är som i `grund/databas/package.json`.
2. `fel.ts` och `format.ts` **färdiga**, och `prov/format.test.ts`. Del B behöver båda filerna i körning.
3. `typer.ts` med alla typer i avsnitt 3 som inte står i `format.ts` eller `fel.ts`.
4. `index.ts` med alla exporter. Den ändras inte efteråt.
5. Skal för `lager.ts`, `publikt.ts`, `aterprov.ts`, `lokal.ts`, `register.ts` och `tillstand.ts`: rätt signatur, och en kropp som kastar `FilFel('lagring')`. Då är typkontrollen grön från start, och varje del byter bara ut sina egna kroppar. `cache.ts`, `utlamning.ts` och `leverantor.ts` skapar del A själv.
6. `LAS-MIG.md`: dörrarna, ett exempel på uppladdningens fem steg, och det mappen aldrig gör:
   - lägger aldrig en persons fil i det publika lagret
   - anropar aldrig leverantören inne i en transaktion
   - tar aldrig emot eller lämnar ut SVG
   - prövar aldrig behörighet vid utlämning (det gör den som anropar)
   - skriver aldrig ett bolag i en sökväg eller en rad

**I `grund/databas`, och inget mer:**

`schema/031-uppladdningar.sql`:

```sql
-- Uppladdningstillstånd: vem får lägga upp exakt vilken fil, och till när.
-- Raden sparas innan leverantören ger en nyckel. Raderingen i etapp 6 väntar tills sista tillståndet för sökvägen har gått ut.
CREATE TABLE studio.upload_permits (
  -- Blir filens id i studio.assets.
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  path text NOT NULL UNIQUE CHECK (char_length(path) <= 1024),
  kind text NOT NULL CHECK (kind IN ('personer', 'dockor', 'rorelser', 'bord', 'bakgrunder', 'scener', 'filmklipp')),
  person_id uuid REFERENCES studio.persons (id),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  bytes bigint NOT NULL CHECK (bytes BETWEEN 1 AND 1073741824),
  content_type text NOT NULL CHECK (content_type ~ '^[a-z0-9.+-]+/[a-z0-9.+-]+$'),
  created_by uuid NOT NULL REFERENCES identity.accounts (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  finished_at timestamptz,
  -- Sökvägen bär slag, id och avtryck, så ett tillstånd kan aldrig gälla en annan fil.
  CONSTRAINT upload_permits_path_is_own CHECK (starts_with(path, kind || '/' || id::text || '/' || sha256 || '.')),
  CONSTRAINT upload_permits_person_named CHECK (kind <> 'personer' OR person_id IS NOT NULL),
  CONSTRAINT upload_permits_expires_later CHECK (expires_at > created_at)
);
CREATE INDEX upload_permits_person ON studio.upload_permits (person_id);

-- En persons fil får aldrig ligga i det publika lagret, och inte i repot som också är publikt.
ALTER TABLE studio.assets
  ADD CONSTRAINT assets_person_private CHECK (store = 'blob' OR (person_id IS NULL AND kind <> 'personer'));
```

`created_at` skrivs från `nu`, inte från databasens klocka, så att prov med fast klocka går.

Under rubriken "Steg 5: publicering och filer" i `roller/03-rattigheter.sql`:

```sql
  -- Tillstånden stryks aldrig av en tjänst: raderingen räknar också de använda och utgångna.
  GRANT SELECT, INSERT, UPDATE (finished_at) ON studio.upload_permits TO studio;
  GRANT SELECT ON studio.upload_permits TO dealerworker;
```

Under samma rubrik i `MATRIS` i `roller/matris.ts`:

```ts
  'studio.upload_permits': {
    studio: { SELECT: true, INSERT: true, UPDATE: ['finished_at'] },
    dealerworker: { SELECT: true },
  },
```

Sist i `UTAN_INDEX` i `prov/schema-baslinje.test.ts`:

```ts
  upload_permits_created_by_fkey: ALDRIG_RADERAD,
```

**I roten:** `granser.json` enligt avsnitt 6. `package-lock.json` genom `npm install`. Bara två poster får tillkomma: `grund/filer` och länken `node_modules/@scout/grund-filer`.

**Klart när** allt är grönt: `npm run typer`, `npm run lint`, `npm run granser`, `npm run form` och `node prov/databas/kor.ts grund/databas grund/filer`. Varje ändrad rad i en delad fil skrivs ordagrant i kvittot.

## 8. Delarna

| Del | Filer som bara den skriver | Beror på | Storlek (skattning) |
|---|---|---|---:|
| **A Lagret** | `grund/filer/{package.json,LAS-MIG.md,index.ts,typer.ts,fel.ts,format.ts,leverantor.ts,cache.ts,lager.ts,utlamning.ts,aterprov.ts,publikt.ts,lokal.ts}`, `prov/{format,lager,cache,aterprov,utlamning,publikt,lokal}.test.ts` och hjälpfilen `prov/hjalp-lager.ts` | Förberedelsen | 70 % |
| **B Registret** | `grund/filer/{register.ts,tillstand.ts}`, `prov/{register,tillstand}.test.ts`, hjälpfilen `prov/hjalp-register.ts` och `grund/databas/schema/031-uppladdningar.sql` | Förberedelsen | 30 % |

**A, arbetsordning:** flytta först hela `blob-reader.mjs` till `lager.ts`, bind om de gamla proven och se dem gröna. Dela sedan i `cache.ts`, `utlamning.ts` och `leverantor.ts` utan att ändra beteende. Lägg till det nya sist: CSP, bilaga, `provaInnehall`, strömmar, publikt och lokalt.

**B, arbetsordning:** `register.ts` först, sedan `tillstand.ts`. B använder ett påhittat lager med bara `provaInnehall` och väntar inte på A.

- Delarna rör aldrig delade filer: `granser.json`, `package-lock.json`, `roller/`, `schema-baslinje.test.ts`, `prov/databas` och `prov/fixtur`. Behövs en ändring där skrivs den ordagrant i kvittot.
- Behöver B en ändring i `typer.ts`, `format.ts` eller `index.ts` skrivs den också i kvittot.
- **Hopsättningen** kör ett fall till i `prov/tillstand.test.ts`: hela uppladdningen med A:s riktiga lager och den lokala klienten, från beställning till `lamnaUt`. Sedan `npm run kontroll`.

## 9. Risker och det som lämnas

| Risk | Sannolikhet 1–5 | Påverkan 1–5 | Vad planen gör |
|---|---:|---:|---|
| Något går sönder när `blob-reader.mjs` delas: strömmar, avbrott, fil i bruk | 3 | 4 | Flytta och se 29 gamla fall gröna före delningen |
| En fil som är större än webbfunktionens disk går inte att lämna ut genom webben | 3 | 2 | Tunga original läses av dealerworkern, som har egen disk. Webben får `lagring`, aldrig en halv fil |
| Tillståndet går ut medan en stor fil laddas upp på en långsam lina | 2 | 2 | 15 minuter som i dag. Webbläsaren beställer ett nytt och får en ny sökväg |
| Tre steg lägger rader i samma delade filer | 3 | 2 | Egna rubriker per steg, och varje rad ordagrant i kvittot |

**Lämnas vidare**

| Vad | Vart |
|---|---|
| `grund/publicering`, del C–F | Steg 5, nästa körning, när steg 4 finns |
| `@vercel/blob`, översättningen till `BlobKlient`, fallet på rad 41 och de två lagringsplatserna | Egen PR. Platserna kräver ägarens ja |
| `Utfardare` mot den riktiga leverantören, rutterna och förarbetet i `skyddad` | Etapp 5, steg 1, med den första uppladdningen |
| Omkodning som tar bort EXIF och GPS (KRAV 4) och kontroll av bildens signatur | Etapp 5, steg 1, före första bilduppladdningen |
| Hur publika filer visas vid lokal körning, där den publika adressen inte finns | Etapp 5, steg 1 |
| Radering av registrerade filer, städning av filer utan rad (slutet av KRAV 1 och KRAV 13), och att en raderad person inte får nya tillstånd | Etapp 6, steg 3 |

### Till ledaren

1. **Bakgrunder och bolag, i publiceringen och etapp 5.** "Lägg ut" bör vara ett enda val: scen och bolag, med Scout som förval. Tilldelningen och publiceringen sker då i samma transaktion, och ingen behöver para ihop något på en egen sida först. En ny bakgrund är en ny scenversion, aldrig en kopia per bolag. Bolagsnamn, rum och bakgrund ska aldrig behöva matchas för hand.
2. **En persons filer och det publika lagret.** Målbilden säger att dockans två lätta GLB och de bakade rörelserna är publika. De är dealerns filer och har inget `person_id`. Personen hittas i stället genom `dealers.person_id`. Raderingen i etapp 6 måste därför följa båda vägarna.
3. **Versionen av `@vercel/blob`** väljs om i den PR:en: 3.0.1 är senast, planerna säger 2.8.0.
4. **`dorrar.md` 2.8** behöver raderna under "Rättat mot dorrar.md".
5. **Målbilden:** 50 tabeller med `studio.upload_permits`, om det inte redan står så.
