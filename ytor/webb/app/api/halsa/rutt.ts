import type { Ruttrad } from '../../../sidor.ts';

export const RUTT = { vag: '/api/halsa', metod: 'GET', skydd: 'oppen' } as const satisfies Ruttrad;
