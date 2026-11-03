# Databasroller i Neon

Jakobs beslut 3 november 2026: produktionens runtime och CI ska inte längre ansluta med databasens ägarroll. Varje miljö får tre roller med skilda uppgifter. SQL-filerna i [`ops/neon-game/roles/`](../../ops/neon-game/roles/01-roles.sql) och [`ops/neon-studio/roles/`](../../ops/neon-studio/roles/01-grants.sql) gör uppdelningen; [provet](../../test/storage/database-roles.mjs) kör dem oförändrade på PGlite. Inga lösenord står i Git. Bytet i Neon, Render, Vercel och GitHub gör Jakob enligt stegen nedan.

Läget före bytet (miljögenomgången 2026-11-03): Render `croupier-v3` och Vercel `scoutgaming` ansluter som `croupier_game`, som äger databasen, schemana och nästan alla tabeller. GitHub-secreten `CROUPIER_GAME_DATABASE_URL` för readiness har samma ägarroll och `CROUPIER_PREVIEW_DATABASE_URL` har previews approll, som kan skriva. Repot är publikt. Ett äldre fynd om att `READONLY_USE` kan skriva är inte återkontrollerat.

## Roller

| Roll | Rättigheter | Används av |
| --- | --- | --- |
| Migrator: `croupier_game` (produktion), `croupier_staging_migrator` (preview) | Äger databasen, schemana och tabellerna; kör all DDL och skriver migreringsledgrarna. Inga nya rättigheter. | Jakob lokalt: `tools/check-migration-readiness.mjs --apply`, de renderade `ops/neon-game`-migreringarna (`{{role}}` är migratorn) och rollfilerna. Aldrig runtime eller CI efter bytet. |
| App: `croupier_game_app`, `croupier_staging_app` | `CONNECT`, `USAGE` på `croupier_auth`, `croupier_game` och `croupier_studio`, och per tabell exakt matrisen nedan. Ingen `CREATE`, `TRUNCATE`, `REFERENCES` eller `TRIGGER` och inget ägarskap. | `CROUPIER_GAME_DATABASE_URL` i Render-motorn och Vercel-Studio i respektive miljö; Jakobs DML-verktyg `tools/republish-rooms.mjs` och runnarna i `ops/neon-studio`. |
| Läs: `croupier_game_readonly`, `croupier_staging_readonly` | `CONNECT`, `USAGE` på `croupier_game` och `croupier_studio`, `SELECT` på båda `storage_migrations` och på `croupier_studio.operator_packages`. Skrivskyddade transaktioner som standard. | GitHub-secrets för readiness och granskning med [`verify.sql`](../../ops/neon-game/roles/verify.sql), till exempel av `READONLY_USE`. |

Neons egna roller (`neondb_owner`, `neon_superuser`, `cloud_admin`) och Kevins `kevin_migration_readonly` ändras inte av filerna. `neondb_owner` skapar de nya rollerna. Skapa aldrig app- eller läsrollen i Neon-konsolens Roles-vy eller via Neons API: sådana roller blir medlemmar i `neon_superuser` och får därmed läsa och skriva allt. `01-roles.sql` nekar en sådan roll.

Namnen är dagens. Miljöarkitekten äger bytet till `scoutgaming_<miljö>_migrator`, `_app` och `_readonly`. Ett namnbyte ändrar namnlistan överst i varje rollfil och i provet, inte matrisen.

### Appens matris

`SELECT` på varje tabell som koden läser. Skrivningar enligt kodens SQL: `FOR UPDATE` och `FOR SHARE` kräver `UPDATE`, och en upsert (`ON CONFLICT DO UPDATE`) kräver `UPDATE`. Triggerfunktioner körs med anroparens rättigheter (`bump_auth_epoch` skriver `bo_auth_epochs`, plånbokens triggrar uppdaterar `players`). Identitetskolumner behöver ingen rättighet på sin sekvens.

