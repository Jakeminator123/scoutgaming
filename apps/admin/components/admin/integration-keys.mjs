import { approvedGameOrigin, demoCreditReceipt, DEMO_CURRENCIES, DEMO_LANGUAGES, formatMoney, readCreditAmount } from '../../client/admin/lib/demo-builder.mjs';
import { normalizeDisplayName } from '../../../../packages/studio-access/display-name.mjs';
import { approvedPartnerLaunchUrl } from '../../lib/partner-launch-url.mjs';
import { ADMIN_BASE } from './admin-menu.mjs';
import { byName } from './admin-list-view.mjs';

// Integration: bolagens nycklar till spelet. Rutterna är Admins befintliga (GET apikeys, POST apikeys/create,
// apikeys/revoke, apikeys/rotate, apikeys/launch och apikeys/credit) och servern äger behörighet och regler.
// Här finns listan, dialogernas lägen och orden.
// Nyckel, hemlighet och spellänk finns bara i en öppen dialogs läge. De loggas aldrig, sparas aldrig och står
// aldrig i ett felmeddelande; de töms när dialogen stängs.

export const SYSTEM_HREF = `${ADMIN_BASE}/system`;
export const INTEGRATION_HREF = `${SYSTEM_HREF}/integration`;
export const KEY_NAME_MAX = 80;

/** Rättigheterna i klartext, i serverns ordning (lib/studio-admin-accounts.mjs SCOPES). */
export const KEY_RIGHTS = Object.freeze([
  Object.freeze({ id: 'launch', label: 'Starta spelare' }), Object.freeze({ id: 'play', label: 'Spela' }),
  Object.freeze({ id: 'wallet', label: 'Saldo' }), Object.freeze({ id: 'history', label: 'Spelhistorik' }),
  Object.freeze({ id: 'lobby', label: 'Spelbord i lobbyn' }), Object.freeze({ id: 'events', label: 'Händelser' }),
]);
/** Förvalet för en ny nyckel är detsamma som i gamla Admin: alla rättigheter, som en vanlig integration behöver. */
export const DEFAULT_RIGHTS = Object.freeze(KEY_RIGHTS.map(right => right.id));
const RIGHT_IDS = new Set(DEFAULT_RIGHTS);

const ACTIONS = Object.freeze({ create: 'POST apikeys/create', revoke: 'POST apikeys/revoke', rotate: 'POST apikeys/rotate', launch: 'POST apikeys/launch', credit: 'POST apikeys/credit' });
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/u;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max && !CONTROL.test(value);
const date = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'medium', timeZone: 'UTC' });
function day(value) {
  const time = typeof value === 'string' && value ? new Date(value).getTime() : NaN;
  return Number.isFinite(time) ? date.format(time) : '';
}

/** Vad inloggningen får göra här, ur sessionens availableActions och spelets adress. */
export function integrationPermissions(session) {
  const actions = new Set(Array.isArray(session?.availableActions) ? session.availableActions.filter(row => typeof row === 'string') : []);
  const gameOrigin = approvedGameOrigin(session?.gameOrigin);
  const mayLaunch = actions.has(ACTIONS.launch);
  return { canCreate: actions.has(ACTIONS.create), canRevoke: actions.has(ACTIONS.revoke), canRotate: actions.has(ACTIONS.rotate), canLaunch: mayLaunch && Boolean(gameOrigin), canCredit: actions.has(ACTIONS.credit), gameOrigin,
    launchHinder: !mayLaunch ? 'Din inloggning får inte skapa spellänkar.' : !gameOrigin ? 'Spelets adress saknas i serverns inställningar, så spellänkar kan inte skapas.' : '' };
}

/**
 * Nycklarna och de bolag en ny nyckel kan höra till, eller null när svaret inte går att läsa.
 * Bara det sidan visar plockas ur svaret: aldrig nyckel, hemlighet eller plånbokens adress.
 */
