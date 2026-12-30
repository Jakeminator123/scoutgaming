// Behörighetsraderna för att skapa och publicera, och begäran som proven ändrar en sak i åt gången.
import { randomUUID } from 'node:crypto';
import { ID } from '@scout/prov-fixtur';
import { publiceraVersion } from '../../lagring/publicera.ts';
import { skapaSpel } from '../../lagring/skapa.ts';
import { type Behorighetsrad, regelprov, scenprov } from '../hjalp.ts';

export type Skapande = Parameters<typeof skapaSpel>[2];
export type Publicering = Parameters<typeof publiceraVersion>[2];

/** Ett nytt spel i bolag A, med en egen nyckel. */
export const skapande = (andrat: Partial<Skapande> = {}): Skapande => ({
  operatorId: ID.bolag.a, spel: 'blackjack', namn: 'Nytt spel', adress: null, requestId: randomUUID(), ...andrat,
});

/** En ny version av bolag A:s öppna spel med scenens egen bakgrund och eget bord, och med en egen nyckel. */
export const publicering = (andrat: Partial<Publicering> = {}): Publicering => ({
  operatorId: ID.bolag.a, gameId: ID.spel.oppet, expectedRevision: 1, regelprov: regelprov(), scenprov: scenprov(),
  backgroundId: null, tableDesignId: null, requestId: randomUUID(), ...andrat,
});

const svar = { aAdmin: 'ja', aLasare: 'nekad', bAdmin: 'saknas', chef: 'nekad', utvecklare: 'ja', spelare: 'nekad' } as const;

export const RADER: readonly Behorighetsrad[] = [
  {
    namn: 'skapaSpel', handling: 'game.created', svar, medSpel: false,
    gor: (tx, aktor, { operatorId }) => skapaSpel(tx, aktor, skapande({ operatorId })),
  },
  {
    namn: 'publiceraVersion', handling: 'game.published', svar, medSpel: true,
    gor: (tx, aktor, val) => publiceraVersion(tx, aktor, publicering(val)),
  },
  {
    // Vyn Utvecklare publicerar i bolag A men öppnar inget där. Spelet är redan öppet, så administratören får en rad.
    namn: 'publiceraVersion, öppna', handling: 'game.published', svar: { ...svar, utvecklare: 'nekad' }, medSpel: true,
    gor: (tx, aktor, val) => publiceraVersion(tx, aktor, publicering({ ...val, oppna: true })),
  },
];
