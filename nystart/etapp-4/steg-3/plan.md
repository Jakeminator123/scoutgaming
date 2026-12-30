# Etapp 4, steg 3: plånboken

Planen säger vad steget levererar, vem som bygger vad och vilka dörrar senare steg får räkna med. Den bygger på [förplanen](../plan-3.md) och [dörrarna](../dorrar.md). Säger de olika gäller dörrarna, och sedan den här planen. Gamla sökvägar gäller arbetskopian `facit-09a3002b`, nya gäller det här repot. `bord/` är kort för `services/game/games/blackjack/table/`.

Läget i korthet:

- Ett paket, `grund/planbok`, med fem dörrar, och två databasfunktioner, `010` och `011`.
- 12 rader ur flyttlistan och 6 delar av andra stegs rader. 4 delar efter en förberedelse. Inga nya beroenden, inga nya tabeller.
- 27 av 67 gamla fall tas in. Resten provade signaturer, tal, solobord och cache som inte finns kvar.
- Skyddsnätet: P2, P3, P4, P7, B6, I8 och O6 är stegets. P1, P5, O1 och O3 får sin del här.

**Kontrollerat mot koden på `bb9a7f29c`:**

| Förplanen säger | Så är det nu | Följd |
|---|---|---|
| Steg 1 ska lämna `Tx`, `Las`, `Lasbevis`, `SakertFel` och `FOR NO KEY UPDATE` i spärrarna | Finns, med de namnen | Inget att göra |
| Ändra `laser` till `far_lasa`, töm läsarna och lägg in tabellernas ägare i `granser.json` | Redan gjort | Kvar är `rena` och `dorrar` |
| Rättigheterna till de fem tabellerna | Finns i `03-rattigheter.sql` och `matris.ts`, med tomma rubriker för steg 3 | Bara körrätten för de två funktionerna läggs till |
| `MED_AGARENS_RATT` ligger i `roller/matris.ts` (ledarens avgörande) | Listan ligger i `grund/databas/prov/schema-baslinje.test.ts` rad 32 | Förberedelsen flyttar den, se avsnitt 7 |
| Rollfilens rader väntar tills del B är klar | En rätt på en funktion som saknas fäller hela rollfilen | Förberedelsen lägger in båda funktionerna som skal, med rätt signatur. Då är raderna på plats från början och del B rör ingen delad fil |
| `spelarkonto` och `spelarrundor` saknas | Beställda av etapp 5 | Byggs nu, i del `lasning` |
| Rapporten räknar rundor | Den gamla räknar olika rundor, inte rader (`count(DISTINCT roundId)`) | `rundor` är `count(DISTINCT round_id)` i bolagets och chefens rapport |
| `egetBevis` ger spelarens bevis | Ingen plan säger vilken rätt det bär | Avgjort här: `egna_pengar.lasa`, se avsnitt 3 |

**Provkört i en tillfällig databas och en kopia av grinden, utanför repot:**

| Provkört | Utfall |
|---|---|
| Båda databasfunktionerna, körda i PGlite 0.5.9 (PostgreSQL 18.6): 21 anrop som `webb`, med varje nej i tabellen i avsnitt 3, och ett som `spelserver` | Alla svar som väntat |
| Samma spelare skapad av sex samtidiga anrop mot riktig PostgreSQL | Ett `created = true`, fem `false`, en ledgerrad på 100 000 |
| Regeln `dorrar` i en kopia av `verktyg/granser.ts` med de sex raderna | Det nya provet och 28 gamla gröna. De två som läser hela repot kördes inte i kopian |
| Dörrarnas typer och felklasser med TypeScript 7.0.2 | Gröna |

## 1. Vad steget levererar

### `grund/planbok` (`@scout/grund-planbok`)

| Fil | Innehåll | Skrivs av |
|---|---|---|
| `package.json` | Fem dörrar: `.`, `./regler`, `./konto`, `./rapport`, `./bocker` | förberedelsen |
| `LAS-MIG.md` | Dörrarna, tabellerna, reglerna som aldrig bryts och hur man lägger till en rörelse eller en läsning | förberedelsen |
| `regler.ts` | Den rena dörren för speltypen. Bara vidareexport | förberedelsen |
| `typer.ts` | Dörrarnas gemensamma typer | förberedelsen |
| `fel.ts` | `WalletDenied` och `PlanbokFel` | förberedelsen |
| `belopp.ts` | Prövar hela ören och räknar en säker summa | förberedelsen |
| `nyckel.ts` | `ledgerKey`, tolkningen av en nyckel och fingeravtrycket | förberedelsen |
| `index.ts` | Dörren för spelbordet | `planbok` |
| `planbok.ts` | Saldo, reservation, förbrukning, debitering, påfyllning och öppna händer | `planbok` |
| `avrakning.ts` | Utbetalning och avräkningsrad i ett steg | `planbok` |
| `spelare.ts` | Låsa och hämta spelare | `planbok` |
| `konto.ts` | Dörren för webben: skapa och spärra spelare | `spelarkonto` |
| `rapport.ts` | Dörren för läsning. Släpper ut de tre filerna under | `lasning` |
| `historik.ts` | Spelarens eget: summor, rundor och konto | `lasning` |
| `ekonomi.ts` | Bolagets och chefens rapport | `lasning` |
| `listor.ts` | Spelarlista, antal och pengajournal | `lasning` |
| `bocker.ts` | Dörren för kontroll av bokföringen | `kontroll` |
| `prov/hjalp.ts` | Provens gemensamma uppställning, se avsnitt 7 | förberedelsen |
| `prov/*.test.ts` | Se avsnitt 4 | respektive del |

### `grund/databas`

| Fil | Innehåll | Skrivs av |
|---|---|---|
| `schema/010-skapa-spelare.sql` | `play.create_player` | förberedelsen gör skalet, `spelarkonto` innehållet |
| `schema/011-spelarens-status.sql` | `play.set_player_status` | samma |
| `roller/03-rattigheter.sql` | En `GRANT EXECUTE`-rad under rubriken steg 3 | förberedelsen |
| `roller/matris.ts`, `roller/index.ts` | Två rader i `FUNKTIONER`, och listan `MED_AGARENS_RATT` | förberedelsen |
| `prov/schema-baslinje.test.ts`, `LAS-MIG.md` | Läser listan från sin nya plats | förberedelsen |

### Roten och verktyg

| Fil | Innehåll | Skrivs av |
|---|---|---|
| `granser.json` | `rena` och `dorrar`, se avsnitt 6 | förberedelsen |
| `verktyg/granser.ts`, `verktyg/granser.test.ts` | Regeln `dorrar` med prov | förberedelsen |
| `package-lock.json` | Den nya arbetsytan | förberedelsen, med `npm install` |

## 2. Rad för rad ur flyttlistan

Delarna heter `planbok`, `spelarkonto`, `lasning` och `kontroll`. Varje rad har exakt en del som ansvarar för den. Lämnar en rad en bit till någon annan står det i sista kolumnen.

