// Menyn för chefen och bolaget, räknad ur sidlistan. Ett val utan rad i sidor.ts är ett typfel, och stoppar sidan.
import type { Menyval } from '@scout/visning-utseende';
import { SIDOR, type Sidrad } from '../sidor.ts';
import { meny as chefens } from '../texter/chef/meny.ts';
import { meny as bolagets } from '../texter/spelbolag/meny.ts';

type Val = { vag: (typeof SIDOR)[number]['vag']; namn: string };

const VAL = {
  chef: [
    { vag: '/chef', namn: chefens.oversikt },
    { vag: '/chef/bolag', namn: chefens.bolag },
    { vag: '/chef/konton', namn: chefens.konton },
  ],
  spelbolag: [
    { vag: '/spelbolag/[bolag]', namn: bolagets.spel },
    { vag: '/spelbolag/[bolag]/rapport', namn: bolagets.rapport },
    { vag: '/spelbolag/[bolag]/team', namn: bolagets.team },
  ],
} as const satisfies Record<string, readonly Val[]>;

const RADER: readonly Sidrad[] = SIDOR;

/** aktuell är sidans väg så som den står i sidlistan, till exempel /spelbolag/[bolag]. bolag är namnet i adressen. */
export function menyFor(yta: 'chef', aktuell: string): readonly Menyval[];
export function menyFor(yta: 'spelbolag', aktuell: string, bolag: string): readonly Menyval[];
export function menyFor(yta: keyof typeof VAL, aktuell: string, bolag = ''): readonly Menyval[] {
  return VAL[yta].map(({ vag, namn }) => {
    const rad = RADER.find((en) => en.vag === vag);
    if (!rad) throw new Error(`Menyvalet ${vag} saknas i sidor.ts.`);
    return { namn, href: vag.replace('[bolag]', bolag), aktuell: vag === aktuell, kommer: rad.kommer === true };
  });
}
