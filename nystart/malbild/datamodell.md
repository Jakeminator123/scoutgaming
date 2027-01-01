# Datamodell för den nya databasen

**Slutsats.** Den nya databasen får 47 tabeller i fem scheman, mot dagens 83 i tre. 44 av dem beskrivs här, och tre till står i det andra tillägget nedan. Skyddet för pengar flyttas in i sak: samma transaktion, samma unika nyckel, samma spärr mot att spela för reserverade pengar. Tre saker blir enklare än i dag:

- Låset som gör att alla bord i hela systemet väntar på varandra försvinner. Låsen gäller i stället bolag, bord och spelare.
- Ett spel publiceras som en rad som aldrig ändras. Bordet pekar på raden, och databasen vägrar byta den mitt i en runda.
- Chefens ekonomi läses ur en egen avräkningstabell i stället för ur JSON-text i spelets journal.

Underlaget är scoutgaming på commit `09a3002b`, games och casino. Allt är läst, inget är kört. Jag har inte läst någon databas i molnet. **Bedömning** markerar mina egna val, **skattning** omätbara tal. Sökvägar utan annat repo gäller scoutgaming.

`bord/` är kort för `services/game/games/blackjack/table/`.

**Tillägg från ledaren, 29 december kväll.** Ägaren har svarat ja på fråga 1 i avsnitt 6: Scouts spelare får spela vid andra bolags bord. [MALBILD.md](../MALBILD.md) avsnitt 7 gäller före den här filen, och fyra ställen här ändras:

- `table_members` och `settlements` får spelarens bolag och spelets bolag i var sin kolumn, utan krav på att de är lika. Varje kolumn har sin egen främmande nyckel, mot `players` och mot `tables` eller `games`. Kolumnnamnen bestäms när grundschemat skrivs.
- Databasen nekar inte längre en spelare vid ett annat bolags bord. Spelservern prövar tillträdet: spelarens bolag är spelets bolag eller Scout, båda bolagen är aktiva och spelet går i spelarens valuta. Det nya provet i avsnitt 3 blir därför ett prov av spelservern: Scouts spelare släpps in, ett annat bolags spelare får nej.
- Låsordningens steg 1 gäller båda bolagen när de är olika: delat lås på vart och ett, sorterade på id.
- Chefens och bolagets rapport räknas på spelets bolag.
- Efter flyttlistan: spelarens språk (`locale`) flyttas från `players` till `accounts`, bredvid visningsnamnet. Webben äger kontot och får skriva där, men inte i plånbokens tabell. Saldot läses som förut ur `grund/planbok`.

**Andra tillägget, 29 december: så blev grundschemat.** Det här skiljer schemat i `grund/databas/schema/` från tabellerna nedan. Fler ändringar står i [MALBILD.md](../MALBILD.md) avsnitt 7.

- **Tre tabeller till:** `studio.motion_bakes`, `publish.game_addresses` och, i etapp 4 steg 5, `studio.upload_permits`. Steg 1 har 49 tabeller, eftersom utkorgens tre finns kvar till steg 8.
- **`studio.motion_bakes`:** en rad per docka, bakning och rörelse, och `scene_versions` pekar på bakningens version. En ny rad nekas i en bakning som en scenversion redan pekar på (databasfil `003`, regeln `scene_locks_bake`). Fler bakade rörelser ger en ny version av bakningen och en ny scenversion.
- **Spelets adresser** står i `publish.game_addresses`, en rad per namn och bolag. `state` är `current` eller `previous`, och ett spel har högst en `current`. Kolumnen `games.address` utgår.
- **Bordets adress når aldrig spelservern.** Webben slår upp den och ansluter med bordets id.
- **Spelets valuta** är den nya kolumnen `games.currency`. Den ändras aldrig.
- **Vyn `studio.scene_files`** är webbens enda väg till filerna: de som en låst scenversion använder, aldrig personens underlag eller den tunga dockan.
- **`studio.assets`:** `store` är `repo`, `blob` (privat) eller `public`. `kind` är `personer`, `dockor`, `rorelser`, `rigg`, `bord`, `bakgrunder`, `scener` eller `filmklipp`.
- **`game_versions`:** varje belopp är hela kronor, alltså delbart med 100, och ingen marker är mindre än minsta insatsen.
- **`play.tables`:** databasen skapar raden när spelet får sin första version (`040` i steg 6), och ingen tjänst får göra det. `state` är JSON-värdet `null` tills någon öppnar bordet.
- **Fem databasfunktioner kör med ägarens rätt,** inte tre som i avsnitt 4: skapa spelare, spelarens status, bordets rad, radering av en person och äldre spelversioner i bruk. Den sista kommer i etapp 6, körs av studion och svarar bara med spel och version. En sjätte skapar det första Scout-kontot och körs bara av installationen, som `migrator`.

## 1. Tabellerna

**Slutsats.** Schemat följer ägaren: `identity` (konton och bolag), `play` (pengar och bord), `publish` (spel), `studio` (innehåll) och `ops` (schemats version). Motorn skriver pengar och bord, webben skriver konton, bolag och spel, och workern skriver studions resultat.

Läsregler för tabellerna nedan:

- `id` är `uuid PRIMARY KEY DEFAULT gen_random_uuid()` där inget annat står. Kolumner är `NOT NULL` om de inte är märkta `null`.
- Kolumner som slutar på `_at` är `timestamptz`. Kolumner som slutar på `_minor` är `bigint` i hela ören eller cent. Dagens plånbok räknar redan i hela cent (`bord/postgres-wallet.mjs:7-14`) men lagrar decimaltal.
- `→` betyder främmande nyckel. `revision` är `bigint`, börjar på 1 och höjs vid varje ändring; den bär kontrollen av förväntad version.
- "Fast" betyder att raden aldrig ändras: en trigger nekar UPDATE och DELETE, och tjänsterna saknar rätten.
- `environment_id` och `workspace_id` finns inte. En databas hör till en miljö.

### 1.1 Konton och sessioner (`identity`)

