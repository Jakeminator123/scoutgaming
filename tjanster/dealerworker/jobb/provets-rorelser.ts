// Rörelseprovets rader i schemat, rörelsernas id i databasen, och var spåren till dem hämtas.
//
// Startinnehållet och startprogrammet läser filen också. Därför inget härifrån som drar in three.
import { lasFil } from '@scout/grund-filer';
import { type Provrorelse, RORELSEPROVET } from '@scout/innehall-dockor/format';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { lasSparUrLagret } from '@scout/innehall-rorelser/paket/lagret';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import type { Paketspar } from '@scout/innehall-rorelser/paket/spar';
import { FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Schemarad } from '@scout/innehall-rorelsescheman/format';
import { vagen } from '@scout/innehall-rorelsescheman/kontroll';
import type { Val } from './filer.ts';
import { fastId } from './startinnehall/id.ts';
import { avtryck } from './startinnehall/lagret.ts';

/** Räknas ur vägen och filmernas avtryck. En annan film på samma väg är en annan rörelse. */
export const rorelseId = (rad: Schemarad): string => fastId('rorelse', [vagen(rad), ...rad.kedja.map((bit) => bit.avtryck)].join(' '));

/** Filen bakom paketets rörelser i databasen: listan i repot. En ny lista får ett nytt id. */
export const LISTANS_FIL = fastId('rorelselista', avtryck(JSON.stringify(LISTA)));

const radenTill = ({ handling, plats, hand, kort, fran, till }: Provrorelse): Schemarad => {
  const [rad, ...fler] = FORSTA_RADERNA.filter(({ handling: radens, mal, ...rad }) => radens === handling && mal.riktning === undefined
    && (mal.plats ?? null) === plats && (mal.hand ?? null) === hand && (mal.kort ?? null) === kort && rad.fran.namn === fran && rad.till.namn === till);
  if (!rad || fler.length > 0) throw new Error(`Rörelseprovets ${handling} från ${fran} till ${till} ska ha precis en rad i schemat.`);
  return rad;
};

/** Dockans första rader är förvalen på varje väg, så provet spelar samma rörelser som ett bord. I provets ordning. */
export const PROVETS_RADER: readonly Schemarad[] = RORELSEPROVET.map(radenTill);

/** Spåren som räcker för en rad. Andra klipp kan saknas i svaret. */
export type Sparkalla = (rad: Schemarad, avbryt: AbortSignal) => Promise<Paketspar>;

/** Ur jobbets privata lager, en rads klipp i taget. På den egna datorn är lagret en filmapp. */
export const urLagret = ({ db, privat }: Pick<Val, 'db' | 'privat'>): Sparkalla => ({ kedja }, avbryt) =>
  lasSparUrLagret({ db, lager: privat }, LISTA, KVITTO, { klipp: kedja.map(({ avtryck: film }) => film), avbryt });

/**
 * Kastar FilFel saknas när paketets rörelser inte är inlagda. `laggInRader` sparar listans fil och rörelsernas rader i samma
 * transaktion, så finns filen finns raderna. Att just provets rader är med prövar `sparaProvbakning` när de skrivs.
 */
export const kravRorelserna = async ({ db }: Pick<Val, 'db'>): Promise<void> => void (await lasFil(db, LISTANS_FIL));
