// Provens gemensamma uppställning.
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type { Databaspool, Roll } from '@scout/grund-databas';
import { ledgerKey } from '@scout/grund-planbok/regler';
import { kontrolleraBocker } from '@scout/grund-planbok/bocker';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { skapaBordslager } from '../enhet.ts';
import type { Bordslager, Klockenhet, Lasplan } from '../typer.ts';

/** admin ordnar data och läser facit. som(roll) kör det som provas, nästan alltid som spelserver. */
export type Provbas = { admin: Databaspool; som(roll: Roll): Databaspool };
/** bocker: false för ett prov som med flit lämnar fel i böckerna. */
export type Riggval = { bocker?: boolean };

/**
 * Prövar böckerna efter varje prov, innan databasen stängs. Node kör krokarna i den ordning de läggs till och hoppar över
 * resten när en faller. Därför läggs den här till först, och stänger själv databasen innan den faller.
 */
function provaBocker(t: TestContext, val: Riggval): (admin: Databaspool, stang: () => Promise<void>) => void {
  let oppnad: { admin: Databaspool; stang: () => Promise<void> } | undefined;
  t.after(async () => {
    if (!oppnad || val.bocker === false) return;
    try {
      assert.deepEqual(await kontrolleraBocker(oppnad.admin), [], 'böckerna stämmer inte');
    } catch (fel) {
      await oppnad.stang();
      throw fel;
    }
  });
  return (admin, stang) => {
    oppnad = { admin, stang };
  };
}

/** PGlite med fixturen. En enda session: inne i en transaktion går det inte att fråga genom en annan pool. */
export async function rigga(t: TestContext, val: Riggval = {}): Promise<Provbas> {
  const oppnad = provaBocker(t, val);
  const { pool, som, stang } = await nyPglite(t);
  await laggInFixtur(pool);
  oppnad(pool, stang);
  return { admin: pool, som };
}

/** Riktig PostgreSQL med fixturen, för lås mellan två anslutningar. Varje anrop av som() ger en egen pool. */
export async function riggaRiktig(t: TestContext, val: Riggval = {}): Promise<Provbas> {
  const oppnad = provaBocker(t, val);
  const databas = await nyProvdatabas(t);
  await laggInFixtur(databas.admin);
  oppnad(databas.admin, () => databas.stang());
  return { admin: databas.admin, som: (roll) => databas.som(roll) };
}

type Lagerval = Parameters<typeof skapaBordslager>[0];
/** Lagret som provas, med en behörighet som alltid säger ja om inget annat anges. */
export const lagret = (pool: Databaspool, val: Partial<Omit<Lagerval, 'pool'>> = {}): Bordslager =>
  skapaBordslager({ pool, behorig: async () => true, ...val });

// En runda genom portarna, utan koordinator ------------------------------------------------------------------------

/** Ett eget id för provet, så att det går att känna igen i ett fel. */
export const uuid = (n: number): string => `00000000-0000-4000-8000-${String(900_000 + n).padStart(12, '0')}`;
export const HASH = 'a'.repeat(64);
/** Bordet och spelaren som nästan alla prov använder. Bordet har version 2. */
export const BORD = ID.bord.oppet;
export const SPELARE = ID.spelare.a1;
export const PLAN: Lasplan = Object.freeze({ rooms: [BORD], players: [SPELARE] });

export type Rundval = { rundaId: string; skoId: string; vid: number; insats?: number; spelarId?: string; namnrymd?: 'command' | 'tick' };
export const rundnyckel = (r: Rundval, effekt: string): string => {
  const spelare = r.spelarId ?? SPELARE;
  return ledgerKey({
    namespace: r.namnrymd ?? 'command', roomId: BORD, actorId: spelare, identity: r.rundaId, playerId: spelare, effect: effekt,
  });
};

/** I samma ordning som koordinatorn: skon, rundan, insatsen, kedjan och sist bordets rad. */
export async function borjaRunda(enhet: Klockenhet, r: Rundval): Promise<void> {
  const { rundaId, skoId, vid, insats = 1000, spelarId = SPELARE } = r;
  const reservationId = `insats-${rundaId}`;
  await enhet.wallet.reserve(spelarId, { reservationId, roomId: BORD, kind: 'stake', amount: insats });
  if ((await enhet.audit.shoe(skoId)) === null) await enhet.audit.openShoe({ shoeId: skoId, room: BORD, commitment: HASH, openedAt: vid });
  await enhet.rundor.oppna({ rundaId, bordId: BORD, spelversion: 2, skoId, vid });
  await enhet.wallet.consume(spelarId, { reservationId, key: rundnyckel(r, 'stake'), rundaId });
  await enhet.audit.append({ room: BORD, roundId: rundaId, shoeId: skoId, at: vid, parent: null, type: 'engine.start', payload: { draws: [1, 2] } });
  const nu = await enhet.rooms.read(BORD);
  await enhet.rooms.write(BORD, {
    tillstand: { runda: rundaId }, fas: 'running', oppenRundaId: rundaId, version: (nu?.version ?? 0) + 1, spelversion: 2,
    presentationVer: nu?.presentationVer ?? 0, iSpel: [spelarId],
  });
}

/** Avräkningen och rundans slut. Bordet öppnas igen. */
export async function avgorRunda(enhet: Klockenhet, r: Rundval, ater: number): Promise<void> {
  const { rundaId, vid, insats = 1000, spelarId = SPELARE } = r;
  await enhet.wallet.avrakna(spelarId, {
    rundaId, bordId: BORD, spelId: ID.spel.oppet, spelbolagId: ID.bolag.a, insats, ater, vid: new Date(vid), key: rundnyckel(r, 'payout'),
  });
  await enhet.rundor.avgjord({ rundaId, vid });
  const nu = await enhet.rooms.read(BORD);
  await enhet.rooms.write(BORD, {
    tillstand: { runda: null }, fas: 'open', oppenRundaId: null, version: (nu?.version ?? 0) + 1, spelversion: 2,
    presentationVer: nu?.presentationVer ?? 0, iSpel: [],
  });
}
