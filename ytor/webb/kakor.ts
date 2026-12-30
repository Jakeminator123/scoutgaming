// Webbens tre kakor vid namn. Värdet prövas bara av grund/konton.
import type { Yta } from '@scout/grund-konton/regler';

/** Samma namn som i grund/konton/kaka.ts. prov/kakor.test.ts håller ihop dem. */
export const KAKNAMN: Readonly<Record<Yta, string>> = { scout: '__Host-scout', operator: '__Host-bolag', player: '__Host-spelare' };

const ALLA = Object.keys(KAKNAMN) as Yta[];

const kakor = (huvuden: Headers): { namn: string; kaka: string }[] =>
  (huvuden.get('cookie') ?? '').split(';').map((del) => ({ namn: del.split('=')[0]!.trim(), kaka: del.trim() }));

/** Säger bara att kakan finns, aldrig att den gäller. */
export const harKaka = (huvuden: Headers, yta: Yta): boolean => kakor(huvuden).some(({ namn }) => namn === KAKNAMN[yta]);

/** En ny kopia där bara webbens egna kakor är kvar, eller bara kakorna för de ytor som anges. */
export function egnaKakor(huvuden: Headers, ytor: readonly Yta[] = ALLA): Headers {
  const namnen = ytor.map((yta) => KAKNAMN[yta]);
  const nya = new Headers(huvuden);
  const kvar = kakor(huvuden).filter(({ namn }) => namnen.includes(namn));
  if (kvar.length > 0) nya.set('cookie', kvar.map(({ kaka }) => kaka).join('; '));
  else nya.delete('cookie');
  return nya;
}
