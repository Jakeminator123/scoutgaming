# Etapp 4, steg 1: databas och provdatabas

**Slutsats.** Steget ger tre paket: `grund/databas`, `prov/databas` och `prov/fixtur`. Det byggs av sex delar samtidigt efter en kort förberedelse. Alla 38 rader i flyttlistan har en del. Inget körs mot en databas på nätet.

Underlag: [målbilden](../../MALBILD.md) avsnitt 4, 7, 10 och 12, [datamodellen](../../malbild/datamodell.md), [skyddsnätet](../../malbild/skyddsnat.md) avsnitt 3 och 4, [flyttlistan](../../flyttlista/LISTA.md) och [ts-kedja-ci](../../malbild/ts-kedja-ci.md). Säger de olika gäller ledarens avgöranden för steget, sedan målbilden, sedan datamodellen. Gamla filer nämns med sökväg på `09a3002b`.

**Provat innan planen skrevs** (Windows, i en tillfällig mapp utanför repot):

| Fråga | Svar |
|---|---|
| Startar PostgreSQL 18.6 ur npm-paketet med TLS? | Ja. `initdb` tog 5 till 13 s, start under 1 s, omstart 1,2 till 1,6 s, en databas ur en mall cirka 1 s. |
| Går certifikatet att skapa med bara `node:crypto`? | Ja, på 9 ms. Anslutningen blev TLS 1.3 med kontrollerat certifikat. |
| Nekas en roll utan TLS? | Ja, fel `28000`. Med TLS men utan rätt CA nekar klienten. |
| Räcker rätt på en enda kolumn för delat radlås? | Ja. Med bara `SELECT` nekas `FOR SHARE` med `42501`. Med `UPDATE` på en kolumn går det. Målbildens öppna fråga är alltså besvarad, och rollprovet ska visa det varaktigt. |
| Vilken PostgreSQL har PGlite? | 0.5.9 är 18.6, 0.5.17 är 18.7 och **0.6.4 är 19.0**. Därför inte den senaste. |

Linux är inte provat. Det gör CI på PR:en.

## 1. Vad steget levererar

### `grund/databas` (`@scout/grund-databas`)

| Fil | Innehåll | Del |
|---|---|---|
| `package.json`, `index.ts`, `typer.ts` | Paketet, dörren och de delade typerna | förberedelsen |
| `LAS-MIG.md` | Vad paketet gör, hur man lägger till en tabell, lösenord och överlämning | förberedelsen, klar i hopsättningen |
| `schema/001-baslinje.sql` | Hela schemat: fem scheman, 49 tabeller, en vy, triggrar och raden för Scout | schema |
| `schema/002-forsta-konto.sql` | Databasfunktionen som skapar det första Scout-kontot | schema |
| `roller/01-roller.sql` | Skapar de sex rollerna, utan lösenord och utan medlemskap | roller |
| `roller/02-overlamning.sql` | Ger databasen till `migrator` och stänger den för alla andra | roller |
| `roller/03-rattigheter.sql` | Alla rättigheter. Körs efter varje migrering och kan köras om | roller |
| `roller/04-kontroll.sql` | Bara läsfrågor: medlemskap, ägande och rättigheter, för en människa vid en utrullning | roller |
| `roller/matris.ts` | Samma rättigheter som data, skrivna för sig | roller |
| `roller/jamfor.ts` | Jämför matrisen med databasens verkliga rättigheter | roller |
| `roller/scram.ts` | Räknar om ett lösenord till SCRAM, så att klartext aldrig står i SQL | roller |
| `roller/index.ts` | Det som `@scout/grund-databas/roller` släpper ut | roller |
| `installera.ts` | Planen, körningen och kommandot | installation |
| `schemafiler.ts` | Läser filserien och räknar kontrollsummor | installation |
| `schemakrav.ts` | Frågan "finns de versioner jag behöver?" som en tjänst ställer vid start | installation |
| `forsta-konto.ts`, `losenord.ts` | Det första kontot, och lösenordets hash | installation |
| `fel.ts` | Säkra databasfel | transaktion |
| `kanonisk.ts` | Kanonisk JSON, hash och kontroll av revision | transaktion |
| `radtolkar.ts` | Heltal ur databasen som säkra tal, annars fel | transaktion |
| `pool.ts` | Adressens krav, TLS och högst åtta anslutningar | transaktion |
| `transaktion.ts` | Transaktionen, delad av nästlat arbete | transaktion |
| `pooltryck.ts` | Hur många som väntar på en anslutning | transaktion |
| `prov/*.test.ts` | Se avsnitt 4 | var del sina |

### `prov/databas` (`@scout/prov-databas`)

| Fil | Innehåll |
|---|---|
| `package.json`, `index.ts`, `typer.ts` | Paketet, dörren och typerna (förberedelsen) |
| `LAS-MIG.md` | När PGlite räcker och när riktig PostgreSQL krävs (förberedelsen, klar i hopsättningen) |
| `binarer.ts` | Hittar `initdb`, `pg_ctl` och `postgres` för plattformen. Gissar aldrig en installerad PostgreSQL |
| `certifikat.ts` | Självsignerat certifikat för `localhost` och `127.0.0.1`, ett dygn, bara i den tillfälliga mappen |
| `miljo.ts` | Miljön utan databasadresser, nycklar och TLS-undantag |
| `kluster.ts` | Start, stopp, omstart och städning av ett kluster |
| `provdatabas.ts` | En tom eller färdig databas per prov, och en inloggning per roll |
| `barn.ts` | Startar en barnprocess som kan dödas mitt i en transaktion |
| `pglite.ts` | Snabb databas i processen, med samma schemafiler |
| `pglite-roller.ts` | Kör en fråga som en viss roll i PGlite |
| `provadress.ts` | En adress som aldrig bär en riktig inloggning |
| `utfall.ts` | Räknar provens utfall ur Nodes händelser. Noll, överhoppat, todo eller avbrutet är fel |
| `kor.ts` | Startar ett kluster, kör alla databasprov mot det och fäller tyst överhoppning |
| `*.test.ts` | Riggens egna prov, bredvid filerna |

Allt i `prov/databas` utom förberedelsens filer hör till delen provdatabas.

### `prov/fixtur` (`@scout/prov-fixtur`)

| Fil | Innehåll |
|---|---|
| `package.json`, `index.ts`, `typer.ts`, `LAS-MIG.md` | Paketet, dörren och typerna (förberedelsen) |
| `id.ts` | Fasta id:n för allt i fixturen |
| `klocka.ts` | En fast klocka som provet stegar |
| `innehall.ts` | Raderna: bolag, konton, spelare, scener och spel |
| `lagg-in.ts` | Lägger in raderna i en databas |
| `natsparr.ts` | Fäller ett prov som ringer ut |
| `*.test.ts` | Fixturens egna prov |

Allt utom förberedelsens filer hör till delen fixtur.

### Övrigt

| Fil | Ändring | Vem |
|---|---|---|
| `granser.json` | Nyckeln `tabeller`, se avsnitt 6 | förberedelsen |
| `package-lock.json` | De nya paketen | förberedelsen |
| `.github/workflows/ci.yml` | Jobbet `databas` | hopsättningen |

## 2. Rad för rad ur flyttlistan

Kolumnen Del har exakt en del per rad. Bitar som hör till senare steg står i sista kolumnen.

