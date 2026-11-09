# Databasroller i Neon

Jakobs beslut 3 november 2026: produktionens runtime och CI ska inte längre ansluta med databasens ägarroll. Varje miljö får tre roller med skilda uppgifter. SQL-filerna i [`ops/neon-game/roles/`](../../ops/neon-game/roles/01-roles.sql) och [`ops/neon-studio/roles/`](../../ops/neon-studio/roles/01-grants.sql) gör uppdelningen; [provet](../../test/storage/database-roles.mjs) kör dem oförändrade på PGlite. Inga lösenord står i Git. Bytet i Neon, Render, Vercel och GitHub gör Jakob enligt stegen nedan.

Läget före bytet (miljögenomgången 2026-11-03): Render `croupier-v3` och Vercel `scoutgaming` ansluter som `croupier_game`, som äger databasen, schemana och nästan alla tabeller. GitHub-secreten `CROUPIER_GAME_DATABASE_URL` för readiness har samma ägarroll och `CROUPIER_PREVIEW_DATABASE_URL` har previews approll, som kan skriva. Repot är publikt. Ett äldre fynd om att `READONLY_USE` kan skriva är inte återkontrollerat.

## Roller

| Roll | Rättigheter | Används av |
| --- | --- | --- |
| Migrator: `croupier_game` (produktion), `croupier_staging_migrator` (preview), `scoutgaming_main_migrator` (produktionens nya databas) | Äger databasen, schemana och tabellerna; kör all DDL och skriver migreringsledgrarna. Inga nya rättigheter. | Jakob lokalt: `tools/check-migration-readiness.mjs --apply`, de renderade `ops/neon-game`-migreringarna (`{{role}}` är migratorn) och rollfilerna. Aldrig runtime eller CI efter bytet. |
| App: `croupier_game_app`, `croupier_staging_app`, `scoutgaming_main_app` | `CONNECT`, `USAGE` på `croupier_auth`, `croupier_game` och `croupier_studio`, och per tabell exakt matrisen nedan. Ingen `CREATE`, `TRUNCATE`, `REFERENCES` eller `TRIGGER` och inget ägarskap. | `CROUPIER_GAME_DATABASE_URL` i Render-motorn och Vercel-Studio i respektive miljö; Jakobs DML-verktyg `tools/republish-rooms.mjs` och runnarna i `ops/neon-studio`. |
| Läs: `croupier_game_readonly`, `croupier_staging_readonly`, `scoutgaming_main_readonly` | `CONNECT`, `USAGE` på `croupier_game` och `croupier_studio`, `SELECT` på båda `storage_migrations` och på `croupier_studio.operator_packages`. Skrivskyddade transaktioner som standard. | GitHub-secrets för readiness och granskning med [`verify.sql`](../../ops/neon-game/roles/verify.sql), till exempel av `READONLY_USE`. |

Neons egna roller (`neondb_owner`, `neon_superuser`, `cloud_admin`) och Kevins `kevin_migration_readonly` ändras inte av filerna. `neondb_owner` skapar de nya rollerna. Skapa aldrig app- eller läsrollen i Neon-konsolens Roles-vy eller via Neons API: sådana roller blir medlemmar i `neon_superuser` och får därmed läsa och skriva allt. `01-roles.sql` nekar en sådan roll.

