// Hjälp till proven av köpen: ett jobb med ett godkänt köp, påhittade personer och filer, och slingan i PGlite.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { type Fil, filsokvag, type PrivatLager, registreraFil, skapaPrivatLager } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import type { Koder } from '@scout/grund-jobb';
import { lamnaSamtycke, skapaPerson } from '@scout/innehall-personer/lagring';
import { nyPglite } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { inom } from '../forsok.ts';
import { skapaLogg } from '../logg.ts';
import { oppnaMappar } from '../mapp.ts';
import { skapaSlinga, type Slinga } from '../slinga.ts';
import type { Jobbkod } from '../typer.ts';
import { INGET_OFFENTLIGT, koaJobb, laggInUnderlag, PROVTYP } from './hjalp.ts';

export const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
export const NAMN = 'leverantor-1';

/**
 * Grinden för filer med en verklig person, i provets egen process. Den är stängd tills provet öppnar den, och efteråt som förut.
 * Köpet läser processens miljö och har ingen annan väg, så provet går samma väg som en jobbkod.
 */
export function grinden(t: TestContext): (oppen: boolean) => void {
  const satt = (varde: string | undefined): void => {
    if (varde === undefined) delete process.env.PERSONFILER_OPPNA;
    else process.env.PERSONFILER_OPPNA = varde;
  };
  const fore = process.env.PERSONFILER_OPPNA;
  t.after(() => satt(fore));
  satt(undefined);
  return (oppen) => satt(oppen ? 'ja' : undefined);
}

/** En påhittad person som har sagt ja till det som står i listan. Beviset är ett foto av ett papper, med id:t nyttId(nr + 50). */
export async function nyPersonMedJa(
  { admin, studio }: { readonly admin: Databaspool; readonly studio: Databaspool }, nr: number, namn: string,
  samtycken: readonly ('bygga-och-visa' | 'leverantor')[],
): Promise<string> {
  const [personId, filId, sha256, nu] = [nyttId(nr), nyttId(nr + 50), 'ab'.repeat(32), new Date(Date.now() - 60_000)];
  const kontoId = ID.konton.scout;
  await transaktion(studio, (tx) => skapaPerson(tx, { id: personId, namn, kontoId, nu }));
  await transaktion(admin, (tx) => registreraFil(tx, {
    id: filId, slag: 'personer', store: 'blob', sha256, bytes: 4, contentType: 'image/jpeg', personId, path: filsokvag('personer', filId, sha256, 'image/jpeg'),
  }));
  for (const samtycke of samtycken) {
    await transaktion(studio, (tx) => lamnaSamtycke(tx, { personId, samtycke, textversion: 'text-1', satt: 'papper', bevisFilId: filId, kontoId, nu }));
  }
  return personId;
}