| Nr | Gammal fil | Ny fil | Sätt | Del | Hör till ett annat steg |
|---:|---|---|---|---|---|
| 1 | `packages/storage/server/postgres-store.mjs` | `grund/databas/{pool,transaktion}.ts` | skriv om | transaktion | Det globala låset (rad 112) finns kvar som ett val i `transaktion()` till steg 8, som tar bort det. |
| 2 | `packages/storage/server/postgres-transaction-context.mjs` | `grund/databas/transaktion.ts` | flytta | transaktion | – |
| 3 | `packages/studio-registry/server/repository.mjs` | `grund/databas/transaktion.ts` | skriv om | transaktion | Bara rad 60–107. Låsen på rad 88–89 är kvar till steg 8. Dokumenten raderas. |
| 4 | `packages/studio-registry/server/storage-contract.mjs` | `grund/databas/{fel,kanonisk}.ts` | bind om | transaktion | Felklassen ur `studio-scope.mjs` (steg 4) behövs här redan nu och blir `Lagringsfel`. Resten av den filen tas i steg 4. |
| 5 | `services/game/storage/pool-pressure.mjs` | `grund/databas/pooltryck.ts` | flytta | transaktion | – |
| 6 | `services/game/storage/postgres-store.mjs` | `grund/databas/pool.ts` | bind om | transaktion | – |
| 7 | `ops/neon-game/migrations.mjs` | `grund/databas/{installera,schemafiler}.ts` | skriv om | installation | – |
| 8 | `ops/neon-studio/migrations.mjs` | `grund/databas/installera.ts` | skriv om | installation | Listan över journalens handlingar (importen av `operator-audit-actions.mjs`) hör till steg 4, `grund/bolag`. Schemat prövar bara formen. |
| 9 | `tools/check-migration-readiness.mjs` | `grund/databas/{installera,schemakrav}.ts` | skriv om | installation | Utrullningen som frågar kontrollen kommer i steg 7. |
| 10 | `docs/operations/DATABASE-ROLES.md` | `grund/databas/roller/02-overlamning.sql`, text till `grund/databas/LAS-MIG.md` | skriv om | roller | Återställningen av roller efter en backup hör till etapp 7. |
| 11 | `test/access/cloud-admin-bootstrap.mjs` | `grund/databas/prov/forsta-konto.test.ts` | bind om | installation | Att kontot går att logga in med provas i steg 4, där inloggningen finns. |
| 12 | `test/storage/database-roles.mjs` | `grund/databas/prov/roller-*.test.ts` | bind om | roller | Se avsnitt 4. Rad 370 till steg 3, 4 och 6, rad 445 till steg 6, rad 481 till steg 5, rad 766 till steg 7: koden som provas finns inte före det. |
| 13 | `test/storage/pool-pressure.mjs` | `grund/databas/prov/pooltryck.test.ts` | flytta | transaktion | – |
| 14 | `test/storage/postgres-persistence.mjs` | `grund/databas/prov/transaktion.test.ts` | bind om | transaktion | Bara rad 30 och 39. Rad 171 och kravet på rad 318 går till `grund/planbok/prov` i steg 3. Databasens del av rad 318 provas redan här, i `schema-konton.test.ts`. |
| 15 | `ops/neon-game/roles/01-roles.sql` | `grund/databas/roller/01-roller.sql` | skriv om | roller | – |
| 16 | `ops/neon-game/roles/03-grants.sql` | `grund/databas/roller/03-rattigheter.sql` | skriv om | roller | – |
| 17 | `ops/neon-game/roles/matrix.mjs` | `grund/databas/roller/{matris,jamfor}.ts` | skriv om | roller | – |
| 18 | `ops/neon-game/roles/verify.sql` | `grund/databas/roller/04-kontroll.sql` | skriv om | roller | – |
| 19 | `ops/neon-studio/roles/01-grants.sql` | `grund/databas/roller/03-rattigheter.sql` | skriv om | roller | – |
| 20 | `ops/neon-studio/roles/02-worker-role.sql` | `grund/databas/roller/01-roller.sql` | skriv om | roller | – |
| 21 | `ops/neon-studio/roles/03-worker-grants.sql` | `grund/databas/roller/03-rattigheter.sql` | skriv om | roller | – |
| 22 | `ops/neon-game/006-player-profile.sql` | `grund/databas/schema/001-baslinje.sql` | skriv om | schema | – |
| 23 | `ops/neon-game/008-shared-wallet.sql` | samma | skriv om | schema | Noten "hela ören väntar till steg 8" gäller inte: ledaren har bestämt hela ören från början. |
| 24 | `ops/neon-game/009-shared-blackjack.sql` | samma | skriv om | schema | Utkorgens två tabeller tas bort i steg 8. |
| 25 | `ops/neon-game/010-presentation-receiver.sql` | samma | skriv om | schema | Tabellen tas bort i steg 8. |
| 26 | `ops/neon-game/014-player-operator.sql` | samma | skriv om | schema | – |
| 27 | `ops/neon-game/product-schema.sql` | samma | skriv om | schema | – |
| 28 | `ops/neon-studio/005-operators.sql` | samma | skriv om | schema | – |
| 29 | `ops/neon-studio/025-studio-jobs.sql` | samma | skriv om | schema | Köns hämtning och omförsök provas i etapp 6, steg 3. |
| 30 | `test/delivery/run-engine-qa.mjs` | `prov/databas/{kor,tap,binarer}.test.ts` | bind om | provdatabas | – |
| 31 | `test/fixtures/database-url.mjs` | `prov/databas/provadress.ts` | flytta | provdatabas | – |
| 32 | `test/fixtures/engine-qa.mjs` | `prov/databas/provdatabas.ts` | bind om | provdatabas | Bara rad 28–111. `startEngine` och `engineBootFailure` (rad 169 och 208) går till `tjanster/spelserver/prov` i steg 7, när det finns en server att starta. Rad 113–167 klipps. |
| 33 | `test/fixtures/pglite-pool.mjs` | `prov/databas/pglite.ts` | bind om | provdatabas | – |
| 34 | `test/fixtures/pglite-roles.mjs` | `prov/databas/pglite-roller.ts` | flytta | provdatabas | – |
| 35 | `test/storage/pglite-pool.mjs` | `prov/databas/pglite.test.ts` | bind om | provdatabas | – |
| 36 | `tools/run-engine-qa.mjs` | `prov/databas/{kluster,certifikat,miljo,kor,tap}.ts` | bind om | provdatabas | – |
| 37 | `tools/run-shared-table-qa.mjs` | `prov/databas/{kluster,barn}.ts` | skriv om | provdatabas | Proven den importerade kommer i steg 3 och 6. Riggen hittar dem i mappar. |
| 38 | `services/game/package.json` | `grund/databas/package.json` | bind om | transaktion | Förberedelsen skriver filen, delen svarar för att bara `pg` finns där. `tjanster/spelserver/package.json` med `ws` kommer i steg 7: en mapp skapas först när dess första riktiga fil finns. |

Målbilden nämner också `tools/run-room-game-config-qa.mjs` och `tools/studio-isolated-qa.mjs`. De raderas som filer. Riggen får det de kunde (samtidiga anslutningar, återrullning, omstart). Kontrollerna i dem skrivs i steg 5 (`test/fixtures/room-game-config-sql-checks.mjs`, 13 kontroller) och steg 4 (`test/operators/partner-team-postgres.mjs`, 11 kontroller).

`prov/fixtur` har ingen rad i steg 1. Den är ny enligt målbilden avsnitt 10, punkt 3. Steg 2 lägger senare in två filer i samma paket, se avsnitt 9.

## 3. Dörrarna

Paketens dörrar är `index.ts` och de underdörrar som står i `exports`. Belopp är alltid `number` i hela ören.

### 3.1 `@scout/grund-databas`

Den här dörren får tjänsterna läsa. Den drar inte in schemafilerna.

