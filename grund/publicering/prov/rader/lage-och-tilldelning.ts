// Behörighetsraderna för läget och tilldelningen. Svaren är utskrivna för hand ur tabellen i plan.md avsnitt 4.
import { ID } from '@scout/prov-fixtur';
import { sattLage } from '../../lagring/lage.ts';
import { aterkallaScen, lasTilldelade, tilldelaScen } from '../../lagring/tilldelning.ts';
import type { Behorighetsrad } from '../hjalp.ts';

const requestId = '00000000-0000-4000-8000-0000000000b2';
const LAGE = { aAdmin: 'ja', aLasare: 'nekad', bAdmin: 'saknas', chef: 'ja', utvecklare: 'nekad', spelare: 'nekad' } as const;
const TILLDELA = { aAdmin: 'nekad', aLasare: 'nekad', bAdmin: 'saknas', chef: 'ja', utvecklare: 'ja', spelare: 'nekad' } as const;

export const RADER: readonly Behorighetsrad[] = [
  {
    namn: 'sattLage, pausa', handling: 'game.paused', svar: LAGE, medSpel: true,
    gor: (tx, aktor, val) => sattLage(tx, aktor, { ...val, lage: 'paused', expectedRevision: 1, requestId }),
  },
  {
    // Var och en häver bara den paus som den själv nyss satte.
    namn: 'sattLage, öppna', handling: ['game.paused', 'game.opened'], svar: LAGE, medSpel: true,
    async gor(tx, aktor, val) {
      const { revision } = await sattLage(tx, aktor, { ...val, lage: 'paused', expectedRevision: 1, requestId });
      await sattLage(tx, aktor, { ...val, lage: 'live', expectedRevision: revision, requestId });
    },
  },
  {
    // Bolag A har inte den andra scenen.
    namn: 'tilldelaScen', handling: 'scene.assigned', svar: TILLDELA, medSpel: false,
    gor: (tx, aktor, { operatorId }) => tilldelaScen(tx, aktor, { operatorIds: [operatorId], sceneId: ID.scener.scen2, requestId }),
  },
  {
    namn: 'aterkallaScen', handling: 'scene.revoked', svar: TILLDELA, medSpel: false,
    gor: (tx, aktor, { operatorId }) => aterkallaScen(tx, aktor, { operatorId, sceneId: ID.scener.scen1, requestId }),
  },
  {
    namn: 'lasTilldelade', handling: null, medSpel: false,
    svar: { aAdmin: 'ja', aLasare: 'ja', bAdmin: 'saknas', chef: 'ja', utvecklare: 'ja', spelare: 'nekad' },
    gor: (tx, aktor, { operatorId }) => lasTilldelade(tx, aktor, operatorId),
  },
];
