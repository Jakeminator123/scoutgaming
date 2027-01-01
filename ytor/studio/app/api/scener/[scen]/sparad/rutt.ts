import type { Ruttrad } from '../../../ruttrad.ts';

export const RUTT = {
  vag: '/api/scener/[scen]/sparad', metod: 'GET', skydd: { yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa' },
} as const satisfies Ruttrad;