| Tabell | Kolumner | Nycklar, index och spärrar | Till för |
|---|---|---|---|
| `accounts` | `id`, `role text`, `display_name text`, `status text`, `password_salt text null`, `password_hash text null`, `epoch bigint`, `last_seen_at null`, `created_at`, `closed_at null` | `role` är admin, chief, developer, operator eller player. `status` är active, blocked eller closed. Trigger höjer `epoch` när roll, lösenord eller status ändras. Stängt öppnas aldrig. En spelares status ändras bara via `players`. | Ett konto per person. I första versionen delas bara admin, operator och player ut; admin har båda vyerna. |
| `account_logins` | `name_key text`, `account_id`, `kind text` | PK `name_key` (gemener). `account_id` → `accounts`. `kind` är name eller email. | Namn och e-post är unika över alla kontotyper, i databasen. I dag kontrolleras det bara i kod (`packages/studio-access/server/account-credentials.mjs:8-28`). |
| `account_tokens` | `digest text`, `account_id`, `kind text`, `expires_at`, `created_by uuid` | PK `digest`. UNIQUE `account_id`. `kind` är invite eller reset. | Engångslänk. Bara avtrycket sparas. |
| `sessions` | `digest text`, `account_id`, `surface text`, `epoch bigint`, `expires_at`, `last_used_at`, `created_at` | PK `digest`. `account_id` → `accounts`. Index `account_id` och `expires_at`. `surface` är scout, operator eller player. | En inloggning. Den gäller bara när `epoch` är lika med kontots. |
| `login_attempts` | `key_digest text`, `failures integer`, `window_started_at`, `blocked_until null` | PK `key_digest`. Index `window_started_at` för städning. | Broms mot lösenordsgissning, en rad per nyckel i stället för dagens gemensamma JSON-rad (`apps/admin/lib/studio-native-auth-actions.mjs:49-77`). |

### 1.2 Bolag, medlemskap och journal (`identity`)

| Tabell | Kolumner | Nycklar, index och spärrar | Till för |
|---|---|---|---|
| `operators` | `id`, `slug text`, `name text`, `status text`, `is_house boolean`, `default_currency char(3)`, `revision`, `created_at` | UNIQUE `slug`. Högst en rad har `is_house` (partiellt unikt index). `status` är active eller suspended. | Spelbolaget. Scout är raden med `is_house` och den enda raden som grundschemat självt lägger in. |
| `operator_memberships` | `operator_id`, `account_id`, `role text`, `status text`, `revision`, `created_at` | PK (`operator_id`, `account_id`). Index `account_id`. `role` är admin eller member. `status` är invited, active eller suspended. | Vem som arbetar åt bolaget. Vad en roll får göra står i koden. |
| `journal` | `id bigint identity`, `at`, `operator_id null`, `actor_id uuid`, `action text`, `subject_kind text`, `subject_id text`, `revision_before bigint null`, `revision_after bigint null`, `detail jsonb`, `request_id uuid null` | Fast. Index (`operator_id`, `id`) och (`subject_kind`, `subject_id`, `id`). | En enda journal över vem som ändrade vad. `operator_id` är tomt för Scouts egna åtgärder. |

**Bedömning:** dagens tabell med egna roller per bolag (`operator_roles`) ersätts av två fasta roller. Ägaren vill ha en enklare variant för bolagen, och en tabell kan läggas till senare utan att något rivs.

### 1.3 Spelare och plånbok (`play`)

| Tabell | Kolumner | Nycklar, index och spärrar | Till för |
|---|---|---|---|
| `players` | `id uuid`, `operator_id`, `locale text`, `currency char(3)`, `balance_minor`, `wallet_gen bigint`, `status text`, `created_at` | PK `id`, som också är → `accounts`. `operator_id` → `operators`. UNIQUE (`operator_id`, `id`). `balance_minor` ≥ 0. Trigger: bolag och valuta ändras aldrig; saldot får inte understiga summan av reservationer; `wallet_gen` höjs vid varje ändring; statusbyte följer med till kontot. | Spelaren och saldot. Exakt ett bolag, obligatoriskt. Visningsnamnet står på kontot. |
| `ledger` | `id bigint identity`, `player_id`, `table_id null`, `round_id null`, `kind text`, `amount_minor`, `balance_after_minor`, `currency char(3)`, `source_key text`, `source_fingerprint text`, `at` | Fast. **UNIQUE `source_key`**. Index (`player_id`, `id`). `kind` är start_credit, stake, insurance, double, split, payout eller refill, och tecknet på beloppet måste stämma med slaget. | Varje rörelse på saldot. Saldot är alltid lika med summan av raderna. |
| `wallet_reservations` | `reservation_id text`, `player_id`, `table_id`, `kind text`, `amount_minor`, `generation bigint` | PK `reservation_id`. Index `player_id` och `table_id`. Belopp > 0. `kind` är stake eller insurance. Triggrarna i `ops/neon-game/008-shared-wallet.sql` följer med i sak. | Insats som är lagd men inte dragen. |
| `wallet_hands` | `table_id`, `player_id` | PK (`table_id`, `player_id`). Index `player_id`. | Spärrar stängning av konto medan en dragen insats ligger i en öppen hand. |
| `player_breaks` | `player_id`, `until_at` | PK `player_id`. Tiden kan bara förlängas. | Spelarens egen paus på 24 timmar, i alla rum samtidigt (`bord/coordinator.mjs:669-687`). |

### 1.4 Bord och rundor (`play`)

