import type { Ruttrad } from '../../../ruttrad.ts';

export const RUTT = {
  vag: '/api/tagningar/[id]/radera', metod: 'POST', skydd: { yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva' },
} as const satisfies Ruttrad;
