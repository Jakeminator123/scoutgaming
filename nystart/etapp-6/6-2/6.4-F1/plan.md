# 6.4-F1: databasfil 061, beställningen

**Slutsats:** omkring 750 rader med prov (skattat), i två delar. Bara kontraktet: tabeller, spärrar, rättigheter och prov. Inget nytt beroende, ingen ny låsklass, inget som syns på en sida.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `grund/databas/schema/061-bestallning.sql` | Tabellen nedan | 130 | A |
| `grund/databas/roller/03-rattigheter.sql`, `roller/matris.ts` | Rättigheterna i avsnitt 3. Nya rader under rubriken *Etapp 6: beställningen (061)* | 80 | A |
| `grund/databas/schemakrav.ts` | Summan för 61, sist i `SUMMOR` | 3 | A |
| `grund/databas/LAS-MIG.md` | Raden 061 i nummertabellen, och reglerna nedan i korthet | 12 | A |
| `granser.json` | Två rader, avsnitt 5 | 2 | A |
| `grund/databas/prov/schema-baslinje.test.ts`, `schema-studio.test.ts` | Listorna och köpprovet som 061 ändrar | 35 | A |
| `grund/databas/prov/schema-bestallning.test.ts` (ny) | Spärrarna, i PGlite | 220 | B |
| `grund/databas/prov/roller-bestallning.test.ts` (ny) | Rollerna och två anslutningar, i riktig PostgreSQL | 230 | B |
| `grund/databas/prov/hjalp-bestallning.ts` (ny), `hjalp-las.ts` | Rader till proven. `vantarPaRad`: någon väntar på ett radlås eller en transaktion | 60 | B |

**Det `061` gör.** Namnen är fasta: del B skriver mot dem.

| Tabell | Ändring | Spärr (regelns namn) |
|---|---|---|
| `studio.orders` (ny) | `id` uuid, `number` bigint som databasen räknar, `request_key` uuid, `dealer_id`, `person_id` null, `method` text (samma form som `jobs.kind`), `recipe` jsonb, `note` null (1 till 500 tecken), `plan_hash` (64 hextecken), `created_by`, `created_at` | `orders_number_key`, `orders_request_key` (UNIQUE). `orders_recipe_check`: ett objekt på högst 16 384 tecken. `append_only`: bara `note` får ändras, så att raderingen kan tömma den. Tömning av tabellen nekas |
| `studio.jobs` | `order_id`, `person_id`, `target_key`, alla null. `target_key` är 1 till 200 tecken ur `A-Z a-z 0-9 . _ : / -` | `jobs_active_target`: UNIQUE (`kind`, `target_key`) där `status` är `queued` eller `running` |
| `studio.job_workdirs` (ny) | `job_id`, `worker_id` (samma form som i `jobs`), `opened_at`, `cleared_at` null | Primärnyckel (`job_id`, `worker_id`). `job_workdirs_cleared_after_opened` |
| `studio.film_clips` | `order_id` null | Fast som resten av raden, genom `append_only` som redan finns |
| `studio.purchases` | `dealer_id` NOT NULL. `person_id` får vara tom. `provider_erased_at` och `provider_erasure` (jsonb, objekt på högst 16 384 tecken), båda null | `purchase_person_follows_dealer`: köpets person är dealerns, också när den saknas. `purchases_erasure_whole`: båda eller ingen. `purchases_erasure_after_finish`: bara på ett avslutat köp. `purchase_erasure_is_final`: skrivs en gång (`ops.set_once`) |
| `studio.purchase_limits` | `approver_id` NOT NULL till `identity.accounts` | `purchase_limit_revision`: en ändring höjer `revision` med exakt ett och ändrar taken eller kontot |

**Avgöranden**

