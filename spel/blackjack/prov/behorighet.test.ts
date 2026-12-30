// Behörigheten prövas i samma enhet som kommandot, efter låsen och före kvittot, och bara exakt true släpper igenom.
// Låsens ordning på samma anslutning prövas mot databasen i bord-databas.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Behorighetsfraga, type Kommandoenhet, LockSetExceeded, type TableError } from '@scout/grund-spelbord/portar';
import { BORD, kommandoId, nyttBord, type Provbord, SPELARE } from './bordshjalp.ts';

const { ett } = SPELARE;
const authority = Symbol('serverns eget val');
const ID = kommandoId(50_001);
const KOMMANDO = Object.freeze({ roomId: BORD, commandId: ID, op: 'join', seats: [0], seatGens: { 0: 0 }, memberGen: 0 });
const nekad = (fel: TableError): boolean => fel.code === 'AUTHORITY_REJECTED';
const satt = (bord: Provbord, extra: Record<string, unknown> = {}, falt: Record<string, unknown> = {}) =>
  bord.koordinator.command({ actorId: ett, authority, ...extra }, { ...KOMMANDO, ...falt });

/** Ett bord som antecknar i vilken ordning enheten låses, prövar behörigheten, läser och skriver kvittot och släpps. */
function stall(behorig: (fraga: Behorighetsfraga) => unknown, efter: (forsok: number) => void = () => {}) {
  const ordning: string[] = [];
  let forsok = 0;
  const bord = nyttBord();
  type Kor = (plan: unknown, slag: string, gor: (tx: Kommandoenhet) => Promise<unknown>) => Promise<unknown>;
  const kor = bord.lager.runLocked as Kor;
  bord.lager.runLocked = ((plan, slag, gor) => kor(plan, slag, async (tx) => {
    ordning.push('låst');
    try {
      const svar = await gor({
        ...tx,
        // Minneslagret säger alltid ja här, så att det är koordinatorn som prövar svaret.
        behorighet: async (fraga) => {
          ordning.push('behörighet');
          const svar = await behorig(fraga);
          await tx.behorighet(fraga);
          return svar as boolean;
        },
        receipts: {
          get: (nyckel) => {
            ordning.push('kvittot läses');
            return tx.receipts.get(nyckel);
          },
          put: (nyckel, kvitto) => {
            ordning.push('kvittot skrivs');
            return tx.receipts.put(nyckel, kvitto);
          },
        },
      });
      efter(++forsok);
      return svar;
    } finally {
      ordning.push('släppt');
    }
  })) as Kor as typeof bord.lager.runLocked;
  const sparat = async () => ({
    lagret: await bord.helaLagret(), narvaro: await bord.lager.read.presence(BORD, ett), paus: await bord.lager.read.pausedUntil(ett),
  });
  return { bord, ordning, sparat };
}
const uppskjuten = () => {
  let klar = (): void => {};
  const lofte = new Promise<void>((r) => {
    klar = r;
  });
  return { lofte, klar };
};

test('bara den som bygger lagret väljer prövningen: ett kommando kan inte ta med sin egen', async () => {
  const { bord } = stall(() => false);
  const egen = { behorig: () => true, behorighet: () => true, authorizeCommand: () => true };
  await assert.rejects(satt(bord, egen, egen), nekad);
  assert.equal(bord.kontroll.receipts().length, 0);
});