```ts
// typer.ts
export type Roll = 'migrator' | 'spelserver' | 'webb' | 'studio' | 'dealerworker' | 'lasning';
export type Rad = Record<string, unknown>;
export interface Svar<R extends Rad = Rad> { rows: R[]; rowCount: number | null; command: string }
/** Det enda som SQL-kod får. En pool, en klient och en transaktion uppfyller det. */
export interface Fragare {
  query<R extends Rad = Rad>(sql: string, varden?: readonly unknown[]): Promise<Svar<R>>;
}
export interface Klient extends Fragare { release(kasta?: boolean): void }
export interface Databaspool extends Fragare {
  connect(): Promise<Klient>;
  end(): Promise<void>;
  /** Saknas i PGlite. Då ger pooltrycket null. */
  readonly waitingCount?: number;
}

// fel.ts
export type Lagringskod =
  | 'konflikt'          // 23505, 23503, 40001, 40P01  -> 409
  | 'ogiltig_data'      // 23514, 22P02                -> 422
  | 'upptaget'          // 55P03                       -> 423
  | 'saknar_tabell'     // 42P01                       -> 503
  | 'saknar_schema'     // kravSchema()                -> 503
  | 'ogiltig_transaktion' // stängd eller fel pool     -> 503
  | 'laseskalering'     // nästlat arbete vill ha mer än det yttre tog -> 409
  | 'otillganglig';     // allt annat                  -> 503
export class Lagringsfel extends Error {
  readonly kod: Lagringskod;
  readonly status: 409 | 422 | 423 | 503;
  /** Namnet på databasens spärr, till exempel wallet_balance_guard. Syns inte i JSON.stringify. */
  readonly regel: string | undefined;
  constructor(kod: Lagringskod, val?: { regel?: string; orsak?: unknown });
}
/** Gör om ett fel från drivrutinen till ett utan SQL, värden och adresser. Ett Lagringsfel går igenom. */
export function saktDatabasfel(fel: unknown): Lagringsfel;

// kanonisk.ts
export function klonaJson<T>(varde: T): T;          // sorterade nycklar; högst 1 MiB, djup 24
export function kanoniskJson(varde: unknown): string;
export function innehallshash(varde: unknown): string; // sha256 i hex
export function provaRevision(varde: unknown): number; // heltal från 1, annars Lagringsfel ogiltig_data

// pool.ts
export interface Poolval { adress: string; ca?: string; max?: number; namn?: string }
/** Kastar om adressen saknar värd, databas, roll eller TLS. Felet bär aldrig adressen. */
export function provaAdress(adress: string): { vard: string; port: number; databas: string; roll: string };
export function skapaPool(val: Poolval): Databaspool; // verify-full, högst 8, 10 s till anslutning, 30 s vila

// transaktion.ts
export interface Tidsgranser { satsMs: number; lasMs: number; vilaMs?: number }
export const SPELGRANSER: Tidsgranser;   // 15 000 och 5 000
export const STUDIOGRANSER: Tidsgranser; // 5 000, 3 000 och 10 000
export interface Transaktionsval {
  /** 'las' är en skrivskyddad ögonblicksbild: REPEATABLE READ READ ONLY. Förval är 'skriv'. */
  lage?: 'skriv' | 'las';
  granser?: Tidsgranser; // förval SPELGRANSER
  /** Dagens globala lås, alltid i ordningen spel, studio. Tas bort i steg 8. */
  globalaLas?: readonly ('spel' | 'studio')[];
}
export function transaktion<T>(pool: Databaspool, arbete: (tx: Fragare) => Promise<T>, val?: Transaktionsval): Promise<T>;

// pooltryck.ts
export function skapaPooltryck(pool: Databaspool, val?: { defer?: (arbete: () => void) => void }): { oppna(): () => number | null };

// losenord.ts
export interface Losenordshash { salt: string; hash: string } // 32 och 128 hextecken
export function hashaLosenord(losenord: string, salt?: string): Promise<Losenordshash>; // scrypt, 64 byte, Nodes förval
export function stammerLosenord(losenord: string, sparat: Losenordshash): Promise<boolean>; // timingSafeEqual

// schemakrav.ts
/** Tjänstens krav vid start. Namnger de nummer som saknas. Installerar aldrig något. */
export function kravSchema(fragare: Fragare, versioner: readonly number[]): Promise<void>;
```

Regler som senare steg kan lita på:

- **Nästlat arbete delar klient.** `transaktion()` inne i en pågående `transaktion()` på samma pool använder samma klient. Misslyckas det nästlade steget rullas allt tillbaka, även om felet fångas. En annan pool, ett lås som det yttre inte tog eller skrivning inuti `'las'` är ett fel och fäller också hela transaktionen.
- **En stängd transaktion svarar inte.** `tx` som används efter commit kastar `ogiltig_transaktion`.
- **Ett commit som databasen gör om till rollback är ett fel.**
- **Originalfelet når anroparen.** Ytan mot användaren kör `saktDatabasfel()`. En sparpunkt (som bordets nekade kommando behöver) skriver steg 6 i `grund/spelbord`.
- **`int8` blir ett `number`.** Går talet inte att återge exakt kastas ett fel. `numeric` blir text. Inga summor räknas i flyttal.
- **`kravSchema` tar en lista, inte ett lägsta nummer.** Datamodellen avsnitt 5 skriver "lägsta nummer", men stegen har varsin nummerserie och 020 kan vara körd utan 010. Varje tjänst nämner de versioner den behöver.

### 3.2 `@scout/grund-databas/installera`

Bara för kommandot, utrullningen och proven. Ingen tjänst läser den.

```ts
export interface Schemafil { version: number; namn: string; kontrollsumma: string; sql: string }
export interface Mal { vard: string; databas: string; roll: string }
export interface Plan {
  mal: Mal;
  korda: readonly { version: number; namn: string }[];
  attKora: readonly { version: number; namn: string; fyllerLucka: boolean }[];
  /** Okänd version, ändrad fil, fel ägare. Minst en rad betyder att inget får köras. */
  hinder: readonly string[];
  /** Skillnaden mellan matrisen och databasen, en rad per roll, objekt och rätt. */
  rattigheter: readonly string[];
  klar: boolean; // inget att köra, inga hinder och inga skillnader
}
export function lasSchemafiler(mapp?: string): Promise<readonly Schemafil[]>;
/** Läser i en skrivskyddad ögonblicksbild. Skriver ingenting. */
export function planera(pool: Databaspool, val?: { mal?: Mal; filer?: readonly Schemafil[] }): Promise<Plan>;
/** Kräver att målet är precis det som angetts. En transaktion per fil, sedan rättigheterna. */
export function installera(pool: Databaspool, val: { mal: Mal; bekrafta: true; commit: string; filer?: readonly Schemafil[] }): Promise<Plan>;
/** Skapar kontot om databasen saknar konton. Finns ett konto ändras ingenting. */
export function skapaForstaScoutkonto(pool: Databaspool, konto: { anvandarnamn: string; visningsnamn: string; losenord: string }): Promise<{ skapat: boolean }>;
```

Regler:

- Filnamn är `NNN-namn.sql`. **Luckor i numren är tillåtna.** En fil med lägre nummer än det högsta körda får köras och märks `fyllerLucka`. Regeln stängs när baslinjen fryses i etapp 7.
- Två filer med samma nummer, en okänd version i databasen eller en ändrad kontrollsumma är hinder. Kontrollsumman är sha256 med radslut som LF och utan BOM.
- Versionens rad skrivs i samma transaktion som filen. Hela körningen håller ett eget lås, så två körningar inte kan gå samtidigt.
- Kommandot: `node grund/databas/installera.ts` visar planen. `--kor --vard <v> --databas <d> --roll migrator` kör den. `--forsta-konto <användarnamn> --visningsnamn <namn>` läser lösenordet från standard in, aldrig ur ett argument eller en fil. Adressen står i miljövariabeln `SCOUT_MIGRATOR_ADRESS`. Utdata bär aldrig adress, lösenord eller salt.

### 3.3 `@scout/grund-databas/roller`

```ts
export type Ratt = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';
/** true är hela tabellen, en lista är kolumner. */
export type Tabellratt = Partial<Record<Ratt, true | readonly string[]>>;
export const ROLLER: readonly Roll[];
export const MATRIS: Readonly<Record<string, Partial<Record<Exclude<Roll, 'migrator'>, Tabellratt>>>>;
export const FUNKTIONER: Readonly<Record<string, readonly Exclude<Roll, 'migrator'>[]>>;
export function jamforRattigheter(fragare: Fragare): Promise<readonly string[]>;
export function lasRollfil(namn: '01-roller' | '02-overlamning' | '03-rattigheter' | '04-kontroll'): Promise<string>;
export function scramVerifierare(losenord: string): string; // SCRAM-SHA-256$4096:...
```

**Rättigheterna.** S är läsa, I lägga till, U ändra, D ta bort. En parentes begränsar till kolumner. En tom ruta är nej. `migrator` äger allt och står inte med.

