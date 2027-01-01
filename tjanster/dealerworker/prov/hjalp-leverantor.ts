// Hjälp till proven av köpen: ett jobb med ett godkänt köp, påhittade personer, filer och dockbyggen, och slingan i PGlite.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { type Fil, filsokvag, type PrivatLager, registreraFil, skapaPrivatLager, type Slag } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import type { Jobbtyp, Koder } from '@scout/grund-jobb';
import { sparaByggfil, startaBygge, valjByggfil } from '@scout/innehall-dockor/lagring';
import { lamnaSamtycke, skapaPerson } from '@scout/innehall-personer/lagring';
import { nyPglite } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import sharp from 'sharp';
import { inom } from '../forsok.ts';
import { skapaLogg } from '../logg.ts';
import { oppnaMappar } from '../mapp.ts';
import { skapaSlinga, type Slinga } from '../slinga.ts';
import type { Jobbkod, Jobbkoder } from '../typer.ts';
import { INGET_OFFENTLIGT, koaJobb, laggInUnderlag, PROVTYP } from './hjalp.ts';

export const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
export const NAMN = 'leverantor-1';

/** En liten bild i PNG som är olika för olika texter. Det är bara punkterna som skiljer: texten står inte i den. */
export const provbild = (text: string): Promise<Buffer> =>
  sharp(createHash('sha256').update(text).digest().subarray(0, 27), { raw: { width: 3, height: 3, channels: 3 } }).png().toBuffer();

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

/** Ett öppet bygge med sin dealer. filer är filernas id:n efter vinkel, och alla är valda. */
export type Provbygge = { readonly id: string; readonly dealerId: string; readonly personId: string; readonly filer: Readonly<Record<string, string>> };
type Filval = {
  personId?: string | null; store?: Fil['store']; typ?: string; innehall?: Uint8Array; lagrat?: Uint8Array | null; slag?: Slag;
};

