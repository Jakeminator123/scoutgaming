import type { Ruttrad } from '../ruttrad.ts';

export const RUTT = {
  vag: '/api/provrunda', metod: 'POST', skydd: { yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa' },
} as const satisfies Ruttrad;
