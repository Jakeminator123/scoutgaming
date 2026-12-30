// Felen från kontots rutter, i våra egna ord. Serverns text visas aldrig.
import type { KontoFelKod } from '@scout/grund-konton';
import type { Sprak, Tvasprakig } from '../sprak.ts';

type Felkod = KontoFelKod | 'okant';
type Nej = { kod: string; vanta?: number };

/** En text per kod. En kod eller ett språk som saknas är ett typfel. */
export const kontofel: Tvasprakig<Readonly<Record<Felkod, string>>> = {
  sv: {
    felformad: 'Något blev fel på vägen. Ladda om sidan och försök igen.',
    ej_inloggad: 'Du är inte inloggad längre. Logga in igen.',
    nekad: 'Du får inte göra det här med ditt konto.',
    saknas: 'Det du letar efter finns inte längre.',
    fel_metod: 'Det går inte att göra så här. Ladda om sidan och försök igen.',
    inaktuell: 'Någon annan hann ändra. Ladda om sidan och försök igen.',
    upptaget: 'Namnet är upptaget. Välj ett annat.',
    sista_admin: 'Det måste finnas minst en administratör kvar.',
    stangt: 'Det är stängt just nu.',
    for_stor: 'Det du skickade är för stort.',
    fel_typ: 'Det går inte att skicka så här. Ladda om sidan och försök igen.',
    ogiltigt: 'Kontrollera det du har skrivit och försök igen.',
    for_manga: 'Det blev för många försök. Vänta en stund och försök igen.',
    lagring: 'Det går inte just nu. Försök igen om en stund.',
    okant: 'Vi fick inget tydligt svar. Ladda om sidan och försök igen.',
  },
  en: {
    felformad: 'Something went wrong on the way. Reload the page and try again.',
    ej_inloggad: 'You are no longer logged in. Log in again.',
    nekad: 'Your account cannot do this.',
    saknas: 'What you are looking for is no longer here.',
    fel_metod: 'That cannot be done this way. Reload the page and try again.',
    inaktuell: 'Someone else made a change first. Reload the page and try again.',
    upptaget: 'That name is taken. Choose another one.',
    sista_admin: 'There must be at least one administrator left.',
    stangt: 'It is closed right now.',
    for_stor: 'What you sent is too large.',
    fel_typ: 'That cannot be sent this way. Reload the page and try again.',
    ogiltigt: 'Check what you have written and try again.',
    for_manga: 'Too many attempts. Wait a while and try again.',
    lagring: 'It is not working right now. Try again in a while.',
    okant: 'We did not get a clear answer. Reload the page and try again.',
  },
};

/** for_manga när servern har sagt hur länge man väntar. */
export const vantan: Tvasprakig<(minuter: number) => string> = {
  sv: (minuter) => `Det blev för många försök. Vänta ungefär ${minuter === 1 ? 'en minut' : `${minuter} minuter`} och försök igen.`,
  en: (minuter) => `Too many attempts. Wait about ${minuter === 1 ? 'a minute' : `${minuter} minutes`} and try again.`,
};

/** Vid inloggningen. Fel namn och fel lösenord är samma mening, så att ingen får veta vilka konton som finns. */
export const inloggningsnej: Tvasprakig<{ uppgifter: string; stangt: string }> = {
  sv: { uppgifter: 'Fel användarnamn eller lösenord. Försök igen.', stangt: 'Det går inte att logga in just nu. Försök igen om en stund.' },
  en: { uppgifter: 'Wrong username or password. Try again.', stangt: 'You cannot log in right now. Try again in a while.' },
};

/** En okänd kod ger den allmänna texten. */
export function feltext({ kod, vanta }: Nej, sprak: Sprak): string {
  if (kod === 'for_manga' && vanta !== undefined && vanta > 0) return vantan[sprak](Math.ceil(vanta / 60));
  return kontofel[sprak][Object.hasOwn(kontofel[sprak], kod) ? (kod as Felkod) : 'okant'];
}

/** Som feltext, men där ingen är inloggad än. nekad är då adressen, inte kontot. */
export function inloggningsfel(nej: Nej, sprak: Sprak): string {
  if (nej.kod === 'ej_inloggad' || nej.kod === 'ogiltigt') return inloggningsnej[sprak].uppgifter;
  return nej.kod === 'nekad' || nej.kod === 'lagring' ? inloggningsnej[sprak].stangt : feltext(nej, sprak);
}