| Tabell | spelserver | webb | studio | dealerworker | lasning |
|---|---|---|---|---|---|
| `identity.accounts` | S(id, role, display_name, locale, status, epoch) U(last_seen_at) | S I U(allt utom id, epoch, created_at) | S(id, role, display_name, locale, status, epoch) U(last_seen_at) | | |
| `identity.account_logins` | | S I D | | | |
| `identity.account_tokens` | | S I D | | | |
| `identity.sessions` | S U(last_used_at) | S I D U(last_used_at) | S U(last_used_at) | | |
| `identity.login_attempts` | | S I U D | | | |
| `identity.operators` | S | S I U(slug, name, status, default_currency, revision) | S | | |
| `identity.operator_memberships` | | S I U(role, status, revision) | | | |
| `identity.journal` | | S I | I | | S |
| `play.players` | S U(balance_minor, wallet_gen) | S | | | |
| `play.ledger` | S I | S | | | |
| `play.wallet_reservations` | S I U D | | | | |
| `play.wallet_hands` | S I D | | | | |
| `play.settlements` | S I | S | | | S |
| `play.tables` | S U | S(id, operator_id, game_id, table_no, game_version, phase, updated_at) | | | |
| `play.rounds` | S I U(settled_at) | | | | |
| `play.shoes` | S I U(closed_at, proof) | | | | |
| `play.table_members` | S I U | | | | |
| `play.table_presence` | S I U | | | | |
| `play.table_receipts`, `play.table_ticks`, `play.table_audit` | S I | | | | |
| `play.player_breaks` | S I U(until_at) | | | | |
| `play.presentation_outbox`, `_delivery`, `_receiver` | S I U | | | | |
| `publish.operator_scenes` | S | S I U(granted_by, granted_at, revoked_at) | S I U(granted_by, granted_at, revoked_at) | | S |
| `publish.games` | S | S I U | S I U | | S |
| `publish.game_addresses` | | S I U(state) | S I U(state) | | S |
| `publish.game_versions` | S | S I | S I | | S |
| `studio.assets` | | | S I U(delete_requested_at, deleted_at) | S I U(delete_requested_at, deleted_at) | |
| `studio.scene_files` (vy) | | S | S | | |
| `studio.persons` | | | S I U(label, status, erased_at) | S | |
| `studio.person_consents` | | | S I U(withdrawn_at) | S | |
| `studio.person_inputs` | | | S I U(selected) | S | |
| `studio.rigs` | | | S I | S | |
| `studio.dealers` | | S(id, slug, label, status) | S I U(label, status) | S | |
| `studio.dealer_versions` | | S(dealer_id, version, review) | S I U(review, reviewed_by, reviewed_at) | S I(allt utom review, reviewed_by, reviewed_at) | |
| `studio.motions` | | S | S I U(label) | S | |
| `studio.motion_versions` | | S(motion_id, version, rights) | S I U(rights, remarks) | S | |
| `studio.motion_bakes` | | S | S I | S I | |
| `studio.motion_schedules`, `studio.motion_schedule_items` | | S | S I | S | |
| `studio.table_designs`, `studio.backgrounds` | | S | S I | S | |
| `studio.scenes` | | S(id, label, status) | S I U(label, draft, revision, status) | | |
| `studio.scene_versions` | | S | S I | | |
| `studio.jobs` | | | S I U(cancel_requested_at, cancel_requested_by) | S U(status, attempts, available_at, worker_id, heartbeat_at, progress, last_error, started_at, finished_at) | |
| `studio.purchases` | | | S I | S U(state, credits_charged, provider_task_id, finished_at) | |
| `studio.purchase_limits` | | | S I U | S | |
| `ops.schema_migrations` | S | S | S | S | S |

- **Studion får `last_seen_at` och `last_used_at`** fast målbilden bara säger "läser". Bedömning: samma prövning under lås ska gälla när studion publicerar, och låset kräver rätt på en kolumn.
- **Webben läser filer genom vyn** `studio.scene_files`. Den visar bara filer som en låst scenversion använder. En rättighet per kolumn hade släppt ut sökvägarna till privata underlag.
- **En tabell utan rad i matrisen är stängd för alla.** Inga förvalda rättigheter ges, och `EXECUTE` tas bort från `PUBLIC` också för framtida funktioner.
- **Fasta tabeller** har aldrig `UPDATE` eller `DELETE` för hela raden, och en trigger nekar också `migrator`.
- Steg 3 till 7 lägger sina rader i `03-rattigheter.sql` och `matris.ts` under en rubrik per steg, så att grenarna inte skriver på samma rader.

### 3.4 Schemat

Tabellernas och spärrarnas namn är också en dörr. Kolumnerna följer datamodellen avsnitt 1 ordagrant, med de här ändringarna. Datamodellen själv ändras inte.

| Tabell | Ändring mot datamodellen avsnitt 1 | Skäl |
|---|---|---|
| `identity.accounts` | Får `locale text null` (sv eller en). `display_name` är 2 till 40 tecken utan kanter av blanksteg och utan kontrolltecken | Tillägget, `006` |
| `identity.operators` | `status` får också `removed`, som är slutligt. Scout kan inte stängas eller tas bort | Målbilden avsnitt 7, lucka 3. Skyddet av Scout är en bedömning |
| `identity.journal` | `action` prövas bara till formen, inte mot en lista | Listan ägs av `grund/bolag` i steg 4 |
| `play.players` | Utan `locale` | Tillägget |
| `play.ledger`, `play.settlements` | `(player_id, currency)` pekar på `players (id, currency)` | En rad i fel valuta blir omöjlig (Bedömning) |
| `play.table_members` | `operator_id` blir `table_operator_id` och `player_operator_id`, med var sin nyckel mot `tables` och `players` | Tillägget |
| `play.settlements` | `operator_id` blir `game_operator_id` och `player_operator_id`. Index och rapport går på `game_operator_id` | Tillägget |
| `play.table_audit` | Extra unikt index `table_audit_global_seq` på bara `seq` | Kedjan är global till steg 8, som tar bort indexet |
| `play.presentation_outbox`, `play.presentation_delivery`, `play.presentation_receiver` | Nya, med dagens form: `table_id`, `ver`, `body text`, `status` och `fingerprint` | Finns till steg 8 |
| `publish.games` | Får `currency char(3)` som aldrig ändras och `create_request_id uuid` som är unik. `paused_by` får värdet `erasure`. Kolumnen `address` flyttar | Målbilden kräver att spelet går i spelarens valuta, men datamodellen har ingen valuta på spelet (egen lucka som hittades här). Övrigt: målbilden avsnitt 7 |
| `publish.game_addresses` | Ny: `operator_id`, `address`, `game_id`, `state` (current eller previous), `created_at`. PK (`operator_id`, `address`), högst en `current` per spel | Ett gammalt namn hålls reserverat, som `028`. En tabell mer än målbildens 45, eftersom reservationen annars bara vaktas av kod |
| `publish.game_versions` | Får `lead_ms` och `card_ms` | Målbilden |
| `studio.assets` | Får `delete_requested_at null` | En avbruten radering ska gå att återuppta. När en fil får raderas avgör `grund/filer` i steg 5 |
| `studio.dealer_versions` | `play_asset_id` blir `play_desktop_asset_id` och `play_mobile_asset_id`. `height_mm` blir `source_height_mm` och `scene_height_mm`. Nya: `hand_profile_version`, `footrest_mm`, `profile_revision`, `code_version` | Målbilden |
| `studio.motion_versions` | Får `start_anchor_version`, `end_anchor_version` och `reference_asset_id null` | Ankarets version, och ursprunget i tre led: referens, bearbetad data (`asset_id`) och slutresultat (`motion_bakes`) |
| `studio.motion_bakes` | Ny: `dealer_id`, `dealer_version`, `bake_version`, `motion_id`, `motion_version`, `hand_profile`, `hand_profile_version`, `scene_height_mm`, `footrest_mm`, `profile_revision`, `code_version`, `asset_id`, `created_at`. PK på de fem första. Fast | Målbilden |
| `studio.motion_schedules` | Utan `timing` | Målbilden |
| `studio.motion_schedule_items` | Får `required boolean`, som är fältet `kravs` i formatet | Målbilden |
| `studio.scene_versions` | Utan `camera`. Får `bake_version`, `chair_asset_id` och `still_asset_id` | Målbilden |
| `studio.jobs` | Får `cancel_requested_by uuid null` | Ersätter tabellen med avbrott i `025` |

Summa: 45 tabeller enligt målbilden, tre för utkorgen och `game_addresses`, alltså 49, och en vy.

Regler för filen:

- `json` och inte `jsonb` för `tables.state`, `shoes.proof` och `table_receipts.response`. `table_audit.payload` och utkorgens `body` är `text`.
- Kolumner som pekar på ett konto (`*_by`, `actor_id`) har främmande nyckel mot `accounts`. Konton raderas aldrig, de stängs.
- Nycklar mot `rounds` och `shoes`, och `tables.open_round_id`, prövas vid commit, så att ordningen inne i en transaktion är fri.
- Scouts rad har det fasta id:t `00000000-0000-4000-8000-000000000001`, `slug` scout och valutan SEK.
- Triggrarnas funktioner sätter `search_path = pg_catalog` och kör med anroparens rätt.