/** Taket gäller leverantören i namn. Utan lager faller ett prov som läser en fil. */
export async function varld(
  t: TestContext,
  { namn: taket = NAMN, lager = false, perKop = 30, perDygn = 1000 }: { namn?: string; lager?: boolean; perKop?: number; perDygn?: number } = {},
) {
  const rot = await mkdtemp(join(tmpdir(), 'scout-leverantor-'));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const { pool: admin, som } = await nyPglite(t);
  await laggInUnderlag(admin);
  await admin.query('INSERT INTO studio.purchase_limits (provider, per_purchase, per_day, approver_id) VALUES ($1, $2, $3, $4)', [taket, perKop, perDygn, ID.konton.scout]);
  const mappar = await oppnaMappar(join(rot, 'arbete'));
  t.after(() => mappar.slapp());
  const [studio, worker] = [som('studio'), som('dealerworker')];
  const lokal = skapaLokalKlient(join(rot, 'filer'));
  const rader: { handelse: string; jobb?: string; kod?: string }[] = [];
  let [personer, byggfiler] = [0, 0];
  let riggId: string | undefined;

  /** lagrat är det som ligger i lagret, och med null ligger inget där. */
  async function laggInFil(id: string, val: Filval): Promise<string> {
    const { personId = null, store = 'blob', typ = 'image/png', slag = 'filmklipp', innehall = await provbild(id) } = val;
    const lagrat = val.lagrat === undefined ? innehall : val.lagrat;
    const sha256 = createHash('sha256').update(innehall).digest('hex');
    const path = filsokvag(slag, id, sha256, typ);
    if (lagrat) {
      await lokal.put(path, lagrat, { access: store === 'public' ? 'public' : 'private', contentType: typ, nyckel: 'lokal', abortSignal: AbortSignal.timeout(30_000) });
    }
    await transaktion(admin, (tx) => registreraFil(tx, { id, slag, store, sha256, bytes: innehall.byteLength, contentType: typ, personId, path }));
    return id;
  }
  const nyDealer = async (nr: number, personId?: string): Promise<string> => {
    await admin.query('INSERT INTO studio.dealers (id, slug, label, person_id) VALUES ($1, $2, $3, $4)', [nyttId(nr), `dealer-${nr}`, `Dealer ${nr}`, personId]);
    return nyttId(nr);
  };
  /** Ett jobb av en betald typ, förbi koa: den nekar det, och godkannKop kräver en prislista som inte finns. Personen är köpets, som hos godkannKop. */
  async function koaBetalt(nr: number, typ: Jobbtyp, payload: Koder, dealerId: string, personId?: string): Promise<string> {
    const { rows } = await admin.query<{ id: string }>(
      `INSERT INTO studio.jobs (kind, payload, target_key, person_id, max_attempts, lease_seconds, created_by) VALUES ($1, $2, $3, $4, 1, 300, $5) RETURNING id`,
      [typ, JSON.stringify(payload), `dealer/${dealerId}/${nr}`, personId, ID.konton.scout]);
    return rows[0]!.id;
  }
  /** En bild av personen i bygget, sparad som studion gör. */
  async function vy(byggId: string, personId: string, vinkel: string, vald = true, bild: Pick<Filval, 'typ' | 'innehall' | 'lagrat'> = {}): Promise<string> {
    const filId = `00000000-0000-4000-8000-0000000b${String((byggfiler += 1)).padStart(4, '0')}`;
    await laggInFil(filId, { ...bild, personId, slag: 'personer' });
    const { id: byggfilId } = await transaktion(studio, (tx) => sparaByggfil(tx, { byggId, slag: 'vy', vy: vinkel, filId, jobbId: null }));
    if (vald) await transaktion(studio, (tx) => valjByggfil(tx, { byggId, byggfilId, av: ID.konton.scout }));
    return filId;
  }

  return {
    admin, rader, studio, worker, vy,
    /**
     * Ett jobb. Med ett köp finns också köpets rad, godkänd förbi koden, och dealern om kop inte säger vilken den är. senare är
     * personen som dealern får efter köpet. En annan typ än PROVTYP är betald.
     */
    async jobb(
      nr: number, kop?: { personId?: string; senare?: string; leverantor?: string; hogst?: number; dealerId?: string }, payload: Koder = {}, typ: Jobbtyp = PROVTYP,
    ): Promise<string> {
      const dealerId = kop ? (kop.dealerId ?? (await nyDealer(nr, kop.personId))) : nyttId(nr);
      const id = typ === PROVTYP ? await koaJobb(studio, nr, { payload }) : await koaBetalt(nr, typ, payload, dealerId, kop?.personId);
      if (kop) {
        await admin.query(
          `INSERT INTO studio.purchases (job_id, step, dealer_id, person_id, provider, credits_max, approved_by) VALUES ($1, 'kop', $2, $3, $4, $5, $6)`,
          [id, dealerId, kop.personId, kop.leverantor ?? taket, kop.hogst ?? 30, ID.konton.scout]);
        if (kop.senare) await admin.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [kop.senare, dealerId]);
      }
      return id;
    },
    /** En ny dealer med personen, ett öppet bygge och en vald bild per vinkel. */
    async bygge(nr: number, personId: string, vinklar: readonly string[]): Promise<Provbygge> {
      if (!riggId) {
        riggId = nyttId(999);
        // Riggens fil ligger i repot och har ingen plats i lagret, så raderna skrivs direkt.
        await admin.query(
          `INSERT INTO studio.assets (id, kind, store, path, sha256, bytes, content_type) VALUES ($1, 'rigg', 'repo', 'prov/rigg', $2, 1, 'application/json')`,
          [nyttId(998), 'ab'.repeat(32)]);
        await admin.query("INSERT INTO studio.rigs (id, name, joints, morphs, definition_asset_id) VALUES ($1, 'provrigg', 46, 51, $2)", [riggId, nyttId(998)]);
      }
      const dealerId = await nyDealer(nr, personId);
      const nytt = { dealerId, kalla: 'underlag', riggId, handprofil: 'grund', av: ID.konton.scout, nu: new Date() } as const;
      const { id } = await transaktion(studio, (tx) => startaBygge(tx, nytt));
      const filer: Record<string, string> = {};
      for (const vinkel of vinklar) filer[vinkel] = await vy(id, personId, vinkel);
      return { id, dealerId, personId, filer };
    },
    person: (nr: number, samtycken: readonly ('bygga-och-visa' | 'leverantor')[]): Promise<string> =>
      nyPersonMedJa({ admin, studio }, nr, `Provperson ${String.fromCharCode(65 + personer++)}`, samtycken),
    /** En fil i registret och i lagret. personId är märket. */
    fil: (nr: number, val: Filval = {}): Promise<string> => laggInFil(nyttId(nr), val),
    /** Det som ligger i det privata lagret på filens plats, eller null. */
    async lagrad(filId: string): Promise<Buffer | null> {
      const { rows: [fil] } = await admin.query<{ path: string }>('SELECT path FROM studio.assets WHERE id = $1', [filId]);
      return fil ? readFile(join(rot, 'filer', 'private', fil.path)).catch(() => null) : null;
    },
    async kopet(jobb: string): Promise<{ lage: string; uppgift: string | null } | undefined> {
      return (await admin.query<{ lage: string; uppgift: string | null }>('SELECT state AS lage, provider_task_id AS uppgift FROM studio.purchases WHERE job_id = $1', [jobb])).rows[0];
    },
    /** Hur köpet slutade. Krediterna är null så länge det är öppet. */
    async slutet(jobb: string): Promise<[lage: string, uppgift: string | null, krediter: number | null]> {
      const { rows: [kop] } = await admin.query<{ state: string; provider_task_id: string | null; credits_charged: number | null }>(
        'SELECT state, provider_task_id, credits_charged FROM studio.purchases WHERE job_id = $1', [jobb]);
      assert.ok(kop, `jobbet ${jobb} har inget köp`);
      return [kop.state, kop.provider_task_id, kop.credits_charged];
    },
    async kopId(jobb: string): Promise<string> {
      const { rows: [kop] } = await admin.query<{ id: string }>('SELECT id FROM studio.purchases WHERE job_id = $1', [jobb]);
      assert.ok(kop, `jobbet ${jobb} har inget köp`);
      return kop.id;
    },
    /** En ensam kod gäller PROVTYP. */
    slinga(kod: Jobbkod | Jobbkoder, nu?: () => Date, db: Databaspool = worker): Slinga {
      const ny = skapaSlinga({
        db, mappar, offentligt: INGET_OFFENTLIGT, stada: null, logg: skapaLogg((rad) => void rader.push(JSON.parse(rad) as (typeof rader)[number])), jobbkoder: typeof kod === 'function' ? { [PROVTYP]: kod } : kod,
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
