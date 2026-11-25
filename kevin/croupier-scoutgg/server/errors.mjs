// The game process's structured error log (vendor/croupier/error-log.mjs, the same file as web/error-log.mjs):
// one JSON line per caught error or failed call; level error also to Slack through ERROR_ALERT_WEBHOOK_URL (Secret).
import { createErrorLog, reasonOf, scrub } from '../vendor/croupier/error-log.mjs';
export const errors = createErrorLog({ service: 'game' });
export { reasonOf };
export const whereOf = (e) => scrub(String(e?.stack ?? '').split('\n').find((l) => /^\s+at /.test(l))?.trim() ?? '', 160);
// an uncaught exception still ends the process as before; the monitor only writes its line first
process.on('uncaughtExceptionMonitor', (e, origin) => errors.error('process', 'uncaught_exception', { origin, reason: reasonOf(e), where: whereOf(e) }));
