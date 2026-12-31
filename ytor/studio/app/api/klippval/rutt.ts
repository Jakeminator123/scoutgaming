import type { Ruttrad } from '../ruttrad.ts';

export const RUTT = {
  vag: '/api/klippval', metod: 'PUT', skydd: { yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva' },
} as const satisfies Ruttrad;