| Tabell | Kolumner | Nycklar, index och spärrar | Till för |
|---|---|---|---|
| `tables` | `id`, `operator_id`, `game_id`, `table_no integer`, `game_version integer`, `phase text`, `open_round_id uuid null`, `version bigint`, `state json`, `presentation jsonb null`, `presentation_ver bigint`, `due_at null`, `updated_at` | UNIQUE (`game_id`, `table_no`) och (`operator_id`, `id`). (`operator_id`, `game_id`) → `games`. (`game_id`, `game_version`) → `game_versions`. `phase` är open, running eller settled, och `open_round_id` är tomt bara i open. Index `due_at` där det är satt. Trigger enligt avsnitt 3, rad 8. | **Ändrat, se det andra tillägget överst.** Det delade bordet. `state` är spelets eget tillstånd och innehåller den oöppnade skon, så bara motorn får läsa kolumnen. `due_at` är nästa klockstyrda händelse, så att motorn bara frågar efter bord som har något att göra. |
| `rounds` | `id uuid`, `table_id`, `game_id`, `game_version integer`, `shoe_id uuid null`, `started_at`, `settled_at null` | PK `id`. (`game_id`, `game_version`) → `game_versions`. Index (`table_id`, `started_at`). Bara `settled_at` får skrivas efteråt, en gång. | Vilka regler rundan spelades med. |
| `shoes` | `id uuid`, `table_id`, `commitment text`, `opened_at`, `closed_at null`, `proof json null` | PK `id`. Index `table_id`. `commitment` ändras aldrig. `proof` skrivs bara när skon stängs. | Beviset att skon var blandad före spelet. |
| `table_members` | `table_id`, `player_id`, `operator_id`, `generation bigint`, `active boolean`, `joined_at`, `left_at null` | PK (`table_id`, `player_id`). (`operator_id`, `table_id`) → `tables` och (`operator_id`, `player_id`) → `players`. Partiellt index på aktiva per spelare. | Vem som sitter. De två nycklarna gör att en spelare bara kan sitta vid sitt eget bolags bord. **Ändrat, se tillägget överst:** spelarens och spelets bolag står i var sin kolumn. |
| `table_presence` | `table_id`, `player_id`, `seen_at` | PK (`table_id`, `player_id`). | Senast sedd. Skrivs utanför spelets transaktion, som i dag. |
| `table_receipts` | `table_id`, `player_id`, `command_id uuid`, `input_fingerprint text`, `response json`, `at` | PK (`table_id`, `player_id`, `command_id`). Fast. | Samma kommando två gånger ger samma svar och ingen andra effekt. |
| `table_ticks` | `tick_id text`, `table_id`, `outcome text`, `body jsonb`, `at` | PK `tick_id`. Index `table_id`. Fast. | Samma sak för klockstyrda händelser. |
| `table_audit` | `table_id`, `seq bigint`, `round_id uuid null`, `shoe_id uuid null`, `at_ms bigint`, `parent_seq bigint null`, `type text`, `payload text`, `previous_hash text`, `hash text` | PK (`table_id`, `seq`). Index (`table_id`, `shoe_id`) där `shoe_id` är satt. Fast. | Spelets journal med hashkedja. `payload` är text eftersom hashen räknas på exakt den texten (`bord/audit-chain.mjs:10-14`). |

**`json`, inte `jsonb`, där något hashas.** `jsonb` sorterar om fälten i ett objekt. Skons bevis räknas på fälten i exakt den ordning de skrevs (`services/game/games/blackjack/shoe-proof.mjs:4, 9-12, 46-48`), så `jsonb` skulle göra riktiga bevis ogiltiga. `state`, `proof` och kvittots svar är därför `json`, som sparar texten oförändrad.

**Bedömning, utkorgen utgår.** I dag går en presentation genom tre tabeller (`shared_table_outbox`, `shared_table_delivery` och `shared_table_presentation_receiver`), men sändaren och mottagaren skriver i samma databas (`bord/coordinator.mjs:953`, `services/game/games/blackjack/presentation/postgres-receiver.mjs:13, 39-52`). Kolumnerna `presentation` och `presentation_ver` skrivs i spelets egen transaktion och ger samma ordning utan ett andra steg. Realtidskanalen aviserar efter commit.

### 1.5 Spel och publicering (`publish`)

| Tabell | Kolumner | Nycklar, index och spärrar | Till för |
|---|---|---|---|
| `operator_scenes` | `operator_id`, `scene_id`, `granted_by uuid`, `granted_at`, `revoked_at null` | PK (`operator_id`, `scene_id`). `scene_id` → `scenes`. | Listan över scener som bolaget är tilldelat. Ur dem räknas de dealers, bakgrunder och bord som bolaget får välja, och de bakgrunder och bord som spelaren får byta till. *Lägg ut* tilldelar. Flera bolag i ett anrop låses i id-ordning och får en journalrad var, och ett fel för ett bolag fäller hela anropet. Chefens lista visar, tar bort och har *Lägg till* tills *Lägg ut* finns (etapp 6). En återkallad scen stoppar bara nya val: publiceringen nekar en dealer, en bakgrund eller ett bord som bara finns i återkallade scener. Ett spel som redan använder dem fortsätter och kan få nya versioner (ändrat 30 december, se [scen-och-bolag](scen-och-bolag.md)). |
| `games` | `id`, `operator_id`, `kind text`, `name text`, `address text`, `status text`, `paused_by text null`, `current_version integer null`, `revision`, `created_at`, `removed_at null` | UNIQUE (`operator_id`, `id`) och (`operator_id`, `address`). (`id`, `current_version`) → `game_versions`, prövad vid commit. `kind` är blackjack eller roulette. `status` är draft, live, paused eller removed. `paused_by` är scout eller operator. | **Ändrat, se det andra tillägget överst.** Spelet i lobbyn. Borttaget betyder `removed`; raden finns kvar för ekonomins skull. Har Scout pausat kan bolaget inte öppna. |
| `game_versions` | `game_id`, `version integer`, `operator_id`, `scene_id`, `scene_version integer`, `background_id null`, `table_design_id null`, `language text`, `limit_preset text`, `min_minor`, `max_minor`, `side_max_minor`, `refill_minor`, `chips_minor bigint[]`, `bet_ms integer`, `action_ms integer`, `request_id uuid`, `published_by uuid`, `published_at` | PK (`game_id`, `version`). Fast. UNIQUE `request_id`. (`operator_id`, `game_id`) → `games`. (`operator_id`, `scene_id`) → `operator_scenes`. (`scene_id`, `scene_version`) → `scene_versions`. | **Ändrat, se det andra tillägget överst.** Det spelaren möter, fryst. Gränserna skrivs ut som tal, så att en kodändring av förvalen i `packages/presentation/contracts/room-game-config.mjs:5-10` inte ändrar ett publicerat spel. `background_id` och `table_design_id` är bolagets val av bakgrund och bord (ändrat 30 december, se [scen-och-bolag](scen-och-bolag.md), regel 3). Tomma betyder scenens egen. `scene_id` och `scene_version` står kvar och bär dealern, rörelseschemat och placeringen. De två kolumnerna finns inte i baslinjen: de kommer i databasfil `032`, i etapp 4 steg 5 del D (Publicera). Ändras scenen skrivs en ny rad för varje spel som använder den (regel 4). Raden är fortfarande fryst och pekar på en exakt scenversion. |

