-- Raderingens spärr: filerna som låsta scener pekar på.
--
-- studio.scene_files (060) säger vad en spelare får se. Den döljer en fil som är begärd bort, har fel slag eller är underlag
-- någonstans, och kan därför inte svara på om en scen pekar på filen. Den här vyn är delfrågorna därifrån utan de villkoren.
-- Den som raderar söker i den, och den som låser en scen låser filerna i den.
--
-- Det bortvalda är inte med, varken en rörelse eller ett klipp: det spelas aldrig, och en låst version ändras aldrig. En ny
-- del i den ena vyn läggs till i den andra.
CREATE VIEW studio.locked_scene_assets WITH (security_barrier = true) AS
SELECT f.scene_id, f.scene_version, f.asset_id
FROM (
  SELECT s.scene_id, s.version AS scene_version, d.asset_id
  FROM studio.scene_versions s
  JOIN studio.dealer_versions v ON v.dealer_id = s.dealer_id AND v.version = s.dealer_version
  CROSS JOIN LATERAL (VALUES (v.play_desktop_asset_id), (v.play_mobile_asset_id)) AS d (asset_id)
  UNION ALL
  SELECT s.scene_id, s.version, d.asset_id
  FROM studio.scene_versions s
  JOIN studio.backgrounds b ON b.id = s.background_id
  JOIN studio.table_designs t ON t.id = s.table_design_id
  LEFT JOIN studio.table_props shoe ON shoe.id = s.shoe_id
  LEFT JOIN studio.table_props discard ON discard.id = s.discard_id
  CROSS JOIN LATERAL (
    VALUES (b.asset_id), (b.mobile_asset_id), (t.asset_id), (shoe.asset_id), (discard.asset_id), (s.chair_asset_id),
      (s.still_asset_id)
  ) AS d (asset_id)
  UNION ALL
  SELECT s.scene_id, s.version, b.asset_id
  FROM studio.scene_versions s
  JOIN studio.motion_bakes b
    ON b.dealer_id = s.dealer_id AND b.dealer_version = s.dealer_version AND b.bake_version = s.bake_version
  WHERE EXISTS (
    SELECT FROM studio.motion_schedule_items i
    WHERE i.schedule_id = s.schedule_id AND i.schedule_version = s.schedule_version
      AND i.motion_id = b.motion_id AND i.motion_version = b.motion_version AND i.choice <> 'bortvald'
  )
  UNION ALL
  SELECT s.scene_id, s.version, d.asset_id
  FROM studio.scene_versions s
  JOIN studio.film_dealer_clips k
    ON k.dealer_id = s.film_dealer_id AND k.dealer_version = s.film_dealer_version AND k.choice <> 'bortvald'
  JOIN studio.film_clips c ON c.id = k.clip_id
  CROSS JOIN LATERAL (VALUES (c.film_asset_id), (c.track_asset_id)) AS d (asset_id)
) AS f
WHERE f.asset_id IS NOT NULL;