| Rättigheter | Tabeller |
| --- | --- |
| `SELECT` | båda `storage_migrations` |
| `SELECT, INSERT` | `croupier_game`: `transactions`, `player_admin_events`, `partner_rounds`, `partner_players`, `partner_idem`, `player_chat_memory_meta`, `shared_table_audit`, `shared_table_configs`, `shared_table_receipts`, `shared_table_ticks`. `croupier_studio`: `audit_events`, `document_history`, `fullfile_budget_policies`, `fullfile_reservations`, `gpu_reservations`, `moving_speech_bindings`, `moving_speech_budget_amendments`, `operator_materials` |
| `SELECT, INSERT, UPDATE` | `croupier_auth`: `api_keys`, `bo_auth_epochs`. `croupier_game`: `players`, `blackjack_tables`, `native_presentations`, `player_accounts`, `craig_player_links`, `player_probe_profiles`, `roulette_tables` och alla `shared_table_*` utom de fyra ovan. `croupier_studio`: `documents`, `media_records`, `forge_dealers`, `forge_jobs`, `gpu_budget_policies`, `gpu_sessions`, `moving_drift_control`, `runtime_media_catalogs`, `speech_execution_leases`, `speech_reply_records`, `speech_requests` |
| `SELECT, INSERT, DELETE` | `croupier_auth`: `lab_sessions`, `tokens`. `croupier_game`: `preview_sessions`, `player_probe_facts`, `player_probe_rounds`, `player_probe_sources`, `shared_wallet_hands`. `croupier_studio`: `operator_packages`, `operator_audit_events`, `operator_branding_drafts`, `operator_ai_attempts` (bara vid permanent radering av ett bolag) |
| `SELECT, INSERT, UPDATE, DELETE` | `croupier_auth`: `meta`, `users`. `croupier_game`: `player_sessions`, `player_chat_memory_profiles`, `player_chat_memory_requests`, `player_probe_attempts`, `player_probe_sessions`, `shared_wallet_reservations`. `croupier_studio`: `operators`, `operator_roles`, `operator_memberships`, `operator_material_policies` |
| `SELECT, DELETE` | `croupier_auth.bo_lab_handoffs`, `croupier_game.bo_game_handoffs` (bara rensning) |
| inga | `croupier_game.lissabon_*` (avvecklade, finns kvar i preview tills game-011), `croupier_studio.operator_qa_*` (ingen kod) |

Spelets plånboksjournal `transactions`, Studios `audit_events` och `document_history` och publicerade paket kan alltså inte ändras av runtime. Matrisen står i [`03-grants.sql`](../../ops/neon-game/roles/03-grants.sql) (databasen, `public`, `croupier_auth`, `croupier_game`), i [Studios fil](../../ops/neon-studio/roles/01-grants.sql) och i fråga 5 i `verify.sql`. Provet kontrollerar att de tre kopiorna stämmer, att matrisen är exakt det koden läser och skriver, och att varje tabell som migreringarna skapar har en rad.

### Framtida tabeller

Studios migreringar får inte innehålla `GRANT` (`ops/neon-studio/migrations.mjs` nekar dem), och spelets migreringar beviljar inget. Därför sätter rollfilerna default privileges för migratorn i de tre schemana: en ny tabell ger appen `SELECT, INSERT, UPDATE, DELETE` och en ny sekvens `USAGE`; läsrollen får inget. Studios runner kräver inte migratorn, och Studio 016 kördes som `neondb_owner` i produktionen, så Studios fil ger samma default privileges för den roll som kör den; i produktionen alltså även `neondb_owner` i `croupier_studio`. Spelets migreringar nekar redan allt utom ägaren. Det täcker en migrering som körs innan matrisen hunnit uppdateras, till exempel Studio 016 i preview, som i dag saknar grant. Lägg sedan till tabellens rad i de tre matriserna i samma PR som migreringen och kör `03-grants.sql` eller Studios fil igen: de snävar in till raden. En tabell utan rad lämnas orörd och namnges i en `NOTICE`.

