import {canonicalGameDestination} from '../../../packages/navigation/game-entry.mjs';
import {normalizePlayerUsername, playerAccountProblem} from './player-account-rules.mjs';
const form = document.querySelector('form');
const status = document.querySelector('#status');
const submit = document.querySelector('#submit');
const password = document.querySelector('#password');
const username = document.querySelector('#username');
const help = document.querySelector('#login-help');
const administratorEntry = document.querySelector('#legacy-admin');
const destination = '/lobby';
// Roulette returns to its room through /game?game=roulette; /play/roulette is
// still accepted from documents opened before that address existed.
function rouletteReturnPath() {
  const raw = new URL(location.href).searchParams.get('returnTo');
  if (!raw?.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return null;
  const url = new URL(raw,location.origin);
  if (url.origin !== location.origin || raw.split('?')[0] !== url.pathname || url.hash) return null;
  const keys = url.pathname === '/game' ? ['game','operator','table','dealer'] : url.pathname === '/play/roulette' ? ['operator','table','dealer'] : null;
  if (!keys || [...url.searchParams.keys()].some(key=>!keys.includes(key)||url.searchParams.getAll(key).length!==1)) return null;
  if (url.pathname === '/game' && url.searchParams.get('game') !== 'roulette') return null;
  return url.pathname+url.search;
}
const gameDestination = rouletteReturnPath() ?? (document.documentElement.dataset.gamePath === '/blackjack'
  ? canonicalGameDestination(new URL(location.href,location.origin),{includeLaunch:false}) : destination);
let busy = false, loginEndpoint = null, localLogin = false;
submit.disabled = true;
function loginError(code) {
  return ({401:'Inloggningen kunde inte verifieras. Kontrollera användarnamn och lösenord.',
    403:'Kontot har inte tillgång till spelet.',429:'För många försök. Vänta och försök igen.'})[code]
    || 'Inloggningen är tillfälligt otillgänglig. Försök igen senare.';
}
form.onsubmit = async event => {
  event.preventDefault(); if (busy || !loginEndpoint) return;
  busy = true; submit.disabled = true; status.textContent = 'Loggar in…';
  const body = {[localLogin ? 'username' : 'email']:username.value.trim(),password:password.value};
  password.value = '';
  try {
    const response = await fetch(loginEndpoint, {
      method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify(body),
    });
    if (!response.ok) { status.textContent = loginError(response.status); return; }
    const result = await response.json();
    if (result?.ok !== true) throw Error('login_unconfirmed');
    location.assign(gameDestination);
  } catch { status.textContent = loginError(503); }
  finally { delete body.password; busy = false; submit.disabled = false; }
};

// A new player account (POST /api/auth/player/register) where the engine has player accounts.
// The page checks the server's own rules first (player-account-rules.mjs); the server sets the
// session, so a created account opens the same destination as a login, table included.
const registration = Object.fromEntries(['register-form','register-entry','register-username','register-password',
  'register-confirm','register-error','register-submit','show-register','show-login'].map(id => [id, document.querySelector('#' + id)]));
const registrationShown = Object.values(registration).every(Boolean);
const registerText = {
  username:'Användarnamnet ska vara 3–32 tecken: a–z, 0–9, punkt, bindestreck eller understreck, och börja med en bokstav eller siffra.',
  password:'Lösenordet ska vara 12–128 tecken.',
  confirm:'Lösenorden är inte likadana. Skriv samma lösenord i båda fälten.',
  account_unavailable:'Användarnamnet är upptaget. Välj ett annat, eller logga in om kontot är ditt.',
  closed:'Det går inte att skapa spelarkonton här just nu. Logga in med ett befintligt konto.',
  unavailable:'Kontot kunde inte skapas just nu. Försök igen senare.',
};
const registerFields = {username:registration['register-username'],password:registration['register-password'],confirm:registration['register-confirm']};
function registerProblem(field, text = registerText[field]) {
  registration['register-error'].textContent = text;
  for (const [name, input] of Object.entries(registerFields)) {
    if (name === field) input.setAttribute('aria-invalid','true'); else input.removeAttribute('aria-invalid');
  }
  registerFields[field]?.focus();
}
function limitedText(response) {
  const seconds = Number(response.headers.get('retry-after'));
  const wait = Number.isSafeInteger(seconds) && seconds > 0 ? `om cirka ${Math.ceil(seconds / 60)} min` : 'senare';
  return `För många nya konton har skapats från det här nätverket. Försök igen ${wait}, eller logga in med ett befintligt konto.`;
}
function showView(view) {
  const registering = view === 'register';
  form.hidden = registering; registration['register-form'].hidden = !registering;
  registration['register-entry'].hidden = registering; administratorEntry.hidden = registering || !localLogin;
  status.textContent = ''; registerProblem(null, '');
  (registering ? registerFields.username : username).focus();
}
let registerBusy = false;
if (registrationShown) {
  registration['show-register'].onclick = () => showView('register');
  registration['show-login'].onclick = () => showView('login');
  registration['register-form'].onsubmit = async event => {
    event.preventDefault(); if (registerBusy) return;
    const name = normalizePlayerUsername(registerFields.username.value), secret = registerFields.password.value;
    const field = playerAccountProblem(name, secret) ?? (secret === registerFields.confirm.value ? null : 'confirm');
    if (field) { registerProblem(field); return; }
    registerBusy = true; registration['register-submit'].disabled = true;
    registerProblem(null, ''); status.textContent = 'Skapar kontot…';
    const body = {username:name,password:secret};
    registerFields.password.value = ''; registerFields.confirm.value = '';
    try {
      const response = await fetch('/api/auth/player/register', {
        method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
        headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify(body),
      });
      const result = await response.json().catch(() => null);
      status.textContent = '';
      if (!response.ok) {
        if (response.status === 429) registerProblem(null, limitedText(response));
        else if (response.status === 403) registerProblem(null, registerText.closed);
        else if (result?.code === 'account_unavailable') registerProblem('username', registerText.account_unavailable);
        else if (result?.code === 'invalid_account_details' && ['username','password'].includes(result.field)) registerProblem(result.field);
        else registerProblem(null, registerText.unavailable);
        return;
      }
      if (result?.ok !== true) throw Error('registration_unconfirmed');
      status.textContent = 'Kontot är skapat. Öppnar spelet…';
      location.assign(gameDestination);
    } catch { status.textContent = ''; registerProblem(null, registerText.unavailable); }
    finally { delete body.password; registerBusy = false; registration['register-submit'].disabled = false; }
  };
}

try {
  const response = await fetch('/api/auth/session', {credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json'}});
  if (!response.ok) throw Error('session_unavailable');
  const session = await response.json();
  if (!session || typeof session !== 'object' || Array.isArray(session) || typeof session.authenticated !== 'boolean') throw Error('session_unavailable');
  password.maxLength = session.sharedCredentials === true ? 256 : 128;
  localLogin = session.sharedCredentials !== true && session.playerAccounts === true;
  loginEndpoint = localLogin ? '/api/auth/player/login' : '/api/auth/login';
  if (session.authenticated) location.replace(gameDestination);
  else {
    help.textContent = session.sharedCredentials === true
      ? 'Administratörer använder samma konto och lösenord i spelet och Admin.'
      : localLogin ? 'Här loggar du in med ditt befintliga spelarkonto. Administratörer loggar in via Admin tills spelserverns gemensamma inloggning är aktiverad.'
        : 'Logga in med ditt befintliga Scoutgaming-konto. Spelserverns gemensamma inloggning är ännu inte aktiverad.';
    administratorEntry.hidden = !localLogin;
    username.maxLength = localLogin ? 32 : 254;
    // Only an engine with player accounts accepts registration; elsewhere no form is offered (R3).
    if (registrationShown) registration['register-entry'].hidden = session.playerAccounts !== true;
    status.textContent = ''; form.hidden = false; submit.disabled = false;
  }
} catch { status.textContent = 'Inloggningen är inte tillgänglig. Ladda om för att försöka igen.'; }
