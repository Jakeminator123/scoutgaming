import type { Ruttrad } from '../../../../sidor.ts';

export const RUTT = {
  vag: '/api/chef/bolag', metod: 'POST', skydd: { yta: 'scout', vy: 'chef', ratt: 'bolag.skapa' },
} as const satisfies Ruttrad;
