import type { Ruttrad } from '../../../../sidor.ts';

export const RUTT = { vag: '/api/spelare/scen', metod: 'GET', skydd: { yta: 'player' } } as const satisfies Ruttrad;
