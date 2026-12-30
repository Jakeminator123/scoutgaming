# 6.3-F1: databasfilen person (062)

**Slutsats:** omkring 1 350 rader med prov (skattat; förplanen sade 1 100), i tre delar. En databasfil, inget nytt beroende, två nya låsklasser. Filen körs i molnet först efter ägarens ja.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `grund/databas/schema/062-person.sql` (ny) | Allt i avsnitt 3 | 430 | A |
| `roller/03-rattigheter.sql`, `roller/matris.ts` | Rättigheterna, `erase_person` i `FUNKTIONER` och `MED_AGARENS_RATT` | 45 | A |
| `schemakrav.ts`, `LAS-MIG.md`, `granser.json` | Summan, nummerraden, reglerna, tabellernas ägare | 40 | A |
| `grund/jobb/bestall.ts`, `LAS-MIG.md`, `prov/koa.test.ts` | `order_person_follows_dealer: 'fel_person'` i `NEJ`. Kommentaren och raden som säger att det inte prövas rättas | 25 | B |
| Prov i `grund/databas/prov` | Avsnitt 4 | 810 | B, C |

**Avgöranden**

1. **Två lås i databasen, inte bara i koden.** Klass 10 är en person, klass 11 en dealer, med `hashtext(id::text)`. Spärrarna tar dem delat, och en ändring av `persons.status` eller `dealers.person_id` tar dem ensamt i sin egen spärr. Dealerworkern får inte låsa raderna, så radlås går inte. `taPersonlas` (F3) och `taDealerlas` tar samma nycklar tidigare. Spärrarna nekar en ögonblicksbild, som i `003`.
2. **Spärren *bara aktiv person*** gäller nya rader i `upload_permits`, `assets`, `person_inputs`, `person_consents`, `dealers`, `motions`, `jobs`, `purchases`, `orders`, `dealer_versions`, `motion_bakes`, `film_clips`, och när `person_id` fylls. Undantag: jobbet `radera-person`, och en fil som är begärd bort från början (gravstenen i `grund/filer`).
3. **Personens filer.** En privat fil som en dealers rad pekar på har dealerns person. Undantag: en fil som också hör till en rörelse utan dealer, alltså rörelsepaketets. Den delas av alla, spärras inte och finns inte i vyn.
4. **`dealer_files` har aldrig bord, stol, sko, slask, bakgrund, rigg eller paketets rörelser.** `person_files` har aldrig en fil med en *annan* persons märke. Det är så en fil som andras låsta scener och spel behöver blir kvar. **Personens egna filer är med också när en låst scen eller ett utlagt spel pekar på dem:** raderingen går före (datamodellens fråga 3), och spelen pausas först.
5. **`erase_person` tar aldrig bort en fil eller en rad**, utom spelens gamla adresser. Den pausar, räknar vad som är kvar, och tömmer namnen först när inget är kvar.
6. **Den räknar mer än förplanen:** också tillstånd som gäller eller saknar registerrad, andra jobb som är köade eller pågår, och mappar som inte är tömda. Steget går inte att ångra, så databasen litar inte på att arbetaren väntade. Ett misslyckat köp utan nummer hos leverantören räknas inte.
7. **Spelens namn i journalen.** `game.created`, `game.renamed`, `game.address` och `game.removed` bär namn och adress (läst). Utan åtgärd finns personens namn kvar för alltid. Journalens spärr byts så att just `namn` och `adress` får tas bort ur detaljerna, och inget annat. Ingen roll har UPDATE där, så bara `erase_person` når det. Förplanen såg inte luckan.
8. **Bolagens spel** byts bara om id:t står i jobbets `payload.spel` *och* spelet visar eller har visat personens dealer. Ett annat id ändrar inget.
9. **`persons.erased_at` går inte längre att skriva för studion.** Då kan bara `erase_person` sätta `erased`.
10. **Ett anrop till efter att allt är klart svarar klart** och ändrar inget, så att ett svar som försvann på vägen går att fråga om.

**Lämnas**

| Vad | Till |
|---|---|
| Koden: `korRadering`, `borjaRadera`, `knytPerson`, `kravPerson`, `taPersonlas` | 6.3-F3 |
| Begära bort filerna, vänta, leverantörerna, den publika adressen | 6.3-2 |
| Klippkort, klippval och `motion_schedule_items.description` | 6.2-F1, som ersätter `erase_person` |
| Ankarbilder, tagningar, dockbyggen i vyn och listan | 6.8-F1, 6.5-F3, 6.7-F2 |

## 2. Det ägaren kan se