export function integrationKeys(payload) {
  if (!Array.isArray(payload?.keys)) return null;
  const operators = (Array.isArray(payload.operators) ? payload.operators : []).filter(row => row && typeof row.id === 'string' && ID.test(row.id));
  const names = new Map(operators.map(row => [row.id, text(row.name, 200) ? row.name.trim() : row.id]));
  const companies = operators.filter(row => row.status === 'active').map(row => ({ id: row.id, name: names.get(row.id) })).sort(byName);
  const keys = payload.keys.filter(row => row && typeof row.id === 'string' && ID.test(row.id)).map(row => {
    const scopes = Array.isArray(row.scopes) ? row.scopes.filter(scope => RIGHT_IDS.has(scope)) : [];
    const operatorId = typeof row.operatorId === 'string' && ID.test(row.operatorId) ? row.operatorId : null;
    const revoked = Boolean(row.revoked_at);
    // Egen plånbok läses bara som ja eller nej (serverns wallet_configured); adressen följer aldrig med. Spelet
    // skapar inga spellänkar och fyller inte på för en sådan nyckel (services/game/storage/async-partner-api.mjs).
    const ownWallet = row.wallet_configured === true;
    return { id: row.id, name: text(row.name, KEY_NAME_MAX) ? row.name.trim() : 'Utan namn',
      company: operatorId ? text(row.operatorName, 200) ? row.operatorName.trim() : names.get(operatorId) ?? 'Okänt bolag' : 'Inget bolag',
      rights: KEY_RIGHTS.filter(right => scopes.includes(right.id)).map(right => right.label).join(', ') || 'Inga',
      created: day(row.created_at) || '—', revoked, revokedOn: revoked ? day(row.revoked_at) : '', lastUsed: day(row.last_used) || 'Aldrig', ownWallet,
      launch: !revoked && !ownWallet && scopes.includes('launch'), credit: !revoked && scopes.includes('wallet') && !ownWallet };
  });
  // Aktiva nycklar först; inom varje grupp serverns ordning (nyast först).
  return { keys: [...keys.filter(key => !key.revoked), ...keys.filter(key => key.revoked)], companies,
    binding: payload.operatorBinding === 'ready' || payload.operatorBinding === 'pending' ? payload.operatorBinding : 'unknown' };
}

/** Varför en ny nyckel inte kan skapas, eller tomt. */
export function createHinder(list, permissions) {
  if (!permissions?.canCreate) return 'Din inloggning får inte skapa nycklar.';
  if (list?.binding === 'pending') return 'Nya nycklar kan inte skapas ännu: databasen saknar kopplingen mellan nyckel och bolag.';
  if (!list?.companies.length) return 'Det finns inget aktivt bolag. Skapa eller aktivera ett bolag först.';
  return '';
}