| Nr | Gammal fil | Ny fil | Sätt | Del | Vad som följer med och vad som stryks |
|---|---|---|---|---|---|
| 1 | `bord/postgres-wallet.mjs` | `planbok.ts`, `spelare.ts` (`belopp.ts` och `nyckel.ts` gör förberedelsen) | bind om | planbok | Alla regler följer med. Nytt: hela ören, `table_id`, `round_id` och saldot efter i varje ledgerrad |
| 2 | `services/game/storage/async-player-results.mjs` | `historik.ts` | skriv om | lasning | Läser `settlements`. Solobordets läsning stryks. Raden som skrivs görs av `avrakning.ts` i delen planbok |
| 3 | `services/game/player/player-history.mjs` | `historik.ts` | bind om | lasning | Svarets form. `currentRound` stryks: ytan läser den ur bordet |
| 4 | `apps/admin/lib/partner-game-readout.mjs` | `ekonomi.ts` | bind om | lasning | Per spel, UTC-dag och valuta. Cache, golv och `readPublishedRoomSettings` (rad 142–158) stryks |
| 5 | `packages/storage/server/player-administration.mjs` | `010`, `011`, `konto.ts` | skriv om | spelarkonto | Skapa och byta läge. Stängt öppnas aldrig (rad 26). Lösenordsbytet (rad 41–57) hör till steg 4 |
| 6 | `packages/storage/server/player-operator.mjs` | `010` och baslinjens främmande nyckel | skriv om | spelarkonto | Funktionen utgår. Exakt ett bolag är en obligatorisk kolumn |
| 7 | `services/game/studio/studio-game-commands.mjs` | `010`, `011`, `konto.ts` | skriv om | spelarkonto | Signatur, tidsfönster och engångsnyckel stryks. Kvar: rollen prövas i transaktionen, ett omförsök krediterar inte igen, ett avbrott rullas tillbaka helt |
| 8 | `test/fixtures/shared-wallet-sql-checks.mjs` | `prov/planbok.test.ts` | bind om | planbok | Rad 38, 48 och 94 går till `prov/samtidigt.test.ts` i delen kontroll |
| 9 | `test/access/player-results.mjs` | `prov/historik.test.ts` | bind om | lasning | Rad 37 och 69 |
| 10 | `test/access/player-history.mjs` | `prov/historik.test.ts` | bind om | lasning | Båda fallen |
| 11 | `apps/admin/test/operators/partner-game-readout.test.mjs` | `prov/ekonomi.test.ts` | bind om | lasning | Sex av åtta |
| 12 | `test/rooms/studio-game-commands.mjs` | `prov/konto.test.ts` | bind om | spelarkonto | Rad 44, 75 och 81 |

### Bitar ur andra stegs rader som tas här

| Gammal fil | Står på | Det som tas nu | Del |
|---|---|---|---|
| `bord/ports.mjs` | steg 6 | `WalletDenied` (rad 62–67) och `ledgerKey` (rad 76–77) | förberedelsen |
| `bord/postgres-store.mjs` | steg 6 | Radlåset på spelarna (rad 162–165) | planbok |
| `test/storage/postgres-persistence.mjs` | steg 1 | Hela ören (rad 171) till `belopp.test.ts`. Stängd spelare (kravet på rad 318) | förberedelsen, spelarkonto |
| `test/storage/database-roles.mjs` | steg 1 | Rad 370, plånbokens del | spelarkonto |
| `apps/admin/lib/studio-admin-data.mjs` | steg 4 | Spelarlistan (rad 114) och pengajournalen (rad 129) | lasning |
| `apps/admin/test/admin/studio-admin-data.test.mjs` | steg 4 | Rad 146 och 220 | lasning |

### Bitar som hör till ett annat steg

| Rad | Bit | Steg | Varför |
|---|---|---|---|
| 5, 12 | Byte av spelarens lösenord (rad 41–57, provet på rad 97) | 4 | Lösenord ägs av `grund/konton` |
| 1 | `WalletDenied` med de två skälen "does not cover" kastas av koordinatorn (`bord/coordinator.mjs:109`) | 6 | Klassen finns här, beslutet tas vid bordet |
| 2 | Kvittot i bordets tillstånd och raden i revisionskedjan (`bord/coordinator.mjs:365-391`) | 6 | Spelbordet äger båda |
| – | `apps/admin/components/admin/lib/economy-journal.mjs` | etapp 5 | Dörren `pengajournal` räcker för den |

## 3. Dörrarna

Importer mellan paket skrivs utan filslut. Importer inom paketet är relativa och har `.ts`.

### `@scout/grund-planbok/regler` – ren kod, för speltypen

```ts
export { WalletDenied, PlanbokFel } from './fel.ts';
export { ledgerKey } from './nyckel.ts';
export type { Oren, Valuta, Spelarstatus, Reservationsslag, Reservation, Rorelse, Avrakning, Planbokslasning, Planbok,
  Nekandeskal, Planbokskod } from './typer.ts';
```

Kedjan från `regler.ts` når bara `fel.ts`, `nyckel.ts` och `typer.ts`. Ingen av dem får importera `@scout/grund-databas`, och den enda Node-importen är `{ createHash }` ur `node:crypto`. Samma klasser kommer ut ur `.`, så `instanceof` stämmer åt båda håll.

### `@scout/grund-planbok` – för spelbordet

Allt i `./regler`, och dessutom:

