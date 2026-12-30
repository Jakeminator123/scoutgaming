-- Bolagets eget bord när scenens används i stället, för att filmen kräver en annan form. Annars tom. Raden är fast som
-- resten av versionen.
ALTER TABLE publish.game_versions
  ADD COLUMN own_table_design_id uuid REFERENCES studio.table_designs (id)
    CONSTRAINT game_versions_own_table CHECK (own_table_design_id IS NULL OR table_design_id IS NULL);