// Anrop ----------------------------------------------------------------------
/** POST till Admins befintliga rutt. Ett svar som inte kom fram ger status 0; serverns text visas aldrig. */
async function post(fetchImpl, action, body) {
  let response;
  try {
    response = await fetchImpl(`/admin-app/api/admin/${action}`, { method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch { return { status: 0, payload: null }; }
  return { status: response.status, ok: response.ok, payload: await response.json().catch(() => null) };
}
const REFUSED = Object.freeze({ 400: 'Uppgifterna godtogs inte. Kontrollera fälten.', 401: 'Logga in igen för att fortsätta.', 403: 'Du saknar behörighet för det här.',
  404: 'Nyckeln finns inte längre. Ladda om sidan.', 409: 'Nyckeln har ändrats. Ladda om sidan.', 422: 'Uppgifterna godtogs inte. Kontrollera fälten.', 429: 'För många försök. Vänta en stund.' });
// Bara de fasta koder apikeys/create svarar med läses ur ett nej (lib/studio-admin-api.mjs); de betyder att ingen nyckel skapades.
const CREATE_CODES = Object.freeze({ partner_key_operator_schema_pending: 'Ingen nyckel skapades: databasen saknar ännu kopplingen mellan nyckel och bolag.',
  partner_key_operator_invalid: 'Ingen nyckel skapades: bolaget finns inte längre eller är avstängt. Ladda om sidan.' });
const refused = status => REFUSED[status] ?? 'Åtgärden gick inte att göra.';
const CREATE_UNSURE = 'Svaret kunde inte bekräftas, så nyckeln kan ha skapats. Stäng och se efter i listan innan du försöker igen.';
const KEY = /^ck_live_[A-Za-z0-9_-]{24}$/, SECRET = /^cs_[A-Za-z0-9_-]{43}$/;

/** Skapar nyckeln. Svarar { ok, id, name, key, secret } eller { ok: false, message, unsure, keyId }. */
export async function createKey(fetchImpl, body) {
  const { status, ok, payload } = await post(fetchImpl, 'apikeys/create', body);
  if (!status) return { ok: false, unsure: true, keyId: null, message: CREATE_UNSURE };
  if (!ok) {
    const code = typeof payload?.code === 'string' && Object.hasOwn(CREATE_CODES, payload.code) ? payload.code : '';
    if (code) return { ok: false, unsure: false, keyId: null, message: CREATE_CODES[code] };
    return status >= 500 ? { ok: false, unsure: true, keyId: null, message: CREATE_UNSURE } : { ok: false, unsure: false, keyId: null, message: refused(status) };
  }
  const created = payload?.ok === true && payload.key && typeof payload.key === 'object' ? payload.key : null;
  if (!created || typeof created.id !== 'string' || !ID.test(created.id)) return { ok: false, unsure: true, keyId: null, message: CREATE_UNSURE };
  if (!KEY.test(created.key ?? '') || !SECRET.test(created.secret ?? '')) {
    return { ok: false, unsure: true, keyId: created.id, message: 'Nyckeln skapades, men nyckel och hemlighet kunde inte visas. Återkalla den och skapa en ny.' };
  }
  return { ok: true, id: created.id, name: text(created.name, KEY_NAME_MAX) ? created.name.trim() : body.name, key: created.key, secret: created.secret };
}

/** Återkallar nyckeln. Kastar en mening som går att visa. */
export async function revokeKey(fetchImpl, id) {
  const { status, ok, payload } = await post(fetchImpl, 'apikeys/revoke', { id });
  if (ok && payload?.ok === true) return;
  if (!status || status >= 500 || ok) throw Error('Svaret kunde inte bekräftas. Ladda om sidan och se efter om nyckeln är återkallad.');
  throw Error(refused(status));
}

// Egen plånbok och IP-lista ----------------------------------------------------
// Samma regler som servern (lib/studio-admin-accounts.mjs walletUrl och ipAllow); servern prövar igen och avgör.
export const WALLET_MAX = 2048, IPS_MAX = 2048, IPS_COUNT = 50;
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)$/;
function isIPv6(value) {
  if (!value.includes(':') || /[^0-9A-Fa-f:.]/.test(value)) return false;
  try { return new URL(`http://[${value}]/`).hostname.startsWith('['); } catch { return false; }
}
const isIp = value => IPV4.test(value) || isIPv6(value);
const blank = value => typeof value !== 'string' || value.trim() === '';

/** Plånbokens adress som servern godtar, null när fältet är tomt, eller undefined när den inte godtas. */
export function walletAddress(value) {
  if (blank(value)) return null;
  if (!text(value, WALLET_MAX)) return undefined;
  let url; try { url = new URL(value.trim()); } catch { return undefined; }
  const host = url.hostname.toLowerCase(), ipv4 = host.split('.').map(Number);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.port
    || !host.includes('.') || /(?:^|\.)(?:localhost|local|internal|invalid|test)$/.test(host)
    || host.startsWith('[') || IPV4.test(host) && (ipv4[0] === 0 || ipv4[0] === 10 || ipv4[0] === 127 || ipv4[0] >= 224
      || ipv4[0] === 169 && ipv4[1] === 254 || ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31
      || ipv4[0] === 192 && ipv4[1] === 168 || ipv4[0] === 100 && ipv4[1] >= 64 && ipv4[1] <= 127)) return undefined;
  return value.trim();
}

/** IP-listan som servern godtar (kommaseparerad), null när fältet är tomt, eller undefined när den inte godtas. */
export function ipList(value) {
  if (blank(value)) return null;
  if (!text(value, IPS_MAX)) return undefined;
  const ips = value.split(',').map(part => part.trim());
  if (ips.length > IPS_COUNT || ips.some(ip => !isIp(ip)) || new Set(ips).size !== ips.length) return undefined;
  return ips.join(',');
}
export const WALLET_PROBLEM = 'Plånbokens adress ska börja med https:// och peka på bolagets server, utan port, inloggning eller #.';
export const IPS_PROBLEM = `Skriv högst ${IPS_COUNT} olika IP-adresser, åtskilda med kommatecken.`;

// Ny nyckel ------------------------------------------------------------------
function firstChoice(companies) {
  const only = companies.length === 1 ? companies[0] : null;
  return { operatorId: only?.id ?? '', name: only ? only.name.slice(0, KEY_NAME_MAX) : '', named: false, rights: [...DEFAULT_RIGHTS], wallet: '', ips: '' };
}

/** Det dialogen visar utöver läget: vad som saknas och om Skapa går att trycka. */
export function newKeyView(state) {
  const company = state.companies.find(row => row.id === state.choice.operatorId) ?? null;
  const orphan = Boolean(state.error?.keyId && state.revoking !== 'done');
  const missing = state.error?.unsure ? 'Stäng och se efter i listan innan du försöker igen.' : !company ? 'Välj ett bolag.'
    : !text(state.choice.name, KEY_NAME_MAX) ? `Ge nyckeln ett namn på högst ${KEY_NAME_MAX} tecken.` : !state.choice.rights.length ? 'Välj minst en rättighet.'
    : walletAddress(state.choice.wallet) === undefined ? WALLET_PROBLEM : ipList(state.choice.ips) === undefined ? IPS_PROBLEM : '';
  return { company, orphan, missing, canStart: Boolean(!state.busy && !state.result && !state.hinder && !missing && state.permissions?.canCreate) };
}

export function createNewKey({ companies, permissions, hinder = '', fetchImpl = (input, init) => fetch(input, init) }) {
  const start = () => ({ choice: firstChoice(companies), busy: false, result: null, error: null, revoking: 'idle', revokeError: '' });
  let state = Object.freeze({ open: false, companies, permissions, hinder, checkList: false, ...start() });
  const listeners = new Set();
  const set = next => { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); };
  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    open() { if (!state.open) set({ open: true, ...start() }); },
    /**
     * Stänger och tömmer nyckel och hemlighet. Mitt i en skrivning stängs inget. Svarar om listan ska läsas om
     * (något skrevs eller kan ha skrivits), eller false när dialogen inte gick att stänga.
     */
    close() {
      if (state.busy || state.revoking === 'busy') return false;
      const refresh = Boolean(state.result || state.error?.unsure || state.revoking === 'done');
      set({ open: false, checkList: state.checkList || Boolean(state.error?.unsure), ...start() });
      return { refresh };
    },
    /** Sidan lämnas: nyckel och hemlighet tas bort ur minnet även om svaret inte är läst. */
    forget() { set({ open: false, result: null }); },
    change(patch) {
      if (state.busy || state.result) return;
      let choice = state.choice;
      if (typeof patch.operatorId === 'string' && patch.operatorId !== choice.operatorId) {
        const company = state.companies.find(row => row.id === patch.operatorId);
        if (!company) return;
        choice = { ...choice, operatorId: company.id, name: choice.named ? choice.name : company.name.slice(0, KEY_NAME_MAX) };
      }
      if (typeof patch.name === 'string') choice = { ...choice, name: patch.name.slice(0, KEY_NAME_MAX), named: true };
      if (typeof patch.wallet === 'string') choice = { ...choice, wallet: patch.wallet.slice(0, WALLET_MAX) };
      if (typeof patch.ips === 'string') choice = { ...choice, ips: patch.ips.slice(0, IPS_MAX) };
      if (typeof patch.right === 'string' && RIGHT_IDS.has(patch.right)) {
        const on = patch.on === true;
        choice = { ...choice, rights: DEFAULT_RIGHTS.filter(id => id === patch.right ? on : choice.rights.includes(id)) };
      }
      // Ett osäkert svar står kvar: annars försvinner beskedet som hindrar en andra nyckel.
      set({ choice, error: state.error?.unsure ? state.error : null });
    },
    async start() {
      const view = newKeyView(state);
      if (!view.canStart) return;
      set({ busy: true, error: null });
      // Plånbok och IP-lista skickas bara när de är ifyllda; tomma fält betyder vår plånbok och alla adresser.
      const walletUrl = walletAddress(state.choice.wallet), ipAllow = ipList(state.choice.ips);
      const result = await createKey(fetchImpl, { operatorId: view.company.id, name: state.choice.name.trim(), scopes: [...state.choice.rights],
        ...(walletUrl ? { walletUrl } : {}), ...(ipAllow ? { ipAllow } : {}) });
      // Stängdes sidan under tiden (forget) visas inget: dialogen är borta.
      if (!state.open) { set({ busy: false }); return; }
      set(result.ok ? { busy: false, checkList: false, result: { id: result.id, name: result.name, key: result.key, secret: result.secret } }
        : { busy: false, error: { message: result.message, unsure: result.unsure, keyId: result.keyId } });
    },
    /** Återkallar en nyckel som skapades men vars hemlighet inte gick att visa. */
    async revokeOrphan() {
      const keyId = state.error?.keyId;
      if (!keyId || state.busy || state.revoking !== 'idle' || !state.permissions?.canRevoke) return;
      set({ revoking: 'busy', revokeError: '' });
      try { await revokeKey(fetchImpl, keyId); set({ revoking: 'done' }); }
      catch (error) { set({ revoking: 'idle', revokeError: error.message }); }
    },
  };
}

