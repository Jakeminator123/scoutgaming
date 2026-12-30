// Uppladdningen: en fil registreras först när servern har läst hela den, och bara med ett eget tillstånd som gäller.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, type Roll, type Tidsgranser, transaktion } from '@scout/grund-databas';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, NU } from '@scout/prov-fixtur';
import type { FilFelKod } from '../fel.ts';
import { provaFilpost, STORSTA_FIL } from '../format.ts';
import { skapaPrivatLager } from '../lager.ts';
import { skapaLokalKlient } from '../lokal.ts';
import { lasFil } from '../register.ts';
import { hamtaNyckel, lasTillstand, provaUppladdning, sistaTillstand, slutforUppladdning } from '../tillstand.ts';
import type { Fil, Filprov, Tillstandsrad } from '../typer.ts';
import {
  antalFiler, antalTillstand, avtryck, bestall, efter, laggInUnderlag, medKod, MINUT, nyttId, pahittatLager, PERSON, SKAPARE, slutanrop,
} from './hjalp-register.ts';

const NEKAD = { code: '42501' };

async function medUnderlag(t: TestContext): Promise<{ pool: Databaspool; studio: Databaspool }> {
  const { pool, som } = await nyPglite(t);
  await laggInUnderlag(pool);
  return { pool, studio: som('studio') };
}
const slutfor = (pool: Databaspool, tillstandId: string, prov: Filprov, nu: Date, skapadAv = SKAPARE): Promise<Fil> =>
  transaktion(pool, (tx) => slutforUppladdning(tx, { tillstandId, skapadAv, prov, nu }));

test('en uppladdning går från beställning till en rad i registret', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const fore = Number(await antalFiler(pool));
  const { lager, laggUpp } = pahittatLager();

  const rad = await bestall(studio, 'skanning', NU, { slag: 'personer', personId: PERSON, contentType: 'model/gltf-binary' });
  const gallerTill = efter(NU, 15 * MINUT);
  assert.deepEqual(rad, {
    id: rad.id,
    path: `personer/${rad.id}/${avtryck('skanning')}.glb`,
    sha256: avtryck('skanning'),
    bytes: 8,
    contentType: 'model/gltf-binary',
    gallerTill,
  });

  // Leverantören får exakt en sökväg, en typ, en storlek och en sluttid.
  const provnyckel = ['prov', 'nyckel'].join('-');
  const villkor: unknown[] = [];
  const tillstand = await hamtaNyckel(async (begaran) => {
    villkor.push(begaran);
    return provnyckel;
  }, rad);
  assert.deepEqual(villkor, [{ path: rad.path, contentType: 'model/gltf-binary', bytes: 8, gallerTill }]);
  assert.deepEqual([tillstand.id, tillstand.path, tillstand.gallerTill, tillstand.token], [rad.id, rad.path, gallerTill, provnyckel]);

  assert.deepEqual(await lasTillstand(studio, { tillstandId: rad.id, skapadAv: SKAPARE, nu: NU }), rad);
  laggUpp(rad.path, 'skanning', 'model/gltf-binary');
  const fil = await slutanrop(studio, lager, rad.id, efter(NU, MINUT));
  assert.deepEqual(fil, {
    id: rad.id,
    slag: 'personer',
    store: 'blob',
    path: rad.path,
    sha256: rad.sha256,
    bytes: 8,
    contentType: 'model/gltf-binary',
    personId: PERSON,
  });
  assert.deepEqual(await lasFil(studio, rad.id), fil);
  assert.equal(await antalFiler(pool), fore + 1);
});