```ts
export type Oren = number;                     // helt, säkert heltal
export type Valuta = string;                   // tre versaler, prövad av databasen
export type Spelarstatus = 'active' | 'blocked' | 'closed';
export type Reservationsslag = 'stake' | 'insurance';

export type Spelare = { id: string; bolagId: string; valuta: Valuta; saldo: Oren; status: Spelarstatus; gen: string };
export type Reservation = { playerId: string; roomId: string; kind: Reservationsslag; amount: Oren; gen: string };
export type Rorelse = { ledgerId: string };

export type Avrakning = {
  rundaId: string; bordId: string; spelId: string; spelbolagId: string;
  insats: Oren;      // allt som dragits i rundan: insats, sidoinsats, dubbling, delning, försäkring
  ater: Oren;        // 0 när spelaren förlorade allt
  vid: Date;         // samma tid för alla spelare i rundan
  key: string;       // ledgerKey med effekten payout
};

/** Sorterat på id, FOR NO KEY UPDATE. Dubbletter tas bort. Saknas någon: PlanbokFel PLAYER_UNAVAILABLE. */
export function taSpelarlas(tx: Tx, spelarIds: readonly string[]): Promise<Spelare[]>;
export function hamtaSpelare(las: Las, spelarId: string): Promise<Spelare | null>;

export interface Planbokslasning {
  funds(p: string): Promise<{ available: Oren; currency: Valuta }>;
  available(p: string): Promise<Oren>;
  currency(p: string): Promise<Valuta>;
  gen(p: string): Promise<string>;
  reservation(id: string): Promise<Reservation | null>;
}
export interface Planbok extends Planbokslasning {
  reserve(p: string, i: { reservationId: string; roomId: string; kind: Reservationsslag; amount: Oren }): Promise<void>;
  release(p: string, i: { reservationId: string }): Promise<void>;
  consume(p: string, i: { reservationId: string; key: string; rundaId: string }): Promise<Rorelse & { amount: Oren }>;
  debit(p: string, i: { amount: Oren; kind: 'double' | 'split'; key: string; rundaId: string }): Promise<Rorelse>;
  credit(p: string, i: { amount: Oren; kind: 'refill'; key: string }): Promise<Rorelse>;
  avrakna(p: string, i: Avrakning): Promise<{ ledgerId: string | null; valuta: Valuta }>;
  syncHands(roomId: string, playerIds: readonly string[]): Promise<void>;
}
export function lasPlanbok(las: Las): Planbokslasning;
export function oppnaPlanbok(tx: Tx, krav: {
  assertPlayer: (p: string) => void;           // kastar om spelaren inte är låst
  assertRoom: (bordId: string) => void;        // kastar om bordet inte är låst
  namnrymd: 'command' | 'tick';                // en nyckel av det andra slaget nekas
}): Planbok;

export function ledgerKey(d: { namespace: 'command' | 'tick'; roomId: string; actorId: string;
  identity: string; playerId: string; effect: string }): string;

export type Nekandeskal = 'player account is inactive' | 'insufficient available' | 'insufficient balance'
  | 'no reservation' | 'reservation does not cover the stake' | 'reservation does not cover the insurance';
export class WalletDenied extends Error {
  readonly playerId: string; readonly reservationId: string | null; readonly walletGen: string; readonly reason: Nekandeskal;
  constructor(i: { playerId: string; reservationId?: string | null; walletGen: string; reason: Nekandeskal });
}
export type Planbokskod = 'PLAYER_UNAVAILABLE' | 'RESERVATION_OWNER' | 'RESERVATION_ROOM' | 'LEDGER_KEY_REUSED' | 'AVRAKNING_KROCKAR';
export class PlanbokFel extends Error { readonly code: Planbokskod; constructor(code: Planbokskod, text: string) }
```

**Regler som inte får brytas:**

- **Anroparen äger transaktionen, låsen och sparpunkterna.** Plånboken öppnar aldrig en egen anslutning.
- **Varje nej hittas i koden, före SQL som annars hade fallit.** Ett fel i `tx.query()` förgiftar hela transaktionen, också efter en sparpunkt. Koordinatorn går tillbaka till sin sparpunkt efter ett `WalletDenied`, och det går bara om ingen fråga har fallit.
- Tillgängligt är saldo minus reservationer. `reserve` anger det nya hela beloppet, 0 släpper och samma belopp skriver inget. Kravet på aktiv spelare prövas före frågan om beloppet är oförändrat.
- `consume` tar bort reservationen före debiteringen. Bordet i nyckeln måste vara reservationens bord.
- **Omspelning prövas först**, före kontots läge och före reservationen. Samma nyckel med samma innehåll ger samma ledgerrad. Annat innehåll ger `LEDGER_KEY_REUSED`.
- En blockerad spelare får slutföra det som redan är lovat: `consume`, `release` och `avrakna`. En stängd nekas i `consume` och `avrakna`.
- `syncHands` prövar hela ändringen före första skrivningen, och kräver inget lås för en hand som är oförändrad.
- `credit` prövar inte hur ofta någon fyller på. Beloppet hör till spelversionen, och antalet är fritt som i dag.
- Saldot passerar aldrig ett säkert heltal: `RangeError` före skrivningen.

**Nyckeln.** `ledgerKey` ger `JSON.stringify([namespace, roomId, actorId, identity, playerId, effect])`, tecken för tecken som i dag. Tolkningen kräver sex texter, att texten är exakt den som bildas igen, rätt namnrymd och rätt spelare. Den anropar sedan `assertRoom`. Gränsen är 1 024 tecken, eftersom databasen har den; den gamla var 4 096. Samma gräns gäller `reservationId`. Fel form ger `TypeError`.

**Fingeravtrycket** är `sha256` av JSON: `['debit' | 'credit', p, slag, belopp, rundaId]`, och för `consume` `['consume', p, reservationId, rundaId]`. Rundan är ny där, eftersom raden nu bär den. För påfyllning är rundan `null`. `consume` läser beloppet ur ledgerraden när anropet är en omspelning.

**Slagen i ledgern** är `stake`, `insurance`, `double`, `split`, `payout` och `refill`. `consume` skriver reservationens slag. `table_id` kommer ur nyckelns bord och `round_id` ur `rundaId`.

**`avrakna`, i ordning:**

1. Pröva spelare, nyckel, `insats` och `ater` (hela ören, minst 0).
2. Finns raden i `settlements` redan: samma insats, åter, bord, spel och bolag, och samma nyckel när `ater` är över 0, ger samma svar. Annat ger `AVRAKNING_KROCKAR`. `vid` jämförs inte.
3. Stängd spelare: `WalletDenied`.
4. Är `ater` över 0: kreditera `payout`. Annars blir `ledgerId` `null`.
5. Skriv raden. Spelarens bolag och valuta läses ur `players`, aldrig ur anropet.

Att insatsen stämmer med ledgern prövas i prov och i `bocker`, inte vid körning.

| Fel | Betyder | Vad spelbordet gör |
|---|---|---|
| `WalletDenied` | Plånboken säger nej till spelaren | Nekat kommando, eller en klockhändelse som väntar tills plånboken ändrats |
| `PlanbokFel` | Bokföringen säger emot anropet | Kommando: nekas. `round.settle`, `turn.autostand` och `insurance.timeout`: driftfel som försöks igen |
| `TypeError`, `RangeError` | Programfel: ogiltigt belopp, nyckel eller slag | Allt rullas tillbaka |
| Databasfel | Drift | Allt rullas tillbaka. Översätts aldrig till ett nej |

### `@scout/grund-planbok/konto` – för webben

```ts
export type NySpelare = {
  spelarId: string;                            // uuid som anroparen väljer; gör omförsök ofarligt
  bolagId: string; namnnyckel: string; epost: string | null; visningsnamn: string; sprak: string;
  losenord: { salt: string; hash: string }; aktorId: string | null;   // null: spelaren registrerar sig själv
};
export function skapaSpelare(tx: Tx, ny: NySpelare): Promise<{ spelarId: string; valuta: Valuta; skapad: boolean }>;
export function sattSpelarstatus(tx: Tx, i: { spelarId: string; status: Spelarstatus; aktorId: string; skal: string | null }):
  Promise<{ status: Spelarstatus; andrad: boolean }>;

export type SpelarkontoKod = 'upptaget' | 'finns' | 'saknas' | 'stangt' | 'pagaende_spel' | 'nekad';
export class SpelarkontoFel extends SakertFel {   // basklassen ur grund/databas
  declare readonly kod: SpelarkontoKod;
  constructor(kod: SpelarkontoKod, orsak?: unknown);
}
```

`konto.ts` fångar felet från funktionen, läser `saktDatabasfel(fel).regel` och kastar `SpelarkontoFel`. Transaktionen är då förgiftad och rullas tillbaka, vilket är meningen. Ett fel utan rad i tabellen kastas vidare orört.

