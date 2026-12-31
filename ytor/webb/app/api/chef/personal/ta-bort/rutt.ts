import type { Ruttrad } from '../../../../../sidor.ts';

export const RUTT = {
  vag: '/api/chef/personal/ta-bort', metod: 'POST', skydd: { yta: 'scout', vy: 'chef', ratt: 'konto.tabort' },
} as const satisfies Ruttrad;