### 1.6 Avräkning för chefens ekonomi (`play`)

| Tabell | Kolumner | Nycklar, index och spärrar | Till för |
|---|---|---|---|
| `settlements` | `round_id`, `player_id`, `operator_id`, `game_id`, `table_id`, `currency char(3)`, `staked_minor`, `returned_minor`, `settled_at` | PK (`round_id`, `player_id`). Fast. `round_id` → `rounds`. (`operator_id`, `player_id`) → `players`. (`operator_id`, `game_id`) → `games`. Index (`operator_id`, `settled_at`), (`game_id`, `settled_at`) och (`player_id`, `settled_at`). Belopp ≥ 0. | En rad per spelare och avgjord runda, skriven i samma transaktion som utbetalningen. Gemensam för alla spel. |

- Chefens siffra är summan av `staked_minor` minus `returned_minor`, grupperad på bolag **och** valuta. Det finns ingen vy som summerar över valutor.
- I dag ligger samma uppgift som JSON-text utan bolag och utan användbart index (`services/game/storage/async-player-results.mjs:18-23`). Partnerrapporten läser därför högst 100 000 rader och 30 dagar (`apps/admin/lib/partner-game-readout.mjs:43-69`).
- **Bedömning:** dagssummor behövs inte från början. De byggs när en månadsrapport tar mer än en sekund (skattning).

### 1.7 Studions innehåll (`studio`)

Filerna ligger i repot eller i Blob. Databasen är registret över dem och säger vilken version som används. **Bedömning:** innehåll som följer med repot (rigg, bord, bakgrunder, rörelser) läses in i registret med ett kommando, så att en scen alltid kan peka på en rad med avtryck.

| Tabell | Kolumner | Nycklar, index och spärrar | Till för |
|---|---|---|---|
| `persons` | `id`, `slug text`, `label text`, `status text`, `created_by uuid`, `created_at`, `erased_at null` | UNIQUE `slug`: gemener, högst 63 tecken, som i `games: gemensamt/person.ts:2-10`. `status` är active, erasing eller erased. | Personen bakom en docka. |
| `person_consents` | `id`, `person_id`, `scope text`, `document_asset_id null`, `given_at`, `withdrawn_at null`, `recorded_by uuid` | `person_id` → `persons`. Utan giltig rad startar ingen skanning och inget köp. | Sparat samtycke. |
| `person_inputs` | `id`, `person_id`, `kind text`, `asset_id`, `view text null`, `selected boolean`, `created_at` | `kind` är scan, film eller image. Index `person_id`. | Underlaget på de tre sätten, och vilka bilder som valdes. |
| `assets` | `id`, `kind text`, `store text`, `path text`, `sha256 text`, `bytes bigint`, `content_type text`, `person_id null`, `created_at`, `deleted_at null` | UNIQUE (`store`, `path`). Index `sha256` och `person_id`. `store` är repo eller blob. | **Ändrat, se det andra tillägget överst.** Varje fil, med avtryck. `person_id` gör full radering möjlig. |
| `rigs` | `id`, `name text`, `joints integer`, `morphs integer`, `definition_asset_id`, `replaces_id null`, `created_at` | UNIQUE `name`. Fast. | Riggstandarden. Dagens rigg har 114 leder och 57 ansiktsformer. |
| `dealers` | `id`, `slug text`, `label text`, `person_id null`, `status text`, `created_at` | UNIQUE `slug`. `status` är draft, ready eller retired. | Dealern som man väljer den. |
| `dealer_versions` | `dealer_id`, `version integer`, `rig_id`, `source_asset_id null`, `play_asset_id null`, `hand_profile text`, `height_mm integer`, `review text`, `reviewed_by uuid null`, `reviewed_at null`, `created_at` | PK (`dealer_id`, `version`). Fast utom granskningen. `review` är pending, approved eller rejected. | Käll-GLB och den lätta spelvarianten. Bara en godkänd version med spelvariant kan gå in i en scen. |
| `motions` | `id`, `slug text`, `label text`, `action text`, och målet i egna kolumner: plats, hand, kort och riktning | UNIQUE `slug`. | Rörelsens namn och vad den föreställer. `action` är bara handlingen, till exempel ge kort. Målets kolumner är nya 30 december ([studio-och-kort](studio-och-kort.md), avsnitt 4). De får sina namn i databasfil `060` (5.1 F6). |
| `motion_versions` | `motion_id`, `version integer`, `asset_id`, `fps integer`, `frames integer`, `start_anchor text`, `end_anchor text`, `table_shape text`, `source text`, `rights text`, `remarks text null`, `created_at` | PK (`motion_id`, `version`). Fast utom `rights` och `remarks`. `source` är film, editor eller drawn. `rights` är unclear, cleared eller blocked. | Ett spår i bordets koordinater. Det passar alla dockor men bara en bordsform. Nya fält 30 december, i databasfil `060`: *gjord ur* (källklippet och sättet, flyttat kort eller baklänges; tomt betyder inspelat) och *handbytets ruta*, bara för hela givar ([klippmetoden](klippmetoden.md), avsnitt 8). |
| `motion_bakes` | `dealer_id`, `dealer_version`, `bake_version integer`, `motion_id`, `motion_version`, `hand_profile text`, `hand_profile_version integer`, `scene_height_mm integer`, `footrest_mm integer`, `profile_revision integer`, `code_version text`, `asset_id`, `created_at` | PK (`dealer_id`, `dealer_version`, `bake_version`, `motion_id`, `motion_version`). (`dealer_id`, `dealer_version`) → `dealer_versions`. (`motion_id`, `motion_version`) → `motion_versions`. `asset_id` → `assets`. Fast. En ny rad nekas i en bakning som en scenversion redan pekar på (databasfil `003`, regeln `scene_locks_bake`). | En rörelse färdigbakad för en viss dockversion. Fler bakade rörelser skrivs som en ny version av bakningen: raderna kopieras och filerna återanvänds. |
| `motion_schedules` | `id uuid`, `version integer`, `game_kind text`, `label text`, `table_shape text`, `timing jsonb`, `created_at` | PK (`id`, `version`). Fast. | Rörelseschemat för ett spel. `timing` är längderna som motorn behöver för att sätta tider. |
| `motion_schedule_items` | `schedule_id`, `schedule_version`, `position integer`, `level integer`, `action text`, `required boolean`, `motion_id`, `motion_version` | PK (`schedule_id`, `schedule_version`, `position`). `level` 1–4. (`motion_id`, `motion_version`) → `motion_versions`. Fast. En ny rad nekas i ett schema som en scenversion redan pekar på (databasfil `003`, regeln `scene_locks_schedule`). | Klippen i ordning. Nivå 4 är extra klipp. Ett schema utökas med fler rörelser eller klipp genom en ny version av schemat och en ny scenversion, som *Lägg ut* gör av sig självt. Nya fält 30 december, i databasfil `060`: målet (plats, hand, kort och riktning), om klippet är förval, variant eller bortvalt och hur ofta det slumpas in, samt beskrivning, stämning och *får styras utifrån*, som är av från början. En variant får också sitt slutord i ett eget fält; var fältet bor är inte bestämt. |
| `table_designs` | `id`, `label text`, `table_shape text`, `felt text`, `surface text`, `shoe text`, `drawer text`, `measures jsonb`, `replaces_id null`, `created_at` | Fast. | Bordet: filt, yta, sko och låda i en bordsform. |
| `backgrounds` | `id`, `label text`, `asset_id`, `licence text`, `source text`, `light jsonb`, `horizon real null`, `replaces_id null`, `created_at` | `asset_id` → `assets`. Fast. | Rummet bakom bordet. Fälten följer `casino: scenen/rum.json`. |
| `scenes` | `id`, `label text`, `draft jsonb`, `revision`, `status text`, `created_by uuid`, `created_at` | `status` är active eller retired. | Utkastet i den grå studion. |
| `scene_versions` | `scene_id`, `version integer`, `dealer_id`, `dealer_version`, `bake_version`, `table_design_id`, `background_id`, `schedule_id`, `schedule_version`, `placement jsonb`, `created_by uuid`, `created_at` | PK (`scene_id`, `version`). Främmande nyckel till varje del. Fast. Skrivs i READ COMMITTED (`scene_lock_read_committed`). Index på (`schedule_id`, `schedule_version`) och (`dealer_id`, `dealer_version`, `bake_version`) sedan `003`. | Den färdiga scenen: dealer, bord, bakgrund och rörelser. Ljuset står bara på bakgrunden (`backgrounds.light`). Scenversionen har ingen egen kolumn för ljus sedan 30 december, och baslinjen på `main` har ingen. Kameran är en konstant i `innehall/bord/matt.ts`, och baslinjen har ingen kolumn för den heller. Det versionen pekar på är fast, också raderna i dess rörelseschema och i dess bakning (invariant 8 i avsnitt 3). |
| `jobs` | `id`, `kind text`, `payload jsonb`, `status text`, `after_job_id null`, `attempts integer`, `max_attempts integer`, `lease_seconds integer`, `worker_id text null`, `heartbeat_at null`, `progress jsonb null`, `last_error text null`, `cancel_requested_at null`, `created_by uuid`, `created_at`, `available_at`, `started_at null`, `finished_at null` | Index på kön (`available_at`, `created_at`) där status är queued. Statusreglerna i `ops/neon-studio/025-studio-jobs.sql` följer med. | Kön till Pythonworkern. `after_job_id` ersätter fältet `efter` inne i JSON (`services/studio-worker/lib/queue.mjs:12-21`). |
| `purchases` | `id`, `job_id`, `step text`, `person_id`, `provider text`, `credits_max integer`, `credits_charged integer null`, `state text`, `approved_by uuid`, `approved_at`, `provider_task_id text null`, `finished_at null` | UNIQUE (`job_id`, `step`) och `provider_task_id`. `state` är approved, submitted, unknown, succeeded eller failed. Index `approved_at`. | Ett köp hos Meshy. Raden finns före anropet, så samma steg köps aldrig två gånger. `unknown` körs aldrig om av sig självt. |
| `purchase_limits` | `provider text`, `per_purchase integer`, `per_day integer`, `revision`, `updated_at` | PK `provider`. | Taken som rader. Startvärden i games: 100 krediter per köp och 400 per dygn (`games: motor/forlagor/budget.py:7-8`). |

