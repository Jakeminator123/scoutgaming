import type { Ruttrad } from '../../../ruttrad.ts';

export const RUTT = {
  vag: '/api/tagningar/[id]/snitt', metod: 'PUT', skydd: { yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva' },
} as const satisfies Ruttrad;
