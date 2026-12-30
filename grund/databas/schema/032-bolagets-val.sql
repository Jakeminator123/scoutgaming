-- Bolagets val av bakgrund och bord. Tomt betyder scenens egen. Raden är fast som resten av versionen.
ALTER TABLE publish.game_versions
  ADD COLUMN background_id uuid REFERENCES studio.backgrounds (id),
  ADD COLUMN table_design_id uuid REFERENCES studio.table_designs (id);