**Triggrar och spärrar.** Namnen kommer ut i `Lagringsfel.regel`, och felkoden är `23514` om inget annat står.

| Namn | Regel |
|---|---|
| `account_epoch` | Höjer `accounts.epoch` när roll, salt, hash eller status ändras. Ingen kan sätta epoken själv eller sänka den |
| `account_closed_is_final` | Ett stängt konto öppnas aldrig. `closed_at` är satt precis när kontot är stängt |
| `account_player_link` | Rollen `player` har alltid en rad i `players` vid commit, och andra roller har aldrig en. Rollen byts aldrig till eller från `player`. Kontots status är alltid spelarens: bytet görs i `players` och följer med |
| `player_identity_guard` | Spelarens bolag och valuta ändras aldrig |
| `wallet_balance_guard` | Saldot understiger aldrig summan av reservationerna |
| `wallet_account_guard` | En spelare stängs inte med öppen hand eller reservation |
| `wallet_generation` | `wallet_gen` höjs när saldo, status eller en reservation ändras, och sänks aldrig |
| `wallet_reservation_guard` | Reservationen ryms i saldot, har fast identitet och ges bara till en aktiv spelare |
| `wallet_hand_guard` | En hand har fast identitet och ges aldrig till en stängd spelare |
| `ledger_source_key` | Unik källnyckel, `23505`. Tecknet på beloppet stämmer med slaget |
| `table_version_guard` | `tables.game_version` ändras bara om bordet är `open` efter ändringen och saknar reservationer och händer |
| `round_settled_once`, `shoe_closed_once` | `settled_at`, `closed_at` och `proof` skrivs en gång. Allt annat i raderna är fast |
| `player_break_extends` | En paus kan bara förlängas |
| `game_currency_fixed`, `game_removed_is_final`, `operator_removed_is_final` | Valutan är fast. Borttaget är slutligt |
| `append_only` | Nekar UPDATE, DELETE och TRUNCATE på fasta tabeller. Där en kolumn får ändras nekas alla andra kolumner |
| `scene_bake_exists` | Scenversionens bakning finns för just den dockversionen. Att den täcker alla handlingar prövar `innehall/scener` i etapp 5 |

`identity.create_first_scout_account(...)` i `002` tar ett lås, skapar kontot med rollen admin, inloggningsnamnet och en rad i journalen, och gör inget om det finns ett konto. Bara `migrator` får köra den.

### 3.5 `@scout/prov-databas`

```ts
export interface Provdatabas {
  readonly namn: string;
  readonly ca: string;
  /** Superanvändaren: bara för att ordna data och läsa facit, aldrig som bevis för en rättighet. */
  readonly admin: Databaspool;
  /** Riktig inloggning med TLS och lösenord. Flera anrop ger flera pooler. */
  som(roll: Roll, val?: { max?: number }): Databaspool;
  /** Adressen till en barnprocess. Skrivs aldrig i utdata. */
  adress(roll: Roll): string;
  stang(): Promise<void>;
}
export interface Provkluster { nyDatabas(val?: { tom?: boolean }): Promise<Provdatabas> }
export interface EgetKluster extends Provkluster { startaOm(satt?: 'snallt' | 'hart'): Promise<void>; stang(): Promise<void> }

/** Riktig PostgreSQL 18. Databasen stängs när provet är slut. Går den inte att starta faller provet. */
export function nyProvdatabas(t: TestContext, val?: { tom?: boolean }): Promise<Provdatabas>;
/** Ett kluster som bara det här provet använder. Krävs för omstart. */
export function egetKluster(t: TestContext): Promise<EgetKluster>;

export interface Pgliteprov { readonly pool: Databaspool; som(roll: Roll): Databaspool; stang(): Promise<void> }
/** Samma schemafiler, en enda session. Säger inget om lås, TLS eller anslutningstak. */
export function nyPglite(t: TestContext, val?: { tom?: boolean }): Promise<Pgliteprov>;

/** Startar en fil med Node, i rensad miljö. */
export function startaBarn(t: TestContext, fil: string, val?: { env?: Record<string, string> }): {
  rad(monster: RegExp, valMs?: number): Promise<string>; // väntar på en rad i utdata
  doda(): Promise<void>;
};
export function provadress(bas?: string, roll?: string): string;
```

`tom: true` ger en databas med roller och ägare men utan schema, för proven av installationen. Annars är grundschemat och rättigheterna på plats.

`node prov/databas/kor.ts [mapp ...]` startar ett kluster, pekar ut det för provfilerna i miljövariabeln `SCOUT_PROVKLUSTER` och kör `node --test`. Utan mapp körs provfilerna i varje paket som har `@scout/prov-databas` bland sina beroenden, och i `prov/databas` själv. Saknas variabeln, som i `npm run prov`, startar varje provfil sitt eget kluster.

### 3.6 `@scout/prov-fixtur`

```ts
export const ID: {
  bolag: { scout: string; a: string; b: string; avstangt: string };
  konton: { scout: string; aAdmin: string; aLasare: string; bAdmin: string; bLasare: string; avstangtMedlemskap: string };
  spelare: { scout1: string; scout2: string; a1: string; a2: string; b1: string; b2: string; avstangt1: string; avstangt2: string };
  scener: { scen1: string; scen2: string };
  spel: { oppet: string; pausat: string; borttaget: string; bOppet: string };
  bord: { oppet: string; bOppet: string };
};
export const NU: Date; // 2030-01-01T12:00:00.000Z
export interface Provklocka { nu(): Date; ms(): number; stega(ms: number): void }
export function fastKlocka(start?: Date): Provklocka;
/** Lägger in allt i en transaktion. Kräver grundschemat och admin eller migrator. */
export function laggInFixtur(pool: Databaspool): Promise<void>;
/** En runda vid ett bord, för prov av plånbok och avräkning före steg 6. */
export function laggInRunda(fragare: Fragare, val: { bord: string; id: string; avgjord?: boolean }): Promise<void>;
/** Fäller varje anslutning som inte går till 127.0.0.1 så länge provet kör. */
export function sparraNat(t: TestContext): void;
```

| Del | Innehåll |
|---|---|
| Bolag | Scout, Bolag A och Bolag B, alla aktiva, och ett avstängt |
| Konton | Ett Scout-konto, administratör och läsare i A och B, ett konto med avstängt medlemskap. Alla kan ett känt provlösenord |
| Spelare | Två per bolag. Scout har en i SEK och en i EUR, A och det avstängda har SEK, B har EUR. Saldot är en startkredit i `ledger` |
| Scener | `scen-1` och `scen-2` med två versioner var och hela kedjan: fil, rigg, dealer, bakning, bord, bakgrund och rörelseschema. Påhittad sha256, inga mediefiler |
| Tilldelning | `scen-1` till Scout och A, `scen-2` till B |
| Spel | Ett öppet hos A i version 1 och 2, ett pausat, ett borttaget och ett öppet hos B i EUR |
| Bord | Ett öppet bord per öppet spel |

Beteckningarna är neutrala, till exempel "Spelare A1". Inga personnamn och inga riktiga bolag.

## 4. Proven

### 4.1 Gamla prov

Alla var gröna i [facit](../../facit/LAS-MIG.md). Fallen är räknade så som de körs.

| Gammal provfil | Fall | Bärs i steg 1 | Ny plats | Resten |
|---|---:|---:|---|---|
| `test/access/cloud-admin-bootstrap.mjs` | 4 | 4 | `grund/databas/prov/forsta-konto.test.ts` | – |
| `test/storage/database-roles.mjs` | 19 | 13 | `grund/databas/prov/roller-*.test.ts` | Se listan nedan |
| `test/storage/pool-pressure.mjs` | 2 | 2 | `grund/databas/prov/pooltryck.test.ts` | – |
| `test/storage/postgres-persistence.mjs` | 21, och 1 som alltid hoppas över | 2 | `grund/databas/prov/transaktion.test.ts` | Rad 171 och 318 till steg 3. Övriga provade kod som raderas |
| `test/storage/pglite-pool.mjs` | 3 | 3 | `prov/databas/pglite.test.ts` | – |
| `test/delivery/run-engine-qa.mjs` | 6 | 4 | `prov/databas/{kor,tap,binarer}.test.ts` | Rad 51 stryks. Rad 68 vänds: utan databas blir provet rött |

De 19 fallen i `database-roles.mjs`:

