// Kontons åtgärder i Admin: en begäran till Admins befintliga API och det som kontrolleras innan den skickas.
// Servern äger behörigheten och reglerna (lib/studio-admin-accounts.mjs, lib/studio-admin-data.mjs); kontrollerna
// här finns för att säga felet i klartext innan ett lösenord lämnar sidan.
import { labUrl } from '../../lib/lab-url.mjs';

const REFUSED = Object.freeze({ 401: 'Logga in igen för att fortsätta.', 403: 'Du saknar behörighet för det här.', 404: 'Kontot finns inte längre. Ladda om sidan.',
  409: 'Inloggningsnamnet är upptaget, eller så har kontot ändrats. Ladda om sidan.', 422: 'Uppgifterna godtogs inte. Kontrollera fälten.', 429: 'För många försök. Vänta en stund och försök igen.' });
// Ett svar som inte kom fram kan ändå ha gått igenom: säg det, så att ingen skickar samma sak två gånger.
const UNCERTAIN = 'Svaret kunde inte bekräftas. Ladda om sidan och kontrollera kontot innan du försöker igen.';

/**
 * POST till /admin-app/api/admin/<action>. Kastar en mening som går att visa; lösenord ekas aldrig tillbaka av servern.
 * `refused` är åtgärdens egna meningar per statuskod, där den allmänna skulle säga fel sak.
 */
export async function accountCommand(action, body, fetchImpl = fetch, refused = {}) {
  let response;
  try {
    response = await fetchImpl(labUrl(`/api/admin/${action}`), { method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw Error(UNCERTAIN); }
  if (!response.ok) throw Error(refused[response.status] ?? REFUSED[response.status] ?? (response.status >= 500 ? UNCERTAIN : 'Åtgärden gick inte att göra.'));
  const value = await response.json().catch(() => null);
  if (value?.ok !== true) throw Error(UNCERTAIN);
  return value;
}

export const PLAYER_CURRENCIES = Object.freeze(['SEK', 'EUR', 'USD']);
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const control = /[\u0000-\u001f\u007f-\u009f]/u;

/** Varför lösenordet inte duger, eller tomt. Samma gränser som servern. */
export function passwordProblem(password, repeat) {
  if (password.length < 12 || password.length > 128) return 'Lösenordet ska vara 12–128 tecken.';
  if (control.test(password)) return 'Lösenordet innehåller tecken som inte går att använda.';
  return password === repeat ? '' : 'Lösenorden är inte lika.';
}

/** Varför den nya spelaren inte kan skapas, eller tomt. */
export function newPlayerProblem({ username, name, password, repeat }) {
  if (!USERNAME.test(username)) return 'Inloggningsnamnet ska vara 3–32 tecken: små bokstäver a–z, siffror, punkt, bindestreck eller understreck.';
  if (!name.trim() || name.trim().length > 40) return 'Skriv ett visningsnamn på högst 40 tecken.';
  return passwordProblem(password, repeat);
}

/** Begäran för en ny spelare. Orsaken är fast: kontot skapades här. */
export const newPlayerBody = ({ username, name, password, currency }) => ({ username, name: name.trim(), password, currency, reason: 'Skapad i Admin' });

/** Spärra ett aktivt konto eller öppna ett spärrat. Ett stängt konto kan inte öppnas igen och har ingen åtgärd. */
export function playerStateAction(status) {
  if (status === 'active') return { status: 'blocked', label: 'Spärra', consequence: 'Spelaren kan inte logga in eller spela förrän kontot öppnas igen.' };
  if (status === 'blocked') return { status: 'active', label: 'Öppna', consequence: 'Spelaren kan logga in och spela igen.' };
  return null;
}

/**
 * Stäng för gott. Samma begäran som gamla Admins "Stängt (slutgiltigt)": players/status med status closed och en orsak.
 * Spelmotorn (packages/storage/server/player-administration.mjs) loggar ut spelaren, sparar orsaken och nekar att öppna
 * kontot igen; saldot och spelhistoriken raderas inte. Bara ett aktivt eller spärrat konto kan stängas.
 */
export const closeAllowed = status => status === 'active' || status === 'blocked';
export const CLOSE_CONSEQUENCE = 'Det går inte att ångra. Spelaren loggas ut och kan aldrig logga in eller spela igen. Saldot och spelhistoriken finns kvar; inget raderas.';
export const closeBody = (playerId, reason) => ({ playerId, status: 'closed', reason: reason.trim() });
/** Spelmotorn nekar med 400 när spelaren har en runda som inte är klar, och med 409 när kontot ändrats under tiden. */
export const CLOSE_REFUSED = Object.freeze({ 400: 'Kontot stängdes inte. Har spelaren en pågående runda måste den spelas klart först. Ladda om sidan och försök igen.',
  409: 'Kontot har ändrats. Ladda om sidan och kontrollera kontot innan du försöker igen.' });

/** Orsaken sparas med ändringen: skriven text på högst 500 tecken. */
export const reasonProblem = reason => reason.trim() && reason.trim().length <= 500 ? '' : 'Skriv en orsak på högst 500 tecken.';

// Personal. Den enda behörigheten är administratör; servern nekar allt annat.
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const inviteProblem = email => email.trim().length <= 254 && EMAIL.test(email.trim()) ? '' : 'Skriv en giltig e-postadress.';
export const inviteBody = email => ({ email: email.trim().toLowerCase(), role: 'admin' });
/** Rutten finns bara när e-post för Admin är inställd; annars svarar servern att den saknas. */
export const INVITE_REFUSED = Object.freeze({ 404: 'Inbjudningar kan inte skickas förrän e-post för Admin är inställd.', 501: 'Inbjudningar kan inte skickas förrän e-post för Admin är inställd.',
  409: 'Det finns redan ett konto med den e-postadressen.' });
export const RESEND_REFUSED = Object.freeze({ 404: 'Mejl kan inte skickas förrän e-post för Admin är inställd, eller så finns kontot inte längre.', 409: 'Kontot saknar en e-postadress att skicka till.' });
export const REMOVE_REFUSED = Object.freeze({ 403: 'Du kan inte ta bort ditt eget konto.', 409: 'Den sista administratören kan inte tas bort.' });
/** Vad som hände med mejlet: kontot finns även när mejlet inte gick iväg. */
export const mailNotice = (result, sent, unsent) => result?.emailSent === true ? sent : unsent;
