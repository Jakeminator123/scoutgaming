// Kontons åtgärder i Admin: en begäran till Admins befintliga API och det som kontrolleras innan den skickas.
// Servern äger behörigheten och reglerna (lib/studio-admin-accounts.mjs, lib/studio-admin-data.mjs); kontrollerna
// här finns för att säga felet i klartext innan ett lösenord lämnar sidan.
import { labUrl } from '../../lib/lab-url.mjs';

const REFUSED = Object.freeze({ 401: 'Logga in igen för att fortsätta.', 403: 'Du saknar behörighet för det här.', 404: 'Kontot finns inte längre. Ladda om sidan.',
  409: 'Inloggningsnamnet är upptaget, eller så har kontot ändrats. Ladda om sidan.', 422: 'Uppgifterna godtogs inte. Kontrollera fälten.', 429: 'För många försök. Vänta en stund och försök igen.' });
// Ett svar som inte kom fram kan ändå ha gått igenom: säg det, så att ingen skickar samma sak två gånger.
const UNCERTAIN = 'Svaret kunde inte bekräftas. Ladda om sidan och kontrollera kontot innan du försöker igen.';

/** POST till /studio/api/admin/<action>. Kastar en mening som går att visa; lösenord ekas aldrig tillbaka av servern. */
export async function accountCommand(action, body, fetchImpl = fetch) {
  let response;
  try {
    response = await fetchImpl(labUrl(`/api/admin/${action}`), { method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw Error(UNCERTAIN); }
  if (!response.ok) throw Error(REFUSED[response.status] ?? (response.status >= 500 ? UNCERTAIN : 'Åtgärden gick inte att göra.'));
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

/** Orsaken sparas med ändringen: skriven text på högst 500 tecken. */
export const reasonProblem = reason => reason.trim() && reason.trim().length <= 500 ? '' : 'Skriv en orsak på högst 500 tecken.';
