import type { Ruttrad } from '../../../../../../../sidor.ts';

export const RUTT = {
  vag: '/api/chef/bolag/[bolag]/spel/ta-bort', metod: 'POST', skydd: { yta: 'scout', vy: 'chef', ratt: 'spel.tabort' },
} as const satisfies Ruttrad;