### 1.8 Drift (`ops`)

| Tabell | Kolumner | Nycklar | Till för |
|---|---|---|---|
| `schema_migrations` | `version integer`, `name text`, `checksum text`, `applied_at`, `applied_by text`, `commit_sha text` | PK `version`. Fast. | Enda listan över vad som är kört. |

## 2. Dagens tabeller och migreringar

**Slutsats.** Av 83 tabeller går 15 in i sak, 27 slås ihop med andra och 41 försvinner. Ingen av dagens 35 SQL-filer följer med som fil; reglerna i sju av dem skrivs in i grundschemat.

### Går in i sak (15)

| I dag | Nytt | Belägg |
|---|---|---|
| `players`, `transactions` | `players`, `ledger` | `ops/neon-game/product-schema.sql:5-15` |
| `shared_wallet_reservations`, `shared_wallet_hands` | `wallet_reservations`, `wallet_hands` | `ops/neon-game/008-shared-wallet.sql` |
| `shared_table_rooms`, `_members`, `_presence`, `_receipts`, `_ticks`, `_pauses`, `_audit`, `_shoes` | `tables`, `table_members`, `table_presence`, `table_receipts`, `table_ticks`, `player_breaks`, `table_audit`, `shoes` | `ops/neon-game/009-shared-blackjack.sql` |
| `operators`, `operator_memberships` | samma namn | `ops/neon-studio/005-operators.sql` |
| `studio_jobs` | `jobs` | `ops/neon-studio/025-studio-jobs.sql` |

Dagens bordstabeller lagrar allt i en textkolumn (`body`). I det nya schemat blir det som databasen ska vakta eller söka på riktiga kolumner.

### Slås ihop (27)