Produktionens nya databas `scoutgaming_main` i Neon-projektet `croupier-production` (planen Ren produktion; miljöstämpeln är fortsatt `production`) har rollerna `scoutgaming_main_migrator`, `scoutgaming_main_app` och `scoutgaming_main_readonly`. `croupier_game` och `croupier_staging` behåller sina namn. Rollerna för `scoutgaming_main` skapades 2026-11-05 i planens steg 2.3 enligt [stegplanen](#4-ny-databas-scoutgaming_main), och sedan steg 2.5 samma dag ansluter Render `croupier-v3` och Vercel `scoutgaming` som `scoutgaming_main_app` och GitHub-secreten som `scoutgaming_main_readonly`. En ny databas eller ett namnbyte ändrar namnlistan överst i varje rollfil, `ROLE_NAMES` i [`matrix.mjs`](../../ops/neon-game/roles/matrix.mjs) och provet, inte matrisen.

### Appens matris

`SELECT` på varje tabell som koden läser. Skrivningar enligt kodens SQL: `FOR UPDATE` och `FOR SHARE` kräver `UPDATE`, och en upsert (`ON CONFLICT DO UPDATE`) kräver `UPDATE`. Triggerfunktioner körs med anroparens rättigheter (`bump_auth_epoch` skriver `bo_auth_epochs`, plånbokens triggrar uppdaterar `players`). Identitetskolumner behöver ingen rättighet på sin sekvens.

| Rättigheter | Tabeller |
| --- | --- |
| `SELECT` | båda `storage_migrations` |
| `SELECT, INSERT` | `croupier_game`: `transactions`, `player_admin_events`, `partner_rounds`, `partner_players`, `partner_idem`, `player_chat_memory_meta`, `shared_table_audit`, `shared_table_configs`, `shared_table_receipts`, `shared_table_ticks`. `croupier_studio`: `audit_events`, `document_history`, `fullfile_budget_policies`, `fullfile_reservations`, `moving_speech_budget_amendments`, `operator_materials`, `operator_packages`, `operator_audit_events`, `operator_branding_drafts`, `operator_ai_attempts`, `studio_jobs`, `studio_job_cancellations` |
| `SELECT, INSERT, UPDATE` | `croupier_auth`: `api_keys`, `bo_auth_epochs`. `croupier_game`: `players`, `blackjack_tables`, `native_presentations`, `player_accounts`, `craig_player_links`, `player_probe_profiles`, `roulette_tables` och alla `shared_table_*` utom de fyra ovan. `croupier_studio`: `documents`, `media_records`, `forge_dealers`, `forge_jobs`, `gpu_budget_policies`, `gpu_reservations`, `gpu_sessions`, `moving_speech_bindings`, `moving_drift_control`, `runtime_media_catalogs`, `speech_execution_leases`, `speech_reply_records`, `speech_requests`, `operators`, `operator_roles`, `operator_memberships`, `operator_material_policies`, `operator_table_addresses`, `operator_portal_settings` (Studio 028) |
| `SELECT, INSERT, DELETE` | `croupier_auth`: `lab_sessions`, `tokens`. `croupier_game`: `preview_sessions`, `player_probe_facts`, `player_probe_rounds`, `player_probe_sources`, `shared_wallet_hands` |
| `SELECT, INSERT, UPDATE, DELETE` | `croupier_auth`: `meta`, `users`. `croupier_game`: `player_sessions`, `player_chat_memory_profiles`, `player_chat_memory_requests`, `player_probe_attempts`, `player_probe_sessions`, `shared_wallet_reservations` |
| `SELECT, DELETE` | `croupier_auth.bo_lab_handoffs`, `croupier_game.bo_game_handoffs` (bara rensning) |
| inga | `croupier_game.lissabon_*` (avvecklade, finns kvar i preview tills game-011), `croupier_studio.operator_qa_*` (ingen kod) |

Spelets plånboksjournal `transactions`, Studios `audit_events` och `document_history` och publicerade paket kan alltså inte ändras av runtime. Studios bolagstabeller har ingen `DELETE`; det gäller även spelbordens adresser och portalinställningarna (Studio 028, operatörsvägen), där ett gammalt namn ligger kvar som `previous` och bara släpps av Scoutgaming i ett senare paket, som då vidgar matrisen. Ta bort stänger ett bolag med `deletedAt` i en sista paketversion, och bolagsraden, roller, medlemskap, paket, journal och utkast blir kvar (Q7, [BLOB-NEON › Radering](../storage/BLOB-NEON.md#radering)). Matrisen står i [`03-grants.sql`](../../ops/neon-game/roles/03-grants.sql) (databasen, `public`, `croupier_auth`, `croupier_game`), i [Studios fil](../../ops/neon-studio/roles/01-grants.sql) och i fråga 5 i `verify.sql`. Provet kontrollerar att de tre kopiorna stämmer, att matrisen är exakt det koden läser och skriver, och att varje tabell som migreringarna skapar har en rad.

### Framtida tabeller

Studios migreringar får inte innehålla `GRANT` (`ops/neon-studio/migrations.mjs` nekar dem), och spelets migreringar beviljar inget. Därför sätter rollfilerna default privileges för migratorn i de tre schemana: en ny tabell ger appen `SELECT, INSERT, UPDATE, DELETE` och en ny sekvens `USAGE`; läsrollen får inget. Studios runner kräver inte migratorn, och Studio 016 kördes som `neondb_owner` i produktionen, så Studios fil ger samma default privileges för den roll som kör den; i produktionen alltså även `neondb_owner` i `croupier_studio`. Spelets migreringar nekar redan allt utom ägaren. Det täcker en migrering som körs innan matrisen hunnit uppdateras, till exempel Studio 016 i preview, som i dag saknar grant. Lägg sedan till tabellens rad i de tre matriserna i samma PR som migreringen och kör `03-grants.sql` eller Studios fil igen: de snävar in till raden. En tabell utan rad lämnas orörd och namnges i en `NOTICE`. När grant-filerna körs står i [releaseordningen](#releaseordning-för-rättigheter).

### Releaseordning för rättigheter

Efter bytet ansluter runtime med approllen, och Vercel deployar `main` automatiskt. En rättighet som koden behöver men approllen saknar ger `permission denied` (42501) i produktionen direkt efter merge. Därför gäller samma ordning som för scheman, tolerant kod → godkänd migrering → kravhöjning ([AGENTS.md](../../AGENTS.md#verifiering-och-säkerhet)):

**En PR som vidgar matrisen kräver att grant-filen körts i preview och produktion före merge.** Det gäller varje ny rättighet på en befintlig tabell (till exempel `UPDATE` på `croupier_studio.operator_materials`) och varje ny tabell som koden skriver till. Jakob kör PR-grenens `03-grants.sql` eller Studios fil som migratorn (och Studios fil som tabellens ägare när en annan roll äger tabellen) i preview, sedan i produktionen, och mergar därefter. Grenen måste innehålla aktuell `main` när filen körs: filen sätter exakt grenens matris, så en gren som ligger efter tar bort en vidgning som redan mergats. Två PR:er som vidgar matrisen mergas efter varandra, med `main` inmergad och filen körd igen före den andra. En vidgad rad är bakåtkompatibel: den gamla koden använder den inte. En PR som snävar in matrisen mergas först; grant-filen körs efter deployen, och fram till dess har approllen bara mer än matrisen.

Readiness kontrollerar regeln. `tools/check-migration-readiness.mjs` jämför matrisen i PR:ens checkout med approllens rättigheter i målmiljön (`has_table_privilege`, bara katalogläsningar, så läsrollen räcker) och rapporterar:

| Läge | Rapport | Utfall |
| --- | --- | --- |
| Approllen saknar en rättighet i matrisen på en befintlig tabell, `USAGE` på ett av de tre schemana eller `USAGE` på en serial-sekvens till en tabell med `INSERT` | `"grants":{"status":"checked","missing":["croupier_studio.operator_materials:UPDATE"]}` och ett meddelande som namnger grant-filerna | exit 1, `ready: false`: CI är röd tills grant-filen körts |
| Approllen har mer än matrisen | `roles_app_extra` på stderr | upplysning; efter en merge betyder det att grant-filen ska köras igen, och före merge att PR-grenen kanske ligger efter `main` |
| En tabell saknar matrisrad | `roles_app_unlisted` på stderr | upplysning |
| Approllen finns inte (produktionen före bytet) | `"status":"role_missing"` och `roles_app_missing` på stderr | upplysning |
| Annan databas än `croupier_game`, `croupier_staging` eller `scoutgaming_main` | `"status":"unknown_database"` | upplysning |

Tabeller som matrisen nämner men som inte finns (valfria migreringar som inte körts) ignoreras. Kontrollen kör i jobbet `Studio migration readiness`, som körs för varje PR med serverkod eller SQL och läser previews databas för PR:er mot `preview` och produktionens för övriga. Kör `01-roles.sql` och grant-filerna i samma pass: när approllen finns jämförs den.

## Studio-workerns roll

Studio-workern (`services/studio-worker`, [guide](../../services/studio-worker/README.md)) kör Studio-jobben ur kön i `croupier_studio.studio_jobs` (Studio 025) och har en egen, fjärde roll per databas: `scoutgaming_main_worker` i produktionen och `croupier_staging_worker` i preview. Den gamla databasen `croupier_game` får ingen. Approllen köar och läser (`SELECT, INSERT` på `studio_jobs` och `studio_job_cancellations`, raderna ovan); workerns roll hämtar med `SELECT … FOR UPDATE SKIP LOCKED` och uppdaterar status, livstecken och progress:

| Tabell | Workerns rättigheter |
| --- | --- |
| `croupier_studio.studio_jobs` | `SELECT, UPDATE` |
| `croupier_studio.studio_job_cancellations` | `SELECT` |
| allt annat i `croupier_studio`, `croupier_game`, `croupier_auth` och `public` | inget; `CONNECT` på databasen och `USAGE` på `croupier_studio`, ingen `CREATE` |

Default privileges ger rollen ingenting, så en ny tabell förblir stängd för den. Workern startar bara som sin egen roll (`assertWorkerRole` i `services/studio-worker/lib/config.mjs`). Rollens filer hör inte till de tre rollfilerna ovan och ändrar dem inte; readiness jämför bara approllen.

Ordning, efter Jakobs ja till 025 och före workerns första start:

1. `ops/neon-studio/roles/02-worker-role.sql` som `neondb_owner` i miljöns databas: skapar rollen utan lösenord och nekar en roll med medlemskap, utökade attribut eller ägda objekt.
2. Lösenord enligt [Lösenord](#lösenord) (punkt 3 för en SQL-skapad roll i Neon), URL:en bara i `.env.local` (till exempel `SCOUTGAMING_MAIN_WORKER_URL`, pooler-värd) och i Render-tjänstens `STUDIO_WORKER_DATABASE_URL`.
3. Studio 025 som migratorn (`node tools/check-migration-readiness.mjs --apply`), sedan Studios `01-grants.sql` igen, som snävar in approllen till matrisraderna, och `ops/neon-studio/roles/03-worker-grants.sql` som migratorn. Körs grant-filen före 025 namnger den tabellerna i en `NOTICE` och ger dem inget; kör den igen efter migreringen.

[Provet](../../test/storage/studio-job-queue.mjs) kör filerna i den ordningen på PGlite i `scoutgaming_main` och visar workerns exakta rättigheter, att approllen inte kan ändra status, att filen nekar `croupier_game` och en konsolskapad roll, och köns semantik. Att två workers med `SKIP LOCKED` får olika jobb utan att vänta visas på CI:s PostgreSQL i `tools/studio-isolated-qa.mjs`.

## Filer och körordning

| Fil | Körs som | Gör |
| --- | --- | --- |
| [`ops/neon-game/roles/verify.sql`](../../ops/neon-game/roles/verify.sql) | `neondb_owner` eller läsrollen | Tio läsfrågor med förväntat utfall före och efter. Fråga 5 visar bara avvikelser mot matrisen och ska vara tom efteråt. Fråga 10 körs inloggad som läsrollen. |
| [`ops/neon-game/roles/01-roles.sql`](../../ops/neon-game/roles/01-roles.sql) | `neondb_owner` | Skapar saknade roller utan lösenord, sätter läsrollens skrivskydd och nekar en app- eller läsroll med utökade attribut, medlemskap eller ägda objekt. |
| [`ops/neon-game/roles/02-password.sql`](../../ops/neon-game/roles/02-password.sql) | ingen | Bara en instruktion utan sats: lösenord sätts med psql `\password <roll>` eller Neons Reset password ([Lösenord](#lösenord)). |
| [`ops/neon-game/roles/03-grants.sql`](../../ops/neon-game/roles/03-grants.sql) | migratorn | Databas, `public`, `croupier_auth` och `croupier_game`: anslutning, schema-`USAGE`, matrisen och default privileges. Tar bort `CREATE` på `public` från `PUBLIC`. |
| [`ops/neon-studio/roles/01-grants.sql`](../../ops/neon-studio/roles/01-grants.sql) | migratorn, i `croupier_game` även `neondb_owner` | `croupier_studio`. Ändrar bara tabeller som den körande rollen äger. I `croupier_game` ägs `moving_drift_control` av `neondb_owner` (Studio 016), så filen körs en andra gång som den rollen där. |

Filerna väljer namnen efter `current_database()` (`croupier_game`, `croupier_staging` eller `scoutgaming_main`) och nekar andra databaser (`roles_unknown_database`), även restore-databaserna. De är idempotenta och atomiska: ett fel lämnar allt som före körningen. `lock_timeout` är 5 sekunder. Kör dem i Neon-konsolens SQL-redigerare med rätt gren, databas och roll, eller med psql och rollens egen anslutning när konsolen inte erbjuder rollen (previews migrator är skapad med SQL). Spara inget lösenord i redigerarens historik.

### Lösenord

Skriv aldrig ett lösenord i klartext i Neon-konsolens SQL-redigerare: produktionens `pg_stat_statements` sparar satstexten, och den syns för roller med `pg_read_all_stats`. Sätt lösenordet så att bara SCRAM-hashen når servern där Neon tillåter det (punkt 1 och 2), annars enligt punkt 3:

1. psql inloggad som `neondb_owner` i miljöns databas: `\password croupier_game_app`. psql frågar två gånger, hashar lokalt och skickar `ALTER ROLE ... PASSWORD 'SCRAM-SHA-256$...'`.
2. Nekar Neon den förhashade satsen: Reset password i Neon-konsolens Roles-vy, om rollen visas där, eller Neons API (`POST /projects/{project_id}/branches/{branch_id}/roles/{role_name}/reset_password`). Neon genererar lösenordet och visar det en gång; medlemskapen ändras inte.
3. För en roll som skapats med SQL nekar Neon båda (verifierat 2026-11-05 för rollerna i `scoutgaming_main`): punkt 1 med "Neon only supports being given plaintext passwords" och API:t i punkt 2 med `ROLE_PASSWORD_NOT_AVAILABLE`, eftersom rollen saknar lösenord. Vägen som fungerar: `neondb_owner` sätter ett lokalt genererat lösenord i klartext (`ALTER ROLE ... PASSWORD '...'`) från en lokal klient, inte i konsolens SQL-redigerare. Töm sedan genast statistiken i `croupier_game` och kör kontrollfrågan enligt stycket nedan; den ska ge 0. Statistiken är gemensam för grenens databaser, så tömningen tar även bort satserna som kördes i `scoutgaming_main`.

Generera ett eget lösenord lokalt, till exempel `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`, och spara lösenord bara i lösenordshanteraren eller gitignorerad `.env.local`. En ny URL har samma värd och parametrar som dagens (pooler-värd, `sslmode=verify-full`); bara användare och lösenord byts.

Efter punkt 3, och när en klartextsats ändå har körts av misstag (till exempel med en tidigare version av `02-password.sql`, en `DO`-sats med lösenordet), töm statistiken som tilläggets ägare; efter en oavsiktlig sats byts lösenordet dessutom igen. I produktionen ligger tillägget i schemat `croupier_game` i databasen `croupier_game` och ägs av `croupier_game`, men återställningsfunktionen får bara `neon_superuser` köra (`croupier_game` nekades med `permission denied` 2026-11-06). Kör därför `SELECT croupier_game.pg_stat_statements_reset();` som `neondb_owner` i databasen `croupier_game`. Kontrollera efteråt som samma roll att ingen klartextsats finns kvar: `SELECT count(*) FROM croupier_game.pg_stat_statements WHERE query ILIKE '%password%' AND query NOT LIKE '%SCRAM-SHA-256$%' AND query NOT ILIKE '%pg_stat_statements%';` ska vara 0. Frågan räknar inte de satser med SCRAM-hash som `\password` skickar.

## Stegplan

Preview först. Produktionen tas när preview har klarat sina kontroller. Gör runtimebytet i produktionen med tomma bord, som andra releaser.

### 1. Preview (`scoutgaming-preview`, gren `br-plain-voice-b9yu49xi`, databas `croupier_staging`)

1. Kör `verify.sql` som `neondb_owner` och spara utfallet privat. Förväntat: fråga 5 listar tabeller där `croupier_staging_app` har mer än matrisen; fråga 6 är tom.
2. Kör `01-roles.sql` som `neondb_owner`. Den skapar `croupier_staging_readonly`; `croupier_staging_app` och migratorn finns redan. Miljögenomgången visade att `croupier_staging_app` saknar medlemskap och utökade attribut. Nekar filen ändå med `roles_unsafe_role` är inget ändrat: stoppa och ta inte bort rollen, eftersom preview ansluter med den.
3. Sätt lösenord för `croupier_staging_readonly` med `\password croupier_staging_readonly` ([Lösenord](#lösenord)). Appens lösenord ändras inte.
4. Kör `03-grants.sql` och sedan `ops/neon-studio/roles/01-grants.sql` som `croupier_staging_migrator`.
5. Logga in som `croupier_staging_readonly` och kör `verify.sql`. Förväntat: fråga 5 tom, fråga 6 tre `SELECT`-rader, fråga 3 noll skrivbara tabeller för läsrollerna och fråga 10 `on`.
6. Runtime: previews approll heter som förut och dess URL behöver inte bytas, men den har nu exakt matrisen. Kontrollera `https://croupier-k06-k07-staging.onrender.com/__cloud/health`, logga in i preview-Admin, spara och publicera ett spelbord, spela en hand via lobbyn och ladda om. Läs Renders och Vercels loggar efter `permission denied`. Vill du samtidigt byta till pooler-värden enligt miljögenomgången gör du det i både Render `scoutgaming-preview-engine` och Vercel `scoutgaming-preview` och kontrollerar samma saker.
7. GitHub: sätt repository-secreten `CROUPIER_PREVIEW_DATABASE_URL` till läsrollens URL. Kör CI på `preview` (manuell körning eller push). Förväntat i jobbet `Studio migration readiness`: `"role":"croupier_staging_readonly"`.

Återställning i preview: ge tillbaka dagens breda rättigheter som migratorn, `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA croupier_auth, croupier_game, croupier_studio TO croupier_staging_app;` och sedan `REVOKE INSERT, UPDATE, DELETE ON croupier_game.storage_migrations, croupier_studio.storage_migrations FROM croupier_staging_app;`. Rätta matrisen i repot innan filerna körs igen. Secreten återställs till den tidigare URL:en. Readiness rapporterar då de breda rättigheterna som `roles_app_extra`, inte som fel.

### 2. Produktion (`croupier-production`, gren `br-flat-fog-b161a6r8`, databas `croupier_game`)

1. Skapa en backupgren i Neon, till exempel `backup-before-roles-<datum>`.
2. Kör `verify.sql` som `neondb_owner` och spara utfallet privat. Förväntat: fråga 5 visar alla tabeller med `app_exists = false`, fråga 4 att `croupier_game` äger allt utom `moving_drift_control`. Fråga 3 visar om `READONLY_USE` finns och kan skriva (se avsnitt 3).
3. Kör `01-roles.sql` som `neondb_owner`. Den skapar `croupier_game_app` och `croupier_game_readonly`.
4. Sätt lösenord för båda enligt [Lösenord](#lösenord), aldrig i klartext i en SQL-sats.
5. Kör `03-grants.sql` och Studios fil som `croupier_game`, och Studios fil en gång till som `neondb_owner`. Den första körningen av Studios fil namnger `moving_drift_control` i en `NOTICE`; den andra beviljar den.
6. Logga in som `croupier_game_readonly` och kör `verify.sql`. Förväntat som i preview, och fråga 4 oförändrad.
7. Render `croupier-v3`: sätt `CROUPIER_GAME_DATABASE_URL` till approllens URL. Env-ändringen startar en deploy. Kontrollera `https://croupier-v3.onrender.com/__cloud/version` och `/__cloud/health`, spela en hand och läs loggen efter `permission denied`.
8. Vercel `scoutgaming`: sätt `CROUPIER_GAME_DATABASE_URL` (Production, Sensitive) till samma URL och gör om den senaste produktionsdeployen (Redeploy), eftersom en ny variabel bara gäller nya deployer. Kontrollera Admin-inloggning, spara och publicera, lobbyn och `/game?game=blackjack`.
9. GitHub: sätt repository-secreten `CROUPIER_GAME_DATABASE_URL` till läsrollens URL. Kör CI manuellt på `main`. Förväntat: `"role":"croupier_game_readonly"` och samma `applied`/`pending` som förut.
10. När produktionen har gått stabilt ett dygn: byt lösenord för `croupier_game` (Neon-konsolens Reset password om rollen är konsolhanterad, annars `\password croupier_game`) och spara den nya migrator-URL:en bara lokalt. Då slutar alla gamla kopior av ägar-URL:en att fungera.

Återställning i produktionen: sätt tillbaka den gamla URL:en i Render och Vercel (och i GitHub-secreten) och gör om deployen. Ägarrollen har kvar alla rättigheter, och de nya rollerna stör inte. Efter steg 10 behövs den nya migrator-URL:en för samma återställning. En rättighet som ändå saknas efter en merge rättas genast som `croupier_game` med en enda `GRANT`, och matrisraden läggs till i en PR. Normalfallet är [releaseordningen](#releaseordning-för-rättigheter): grant-filen körs före merge, och readiness är röd till dess.

### 3. READONLY_USE och andra läsroller

Fråga 3 i `verify.sql` visar varje roll vars namn innehåller `readonly`, med antal skrivbara tabeller, `CREATE` på scheman, `pg_write_all_data` och medlemskap i `neon_superuser`.

- Finns ingen rad för `READONLY_USE` är rollen borta; stäng fyndet i [NEXT-AGENT](../NEXT-AGENT.md).
- Har rollen skrivbara tabeller, `write_all` eller `neon_superuser` är fyndet bekräftat. CI använder nu den nya läsrollen, så ta bort `READONLY_USE` i Neon-konsolens Roles-vy (en konsolskapad roll hanteras där). Kontrollera först med fråga 4 att den inte äger något.
- `kevin_migration_readonly` behålls enligt Jakobs beslut 2026-10-27. Visar den skrivrättigheter rapporteras det till Jakob; rollfilerna ändrar den inte.

### 4. Ny databas `scoutgaming_main`

Planen Ren produktion, steg 2.3, i projektet `croupier-production`. Databasen är ny, så `verify.sql` har inget FÖRE-läge där och ingen tabell ägs av `neondb_owner`.

1. Skapa den tomma databasen `scoutgaming_main` och kör `01-roles.sql` i den, båda som `neondb_owner`. Filen skapar `scoutgaming_main_migrator`, `scoutgaming_main_app` och `scoutgaming_main_readonly` utan lösenord.
2. Lämna över databasen till migratorn, fortfarande som `neondb_owner`. PostgreSQL 16 och senare kräver att den som byter ägare kan `SET ROLE` till den nya ägaren, och `CREATEROLE` ger bara `ADMIN` på rollen, så rätten tas och lämnas tillbaka i samma pass:

   ```sql
   GRANT scoutgaming_main_migrator TO neondb_owner WITH INHERIT FALSE, SET TRUE;
   ALTER DATABASE scoutgaming_main OWNER TO scoutgaming_main_migrator;
   REVOKE scoutgaming_main_migrator FROM neondb_owner;
   ```

3. Sätt lösenord för de tre rollerna enligt [Lösenord](#lösenord), punkt 3: i Neon nekas punkt 1 och 2 för de SQL-skapade rollerna, så lösenorden sätts i klartext som `neondb_owner`, varefter statistiken töms och kontrollfrågan ska ge 0. Spara URL:erna bara i `.env.local` (`SCOUTGAMING_MAIN_MIGRATOR_URL` med direkt värd, `SCOUTGAMING_MAIN_APP_URL` och `SCOUTGAMING_MAIN_READONLY_URL` med pooler-värd, alla `sslmode=verify-full`; registerposten `local-ren-produktion` i [ENVIRONMENT-VARIABLES](ENVIRONMENT-VARIABLES.md#övriga-poster-i-registret)).
4. Bygg schemat som migratorn (`product-schema.sql`, spelets och Studios migreringar, `tools/check-migration-readiness.mjs --apply`), så att migratorn äger schemana och tabellerna. Före steg 2 nekar `03-grants.sql` med `roles_database_owner` och före steg 4 båda grant-filerna med `roles_schema_owner`.
5. Kör `03-grants.sql` och sedan Studios fil som migratorn, en gång var. Ta sedan bort `CONNECT` från `PUBLIC` på den nya databasen, som migratorn (databasens ägare), så att bara de namngivna rollerna kan ansluta; filerna gör det inte:

   ```sql
   REVOKE CONNECT ON DATABASE scoutgaming_main FROM PUBLIC;
   GRANT CONNECT ON DATABASE scoutgaming_main TO neondb_owner;
   ```

   Efteråt har `PUBLIC` bara `TEMPORARY` i `datacl`, och migratorn, app-, läsrollen och `neondb_owner` har `CONNECT`.
6. Logga in som `scoutgaming_main_readonly` och kör `verify.sql`. Förväntat: fråga 5 tom, fråga 6 tre `SELECT`-rader, fråga 3 noll skrivbara tabeller för läsrollen och fråga 10 `on`.
7. Runtimekatalogen (planens steg 2.4) läses och skrivs som approllen: läsrollen har bara `SELECT` på ledgrarna och `operator_packages`, så `ops/neon-studio/runtime-media-import-run.mjs plan` nekar som läsrollen med `studio_storage_unavailable`. Kör både `plan` och `apply` med approllens URL som `CROUPIER_GAME_DATABASE_URL`.
8. Så registrets grunddokument som approllen, med approllens URL som `CROUPIER_GAME_DATABASE_URL` och motorns scope: `node tools/seed-studio-registry.mjs --dry-run`, sedan `node tools/seed-studio-registry.mjs --actor <namn>`. Utan dokumenten `project` och `administration` stoppar motorn med `studio_game_policy_missing` före lyssning ([ny databas utan dump](ENVIRONMENT-RESTORATION.md#ny-databas-utan-dump)). Kör sedan readiness som läsrollen (`node tools/check-migration-readiness.mjs`); den ska vara oförändrad, eftersom verktyget bara skriver dokument och granskningsrader.

Att runtime, Vercel och GitHub-secrets byter till den nya databasen hör till planens steg 2.5, inte till rollfilerna; det gjordes 2026-11-05.

## Migreringar och readiness efter bytet

- `tools/check-migration-readiness.mjs` läser båda ledgrarna och katalogen i en `REPEATABLE READ READ ONLY`-transaktion och räknar publiceringar utan spelbord i `operator_packages`. Den behöver bara `SELECT` på de tre tabellerna; att migratorn äger ledgern spelar ingen roll. Rapportraden visar den anslutna rollen, så CI-loggen visar läsrollen.
- `--apply` körs bara med migratorns URL i Jakobs terminal (`CROUPIER_MIGRATION_CONFIRM=apply-pending`). Med läs- eller approllen nekar PostgreSQL redan första `CREATE` och ledgern är oförändrad (provat). Spelets migreringar renderas med `{{role}}` = migratorn, och deras förkontroll kräver att `current_user` och `session_user` är ägaren.
- Efter en migrering som skapar en tabell: lägg till raden i matriserna och kör rollfilerna igen (avsnittet Framtida tabeller). Readiness jämför dessutom matrisen med approllens rättigheter och är röd när en rättighet saknas ([releaseordningen](#releaseordning-för-rättigheter)).
- Läsrollen räcker bara för readiness och `verify.sql`. Atlas läsexport läser fler tabeller och använder approllen, som exporten redan kör i en skrivskyddad transaktion. Skrivande dataverktyg använder approllen, även för sina läsande steg: `runtime-media-import-run.mjs plan` nekar som läsrollen (`studio_storage_unavailable`).

## Kvar utanför filerna

- `TEMPORARY` på databasen ärvs från `PUBLIC`. Att ta bort det skulle påverka alla roller, så filerna ändrar det inte; tillfälliga tabeller når inga sparade data. `default_transaction_read_only` kan stängas av i en session och är bara ett skydd ovanpå rättigheterna.
- I produktionen ligger tillägget `pg_stat_statements` i schemat `croupier_game`. Dess vyer är läsbara för `PUBLIC` och visas därför inte som avvikelser i `verify.sql`.

## Vad provet visar och inte visar

[`test/storage/database-roles.mjs`](../../test/storage/database-roles.mjs) körs i sviten `database` (`sh .githooks/pre-commit-full database`). Det bygger de tre databaserna på PGlite (PostgreSQL 18) med migratorn som ägare och dagens avvikelser (produktionens `moving_drift_control` ägd av `neondb_owner`, previews breda approll; `scoutgaming_main` utan avvikelser) och kör sedan filerna i dokumenterad ordning, två gånger. `scoutgaming_main` byggs i [stegplanens](#4-ny-databas-scoutgaming_main) ordning, med överlämningens satser lästa ur stegplanen. Det visar också att `01-roles.sql` skapar alla tre rollerna i en tom `scoutgaming_main` och att grant-filerna nekar före överlämningen och före schemat, att varje rollfil, `verify.sql` och readiness har samma namn per databas och att filerna nekar en restore-databas av både preview och `scoutgaming_main`. Det visar exakt matris och idempotens, att PostgreSQL nekar allt utanför matrisen och all DDL, motorns skrivvägar (spelare, saldo, nativt bord, BO-konto med triggern, Partner-API, sessioner, chattminne och probe), en spelad hand vid delat bord, Studios paketpublicering och startkontroll, readiness som läsroll och `--apply` som nekas, och default privileges för en ny tabell. Det visar också readinessens grantkontroll: tyst före rollbytet, grön efter filerna, röd när en PR vidgar matrisen innan grant-filen körts och grön igen efteråt. Att ett förhashat SCRAM-lösenord lagras som det är provas på PGlite, och att restorefiltret i [återställningsguiden](ENVIRONMENT-RESTORATION.md#neon-backup-och-restore) behåller just de default privileges som restorerollen kan återskapa. Det visar inte inloggning, Neons pooler, att Neon tar emot ett förhashat lösenord eller överlämningen av `scoutgaming_main`, eller rollens `ALTER ROLE ... SET`, som gäller vid inloggning; det kontrollerar `verify.sql` i Neon.

## Återställning av en dump

Rollerna gäller hela databasklustret, och grant-filernas `GRANT` följer med `pg_dump`. Default privileges `FOR ROLE neondb_owner` (från Studios andra körning i produktionen) och Neons egna `FOR ROLE cloud_admin` kan inte återskapas av `croupier_game`; [återställningsguidens](ENVIRONMENT-RESTORATION.md#neon-backup-och-restore) steg 5 filtrerar därför bort alla default privileges för andra roller än restorerollen (`croupier_game`, i preview `croupier_staging_migrator`), och steg 6 sätter tillbaka `neondb_owner`s. App- och läsrollen måste finnas i målet före restoren, annars avbryts den på första `GRANT`. Rollfilerna nekar andra databaser än `croupier_game`, `croupier_staging` och `scoutgaming_main` (`roles_unknown_database`), även en restore-databas med annat namn: kör `01-roles.sql` i en databas med rätt namn på samma Neon-gren, så gäller rollerna även restore-databasen. En gren av produktionen eller preview har redan rollerna.