// Spellänk och påfyllning -----------------------------------------------------
export const LAUNCH_LANGUAGES = DEMO_LANGUAGES;
export const LAUNCH_CURRENCIES = DEMO_CURRENCIES;
const LAUNCH_UNSURE = 'Svaret kom inte fram, så ingen länk visas. Försök igen.';
const CREDIT_UNSURE = 'Svaret kunde inte bekräftas, så påfyllningen kan ha gått igenom. Se saldot i spelet innan du fyller på igen.';
const textOrNull = (value, max) => text(value, max) ? value : null;

/** Det spellänken visar ur spelets svar, eller null när länken inte är spelets godkända adress. */
export function launchReceipt(payload, gameOrigin) {
  const url = payload?.ok === true ? approvedPartnerLaunchUrl(payload.url, gameOrigin) : null;
  if (!url) return null;
  const balance = typeof payload.balance === 'number' && Number.isFinite(payload.balance) && payload.balance >= 0 ? payload.balance : null;
  const currency = DEMO_CURRENCIES.includes(payload.currency) ? payload.currency : null;
  return { link: url.href, playerId: textOrNull(payload.playerId, 256), balance: balance === null ? '' : formatMoney(balance, currency) };
}

export function launchProblem(form) {
  try { normalizeDisplayName(form.displayName); return ''; } catch { return 'Skriv spelarens namn, högst 40 tecken.'; }
}