| I dag | Nytt |
|---|---|
| `users`, `player_accounts`, `bo_auth_epochs`, `craig_player_links` | `accounts` och nyckeln i `players` |
| `lab_sessions`, `player_sessions` | `sessions` |
| `tokens` | `account_tokens` |
| `meta` | `login_attempts`. Den signerade kakan `bo_jwt` och dess hemlighet i tabellen utgår, eftersom varje session är en rad. |
| `operator_audit_events`, `player_admin_events`, `audit_events` | `journal` |
| `operator_roles` | kolumnen `role` på medlemskapet |
| `operator_material_policies` | `operator_scenes` |
| `operator_packages`, `operator_branding_drafts`, `operator_table_addresses`, `shared_table_configs`, `shared_table_config_heads` | `games` och `game_versions` |
| `shared_table_outbox`, `shared_table_delivery`, `shared_table_presentation_receiver` | två kolumner på `tables` |
| `documents`, `document_history` | `scenes` och `scene_versions` |
| `media_records` | `assets` |
| `studio_job_cancellations` | kolumnen `cancel_requested_at` på `jobs` |
| två `storage_migrations` | `ops.schema_migrations` |

### Försvinner (41)

| Grupp | Tabeller | Fil |
|---|---|---|
| Inloggning (2) | `api_keys`, `bo_lab_handoffs` | `product-schema.sql`, `012-api-key-operator.sql` |
| Solobord och roulette (3) | `blackjack_tables`, `native_presentations`, `roulette_tables` | `product-schema.sql`, `007-roulette-tables.sql` |
| Preview, startlänkar och partner-API (5) | `preview_sessions`, `bo_game_handoffs`, `partner_players`, `partner_rounds`, `partner_idem` | `product-schema.sql` |
| Dealerchatt och mätning (9) | tre `player_chat_memory_*`, sex `player_probe_*` | `product-schema.sql` |
| Lissabon (2) | `lissabon_profiles`, `lissabon_profile_sessions` | `product-schema.sql`, `011-retire-lissabon.sql` |
| Tal och GPU (13) | tre `speech_*`, `runtime_media_catalogs`, tre `moving_*`, tre `gpu_*`, två `fullfile_*`, `operator_ai_attempts` | `ops/neon-studio/002`, `004`, `012`–`014`, `016`, `021` |
| Kvalitetskampanjer (3) | tre `operator_qa_*` | `003-operator-speech-qa.sql` |
| Filmad dealer (2) | `forge_jobs`, `forge_dealers` | `008-dealer-forge.sql` |
| Bolagets eget utseende (2) | `operator_materials`, `operator_portal_settings` | `021-operator-materials.sql`, `028-operator-table-addresses.sql` |

- Roulette får ingen egen tabell när spelet kommer. Det använder `tables`, `rounds` och `settlements` med eget innehåll i `state`.
- Reglerna i dessa sju filer skrivs in i grundschemat: `product-schema.sql` (konto, epok), `006` (visningsnamn och språk), `008` (plånbok), `009` (bord), `014` (spelarens bolag), `005` (bolag) och `025` (jobbkö).
- Migrering `011`, `018`, `019` och `027` i Studio höjde bara ett tak som stod i en CHECK. Därför är tak rader i det nya schemat.

## 3. Invarianterna

**Slutsats.** Databasen vaktar sju av de åtta, helt eller till en del. Låsordningen kan bara koden hålla. Tre grupper av prov måste skrivas om, eftersom låsen, journalkedjan och utkorgen ändras. Resten kan flyttas med koden. Jag har läst provens namn och sökvägar men inte kört dem.

| # | Invariant | Var i schemat | Kod som bär den i dag | Prov som visar den i dag |
|---|---|---|---|---|
| 1 | Insats och utfall sker i en transaktion: saldo, ledger, bord, journal, kvitto och avräkning | Alla sex tabellerna ligger i samma databas och skrivs av samma roll | `bord/coordinator.mjs:322-347, 365-391, 415-445`; `bord/postgres-wallet.mjs:60-68` | `test/blackjack/postgres-shared-table.mjs:186, 258`; `test/blackjack/postgres-shared-command.mjs:183, 201` |
| 2 | Fast låsordning | Ingenting i schemat; ordningen står under tabellen | `bord/postgres-store.mjs:154-170`; `bord/ports.mjs:5-9`; `services/game/storage/shared-command-auth.mjs:42-94` | `test/blackjack/shared-postgres-transaction.mjs:73, 151, 183`; `test/blackjack/postgres-shared-table.mjs:198, 209` |
| 3 | Ingen dubbel in- eller utbetalning | `ledger.source_key` UNIQUE, `table_receipts` PK, `settlements` PK | `bord/ports.mjs:76-77`; `bord/postgres-wallet.mjs:54-58, 110-127` | `test/fixtures/shared-wallet-sql-checks.mjs:79, 104`; `test/blackjack/table-state-recovery.mjs:59`; `test/blackjack/blackjack-table.mjs:413, 914` |
| 4 | Reserverade pengar kan inte spelas två gånger | Triggrarna på `players` och `wallet_reservations` | `ops/neon-game/008-shared-wallet.sql` | `test/fixtures/shared-wallet-sql-checks.mjs:38, 48, 94, 118` |
| 5 | Sessionen dör vid byte av roll eller lösenord | Trigger höjer `accounts.epoch`; sessionen bär sin epok. Jämförelsen görs i koden vid varje anrop. | `ops/neon-game/product-schema.sql:44-58`; `packages/studio-access/studio-native-auth.mjs:60-81` | `apps/admin/test/access/studio-native-auth.test.mjs:139, 190`; `test/rooms/shared-command-auth.mjs:151, 160, 191`; `test/blackjack/postgres-shared-command.mjs:223, 276` |
| 6 | Bolagslås och förväntad version | `revision` på `games`, `operators`, medlemskap och `scenes`; `UPDATE … WHERE revision = $n`; `game_versions` PK | `packages/operators/server/operator-store.mjs:381-429, 578-626, 659-750` | `test/operators/operator-store.mjs:295, 600, 633, 898`; `test/operators/partner-team-postgres.mjs:89, 97, 117` |
| 7 | Journalen skrivs i samma transaktion | `journal` och `table_audit` är fasta tabeller i samma databas | `packages/operators/server/operator-store.mjs:473-489, 743`; `bord/postgres-store.mjs:232-238` | `test/operators/partner-team-postgres.mjs:106, 181`; `test/operators/operator-store.mjs:885`; `test/blackjack/blackjack-table.mjs:948` |
| 8 | En pågående runda byter aldrig regler, och det låsta är fast | `game_versions` och `scene_versions` är fasta. Det en scenversion pekar på är också fast: en ny rad nekas i ett rörelseschema eller en bakning som en scenversion redan pekar på (databasfil `003`, reglerna `scene_locks_schedule` och `scene_locks_bake`). Raden och scenversionen skrivs i READ COMMITTED, annars nekas de med `scene_lock_read_committed`. `rounds` pekar på sin version. Trigger på `tables`: `game_version` får bara ändras om bordet står i `open` efter ändringen och saknar reservationer. | `bord/coordinator.mjs:277-299, 485-488`; `bord/postgres-store.mjs:175-182` | `test/blackjack/blackjack-table.mjs:990`; `test/blackjack/table-limit-profiles.mjs:81`; `test/fixtures/room-game-config-sql-checks.mjs:142, 177`; `test/operators/operator-store.mjs:761` |