test('hela vägen med det riktiga lagret: beställ, ladda upp, slutför, läs ur registret och lämna ut', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const fore = await antalFiler(pool);
  const rot = await mkdtemp(join(tmpdir(), 'scout-hela-vagen-'));
  t.after(() => rm(rot, { recursive: true, force: true }));
  const klient = skapaLokalKlient(join(rot, 'filer'));
  const lager = skapaPrivatLager({ klient: async () => klient, nyckel: () => 'lokal', cacheMapp: join(rot, 'cache') });
  /** Webbläsaren lägger upp filen direkt hos leverantören, förbi lagret. */
  const laddaUpp = async (innehall: string): Promise<Tillstandsrad> => {
    const rad = await bestall(studio, 'bild', NU);
    const { path, token } = await hamtaNyckel(async () => 'lokal', rad);
    await klient.put(path, Buffer.from(innehall), { access: 'private', nyckel: token, contentType: 'image/webp', abortSignal: AbortSignal.timeout(30_000) });
    return rad;
  };

  const trasig = await laddaUpp('bilD');
  await assert.rejects(slutanrop(studio, lager, trasig.id, NU), medKod('inaktuell'));
  assert.equal(await antalFiler(pool), fore);

  const { id } = await laddaUpp('bild');
  await slutanrop(studio, lager, id, NU);
  const post = provaFilpost(await lasFil(studio, id));
  assert.ok(post);
  const svar = await lager.lamnaUt(post, new Request('http://localhost/media'));
  assert.equal(svar.status, 200);
  assert.equal(svar.headers.get('content-type'), 'image/webp');
  assert.equal(await svar.text(), 'bild');
});

test('samma innehåll två gånger får var sin sökväg, så en beställning skriver aldrig på en gammal fil', async (t) => {
  const { studio } = await medUnderlag(t);
  const [ena, andra] = [await bestall(studio, 'bild', NU), await bestall(studio, 'bild', NU)];
  assert.equal(ena.sha256, andra.sha256);
  assert.notEqual(ena.path, andra.path);
});

test('en uppladdning som inte stämmer registrerar ingenting', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const fore = await antalFiler(pool);
  const { lager, laggUpp } = pahittatLager();
  const uppladdad = async (innehall = 'bild', contentType?: string): Promise<Tillstandsrad> => {
    const rad = await bestall(studio, 'bild', NU);
    laggUpp(rad.path, innehall, contentType);
    return rad;
  };
  const nickar = { provaInnehall: async () => {} };
  /** Ett riktigt bevis, men för något annat än det som tillståndet gäller. */
  const medAnnat = async (andrat: Partial<Tillstandsrad>): Promise<Fil> => {
    const rad = await uppladdad();
    return slutfor(studio, rad.id, await provaUppladdning(nickar, { ...rad, ...andrat }), NU);
  };
  const sent = efter(NU, 15 * MINUT);

  const fall: Record<string, readonly [FilFelKod, () => Promise<unknown>]> = {
    'filen har fel avtryck': ['inaktuell', async () => slutanrop(studio, lager, (await uppladdad('bilD')).id, NU)],
    'filen har fel storlek': ['inaktuell', async () => slutanrop(studio, lager, (await uppladdad('bilden')).id, NU)],
    'filen har fel typ': ['inaktuell', async () => slutanrop(studio, lager, (await uppladdad('bild', 'image/png')).id, NU)],
    'filen kom aldrig fram': ['saknas', async () => slutanrop(studio, lager, (await bestall(studio, 'bild', NU)).id, NU)],
    'beviset gäller ett annat avtryck': ['inaktuell', () => medAnnat({ sha256: avtryck('annan') })],
    'beviset gäller en annan storlek': ['inaktuell', () => medAnnat({ bytes: 5 })],
    'beviset gäller en annan typ': ['inaktuell', () => medAnnat({ contentType: 'image/png' })],
    'beviset gäller en annan fil': ['inaktuell', async () => medAnnat({ path: (await uppladdad()).path })],
    'tillståndet har gått ut före slutanropet': ['inaktuell', async () => slutanrop(studio, lager, (await uppladdad()).id, sent)],
    'tillståndet har gått ut före registreringen': [
      'inaktuell',
      async () => {
        const rad = await uppladdad();
        return slutfor(studio, rad.id, await provaUppladdning(lager, rad), sent);
      },
    ],
    'tillståndet är någon annans, vid läsningen': [
      'saknas',
      async () => slutanrop(studio, lager, (await uppladdad()).id, NU, { skapadAv: ID.konton.aAdmin }),
    ],
    'tillståndet är någon annans, vid registreringen': [
      'saknas',
      async () => {
        const rad = await uppladdad();
        return slutfor(studio, rad.id, await provaUppladdning(lager, rad), NU, ID.konton.aAdmin);
      },
    ],
    'tillståndet finns inte': ['saknas', () => slutanrop(studio, lager, nyttId(999), NU)],
    'tillståndets id har fel form': ['felformad', () => slutanrop(studio, lager, 'tillstand-1', NU)],
    'beviset är påhittat': [
      'nekad',
      async () => {
        const { id, path, sha256, bytes, contentType } = await uppladdad();
        return slutfor(studio, id, { path, sha256, bytes, contentType } as unknown as Filprov, NU);
      },
    ],
    'beviset är en kopia av ett riktigt': [
      'nekad',
      async () => {
        const rad = await uppladdad();
        return slutfor(studio, rad.id, { ...(await provaUppladdning(lager, rad)) }, NU);
      },
    ],
  };
  for (const [vad, [kod, gor]] of Object.entries(fall)) {
    await assert.rejects(gor(), medKod(kod), vad);
    assert.equal(await antalFiler(pool), fore, vad);
  }
  const { rows } = await pool.query('SELECT count(*) AS n FROM studio.upload_permits WHERE finished_at IS NOT NULL');
  assert.equal(rows[0]?.n, 0, 'inget av tillstånden räknas som avslutat');
});

