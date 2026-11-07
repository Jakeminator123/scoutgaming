-- Jakob's 7 November 2026 decision: raise the speech budget ceilings from 10 to
-- 18 USD per session and from 60 to 80 USD per day. Technical capacity only: the
-- daily GPU CHECK 60 -> 80 USD and the per-reservation CHECK 10 -> 18 USD. The
-- persisted policy row is raised separately by the operator; all retained
-- reservation/ledger rows remain unchanged. Deployment-optional like 018 and 019.
ALTER TABLE croupier_studio.gpu_budget_policies DROP CONSTRAINT gpu_budget_policies_daily_budget_micro_usd_check, ADD CONSTRAINT gpu_budget_policies_daily_budget_micro_usd_check CHECK (daily_budget_micro_usd BETWEEN 1 AND 80000000);
ALTER TABLE croupier_studio.gpu_reservations DROP CONSTRAINT gpu_reservations_reserved_micro_usd_check, ADD CONSTRAINT gpu_reservations_reserved_micro_usd_check CHECK (reserved_micro_usd BETWEEN 1 AND 18000000);
