import type { Ruttrad } from '../../../../sidor.ts';

export const RUTT = { vag: '/api/konto/nytt-losenord', metod: 'POST', skydd: 'oppen' } as const satisfies Ruttrad;
