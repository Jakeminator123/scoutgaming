import type { Ruttrad } from '../../../../sidor.ts';

export const RUTT = { vag: '/api/konto/logga-ut', metod: 'POST', skydd: 'oppen' } as const satisfies Ruttrad;