| Regeln i databasen | Felkod där | `kod` | HTTP |
|---|---|---|---:|
| `account_logins_pkey` | 23505 | `upptaget`: namnet eller e-posten finns | 409 |
| `player_id_taken` | 23505 | `finns`: id:t finns med annat innehåll | 409 |
| `player_operator_unavailable` | 23514 | `saknas`: bolaget är okänt eller inte aktivt | 404 |
| `player_missing` | 23514 | `saknas`: spelaren finns inte | 404 |
| `account_closed_is_final` | 23514 | `stangt` | 409 |
| `wallet_account_guard` | 23514 | `pagaende_spel` | 409 |
| `player_actor_denied` | 23514 | `nekad`: aktören är inte ett aktivt Scoutkonto med rollen `admin` eller `chief` | 403 |

- Det finns inget argument för startkredit eller valuta. Krediten är alltid 100 000 ören och valutan är bolagets.
- `skapad: false` betyder att samma spelare redan fanns. Ytan får inte logga in någon på det svaret; då krävs lösenordet.
- Namnets form och lösenordets längd prövas av `grund/konton` i steg 4, som också räknar fram salt och hash.
- `sattSpelarstatus` läser inte om aktörens session. Ytan anropar `lasOmAktor(tx, aktor)` efter den.

### Databasfunktionerna

```sql
play.create_player(p_id uuid, p_operator_id uuid, p_name_key text, p_email text, p_display_name text, p_locale text,
  p_password_salt text, p_password_hash text, p_actor_id uuid) RETURNS TABLE (currency text, created boolean)
play.set_player_status(p_player_id uuid, p_status text, p_actor_id uuid, p_reason text) RETURNS TABLE (status text, changed boolean)
```

Båda: `LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog`, kroppen inom `$$`, alla namn med schema, och sist `REVOKE ALL ON FUNCTION … FROM PUBLIC`. Bara `webb` får köra dem. Kolumner skrivs med tabellens alias, eftersom `currency` och `status` också är namn i svaret. Varje eget nej har både felkod och regelnamn; ett `RAISE` utan felkod blir 503.

**`create_player`, i ordning:**

1. Lås bolagets rad `FOR SHARE` och kräv `active`. Annars `player_operator_unavailable`. Valutan är bolagets.
2. Finns en aktör: lås kontot `FOR SHARE` och kräv `admin` eller `chief` och `active`. Annars `player_actor_denied`.
3. Kräv salt och hash (`player_password_required`).
4. Lägg in kontot med rollen `player` och `ON CONFLICT (id) DO NOTHING`. Fanns id:t: läs spelaren i en ny sats. Samma bolag och samma namnnyckel ger spelarens valuta och `created = false`, allt annat ger `player_id_taken`. Inget mer skrivs. Den här ordningen är det som gör samtidiga omförsök ofarliga.
5. Lägg in inloggningsnamnet och en eventuell e-post.
6. Lägg in spelaren med saldot 100 000 och ledgerraden `start_credit`. Nyckeln är `start_credit:<id>` och fingeravtrycket `sha256` av `start_credit:<id>:100000`, samma som i fixturen. Nyckeln kan inte krocka med spelets, som är JSON-listor.
7. Skriv `player.created` i journalen, med bolaget, och spelaren själv som aktör vid egen registrering. Inget namn och ingen e-post i `detail`.

**`set_player_status`, i ordning:**

1. Lås spelarens rad `FOR NO KEY UPDATE`, sedan aktörens konto `FOR SHARE` och sist spelarens konto `FOR NO KEY UPDATE`. Ordningen är densamma som när lösenordet byts i steg 4.
2. Aktören prövas före frågan om spelaren finns: `player_actor_denied`, sedan `player_missing`.
3. Samma läge ger `changed = false` och ingen journalrad. Det gäller också stängd till stängd.
4. Ändra `play.players`. Baslinjens spärrar nekar byte från stängt och stängning vid pågående spel, för över läget till kontot och höjer epoken.
5. Skriv `player.blocked`, `player.unblocked` eller `player.closed` i journalen, med skälet i `detail`.

### `@scout/grund-planbok/rapport` – för webben, bara läsning

```ts
export type Period = { fran: Date; till: Date };          // från och med, till men inte med; högst 366 dygn

// spelarens eget bevis, rätten egna_pengar.lasa
export function spelarhistorik(tx: Tx, bevis: Lasbevis): Promise<{
  valuta: Valuta; rundor: number; vunna: number; forlorade: number; insats: Oren; ater: Oren; netto: Oren;
  senaste: { insats: Oren; ater: Oren; netto: Oren; utfall: 'win' | 'loss' | 'push'; vid: Date } | null;
} | null>;
export function spelarrundor(tx: Tx, bevis: Lasbevis, u?: { antal?: number; fore?: { vid: Date; rundaId: string } }):
  Promise<readonly { rundaId: string; spelId: string; insats: Oren; ater: Oren; netto: Oren; valuta: Valuta; vid: Date }[]>;   // nyast först
export function spelarkonto(tx: Tx, bevis: Lasbevis):
  Promise<{ id: string; bolagId: string; valuta: Valuta; saldo: Oren; status: Spelarstatus } | null>;

export type Ekonomirad = { valuta: Valuta; rundor: number; insats: Oren; ater: Oren; netto: Oren };   // netto = insats - ater
export type Scoutdel = { rundor: number; insats: Oren; ater: Oren };
export function bolagsrapport(tx: Tx, bevis: Lasbevis, i: { period: Period }):   // rapport.lasa, för ett bolag
  Promise<(Ekonomirad & { spelId: string; dag: string; varavScout: Scoutdel })[]>;
export function chefsrapport(tx: Tx, bevis: Lasbevis, i: { period: Period }):    // rapport.lasa_alla, för alla bolag
  Promise<(Ekonomirad & { bolagId: string; aktiva: number; varavScout: Scoutdel })[]>;
export function aktivaSpelare(tx: Tx, bevis: Lasbevis, i: { period: Period }): Promise<{ valuta: Valuta; aktiva: number }[]>;   // rapport.lasa_alla

export function spelarlista(tx: Tx, bevis: Lasbevis, i?: { spelarIds?: readonly string[]; antal?: number }): Promise<{   // spelare.lasa
  rader: { id: string; bolagId: string; valuta: Valuta; saldo: Oren; status: Spelarstatus; skapad: Date }[];
  fler: boolean;                               // sant när listan är avkortad; högst 500
}>;
export function antalSpelare(tx: Tx, bevis: Lasbevis): Promise<number>;            // spelare.lasa
export function pengajournal(tx: Tx, bevis: Lasbevis, i?: { spelarId?: string; antal?: number }): Promise<{              // spelare.lasa
  rader: { spelarId: string; slag: string; belopp: Oren; saldoEfter: Oren; valuta: Valuta; vid: Date }[];
  fler: boolean;                               // högst 100
}>;
```

**Beviset.** Varje funktion anropar `kravLasbevis(tx, bevis, ratter)` före sin första fråga och tar bolaget eller spelaren ur svaret. Rätt sorts omfång krävs också:

