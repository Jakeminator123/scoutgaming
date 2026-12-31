// Hjälpen till klickprovet av Ångra i spelaren.test.ts: en insats, Rensa och en omladdning vid det riktiga bordet, och sedan Ångra.
// Tappade svar, en omstart och pengarna prövas i prov/hand. Filen har inga egna prov. Kräver laggUtSpelen.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { Databaspool } from '@scout/grund-databas';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { type Igang, PROVSPEL } from '../../startprogram/spelen.ts';
import { type OppenSida, utanSidbytet } from '../../webblasare.ts';
import { bokfort, harLamnat, iMer, knappen, peka, rutan, upptagna } from './handen.ts';
import { loggaInSpelaren } from './lobbyn.ts';
import { STARTKREDIT } from './registreringen.ts';
import { bordetFor } from './spelet.ts';

const [{ adress: BORDET }] = PROVSPEL;
const [NAMN, RUTA, FEMTIO] = ['angra.efter', 3, 'Lägg 50,00 kr'];

/** Från ett tomt bord tillbaka till ett tomt bord. Ett eget konto, så att antalet kommandon är känt. */
export async function provaAngra({ sida, fel }: OppenSida, igang: Igang, pool: Databaspool): Promise<void> {
  const { adress } = igang, konto = { namn: NAMN, losenord: randomBytes(18).toString('base64url') };
  const skapat = await fetch(`${adress}/api/konto/registrera?bolag=${PROVBOLAG.slug}`, {
    method: 'POST', headers: { origin: adress, 'content-type': 'application/json' }, body: JSON.stringify(konto),
  });
  assert.equal(skapat.status, 200);
  await skapat.body?.cancel();
  await loggaInSpelaren(sida, igang, konto);
  const bord = await bordetFor(pool, PROVBOLAG.slug, BORDET);
  /** Antalet kommandon som bordet har tagit emot, och det som är reserverat. Inget här ändrar saldot. */
  const sparat = async (): Promise<[kommandon: number, reserverat: number]> => {
    const { saldo, kvitton, reserverat, rorelser } = await bokfort(pool, bord, NAMN);
    assert.deepEqual([saldo, rorelser], [STARTKREDIT, []]);
    return [kvitton, reserverat];
  };
  const [angra, insatsen] = [knappen(sida, 'Ångra'), sida.locator(`[data-ruta="${RUTA}"]`).getByText(/^50,00\skr$/).filter({ visible: true })];

  await sida.goto(`${adress}/${PROVBOLAG.slug}/blackjack/${BORDET}`);
  await rutan(sida, RUTA).click();
  await knappen(sida, FEMTIO).click();
  await insatsen.waitFor();
  await knappen(sida, 'Fler val').click();
  await peka(sida, sida.getByRole('dialog', { name: 'Fler val' }).getByRole('button', { name: 'Rensa' }));
  await insatsen.waitFor({ state: 'detached' });
  assert.deepEqual(await sparat(), [3, 0], 'platsen, insatsen och Rensa');

  // Den nya sidan minns inget. Att det går att ångra säger bordet.
  await sida.reload();
  await peka(sida, angra);
  await insatsen.waitFor();
  assert.deepEqual(await sparat(), [4, 5_000], 'insatsen ligger som före Rensa');

  await peka(sida, knappen(sida, 'Mer'));
  await peka(sida, iMer(sida, 'Lämna bordet'));
  await harLamnat(sida);
  assert.deepEqual([await upptagna(pool, bord), await sparat()], [[], [5, 0]]);
  assert.deepEqual(utanSidbytet(fel), []);
}
