import type { Ruttrad } from '../../../../../../sidor.ts';

export const RUTT = {
  vag: '/api/chef/bolag/[bolag]/ta-bort', metod: 'POST', skydd: { yta: 'scout', vy: 'chef', ratt: 'bolag.tabort' },
} as const satisfies Ruttrad;