export function createKeyLaunch({ key, permissions, fetchImpl = (input, init) => fetch(input, init) }) {
  const start = () => ({ form: { displayName: 'Testspelare', language: 'en', currency: 'EUR' }, busy: false, result: null, error: '', amount: '100', crediting: false, credited: '', creditError: '', creditUnsure: false });
  let state = Object.freeze({ open: false, ...start() });
  const listeners = new Set();
  const set = next => { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); };
  const canCredit = () => Boolean(key.credit && permissions?.canCredit && state.result?.playerId && !state.crediting && !state.creditUnsure);
  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    canCredit,
    open() { if (!state.open) set({ open: true, ...start() }); },
    /** Stänger och tömmer länken. Mitt i en skrivning stängs inget. */
    close() { if (state.busy || state.crediting) return false; set({ open: false, ...start() }); return true; },
    forget() { set({ open: false, result: null }); },
    change(patch) {
      if (state.busy || state.result) return;
      const form = { ...state.form };
      if (typeof patch.displayName === 'string') form.displayName = patch.displayName.slice(0, 80);
      if (DEMO_LANGUAGES.some(row => row.id === patch.language)) form.language = patch.language;
      if (DEMO_CURRENCIES.includes(patch.currency)) form.currency = patch.currency;
      set({ form, error: '' });
    },
    async start() {
      if (state.busy || state.result || !key.launch || !permissions?.canLaunch) return;
      const problem = launchProblem(state.form);
      if (problem) { set({ error: problem }); return; }
      set({ busy: true, error: '' });
      const { status, ok, payload } = await post(fetchImpl, 'apikeys/launch', { id: key.id, displayName: normalizeDisplayName(state.form.displayName), currency: state.form.currency, language: state.form.language });
      if (!state.open) { set({ busy: false }); return; }
      if (!status) { set({ busy: false, error: LAUNCH_UNSURE }); return; }
      if (!ok) { set({ busy: false, error: status >= 500 ? 'Spelet svarade inte. Försök igen om en stund.' : refused(status) }); return; }
      const result = launchReceipt(payload, permissions.gameOrigin);
      set(result ? { busy: false, result } : { busy: false, error: 'Spelets länk stämmer inte med spelets adress, så den visas inte.' });
    },
    setAmount(value) { if (!state.crediting) set({ amount: String(value).slice(0, 20), creditError: '' }); },
    /** Fyller på testspelarens saldo. Efter ett osäkert svar går det inte att fylla på igen i samma dialog. */
    async credit() {
      if (!canCredit()) return;
      const { amount, missing } = readCreditAmount(state.amount);
      if (missing) { set({ creditError: missing }); return; }
      const playerId = state.result.playerId;
      set({ crediting: true, creditError: '', credited: '' });
      const { status, ok, payload } = await post(fetchImpl, 'apikeys/credit', { id: key.id, playerId, amount });
      if (!state.open) { set({ crediting: false }); return; }
      if (!status || status >= 500 || ok && payload?.ok !== true) { set({ crediting: false, creditUnsure: true, creditError: CREDIT_UNSURE }); return; }
      if (!ok) { set({ crediting: false, creditError: refused(status) }); return; }
      const receipt = demoCreditReceipt(payload, playerId);
      set({ crediting: false, credited: receipt.balance === null ? 'Saldot är påfyllt.' : `Saldot är påfyllt. Nytt saldo: ${formatMoney(receipt.balance, receipt.currency)}.` });
    },
  };
}

