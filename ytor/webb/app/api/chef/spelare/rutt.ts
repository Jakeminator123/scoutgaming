import type { Ruttrad } from '../../../../sidor.ts';

export const RUTT = {
  vag: '/api/chef/spelare', metod: 'POST', skydd: { yta: 'scout', vy: 'chef', ratt: 'spelare.sparra' },
} as const satisfies Ruttrad;
