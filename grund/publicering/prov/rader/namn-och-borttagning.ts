// Behörighetsraderna för adressen, namnet och borttagningen. Svaren står utskrivna och räknas aldrig fram.
import type { ScoutAktor } from '@scout/grund-bolag';
import { bytAdress, bytNamn } from '../../lagring/adressbyte.ts';
import { provaBolagsborttagning, provaBorttagning, taBortBolagMedSpel, taBortSpel } from '../../lagring/borttagning.ts';
import type { Forkontroll } from '../../typer.ts';
import type { Behorighetsrad } from '../hjalp.ts';

const requestId = '00000000-0000-4000-8000-0000000000c3';
const BYTER = { aAdmin: 'ja', aLasare: 'nekad', bAdmin: 'saknas', chef: 'nekad', utvecklare: 'ja', spelare: 'nekad' } as const;
const TAR_BORT = { aAdmin: 'nekad', aLasare: 'nekad', bAdmin: 'saknas', chef: 'ja', utvecklare: 'nekad', spelare: 'nekad' } as const;

/** Tomt för den som inte får se kvittot. Prövar borttagningen inte rätten själv blir svaret då inaktuell, inte nekad. */
const kvittot = (forkontroll: Promise<Forkontroll>): Promise<string> => forkontroll.then(({ kvitto }) => kvitto, () => '');

export const RADER: readonly Behorighetsrad[] = [
  {
    namn: 'bytAdress', handling: 'game.address', svar: BYTER, medSpel: true,
    gor: (tx, aktor, val) => bytAdress(tx, aktor, { ...val, adress: 'ny-adress', expectedRevision: 1, requestId }),
  },
  {
    namn: 'bytNamn', handling: 'game.renamed', svar: BYTER, medSpel: true,
    gor: (tx, aktor, val) => bytNamn(tx, aktor, { ...val, namn: 'Nytt namn', expectedRevision: 1, requestId }),
  },
  {
    namn: 'provaBorttagning', handling: null, svar: TAR_BORT, medSpel: true,
    gor: (tx, aktor, val) => provaBorttagning(tx, aktor, val),
  },
  {
    namn: 'taBortSpel', handling: 'game.removed', svar: TAR_BORT, medSpel: true,
    gor: async (tx, aktor, val) =>
      taBortSpel(tx, aktor, { ...val, namn: 'Spel A1', kvitto: await kvittot(provaBorttagning(tx, aktor, val)), requestId }),
  },
  {
    namn: 'provaBolagsborttagning', handling: null, svar: TAR_BORT, medSpel: false,
    gor: (tx, aktor, { operatorId }) => provaBolagsborttagning(tx, aktor as ScoutAktor, operatorId),
  },
  {
    // Bolag A har två spel som inte redan är borttagna.
    namn: 'taBortBolagMedSpel', handling: ['game.removed', 'game.removed', 'operator.removed'], svar: TAR_BORT, medSpel: false,
    gor: async (tx, aktor, { operatorId }) => {
      const scout = aktor as ScoutAktor;
      const kvitto = await kvittot(provaBolagsborttagning(tx, scout, operatorId));
      return taBortBolagMedSpel(tx, scout, { operatorId, namn: 'Bolag A', kvitto, requestId });
    },
  },
];