| Rad | Fall | Vad som händer |
|---|---:|---|
| 166 | 1 | Bärs: rollfilen och `matris.ts` säger samma sak |
| 176 | 3 | Bärs som 1: det finns en miljö, inte tre. Rollfilerna ger exakt matrisen, två gånger i rad |
| 239 | 1 | Bärs: samma sex roller i alla filer |
| 263 | 1 | Bärs: rollerna skapas i ett tomt kluster, och rättigheterna väntar på överlämning och schema |
| 294 | 1 | Bärs: fel databas, fel körande roll och en roll med för höga rättigheter nekas |
| 344 | 2 | Bärs som 5, ett per roll: databasen själv prövar matrisen |
| 500 | 1 | Bärs: `lasning` kan planera men inte skriva |
| 524 | 1 | **Vänds:** en tabell utan rad i matrisen är stängd |
| 554 | 1 | Bärs: ett SCRAM-lösenord sparas precis som det skickas |
| 569 | 1 | Bärs: planen namnger en rättighet som saknas eller är för mycket |
| 370 | 1 | Steg 3, 4 och 6, var del för sig |
| 445 | 1 | Steg 6, `spel/blackjack/prov` |
| 481 | 1 | Steg 5 |
| 766 | 1 | Steg 7, när koden som läser och skriver finns |
| 626, 639 | 2 | Utgår: provade texten i gamla dokument. Återställningen provas i etapp 7 |

De 13 fallen som bärs står på tio rader och blir minst 14 i de nya filerna.

`test/fixtures/shared-wallet-sql-checks.mjs` (10 kontroller) hör till steg 3. Triggrarna på rad 38, 48, 94 och 118 skrivs nu, så delen schema skriver egna prov av dem. Steg 3 binder om filen som den är.

### 4.2 Nya platser och nya prov

| Provfil | Databas | Minst | Vad den visar |
|---|---|---:|---|
| `schema-baslinje.test.ts` | PGlite | 6 | 49 tabeller och en vy med rätt namn. Scout finns en gång. Bara en rad kan ha `is_house`. Fasta tabeller nekar ändring, radering och tömning. Varje främmande nyckel har ett index eller ett skäl |
| `schema-konton.test.ts` | PGlite | 7 | Epoken höjs vid byte av roll, lösenord och status. Stängt öppnas aldrig, varken i `accounts` eller `players`. Namn och e-post unika över alla kontotyper. Spelare utan bolag nekas. Spelarens status följer med till kontot |
| `schema-planbok.test.ts` | PGlite | 9 | Saldo mot reservationer. Samma källnyckel två gånger. Fel tecken på beloppet. Stängning med öppen hand. Fast bolag och valuta. Fel valuta i `ledger` och `settlements`. Kontrollfrågan att saldot är summan av `ledger` hittar ett fel |
| `schema-bord.test.ts` | PGlite | 7 | `game_version` byts inte mitt i en runda. Scouts spelare vid Bolag A:s bord sparas med båda bolagen. Fel bolag i någon av kolumnerna nekas. Runda och sko avslutas en gång. Samma kvitto två gånger nekas. Kedjans nummer är unikt. En paus förkortas aldrig |
| `schema-publicering.test.ts` | PGlite | 6 | En version ändras aldrig. En scen utan tilldelning nekas. Ett gammalt namn är reserverat. Två klick på Skapa ger ett spel. Fel bolag nekas |
| `schema-studio.test.ts` | PGlite | 6 | Jobbets statusregler och försökstak. Samma köpsteg två gånger nekas. Ett lyckat köp har ett belopp. Scenen pekar på en bakning som finns. Vyn visar aldrig ett underlag |
| `roller-matris.test.ts` | PGlite | 7 | Rad 166, 176, 239, 263, 294, 524 och 569 ovan |
| `roller-nekas.test.ts` | riktig | 9 | Rad 344, 500 och 554 ovan. Inloggad som var och en av de fem rollerna: allt i matrisen går, allt annat nekas, ingen kan skapa eller ändra tabeller. `lasning` kan planera men inte skriva. **Delat radlås med rätt på en kolumn**, och nej utan den. Ett radlås i en anslutning håller en uppdatering i en annan |
| `installera.test.ts` | PGlite, och riktig för låset | 11 | Planen skriver inget. Körning kräver bekräftelse och rätt mål. Luckor i numren går. Dubbla nummer, okänd version och ändrad fil nekas. CRLF och LF ger samma summa. En fil som faller lämnar inget efter sig. En lucka som fylls i efterhand ger samma schema som en ny installation. En rättighet som saknas namnges. **Två körningar samtidigt: en fil körs en gång** |
| `schemakrav.test.ts` | PGlite | 3 | Saknat nummer namnges. En tom databas ger `saknar_schema`. Kravet skriver inget |
| `forsta-konto.test.ts` | PGlite, och riktig för samtidigheten | 6 | De fyra gamla fallen: svagt eller saknat lösenord nekas, hemligheten syns aldrig, inget konto utan uttrycklig begäran, en andra körning ändrar inget. Dessutom: versaler i användarnamnet nekas, och två samtidiga körningar ger ett konto |
| `fel.test.ts` | ingen | 4 | Varje felkod i avsnitt 3.1. Felet bär inte SQL, värden eller adress. Spärrens namn finns men syns inte i JSON |
| `kanonisk.test.ts` | ingen | 6 | Samma text oavsett nycklarnas ordning. NUL, trasig text, cykler, `__proto__`, för djupt och för stort nekas. Hashen är densamma som i den gamla koden för tre fasta värden |
| `pool.test.ts` | riktig | 5 | Utan TLS nekas. Fel CA nekas. Adress utan TLS-krav nekas utan att visas. Högst åtta anslutningar. `int8` utanför säkra heltal ger fel |
| `transaktion.test.ts` | PGlite och riktig | 10 | Rad 30 och 39 i den gamla filen. Ett nästlat fel som fångas rullar ändå tillbaka allt. Fel pool, låseskalering och skrivning i `'las'` nekas. Använd efter commit nekas. Ögonblicksbilden ser en version. **Två anslutningar och samma lås: den andra väntar, och tidsgränsen ger `upptaget`** |
| `pooltryck.test.ts` | riktig | 2 | De två gamla |
| `prov/databas/kluster.test.ts` | riktig | 6 | Version 18. Omstart, snäll och hård, behåller det som är sparat. **En dödad process mitt i en transaktion lämnar inget.** Flera anslutningar. Ett kvarlämnat kluster städas. Ingen nyckel ligger i repot |
| `prov/databas/{provdatabas,pglite,provadress,binarer,certifikat,miljo}.test.ts` | båda | 14 | Varje prov får en egen databas. De tre gamla om PGlite. PGlite och riktig PostgreSQL har samma tabeller, spärrar och rättigheter. Ingen databas ger rött, aldrig överhoppat |
| `prov/databas/{kor,tap}.test.ts` | ingen | 7 | Rad 11, 26, 42 och 62 i `run-engine-qa.mjs`. Noll filer, överhoppat, todo och avbrutet är fel |
| `prov/fixtur/*.test.ts` | PGlite | 6 | Fixturen går in i ett nytt grundschema. Saldot är summan av `ledger`. Fel val går att prova åt båda håll. Klockan står still. Nätspärren fäller. Inga riktiga namn: alla beteckningar står i en lista i provet |

Talen är golv, inte mål. Summan är 137 fall.

### 4.3 Prov som ska ses falla

Delen tar bort skyddet, ser provet falla, lägger tillbaka det och skriver det i sitt kvitto med en rad per skydd:

- schema: `wallet_balance_guard`, `ledger_source_key`, `table_version_guard`, `account_epoch`, `account_closed_is_final`, nycklarna för båda bolagen i `table_members` och `settlements`
- roller: en extra rättighet per roll, och kolumnrätten för delat radlås
- installation: låset, kontrollsumman och "bara en gång" för kontot
- transaktion: förgiftningen vid nästlat fel, låset och TLS-kravet
- provdatabas: överhoppat prov, noll filer och saknad databas

## 5. Beroenden

Kontrollerade med `npm view` den 29 december. Alla låses exakt.