1. **Filen faller om `purchases` eller `purchase_limits` har en rad.** Först i filen står en kontroll med vanlig `RAISE EXCEPTION` (P0001), för bara då visar installationen texten. Den säger vilken tabell det är, aldrig vad raden innehåller.
2. **Ingen roll får ändra taket, men studion kan låsa raden.** `FOR UPDATE` kräver UPDATE på minst en kolumn, så studion får `UPDATE (revision)`. `purchase_limit_revision` nekar ändå varje ändring som bara rör `revision`. Så stämmer både förplanens rättighet och kravet att bara ett kommando ändrar. Spärren frågar inte efter roll och gäller även kommandot.
3. **`purchase_person_follows_dealer` läser dealerns rad med `FOR SHARE`.** Annars kan en dealer få sin person (6.3-F1) samtidigt som ett köp utan person sparas. Triggern körs vid INSERT och vid UPDATE av `dealer_id` och `person_id`. Dealerworkern skriver ingen av dem och behöver ingen ny rätt.
4. **En återtagen mapp öppnas igen** med `ON CONFLICT (job_id, worker_id) DO UPDATE SET cleared_at = NULL`. Därför skrivs `cleared_at` inte en gång för alla, och `opened_at` är första gången.
5. **Beställningens nummer kan ha luckor.** En krock på `request_key` förbrukar ett nummer.
6. **`method` har ingen lista i databasen.** Ett nytt sätt är en rad i koden, som för `jobs.kind`.
7. **Index:** `orders` på `dealer_id` och `person_id`, `jobs` på `order_id` och `person_id`, `film_clips` på `order_id`, `purchases` på `dealer_id`. Utan index, med skäl i `UTAN_INDEX`: `orders_created_by_fkey` och `purchase_limits_approver_id_fkey`.

**Lämnas:** all kod som använder tabellerna (6.4-F2). Köpspärren, *dagens tak* och att rätt konto godkänner (6.4-F5). *Personen följer dealern* och *bara aktiv person* på `orders` och `jobs`, vyerna, `erase_person` och rätten att fylla en tom `person_id` (6.3-F1). Kommandot som skriver taket (6.4-F5).

## 2. Det ägaren kan se

Ingen sida ändras. Proven visar det, från repots rot:

```
node prov/databas/kor.ts grund/databas
```

Det syns första gången när studion köar ett jobb (6.3-2 och framåt).

## 3. Dörrar

Ingen ny funktion. `MATRIS` och `SUMMOR` i `@scout/grund-databas` får nya rader med samma typer. Kontraktet är raderna, som 6.4-F2 läser så här (typerna skrivs där, i `grund/jobb/typer.ts`):

```ts
type Bestallningsrad = { id: string; number: number; request_key: string; dealer_id: string; person_id: string | null;
  method: string; recipe: Record<string, unknown>; note: string | null; plan_hash: string; created_by: string; created_at: Date };
type Jobbtillagg = { order_id: string | null; person_id: string | null; target_key: string | null };
type Arbetsmapp = { job_id: string; worker_id: string; opened_at: Date; cleared_at: Date | null };
```

| Tabell | `studio` | `dealerworker` | `webb`, `spelserver`, `lasning` |
|---|---|---|---|
| `orders` | SELECT, INSERT | SELECT | ingen |
| `job_workdirs` | SELECT | SELECT, INSERT, UPDATE (`cleared_at`) | ingen |
| `jobs`, nya kolumner | SELECT, INSERT (har redan hela tabellen) | SELECT, ingen UPDATE | ingen |
| `film_clips` | som i dag, och `order_id` vid INSERT | **ny:** INSERT på allt utom `rights`, `remarks`, `review`, `reviewed_by`, `reviewed_at` | `webb` som i dag, utan `order_id` |
| `purchases` | SELECT, INSERT, **ny:** UPDATE (`provider_erased_at`, `provider_erasure`) | som i dag, **ny:** UPDATE på samma två | ingen |
| `purchase_limits` | **smalnar** från SELECT, INSERT, UPDATE till SELECT, UPDATE (`revision`) | SELECT | ingen |

## 4. Prov

Inga fall flyttas ur de gamla repona: tabellerna finns inte där. Omkring 20 är nya.

