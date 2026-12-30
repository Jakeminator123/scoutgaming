import type { Ruttrad } from '../../../../sidor.ts';

export const RUTT = { vag: '/api/konto/logga-in', metod: 'POST', skydd: 'oppen' } as const satisfies Ruttrad;
