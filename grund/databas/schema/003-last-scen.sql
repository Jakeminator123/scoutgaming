-- Det en låst scenversion pekar på är fast, också mot nya rader. Baslinjen nekar ändring och radering, men en rad till
-- i schemats version eller i bakningens version hade ändrat scener som redan är låsta, och spel som ligger ute.
-- Fler klipp eller fler bakade rörelser skrivs därför som en ny version av schemat eller bakningen, och en ny scenversion.
-- En version som ingen scen pekar på tar emot rader som förut.
--
-- Ett transaktionslås per version håller isär den som lägger till en rad och den som låser en scen. Klass 5 är schemats
-- version och klass 6 bakningens. Raderna tar låset delat, så de väntar aldrig på varandra. Scenversionen tar det ensam,
-- först schemats och sedan bakningens: den väntar tills pågående rader är sparade, och håller nya borta tills den själv
-- är sparad. Väntan har anroparens tidsgräns för lås.
--
-- En transaktion skriver i låsens ordning: schemats rader, sedan bakningar, sist scenversionen. Den som skriver i en
-- annan ordning kan vänta på en scenversion som väntar på den. Det kan också två som har lagt till rader i samma version
-- och sedan båda låser en scen på den. Databasen bryter det och fäller den ena med 40P01, som försöks om.
--
-- Prövningen görs i en egen fråga efter låset. I READ COMMITTED ser den då det som sparades under väntan. En
-- ögonblicksbild (REPEATABLE READ och SERIALIZABLE) ser det inte: raden hade inte sett scenversionen, och den som låser
-- hade inte sett raderna den låser. Där nekas därför både raden och scenversionen.
--
-- Spärrarna gör innehållet fast, de prövar det inte. En scenversion kan låsas på ett schema utan rader, eller innan
-- allt i schemat är bakat. Den som låser läser därför innehållet efter att scenversionen är skriven, i samma
-- transaktion, och rullar tillbaka om något saknas. Filerna som raderna pekar på omfattas inte.

CREATE INDEX scene_versions_schedule_version ON studio.scene_versions (schedule_id, schedule_version);
CREATE INDEX scene_versions_bake_version ON studio.scene_versions (dealer_id, dealer_version, bake_version);

CREATE FUNCTION studio.scene_locks_schedule() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'Raden skrivs i READ COMMITTED' USING ERRCODE = '23514', CONSTRAINT = 'scene_lock_read_committed';
  END IF;
  PERFORM pg_advisory_xact_lock_shared(5, hashtext(NEW.schedule_id::text || ':' || NEW.schedule_version::text));
  IF EXISTS (
    SELECT FROM studio.scene_versions s WHERE s.schedule_id = NEW.schedule_id AND s.schedule_version = NEW.schedule_version
  ) THEN
    RAISE EXCEPTION 'En låst scen pekar på schemats version' USING ERRCODE = '23514', CONSTRAINT = 'scene_locks_schedule';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scene_locks_schedule BEFORE INSERT ON studio.motion_schedule_items
  FOR EACH ROW EXECUTE FUNCTION studio.scene_locks_schedule();

CREATE FUNCTION studio.scene_locks_bake() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'Raden skrivs i READ COMMITTED' USING ERRCODE = '23514', CONSTRAINT = 'scene_lock_read_committed';
  END IF;
  PERFORM pg_advisory_xact_lock_shared(
    6, hashtext(NEW.dealer_id::text || ':' || NEW.dealer_version::text || ':' || NEW.bake_version::text));
  IF EXISTS (
    SELECT FROM studio.scene_versions s
    WHERE s.dealer_id = NEW.dealer_id AND s.dealer_version = NEW.dealer_version AND s.bake_version = NEW.bake_version
  ) THEN
    RAISE EXCEPTION 'En låst scen pekar på bakningens version' USING ERRCODE = '23514', CONSTRAINT = 'scene_locks_bake';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scene_locks_bake BEFORE INSERT ON studio.motion_bakes
  FOR EACH ROW EXECUTE FUNCTION studio.scene_locks_bake();

-- Ersätter baslinjens funktion: samma prövning, efter låsen. Nycklarna är desamma som i de två funktionerna ovan.
CREATE OR REPLACE FUNCTION studio.scene_bake_exists() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'Scenversionen skrivs i READ COMMITTED'
      USING ERRCODE = '23514', CONSTRAINT = 'scene_lock_read_committed';
  END IF;
  PERFORM pg_advisory_xact_lock(5, hashtext(NEW.schedule_id::text || ':' || NEW.schedule_version::text));
  PERFORM pg_advisory_xact_lock(
    6, hashtext(NEW.dealer_id::text || ':' || NEW.dealer_version::text || ':' || NEW.bake_version::text));
  IF NOT EXISTS (
    SELECT FROM studio.motion_bakes b
    WHERE b.dealer_id = NEW.dealer_id AND b.dealer_version = NEW.dealer_version AND b.bake_version = NEW.bake_version
  ) THEN
    RAISE EXCEPTION 'Dockversionen har ingen sådan bakning' USING ERRCODE = '23514', CONSTRAINT = 'scene_bake_exists';
  END IF;
  RETURN NEW;
END $$;
