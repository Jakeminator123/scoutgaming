// Webbläsarens säkerhetsregel (CSP), en ren funktion som webben och studion delar.

export type Cspval = {
  /** Ny för varje svar. Next sätter den på sina egna skript. */
  nonce: string;
  /** Bara i next dev, som laddar om koden medan man skriver. */
  utveckling?: boolean;
  /** Sidan ritar i 3D eller spelar film. */
  tredimension?: boolean;
  /** Värden som bordets kanal går till. */
  bord?: string;
  /** Det publika lagrets värd: bilder, och med tredimension också filmer och 3D-filer. */
  lager?: string;
};

const NONCE = /^[A-Za-z0-9+/_-]{16,}={0,2}$/;
const VARD = /^[a-z0-9.-]+(?::\d+)?$/;

/** Ett blanksteg eller semikolon i ett värde hade kunnat lägga till en egen regel. */
function godkand(namn: string, varde: string, monster: RegExp): string {
  if (!monster.test(varde)) throw new Error(`${namn} i säkerhetsregeln har fel form.`);
  return varde;
}

/** Bara det som står här får laddas. Varje val gäller sidan som ber om det. */
export function csp({ nonce, utveckling = false, tredimension = false, bord, lager }: Cspval): string {
  const lagret = lager === undefined ? [] : [`https://${godkand('lager', lager, VARD)}`];
  const blob = tredimension ? ['blob:'] : [];
  const filer = tredimension ? [...blob, ...lagret] : [];
  const kanal = bord === undefined ? [] : [`wss://${godkand('bord', bord, VARD)}`];

  const regler: Readonly<Record<string, readonly string[]>> = {
    'default-src': ["'none'"],
    'script-src': [
      "'self'",
      `'nonce-${godkand('nonce', nonce, NONCE)}'`,
      ...(tredimension ? ["'wasm-unsafe-eval'"] : []),
      ...(utveckling ? ["'unsafe-eval'"] : []),
    ],
    // Ingen nonce här: den stänger av 'unsafe-inline', och dialogen och rullistan skriver egna stilar.
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', ...blob, ...lagret],
    'font-src': ["'self'"],
    'media-src': ["'self'", ...filer],
    'connect-src': ["'self'", ...filer, ...kanal, ...(utveckling ? ['ws:'] : [])],
    'worker-src': ["'self'", ...blob],
    'manifest-src': ["'self'"],
    'form-action': ["'self'"],
    // Ingen annan sajt får visa våra knappar i en ram.
    'frame-ancestors': ["'self'"],
    'base-uri': ["'none'"],
  };
  return Object.entries(regler)
    .map(([namn, kallor]) => `${namn} ${kallor.join(' ')}`)
    .join('; ');
}
