import type { Ruttrad } from '../../../ruttrad.ts';

export const RUTT = {
  vag: '/api/dealrar/[id]/gor-klara', metod: 'POST', skydd: { yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva' },
} as const satisfies Ruttrad;
