import type { Ruttrad } from '../../../ruttrad.ts';

export const RUTT = {
  vag: '/api/personer/[id]/radera', metod: 'POST', skydd: { yta: 'scout', vy: 'utvecklare', ratt: 'person.radera' },
} as const satisfies Ruttrad;
