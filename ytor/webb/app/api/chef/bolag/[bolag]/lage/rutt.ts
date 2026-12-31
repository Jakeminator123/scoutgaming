import type { Ruttrad } from '../../../../../../sidor.ts';

export const RUTT = {
  vag: '/api/chef/bolag/[bolag]/lage', metod: 'POST', skydd: { yta: 'scout', vy: 'chef', ratt: 'bolag.lage' },
} as const satisfies Ruttrad;