/** Taket gäller leverantören i namn. Utan lager faller ett prov som läser en fil. */
export async function varld(t: TestContext, { namn: taket = NAMN, lager = false }: { namn?: string; lager?: boolean } = {}) {
  const rot = await mkdtemp(join(tmpdir(), 'scout-leverantor-'));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const { pool: admin, som } = await nyPglite(t);
  await laggInUnderlag(admin);
  await admin.query('INSERT INTO studio.purchase_limits (provider, per_purchase, per_day, approver_id) VALUES ($1, 30, 1000, $2)', [taket, ID.konton.scout]);
  const mappar = await oppnaMappar(join(rot, 'arbete'));
  t.after(() => mappar.slapp());
  const [studio, worker] = [som('studio'), som('dealerworker')];
  const lokal = skapaLokalKlient(join(rot, 'filer'));
  const rader: { handelse: string; jobb?: string; kod?: string }[] = [];
  let personer = 0;
  return {
    admin, rader, worker,
    /** Ett jobb. Med ett köp finns också dealern och köpets rad, godkänd förbi koden. senare är personen som dealern får efter köpet. */
    async jobb(nr: number, kop?: { personId?: string; senare?: string; leverantor?: string; hogst?: number }, payload: Koder = {}): Promise<string> {
      const id = await koaJobb(studio, nr, { payload });
      if (kop) {
        await admin.query('INSERT INTO studio.dealers (id, slug, label, person_id) VALUES ($1, $2, $3, $4)', [nyttId(nr), `dealer-${nr}`, `Dealer ${nr}`, kop.personId]);
        await admin.query(
          `INSERT INTO studio.purchases (job_id, step, dealer_id, person_id, provider, credits_max, approved_by) VALUES ($1, 'kop', $2, $3, $4, $5, $6)`,
          [id, nyttId(nr), kop.personId, kop.leverantor ?? taket, kop.hogst ?? 30, ID.konton.scout]);
        if (kop.senare) await admin.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [kop.senare, nyttId(nr)]);
      }
      return id;
    },
    person: (nr: number, samtycken: readonly ('bygga-och-visa' | 'leverantor')[]): Promise<string> =>
      nyPersonMedJa({ admin, studio }, nr, `Provperson ${String.fromCharCode(65 + personer++)}`, samtycken),
    /** En fil i registret och i lagret. personId är märket. lagrat är det som ligger i lagret, och med null ligger inget där. */
    async fil(nr: number, val: { personId?: string; store?: Fil['store']; typ?: string; innehall?: Uint8Array; lagrat?: Uint8Array | null } = {}): Promise<string> {
      const { personId = null, store = 'blob', typ = 'image/png', innehall = Buffer.from(`prov ${nr}`) } = val;
      const lagrat = val.lagrat === undefined ? innehall : val.lagrat;
      const [id, sha256] = [nyttId(nr), createHash('sha256').update(innehall).digest('hex')];
      const path = filsokvag('filmklipp', id, sha256, typ);
      if (lagrat) {
        await lokal.put(path, lagrat, { access: store === 'public' ? 'public' : 'private', contentType: typ, nyckel: 'lokal', abortSignal: AbortSignal.timeout(30_000) });
      }
      await transaktion(admin, (tx) => registreraFil(tx, { id, slag: 'filmklipp', store, sha256, bytes: innehall.byteLength, contentType: typ, personId, path }));
      return id;
    },
    async kopet(jobb: string): Promise<{ lage: string; uppgift: string | null } | undefined> {
      return (await admin.query<{ lage: string; uppgift: string | null }>('SELECT state AS lage, provider_task_id AS uppgift FROM studio.purchases WHERE job_id = $1', [jobb])).rows[0];
    },
    async kopId(jobb: string): Promise<string> {
      const { rows: [kop] } = await admin.query<{ id: string }>('SELECT id FROM studio.purchases WHERE job_id = $1', [jobb]);
      assert.ok(kop, `jobbet ${jobb} har inget köp`);
      return kop.id;
    },
    slinga(kod: Jobbkod, nu?: () => Date, db: Databaspool = worker): Slinga {
      const ny = skapaSlinga({
        db, mappar, offentligt: INGET_OFFENTLIGT, stada: null, logg: skapaLogg((rad) => void rader.push(JSON.parse(rad) as (typeof rader)[number])), jobbkoder: { [PROVTYP]: kod },
        privat: (cacheMapp) => (lager
          ? skapaPrivatLager({ klient: async () => lokal, nyckel: () => 'lokal', cacheMapp })
          : new Proxy({} as PrivatLager, { get: () => assert.fail('fillagret används inte här') })),
        tider: { vilaMs: 5, langstaVilaMs: 20, langstaFelMs: 20 }, ...(nu && { nu }),
      });
      t.after(() => inom(ny.stoppa('stopp'), 5_000).catch(() => {}));
      return ny;
    },
    /** Väntar tills jobbets mapp är tömd. Då är jobbet slut och nästa kan hämtas. */
    async tills(jobb: string): Promise<void> {
      while (!rader.some((rad) => rad.handelse === 'mapp_tom' && rad.jobb === jobb)) await vanta(5);
    },
  };
}
