import type { Ruttrad } from '../../ruttrad.ts';

export const RUTT = {
  vag: '/api/scener/[scen]', metod: 'PUT', skydd: { yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva' },
} as const satisfies Ruttrad;
