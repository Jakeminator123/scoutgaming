import type { Ruttrad } from '../../../../../../sidor.ts';

export const RUTT = {
  vag: '/api/chef/bolag/[bolag]/namn', metod: 'POST', skydd: { yta: 'scout', vy: 'chef', ratt: 'bolag.andra' },
} as const satisfies Ruttrad;
