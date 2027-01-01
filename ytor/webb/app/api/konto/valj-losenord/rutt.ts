import type { Ruttrad } from '../../../../sidor.ts';

export const RUTT = { vag: '/api/konto/valj-losenord', metod: 'POST', skydd: 'oppen' } as const satisfies Ruttrad;
