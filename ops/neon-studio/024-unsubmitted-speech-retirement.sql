-- Tolerant reader first; no retirement is enabled without trusted writer/drain
-- readers and explicit plan/verify/apply. No journal, request or cost is deleted.
ALTER TABLE croupier_studio.gpu_sessions DROP CONSTRAINT gpu_sessions_terminal_reason_check, ADD CONSTRAINT gpu_sessions_terminal_reason_check CHECK (terminal_reason IN ('provider', 'expired_missing_status', 'unsubmitted_reservation'));
ALTER TABLE croupier_studio.gpu_sessions ADD COLUMN retirement_evidence jsonb CONSTRAINT gpu_sessions_retirement_evidence_check CHECK (retirement_evidence IS NULL OR (jsonb_typeof(retirement_evidence) = 'object' AND octet_length(retirement_evidence::text) <= 32768));
ALTER TABLE croupier_studio.gpu_sessions ADD CONSTRAINT gpu_sessions_unsubmitted_retirement_check CHECK (((terminal_reason = 'unsubmitted_reservation') IS TRUE) = (retirement_evidence IS NOT NULL));
ALTER TABLE croupier_studio.gpu_sessions ADD CONSTRAINT gpu_sessions_unsubmitted_job_check CHECK (terminal_reason <> 'unsubmitted_reservation' OR (job_id IS NULL AND cancel_requested_at_ms IS NULL AND terminal_status = 'CANCELLED' AND released_at_ms IS NOT NULL));
