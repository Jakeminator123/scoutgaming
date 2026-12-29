export type Sprak = 'sv' | 'en';

const PLATS = { sv: 'sv-SE', en: 'en-GB' } as const;
const SAKNAS = '—';

/** Hela ören till text, alltid med två decimaler. Det som inte går att läsa blir ett streck, aldrig 0. */
export function belopp(oren: unknown, valuta: string | null | undefined, sprak: Sprak = 'sv'): string {
  const enhet = typeof valuta === 'string' ? valuta.trim() : '';
  if (!arHeltal(oren) || enhet === '') return SAKNAS;
  // Talet delas som text, så att ett stort belopp aldrig avrundas.
  const siffror = String(Math.abs(oren)).padStart(3, '0');
  const tal = `${oren < 0 ? '-' : ''}${siffror.slice(0, -2)}.${siffror.slice(-2)}` as Intl.StringNumericLiteral;
  const decimaler = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  if (/^[A-Z]{3}$/.test(enhet)) {
    return new Intl.NumberFormat(PLATS[sprak], { style: 'currency', currency: enhet, ...decimaler }).format(tal);
  }
  return `${new Intl.NumberFormat(PLATS[sprak], decimaler).format(tal)}\u00a0${enhet}`;
}

/** Ett helt antal till text, med mellanrum eller komma mellan tusentalen. */
export function antal(tal: unknown, sprak: Sprak = 'sv'): string {
  // + 0 gör minus noll till noll.
  return arHeltal(tal) ? new Intl.NumberFormat(PLATS[sprak]).format(tal + 0) : SAKNAS;
}

function arHeltal(tal: unknown): tal is number {
  return Number.isSafeInteger(tal);
}