| Funktion | Rätt | Omfång som godtas |
|---|---|---|
| `spelarhistorik`, `spelarrundor`, `spelarkonto` | `egna_pengar.lasa` | `spelare` |
| `bolagsrapport` | `rapport.lasa` | `bolag` |
| `chefsrapport`, `aktivaSpelare` | `rapport.lasa_alla` | `alla` |
| `spelarlista`, `antalSpelare`, `pengajournal` | `spelare.lasa` | `bolag` eller `alla` |

- Fel omfång ger `SakertFel('nekad', 403)`, samma fel som ett bevis med fel rätt.
- **Rätten `egna_pengar.lasa` är ny här.** Ingen plan gav den ett namn. `egetBevis` i steg 4 utfärdar den med exakt den texten. Den står inte i typen `Ratt`, som gäller Scout och bolag. Den ligger på ett ställe i `historik.ts`.

**Så räknas det:**

- `rundor` i bolagets och chefens rapport är olika rundor, `count(DISTINCT round_id)`. Två spelare i samma runda är en runda, som i dag. `varavScout.rundor` är rundor med minst en av Scouts spelare.
- Rapporterna räknas på spelets bolag, `game_operator_id`. Scouts spelare känns igen på att `player_operator_id` är Scouts fasta id, `00000000-0000-4000-8000-000000000001`. Plånboken får inte läsa `identity.operators`.
- `aktiva` är olika spelare med minst en runda. Siffran läggs aldrig ihop över bolag, därför har `aktivaSpelare` en egen fråga.
- `dag` är `YYYY-MM-DD` i UTC. Dagar utan rundor finns inte i svaret; ytan fyller i dem.
- Valutor läggs aldrig ihop, och ingen funktion ger en totalsumma. `sum()` av `bigint` blir text i drivrutinen, så varje summa kastas till `bigint` i SQL.
- `netto` är `insats - ater` i bolagets och chefens rapport och `ater - insats` i spelarens egna svar.
- `vunna` och `forlorade` är antal rundor med plus och minus. Den gamla koden gav summor i pengar; de går att räkna ur `spelarrundor`.
- `spelarhistorik` innehåller inga id:n. En spelare utan rundor får nollor i sin valuta. Finns spelaren inte blir svaret `null`.
- `spelarrundor` sorteras på `settled_at` och sedan `round_id`, båda fallande. `fore` är den sista raden på förra sidan. Förval 50, högst 100.
- `spelarlista` ger nyast först, förval och högst 500, också för `spelarIds`. `pengajournal` ger nyast först, förval och högst 100.
- En omvänd eller för lång period, och ett `antal` utanför gränsen, ger `RangeError`. Svaret kortas aldrig tyst.
- Läsfel kastas. De får aldrig se ut som noll kronor.

### `@scout/grund-planbok/bocker` – för prov och drift

```ts
export type Bokforingsfel = { slag: 'saldo' | 'lopande_saldo' | 'avrakning' | 'utbetalning_utan_avrakning';
  spelarId: string; rundaId: string | null; vantat: Oren; fanns: Oren };
export function kontrolleraBocker(las: Las, i?: { spelarId?: string }): Promise<Bokforingsfel[]>;   // tom lista = stämmer
```

| Slag | Väntat | Fanns |
|---|---|---|
| `saldo` | Summan av spelarens ledger | `players.balance_minor` |
| `lopande_saldo` | Löpande summan vid första raden som avviker | `balance_after_minor` på den raden |
| `avrakning` | Dragningarna respektive utbetalningen i ledgern för rundan. En rad per belopp som avviker | `staked_minor` respektive `returned_minor` |
| `utbetalning_utan_avrakning` | 0 | Utbetalningen i en runda utan rad i `settlements` |

Funktionen anropas i en transaktion, för en enda bild av databasen. Rollen måste få läsa `players`, `ledger` och `settlements`: `spelserver`, `webb` eller `admin`. En dragen insats i en avslutad runda utan avräkning syns inte här, eftersom rundan ägs av spelbordet. Det provet hör till steg 6.

### Det steget behöver av andra

| Från | Används |
|---|---|
| `@scout/grund-databas` | `Tx`, `Las`, `transaktion`, `saktDatabasfel`, `SakertFel`, `Lasbevis`, `kravLasbevis`. I prov också `./utfarda` |
| Baslinjen | De fem tabellerna och deras spärrar, som de står |
| `@scout/prov-databas`, `@scout/prov-fixtur` | Bara i prov |
| Steg 2, steg 4 | Inget |

## 4. Proven

Ett prov körs som den roll som gör jobbet: `spelserver` för plånboken, `webb` för konto och läsning. `admin` ordnar bara data och läser facit. `nyPglite(t)` räcker där inget lås provas. Proven körs med `node prov/databas/kor.ts grund/planbok`.

### Gamla prov

| Gammal provfil | Fall i dag | Tas in | Ny plats | Kommentar |
|---|---:|---:|---|---|
| `test/fixtures/shared-wallet-sql-checks.mjs` | 10 | 10 | `prov/planbok.test.ts` (58, 68, 79, 104, 118, 129, 144), `prov/samtidigt.test.ts` (38, 48, 94) | `check` blir `test`. Valutabytet på rad 101 blir ett nekat byte |
| `test/access/player-results.mjs` | 4 | 2 | `prov/historik.test.ts` | Rad 37 och 69. Rad 139 och 155 rör tal och solobord |
| `test/access/player-history.mjs` | 2 | 2 | `prov/historik.test.ts` | Rad 34 och 58 |
| `partner-game-readout.test.mjs` | 8 | 6 | `prov/ekonomi.test.ts` | Rad 51, 72, 86, 127, 165 och 188. Rad 127 blir en nekad period och rad 165 ett kastat läsfel. Cachen (145) och inställningarna (174) stryks |
| `test/rooms/studio-game-commands.mjs` | 12 | 3 | `prov/konto.test.ts` | Rad 44 omspelning, 75 tillbakarullning, 81 fel aktör. Rad 97 till steg 4. Åtta provar signaturen och stryks |
| `test/storage/postgres-persistence.mjs` | 15 | 2 | `prov/belopp.test.ts`, `prov/konto.test.ts` | Rad 171, och kravet på rad 318. Den senare hoppas alltid över i dag och skrivs nytt |
| `studio-admin-data.test.mjs` | 16 | 2 | `prov/listor.test.ts` | Rad 146 och 220. Fältet om lösenord på rad 146 utgår: listan bär inga kontouppgifter |
| **Summa** | **67** | **27** | | |

### Nekade fall (`prov/nekat.test.ts`, delen planbok)

Varje fall jämför plånbokens fem tabeller före och efter. Inget får ha ändrats, och transaktionen ska gå att fortsätta efter ett `WalletDenied` eller `PlanbokFel`.

