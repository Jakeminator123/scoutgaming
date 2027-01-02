-- Rollerna, fil 3 av 4: alla rättigheter.
--
-- Körs av migrator efter varje migrering; installera.ts gör det. Filen kan köras om, och hela filen
-- gäller eller inget. Den tar först bort alla rättigheter och ger sedan precis det som står här.
-- En tabell eller en funktion utan rad är därför stängd för alla utom migrator.
--
-- Samma rättigheter står i matris.ts, skrivna för sig. Provet fäller en skillnad, så ändra båda.
-- Varje steg i etapp 4 skriver under sin egen rubrik längst ned.
--
-- FOR SHARE och FOR UPDATE kräver UPDATE på minst en kolumn. Därför har den som bara läser konton
-- och sessioner rätt att skriva last_seen_at och last_used_at.
DO $rattigheter$
DECLARE
  scheman CONSTANT name[] := ARRAY['identity', 'play', 'publish', 'studio', 'ops'];
  tjanster CONSTANT name[] := ARRAY['spelserver', 'webb', 'studio', 'dealerworker', 'lasning'];
  schemalista CONSTANT text := array_to_string(scheman, ', ');
  mottagare text;
  fel text;
  forval record;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);

  -- Rätt roll, rätt databas och ett schema som migrator äger ----------------------------------------------------
  IF current_user <> 'migrator' THEN
    RAISE EXCEPTION 'rattigheter_kor_som_migrator: kör som migrator, inte %', current_user;
  END IF;
  SELECT string_agg(r.namn, ', ' ORDER BY r.namn) INTO fel FROM unnest(tjanster) AS r(namn) WHERE to_regrole(r.namn) IS NULL;
  IF fel IS NOT NULL THEN
    RAISE EXCEPTION 'rattigheter_roll_saknas: %', fel USING HINT = 'Kör 01-roller.sql först.';
  END IF;
  SELECT pg_get_userbyid(d.datdba) INTO fel FROM pg_database d WHERE d.datname = current_database();
  IF fel <> 'migrator' THEN
    RAISE EXCEPTION 'rattigheter_fel_databas: % ägs av %, inte av migrator', current_database(), fel
      USING HINT = 'Kör 02-overlamning.sql först.';
  END IF;
  SELECT string_agg(s.namn, ', ' ORDER BY s.namn) INTO fel
  FROM unnest(scheman) AS s(namn) LEFT JOIN pg_namespace n ON n.nspname = s.namn AND n.nspowner = 'migrator'::regrole
  WHERE n.oid IS NULL;
  IF fel IS NOT NULL THEN
    RAISE EXCEPTION 'rattigheter_schema_saknas: % saknas eller ägs inte av migrator', fel
      USING HINT = 'Kör migreringarna som migrator först.';
  END IF;
  SELECT string_agg(o.namn, ', ' ORDER BY o.namn) INTO fel
  FROM (SELECT c.relnamespace AS schema, c.relowner AS agare, c.oid::regclass::text AS namn FROM pg_class c WHERE c.relkind <> 'i'
        UNION ALL SELECT p.pronamespace, p.proowner, p.oid::regprocedure::text FROM pg_proc p) o
  JOIN pg_namespace n ON n.oid = o.schema
  WHERE n.nspname = ANY (scheman) AND o.agare <> 'migrator'::regrole;
  IF fel IS NOT NULL THEN
    RAISE EXCEPTION 'rattigheter_fel_agare: % ägs inte av migrator', fel;
  END IF;

  -- Stäng allt: för PUBLIC, tjänsterna och varje annan roll som har fått något ----------------------------------
  SELECT string_agg(DISTINCT m.namn, ', ') INTO mottagare
  FROM (
    SELECT 'PUBLIC' AS namn
    UNION ALL SELECT quote_ident(t.namn) FROM unnest(tjanster) AS t(namn)
    UNION ALL SELECT quote_ident(pg_get_userbyid(a.grantee))
    FROM (
      SELECT n.oid AS schema, n.nspacl AS acl FROM pg_namespace n
      UNION ALL SELECT c.relnamespace, c.relacl FROM pg_class c
      UNION ALL SELECT c.relnamespace, k.attacl FROM pg_attribute k JOIN pg_class c ON c.oid = k.attrelid
      UNION ALL SELECT p.pronamespace, p.proacl FROM pg_proc p
    ) o JOIN pg_namespace n ON n.oid = o.schema CROSS JOIN LATERAL aclexplode(o.acl) a
    WHERE n.nspname = ANY (scheman) AND a.grantee NOT IN (0, 'migrator'::regrole)
  ) m;
  EXECUTE format('REVOKE ALL ON SCHEMA %s FROM %s CASCADE', schemalista, mottagare);
  EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %s FROM %s CASCADE', schemalista, mottagare);
  EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %s FROM %s CASCADE', schemalista, mottagare);
  EXECUTE format('REVOKE ALL ON ALL ROUTINES IN SCHEMA %s FROM %s CASCADE', schemalista, mottagare);
  EXECUTE format('REVOKE ALL ON SCHEMA public FROM %s CASCADE', mottagare);
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC, %s CASCADE', current_database(), array_to_string(tjanster, ', '));

  -- Det som skapas senare är också stängt. PostgreSQL ger annars EXECUTE på varje ny funktion till PUBLIC.
  FOR forval IN
    SELECT DISTINCT n.nspname AS schema, a.grantee AS roll,
      CASE d.defaclobjtype WHEN 'r' THEN 'TABLES' WHEN 'S' THEN 'SEQUENCES' WHEN 'f' THEN 'ROUTINES'
        WHEN 'T' THEN 'TYPES' WHEN 'n' THEN 'SCHEMAS' ELSE 'LARGE OBJECTS' END AS slag
    FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE d.defaclrole = 'migrator'::regrole AND a.grantee <> 'migrator'::regrole
  LOOP
    EXECUTE format('ALTER DEFAULT PRIVILEGES %s REVOKE ALL ON %s FROM %s',
      CASE WHEN forval.schema IS NOT NULL THEN format('IN SCHEMA %I', forval.schema) END, forval.slag,
      CASE WHEN forval.roll = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(forval.roll)) END);
  END LOOP;
  ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON ROUTINES FROM PUBLIC;

  -- Databasen och schemana. En roll får ett schema bara om den har en rad i det ---------------------------------
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO %s', current_database(), array_to_string(tjanster, ', '));
  GRANT USAGE ON SCHEMA identity TO spelserver, webb, studio, lasning;
  GRANT USAGE ON SCHEMA play TO spelserver, webb, lasning;
  GRANT USAGE ON SCHEMA publish TO spelserver, webb, studio, lasning;
  GRANT USAGE ON SCHEMA studio TO spelserver, webb, studio, dealerworker;
  GRANT USAGE ON SCHEMA ops TO spelserver, webb, studio, dealerworker, lasning;

  -- ==== Steg 1: baslinjen (001 till 009) =======================================================================

  -- Konton och sessioner. Bara webben når lösenord, inloggningsnamn och engångslänkar.
  -- Spelservern och studion läser samma kolumner, eftersom sessionen läses om med samma fråga i alla tjänster.
  GRANT SELECT (id, role, display_name, locale, status, epoch), UPDATE (last_seen_at) ON identity.accounts TO spelserver, studio;
  GRANT SELECT, INSERT, UPDATE (role, display_name, locale, status, password_salt, password_hash, last_seen_at, closed_at)
    ON identity.accounts TO webb;
  GRANT SELECT, INSERT, DELETE ON identity.account_logins, identity.account_tokens TO webb;
  GRANT SELECT, UPDATE (last_used_at) ON identity.sessions TO spelserver, studio;
  GRANT SELECT, INSERT, UPDATE (last_used_at), DELETE ON identity.sessions TO webb;
  GRANT SELECT, INSERT, UPDATE, DELETE ON identity.login_attempts TO webb;

  -- Bolag, medlemskap och journal. Journalen kan bara läggas till.
  GRANT SELECT ON identity.operators TO spelserver, studio;
  GRANT SELECT, INSERT, UPDATE (slug, name, status, default_currency, revision) ON identity.operators TO webb;
  GRANT SELECT, INSERT, UPDATE (role, status, revision) ON identity.operator_memberships TO webb;
  -- Bolaget läser beviset för sina egna bord, och spelservern prövar medlemskapet.
  GRANT SELECT (operator_id, account_id, role, status, revision) ON identity.operator_memberships TO spelserver;
  GRANT SELECT, INSERT ON identity.journal TO webb;
  GRANT INSERT ON identity.journal TO studio;
  GRANT SELECT ON identity.journal TO lasning;

  -- Spelare, plånbok och avräkning. Bara spelservern ändrar pengar.
  GRANT SELECT, UPDATE (balance_minor, wallet_gen) ON play.players TO spelserver;
  GRANT SELECT, INSERT ON play.ledger, play.settlements TO spelserver;
  GRANT SELECT, INSERT, UPDATE, DELETE ON play.wallet_reservations TO spelserver;
  GRANT SELECT, INSERT, DELETE ON play.wallet_hands TO spelserver;
  GRANT SELECT ON play.players, play.ledger, play.settlements TO webb;
  GRANT SELECT ON play.settlements TO lasning;

  -- Bord och rundor. Webben ser aldrig bordets state, som innehåller den oöppnade skon.
  -- Ingen roll skapar ett bord. Databasen gör det när spelet får sin första version, från 040 i steg 6.
  GRANT SELECT, UPDATE ON play.tables TO spelserver;
  GRANT SELECT, INSERT, UPDATE ON play.table_members, play.table_presence TO spelserver;
  GRANT SELECT, INSERT, UPDATE (settled_at) ON play.rounds TO spelserver;
  GRANT SELECT, INSERT, UPDATE (closed_at, proof) ON play.shoes TO spelserver;
  GRANT SELECT, INSERT ON play.table_receipts, play.table_ticks, play.table_audit TO spelserver;
  GRANT SELECT, INSERT, UPDATE (until_at) ON play.player_breaks TO spelserver;
  GRANT SELECT (id, operator_id, game_id, table_no, game_version, phase, updated_at) ON play.tables TO webb;
  -- Utkorgen. De tre tabellerna tas bort i steg 8.
  GRANT SELECT, INSERT, UPDATE ON play.presentation_outbox, play.presentation_delivery, play.presentation_receiver TO spelserver;

  -- Spel och publicering. En version kan bara läggas till.
  GRANT SELECT ON publish.operator_scenes, publish.games, publish.game_versions TO spelserver, lasning;
  -- Adressen är webbens sak. Den når aldrig spelservern.
  GRANT SELECT ON publish.game_addresses TO lasning;
  GRANT SELECT, INSERT, UPDATE (granted_by, granted_at, revoked_at) ON publish.operator_scenes TO webb, studio;
  GRANT SELECT, INSERT, UPDATE ON publish.games TO webb, studio;
  GRANT SELECT, INSERT, UPDATE (state) ON publish.game_addresses TO webb, studio;
  GRANT SELECT, INSERT ON publish.game_versions TO webb, studio;

  -- Filer. Webben läser vyn, som bara visar filer i en låst scenversion.
  GRANT SELECT, INSERT, UPDATE (delete_requested_at, deleted_at) ON studio.assets TO studio, dealerworker;
  GRANT SELECT ON studio.scene_files TO webb, studio;

  -- Personer, samtycken och underlag. Webben når dem aldrig.
  GRANT SELECT, INSERT, UPDATE (label, status) ON studio.persons TO studio;
  GRANT SELECT, INSERT, UPDATE (withdrawn_at) ON studio.person_consents TO studio;
  GRANT SELECT, INSERT, UPDATE (selected) ON studio.person_inputs TO studio;
  GRANT SELECT ON studio.persons, studio.person_consents, studio.person_inputs TO dealerworker;

  -- Dockor och rörelser. Dealerworkern lägger till dockversioner och bakningar.
  GRANT SELECT, INSERT ON studio.rigs, studio.motion_bakes TO studio;
  GRANT SELECT, INSERT, UPDATE (label, status) ON studio.dealers TO studio;
  GRANT SELECT, INSERT, UPDATE (review, reviewed_by, reviewed_at) ON studio.dealer_versions TO studio;
  GRANT SELECT, INSERT, UPDATE (label) ON studio.motions TO studio;
  GRANT SELECT, INSERT, UPDATE (rights, remarks) ON studio.motion_versions TO studio;
  GRANT SELECT, INSERT ON studio.motion_schedules, studio.motion_schedule_items TO studio;
  GRANT SELECT ON studio.rigs, studio.dealers, studio.motions, studio.motion_versions,
    studio.motion_schedules, studio.motion_schedule_items TO dealerworker;
  GRANT SELECT, INSERT ON studio.motion_bakes TO dealerworker;
  -- Spärren scene_locks_bake läser kolumnerna när dealerworkern lägger till en bakning.
  GRANT SELECT (dealer_id, dealer_version, bake_version) ON studio.scene_versions TO dealerworker;
  -- Allt utom granskningen. En ny version väntar alltid på att en person godkänner den i studion.
  GRANT SELECT, INSERT (dealer_id, version, rig_id, source_asset_id, play_desktop_asset_id, play_mobile_asset_id, hand_profile,
    hand_profile_version, source_height_mm, scene_height_mm, footrest_mm, profile_revision, code_version, created_at)
    ON studio.dealer_versions TO dealerworker;
  GRANT SELECT (id, slug, label, status) ON studio.dealers TO webb;
  GRANT SELECT (dealer_id, version, review) ON studio.dealer_versions TO webb;
  GRANT SELECT (motion_id, version, rights, start_anchor, start_anchor_version, end_anchor, end_anchor_version, frames)
    ON studio.motion_versions TO webb;
  GRANT SELECT ON studio.motions, studio.motion_bakes, studio.motion_schedules, studio.motion_schedule_items TO webb;

  -- Bord, bakgrunder och scener. En scenversion kan bara läggas till.
  GRANT SELECT, INSERT ON studio.table_designs, studio.backgrounds, studio.scene_versions TO studio;
  GRANT SELECT, INSERT, UPDATE (label, draft, revision, status) ON studio.scenes TO studio;
  GRANT SELECT ON studio.table_designs, studio.backgrounds TO dealerworker;
  GRANT SELECT ON studio.table_designs, studio.backgrounds, studio.scene_versions TO webb;
  GRANT SELECT (id, label, status) ON studio.scenes TO webb;

  -- Jobb och köp. Studion köar och godkänner, dealerworkern för dem framåt.
  GRANT SELECT, INSERT, UPDATE (cancel_requested_at, cancel_requested_by) ON studio.jobs TO studio;
  GRANT SELECT, UPDATE (status, attempts, available_at, worker_id, heartbeat_at, progress, last_error, started_at, finished_at)
    ON studio.jobs TO dealerworker;
  GRANT SELECT, INSERT ON studio.purchases TO studio;
  GRANT SELECT, UPDATE (state, credits_charged, provider_task_id, finished_at) ON studio.purchases TO dealerworker;
  -- Ingen roll ändrar taket. revision är bara för att studion ska kunna låsa raden (061).
  GRANT SELECT, UPDATE (revision) ON studio.purchase_limits TO studio;
  GRANT SELECT ON studio.purchase_limits TO dealerworker;

  -- Schemats version. Varje tjänst prövar den vid start.
  GRANT SELECT ON ops.schema_migrations TO spelserver, webb, studio, dealerworker, lasning;

  -- ==== Steg 3: plånboken (010 till 019) =======================================================================
  -- Webbens enda väg att skapa, spärra och stänga en spelare. Funktionerna kör med ägarens rätt.
  GRANT EXECUTE ON FUNCTION play.create_player(uuid, uuid, text, text, text, text, text, text, uuid),
    play.set_player_status(uuid, text, uuid, text) TO webb;

  -- ==== Steg 4: konton och bolag (020 till 029) ================================================================

  -- ==== Steg 5: publicering och filer (030 till 039) ===========================================================

  -- Tillstånden stryks aldrig av en tjänst: raderingen räknar också de använda och utgångna.
  GRANT SELECT, INSERT, UPDATE (finished_at) ON studio.upload_permits TO studio;
  GRANT SELECT ON studio.upload_permits TO dealerworker;

  -- ==== Steg 6: spelbordet (040 till 049) ======================================================================

  -- ==== Steg 7: spelservern (inga nummer, 050 till 059 är lediga) =====================================================================

  -- Bordsbilden till Sprites säger vilken dealer en fryst spelversion visar. Spelservern läser det bara genom
  -- lasVersionensDealer i grund/publicering, och når inget annat i studio.
  GRANT SELECT (scene_id, version, dealer_id, film_dealer_id) ON studio.scene_versions TO spelserver;

  -- Glömskans kö (076). Bara spelservern når den. Vem raden gäller går aldrig att ändra.
  GRANT SELECT, INSERT, UPDATE (requested_at, attempts, next_attempt_at, done_at), DELETE ON play.forget_requests TO spelserver;

  -- ==== Etapp 5: scenytan (060) ================================================================================

  -- Studion lägger in och granskar. Dealerworkern läser, och lägger till klipp (061). Webben läser raderna, också de som
  -- ingen låst scen använder och de som är bortvalda, som för rörelserna och schemat. Den som visar en scen går därför
  -- från scenversionen.
  -- Webben ser aldrig original, förlagor, anmärkning eller granskare. Filerna läser den bara genom vyn scene_files.
  GRANT SELECT, INSERT ON studio.table_props, studio.film_dealer_clips TO studio;
  GRANT SELECT, INSERT, UPDATE (review, reviewed_by, reviewed_at) ON studio.film_dealer_versions TO studio;
  GRANT SELECT, INSERT, UPDATE (rights, remarks, review, reviewed_by, reviewed_at) ON studio.film_clips TO studio;
  GRANT SELECT ON studio.table_props, studio.film_dealer_versions, studio.film_clips, studio.film_dealer_clips TO dealerworker;
  GRANT SELECT ON studio.table_props, studio.film_dealer_clips TO webb;
  GRANT SELECT (dealer_id, version, table_shape, camera, schedule_id, schedule_version, review)
    ON studio.film_dealer_versions TO webb;
  GRANT SELECT (id, dealer_id, action, seat, hand, card, direction, start_anchor, start_anchor_version, end_anchor,
    end_anchor_version, handover_frame, release_frame, frames, fps, camera, table_shape, crop, transparency, generation,
    rights, review) ON studio.film_clips TO webb;

  -- ==== Etapp 6: beställningen (061) ===========================================================================

  -- Studion beställer, och dealerworkern läser. Raden är fast. Raderingen av en person tömmer note i 6.3-F1.
  GRANT SELECT, INSERT ON studio.orders TO studio;
  GRANT SELECT ON studio.orders TO dealerworker;
  -- Bara arbetaren vet vad som ligger på dess disk.
  GRANT SELECT ON studio.job_workdirs TO studio;
  GRANT SELECT, INSERT, UPDATE (cleared_at) ON studio.job_workdirs TO dealerworker;
  -- Allt utom rättigheten, anmärkningen och granskningen. Ett nytt klipp väntar alltid på en person i studion.
  GRANT INSERT (id, dealer_id, dealer_kind, action, seat, hand, card, direction, start_anchor, start_anchor_version,
    end_anchor, end_anchor_version, original_asset_id, first_frame, last_frame, motion_id, motion_version,
    motion_first_frame, motion_last_frame, handover_frame, method, quality, derived_clip_id, derived_by,
    release_frame, track_asset_id, frames, fps, camera, table_shape, crop, transparency, generation,
    reference_asset_id, processed_asset_id, film_asset_id, created_at, order_id)
    ON studio.film_clips TO dealerworker;
  -- Beviset för att leverantören har raderat det köpta. Det skrivs en gång.
  GRANT UPDATE (provider_erased_at, provider_erasure) ON studio.purchases TO studio, dealerworker;

  -- ==== Etapp 6: personen (062) ================================================================================

  -- Raderingen av en person kör med ägarens rätt, och bara dealerworkern får köra den. Bara den sätter erased_at.
  GRANT EXECUTE ON FUNCTION studio.erase_person(uuid, uuid) TO dealerworker;
  GRANT SELECT ON studio.dealer_files, studio.person_files TO studio, dealerworker;
  GRANT SELECT, INSERT ON studio.dealer_version_checks TO studio;
  -- Studion knyter en dealer och dess filer till en person. Spärrarna låter bara ett tomt värde fyllas.
  GRANT UPDATE (person_id) ON studio.dealers, studio.assets TO studio;
  -- Allt utom selected: en människa väljer underlaget i studion.
  GRANT INSERT (id, person_id, kind, asset_id, view, created_at) ON studio.person_inputs TO dealerworker;

  -- ==== Etapp 6: klippval (064) ================================================================================

  -- Bara studion når korten och valen. Klippet, avtrycket och dealern är fasta, och en rad tas aldrig bort.
  -- Platsen går att ändra, eftersom ägaren flyttar klipp mellan kort.
  GRANT SELECT, INSERT, UPDATE (description, mood, calm, revision) ON studio.clip_cards TO studio;
  GRANT SELECT, INSERT, UPDATE (action, seat, hand, card, direction, start_anchor, end_anchor, choice, frequency, steerable,
    suffix, description, mood, resting, withdrawn_at, withdrawn_by, removed_at, removed_by, revision)
    ON studio.clip_choices TO studio;
  -- Kör med ägarens rätt, eftersom studion inte når play. Svaret är bara spel och version.
  GRANT EXECUTE ON FUNCTION publish.older_versions_in_use(uuid[]) TO studio;

  -- ==== Etapp 6: ankarbilder (065) =============================================================================

  -- Dealerworkern lägger till allt utom granskningen. En ny bild väntar alltid på en person i studion.
  GRANT SELECT, UPDATE (review, reviewed_by, reviewed_at) ON studio.film_anchor_images TO studio;
  GRANT SELECT, INSERT (id, dealer_id, dealer_kind, anchor, anchor_version, seat, hand, card, direction, camera, table_shape,
    light, motion_id, motion_version, motion_frame, dock_asset_id, image_asset_id, job_id, created_at)
    ON studio.film_anchor_images TO dealerworker;

  -- ==== Etapp 6: raderingens spärr (066) =======================================================================

  -- Bara studion låser scener och begär bort filer. Webben behöver aldrig veta om en dold fil används.
  GRANT SELECT ON studio.locked_scene_assets TO studio;

  -- ==== Etapp 6: raderingens spel (068) ========================================================================

  -- Vyn har bolagens spelnamn, för rutan som bara Scouts utvecklare ser. Aldrig webben: där är bolagen inne.
  -- Vyn studio.person_scenes under den får ingen roll läsa.
  GRANT SELECT ON studio.person_games TO studio;

  -- ==== Etapp 6: tagningar (069) ===============================================================================

  -- Dealerworkern lägger till allt utom borttagningen. Den som tar bort en tagning står i studion. En stillbild kan visa ett
  -- ansikte, så webben når ingen av tabellerna, och inte heller klippets tre nya kolumner.
  GRANT SELECT, UPDATE (removed_at, removed_by) ON studio.film_takes TO studio;
  GRANT SELECT, INSERT (id, dealer_id, dealer_kind, order_id, camera, table_shape, method, quality, original_asset_id,
    processed_asset_id, frames, fps, width, height, cards, measured, created_by, created_at)
    ON studio.film_takes TO dealerworker;
  GRANT SELECT ON studio.film_take_stills TO studio;
  GRANT SELECT, INSERT ON studio.film_take_stills TO dealerworker;
  GRANT SELECT, INSERT ON studio.film_take_cuts TO studio, dealerworker;
  -- Ett klipp ur en tagning säger vilket snitt det är kapat ur. Resten av klippets kolumner står under 061.
  GRANT INSERT (take_id, cut_version, cut_position) ON studio.film_clips TO dealerworker;

  -- ==== Etapp 6: dockbyggen (070) ==============================================================================

  -- Studion startar, väljer och stänger. Dealerworkern lägger till en fil, men aldrig valet. Filerna kan visa ett ansikte, så
  -- webben når ingen av tabellerna.
  GRANT SELECT, INSERT, UPDATE (closed_at) ON studio.doll_builds TO studio;
  GRANT SELECT ON studio.doll_builds TO dealerworker;
  GRANT SELECT, INSERT, UPDATE (chosen_at, chosen_by) ON studio.doll_build_files TO studio;
  GRANT SELECT, INSERT (id, build_id, dealer_id, kind, view, asset_id, job_id, created_at)
    ON studio.doll_build_files TO dealerworker;

  -- ==== Etapp 6: scenens senaste sparning (072) ================================================================

  -- Studion sparar scenen. Kolumnen läses med resten av raden, som bara studion gör.
  GRANT UPDATE (saved_at) ON studio.scenes TO studio;

  -- ==== Etapp 6: biblioteket (073) =============================================================================

  -- Studion fyller i en licens som saknas. Spärren låter bara ett tomt värde fyllas.
  GRANT UPDATE (licence) ON studio.backgrounds TO studio;

  -- ==== Etapp 6: bibliotekets namn (074) =======================================================================

  -- Inga rättigheter. Raderingen tvättar biblioteket med ägarens rätt, och spärrarna släpper bara den. Ingen roll kör funktionerna
  -- som räknar tvätten.

  -- ==== Etapp 6: källhanden (077) ==============================================================================

  -- Samma rätt som till klippets och valets andra fält. I de andra tabellerna gäller rätten hela raden.
  GRANT SELECT (source_hand) ON studio.film_clips TO webb;
  GRANT INSERT (source_hand) ON studio.film_clips TO dealerworker;
  GRANT UPDATE (source_hand) ON studio.clip_choices TO studio;

  RAISE NOTICE 'rattigheter_klara: %', current_database();
END
$rattigheter$;
