// Webbens och realtidskanalens sida: tvätta huvuden och signera.
import type { Ingress } from './installning.ts';

/**
 * Huvuden som kastas på båda sidor när de kommer utifrån. De flesta får bara våra egna delar sätta.
 * x-vercel-* är molnets egna, och där kan en inloggning till molnet ligga (x-vercel-oidc-token).
 */
export const arInternt = (namn: string): boolean => /^(?:x-scout-|x-forwarded-|forwarded$|x-vercel-)/.test(namn);

export const HEMLIGHETSHUVUD = 'x-scout-hemlighet';

/** Resten av signaturen. Webben sätter exakt det här och spelservern kräver exakt det här. */
export const signeradeUppgifter = (ingress: Ingress): Readonly<Record<string, string>> => ({
  'x-scout-publik-adress': ingress.publikAdress,
  'x-forwarded-host': new URL(ingress.publikAdress).host,
  'x-forwarded-proto': 'https',
});

/** Tar bort varje inkommet x-scout-*, x-forwarded-*, forwarded och x-vercel-*, och signerar. Ändrar inte det som skickas in. */
export function signera(huvuden: Headers, ingress: Ingress): Headers {
  const signerade = new Headers(huvuden);
  for (const namn of huvuden.keys()) if (arInternt(namn)) signerade.delete(namn);
  signerade.set(HEMLIGHETSHUVUD, ingress.hemlighet);
  for (const [namn, varde] of Object.entries(signeradeUppgifter(ingress))) signerade.set(namn, varde);
  return signerade;
}