| Prov | Var | Faller när |
|---|---|---|
| Två jobb med samma typ och mål: nekas när det första är köat och när det pågår. Går in när det är klart, avbrutet eller misslyckat, med annan typ, och utan mål | schema | Samma mål körs två gånger, eller spärras för alltid |
| Samma `request_key` igen nekas utan `ON CONFLICT`. Med den blir det ingen ny rad, och frågan ger den första. Numren är olika | schema | Två klick blir två beställningar |
| `recipe` på exakt 16 384 tecken går, ett till nekas. En lista nekas. `note` på 501 tecken nekas | schema | Gränsen flyttas |
| En beställning är fast: `recipe` nekas, `note` går att tömma, DELETE nekas | schema | Raderingen inte kan tömma, eller någon ändrar i efterhand |
| Köp utan person: går för en dealer utan person, nekas för en med. Fel person nekas, rätt person går. Köp utan dealer nekas | schema | Köpet inte hittas av raderingen |
| Bevis för radering: bara ihop, bara på ett avslutat köp, bara en gång | schema | Beviset går att byta eller skriva för tidigt |
| Taket: utan konto nekas. Bara `revision` ändrad nekas. Nytt tak utan höjd `revision` nekas, med går | schema | Taket ändras utan spår |
| `job_workdirs`: samma jobb och arbetare är en rad, två arbetare är två. Öppnas igen efter tömning. Tömd före öppnad nekas | schema | Raderingen missar en dator |
| `061` mot filerna före den: ett gammalt jobb är kvar med tomma fält. Med en rad i `purchases`, och för sig i `purchase_limits`, faller filen med tabellens namn, och inget är sparat | schema | Filen gissar ett värde |
| Per roll, med riktiga rader: studion beställer, köar, köper och låser taket. Dealerworkern lägger till ett klipp med `order_id` som väntar på granskning, och öppnar och tömmer en mapp | roller | En spärr läser något som rollen inte når |
| Per roll, nekat med `42501`: dealerworkern beställer, byter mål, granskar ett klipp. Studion skriver en mapp. `webb` och `spelserver` läser någon av tabellerna, och `webb` läser klippets `order_id` | roller | En rättighet är för vid, också om SQL-filen och matrisen ändras ihop |
| **Ingen roll ändrar `purchase_limits`:** INSERT, DELETE och UPDATE av tak, konto och `revision` för alla fem rollerna | roller | Studion kan höja taket |
| Två anslutningar, **åt båda hållen**: samma `request_key` och samma mål, där den första sparar och där den ångrar. Målet också när det första jobbet blir klart medan det andra väntar | roller | Två flikar ger två jobb, eller ett fel som inte behövs |
| Två anslutningar, åt båda hållen: köp utan person mot att dealern får sin person (`admin` skriver den). Studions lås på taket mot kommandots ändring | roller | Köpet sparas utan person, eller mot ett gammalt tak |

Matrisprovet i `roller-nekas.test.ts` tar själv med de nya kolumnerna. De riktiga skrivningarna läggs i den nya filen och inte där, för spelbordets led ändrar i den.

**Ändras:** `schema-baslinje` (`FASTA` får `studio.orders: ['note']` med en rad i `fyllResten`, och två rader i `UTAN_INDEX`). `schema-studio` (*samma steg köps en gång* får en dealer med just den personen). Inget krav tas bort. Raderna skrivs ordagrant i kvittot.

## 5. Beroenden och `granser.json`

Inget nytt beroende. Två rader efter `studio.purchase_limits`: `studio.orders` och `studio.job_workdirs`, ägare `grund/jobb`, inga läsare.

**Till ledaren**

- **`061` ska köras i molnet före nästa utrullning av spelservern** från en commit som har den. `verktyg/utrullning.ts` nekar när en databasfil inte är körd (läst). Körningen kräver ägarens ja.
- **Till 6.3-F1 och 6.3-F3:** får en dealer sin person efter ett köp står köpet kvar utan person. Raderingen måste därför hitta köp genom dealern, inte bara genom `purchases.person_id`.
- **Till 6.4-F2:** samma `request_key` med ett annat innehåll ger den gamla beställningen. Koden jämför `plan_hash` och kontot och säger ifrån om de skiljer sig.
- **Till 6.4-F5:** studion får inte ändra `purchases.state`. *Det skickades aldrig* kräver ett jobb hos dealerworkern eller en ny rättighet.
- **Delade filer:** `granser.json`, `03-rattigheter.sql`, `matris.ts` och `schemakrav.ts`. I de två rollfilerna ändras raderna för `purchase_limits` på plats. I `matris.ts` ändras också `purchases` och `film_clips` på plats, eftersom en tabell har en nyckel.
- Vad filen ändrar, i en mening per tabell, skrivs i kvittot för ägarens ja.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| A: `databasfilen` | `061`, rollfilerna, `schemakrav.ts`, `LAS-MIG.md`, `granser.json`, `schema-baslinje` och `schema-studio` | Inget. Skriver **`061` först av allt**, sedan rättigheterna och summan |
| B: `proven` | De två nya provfilerna, `hjalp-bestallning.ts` och `hjalp-las.ts` | Skriver mot tabellerna ovan. Läser `061` när A har skrivit den, och kör proven då |
