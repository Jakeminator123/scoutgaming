# Backup och återställning

Hur produktens data skyddas och hur man går tillbaka, för den enda produktvägen Vercel + Render + Neon + Blob. Identiteter står i [START-HERE](../../START-HERE.md#identiteter), miljövariabler i [ENVIRONMENT-VARIABLES](ENVIRONMENT-VARIABLES.md), driften i [CLOUD-DELIVERY](CLOUD-DELIVERY.md) och [RENDER-V3](../../ops/cloud/RENDER-V3.md).

Åtgärder följer Jakobs aktuella mandat och [AGENTS](../../AGENTS.md). Läsning och återställningsförberedelse kräver inget nytt generellt godkännande. Destruktiv DDL, dataradering och produktionsåterställning måste omfattas av det uttryckliga uppdraget och ha återgångsunderlag. Redan auktoriserade releaser genomförs med låst SHA och ordinarie kontroller.

## Vad som ska skyddas

| Data | Var | Skydd |
| --- | --- | --- |
| Konton, saldo, ledger, spel | Neon, databas `scoutgaming_main` (sedan 2026-11-05), scheman `croupier_auth`, `croupier_game` | Backupgren före varje schemaändring och `pg_dump` enligt nedan; aldrig äldre backup över nyare plånbokstransaktioner |
| Admin-data: dealers, bolag, spelbord, scener, publiceringar, spelinställningar, mediekatalog, talrepliker | Neon, schema `croupier_studio` | Samma backup; publicerade paket är frysta och ändras aldrig |
| Mediebytes (original, banker, tagningar) | Privat Blob `scoutgaming-main-media` (sedan 2026-11-05) | Vanlig livscykel bevarar original; uttrycklig avveckling följer [lagringsguidens avvecklingsordning](../storage/BLOB-NEON.md#avveckling-av-produktdata-och-original). Git är ingen backup av molnmedia |
| Director-katalog och historik | Render-disk `/data/catalog` på `croupier-lab-director` | `tools/backup-render-state.mjs --profile director` |
| Gateway-konfiguration och sessioner | Render-disk `/data/openclaw` på `croupier-lab-openclaw` | `tools/backup-render-state.mjs --profile gateway` |
| Kod | GitHub `Jakeminator123/scoutgaming`, `main` | Ordinarie PR/CI; ingen force-push |
| Hemligheter | Vercel/Render-panelerna, GitHub secrets, gitignorerad `.env.local` | Aldrig i Git, chatt eller dokument |

Spelmotorn `croupier-v3` har ingen disk. Inget lokalt register, ingen SQLite-fil och ingen repo-JSON är en reservkälla för produktionen.

## Återställ den samlade produkten

Kodåtergång, när en deploy är fel:

1. Frys läget: aktuell `main`-SHA, Vercels produktionsdeploy (`dpl_…` och dess commit) och spelmotorns `GET https://croupier-v3.onrender.com/__cloud/version` och `/__cloud/health`. Grön CI bevisar inte att båda kör samma version.
2. Välj en granskad tidigare SHA och kontrollera att den förstår installerat Neon-schema, frysta paket och sparade medieformat. Schema går inte tillbaka med koden.
3. Spelmotorn: deploya SHA:n låst med `node tools/render-deploy.mjs --service croupier-v3 --commit <40 hex> --production --wait`, som anropar Render REST `POST /v1/services/srv-dbd6nfon74is73aiblf0/deploys` med `{"commitId":"<40 hex>","clearCache":"do_not_clear"}` (`--clear-cache` bara uttryckligen). Den nekar en commit som inte finns i nyhämtad `origin/main` (preview: `origin/preview`), kräver `--production` för produktionstjänster, jämför Renders tjänstpost med registret `tools/render-services.json` och nekar om en deploy av samma commit redan pågår; `--dry-run` gör bara läsningarna. Ett tappat svar på själva deployanropet (`deploy_create_unconfirmed`) körs inte om automatiskt; läs tjänstens deploylista först. `--wait` pollar var 30:e sekund i högst 25 minuter, avslutar 0 först vid `live` och när `/__cloud/version` visar samma SHA och `/__cloud/health` svarar 200 (Director och Gateway saknar publik versionsadress och stannar vid `live`). Nyckeln `RENDER_API_KEY` läses ur gitignorerad `.env.local` och skrivs aldrig ut. Render MCP `trigger_deploy` tar branchens senaste commit och duger inte för återgång. Vercel: befordra en tidigare READY-deploy (panelens Instant Rollback eller `POST /v10/projects/<prj>/promote/<dpl_…>`); därefter får nya main-deployer inte produktionsdomänerna förrän en deploy befordras igen. Den varaktiga återgången är en revert-PR med full CI. Director och Gateway deployas bara om deras kod ändrats.
4. Läs om `/__cloud/version`, `/__cloud/health` och det berörda flödet (med delat bord på: en spelad hand, eftersom `/__cloud/shared-room-health` inte är publikt nåbar): Admin → publicering → lobby → spel. Render kan låta gammal och ny instans överlappa. Verifiera stabil full SHA och berört beteende; en fast väntetid är inget bevis för att bytet är klart.

**Deploy med delat bord på (F11).** [Driftkvittot](../plans/organisation/F11-DRIFTKVITTO.md) verifierar gamla och nya Render-instansen genom 169 s verkligt överlapp, pengar och återanslutning på runtime e8d0b935. F11:s generella tomt-bord-spärr är hävd för kod- och schemakompatibla releaser; bedöm kompatibilitet och återgång separat. Provet är inte generell produktionslast- eller AV-acceptans. Vid flaggbyte, eller publicering/konfigurationsbyte som kräver tomma bord, gäller fortfarande: `SELECT count(*) FROM croupier_game.shared_table_members WHERE active` och `SELECT count(*) FROM croupier_game.shared_wallet_reservations` ska båda vara 0, annars vänta en runda.

**Delat bord av.** `CROUPIER_SHARED_TABLE_ENABLED=1` i produktionen sedan 2026-10-28 13:52Z (deploy `dep-dbgvsc5g1s2s73cdoqkg` på `5f5bc88d`, live 13:53:25Z; bordet var tomt före). Återgång till nativebordet: kontrollera att bordet är tomt enligt ovan, sätt flaggan till `0` med REST (`PUT /v1/services/<srv>/env-vars/<nyckel>` startar ingen deploy) och deploya samma SHA låst. Reservationer som ändå står kvar ligger kvar i Neon tills flaggan slås på igen; de raderas aldrig för hand. Jakob har förgodkänt återgången flagga av och låst deploy av `3415c310` (D7, 2026-10-28).

**Återgång förbi #664 (Miljövariabler 1).** Kod före #664 (till exempel live `6f2d8236`) läser fortfarande tre poster som #664 gjorde till konstanter. Innan en sådan SHA deployas eller en revert av #664 mergas läggs de tillbaka i panelen: `CROUPIER_DATABASE=postgres` och `CROUPIER_STREAM_LANE=lissabon-stream-lane` på Render `croupier-v3` (och `scoutgaming-preview-engine` om den också går tillbaka), `CROUPIER_VERCEL_UI=1` på Vercel `scoutgaming` (och `scoutgaming-preview`). Utan dem stoppar motorn vid start och Vercel-bygget tappar transporten tyst. Lägg in Render-posterna med REST (`PUT /v1/services/<srv>/env-vars/<nyckel>`, ingen deploy) före den låsta deployen.

**Återgång förbi startarens enda form (4 november 2026).** Äldre startkod läser `CROUPIER_CLOUD_LAYOUT` och har standardvärdet `separate-hosts`, som stoppar starten utan `BO_URL`. Har Jakob tagit bort posten läggs `CROUPIER_CLOUD_LAYOUT=single-origin` tillbaka på Render `croupier-v3` (och `scoutgaming-preview-engine`) med REST före en låst deploy av en sådan SHA.

**Återgång förbi Miljövariabler 2.** Kod före den PR:en läser fem flaggor som den gjorde till fasta värden. Har Jakob redan tagit bort posterna läggs de tillbaka innan en sådan SHA deployas eller en revert mergas: `CROUPIER_VERCEL_UNIFIED_UI=1`, `CROUPIER_STUDIO_NATIVE_ADMIN=1`, `CROUPIER_LAB_BASE_PATH=/admin-app`, `CROUPIER_STUDIO_NEON_POLICY=1` och `CROUPIER_MEDIA_STORAGE=blob` på Vercel `scoutgaming` (och `scoutgaming-preview`), `CROUPIER_STUDIO_NEON_POLICY=1` och `CROUPIER_MEDIA_STORAGE=blob` på Render `croupier-v3` (och `scoutgaming-preview-engine`). Utan dem stoppar motorn vid start, och Studio byggs utan `/admin-app`. Utan `CROUPIER_VERCEL_UNIFIED_UI=1` kräver den gamla `platformConfiguration` dessutom `CROUPIER_LAB_UI_ORIGIN`, som är borttagen ur `scoutgaming`, och kastar: `apps/web`-bygget fälls och Studio-proxyn svarar 500, inte 503. Två av Vercel-posterna läses vid bygget, så de måste finnas före bygget, inte bara före trafiken.

Återställ inte gamla env-filer, gamla tjänster eller domänkopplingar som del av en kodåtergång. `croupier-v2` och `croupier-vercel-preview-qa` är raderade; det finns ingen äldre motor att gå tillbaka till. En ändrad miljövariabel, databasbehörighet eller talflagga har sin egen återgång och följer inte med koden. Render MCP:s env-skrivning sammanfogar nycklar och startar en deploy direkt.

## Neon: backup och restore

**Backupgren före varje schemaändring i produktionen.** En Neon-gren från `main` är en omedelbar, fullständig kopia av alla databaser. Den skapas med Jakobs go före varje DDL, namnges `backup-<syfte>-<datum>` och raderas av Jakob tidigast en vecka efter ändringen. Hittills: `backup-before-008-010-20261027` (`br-round-wind-b120esv6`, 17:41:31Z), `backup-ren-start-20261028` (`br-morning-scene-b1a0ykzk`), `backup-before-o03-20261028` (`br-winter-sunset-b1dnm0kb`, LSN `0/2F1E6850`, 13:08:33Z) och `backup-api-key-operator-20261029` (`br-soft-river-b1h1g7wn`, 01:45:14Z). Projektets historik räcker sex timmar bakåt; inom det fönstret kan `main` också återställas till en tidpunkt (PITR). En grenåterställning skriver över allt efter tidpunkten, även plånbokstransaktioner, och används bara om ingen har spelat efter felet. PITR är inte provad.

**`pg_dump` mot ett tomt mål** är den portabla vägen. Provad mot produktionens migrerade schema 28 oktober 2026: dump av backupgrenen och restore till databasen `croupier_restore_o03` på grenen `o03-restore-proof`, med identisk ögonblicksbild (S0 = S1), samma ledger och readiness och lika ägare och ACL på 94 objekt ([O03-kvittot](https://github.com/Jakeminator123/scoutgaming/blob/a05917c3a05f23963006fc4e778f9c4ac8bbadcf/docs/2026-10-28-O03-RELEASE-ACCEPTANCE.json), blocket `backup` i den daterade Git-versionen). Tidigare prov: preview 25 oktober och O02:s restore-replay 28 oktober. Stegen nedan är skrivna och provade för den tidigare databasen `croupier_game`, där rollen `croupier_game` äger allt. I `scoutgaming_main` äger migratorn `scoutgaming_main_migrator` databasen ([databasrollerna](DATABASE-ROLES.md#4-ny-databas-scoutgaming_main)); restorerollen och filtret i steg 5 är inte omprovade där.

1. **Stoppa skrivare vid en verklig återställning:** spelmotorn, Vercel-API:erna och bakgrundsjobb, med Jakobs beslut och ett avtalat fönster. Ett restoreprov behöver inget stopp: dumpa då från en ny backupgren, som ingen skriver till.
2. **Frys identiteten:** projekt, gren, endpoint, databas, roll och kodens SHA. `node tools/check-migration-readiness.mjs` (utan `--apply`) visar båda migreringsledgrarna (`studio-NNN` och `game-NNN`, se nedan).
3. **Dumpa** med PostgreSQL-klient 18 (servern kör 18.6) mot Neons direkta endpoint, värdnamnet utan `-pooler`, som `croupier_game`:
   ```sh
   pg_dump --format=custom --file <privat-katalog>/croupier_game.dump "<direkt anslutning, sslmode=verify-full>"
   ```
   På Windows saknar libpq en användbar CA-kedja: sätt `PGSSLROOTCERT` till Gits `C:\Program Files\Git\mingw64\etc\ssl\certs\ca-bundle.crt`. Dumpen och dess SHA-256 sparas utanför Git och repot.
4. **Skapa ett tomt mål**, aldrig över källan: en ny databas ägd av `croupier_game`, på en gren i samma Neon-projekt (rollerna och deras lösenord följer med grenen). I ett annat projekt skapas rollerna först; `pg_dump` sparar inga roller. Efter [rollbytet](DATABASE-ROLES.md) måste även app- och läsrollen finnas, annars avbryts restoren på första `GRANT`. Rollfilerna nekar andra databaser än `croupier_game`, `croupier_staging` och `scoutgaming_main` (`roles_unknown_database`): kör `ops/neon-game/roles/01-roles.sql` i en databas med rätt namn på målgrenen, så gäller rollerna även restore-databasen ([återställning av en dump](DATABASE-ROLES.md#återställning-av-en-dump)).
5. **Återställ bara de standardrättigheter som `croupier_game` kan sätta.** Dumpen har `ALTER DEFAULT PRIVILEGES FOR ROLE` för flera roller: Neons `cloud_admin` (Neon skapar dem själv i varje ny databas) och, efter rollbytet, `neondb_owner` i `croupier_studio` (Studios grant-fil körd som `neondb_owner`). `croupier_game` är inte medlem i dem, så sådana poster avbryter transaktionen med `permission denied to change default privileges`. Filtret behåller bara poster för restorerollen `keep`, samma roll som `--role` (sista fältet i listraden är rollen; för en preview-dump `croupier_staging_migrator`):
   ```sh
   pg_restore --list <dump> | awk -v keep=croupier_game '!/ DEFAULT ACL / || $NF == keep' > <privat-katalog>/restore.list
   pg_restore --single-transaction --exit-on-error --no-owner --role=croupier_game --use-list <privat-katalog>/restore.list --dbname "<tomt mål>" <dump>
   ```
   Tillägget `pg_stat_statements` i schemat `croupier_game` återskapas av `croupier_game` utan fel.
6. **Efterled som `neondb_owner`.** I produktionen ägs `croupier_studio.moving_drift_control` av `neondb_owner` (migrering 016), med `SELECT, INSERT, UPDATE` för `croupier_game`. `--no-owner` gör `croupier_game` till ägare, så återställ ägaren: `ALTER TABLE croupier_studio.moving_drift_control OWNER TO neondb_owner; GRANT SELECT, INSERT, UPDATE ON croupier_studio.moving_drift_control TO croupier_game;`. Ägarbytet flyttar tabellens rättigheter för approllen till den nya ägaren. Efter rollbytet sätter du också tillbaka de filtrerade standardrättigheterna för `neondb_owner`: `ALTER DEFAULT PRIVILEGES IN SCHEMA croupier_studio GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO croupier_game_app; ALTER DEFAULT PRIVILEGES IN SCHEMA croupier_studio GRANT USAGE ON SEQUENCES TO croupier_game_app;` (heter målet `croupier_game` gör `ops/neon-studio/roles/01-grants.sql` körd som `neondb_owner` samma sak). Alternativet är restore som `neondb_owner` utan `--no-owner`; filtret behövs då ändå för `cloud_admin`.
7. **Databasens egna rättigheter följer inte med dumpen.** Produktionens `croupier_game` låter `PUBLIC` och `kevin_migration_readonly` ansluta. Ett mål som ska ersätta produktionen får samma `GRANT CONNECT` uttryckligen; ett provmål hålls snävare (bara `croupier_game`).
8. **Verifiera.** `node tools/db-snapshot.mjs --url-file <källa> --out s0.json`, samma mot målet till `s1.json`, sedan `node tools/db-snapshot.mjs --compare s0.json s1.json` (exit 0: radantal, innehållshash per tabell och sekvenser lika). Därtill båda migreringsledgrarna, readiness mot målet och ägare och ACL, med samma fråga mot källa och mål:
   ```sql
   SELECT n.nspname, c.relname, c.relkind, pg_get_userbyid(c.relowner) AS owner, c.relacl::text
   FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname IN ('croupier_game','croupier_studio','croupier_auth','public') AND c.relkind IN ('r','p','S','v','m')
   ORDER BY n.nspname::text COLLATE "C", c.relname::text COLLATE "C";
   ```
   Kör aldrig om en restore blint mot ett mål som redan fyllts.

Efter en restore eller PITR återöppnas inga spelbord och inget tal aktiveras automatiskt. Schemaändringar är framåtriktade: det finns ingen DOWN-migrering. Fel före COMMIT rullar tillbaka hela transaktionen; efter COMMIT behålls objekten och återgång sker med kompatibel kod. Ordningen är tolerant kod → godkänd migrering → kravhöjning ([AGENTS.md](../../AGENTS.md#verifiering-och-säkerhet)).

### Ny databas utan dump

En databas som byggs från schemat i stället för från en dump, som `scoutgaming_main` i planen [Ren produktion](../plans/REN-PRODUKTION.md), har komplett schema men inga registerdokument. Motorn och Studio kräver dokumenten `project` och `administration` i `croupier_studio.documents` för sitt scope (`CROUPIER_STUDIO_ENVIRONMENT_ID`, `CROUPIER_STUDIO_WORKSPACE_ID`) och stoppar annars med `studio_game_policy_missing` före lyssning. Produkten sår dem inte. En restore från dump behöver inte steget: dumpen har dokumenten.

1. Bygg databasen enligt [stegplanen](DATABASE-ROLES.md#4-ny-databas-scoutgaming_main): roller, product-v1, spelets och Studios migreringar, grant-filerna och runtimekatalogen.
2. **Så registrets grunddokument** som approllen (migratorn går också), med samma scope som motorn:
   ```sh
   node tools/seed-studio-registry.mjs --dry-run
   node tools/seed-studio-registry.mjs --actor <namn>
   ```
   Verktyget kontrollerar product-v1 och Studios schema som motorn gör vid start och skapar bara de dokument som saknas: `project` som tomt projekt och `administration` som `{}` (inga spelvägar eller bord; `social-policy` behövs inte vid start). Motorns kontroll av sparad konfiguration körs i samma transaktion, så en kombination som motorn skulle neka skrivs aldrig. Befintliga dokument ändras inte, och en andra körning ger `seed_studio_registry_unchanged`. Ett scope som inte är exakt nekas med `studio_invalid_scope`, och ett nytt scope i en databas där ett annat scope redan har dokument nekas med `seed_studio_registry_other_scope_present`. Utdata är koder, revisioner och antal; variablerna står i [registret](ENVIRONMENT-VARIABLES.md#övriga-poster-i-registret) (`local-seed-studio-registry`).
3. Starta eller deploya om motorn och kontrollera `/__cloud/version` och `/__cloud/health`. Motorn skapar då bootstrap-Admin om `CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER` och `CROUPIER_CLOUD_BOOTSTRAP_ADMIN_PASSWORD` är satta.

Den 5 november 2026 såddes dokumenten för hand i `scoutgaming_main` med samma anrop (`initializeDocument` i registret); verktyget gör det repeterbart.

### Två migreringsledgrar

Databasen har två ledgrar med olika format och egna nummer. Spelets 011 och 012 är andra migreringar än Studios 011 och 012, så `node tools/check-migration-readiness.mjs` läser båda och skriver dem i samma rad som `studio-NNN` och `game-NNN` (till exempel `studio-012` och `game-012`). En obligatorisk version som saknas i någon av dem ger exit 1 och blockerar CI; en ändrad checksumma eller en okänd version ger exit 2. `--apply`, `--only` och `--skip` gäller bara Studios versioner och tar Studios nakna nummer (`--only 021`); stderr-raderna (`migration_apply_plan`, vägran) namnger dem `studio-NNN`.

| Ledger | Format | Register och skrivare |
| --- | --- | --- |
| Studio `croupier_studio.storage_migrations` | `version` (`001`–`027`), `checksum`, `structure_checksum`, `applied_at` | `ops/neon-studio/migrations.mjs`; `node tools/check-migration-readiness.mjs --apply` skriver raden |
| Spel `croupier_game.storage_migrations` | `version` (`product-v1`, `sqlite-import-v1`, `game-0NN-<namn>`), `checksum` (sha256 av källfilen med LF), `source_hashes` (evidens som JSON), `applied_at` (TEXT) | `ops/neon-game/migrations.mjs`; varje `ops/neon-game/0NN-*.sql` registreras där i samma PR och mergas till `main` innan den körs. Raden skrivs av den granskade transaktionen själv (`tools/prepare-*.mjs`). Motorn och Studio kontrollerar bara `product-v1`:s checksumma vid start |

Spelversionerna 006–014 är valfria i readiness tills en PR gör dem obligatoriska (012 och 014 enligt [bolagsbindningens kvarvarande leverans](../plans/organisation/KORPLAN-v2.md#bolagsbindning-kvarvarande-leverans)). 006–010 blir obligatoriska i en uppföljande PR när 013 är körd i produktionen och readiness där visar `game-006`–`game-010` bland `applied`.

**Efterhandsrader för 006–010 (`013-ledger-backfill.sql`).** 006 och 007 applicerades för hand innan spelversioner fick ledgerrader, och `tools/prepare-shared-schema.mjs` skriver ingen ledgerrad, så de syntes bara i katalogen. 013 skriver `game-006-player-profile`, `game-007-roulette-tables`, `game-008-shared-wallet`, `game-009-shared-blackjack` och `game-010-presentation-receiver` med filernas checksummor och respektive appliceringsdag, plus sin egen rad `game-013-ledger-backfill`. Den är bara DML i ledgern, kontrollerar först med en egen kontroll per version att 006:s kolumner och kontrollvillkor, 007:s tabell med primärnyckel och spelarreferens och 008–010:s 15 tabeller, index, funktioner, triggrar och kolumner finns (annars avbryts den utan skrivning) och är idempotent: en andra körning ändrar inget, och en befintlig rad med annan checksumma nekar hela transaktionen. Datumet för 008–010 i produktionen är 27 oktober 2026 (`git show 29ed6626bf:docs/history/ENVIRONMENT-RESTORATION-2026-10.md`, "Uppdatering 27 oktober 2026", efter backupgrenen `backup-before-008-010-20261027` 17:41:31Z); klockslaget är okänt. För 006 och 007 finns inget antecknat appliceringsdatum; datumen nedan är filernas första commit i Git (006: `d5e3ffd5` 8 oktober 2026, 007: `15aa3192` 27 oktober 2026) och är osäkra. Verktyget ansluter aldrig till databasen; Jakob kör som `croupier_game` mot den direkta endpointen:

```sh
node tools/prepare-ledger-backfill.mjs --database croupier_game --role croupier_game --applied-on-006 2026-10-08 --applied-on-007 2026-10-27 --applied-on 2026-10-27 --readiness-sql > <privat-katalog>/013-readiness.sql
node tools/prepare-ledger-backfill.mjs --database croupier_game --role croupier_game --applied-on-006 2026-10-08 --applied-on-007 2026-10-27 --applied-on 2026-10-27 --sql > <privat-katalog>/013.sql
psql "<direkt anslutning som croupier_game, sslmode=verify-full>" -X -v ON_ERROR_STOP=1 -f <privat-katalog>/013-readiness.sql
psql "<direkt anslutning som croupier_game, sslmode=verify-full>" -X -v ON_ERROR_STOP=1 -f <privat-katalog>/013.sql
node tools/check-migration-readiness.mjs
```

Förkontrollen slutar med ROLLBACK. Efter körningen visar readiness `game-006`–`game-010` och `game-013` bland `applied`. Preview fick 006–010 andra datum och körs inte med produktionens.

### Migrerat schema i produktionen

Läst 28 oktober 2026 före O03 och 14:21Z efter 011, och 29 oktober 2026 efter 012. Projekt `croupier-production` `wandering-hill-60561912`, gren `br-flat-fog-b161a6r8`, endpoint `ep-fragrant-meadow-b1qzb0qv`, databas `croupier_game`, PostgreSQL 18.6.

| Del | Läge | Verktyg |
| --- | --- | --- |
| Studio-ledger `croupier_studio.storage_migrations` | Studio 023 installerad i preview och produktion 30 oktober 2026. Den krävs av paketläsarna efter L3 steg 5+6. Historiska paketrader behåller `rooms = NULL`; alla aktuella publiceringar fick egna spelbord genom pkg+1. 021/022 kan fortsatt vara valfria väntande versioner; kontrollera aktuell ledger. | `node tools/check-migration-readiness.mjs`; migrering med behörig tabellägare och exakt godkänd versionslista |
| Spel-ledger `croupier_game.storage_migrations` | `product-v1` och `sqlite-import-v1` (checksumman i `ops/neon-game/product-schema.sql`), sedan O03 `game-011-retire-lissabon` (2026-10-28 14:21:48Z) och `game-012-api-key-operator` (2026-10-29 01:46:30Z, efter backupgrenen `backup-api-key-operator-20261029`): `api_keys.operator_id` är `NOT NULL` med index och oföränderlighetstrigger ([bolagskontraktet](../games/partner-api.md#company-binding)). Samma checksummor som filerna i `ops/neon-game` | Motorn och Studio kontrollerar `product-v1`:s checksumma vid start; 011 och 012 skriver sina egna rader (`tools/prepare-lissabon-retirement.mjs`, `tools/prepare-api-key-operator.mjs`); readiness läser hela ledgern |
| Delat bord 008–010 | Applicerade 27 oktober utan ledgerrad; 15 tabeller `croupier_game.shared_*`. Efterhandsraderna skrivs med 013 ovan | `tools/prepare-shared-schema.mjs` skriver granskad SQL, applicerar inget |
| Katalog | 74 tabeller efter 011 (`croupier_auth` 7, `croupier_game` 39, `croupier_studio` 28; 76 före), 4 sekvenser, 2 vyer | `tools/db-snapshot.mjs` |
| Tillägg | `pg_stat_statements` i schemat `croupier_game` (de två vyerna är dess), ägt av `croupier_game`; `plpgsql` | Historisk inventering; flytt/radering avgörs av aktuell konsument och uppdrag |
| Roller | `croupier_game` äger databasen, schemana och alla tabeller utom `moving_drift_control` och är runtime-roll för motorn och Vercel. `kevin_migration_readonly` läser. `neondb_owner` är Neons standardroll. `croupier_game_qa` och `croupier_studio_qa_abc92154cb15` var QA-roller i inventeringen; aktuellt ägarskap och beroenden måste verifieras före radering. Uppdelningen i migrator-, app- och läsroll står i [databasrollerna](DATABASE-ROLES.md). En restore efter bytet kräver att app- och läsrollen finns i målet före `pg_restore` och filtrerar bort default privileges för `neondb_owner` (steg 4–6); rollfilerna körs bara i en databas som heter `croupier_game`, `croupier_staging` eller `scoutgaming_main` (`roles_unknown_database` annars) | Inventeras före restore i ett annat projekt |

**Förkontroll inför Studio 023 i en äldre återställning.** Frågan listar bord i varje bolags senaste paket vars miljö saknas i paketets `lanes`; tomt svar krävs. Kontrollera också fullständig matchning av bord, spelbord, ägare och frysta presentationsmiljöer. Den strikta skrivaren nekar en ofullständig rumslista; den lämnar aldrig nya `rooms` NULL.
```sql
SELECT p.environment_id, p.operator_id, p.package_revision, r->>'id' AS table_id, r->>'presentationLaneId' AS lane FROM (SELECT DISTINCT ON (environment_id, workspace_id, operator_id) * FROM croupier_studio.operator_packages ORDER BY environment_id, workspace_id, operator_id, package_revision DESC) p JOIN croupier_studio.documents d ON d.environment_id = p.environment_id AND d.workspace_id = p.workspace_id AND d.kind = 'administration' CROSS JOIN LATERAL jsonb_array_elements(d.value->'rooms') r WHERE r->>'operatorId' = p.operator_id AND p.tables::jsonb ? (r->>'id') AND NOT p.lanes::jsonb ? (r->>'presentationLaneId');
```

**Efter Studio 023 (Jakob): ompublicera paketen.** Paketraderna är oföränderliga, så ingen DML fyller i `rooms` i gamla versioner. `tools/republish-rooms.mjs` publicerar varje bolag vars nuvarande paket saknar `rooms` som pkg+1 genom produktens skrivare, med bordens spelbord ur administrationsdokumentet. Frysta `branding`, `lanes`, `games` och tables bevaras. Öppna utseendeutkast behåller sina val och flyttas till den nya basrevisionen utan att publiceras; spelinställningsutkast för samma bolag och basrevision sparas om i Admin (antalet visas). Verktyget kräver både 023 i ledgern och en synlig `rooms`-kolumn innan något bolag behandlas. En andra körning publicerar inget när alla aktuella paket har `rooms`.

Kör **preview först**, verifiera resultatet och kör sedan produktion. Använd den aktuella miljöns anslutning i `CROUPIER_GAME_DATABASE_URL`; sätt scope via `CROUPIER_STUDIO_ENVIRONMENT_ID` och `CROUPIER_STUDIO_WORKSPACE_ID`. Kontrollera den utskrivna målraden mot tabellen, inklusive rollen. Bekräftelsen binds till databasen och scopet som verktyget faktiskt läser.

| Miljö | Databas / roll | Environment / workspace | `CROUPIER_REPUBLISH_CONFIRM` vid `--apply` |
|---|---|---|---|
| Preview | `croupier_staging` / `croupier_staging_app` | `staging_k06_k07` / `croupier` | `croupier_staging/staging_k06_k07/croupier` |
| Produktion | `croupier_game` / `croupier_game` | `production` / `croupier` | `croupier_game/production/croupier` |

```powershell
node tools/republish-rooms.mjs                       # standard: provkörning, ingen skrivning
node tools/republish-rooms.mjs --dry-run             # samma; --operator <id> begränsar bolagen
# Kontrollera målrad och bolag, och att de berörda borden är tomma.
# Sätt CROUPIER_REPUBLISH_CONFIRM i denna terminal till rätt värde i tabellen.
node tools/republish-rooms.mjs --apply               # kräver exakt målbekräftelse
node tools/check-migration-readiness.mjs             # stderr: paket utan rooms: N, per scope
Remove-Item Env:CROUPIER_REPUBLISH_CONFIRM -ErrorAction SilentlyContinue
```

**Kontroll av tomma bord är manuell före varje `--apply`:** kontrollera att inga spelare är anslutna och inga spel pågår i de berörda borden. Verktyget kan inte intyga detta. Varje pkg+1 ger anslutna spelare 1008 och en ny socket. Provkörningen kör inte `publishWithin`; den kan härleda spelbord men garanterar inte att skarp publicering godkänns. Om Admin hinner publicera efter läsningen nekar revisionskontrollen just det bolaget (`studio_conflict`); andra bolag fortsätter. Varje bolags resultat skrivs direkt.

Ett bolag vars bord saknas i dokumentet hoppas över och står kvar i `paket utan rooms: N`. Readiness räknar bara senaste paketet per environment/workspace/bolag och visar N per scope; detta är information, ingen extra readiness-spärr. Exit 0 betyder slutförd körning, även med överhoppade bolag. Exit 1 betyder minst ett misslyckat bolag; läs raderna och provkör igen efter rättning. Exit 2 betyder nekad eller avbruten körning (exempelvis fel bekräftelse, saknad kolumn eller databasfel); tidigare utskrivna publiceringar kan redan vara sparade. Kontrollera raden för det aktuella scopet före nästa miljö.

**Verifierad dataflytt 30 oktober 2026.** Preview fick fyra nya publiceringar med sex spelbord, produktion nio med fyra spelbord. Paketens gamla innehållshashar, exakta rumsidentiteter/status, fryst innehåll samt utkast och publiceringshistorik bevarades. Före livekörning gjordes backupgrenar och prov i separat produktionsklon. Orkestratorns driftkvitton ligger lokalt i `C:/Users/jakob/dev/scoutgaming-recovery/2026-11-03/.cache/l3-closeout-20261030`; dessa är inte ett check-in-register. Runtimeprovet jämförde både läsare mot samma klon: samtliga tre konfigurerade spelbord gav samma selection/configuration, med äldre källrevisioner 10 respektive 13. Dragan-test saknade konfiguration redan före ändringen.

Previewprojektet heter nu `scoutgaming-preview` (`red-violet-36066351`), main-gren `br-plain-voice-b9yu49xi`, databas fortfarande `croupier_staging`. DDL körs med befintliga tabellägaren `croupier_staging_migrator`; runtime-rollen `croupier_staging_app` används för republish. Runtime-rollen har inte DDL-ägarskap. Hemligheter ingår aldrig i kvittona eller Git.

Efter deployment av paketläsarna kan det gamla fältet tas bort genom Studio-repositoryts vanliga CAS: läs `administration`, spara samma projicerade `value` med dess `expectedRevision` och namngiven systemaktör. Repositoryt lagrar bara övriga fält, behåller det ursprungliga dokumentet i `document_history` och skapar inget nytt paket. Verifiera oförändrade publiceringar och spelbord före/efter. Export av aktuella dokument utelämnar rumsprojektionen; import av äldre dokument med spelbord nekas, så återställning kan inte återöppna spelbord. Historiska paket och dokumenthistorik skrivs aldrig om. En återställning av äldre schema/data kräver 023 och den uttryckliga pkg+1-migreringen innan de strikta läsarna aktiveras.

Isolerade PostgreSQL-prov täcker målbekräftelse, saknad kolumn utan skrivning, idempotens, basrevisioner, Admin-publicering mellan läsning och lås samt atomisk rumsändring och dokumentrensning. PGlite visar committad interfoliering och CAS, inte låskonkurrens mellan nätverksanslutningar. Previews schema skiljer sig från produktionen; ett restoreprov där bevisar inte produktionens schema.

## Lissabon-kontraktion (J09, `011-retire-lissabon.sql`)

`ops/neon-game/011-retire-lissabon.sql` tar bort de tomma tabellerna `lissabon_profiles` och `lissabon_profile_sessions` och skriver ledgerraden `game-011-retire-lissabon`. Ingen kod läser eller skriver tabellerna. Den ingår inte i startup eller deploykrav. I O03 kördes den 2026-10-28 av orkestratorn med Jakobs uttryckliga ja, utan skrivarstopp (D1), efter backupgrenen och restoreprovet ovan: förkontrollen ca 14:19Z (exit 0, ROLLBACK), sedan transaktionen (exit 0, COMMIT, ledgerraden 14:21:48Z). Efteråt finns lissabon-tabellerna inte, katalogen har 74 tabeller och `/__cloud/health` svarar 200. SQL, manifest och evidens står med hashar i [O03-kvittot](https://github.com/Jakeminator123/scoutgaming/blob/a05917c3a05f23963006fc4e778f9c4ac8bbadcf/docs/2026-10-28-O03-RELEASE-ACCEPTANCE.json), blocket `ddl` i den daterade Git-versionen.

`node tools/prepare-lissabon-retirement.mjs --evidence <privat-json>` bygger manifestet offline (`--readiness-sql` för förkontroller med ROLLBACK, `--sql` för hela transaktionen); verktyget ansluter aldrig till databasen. Evidensfilen binder `database`, `role`, `releaseSha`, `rollbackSha`, `consumerInventorySha256`, `backupSha256` och `restoreReceiptSha256`. Rollen måste vara schemaägaren `croupier_game`, och inga händelsetriggers får finnas. Förkontrollerna nekar fel ägare, ändrad produktchecksumma, icke-tomma tabeller och okända beroenden; låsen hålls genom transaktionen med `lock_timeout` 2 s. `DROP` låser `croupier_game.players` kort för de främmande nycklarnas triggrar, så spelarfrågor väntar högst två sekunder eller så avbryts transaktionen utan ändring. CI provar vägen med `node tools/run-shared-table-qa.mjs --lissabon-retirement --postgres-bin /usr/lib/postgresql/16/bin`.

Återgång behövs inte. Skulle en okänd konsument dyka upp återskapas tabellerna framåt ur `product-schema.sql` och ledgerraden tas bort, i en transaktion och med Jakobs beslut.

**BO-tabellerna står kvar** (D2, struket ur O03). `croupier_game.bo_game_handoffs`, `croupier_auth.bo_lab_handoffs` och `croupier_auth.lab_sessions` har konsumenter: Admin raderar handoffrader när en spelare spärras, stängs eller får nytt lösenord och när personal ändras, och `lab_sessions` lagrar partnerportalens sessioner. Avvecklingen kräver först en kodändring utan konsumenterna, sedan en egen spelmigrering i samma form som 011; `lab_sessions` behålls.

## Blob och media

- Neon äger identiteter och bindningar, Blob äger bytes. Lagringsgränsen och sökvägarna står i [BLOB-NEON](../storage/BLOB-NEON.md).
- Original raderas inte som bieffekt av import. Ta bort är ett steg utan papperskorg (Q7) och går genom serverns raderingskontroll; bytes i Blob raderas sist via referensgrinden (`pending` → exakt objekt → `deleted`) och bara när inget annat refererar dem ([BLOB-NEON › Radering](../storage/BLOB-NEON.md#radering)). Ledger, journal och publiceringshistorik raderas aldrig. Uttryckligt beställd avveckling av original följer [avvecklingsordningen](../storage/BLOB-NEON.md#avveckling-av-produktdata-och-original).
- En återställd databas pekar på samma Blob-objekt. Kontrollera att objekten finns (HEAD och SHA-256 mot registret) innan spelbord öppnas igen. Restoreproven omfattar inte Blob.
- Preview har eget Blob-lager `store_7E06N1P4w9Mu1dZD` där godkänt material (bakgrunder, bord, dealerklipp) får finnas, laddat via produktens egna uppladdnings- och publiceringsvägar. Produktionens Blob-token kopieras aldrig dit och inga riktiga spelardata förs över (Jakobs beslut 2026-10-28).

## Media och regression

`media/` i repot är käll- och granskningsmaterial och ett ofullständigt importunderlag, inte produktens register eller en återställningskälla. Runtimekatalogen återställs med Neon-backupen; repoimporten lägger bara till rader och nekar en plan som skulle ta bort eller ändra lagrade rader. `media/layout.json` binder gamla sökvägar, publika URL:er, storlek och hash till spelets kvarvarande filer; `media/blob-index.json` listar deras Blob-sökvägar `croupier/media/<logisk-katalog>/<id>/<sha256>.<ext>`.

Varje talad replik är ett paket: exakt text, ljud, video, frameindex, kalibrering och mänskligt godkännande. Ny ljud- eller videohash ogiltigförklarar tidigare godkännande. Bygg ersättningstagningar i separat staging och ta aldrig bort kalibrering eller godkännande från en godkänd tagning för att få in nya bytes. Hash, vågform, testpass eller första munrörelse godkänner inte läppsynk; det gör Jakob. Uppspelningskontrakten står i [PRESENTATION-RUNTIME](../media/PRESENTATION-RUNTIME.md).

## Director och Gateway

`tools/backup-render-state.mjs` har profilerna `director` och `gateway` och kopierar diskens filer som exakta bytes med hash före och efter. Den vägrar länkar och specialfiler och kontrollerar att det aktiva söklagret `companion-search.json` är komplett. Pensionerade `companion.json`/SQLite-filer kopieras som opaka bytes; de återaktiverar ingen kod.

1. Stoppa tjänstens skrivare (suspendera tjänsten). `--quiesced yes` är din försäkran, inte en mätning.
2. Ta snapshoten och flytta den till en privat plats utanför Render och Git; `/tmp` i containern är flyktig:
   ```sh
   node tools/backup-render-state.mjs backup --profile director --source /data/catalog --destination <privat-katalog> --quiesced yes
   ```
   Gateway: `--profile gateway --source /data/openclaw`.
3. Restore kräver stoppad tjänst, verifierad snapshot, rätt profil och tom monterad målrot: `node tools/backup-render-state.mjs restore --profile <director|gateway> --snapshot <snapshot> --destination <tom målrot> --quiesced yes`. Director återställs till `/data/catalog`, Gateway till `/data/openclaw`.
4. Verifiera katalogrevision, historik, kopierade bytes och att ett sparat sökkvitto återanvänds efter start och ytterligare en omstart.

Konton, saldo och sko återställs alltid från Neon, aldrig från dessa diskar. En extern fullbackup av de två diskarna är ännu inte gjord. Daterat bevis från 27 oktober: Director och Gateway körde `cc415cd8`; O03 deployade dem inte. Se [NEXT-AGENT](../NEXT-AGENT.md) för senare versionskvitton.

## Historiska arkiv

- SQLite-vägen är borttagen ur `main` (steg 1–7). Gamla SQLite-arkiv och product-snapshots läses bara i ett isolerat mål, med verktygen vid Git-SHA `89343a655a6a44dbe2553a83f02294312070dc01` (sista main före borttagningen) eller med `sqlite3`. De återställs aldrig över Neon och blir aldrig en andra skrivare.
- Den avvecklade produktdisken och den första Neon-importen har verifierade externa backuper på Jakobs dator (`CroupierBackups/production-disk-retirement-20261004` och `neon-game-20261002-132437`). De är historiska källor. Engångsimporten av diskbaserade taljournaler är avvecklad; taljournaler, tidigare försök och importkvitton återställs med Neon-backupen enligt stegen ovan.
- Git-historiken skrevs om en gång 12 oktober 2026 med Jakobs godkännande; originalet finns som verifierad bundle utanför Git. Klona den bara till en separat tom katalog och publicera aldrig gammal historik.

## Byggdelar och Node-versioner

Alla byggdelar använder samma Node, npm, Next, React, TypeScript och Tailwind enligt [versionsmatrisen](../../START-HERE.md#köra-och-testa).

| Källmapp | Ansvar | Installation |
| --- | --- | --- |
| `apps/admin/` | Admin, partnerportal, lobby, auth och medie-API (`/admin-app` är teknisk basePath) | `npm ci` |
| `apps/web/` | Startsida, `/game`, `/play/{game}` och transport till spelmotorn | `npm ci --ignore-scripts` |
| `apps/speech/` | Talingress (lång WebSocket) | `npm ci --ignore-scripts` |
| `services/game/` | Spelmotorn: kort, sko, saldo, utbetalningar; talets transport i `speech/` med motorns eget `ws` | `npm ci`; containern `npm ci --omit=dev` |
| `packages/server-transport/` | WebSocket-transport som `apps/web` och `apps/speech` kopierar in i sina träd | Via konsumenten |

Volta väljer version efter arbetskatalog: kontrollera `node -p process.version` i paketet innan installation eller test. Docker-imagerna pinnar samma Node-patch som Volta; Vercel väljer bara major via `engines.node` och installerar själv från låsfilerna.

Spelarens moduler på www.scoutgaming.tech byggs på Vercel ur `services/game/public` (`apps/web/tools/prepare-platform-ui.mjs`), medan spelets HTML hämtas från motorn. En återgång av bara den ena sidan ger nya moduler mot gammal motor eller tvärtom; kontrollera båda SHA:erna.

## Renklonprov och separata QA-förutsättningar

Ett oberoende prov utgår från en färsk GitHub-klon med egen `.git` och egna låsfilsinstallationer, utan gamla `node_modules`, byggfiler, env-filer eller privata data. Börja med en ren processmiljö (`PATH`, `NODE_OPTIONS`, `NODE_PATH`). Privata data som saknas i Git återställs inte för att få provet grönt.

Kör `node apps/admin/start.mjs --no-open` (skriver lobbyns adress, startar inget), byggena av `apps/admin`, `apps/studio` och `apps/web` och testsviterna. Flaggorna `--offline` och `--skip-build` är pensionerade och avvisas; äldre kvitton som nämner dem beskriver historik.

| Behov | Minsta åtgärd |
| --- | --- |
| PostgreSQL-prov | `node tools/studio-isolated-qa.mjs --download-postgres` (Linux/WSL, icke-root) eller `--postgres-bin <bin>`; spelmotorn över HTTP med `node tools/run-engine-qa.mjs --postgres-bin <bin>`. Verktygen skapar och tar bort egna kluster. |
| Modultester utan Postgres | PGlite via `test/fixtures/pglite-pool.mjs`; en session, bevisar inte låsning mellan anslutningar. |
| Webbläsarprov | Playwright och Chrome installeras separat; `CROUPIER_BROWSER_FIXTURE_MODULE` och `CROUPIER_BROWSER_FIXTURE_CHANNEL=chrome`. Överhoppade prov redovisas separat. |
| Riktig acceptans | Preview (syntetiska konton, godkänt material samt Jakobs speglade inloggningar), aldrig produktionen eller Johns Bet. |

En `--single-branch`-klon hämtar bara `main`; lägg till den egna branchen med `git remote set-branches --add origin <branch>` före push.

## Preview

Den tidigare stagingen behålls efter O03 som preview, se [START-HERE](../../START-HERE.md#preview). Sedan 2026-10-29 är branchen `preview` källan: Vercel-projektet `scoutgaming-preview` (preview.scoutgaming.tech) deployar den automatiskt och Render-tjänsten `scoutgaming-preview-engine` (adressen `croupier-k06-k07-staging.onrender.com`) byggs från den; pre-push-hooken tillåter bara fast-forward av `preview`, så en kodåtergång där görs framåt (revert på en `jakob/*`-branch med PR mot `preview`, eller synk från `main` enligt leveransreglerna), aldrig med force-push. Neon-projektet heter `scoutgaming-preview` (`red-violet-36066351`); databas-, roll- och Render-värdnamn behåller sina staging-identiteter. Kvarvarande restoremål bedöms separat enligt nedan. Nästa restoreprov görs mot ett nytt tomt mål; produktionsdata kopieras aldrig till preview.

## Kvar att bedöma för gallring

Inventeringen den 29 oktober identifierade följande kandidater. Detta är underlag för en ny läsning, inte ett besked om att de fortfarande finns eller är säkra att radera. Kontrollera aktiva anslutningar, behörigheter, ägarskap och återställningsbehov före Jakobs uttryckliga beslut; dokumentstädning ger inget mandat att ändra databasen.

| Miljö | Kandidater från inventeringen |
| --- | --- |
| Neon produktion | QA-rollerna `croupier_game_qa`, `croupier_studio_qa_abc92154cb15`; grenarna `backup-before-008-010-20261027`, `backup-ren-start-20261028`, `backup-before-o03-20261028`, `o03-restore-proof` och deras endpoints |
| Neon preview | Databaserna `croupier_staging_restore`, `croupier_staging_restore_o02` och Marketplace-standarden `neondb`; den aktiva appdatabasen är `croupier_staging` |

Den avsiktliga rollen `kevin_migration_readonly` ingår inte i städlistan. Radera ingen gren som fortfarande är enda återställningsunderlaget.

**Avslutskontroll 31 oktober:** appdatabaserna mätte 23,58 MiB i produktion och 20,70 MiB i preview; ingen akut lagringsrensning rekommenderades. Restore-databaserna ovan fanns kvar. De två nya `backup-l3-rooms-20261030` har automatiskt utgångsdatum 7 november 00:59 svensk tid; sex övriga backup-/restoregrenar saknade TTL. Inga databasresurser raderades eller ändrades. [Incidentrapportens Neon-avsnitt](../incidents/2026-10-31-repository-history.md) skiljer befintlig anropsstyrd gallring från dokument-/spelhistorik som fortsatt kan växa. `tools/retention-policy.json` gäller lokala filer, inte Neons tabeller.