test('prövningen väntas in efter låsen och före kvittot, och får serverns sammanhang skilt från kommandots innehåll', async () => {
  const grind = uppskjuten(), inne = uppskjuten();
  const { bord, ordning } = stall(async (fraga) => {
    assert.deepEqual(fraga, { spelareId: ett, bordId: BORD, commandId: ID, authority, lockedPlayers: [ett] });
    assert.ok(Object.isFrozen(fraga) && Object.isFrozen(fraga.lockedPlayers));
    inne.klar();
    await grind.lofte;
    return true;
  });
  const svar = satt(bord, {}, { authority: 'kommandots eget' });
  await inne.lofte;
  assert.deepEqual(ordning, ['låst', 'behörighet']);
  assert.equal(bord.kontroll.receipts().length, 0);
  grind.klar();
  assert.equal((await svar).replay, false);
  assert.deepEqual(ordning, ['låst', 'behörighet', 'kvittot läses', 'kvittot skrivs', 'släppt']);
  assert.equal(bord.kontroll.receipts().length, 1);
});

test('en indragen behörighet nekar också ett kommando som redan har ett kvitto, innan kvittot läses', async () => {
  let tillaten = true;
  const { bord, ordning, sparat } = stall(() => tillaten);
  await satt(bord);
  const fore = await sparat();
  ordning.length = 0;
  tillaten = false;
  await assert.rejects(satt(bord), nekad);
  assert.deepEqual(ordning, ['låst', 'behörighet', 'släppt']);
  assert.deepEqual(await sparat(), fore);
});

test('ett upprepat kommando prövas igen, och ger varken en ny effekt eller en ny närvaro', async () => {
  let prov = 0;
  const { bord, ordning, sparat } = stall(() => ++prov > 0);
  const forsta = await satt(bord), fore = await sparat();
  bord.tid += 1000;
  const andra = await satt(bord);
  assert.equal(prov, 2);
  assert.equal(andra.replay, true);
  assert.deepEqual(andra.result, forsta.result);
  assert.deepEqual(await sparat(), fore);
  assert.equal(ordning.filter((steg) => steg === 'kvittot skrivs').length, 1);
});

test('false, inget svar och sanna värden som inte är true nekas, utan någon effekt', async () => {
  for (const svar of [false, undefined, null, 1, 'true', {}]) {
    const { bord, ordning, sparat } = stall(async () => svar);
    const fore = await sparat();
    await assert.rejects(satt(bord), nekad);
    assert.deepEqual(await sparat(), fore);
    assert.deepEqual(ordning, ['låst', 'behörighet', 'släppt']);
  }
});

test('ett fel i driften under prövningen kommer ut som det är, och inget är sparat', async () => {
  const fel = Object.assign(new Error('databasen försvann'), { code: '57P01' });
  let faller = true;
  const { bord, ordning, sparat } = stall(async () => {
    if (faller) throw fel;
    return true;
  });
  const fore = await sparat();
  await assert.rejects(satt(bord), (kastat) => kastat === fel);
  assert.deepEqual(await sparat(), fore);
  assert.deepEqual(ordning, ['låst', 'behörighet', 'släppt']);
  faller = false;
  assert.equal((await satt(bord)).replay, false, 'samma kommando går att skicka igen');
});

test('en behörighet som dras in medan prövningen pågår, eller mellan två låsplaner, återanvänds aldrig', async () => {
  const grind = uppskjuten(), inne = uppskjuten();
  let tillaten = true;
  const vantande = stall(async () => {
    inne.klar();
    await grind.lofte;
    return tillaten;
  });
  const fore = await vantande.sparat(), svar = satt(vantande.bord);
  await inne.lofte;
  tillaten = false;
  grind.klar();
  await assert.rejects(svar, nekad);
  assert.deepEqual(await vantande.sparat(), fore);

  tillaten = true;
  const omforsok = stall(() => tillaten, (forsok) => {
    if (forsok > 1) return;
    tillaten = false;
    throw new LockSetExceeded({ rooms: [BORD] });
  });
  const innan = await omforsok.sparat();
  await assert.rejects(satt(omforsok.bord), nekad);
  assert.equal(omforsok.ordning.filter((steg) => steg === 'behörighet').length, 2);
  assert.equal(omforsok.ordning.filter((steg) => steg === 'kvittot läses').length, 1);
  assert.deepEqual(await omforsok.sparat(), innan);
});
