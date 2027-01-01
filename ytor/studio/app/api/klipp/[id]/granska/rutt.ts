import type { Ruttrad } from '../../../ruttrad.ts';

export const RUTT = {
  vag: '/api/klipp/[id]/granska', metod: 'POST', skydd: { yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva' },
} as const satisfies Ruttrad;