test('två samtidiga slutanrop ger en rad och samma svar, och ett omförsök också', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInUnderlag(db.admin);
  const fore = Number(await antalFiler(db.admin));
  const [ena, andra] = [db.som('studio', { max: 1 }), db.som('studio', { max: 1 })];
  const { lager, laggUpp } = pahittatLager();
  const rad = await bestall(ena, 'bild', NU);
  laggUpp(rad.path, 'bild');
  const prov = await provaUppladdning(lager, rad);
  const [forst, sedan] = [efter(NU, MINUT), efter(NU, 2 * MINUT)];

  const inne = Promise.withResolvers<void>();
  const slapp = Promise.withResolvers<void>();
  const forsta = transaktion(ena, async (tx) => {
    const fil = await slutforUppladdning(tx, { tillstandId: rad.id, skapadAv: SKAPARE, prov, nu: forst });
    inne.resolve();
    await slapp.promise;
    return fil;
  });
  await Promise.race([inne.promise, forsta]);

  const andraAnropet = slutfor(andra, rad.id, prov, sedan);
  const vantar = async (): Promise<boolean> =>
    (await db.admin.query("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).rows.length > 0;
  for (const slut = Date.now() + 4_000; !(await vantar()); await vanta(10)) assert.ok(Date.now() < slut, 'den andra väntar på låset');
  slapp.resolve();

  const fil = await forsta;
  assert.deepEqual(await andraAnropet, fil);
  const avslutat = async (): Promise<unknown> =>
    (await db.admin.query('SELECT finished_at FROM studio.upload_permits WHERE id = $1', [rad.id])).rows[0]?.finished_at;
  assert.deepEqual(await avslutat(), forst, 'den andra fann tillståndet avslutat och skrev ingenting');

  // Svaret kom aldrig fram, och tillståndet har hunnit gå ut.
  assert.deepEqual(await slutanrop(andra, lager, rad.id, efter(NU, 60 * MINUT)), fil);
  assert.deepEqual(await avslutat(), forst);
  assert.equal(await antalFiler(db.admin), fore + 1);
});

test('ett omförsök efter att filen har tagits bort ger inte tillbaka den', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const { lager, laggUpp } = pahittatLager();
  const rad = await bestall(studio, 'bild', NU);
  laggUpp(rad.path, 'bild');
  await slutanrop(studio, lager, rad.id, NU);
  await pool.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [rad.id]);
  await assert.rejects(slutanrop(studio, lager, rad.id, NU), medKod('saknas'));
});