| Paket | Version | Var | Varför |
|---|---|---|---|
| `pg` | 8.23.1 | `grund/databas` (beroende), `prov/databas` | Drivrutinen, som i dag (8.16.3). Senaste versionen |
| `@types/pg` | 8.23.1 | `grund/databas`, `prov/databas` (utveckling) | Typerna. De syns inte i dörren |
| `@electric-sql/pglite` | 0.5.9 | `prov/databas` | PostgreSQL 18.6 i processen. 0.6-serien är PostgreSQL 19 och ska inte användas |
| `@embedded-postgres/linux-x64` | 18.6.0-beta.19 | `prov/databas` (valfritt beroende) | Riktig PostgreSQL 18.6 i CI, 59 MB uppackat |
| `@embedded-postgres/windows-x64` | 18.6.0-beta.19 | samma | Samma på Windows, 109 MB uppackat |
| `@embedded-postgres/linux-arm64`, `@embedded-postgres/darwin-arm64` | 18.6.0-beta.19 | samma | Andra utvecklares datorer. npm hämtar bara den som passar |

- **Beta:** det finns ingen 18-version av `embedded-postgres` utan beta. Det är paketeringen som är beta; servern är PostgreSQL 18.6. Produktionen körde 18.6 enligt ts-kedja-ci, och 18.6.0-beta.19 är den senaste paketeringen av den. 18.7.0-beta.19 finns när produktionen byter.
- **Plattformspaketen direkt, inte omslaget `embedded-postgres`.** Omslaget lägger till `exit-hook` och en klass som inte kan TLS, omstart eller en dödad process. Riggen anropar `initdb`, `pg_ctl` och `postgres` själv.
- **Binärerna ligger bara i `node_modules`.** Inget kopieras in i repot, och ingenting laddas ned av riggen.
- **Inga andra paket.** Certifikatet görs med `node:crypto`. `ws` och `esbuild` hör till steg 7.
- Regeln i `AGENTS.md` om en egen PR för nya beroenden frångås här med ledarens avgörande för steget.

## 6. Ändringar i `granser.json`

Bara nyckeln `tabeller` ändras. `mappar`, `sql` och `tabeller_fritt` stämmer redan. Läsarna är de som målbilden avsnitt 4 och 7 ger stöd för. Behöver ett senare steg en läsare till lägger det själv till den, med skälet i sin PR.

```json
"tabeller": {
  "identity.accounts": { "agare": "grund/konton", "lasare": ["grund/bolag", "grund/planbok", "grund/spelbord"] },
  "identity.account_logins": { "agare": "grund/konton", "lasare": [] },
  "identity.account_tokens": { "agare": "grund/konton", "lasare": [] },
  "identity.sessions": { "agare": "grund/konton", "lasare": [] },
  "identity.login_attempts": { "agare": "grund/konton", "lasare": [] },
  "identity.operators": { "agare": "grund/bolag", "lasare": ["grund/publicering"] },
  "identity.operator_memberships": { "agare": "grund/bolag", "lasare": [] },
  "identity.journal": { "agare": "grund/bolag", "lasare": [] },

  "play.players": { "agare": "grund/planbok", "lasare": ["grund/spelbord"] },
  "play.ledger": { "agare": "grund/planbok", "lasare": [] },
  "play.wallet_reservations": { "agare": "grund/planbok", "lasare": ["grund/spelbord"] },
  "play.wallet_hands": { "agare": "grund/planbok", "lasare": [] },
  "play.settlements": { "agare": "grund/planbok", "lasare": [] },

  "play.tables": { "agare": "grund/spelbord", "lasare": [] },
  "play.rounds": { "agare": "grund/spelbord", "lasare": [] },
  "play.shoes": { "agare": "grund/spelbord", "lasare": [] },
  "play.table_members": { "agare": "grund/spelbord", "lasare": [] },
  "play.table_presence": { "agare": "grund/spelbord", "lasare": [] },
  "play.table_receipts": { "agare": "grund/spelbord", "lasare": [] },
  "play.table_ticks": { "agare": "grund/spelbord", "lasare": [] },
  "play.table_audit": { "agare": "grund/spelbord", "lasare": [] },
  "play.player_breaks": { "agare": "grund/spelbord", "lasare": [] },
  "play.presentation_outbox": { "agare": "grund/spelbord", "lasare": [] },
  "play.presentation_delivery": { "agare": "grund/spelbord", "lasare": [] },
  "play.presentation_receiver": { "agare": "grund/spelbord", "lasare": [] },

  "publish.operator_scenes": { "agare": "grund/publicering", "lasare": [] },
  "publish.games": { "agare": "grund/publicering", "lasare": ["grund/planbok", "grund/spelbord"] },
  "publish.game_addresses": { "agare": "grund/publicering", "lasare": [] },
  "publish.game_versions": { "agare": "grund/publicering", "lasare": ["grund/spelbord"] },

  "studio.assets": { "agare": "grund/filer", "lasare": ["innehall/*"] },
  "studio.scene_files": { "agare": "grund/filer", "lasare": ["grund/publicering"] },
  "studio.persons": { "agare": "innehall/personer", "lasare": ["innehall/dockor"] },
  "studio.person_consents": { "agare": "innehall/personer", "lasare": ["innehall/dockor"] },
  "studio.person_inputs": { "agare": "innehall/personer", "lasare": ["innehall/dockor"] },
  "studio.rigs": { "agare": "innehall/rigg", "lasare": ["innehall/dockor"] },
  "studio.dealers": { "agare": "innehall/dockor", "lasare": ["innehall/scener"] },
  "studio.dealer_versions": { "agare": "innehall/dockor", "lasare": ["innehall/scener"] },
  "studio.motion_bakes": { "agare": "innehall/dockor", "lasare": ["innehall/scener"] },
  "studio.motions": { "agare": "innehall/rorelser", "lasare": ["innehall/dockor", "innehall/rorelsescheman", "innehall/scener"] },
  "studio.motion_versions": { "agare": "innehall/rorelser", "lasare": ["innehall/dockor", "innehall/rorelsescheman", "innehall/scener"] },
  "studio.motion_schedules": { "agare": "innehall/rorelsescheman", "lasare": ["innehall/scener"] },
  "studio.motion_schedule_items": { "agare": "innehall/rorelsescheman", "lasare": ["innehall/scener"] },
  "studio.table_designs": { "agare": "innehall/bord", "lasare": ["innehall/scener"] },
  "studio.backgrounds": { "agare": "innehall/bakgrunder", "lasare": ["innehall/scener"] },
  "studio.scenes": { "agare": "innehall/scener", "lasare": [] },
  "studio.scene_versions": { "agare": "innehall/scener", "lasare": ["grund/publicering"] },
  "studio.jobs": { "agare": "grund/jobb", "lasare": [] },
  "studio.purchases": { "agare": "grund/jobb", "lasare": [] },
  "studio.purchase_limits": { "agare": "grund/jobb", "lasare": [] },

  "ops.schema_migrations": { "agare": "grund/databas", "lasare": [] }
}
```

`installera.ts` får bara skriva `ops.schema_migrations`. Det första kontot skrivs därför av databasfunktionen i `002`, som ligger i den fria mappen `schema`.

## 7. Förberedelsen

En agent gör det här innan delarna startar. Den skriver ingen riktig kod.

1. **Paketskelett** för `grund/databas`, `prov/databas` och `prov/fixtur`: `package.json` med namn, version `0.0.0`, `private`, `type: module`, `exports` och beroendena i avsnitt 5, och en kort `LAS-MIG.md`.
   - `grund/databas` har `exports` för `.`, `./installera` och `./roller`, och `@scout/prov-databas` och `@scout/prov-fixtur` som utvecklingsberoenden. `prov/databas` har `@scout/grund-databas` som beroende. `prov/fixtur` har `@scout/grund-databas` som beroende och `@scout/prov-databas` som utvecklingsberoende. Cirkeln gäller bara prov och är tillåten.
   - `prov/fixtur` har `exports` bara för `.`. Steg 2 lägger till `./slump`.
2. **`npm install` en gång**, så att `package-lock.json` får både `linux-x64` och `windows-x64`. Kontrollera att båda står i låsfilen. Ingen del kör `npm install` efter det.
3. **Typerna** i avsnitt 3 i tre `typer.ts`, och de tre dörrfilerna `index.ts`.
4. **Skal** för varje fil som en dörr släpper ut: rätt signatur och en kropp som kastar `Error('Inte byggd: <del>')`. Då går typkontrollen från första minuten. Varje del skriver över sina egna skal. Hopsättningen söker efter texten och fäller om något är kvar.
5. **`granser.json`** enligt avsnitt 6.
6. **Kontroll:** `npm run typer`, `npm run lint`, `npm run granser` och `npm run form` är gröna. `npm run prov` är rött tills delarna har skrivit sina prov.

