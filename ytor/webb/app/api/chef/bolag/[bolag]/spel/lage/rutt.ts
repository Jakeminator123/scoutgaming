import type { Ruttrad } from '../../../../../../../sidor.ts';

export const RUTT = {
  vag: '/api/chef/bolag/[bolag]/spel/lage', metod: 'POST', skydd: { yta: 'scout', vy: 'chef', ratt: 'spel.lage' },
} as const satisfies Ruttrad;