## Filer och körordning

| Fil | Körs som | Gör |
| --- | --- | --- |
| [`ops/neon-game/roles/verify.sql`](../../ops/neon-game/roles/verify.sql) | `neondb_owner` eller läsrollen | Tio läsfrågor med förväntat utfall före och efter. Fråga 5 visar bara avvikelser mot matrisen och ska vara tom efteråt. Fråga 10 körs inloggad som läsrollen. |
| [`ops/neon-game/roles/01-roles.sql`](../../ops/neon-game/roles/01-roles.sql) | `neondb_owner` | Skapar saknade roller utan lösenord, sätter läsrollens skrivskydd och nekar en app- eller läsroll med utökade attribut, medlemskap eller ägda objekt. |
| [`ops/neon-game/roles/02-password.sql`](../../ops/neon-game/roles/02-password.sql) | `neondb_owner` | Sätter ett lösenord per körning; nekar orörda platshållare och korta lösenord. Använd helst psql `\password <roll>`, som bara skickar SCRAM-hashen; nekar Neon ett förhashat lösenord används filen. |
| [`ops/neon-game/roles/03-grants.sql`](../../ops/neon-game/roles/03-grants.sql) | migratorn | Databas, `public`, `croupier_auth` och `croupier_game`: anslutning, schema-`USAGE`, matrisen och default privileges. Tar bort `CREATE` på `public` från `PUBLIC`. |
| [`ops/neon-studio/roles/01-grants.sql`](../../ops/neon-studio/roles/01-grants.sql) | migratorn, i produktionen även `neondb_owner` | `croupier_studio`. Ändrar bara tabeller som den körande rollen äger. I produktionen ägs `moving_drift_control` av `neondb_owner` (Studio 016), så filen körs en andra gång som den rollen. |

Filerna väljer namnen efter `current_database()` (`croupier_game` eller `croupier_staging`) och nekar andra databaser, även restore-databaserna. De är idempotenta och atomiska: ett fel lämnar allt som före körningen. `lock_timeout` är 5 sekunder. Kör dem i Neon-konsolens SQL-redigerare med rätt gren, databas och roll, eller med psql och rollens egen anslutning när konsolen inte erbjuder rollen (previews migrator är skapad med SQL). Spara inget lösenord i redigerarens historik.

Generera lösenord lokalt, till exempel `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`, och spara dem bara i lösenordshanteraren eller gitignorerad `.env.local`. En ny URL har samma värd och parametrar som dagens (pooler-värd, `sslmode=verify-full`); bara användare och lösenord byts.

## Stegplan

Preview först. Produktionen tas när preview har klarat sina kontroller. Gör runtimebytet i produktionen med tomma bord, som andra releaser.

### 1. Preview (`scoutgaming-preview`, gren `br-plain-voice-b9yu49xi`, databas `croupier_staging`)

1. Kör `verify.sql` som `neondb_owner` och spara utfallet privat. Förväntat: fråga 5 listar tabeller där `croupier_staging_app` har mer än matrisen; fråga 6 är tom.
2. Kör `01-roles.sql` som `neondb_owner`. Den skapar `croupier_staging_readonly`; `croupier_staging_app` och migratorn finns redan. Miljögenomgången visade att `croupier_staging_app` saknar medlemskap och utökade attribut. Nekar filen ändå med `roles_unsafe_role` är inget ändrat: stoppa och ta inte bort rollen, eftersom preview ansluter med den.
3. Sätt lösenord för `croupier_staging_readonly` (`\password croupier_staging_readonly` eller `02-password.sql`). Appens lösenord ändras inte.
4. Kör `03-grants.sql` och sedan `ops/neon-studio/roles/01-grants.sql` som `croupier_staging_migrator`.
5. Logga in som `croupier_staging_readonly` och kör `verify.sql`. Förväntat: fråga 5 tom, fråga 6 tre `SELECT`-rader, fråga 3 noll skrivbara tabeller för läsrollerna och fråga 10 `on`.
6. Runtime: previews approll heter som förut och dess URL behöver inte bytas, men den har nu exakt matrisen. Kontrollera `https://croupier-k06-k07-staging.onrender.com/__cloud/health`, logga in i preview-Admin, spara och publicera ett rum, spela en hand via lobbyn och ladda om. Läs Renders och Vercels loggar efter `permission denied`. Vill du samtidigt byta till pooler-värden enligt miljögenomgången gör du det i både Render `scoutgaming-preview-engine` och Vercel `scoutgaming-preview` och kontrollerar samma saker.
7. GitHub: sätt repository-secreten `CROUPIER_PREVIEW_DATABASE_URL` till läsrollens URL. Kör CI på `preview` (manuell körning eller push). Förväntat i jobbet `Studio migration readiness`: `"role":"croupier_staging_readonly"`.