test('ett långsamt lager håller varken en transaktion eller en anslutning', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInUnderlag(db.admin);
  const fore = Number(await antalFiler(db.admin));
  // En enda anslutning, och databasen bryter en transaktion som har vilat i 200 ms. Lagret svarar efter 400.
  const studio = db.som('studio', { max: 1 });
  const granser: Tidsgranser = { satsMs: 5_000, lasMs: 3_000, vilaMs: 200 };
  let laser = Promise.withResolvers<void>();
  let klar = false;
  const { lager, laggUpp } = pahittatLager(async () => {
    laser.resolve();
    await vanta(400);
    klar = true;
  });
  const uppladdad = async (): Promise<string> => {
    const { id, path } = await bestall(studio, 'bild', NU, {}, granser);
    laggUpp(path, 'bild');
    return id;
  };

  const id = await uppladdad();
  const uppladdning = slutanrop(studio, lager, id, NU, { granser });
  await Promise.race([laser.promise, uppladdning]);
  assert.deepEqual((await studio.query('SELECT 1 AS n')).rows, [{ n: 1 }]);
  assert.equal(klar, false, 'den andra frågan fick anslutningen medan filen lästes');
  assert.equal((await uppladdning).id, id);
  assert.equal(await antalFiler(db.admin), fore + 1);

  // Samma sak med läsningen inne i transaktionen: databasen bryter den, och inget registreras. Det är skälet till stegen.
  laser = Promise.withResolvers<void>();
  const tillstandId = await uppladdad();
  await assert.rejects(
    transaktion(
      studio,
      async (tx) => {
        const rad = await lasTillstand(tx, { tillstandId, skapadAv: SKAPARE, nu: NU });
        const prov = await provaUppladdning(lager, rad);
        return slutforUppladdning(tx, { tillstandId, skapadAv: SKAPARE, prov, nu: NU });
      },
      { granser },
    ),
  );
  assert.equal(await antalFiler(db.admin), fore + 1);
});

test('sista tillståndet räknar också använda och utgångna, och en rad utan nyckel', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const { lager, laggUpp } = pahittatLager();
  const gallerTill = efter(NU, 15 * MINUT);
  assert.equal(await sistaTillstand(studio, 'bakgrunder/okand.webp'), null);

  const anvant = await bestall(studio, 'bild', NU);
  laggUpp(anvant.path, 'bild');
  await slutanrop(studio, lager, anvant.id, NU);
  assert.deepEqual(await sistaTillstand(studio, anvant.path), gallerTill);

  // Provets klocka står på 2030. Ett tillstånd som gick ut i går, också mot databasens klocka, räknas lika mycket.
  const igar = new Date(Date.now() - 24 * 60 * MINUT);
  const utganget = await bestall(studio, 'bild', igar);
  assert.deepEqual(await sistaTillstand(studio, utganget.path), efter(igar, 15 * MINUT));

  // Leverantören svarar inte, eller ger en tom nyckel. Raden är redan sparad, och felet bär ingen text därifrån.
  const text = 'svar från https://leverantor.invalid/hemlig-sokvag';
  const utanNyckel = await bestall(studio, 'bild', NU);
  for (const utfardare of [async () => Promise.reject(Object.assign(new Error(text), { url: text })), async () => ' ']) {
    await assert.rejects(hamtaNyckel(utfardare, utanNyckel), (fel) => {
      assert.ok(medKod('lagring')(fel));
      assert.ok(!`${(fel as Error).stack}${JSON.stringify(fel)}${String((fel as Error).cause)}`.includes('leverantor.invalid'));
      return true;
    });
  }
  assert.deepEqual(await sistaTillstand(studio, utanNyckel.path), gallerTill);
  assert.equal(await antalTillstand(pool), 3);
});

test('fel slag, typ eller storlek får inget tillstånd', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const fall: Record<string, readonly [FilFelKod, Parameters<typeof bestall>[3]]> = {
    SVG: ['fel_typ', { contentType: 'image/svg+xml' }],
    rigg: ['ogiltigt', { slag: 'rigg', contentType: 'application/json' }],
    'ett okänt slag': ['ogiltigt', { slag: 'okant' as 'bord' }],
    'personer utan person': ['ogiltigt', { slag: 'personer' }],
    'noll byte': ['felformad', { bytes: 0 }],
    'en halv byte': ['felformad', { bytes: 1.5 }],
    'över 1 GiB': ['for_stor', { bytes: STORSTA_FIL + 1 }],
    'fel avtryck': ['felformad', { sha256: avtryck('bild').toUpperCase() }],
    'fel person': ['felformad', { personId: 'person-1' }],
    'fel konto': ['felformad', { skapadAv: 'konto-1' }],
  };
  for (const [vad, [kod, andrat]] of Object.entries(fall)) {
    await assert.rejects(bestall(studio, 'bild', NU, andrat), medKod(kod), vad);
  }
  assert.equal(await antalTillstand(pool), 0);
  // Precis 1 GiB går.
  assert.equal((await bestall(studio, 'bild', NU, { bytes: STORSTA_FIL })).bytes, STORSTA_FIL);
});

