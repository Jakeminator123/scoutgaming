// Vilket språk en sida visas på. Spelarens texter finns på båda, chefens och bolagets bara på svenska.
import type { Sprak } from '@scout/grund-konton/regler';

/** Sidans adress med frågan. Bara proxyn sätter huvudet, och den kastar ett som kommer utifrån. */
export const VAGHUVUD = 'x-scout-vag';

export type { Sprak };
export type Tvasprakig<T> = Readonly<Record<Sprak, T>>;

const vikt = (del: string | undefined): number => {
  const tal = del === undefined ? 1 : Number(del.trim().replace(/^q=/i, ''));
  return Number.isFinite(tal) ? tal : 0;
};

/** Allt under de här adresserna finns bara på svenska, också besked som Sidan finns inte. */
const BARA_SVENSKA = ['/visning', '/chef', '/spelbolag', '/logga-in/roll'];

/** Svenska där bara svenska finns, annars det önskade språket. */
export function sprakFor(vag: string, onskat: Sprak): Sprak {
  const [stig = ''] = vag.split('?');
  return BARA_SVENSKA.some((rot) => stig === rot || stig.startsWith(`${rot}/`)) ? 'sv' : onskat;
}

/** Sidans adress går först, sedan profilens språk, sedan webbläsarens. */
export function valjSprak(huvuden: Headers, profil?: Sprak): Sprak {
  return sprakFor(huvuden.get(VAGHUVUD) ?? '', profil ?? webbsprak(huvuden));
}

/** Det som webbläsaren helst vill ha, annars svenska. */
export function webbsprak(huvuden: Headers): Sprak {
  const onskade = (huvuden.get('accept-language') ?? '')
    .split(',')
    .map((rad) => {
      const [sprak = '', q] = rad.split(';');
      return { sprak: sprak.trim().toLowerCase().split('-')[0], q: vikt(q) };
    })
    .filter(({ sprak, q }) => q > 0 && (sprak === 'sv' || sprak === 'en'))
    .sort((a, b) => b.q - a.q);
  return onskade[0]?.sprak === 'en' ? 'en' : 'sv';
}