Inget på skärmen. `node prov/databas/kor.ts grund/databas` på den egna datorn raderar en påhittad person och visar att grannen är kvar. Det syns först i 6.3-2.

## 3. Dörrar

Ingen ny TypeScript-dörr. Kontraktet är databasens, och F3 skriver sina typer efter det:

```sql
studio.erase_person(target_person uuid, erasure_job uuid) RETURNS TABLE (
  done boolean, files_left integer, permits_left integer, purchases_left integer, jobs_left integer, workdirs_left integer)
studio.dealer_files (dealer_id, asset_id, part)              -- också borttagna filer: deleted_at läses i studio.assets
studio.person_files (person_id, person_status, asset_id)     -- märkta filer, underlag, samtyckets dokument och dealrarnas filer
studio.dealer_version_checks (dealer_id, version, part, checked_by, checked_at)   -- fast rad, en per del
studio.motions.dealer_id            -- null: paketets rörelse
studio.person_consents.text_version, how                     -- NOT NULL med formkrav. Filen faller om tabellen har rader
```

```ts
type Raderingsrad = { done: boolean; files_left: number; permits_left: number; purchases_left: number; jobs_left: number; workdirs_left: number };
```

| Regel (23514) | Nekar |
|---|---|
| `only_active_person` | En ny rad om en person som raderas eller är raderad |
| `order_person_follows_dealer`, `file_person_follows_dealer` | Fel eller glömd person på beställningen, eller på dealerns privata fil |
| `dealer_person_is_final`, `asset_person_is_final` | Att byta eller tömma en person. Bara ett tomt värde går att fylla |
| `append_only` på `film_dealer_clips` och `journal` | Allt utom att `description` töms, och att `namn` och `adress` tas bort |
| `erase_person_not_erasing`, `erase_person_job` | Personen raderas inte, eller jobbet är inte ett pågående `radera-person` för just den personen |

**`erase_person`, varje gång:** pröva personen och jobbet → bolagens lås i id-ordning (klass 1), personens (10), dealrarnas (11) → läs spelen igen, och kasta `40001` om ett nytt bolag har kommit till (jobbet tar om) → pröva igen under låsen → pausa spelen vars version visar dealern (`erasure`, revision + 1; också ett utkast som har en version) → räkna. Är inget kvar: dra tillbaka samtycket, nytt namn och slumpad adress på Scouts spel och de kryssade, ta bort gamla adresser och journalens namn, neutrala `label`, tomma utkast, anmärkningar, `note` och beskrivningar, `retired` på dealern och scenerna, raden `person.erased` med kontot som startade jobbet, `erased`. Ett spel *visar* dealern genom docka, filmdealer eller en stillbild i `person_files`.

**Rättigheter:** `erase_person` bara `dealerworker`. Vyerna SELECT för `studio` och `dealerworker`. `dealer_version_checks` SELECT och INSERT för `studio`. `person_inputs` INSERT utan `selected` för `dealerworker`. `dealers.person_id` och `assets.person_id` UPDATE för `studio`. `webb`, `spelserver` och `lasning` får inget.

## 4. Prov

**Skrivs om:** 3 av 8 fall ur casino `lagret/tester/radera-person.test.ts`: allt om personen försvinner, grannen och kostnaderna är kvar, en ändrad plan tar ingenting. Resten gäller filer på disk.

| Provfil | Nya fall | Antal | Del |
|---|---|---:|---|
| `schema-person.test.ts` (PGlite) | Varje spärr åt båda hållen och för varje tabell, undantagen, vyernas delar, det delade som inte är med, fasta fält, filen faller på gamla samtycken | 14 | B |
| `roller-person.test.ts` (PostgreSQL) | Varje roll som inte får köra `erase_person` nekas (42501), också `studio` med ett eget jobb. Studion kan inte sätta `erased`. Rättigheterna ovan. En ny fil mot starten av raderingen, åt båda hållen | 7 | B |
| `koa.test.ts` i `grund/jobb` | Fel och glömd person ger `fel_person`, och inget sparas | 1 | B |
| `radera-person.test.ts` (PostgreSQL) | Hela raderingen i två anrop. **Kvar:** grannens rader, filer, spel och namn, paketets rörelse, bordet, bakgrunden, ett annat bolags spel som inte kryssades, ett kryssat id som inte visar dealern, köpens belopp. Varje sort som är kvar stoppar tömningen. Fel jobb, fel person och aktiv person nekas | 12 | C |
| `radera-person-samtidigt.test.ts` | Två anrop samtidigt ger en tömning och en journalrad. Avbruten anslutning mitt i: inget ändrat, och nästa anrop blir klart. Mot *Lägg ut*s lås åt båda hållen. Ett nytt bolag under väntan ger `40001` | 5 | C |
| `raderingslista.test.ts` med `raderingslista.ts` | Varje kolumn i katalogen som pekar på en person, dealer eller fil har en rad med ett sätt. Rader med sättet *vyn* finns i vyns beroenden. Namnet söks i alla text- och jsonb-kolumner i alla scheman, med ett Scoutspel som döptes efter scenen, bytte adress och skrevs i journalen. Databasen byggd i mergeordning (062 sist) har samma funktioner och vyer som en ny | 5 | C |