| Nr | Fall | Svar |
|---:|---|---|
| 1 | Ny reservation över tillgängligt | `WalletDenied`, insufficient available |
| 2 | Höjd reservation över tillgängligt | samma |
| 3–4 | Reservation av blockerad, av stängd | `WalletDenied`, inactive |
| 5–7 | Reservation som tillhör annan spelare, annat bord, annat slag | `RESERVATION_OWNER` |
| 8 | Släppa en annans reservation | `RESERVATION_OWNER` |
| 9–10 | Förbruka en reservation som saknas, en annans | `WalletDenied`, no reservation |
| 11 | Förbruka med nyckel för ett annat bord | `RESERVATION_ROOM` |
| 12 | Förbruka när saldot är lägre än insatsen. `admin` stänger av `player_guard` och sänker saldot i provet | `WalletDenied`, insufficient balance |
| 13 | Förbruka som stängd | `WalletDenied`, inactive |
| 14 | Dubbla eller dela över tillgängligt | `WalletDenied`, insufficient available |
| 15–16 | Dubbla som blockerad, som stängd | `WalletDenied`, inactive |
| 17–18 | Påfyllning som blockerad, som stängd | `WalletDenied`, inactive |
| 19 | Avräkning av stängd | `WalletDenied`, inactive |
| 20–22 | Använd nyckel med annat belopp, annat slag eller annan runda, annan reservation | `LEDGER_KEY_REUSED` |
| 23 | Samma runda avräknad med andra tal, och med en annan nyckel | `AVRAKNING_KROCKAR` |
| 24 | Spelaren finns inte, i plånboken och i `taSpelarlas` | `PLAYER_UNAVAILABLE` |
| 25–26 | Spelare eller bord utanför låsen | Anroparens eget fel, före första frågan |
| 27 | Belopp: 0, negativt, bråk, NaN, text, för stort | `TypeError` |
| 28 | Nyckel som är trasig, för lång, gäller en annan spelare eller hör till fel namnrymd | `TypeError` |
| 29 | Okänt slag, också `payout` till `credit` | `TypeError` |
| 30 | Saldot skulle passera säkert heltal | `RangeError` |
| 31 | Öppen hand för stängd spelare, och en lista där en spelare är olåst | Databasens spärr, respektive anroparens fel |

Fall 31, första halvan, är det enda nej som databasen ger. Där är transaktionen förgiftad och det är rätt.

### Övriga nya prov

| Fil | Del | Det nya |
|---|---|---|
| `prov/belopp.test.ts`, `prov/nyckel.test.ts` | förberedelsen | Hela ören. Nyckelns text jämförs med fasta exempel som är skrivna för hand |
| `prov/planbok.test.ts` | planbok | Utöver de sju gamla: varje ledgerrad har bord, runda och rätt saldo efter |
| `prov/avrakning.test.ts` | planbok | Vinst, förlust utan ledgerrad, lika. Blockerad får sin utbetalning. Upprepning ger en rad. Fel efter krediten rullar tillbaka båda. Scouts spelare vid ett annat bolags bord får rätt bolag i var sin kolumn |
| `prov/konto.test.ts` | spelarkonto | Startkrediten är 100 000 ören i båda valutorna och finns i ledgern. Samma id två gånger, också samtidigt, ger en kredit. Upptaget namn och avstängt bolag skriver inget. Alla nio byten mellan tre lägen. Stängd öppnas aldrig, inte heller med direkt SQL som `spelserver`. Stängning nekas vid reservation och vid öppen hand. Saldo, ledger och avräkning är kvar efter stängning. Gammal session är ogiltig också efter återöppning. Journalraden följer med och rullas tillbaka. Aktören `chief` går, `developer`, `operator` och en spärrad `admin` nekas |
| `prov/roller.test.ts` | spelarkonto | Som `webb` går funktionerna men ingen direkt skrivning i `play`. Som `spelserver` går insats och rörelse, men inte status, bolag eller valuta. Övriga roller får inte köra funktionerna (42501) |
| `prov/ekonomi.test.ts` | lasning | Två bolag med två valutor ger fyra rader och ingen totalsumma. Bolaget ser bara sina spel. Två spelare i samma runda är en runda. Scouts del. Periodens gränser, och en runda strax före och efter midnatt UTC |
| `prov/historik.test.ts` | lasning | Spelare utan rundor får nollor i sin valuta. Summorna bär inget id. `spelarrundor`: ordning, två rundor på samma millisekund, sidbläddring utan dubblett eller lucka, taket. `spelarkonto` ger bara den egna raden |
| `prov/listor.test.ts` | lasning | Bolagets lista visar bara dess spelare. `fler` är sant precis över gränsen. Pengajournalen har bara pengarader |
| `prov/rapport-nekas.test.ts` | lasning | En rad per funktion i `./rapport`, nio i dag: utan bevis, med ett bevis ur en annan transaktion, med fel rätt, med fel omfång, och med ett annat bolags eller en annan spelares bevis. Provet läser dörrens exporter, så en ny funktion utan rad fäller det |
| `prov/bocker.test.ts` | kontroll | En hel runda med dubbling, delning och försäkring stämmer. Fyra avsiktliga fel, ett per slag, hittas |
| `prov/samtidigt.test.ts` | kontroll | Riktig PostgreSQL. Två bord reserverar samma pengar: ett får nej. Blockering mot pågående reservation i båda ordningarna. Två spelare låsta i omvänd ordning ger ingen låsning. En ny rad som pekar på en låst spelare väntar inte |
| `prov/sparrar.test.ts` | kontroll | Se tabellen under |

`prov/kontolas.test.ts`, två anslutningar som spärrar och byter lösenord på samma spelare, skrivs i steg 4. Det behöver `sattSpelarlosenord`.

### Prov som ses falla

| Skydd | Så visas det |
|---|---|
| Saldot får inte understiga reservationerna | Provet tar bort triggern i sin egen databas; samma skrivning går då igenom |
| Stängning nekas vid reservation eller öppen hand | Samma sätt |
| Unik nyckel i ledgern | Regeln tas bort; dubbel rad går då igenom |
| En avräkning per spelare och runda | Primärnyckeln tas bort |
| Fasta rader i ledger och avräkning | Triggern tas bort; ändringen går då igenom |
| Kodens egna nej: fall 1, 9, 14, 20 och 23 | Raden stryks för hand en gång, provet ses falla och läggs tillbaka. Det redovisas i kvittot |
| Läsningens bevis: fel bolag och fel spelare | Villkoret i `WHERE` stryks för hand en gång, på samma sätt |

De fem första står i `sparrar.test.ts`. Saknas databasen ska proven falla, aldrig hoppas över.

### Skyddsnätets nummer

| Nummer | Prov |
|---|---|
| P2 | `planbok`, `sparrar` |
| P3 | `planbok`, `samtidigt` |
| P4 | `belopp`, `nekat` |
| P7 | `historik`, `ekonomi`, `rapport-nekas` |
| B6, I8 | `konto` |
| O6 | `ekonomi` |
| Bidrag till P1 och P5, O1, O3 | `avrakning`, `rapport-nekas`, `konto` |

## 5. Beroenden

Inga nya paket utifrån. Plånboken behöver bara arbetsytorna:

