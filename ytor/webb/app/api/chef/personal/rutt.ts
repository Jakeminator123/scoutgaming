import type { Ruttrad } from '../../../../sidor.ts';

export const RUTT = {
  vag: '/api/chef/personal', metod: 'POST', skydd: { yta: 'scout', vy: 'chef', ratt: 'konto.bjud_in' },
} as const satisfies Ruttrad;