// Rotera hemlighet -------------------------------------------------------------
// Spelet byter bara hemligheten; nyckeln är densamma (services/game/storage/async-partner-api.mjs rotate). Den gamla
// hemligheten slutar gälla direkt, spelare som startats med nyckeln loggas ut (services/game/server.mjs) och
// spellänkar som skapats med den slutar fungera.
export const ROTATE_CONSEQUENCE = 'Nyckeln får en ny hemlighet och den gamla slutar gälla direkt. Bolagets system kan inte starta spel förrän det har fått den nya, spelare som startats med nyckeln loggas ut och spellänkar som skapats med den slutar fungera. Nyckeln är densamma. Det går inte att ångra.';
const ROTATE_UNSURE = 'Svaret kunde inte bekräftas, så hemligheten kan ha bytts. Har den bytts gäller den gamla inte längre, och nyckeln måste roteras igen för att få en hemlighet som går att se.';
const ROTATE_HIDDEN = 'Hemligheten byttes, men den nya kunde inte visas. Den gamla gäller inte längre. Stäng och rotera igen för att få en hemlighet som går att se.';

/** Byter nyckelns hemlighet. Svarar { ok, secret } eller { ok: false, message, unsure }. */
export async function rotateSecret(fetchImpl, id) {
  const { status, ok, payload } = await post(fetchImpl, 'apikeys/rotate', { id });
  if (!status || status >= 500) return { ok: false, unsure: true, message: ROTATE_UNSURE };
  if (!ok) return { ok: false, unsure: false, message: refused(status) };
  if (payload?.ok !== true || payload.id !== id) return { ok: false, unsure: true, message: ROTATE_UNSURE };
  if (typeof payload.secret !== 'string' || !SECRET.test(payload.secret)) return { ok: false, unsure: true, message: ROTATE_HIDDEN };
  return { ok: true, secret: payload.secret };
}

