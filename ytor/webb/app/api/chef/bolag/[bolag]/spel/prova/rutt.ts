import type { Ruttrad } from '../../../../../../../sidor.ts';

export const RUTT = {
  vag: '/api/chef/bolag/[bolag]/spel/prova', metod: 'POST', skydd: { yta: 'scout', vy: 'chef', ratt: 'spel.tabort' },
} as const satisfies Ruttrad;