| Beroende | Version | Sort | Varför |
|---|---|---|---|
| `@scout/grund-databas` | `0.0.0` | `dependencies` | Transaktionen, felen och läsbeviset |
| `@scout/prov-databas` | `0.0.0` | `devDependencies` | Provdatabasen. Raden gör också att `prov/databas/kor.ts` hittar paketet |
| `@scout/prov-fixtur` | `0.0.0` | `devDependencies` | Bolag, spelare, bord och rundor |

`pg` 8.23.1 är senaste versionen och ligger redan i `grund/databas`. PGlite är låst till 0.5.9 av steg 1. Version 0.6.4 finns, men byts inte här.

## 6. Ändringar i granser.json

`rena` får en post till, och nyckeln `dorrar` läggs in direkt efter:

```json
"rena": ["spel/*/karna", "spel/*/kontrakt", "grund/planbok/regler.ts"],
"dorrar": {
  "grund/planbok/index.ts": ["grund/spelbord", "tjanster/spelserver"],
  "grund/planbok/bocker.ts": [],
  "grund/databas/utfarda.ts": ["grund/konton", "grund/bolag"],
  "grund/bolag/borttagning.ts": ["grund/publicering"],
  "grund/spelbord/index.ts": ["tjanster/spelserver"],
  "grund/konton/kanal.ts": ["tjanster/spelserver"]
},
```

- **Regeln:** en fil i listan importeras bara av mapparna till höger, av det egna paketet och av prov. En import av bara typer räknas också. En rad vars fil inte finns än är tillåten.
- **I `verktyg/granser.ts`** är det två ändringar. Typen `Installning` får `dorrar: Record<string, string[]>`. I loopen över `kant.filer`, direkt efter `if (fel) fall(fel.regel, fil, rad, fel.text);`, läggs en gren in:

```ts
else if (!prov && agare(till) !== eget && installning.dorrar[till] && !nagon(installning.dorrar[till], fil)) {
  fall(2, fil, rad, `Dörren ${till} läses bara av ${[...installning.dorrar[till], 'prov'].join(', ')}.`);
}
```

- **I `verktyg/granser.test.ts`** får regeln ett prov med de sex raderna skrivna för hand, så att en felstavad rad i `granser.json` syns. Varje rad provas med en nekad läsare, varje tillåten läsare, ett prov och den egna mappen. Nekade läsare i ordning: `ytor/webb`, `tjanster/spelserver`, `grund/planbok`, `ytor/webb`, `ytor/webb`, `ytor/webb`.
- Reglerna från steg 2 mot egen slump och förutsägbar slump är orörda.
- Tabellerna, `mappar` och `aldrig_i_webblasaren` är redan rätt.

## 7. Förberedelsen

En agent gör den ensam, innan delarna börjar. Den är klar när `npm run typer`, `lint`, `granser` och `form` är gröna och `node prov/databas/kor.ts grund/databas grund/planbok` är grön.

1. **Paketet.** `package.json`, `LAS-MIG.md` och `npm install`, som bara får ändra raderna för den nya arbetsytan i `package-lock.json`.
2. **Den rena koden, färdig:** `regler.ts`, `typer.ts`, `fel.ts`, `belopp.ts` och `nyckel.ts`, med `prov/belopp.test.ts` och `prov/nyckel.test.ts`.

```ts
// belopp.ts
export function kravBelopp(varde: unknown): Oren;            // helt och minst 1, annars TypeError
export function kravBeloppEllerNoll(varde: unknown): Oren;   // helt och minst 0, annars TypeError
export function nyttSaldo(saldo: Oren, andring: Oren): Oren; // RangeError när svaret inte är ett säkert heltal
// nyckel.ts
export const LANGSTA_NYCKEL = 1024;
export function ledgerKey(d: …): string;
export function tolkaNyckel(nyckel: unknown, krav: { spelarId: string; namnrymd: 'command' | 'tick' }): { bordId: string };
export function fingeravtryck(varde: readonly (string | number | null)[]): string;
```

3. **Dörrarna som skal:** `index.ts`, `planbok.ts`, `avrakning.ts`, `spelare.ts`, `konto.ts`, `rapport.ts`, `historik.ts`, `ekonomi.ts`, `listor.ts` och `bocker.ts` med riktiga signaturer och kroppar som kastar `Error('Inte byggt: <namn>')`. Formen `export const namn: (tx: Tx, …) => Promise<…> = () => { throw new Error('Inte byggt: namn'); };` har typen utskriven och inga oanvända argument för Oxlint. Klassen `SpelarkontoFel` görs färdig. Delarna skriver över filerna. Efter hopsättningen får ordet `Inte byggt` inte finnas kvar någonstans i `grund/`.
4. **Databasfunktionerna som skal:** `010-skapa-spelare.sql` och `011-spelarens-status.sql` med exakt signaturen i avsnitt 3, `SECURITY DEFINER`, låst `search_path`, `REVOKE` och en kropp som bara nekar (`RAISE EXCEPTION 'Inte byggt: …' USING ERRCODE = '0A000'`).
5. **Rättigheterna, i samma ändring:**
   - `03-rattigheter.sql`, under rubriken steg 3: `GRANT EXECUTE ON FUNCTION play.create_player(uuid, uuid, text, text, text, text, text, text, uuid), play.set_player_status(uuid, text, uuid, text) TO webb;`
   - `FUNKTIONER` i `matris.ts`, under rubriken steg 3: `'play.create_player': ['webb'],` och `'play.set_player_status': ['webb'],`
   - `MED_AGARENS_RATT` flyttas från provfilen till `matris.ts`, med sin kommentar, och får de två namnen. `roller/index.ts` släpper ut den, `schema-baslinje.test.ts` läser den därifrån, och raden i `grund/databas/LAS-MIG.md` pekar om. Har steg 1 redan flyttat den läggs bara namnen till.
6. **Gränserna** enligt avsnitt 6.
7. **`prov/hjalp.ts`**, som alla delar läser och ingen del ändrar:

```ts
export class UtanforLas extends Error {}                         // provets eget fel för spelare eller bord utanför låsen
export type Provbas = { admin: Databaspool; som(roll: Roll): Databaspool };
export function rigga(t: TestContext): Promise<Provbas>;         // PGlite med fixturen
export function riggaRiktig(t: TestContext): Promise<Provbas>;   // riktig PostgreSQL med fixturen
/** En transaktion som tar spelarnas lås och öppnar plånboken för just de spelarna och borden. */
export function medPlanbok<T>(pool: Databaspool, val: { spelare: readonly string[]; bord: readonly string[];
  namnrymd?: 'command' | 'tick' }, gor: (planbok: Planbok, tx: Tx) => Promise<T>): Promise<T>;
export function nyckel(spelare: string, effekt: string, val?: { bord?: string; identitet?: string; namnrymd?: 'command' | 'tick' }): string;
/** Plånbokens fem tabeller, rad för rad. Jämförs före och efter ett nekat fall. */
export function bokslut(admin: Databaspool): Promise<unknown>;
/** En färdig rad i settlements med sin runda, för läsningens prov. */
export function avraknad(admin: Databaspool, rad: { bord: string; spelare: string; insats: number; ater: number; vid: Date; rundaId?: string }): Promise<string>;
/** Ett extra Scoutkonto. Fixturen har bara en admin. */
export function scoutkonto(admin: Databaspool, roll: 'admin' | 'chief' | 'developer', status?: 'active' | 'blocked'): Promise<string>;
export function lasbevis(tx: Tx, omfang: Lasomfang, ratt: string): Lasbevis;
```