export function createKeyRotation({ key, permissions, fetchImpl = (input, init) => fetch(input, init) }) {
  const start = () => ({ busy: false, secret: '', error: '', unsure: false });
  let state = Object.freeze({ open: false, ...start() });
  const listeners = new Set();
  const set = next => { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); };
  const canStart = () => Boolean(!key.revoked && permissions?.canRotate && !state.busy && !state.secret && !state.unsure);
  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    canStart,
    open() { if (!state.open) set({ open: true, ...start() }); },
    /** Stänger och tömmer hemligheten. Mitt i en skrivning stängs inget. */
    close() { if (state.busy) return false; set({ open: false, ...start() }); return true; },
    forget() { set({ open: false, secret: '' }); },
    /** Ett tryck byter hemligheten en gång. Efter ett osäkert svar går det inte att rotera igen i samma dialog. */
    async start() {
      if (!state.open || !canStart()) return;
      set({ busy: true, error: '' });
      const result = await rotateSecret(fetchImpl, key.id);
      if (!state.open) { set({ busy: false }); return; }
      set(result.ok ? { busy: false, secret: result.secret } : { busy: false, error: result.message, unsure: result.unsure });
    },
  };
}

// Fyll på för ett valfritt spelar-id ---------------------------------------------
// Samma villkor som gamla Admin: nyckeln är aktiv, har rätten Saldo och ingen egen plånbok (IntegrationKey.credit).
// Spelet skapar spelaren hos nyckeln om id:t är nytt (services/game/storage/async-partner-api.mjs credit).
export const PLAYER_ID_MAX = 256;
const CREDIT_ANY_UNSURE = 'Svaret kunde inte bekräftas, så påfyllningen kan ha gått igenom. Stäng och kontrollera spelarens saldo innan du fyller på igen.';

/** Vad som saknas innan påfyllningen kan skickas, eller tomt. */
export function creditProblem(form) {
  if (!text(form.playerId, PLAYER_ID_MAX)) return `Skriv spelarens id, högst ${PLAYER_ID_MAX} tecken.`;
  return readCreditAmount(form.amount).missing;
}

export function createKeyCredit({ key, permissions, fetchImpl = (input, init) => fetch(input, init) }) {
  const start = () => ({ form: { playerId: '', amount: '100' }, busy: false, credited: '', error: '', unsure: false });
  let state = Object.freeze({ open: false, ...start() });
  const listeners = new Set();
  const set = next => { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); };
  const canStart = () => Boolean(key.credit && permissions?.canCredit && !state.busy && !state.credited && !state.unsure);
  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    canStart,
    open() { if (!state.open) set({ open: true, ...start() }); },
    close() { if (state.busy) return false; set({ open: false, ...start() }); return true; },
    forget() { set({ open: false }); },
    change(patch) {
      if (!canStart()) return;
      const form = { ...state.form };
      if (typeof patch.playerId === 'string') form.playerId = patch.playerId.slice(0, PLAYER_ID_MAX + 20);
      if (typeof patch.amount === 'string') form.amount = patch.amount.slice(0, 20);
      set({ form, error: '' });
    },
    /** Ett tryck fyller på en gång. Efter ett osäkert svar eller en lyckad påfyllning skickas inget mer i samma dialog. */
    async start() {
      if (!state.open || !canStart()) return;
      const problem = creditProblem(state.form);
      if (problem) { set({ error: problem }); return; }
      const playerId = state.form.playerId.trim(), { amount } = readCreditAmount(state.form.amount);
      set({ busy: true, error: '' });
      const { status, ok, payload } = await post(fetchImpl, 'apikeys/credit', { id: key.id, playerId, amount });
      if (!state.open) { set({ busy: false }); return; }
      if (!status || status >= 500 || ok && payload?.ok !== true) { set({ busy: false, unsure: true, error: CREDIT_ANY_UNSURE }); return; }
      if (!ok) { set({ busy: false, error: refused(status) }); return; }
      const receipt = demoCreditReceipt(payload, playerId);
      set({ busy: false, credited: receipt.balance === null ? `Saldot för ${playerId} är påfyllt.` : `Saldot för ${playerId} är påfyllt. Nytt saldo: ${formatMoney(receipt.balance, receipt.currency)}.` });
    },
  };
}
