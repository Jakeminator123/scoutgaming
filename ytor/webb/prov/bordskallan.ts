// Källorna bakom bordet med påhittade svar, och tabellen av nej som sidan och rutten delar. Filen har inga egna prov.
import type { Tx } from '@scout/grund-databas';
import type { SpelarAktor } from '@scout/grund-konton';
import type { Bordskalla } from '../app/[bolag]/[spel]/[spelbord]/bordsstart.ts';

export const VAG = '/provbolaget/blackjack/kvallsbordet';
export const [HUSET, BOLAGET, ANNAT, SPELET, BORDET, SPELAREN, SCENEN, RUMMET, FILTEN] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((nr) => `00000000-0000-4000-8000-00000000000${nr}`) as [
  string, string, string, string, string, string, string, string, string,
];
export const tx = {} as Tx;
export const aktor = { slag: 'player', kontoId: SPELAREN } as SpelarAktor;

type Bolagslage = 'active' | 'suspended' | 'removed';
export type Lage = {
  spel: 'draft' | 'live' | 'paused' | 'removed';
  konto: { bolagId: string; valuta: string; status: string } | null;
  bolag: Readonly<Record<string, Bolagslage>>;
  bord: boolean;
};
const OPPET: Lage = {
  spel: 'live',
  konto: { bolagId: BOLAGET, valuta: 'SEK', status: 'active' },
  bolag: { [HUSET]: 'active', [BOLAGET]: 'active', [ANNAT]: 'active' },
  bord: true,
};

/** Källorna med påhittade svar. Spelet är i version 3, och version n har scenens version n + 4. fragor är det som lästes, i ordning. */
export function kallan(andrat: Partial<Lage> = {}, byt: Partial<Bordskalla> = {}, val: object = {}): { kalla: Bordskalla; fragor: string[] } {
  const lage = { ...OPPET, ...andrat };
  const fragor: string[] = [];
  const version = {
    gameId: SPELET, operatorId: BOLAGET, spel: 'blackjack', valuta: 'SEK', version: 3, sprak: 'en',
    sceneId: SCENEN, sceneVersion: 7, backgroundId: RUMMET, tableDesignId: null, ownTableDesignId: FILTEN, ...val,
  };
  const svar = {
    slaUppAdress: async () => ({ traff: 'spel', gameId: SPELET }),
    lasSpelstart: async () => version,
    lasAktuellVersion: async () => ({ version, lage: lage.spel, oppet: lage.spel === 'live' }),
    lasKonto: async () => lage.konto && { id: SPELAREN, saldo: 0, ...lage.konto },
    lasBolag: async (_tx: Tx, ids: readonly string[]) =>
      new Map(ids.flatMap((id) => (lage.bolag[id] ? [[id, { id, lage: lage.bolag[id], hus: id === HUSET }]] : []))),
    lasBordForSpel: async () => (lage.bord ? { bordId: BORDET } : null),
    lasBord: async () => (lage.bord ? { bordId: BORDET, spelId: SPELET, bolagId: BOLAGET } : null),
    lasSpelversion: async (_tx: Tx, _spel: string, nr: number) => ({ ...version, version: nr, sceneVersion: nr + 4 }),
    ...byt,
  } as unknown as Bordskalla;
  const kalla = Object.fromEntries(Object.entries(svar).map(([namn, las]) => [namn, (...arg: unknown[]) => {
    fragor.push(namn);
    return (las as (...arg: unknown[]) => unknown)(...arg);
  }])) as unknown as Bordskalla;
  return { kalla, fragor };
}
export const spelare = (byt: Partial<NonNullable<Lage['konto']>>): Partial<Lage> => ({ konto: { ...OPPET.konto!, ...byt } });

const konto = { lage: 'nekad', skal: 'konto' };
/** Varje nej ur tillträdet, och det som sidan visar. Rutten svarar lika på alla. */
export const NEJ: readonly (readonly [string, Partial<Lage>, object])[] = [
  ['ett annat bolags spelare', spelare({ bolagId: ANNAT }), konto],
  ['ett annat bolags spelare vid ett stängt spel', { ...spelare({ bolagId: ANNAT }), spel: 'paused' }, konto],
  ['spelets bolag är avstängt', { bolag: { ...OPPET.bolag, [BOLAGET]: 'suspended' } }, konto],
  ['spelarens bolag är avstängt', { ...spelare({ bolagId: HUSET }), bolag: { ...OPPET.bolag, [HUSET]: 'suspended' } }, konto],
  ['fel valuta', spelare({ valuta: 'EUR' }), konto],
  ['bolaget saknas', { ...spelare({ bolagId: ANNAT }), bolag: { [BOLAGET]: 'active' } }, konto],
  ['kontot saknas', { konto: null }, konto],
  ['spelet är pausat', { spel: 'paused' }, { lage: 'finns_inte' }],
  ['spelet är borttaget', { spel: 'removed' }, { lage: 'finns_inte' }],
  ['spelarens konto är stängt', spelare({ status: 'suspended' }), { lage: 'nekad', skal: 'spelare_stangd' }],
];
