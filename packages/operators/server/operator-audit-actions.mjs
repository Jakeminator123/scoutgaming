// Bolagsjournalens åtgärder (croupier_studio.operator_audit_events.action).
// Listan speglar tabellens CHECK: 006 skapade den, Studio-migrering 022 utökar
// den med partnerns egna åtgärder: spelbordens läge och spelinställningsutkast
// (#602) och begäran om material eller nyckelrotation (#605). Studio 028 lägger
// till spelbordets adress och bolagets portalinställningar (operatörsvägen, P2).
// operator-store.mjs och ops/neon-studio/migrations.mjs läser härifrån, så att
// lagret, migreringens källa och strukturbeviset aldrig glider isär.
export const OPERATOR_AUDIT_ACTIONS_006 = Object.freeze(['operator.create', 'role.save', 'membership.create', 'membership.update',
  'team.invite', 'team.role', 'team.suspend', 'team.reactivate', 'membership.activate', 'membership.compensate', 'package.publish']);
// Partnerns spelbordsåtgärder (partner-table-api.mjs): läge och spelinställningsutkast.
export const PARTNER_TABLE_ACTIONS = Object.freeze(['room.state', 'room.settings']);
// Partnerns begäran (partner-session.mjs): material och nyckelrotation.
export const PARTNER_REQUEST_ACTIONS = Object.freeze(['request.material', 'request.key-rotation']);
// Allt som 022 lägger till.
export const PARTNER_JOURNAL_ACTIONS = Object.freeze([...PARTNER_TABLE_ACTIONS, ...PARTNER_REQUEST_ACTIONS]);
export const OPERATOR_AUDIT_ACTIONS_022 = Object.freeze([...OPERATOR_AUDIT_ACTIONS_006, ...PARTNER_JOURNAL_ACTIONS]);
// Allt som 028 lägger till: ett spelbords adress (resource_type package, resource_id spelbordets id)
// och bolagets portalinställningar (resource_type operator).
export const TABLE_ADDRESS_ACTION = 'table-address.update';
export const PORTAL_SETTINGS_ACTION = 'portal-settings.update';
export const OPERATOR_PORTAL_ACTIONS = Object.freeze([TABLE_ADDRESS_ACTION, PORTAL_SETTINGS_ACTION]);
export const OPERATOR_AUDIT_ACTIONS = Object.freeze([...OPERATOR_AUDIT_ACTIONS_022, ...OPERATOR_PORTAL_ACTIONS]);
// Tolerant kod före 022: utan versionen i ledgern skriver lagret ingen av
// åtgärderna ovan och svarar 503 studio_migration_required.
export const PARTNER_JOURNAL_STORAGE_VERSION = '022';
// Tolerant kod före 028: operator-portal-store.mjs läser null och nekar skrivningar.
export const OPERATOR_PORTAL_STORAGE_VERSION = '028';
export const OPERATOR_AUDIT_ACTION_CONSTRAINT = 'operator_audit_events_action_check';
// Migreringarnas satser för CHECK:en, exakt (blanktecken normaliserade), och CHECK:en som
// PostgreSQL återger den (pg_get_constraintdef) efter 006, 022 och 028.
const quoted = actions => actions.map(action => `'${action}'`).join(',');
const actionAlter = actions => `ALTER TABLE croupier_studio.operator_audit_events DROP CONSTRAINT ${OPERATOR_AUDIT_ACTION_CONSTRAINT}, ADD CONSTRAINT ${OPERATOR_AUDIT_ACTION_CONSTRAINT} CHECK (action IN (${quoted(actions)}))`;
export const PARTNER_JOURNAL_ALTER = actionAlter(OPERATOR_AUDIT_ACTIONS_022);
export const OPERATOR_PORTAL_JOURNAL_ALTER = actionAlter(OPERATOR_AUDIT_ACTIONS);
export const operatorAuditActionCheck = actions => `CHECK (action = ANY (ARRAY[${actions.map(action => `'${action}'::text`).join(', ')}]))`;