**Ny låsordning (Bedömning).** Alla transaktioner tar låsen i den här ordningen och hoppar över dem de inte behöver:

1. Bolaget: ett transaktionslås. Webben tar det ensamt vid publicering, paus och teamändring. En tilldelning av en scen till flera bolag tar bolagens lås i id-ordning. Motorn tar det delat, så bord stoppar inte varandra.
2. Borden: radlås på `tables`, sorterade på id.
3. Spelarna: radlås på `players`, sorterade på id.
4. Kontot, sedan sessionen: delat radlås, så att en återkallelse väntar tills kommandot är klart och stoppar nästa.

- Två av dagens lås utgår. Det globala låset beskrivs i koden som tillfälligt (`packages/storage/server/postgres-store.mjs:107-109`), och varje kommando och klockhändelse tar det (`services/game/shared-room/shared-room-service.mjs:81, 257`). Den 5 november mättes 81 % av approllens databastid som väntan på lås. Det mesta var läsningar, som sedan dess har en egen väg utan lås (`bord/postgres-store.mjs:130-134`). Skrivningarna väntar fortfarande på varandra.
- Journalkedjan blir en per bord i stället för en för hela systemet. Bordets lås räcker då för att numrera raderna utan lucka. Priset är att en helt raderad kedja inte märks i andra bords kedjor. Skyddet är att ingen tjänst får radera.
- Prov som måste skrivas om: låsordningen (`shared-postgres-transaction.mjs:73, 151`), den globala kedjan (`blackjack-table.mjs:371, 948`) och utkorgen (`blackjack-table.mjs:761, 789`).
- Nya prov som behövs: saldot är summan av ledgern, avräkningen stämmer med ledgern per runda, triggern i rad 8, och att en spelare nekas vid ett annat bolags bord av databasen själv (**ändrat, se tillägget överst:** spelservern prövar tillträdet). Sedan 30 december också: en ny rad nekas i ett rörelseschema eller en bakning som en scenversion redan pekar på (finns: `grund/databas/prov/schema-last-scen.test.ts`).
- Regel 4 i [scen-och-bolag](scen-och-bolag.md) ändrar inte invariant 8. När en scen läggs ut igen skrivs en ny spelversion för varje spel som använder den, i samma transaktion och med en journalrad per spel. Bordet byter vid nästa runda, och rundan pekar på sin version, så det går alltid att se vilken scenversion en runda spelades med.
- **Det låsta har egna lås (`003`).** Ett transaktionslås per version: klass 5 för rörelseschemats version och klass 6 för bakningens. En ny rad tar det delat. Scenversionen tar det ensam, först schemats och sedan bakningens. En transaktion skriver i samma ordning: schemats rader, sedan bakningar, sist scenversionen. I en annan ordning kan databasen fälla den ena transaktionen med `40P01`, som försöks om.
- **Databasen gör innehållet fast, den prövar det inte.** En scenversion kan låsas på ett schema utan rader, eller innan allt i schemat är bakat. Den som låser läser innehållet efter att scenversionen är skriven, i samma transaktion, och rullar tillbaka om något saknas (`provaScen` i etapp 5). En ofullständig scenversion som ändå sparas rättas med en ny version.
- **Löftet gäller raderna, inte filerna de pekar på.** En fil faller ur `studio.scene_files` när den begärs bort, vilket en persons radering kräver, eller görs till underlag. Granskningen (`dealer_versions.review`) och rättighetsläget (`motion_versions.rights`) kan ändras efter att scenen är låst.
- Prov med två samtidiga anslutningar kräver riktig PostgreSQL. I dag startar `tools/run-shared-table-qa.mjs` en egen lokal server.

## 4. Rättigheter i databasen

**Slutsats.** Fem roller: en ägare som ändrar schemat och fyra som arbetar. Dagens gemensamma approll delas i motor och webb, så att bara motorn kan ändra ett saldo.

| Roll | Får | Får aldrig |
|---|---|---|
| `migrator` | Äger schemat och kör migreringar. Används bara av migreringskommandot. | Användas av en tjänst som kör. |
| `engine` (spelmotorn) | Läsa och skriva `play`. Läsa `publish`, scener och rörelselängder. Läsa id, visningsnamn, roll, status och epok i `accounts`, och läsa `sessions`. | Skriva i `publish` och `studio`. Läsa lösenord, engångslänkar eller personer. |
| `web` (webbappen) | Läsa och skriva `identity`, `publish` och `studio`. Läsa spelare, saldon, ledger och avräkning. Läsa bordens offentliga kolumner. | Skriva i `play`. Läsa `tables.state`, `shoes` eller `table_audit`. |
| `worker` (dealerworkern) | Hämta och uppdatera `jobs`. Uppdatera köpens läge. Läsa underlag. Lägga till `assets` och `dealer_versions`. | Nå `identity`, `play` eller `publish`. Köa jobb eller godkänna köp. |
| `readonly` (CI och granskning) | Läsa `schema_migrations`, `publish`, `settlements` och `journal`. | Skriva. Läsa sessioner, lösenord, bordens tillstånd eller personer. |