Varje spärr och varje räkning tas bort en i taget för hand, och minst ett prov ska falla. Befintliga prov som lägger in samtycken eller beställningar utan rätt person får rätt data, aldrig en svagare fråga. Kommandon enligt ledarens avgörande om last.

## 5. Beroenden och `granser.json`

Inget nytt beroende. Tre rader under `tabeller`: `studio.dealer_files` och `studio.person_files` ägs av `grund/filer` (läsare: `innehall/dockor` respektive `innehall/personer`), `studio.dealer_version_checks` av `innehall/dockor`.

**Till ledaren**

1. **Klass 10 och 11** är tagna här (avgörande 5 i dorrar-6). `taDealerlas` i 5.1 PR 5a ska ta `pg_advisory_xact_lock(11, hashtext(id))`, med id:t i gemener.
2. **`grund/bolag/journal.ts`:** formkravet för `person.erased` ligger utanför leveransens mappar. Funktionen skriver detaljen `{"jobbId": …}`, slaget `person` och inget bolag. Rad: `'person.erased': scouts('jobbId')`, och en rad i `NYA` i provet.
3. **Journalens spärr släpper namn och adress** (avgörande 7). Båda granskarna bör pröva den. Alternativet är att namnet blir kvar i journalen.
4. **6.3-F3:** `borjaRadera` lägger de kryssade spelen i `payload.spel`. `40001` ska tas om, inte fälla jobbet.
5. **En scen av slaget stillbild har ingen dealer.** Är dess bild publik hittas den bara om samma fil också står i en scen med dealern. 6.1-2 bör inte göra en sådan scen av en person.
6. **`motion_schedules.label`** är fast och töms inte. *Lägg ut* ska ge schemat ett neutralt namn, aldrig scenens.
7. **062 går in efter 063 och 066.** En ny databas kör den före dem. Den beror inte på dem, och provet av mergeordningen visar det.

## 6. Delarna

| Del | Skriver bara i | Väntar på |
|---|---|---|
| A `databasfilen` | `schema/062-person.sql`, `roller/`, `schemakrav.ts`, `grund/databas/LAS-MIG.md`, `granser.json` | Inget. Skriver **tabeller, vyer, spärrar och rättigheter först av allt**, sedan `erase_person`. Summan sist |
| B `sparrarnas-prov` | `prov/schema-person.test.ts`, `prov/roller-person.test.ts`, alla befintliga filer i `grund/databas/prov`, `grund/jobb`, `grund/filer/prov` | A:s spärrar. Läser C:s `prov/hjalp-person.ts` |
| C `raderingens-prov` | `prov/hjalp-person.ts`, `prov/raderingslista.ts`, `prov/raderingslista.test.ts`, `prov/radera-person*.test.ts` | Skriver **`hjalp-person.ts` först av allt**. A:s `erase_person` |

Hittar B eller C ett fel i SQL-filen rättar A det. Går leveransen över 1 500 rader flyttas `dealer_version_checks` till 6.3-4, som är den första som använder den.

## 7. Efter granskningen

Det här gäller före avsnitt 1 och 3 där de säger olika.

| Ny regel (23514) | Nekar |
|---|---|
| `file_has_one_person` | Att en fil hör till två personer, också en publik, och att en fil i paketets rörelser hör till någon |
| `motion_copy_follows_dealer` | En bakning, ett klipp eller en rörelse som är gjord ur en annan persons rörelse, och en kopia av en dealers rörelse utan egen dealer |
| `erased_is_final` | Att skriva i det som raderingen har tömt |

- **Knytningen är hel vid commit.** En märkt fil och dess dealer får sin person i samma transaktion, i valfri ordning.
- **En scen som har bytt till en annan persons dealer** byter bara namn. Utkastet och läget är orört.
- **Ny kolumn:** `studio.scenes.erased_at`. En tömd scen är fast.
- `only_active_person` vaktar också `scene_versions`.
- Lås i klass 9 (en fil, från `060`) tas nu också av den som knyter en fil till en dealer eller en person.
