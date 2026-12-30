// Webbens tre kakor vid namn. Värdet prövas bara av grund/konton.
import type { Yta } from '@scout/grund-konton/regler';

/** Samma namn som i grund/konton/kaka.ts. prov/kakor.test.ts håller ihop dem. */
export const KAKNAMN: Readonly<Record<Yta, string>> = { scout: '__Host-scout', operator: '__Host-bolag', player: '__Host-spelare' };

const EGNA = new Set(Object.values(KAKNAMN));

const kakor = (huvuden: Headers): { namn: string; kaka: string }[] =>
  (huvuden.get('cookie') ?? '').split(';').map((del) => ({ namn: del.split('=')[0]!.trim(), kaka: del.trim() }));

/** Säger bara att kakan finns, aldrig att den gäller. */
export const harKaka = (huvuden: Headers, yta: Yta): boolean => kakor(huvuden).some(({ namn }) => namn === KAKNAMN[yta]);

/** En ny kopia där bara webbens egna kakor är kvar. */
export function egnaKakor(huvuden: Headers): Headers {
  const nya = new Headers(huvuden);
  const kvar = kakor(huvuden).filter(({ namn }) => EGNA.has(namn));
  if (kvar.length > 0) nya.set('cookie', kvar.map(({ kaka }) => kaka).join('; '));
  else nya.delete('cookie');
  return nya;
}