## 8. Delarna

Alla sex arbetar i samma arbetskopia, i skilda filer. `package.json`, `index.ts`, `typer.ts` och `LAS-MIG.md` i de tre paketen, `granser.json` och `package-lock.json` är låsta efter förberedelsen. Behöver en del ändra dem skriver den det i kvittot. Text till `LAS-MIG.md` lämnas också i kvittot.

| Del | Äger | Rader i avsnitt 2 | Extra hög |
|---|---|---|---|
| `schema` | `grund/databas/schema/`, `grund/databas/prov/schema-*.test.ts` | 22–29 | ja |
| `roller` | `grund/databas/roller/`, `grund/databas/prov/roller-*.test.ts` | 10, 12, 15–21 | ja |
| `installation` | `grund/databas/{installera,schemafiler,schemakrav,forsta-konto,losenord}.ts`, `grund/databas/prov/{installera,schemakrav,forsta-konto}.test.ts` | 7–9, 11 | ja |
| `transaktion` | `grund/databas/{fel,kanonisk,radtolkar,pool,transaktion,pooltryck}.ts`, `grund/databas/prov/{fel,kanonisk,pool,transaktion,pooltryck}.test.ts` | 1–6, 13, 14, 38 | ja |
| `provdatabas` | `prov/databas/` utom de låsta filerna | 30–37 | nej |
| `fixtur` | `prov/fixtur/` utom de låsta filerna | – (ny) | nej |

**Ordningen inne i delarna,** så att ingen väntar i onödan:

- `schema` skriver först alla `CREATE TABLE` och raden för Scout, sedan triggrarna, sedan proven.
- `installation` skriver först `lasSchemafiler`, `planera` och `installera` för den enkla vägen, sedan nekandena.
- `provdatabas` skriver först `pglite.ts`, sedan klustret, sedan köraren.
- `roller` skriver ur tabellen i avsnitt 3.3 och behöver inte vänta på schemafilen för att skriva.
- Fram till dess att de tre första finns kör var och en sin SQL direkt i PGlite i en tillfällig mapp utanför repot. Provfilerna skrivs från början mot dörrarna.

**Några bindande detaljer för `provdatabas`:**

- Rollfilerna och överlämningen körs av en roll med `CREATEROLE` och `CREATEDB` men utan superrättigheter, eftersom det är så molnet ser ut. Superanvändaren används bara för att starta klustret, ordna data och läsa facit.
- En mall byggs en gång per kluster genom `installera()` och kopieras med `CREATE DATABASE … TEMPLATE`. Databasens ägare och `CONNECT` följer inte med kopian, så `02-overlamning.sql` körs på varje kopia.
- Lösenorden är slumpade per kluster och sätts med `scramVerifierare()`.
- Inställningar: bara `127.0.0.1`, ingen Unix-socket, `ssl=on`, `scram-sha-256`, `jit=off`, 200 anslutningar. `fsync=off` i det delade klustret, **`fsync=on` i `egetKluster()`**, där omstarten är det som provas.
- En barnprocess startas alltid med den rensade miljön ur `miljo.ts`.
- Varje kluster ligger i en egen tillfällig mapp med ett ägarmärke. Vid start städas mappar vars process är död, och bara mappar med märket.
- På Linux länkar paketets installationsskript in biblioteken. Saknas länkarna skapar `binarer.ts` dem ur paketets egen lista.

**Hopsättningen** (en agent, efter delarna):

1. Söker efter kvarvarande skal och kör `npm run kontroll` och `node prov/databas/kor.ts`, två gånger i rad.
2. Skriver klart de tre `LAS-MIG.md` ur kvittona.
3. Lägger till jobbet i `.github/workflows/ci.yml`, med samma låsta versioner som de andra jobben, och ändrar slutjobbets rad till `needs: [kod, bygg, databas]`:

```yaml
  # Databasproven mot en riktig PostgreSQL 18 med TLS och riktiga roller. Ett överhoppat prov är ett fel.
  databas:
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: package.json
      - run: npm ci
      - run: node prov/databas/kor.ts
```

4. Ser att `verktyg/ci.test.ts` är grönt. Provet räknar själv ut vilka jobb som finns och behöver troligen inte ändras.

## 9. Risker och det som lämnas

### Risker

Sannolikhet och följd är skattningar från 1 till 5.

| Risk | S | F | Det här görs |
|---|---:|---:|---|
| Baslinjen saknar en kolumn som steg 3 till 7 behöver | 4 | 2 | Filen får skrivas om till etapp 7. En ändring av 001 går genom ledaren, eftersom alla steg läser den |
| Sex delar bygger mot varandras skal och möts först i hopsättningen | 3 | 3 | Ordningen i avsnitt 8, och signaturerna i avsnitt 3 är bindande |
| Riktig PostgreSQL startar inte i CI på Linux | 2 | 4 | Den äldre 16-versionen av samma paket har körts på Linux. Länkarna till biblioteken har en reserv |
| Proven blir långsamma: utan köraren startar varje provfil ett kluster | 3 | 2 | Bara åtta provfiler använder riktig PostgreSQL i steget. Se första punkten till ledaren |
| En trigger gör spelserverns transaktion långsam eller ger dödlåsning | 2 | 4 | Triggrarna låser bara spelarens rad, som i dag. Låsordningen provas i steg 6 |
| PGlite och riktig PostgreSQL skiljer sig åt | 2 | 3 | Samma version 18.6, och ett prov jämför tabeller, spärrar och rättigheter |

### Till ledaren

1. **`verktyg/prov.ts` märker inte ett överhoppat prov,** och jobbet `kod` kör databasproven en gång till utan delat kluster. Minsta ändring: låt `prov.ts` hoppa över paket som har `@scout/prov-databas` bland sina beroenden när det körs utan mapp, och låt `npm run kontroll` köra `prov/databas/kor.ts` efteråt. Till dess är dubbelkörningen ofarlig men kostar tid.
2. **Rotens `package.json`:** npm varnar för att `@embedded-postgres/*` har ett installationsskript som inte står i `allowScripts`. Skriptet länkar bara bibliotek. Lägg till `"@embedded-postgres/linux-x64": true` och `"@embedded-postgres/windows-x64": true`.
3. **Steg 2 skriver också i `prov/fixtur`** (`deterministic-random.mjs` och `game-random.mjs`) och kan ha skapat samma paket. Förslag: steg 1 äger `package.json` och `index.ts`, och steg 2 lägger sina filer bakom den egna dörren `./slump`. `package-lock.json` görs om med `npm install` efter sammanfogningen.
4. **Steg 3 till 7 ändrar samma två filer** i `roller/`. De skriver under var sin rubrik.
5. **`publish.games.currency`** är en lucka i datamodellen som fylls här. `datamodell.md` och tabellantalet i målbilden (45) bör få en rad om det, om `game_addresses` och om vyn.
6. **CI-jobbet `spelserver`** kan inte finnas före steg 7, trots målbilden avsnitt 9. Containern finns inte än.

### Lämnas till senare steg

| Vad | När |
|---|---|
| Funktionerna som skapar och spärrar en spelare (010–019), hela ören i plånbokens kod, stängd spelare genom koden | steg 3 |
| Inloggning, sessionens prövning under lås, journalens lista över handlingar | steg 4 |
| När en fil får raderas, publiceringens kontroller, `room-game-config-sql-checks` | steg 5 |
| Bordets lagring, sparpunkten, handen genom koordinatorn, låsordningen med två rum | steg 6 |
| Start av den riktiga servern i prov, två servrar samtidigt, utrullningens kontroll, första körningen i molnet | steg 7 |
| Kedja per bord (indexet `table_audit_global_seq`), utkorgens tre tabeller, de globala låsen och den nya låsordningen | steg 8 |
| Fältet för slag av dealer (film eller docka) i `scene_versions` | etapp 5, när dess underlag finns |
| Funktionen som raderar en person, köns hämtning, köptaket under samtidighet (krav 7 och 8 i [KRAV.md](../../slutdomar/KRAV.md)) | etapp 6 |
| Baslinjen fryses, luckor i numren stängs, backup och återställning | etapp 7 |
| Åtkomst per rad i databasen (RLS) | inte planerat; bolagen hålls isär av nycklar, roller och prov |