Återställning i preview: ge tillbaka dagens breda rättigheter som migratorn, `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA croupier_auth, croupier_game, croupier_studio TO croupier_staging_app;` och sedan `REVOKE INSERT, UPDATE, DELETE ON croupier_game.storage_migrations, croupier_studio.storage_migrations FROM croupier_staging_app;`. Rätta matrisen i repot innan filerna körs igen. Secreten återställs till den tidigare URL:en.

### 2. Produktion (`croupier-production`, gren `br-flat-fog-b161a6r8`, databas `croupier_game`)

1. Skapa en backupgren i Neon, till exempel `backup-before-roles-<datum>`.
2. Kör `verify.sql` som `neondb_owner` och spara utfallet privat. Förväntat: fråga 5 visar alla tabeller med `app_exists = false`, fråga 4 att `croupier_game` äger allt utom `moving_drift_control`. Fråga 3 visar om `READONLY_USE` finns och kan skriva (se avsnitt 3).
3. Kör `01-roles.sql` som `neondb_owner`. Den skapar `croupier_game_app` och `croupier_game_readonly`.
4. Sätt lösenord för båda.
5. Kör `03-grants.sql` och Studios fil som `croupier_game`, och Studios fil en gång till som `neondb_owner`. Den första körningen av Studios fil namnger `moving_drift_control` i en `NOTICE`; den andra beviljar den.
6. Logga in som `croupier_game_readonly` och kör `verify.sql`. Förväntat som i preview, och fråga 4 oförändrad.
7. Render `croupier-v3`: sätt `CROUPIER_GAME_DATABASE_URL` till approllens URL. Env-ändringen startar en deploy. Kontrollera `https://croupier-v3.onrender.com/__cloud/version` och `/__cloud/health`, spela en hand och läs loggen efter `permission denied`.
8. Vercel `scoutgaming`: sätt `CROUPIER_GAME_DATABASE_URL` (Production, Sensitive) till samma URL och gör om den senaste produktionsdeployen (Redeploy), eftersom en ny variabel bara gäller nya deployer. Kontrollera Admin-inloggning, spara och publicera, lobbyn och `/game?game=blackjack`.
9. GitHub: sätt repository-secreten `CROUPIER_GAME_DATABASE_URL` till läsrollens URL. Kör CI manuellt på `main`. Förväntat: `"role":"croupier_game_readonly"` och samma `applied`/`pending` som förut.
10. När produktionen har gått stabilt ett dygn: byt lösenord för `croupier_game` (Neon-konsolens Reset password om rollen är konsolhanterad, annars `02-password.sql`) och spara den nya migrator-URL:en bara lokalt. Då slutar alla gamla kopior av ägar-URL:en att fungera.

Återställning i produktionen: sätt tillbaka den gamla URL:en i Render och Vercel (och i GitHub-secreten) och gör om deployen. Ägarrollen har kvar alla rättigheter, och de nya rollerna stör inte. Efter steg 10 behövs den nya migrator-URL:en för samma återställning. En saknad rättighet rättas som `croupier_game` med en enda `GRANT` och en rad i matrisen i samma PR.