- Ingen arbetande roll har UPDATE eller DELETE på de fasta tabellerna. Undantagen ges per kolumn: `rounds.settled_at`, granskningen på `dealer_versions` och rättighetsläget på `motion_versions`.
- **Ändrat, se det andra tillägget överst.** Webben behöver två saker som rör `play`. De blir två databasfunktioner som ägs av migratorn: skapa en spelare (konto, inloggningsnamn, spelare och startkredit i samma transaktion) och blockera eller stänga en spelare. **Bedömning:** det ersätter dagens signerade kommandon till motorn och engångsnycklarna i `meta` (`services/game/studio/studio-game-commands.mjs:58-75`).
- Radering av en person blir en tredje funktion, som bara workern får köra och som vägrar så länge personens filer finns kvar i Blob.
- Delat radlås kräver i PostgreSQL uppdateringsrätt på minst en kolumn. Motorn får den bara på `accounts.last_seen_at` och `sessions.last_used_at`. Dagens rättighetsfil ger rätten på hela tabeller (`ops/neon-game/roles/03-grants.sql`). Kolumnvarianten måste visas i rollprovet.
- Radbaserad åtkomst (RLS) är inte med i första versionen. **Bedömning:** de sammansatta nycklarna med `operator_id` hindrar att rader blandas mellan bolag, och ett prov per läsväg visar att ett bolag inte ser ett annat.
- Dagens arbetssätt behålls: en exakt matris per tabell, ett prov som jämför matrisen med databasen (`test/storage/database-roles.mjs:345`), roller som skapas med SQL och aldrig i Neons konsol (`ops/neon-game/roles/01-roles.sql:18-19`), och lösenord som sätts för sig.
- `frysning.md` räknar med fyra roller med en gemensam `_app`. Mitt förslag delar den i `_engine` och `_web`. Det ger en extra databasadress att lägga in i etapp 7.

## 5. Så versioneras schemat framåt

**Slutsats.** En mapp, en numrerad filserie, en lista i databasen och en väg att köra. Dagens två listor med krockande nummer försvinner.

I dag har spelet och studion var sin lista med olika format, och nummer som 011 och 012 betyder olika saker i dem (`ops/neon-game/migrations.mjs:4-7`, `ops/neon-studio/migrations.mjs`). Flera versioner är dessutom valfria, så koden måste klara scheman som saknar dem.

1. **Baslinjen är version 1.** Den innehåller hela schemat i avsnitt 1 och raden för Scout. Så länge ingen databas med riktiga användare finns får filen skrivas om och databasen göras om från tomt. Den fryses när produktionens databas skapas i etapp 7.
2. **Därefter bara nya filer:** 2, 3 och så vidare. En körd fil ändras aldrig. Ett fel rättas med en ny fil, inte med en bakåtmigrering.
3. **Ett kommando med två lägen.** Utan flagga visar det planen och skriver inget. Med uttrycklig bekräftelse tar det ett lås, kör varje fil i en egen transaktion och skriver raden med kontrollsumma i samma transaktion. Kontrollsumman räknas med samma radslut på Windows och Linux, som i dag (`packages/storage/server/postgres-store.mjs:160`).
4. **Inga valfria versioner.** Motorn och webben kräver ett lägsta nummer vid start och vägrar annars. Ingen tjänst installerar schemat själv.
5. **Lägg till först, ta bort sist.** Ny kolumn i en version, sedan koden som använder den, sist borttagning i en senare version. Då går det att rulla tillbaka koden utan att röra databasen.
6. **Rättigheterna ligger i en egen fil** som körs efter varje migrering och kan köras om. Provet faller om en ny tabell saknar rad i matrisen.
7. **Proven läser samma filer.** Provdatabasen byggs med migreringskommandot, inte med en egen kopia av schemat.
8. **Före en körning i produktion** tas en säkerhetsgren i Neon. Migreringen provas först i den.

Var mappen ligger bestäms av mappträdet. Innehållet är tre delar: migreringar, roller med rättigheter och kommandot.

## 6. Öppna frågor

**Slutsats.** Två frågor bör avgöras innan grundschemat skrivs: vem som får spela var, och vad full radering av en person betyder för ett spel som ligger ute.

| # | Fråga | Mitt förslag tills någon säger annat |
|---|---|---|
| 1 | Får Scouts spelare spela vid andra bolags bord? I dag kan en vanlig spelare gå in i alla bolags rum (`inventering/krav-scout-roller-publicering-ekonomi.md`, avsnitt 2). | **Ägaren svarade ja 29 december; se tillägget överst.** Förslaget var: Nej. Spelaren ser och spelar vid sitt eget bolags bord, och databasen vaktar det. Säger ägaren ja behöver `table_members` och `settlements` både bordets och spelarens bolag, vilket är en större ändring senare än nu. |
| 2 | Hur får ett bolags spelare ett konto när startlänkar och nycklar inte är med? | Spelaren registrerar sig på bolagets egen lobbyadress och får det bolaget. |
| 3 | Scenversioner ändras aldrig, men en person ska kunna raderas helt. Vad gäller? | Raderingen går före. Dealerns filer och fotounderlag tas bort, versionsraden blir kvar utan fil, och spel som använder dealern pausas. Det är enda gången något redan publicerat ändras i efterhand. |
| 4 | Har ett bolag en eller flera valutor? | En förvald valuta per bolag, som nya spelare får. Schemat tillåter flera. |
| 5 | Hur länge sparas kvitton, klockhändelser och speljournal? | Allt sparas i första versionen. Ledger och avräkning raderas aldrig. |
| 6 | Får rörelser vars ursprung och rättighet inte är klarlagda användas? | `rights` står på unclear tills ägaren svarat. Ett spel med sådana klipp kan byggas men inte publiceras. |
| 7 | Vem loggar in spelaren, webben eller motorn? | Webben. Motorn läser bara sessionen. |

**Det jag inte kunde avgöra**

- Databasens namn, Neon-projektet och PostgreSQL-versionen för den nya databasen. `frysning.md` föreslår ett eget projekt.
- Hur stora dagens tabeller är och hur mycket trafik de får. Indexen ovan följer frågorna i koden, inte mätningar.
- Om delat radlås verkligen räcker med kolumnrätt. Så säger PostgreSQL:s dokumentation, men jag har inte provat det. Rollprovet ska visa det tidigt i etapp 4.
- Det slutliga filformatet för dockor, bord och rörelsescheman. Det bestäms i ett annat underlag; tabellerna i 1.7 har bara det som en annan rad behöver peka på eller söka på.
- Storleken på den lätta spelvarianten. Schemat sparar filens storlek men sätter ingen gräns.
