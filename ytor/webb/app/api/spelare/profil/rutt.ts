import type { Ruttrad } from '../../../../sidor.ts';

export const RUTT = { vag: '/api/spelare/profil', metod: 'PUT', skydd: { yta: 'player' } } as const satisfies Ruttrad;