### 3. READONLY_USE och andra läsroller

Fråga 3 i `verify.sql` visar varje roll vars namn innehåller `readonly`, med antal skrivbara tabeller, `CREATE` på scheman, `pg_write_all_data` och medlemskap i `neon_superuser`.

- Finns ingen rad för `READONLY_USE` är rollen borta; stäng fyndet i [NEXT-AGENT](../NEXT-AGENT.md).
- Har rollen skrivbara tabeller, `write_all` eller `neon_superuser` är fyndet bekräftat. CI använder nu den nya läsrollen, så ta bort `READONLY_USE` i Neon-konsolens Roles-vy (en konsolskapad roll hanteras där). Kontrollera först med fråga 4 att den inte äger något.
- `kevin_migration_readonly` behålls enligt Jakobs beslut 2026-10-27. Visar den skrivrättigheter rapporteras det till Jakob; rollfilerna ändrar den inte.

## Migreringar och readiness efter bytet

- `tools/check-migration-readiness.mjs` läser båda ledgrarna och katalogen i en `REPEATABLE READ READ ONLY`-transaktion och räknar paket utan rum i `operator_packages`. Den behöver bara `SELECT` på de tre tabellerna; att migratorn äger ledgern spelar ingen roll. Rapportraden visar den anslutna rollen, så CI-loggen visar läsrollen.
- `--apply` körs bara med migratorns URL i Jakobs terminal (`CROUPIER_MIGRATION_CONFIRM=apply-pending`). Med läs- eller approllen nekar PostgreSQL redan första `CREATE` och ledgern är oförändrad (provat). Spelets migreringar renderas med `{{role}}` = migratorn, och deras förkontroll kräver att `current_user` och `session_user` är ägaren.
- Efter en migrering som skapar en tabell: lägg till raden i matriserna och kör rollfilerna igen (avsnittet Framtida tabeller).
- Läsrollen räcker bara för readiness och `verify.sql`. Atlas läsexport läser fler tabeller och använder approllen, som exporten redan kör i en skrivskyddad transaktion. Skrivande dataverktyg använder approllen.

## Kvar utanför filerna

- `TEMPORARY` på databasen ärvs från `PUBLIC`. Att ta bort det skulle påverka alla roller, så filerna ändrar det inte; tillfälliga tabeller når inga sparade data. `default_transaction_read_only` kan stängas av i en session och är bara ett skydd ovanpå rättigheterna.
- I produktionen ligger tillägget `pg_stat_statements` i schemat `croupier_game`. Dess vyer är läsbara för `PUBLIC` och visas därför inte som avvikelser i `verify.sql`.
- Admin-assistentens schemainventering läser `information_schema.tables`, som bara visar tabeller den anslutna rollen har rättigheter på. Efter bytet syns inte de oanvända `operator_qa_*` och `lissabon_*` där.

## Vad provet visar och inte visar

[`test/storage/database-roles.mjs`](../../test/storage/database-roles.mjs) körs i sviten `database` (`sh .githooks/pre-commit-full database`). Det bygger båda miljöerna på PGlite (PostgreSQL 18) med migratorn som ägare och dagens avvikelser (produktionens `moving_drift_control` ägd av `neondb_owner`, previews breda approll) och kör sedan filerna i dokumenterad ordning, två gånger. Det visar exakt matris och idempotens, att PostgreSQL nekar allt utanför matrisen och all DDL, motorns skrivvägar (spelare, saldo, nativt bord, BO-konto med triggern, Partner-API, sessioner, chattminne och probe), en spelad hand vid delat bord, Studios paketpublicering och startkontroll, readiness som läsroll och `--apply` som nekas, och default privileges för en ny tabell. Det visar inte inloggning, lösenord, Neons pooler eller rollens `ALTER ROLE ... SET`, som gäller vid inloggning; det kontrollerar `verify.sql` i Neon.