Två bord för samma spelare finns redan i fixturen: `ID.bord.oppet` och `ID.bord.pausat`. Nyckeln mot `rounds` prövas vid commit, så ett prov som förbrukar, debiterar eller avräknar lägger först in rundan med `laggInRunda`.

## 8. Delarna

Byggs samtidigt efter förberedelsen. Ingen fil skrivs av två delar, och ingen del rör `granser.json`, `verktyg/`, `package-lock.json`, `grund/databas/roller/` eller `prov/hjalp.ts`.

| Del | Skriver | Beror på |
|---|---|---|
| **planbok** | `index.ts`, `planbok.ts`, `avrakning.ts`, `spelare.ts`; `prov/{planbok,nekat,avrakning}.test.ts` | Förberedelsen |
| **spelarkonto** | `schema/010-skapa-spelare.sql`, `schema/011-spelarens-status.sql`, `konto.ts`; `prov/{konto,roller}.test.ts` | Förberedelsen |
| **lasning** | `rapport.ts`, `historik.ts`, `ekonomi.ts`, `listor.ts`; `prov/{historik,ekonomi,listor,rapport-nekas}.test.ts` | Förberedelsen. Lägger in egna rader med `avraknad` |
| **kontroll** | `bocker.ts`; `prov/{bocker,samtidigt,sparrar}.test.ts` | Förberedelsen för `bocker.ts`, `sparrar` och de fyra avsiktliga felen. `planbok` för den hela rundan och `samtidigt`, `spelarkonto` för blockeringen |

- `planbok` och `spelarkonto` granskas av någon annan än den som skrev dem.
- Är en fil som `kontroll` väntar på inte klar skrivs provet ändå, och kvittot säger vilka prov som inte är körda. Hopsättningen kör dem.
- `roller.test.ts` provar insats och rörelse som `spelserver` med direkt SQL, så att `spelarkonto` inte väntar på `planbok`.
- **Hopsättningen** kör `npm run kontroll` och `npm run bygg`, söker efter `Inte byggt`, kontrollerar att varje dörr stämmer med avsnitt 3 och skriver varje ändrad rad i de delade filerna ordagrant i kvittot.

## 9. Risker och det som lämnas

### Risker

Påverkan och sannolikhet är skattningar, 1–5.

| # | Risk | Påverkan | Sannolikhet | Motmedel |
|---|---|---:|---:|---|
| 1 | Ett nej som hittas av databasen i stället för av koden förgiftar transaktionen. Koordinatorn kan då inte skriva sitt kvitto efter ett nekat köp | 5 | 3 | Regeln står i avsnitt 3. Varje nekat fall kör en fråga till i samma transaktion efter nejet |
| 2 | Spelbordet känner inte igen felen. `bord/coordinator.mjs:881-882` skiljer på `WalletDenied`, `TableError` och allt annat | 5 | 3 | Klasserna finns bara här. Steg 6 har ett prov per väg (N15) |
| 3 | Ett ställe räknar i marker och ger fel med faktor hundra | 5 | 3 | `belopp.ts` nekar bråk, och `kontrolleraBocker` körs i slutet av varje spelprov i steg 6 och 7 |
| 4 | Databasfunktionerna är webbens enda väg till pengar och kör med ägarens rätt | 5 | 2 | Inget beloppsargument, prov med varje roll, samtidiga omförsök, låst `search_path` |
| 5 | Rapporten räknar rader i stället för rundor, och bolagets siffror blir för höga | 4 | 2 | Eget prov med två spelare i samma runda |
| 6 | Steg 4 väljer ett annat namn än `egna_pengar.lasa`. Då får ingen spelare läsa sitt saldo | 4 | 2 | Namnet står här och i kvittot till ledaren. Steg 4:s prov av `egetBevis` läser `spelarkonto` när båda är inne |
| 7 | Steg 4 och 5 ändrar samma delade filer samtidigt: `granser.json`, `package-lock.json`, `matris.ts` | 2 | 4 | Små rader under egna rubriker. Den som går in sist tar `main` och kör `npm install` |

Aktörens id kommer från webben. Databasfunktionerna skyddar mot en återkallad roll och mot fel i ytan, inte mot en helt övertagen webbapp; den kan redan skriva i `identity`.

### Det andra steg måste veta

| Steg | Vad |
|---|---|
| 4 | `egetBevis` utfärdar `egna_pengar.lasa` med omfånget `spelare`. Journalens lista tar in `player.created`, `player.blocked`, `player.unblocked` och `player.closed`, med slaget `player`. Spelarlistan och pengajournalen är redan gjorda. Registreringen är `skapaSpelare` och sedan en session, i samma transaktion |
| 5 | Spelets valuta står i `publish.games.currency`. Fältet `store` på fixturens stillbilder är steg 5:s sak |
| 6 | Byt utbetalning och journalrad i `settle` mot `avrakna`. Skriv raden i `rounds` före commit. Skicka `rundaId`. Använd `taSpelarlas` i stället för egen SQL. Minneslagret räknar i ören och kör samma nekade fall |
| 6 | Speltypen importerar `./regler`, aldrig huvuddörren |
| 7 | Kvarvarande rader i `dorrar` gäller filer som kommer i steg 4 till 6. Provet i `granser.test.ts` har dem skrivna för hand, så en ändring görs på båda ställena |
| Etapp 5 | `netto` har olika tecken för spelaren och för bolaget. `vunna` och `forlorade` är antal |

### Lämnas

| Vad | Till |
|---|---|
| Bordets och bolagets lås i stället för det globala. Plånbokens radlås är redan de rätta | Steg 8 |
| Hela ören som egen PR i steg 8 | Stryks: beloppen är hela ören från början |
| Radering av en person | Etapp 6 |
| Sidorna för chef, bolag och spelare, och valutans format | Etapp 5 |
| Driftkontrollen som kör `kontrolleraBocker` mot den riktiga databasen | Etapp 7 |
| Dagssummor för rapporterna. Byggs när en månadsrapport tar över en sekund | Senare |
| Bolagets egen rätt att blockera sina spelare. I dag får bara Scout | Inget beslut finns |
| En gräns för hur ofta en spelare fyller på | Ledaren har behållit dagens regel |

**Ägarens önskemål om en enklare koppling mellan bakgrund, rum och bolag** löses inte här. Den bor i publiceringen: en scen tilldelas ett bolag och ett spel pekar på en scenversion (steg 5), och ytorna i etapp 5 visar det som ett enda val. Plånboken känner bara till bord, spel och bolag som id:n. Den får inget fält för scen, bakgrund eller rum, så att den kopplingen aldrig finns på två ställen.
