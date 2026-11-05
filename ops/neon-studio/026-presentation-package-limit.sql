-- Optional 026: the same two branding CHECKs as 020, raised from 32768 to 131072 characters,
-- for presentation envelopes up to 122880 characters (capability v49 packageLimit).
-- No row, column or other constraint changes; every existing row satisfies the wider bound.
-- Tolerant code first: without 026 the writer keeps 30720 characters. Apply only after
-- Jakob's explicit yes, after the code that knows 026 runs on Vercel and Render.
-- Rollback (only while no branding is longer than 32768): run 020's two ALTERs and
-- delete the 026 ledger row.
ALTER TABLE croupier_studio.operator_packages DROP CONSTRAINT operator_packages_branding_check, ADD CONSTRAINT operator_packages_branding_check CHECK (length(branding) BETWEEN 2 AND 131072);
ALTER TABLE croupier_studio.operator_branding_drafts DROP CONSTRAINT operator_branding_drafts_branding_check, ADD CONSTRAINT operator_branding_drafts_branding_check CHECK (length(branding) BETWEEN 2 AND 131072);