test('bara studion beställer och avslutar tillstånd, och ingen ändrar eller stryker dem', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInUnderlag(db.admin);
  const { lager, laggUpp } = pahittatLager();
  const rad = await bestall(db.som('studio'), 'bild', NU);
  laggUpp(rad.path, 'bild');
  const begaran = { tillstandId: rad.id, skapadAv: SKAPARE, nu: NU };
  const prov = await provaUppladdning(lager, rad);

  for (const roll of ['webb', 'spelserver', 'lasning', 'dealerworker'] satisfies Roll[]) {
    const pool = db.som(roll);
    if (roll === 'dealerworker') assert.deepEqual(await lasTillstand(pool, begaran), rad);
    else {
      await assert.rejects(lasTillstand(pool, begaran), NEKAD, roll);
      await assert.rejects(sistaTillstand(pool, rad.path), NEKAD, roll);
    }
    await assert.rejects(bestall(pool, 'bild', NU), NEKAD, roll);
    await assert.rejects(slutfor(pool, rad.id, prov, NU), NEKAD, roll);
    await assert.rejects(pool.query('UPDATE studio.upload_permits SET finished_at = now()'), NEKAD, roll);
    await assert.rejects(pool.query('DELETE FROM studio.upload_permits'), NEKAD, roll);
  }

  const studio = db.som('studio');
  for (const sats of [
    `UPDATE studio.upload_permits SET path = 'bakgrunder/annan.webp'`,
    "UPDATE studio.upload_permits SET expires_at = expires_at + interval '1 day'",
    'UPDATE studio.upload_permits SET created_by = id',
    'DELETE FROM studio.upload_permits',
  ]) {
    await assert.rejects(studio.query(sats), NEKAD, sats);
  }
  assert.equal((await slutfor(studio, rad.id, prov, NU)).id, rad.id);
});

test('databasen nekar själv ett tillstånd med främmande sökväg, utan person eller som slutar före sin start', async (t) => {
  const { pool } = await medUnderlag(t);
  const [id, annat, sha256] = [nyttId(951), nyttId(952), avtryck('bild')];
  const laggIn = (andrat: Record<string, unknown> = {}): Promise<unknown> => {
    const kind = andrat.kind ?? 'bakgrunder';
    const rad = {
      id, kind, path: `${String(kind)}/${id}/${sha256}.webp`, person_id: null, sha256, bytes: 4, content_type: 'image/webp',
      created_by: SKAPARE, created_at: NU, expires_at: efter(NU, MINUT), ...andrat,
    };
    const kolumner = Object.keys(rad);
    return pool.query(
      `INSERT INTO studio.upload_permits (${kolumner.join(', ')}) VALUES (${kolumner.map((_, nr) => `$${nr + 1}`).join(', ')})`,
      Object.values(rad),
    );
  };
  for (const [vad, regel, andrat] of [
    ['ett annat slag', 'path_is_own', { path: `bord/${id}/${sha256}.webp` }],
    ['en annan fils id', 'path_is_own', { path: `bakgrunder/${annat}/${sha256}.webp` }],
    ['ett annat avtryck', 'path_is_own', { path: `bakgrunder/${id}/${avtryck('annan')}.webp` }],
    ['personer utan person', 'person_named', { kind: 'personer' }],
    ['slutar före sin start', 'expires_later', { expires_at: efter(NU, -MINUT) }],
    ['slutar när det börjar', 'expires_later', { expires_at: NU }],
    ['rigg', 'kind_check', { kind: 'rigg' }],
    ['noll byte', 'bytes_check', { bytes: 0 }],
    ['över 1 GiB', 'bytes_check', { bytes: STORSTA_FIL + 1 }],
  ] as const) {
    await assert.rejects(laggIn(andrat), { code: '23514', constraint: `upload_permits_${regel}` }, vad);
  }
  assert.equal(await antalTillstand(pool), 0);
  await laggIn();
  await laggIn({ id: annat, kind: 'personer', person_id: PERSON, path: `personer/${annat}/${sha256}.webp`, bytes: STORSTA_FIL });
});
