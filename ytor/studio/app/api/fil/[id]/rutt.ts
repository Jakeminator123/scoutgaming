import type { Ruttrad } from '../../ruttrad.ts';

export const RUTT = {
  vag: '/api/fil/[id]', metod: 'GET', skydd: { yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa' },
} as const satisfies Ruttrad;
