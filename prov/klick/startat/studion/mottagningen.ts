// Studions rutter för en egen docka, knytningen till en person och beviset för personens ja, till uppladdningen.test.ts: samma
// databas, fillager och inloggningar. Inga egna prov. Personerna är påhittade, och bilderna är färgfält som görs här.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mock } from 'node:test';
import { setTimeout as vila } from 'node:timers/promises';
import { crc32, deflateSync } from 'node:zlib';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { begarRadering, type Slag } from '@scout/grund-filer';
import type { Rutt } from '@scout/grund-konton';
import { lasBildjobb, skapaDealer, sparaDockversion } from '@scout/innehall-dockor/lagring';
import { lamnaSamtycke } from '@scout/innehall-personer/lagring';
import { SAMTYCKESTEXT, UTKAST } from '@scout/innehall-personer/samtyckestext';

type Vem = 'scout' | 'utvecklare' | 'chef' | 'a1' | 'aAdmin' | 'bLasare' | null;
type Utfall = [number, unknown];
type Person = { id: string; namn: string };
/** Det som uppladdningen.test.ts har öppet. */
export type Studion = {
  rutter: Record<'DOCKOR' | 'KNYT' | 'TILLSTAND' | 'KLAR' | 'TAGNINGAR', Rutt>;
  admin: Databaspool;
  studions: Databaspool;
  /** Kontot bakom scout. */
  kontoId: string;
  anropa(rutt: Rutt, metod: string, vag: string, delar: Record<string, string>, vem: Vem, kropp?: unknown): Promise<Response>;
  svarade(svaret: Response): Promise<Utfall>;
  heltSvar(svaret: Response): Promise<{ status: number; huvuden: unknown; kropp: string }>;
  sparat(): Promise<unknown>;
  medOppenGrind<T>(gor: () => Promise<T>): Promise<T>;
  nyPerson(ja?: 'med bevis' | 'inget'): Promise<Person>;
  radera(person: Person): Promise<void>;
  registrera(slag: Slag, personId: string | null, store?: 'blob' | 'public'): Promise<string>;
  skicka(tillstand: { adress: string; huvuden: Record<string, string> }, innehall: Buffer): Promise<number>;
  journalen(id: string, slag: 'person' | 'dealer'): Promise<unknown[]>;
};

const NEKAD: Utfall = [403, 'nekad'];
const SAKNAS: Utfall = [404, 'saknas'];
const INAKTUELL: Utfall = [409, 'inaktuell'];
const OGILTIGT: Utfall = [422, 'ogiltigt'];
const TEXTEN = { bevis: { textversion: SAMTYCKESTEXT.version } };

let antal = 0;
const fragan = (fil: string, andrat: object = {}) =>
  ({ id: randomUUID(), namn: `Provdocka ${++antal}`, fil, person: null as string | null, bilder: [] as string[], handprofil: null as string | null, ...andrat });
const taEmot = (s: Studion, vem: Vem, kropp: unknown): Promise<Response> => s.anropa(s.rutter.DOCKOR, 'POST', 'dockor', {}, vem, kropp);
const knyt = (s: Studion, vem: Vem, id: string, kropp: unknown): Promise<Response> =>
  s.anropa(s.rutter.KNYT, 'POST', `dealrar/${id}/person`, { id }, vem, kropp);
/** Jobbets id, ur ett svar som bara bär id:n. */
async function jobbet(s: Studion, svaret: Response, dealer: string): Promise<string> {
  const [status, kropp] = await s.svarade(svaret);
  assert.equal(status, 200, JSON.stringify(kropp));
  const { jobb } = kropp as { jobb: { id: string } };
  assert.deepEqual(kropp, { dealer: { id: dealer }, jobb: { id: jobb.id } });
  return jobb.id;
}
const jobben = async (s: Studion, id: string): Promise<unknown[]> => (await s.admin.query(
  'SELECT kind, target_key AS mal, payload, person_id AS person, status FROM studio.jobs WHERE strpos(target_key, $1) > 0 ORDER BY created_at, kind, target_key', [id])).rows;
/** Som dealerworkern: jobbet slutar med svaret i sitt sista framsteg. */
const avsluta = (s: Studion, id: string, lage: 'succeeded' | 'failed', steg: string | null): Promise<unknown> =>
  s.admin.query('UPDATE studio.jobs SET status = $2, progress = $3, finished_at = now() WHERE id = $1', [id, lage, steg === null ? null : { steg, tal: {} }]);

/** En docka eller en filmdealer som redan är inne. Dockans version pekar på en egen fil, som svaret ger. */
async function nyDealer(s: Studion, slag: 'docka' | 'film', version = slag === 'docka'): Promise<{ id: string; kalla: string }> {
  const [id, kalla] = [randomUUID(), await s.registrera('dockor', null)];
  await transaktion(s.studions, (tx) => skapaDealer(tx, { id, namn: `Provdealer inne ${++antal}`, slag, person: null, agare: 'scout' }));
  if (!version) return { id, kalla };
  const { rows: [rigg] } = await s.admin.query<{ id: string }>('SELECT id FROM studio.rigs LIMIT 1');
  const [dator, telefon] = [await s.registrera('dockor', null), await s.registrera('dockor', null)];
  await transaktion(s.studions, (tx) => sparaDockversion(tx, {
    dealerId: id, version: 1, riggId: rigg!.id, kalla, dator, telefon, kallhojdMm: 1750,
    rad: { hand_profile: 'man', hand_profile_version: 1, scene_height_mm: 1700, footrest_mm: 0, profile_revision: 1, code_version: 'prov-1' },
  }));
  return { id, kalla };
}

/** En PNG i en enda färg, ny varje gång. */
function fargfalt(): Buffer {
  const del = (typ: string, data: Buffer): Buffer => {
    const kropp = Buffer.concat([Buffer.from(typ, 'latin1'), data]);
    const [langd, summa] = [Buffer.alloc(4), Buffer.alloc(4)];
    langd.writeUInt32BE(data.length);
    summa.writeUInt32BE(crc32(kropp));
    return Buffer.concat([langd, kropp, summa]);
  };
  const SIDA = 8;
  const huvud = Buffer.alloc(13);
  huvud.writeUInt32BE(SIDA, 0);
  huvud.writeUInt32BE(SIDA, 4);
  huvud.set([8, 2], 8);
  const rad = Buffer.concat([Buffer.alloc(1), Buffer.alloc(SIDA * 3, ++antal)]);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), del('IHDR', huvud), del('IDAT', deflateSync(Buffer.concat(Array<Buffer>(SIDA).fill(rad)))), del('IEND', Buffer.alloc(0)),
  ]);
}

const begarPlats = async (s: Studion, slag: string, person: string | null, innehall: Buffer, typ: string): Promise<Utfall> => s.svarade(await s.anropa(
  s.rutter.TILLSTAND, 'POST', 'filer/tillstand', {}, 'scout', { slag, person, sha256: createHash('sha256').update(innehall).digest('hex'), bytes: innehall.length, typ }));
/** Filen ligger uppe, och slutanropet återstår. */
async function uppe(s: Studion, slag: string, person: string | null, { innehall = fargfalt(), typ = 'image/png' } = {}): Promise<string> {
  const [status, svaret] = await begarPlats(s, slag, person, innehall, typ);
  assert.equal(status, 200, `${slag}: ${JSON.stringify(svaret)}`);
  const tillstand = svaret as { id: string; adress: string; huvuden: Record<string, string> };
  assert.equal(await s.skicka(tillstand, innehall), 201);
  return tillstand.id;
}
const slut = async (s: Studion, id: string, kropp: object = {}, vem: Vem = 'scout'): Promise<Utfall> =>
  s.svarade(await s.anropa(s.rutter.KLAR, 'POST', `filer/${id}/klar`, { tillstand: id }, vem, kropp));
const samtycken = async (s: Studion, person: string): Promise<unknown[]> => (await s.admin.query(
  'SELECT text_version AS text, how AS satt, document_asset_id AS fil, recorded_by AS vem FROM studio.person_consents WHERE person_id = $1 ORDER BY given_at', [person])).rows;

/** Varje konto utan rätten får samma nej, vad som än står i frågan, och inget ändras. */
export async function provaKontona(s: Studion): Promise<void> {
  const [person, fil, inne] = [await s.nyPerson(), await s.registrera('dockor', null), await nyDealer(s, 'docka')];
  const ny = fragan(fil);
  const fall: [Vem, Utfall][] = [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bLasare', [401, 'ej_inloggad']], ['chef', NEKAD],
  ];
  const fore = await s.sparat();
  for (const [vem, nej] of fall) {
    const svaret = await taEmot(s, vem, ny);
    assert.deepEqual(await s.svarade(svaret.clone()), nej, `${vem}`);
    const nejet = await s.heltSvar(svaret);
    for (const kropp of [{ ...ny, id: inne.id }, { ...ny, fil: randomUUID() }, { ...ny, person: person.id }, {}]) {
      assert.deepEqual(await s.heltSvar(await taEmot(s, vem, kropp)), nejet, `${vem} docka`);
    }
    for (const id of [inne.id, randomUUID(), 'inget-id']) {
      for (const kropp of [{ person: person.id }, { person: randomUUID() }, {}]) assert.deepEqual(await s.heltSvar(await knyt(s, vem, id, kropp)), nejet, `${vem} knyt`);
    }
  }
  // En trasig kropp från den som har rätten.
  for (const fel of [{}, { ...ny, kontoId: s.kontoId }, { ...ny, handprofil: 'stor' }, { ...ny, bilder: [randomUUID()] }, { ...ny, namn: ' ' }]) {
    assert.deepEqual(await s.svarade(await taEmot(s, 'utvecklare', fel)), OGILTIGT, JSON.stringify(fel));
  }
  for (const fel of [{}, { person: null }, { person: person.id, namn: person.namn }]) assert.deepEqual(await s.svarade(await knyt(s, 'utvecklare', inne.id, fel)), OGILTIGT);
  assert.deepEqual(await s.sparat(), fore);
  // Samma frågor från den som har rätten. Annars hade nejen ovan kunnat bero på något annat.
  await jobbet(s, await taEmot(s, 'utvecklare', ny), ny.id);
  await s.medOppenGrind(async () => assert.deepEqual(await s.svarade(await knyt(s, 'utvecklare', inne.id, { person: person.id })), [200, { dealer: { id: inne.id } }]));
}

/** Varje fil som inte är den rätta ger exakt samma svar som ett okänt id. */
export async function provaFilerna(s: Studion): Promise<void> {
  const [person, granne] = [await s.nyPerson(), await s.nyPerson()];
  const [underlag, bortbegard] = [await s.registrera('dockor', null), await s.registrera('dockor', null)];
  await s.admin.query("INSERT INTO studio.person_inputs (person_id, kind, asset_id) VALUES ($1, 'scan', $2)", [granne.id, underlag]);
  await transaktion(s.studions, (tx) => begarRadering(tx, { ids: [bortbegard] }));
  const annanDealer = fragan(await s.registrera('dockor', null));
  await jobbet(s, await taEmot(s, 'scout', annanDealer), annanDealer.id);
  const [neutral, personens, grannens, film] = [
    await s.registrera('dockor', null), await s.registrera('dockor', person.id), await s.registrera('dockor', granne.id), await s.registrera('filmklipp', null),
  ];
  const [dokument, annans] = [await s.registrera('personer', person.id), await s.medOppenGrind(async () => {
    const id = await uppe(s, 'personer', granne.id);
    assert.equal((await slut(s, id))[0], 200);
    return id;
  })];
  const utan: Record<string, string> = {
    'en annan dealers fil': annanDealer.fil, 'en annan dealers version': (await nyDealer(s, 'docka')).kalla, 'fel slag': film, 'publik': await s.registrera('dockor', null, 'public'), 'begärd bort': bortbegard,
    'en persons fil': personens, 'omärkt i någons underlag': underlag, 'ett dokument': dokument,
  };
  const med = (fil: string, ...bilder: string[]) => ({ fil, person: person.id, bilder });
  const medPerson: Record<string, ReturnType<typeof med>> = {
    'utan märke': med(neutral), 'grannens docka': med(grannens), 'okänd bild': med(personens, randomUUID()), 'grannens bild': med(personens, annans),
    'ett dokument som bild': med(personens, dokument), 'en docka som bild': med(personens, neutral),
  };
  const fore = await s.sparat();
  const okant = await s.heltSvar(await taEmot(s, 'scout', fragan(randomUUID())));
  assert.equal(okant.status, 404);
  for (const [vad, fil] of Object.entries(utan)) assert.deepEqual(await s.heltSvar(await taEmot(s, 'scout', fragan(fil))), okant, vad);
  await s.medOppenGrind(async () => {
    for (const [vad, val] of Object.entries(medPerson)) assert.deepEqual(await s.heltSvar(await taEmot(s, 'scout', fragan(neutral, val))), okant, vad);
    assert.deepEqual(await s.heltSvar(await taEmot(s, 'scout', fragan(neutral, { person: randomUUID() }))), okant, 'okänd person');
  });
  assert.deepEqual(await s.sparat(), fore);
  // Den neutrala filen går. Annars hade nejen ovan kunnat bero på något annat.
  const ny = fragan(neutral);
  await jobbet(s, await taEmot(s, 'scout', ny), ny.id);
}

/** Anslutningarna som står i kö på ett lås. Filens lås är klass 9, och den som har ett och väntar på raden är den första av två. */
const IKO = 'SELECT DISTINCT l.pid FROM pg_locks l JOIN pg_stat_activity a USING (pid) WHERE NOT l.granted AND a.datname = current_database()';
const FORST = `SELECT DISTINCT l.pid FROM pg_locks l WHERE l.locktype = 'advisory' AND l.classid = 9 AND l.granted AND l.pid IN (${IKO})`;

/**
 * Håller filens rad medan trycken görs, tills så många står i kö. Då har vart och ett läst det som det läser utan att vänta, och
 * de möts alltid på samma ställe. Trycken ges tillbaka i en lista: en sådan väntar ingen in medan raden hålls.
 */
async function medRaden<T>(s: Studion, fil: string, las: 'SHARE' | 'UPDATE', under: (iKo: (antal: number) => Promise<void>) => Promise<T>): Promise<T> {
  const haller = await s.admin.connect();
  try {
    await haller.query('BEGIN');
    await haller.query(`SELECT FROM studio.assets WHERE id = $1 FOR ${las}`, [fil]);
    return await under(async (antal) => {
      for (const slut = Date.now() + 2_500; ; await vila(10)) {
        const { length } = (await s.admin.query(IKO)).rows;
        if (length === antal) return;
        assert.ok(Date.now() < slut, `${length} i kö, inte ${antal}`);
      }
    });
  } finally {
    await haller.query('ROLLBACK');
    haller.release();
  }
}

/** Samma fil till två dealrar på samma gång: bara den ena tas emot, hur trycken än möts. Filens lås stänger aldrig in någon annan. */
export async function provaSammaFil(s: Studion): Promise<void> {
  const person = await s.nyPerson();
  const okant = await s.heltSvar(await taEmot(s, 'scout', fragan(randomUUID())));
  const filens = async (fil: string): Promise<unknown[]> => (await s.admin.query(
    "SELECT target_key AS mal FROM studio.jobs WHERE kind = 'ta-emot-docka' AND split_part(target_key, '/', 4) = $1", [fil])).rows;
  const inne = async (...alla: { id: string }[]): Promise<unknown[]> =>
    (await s.admin.query('SELECT id FROM studio.dealers WHERE id = ANY ($1::uuid[])', [alla.map(({ id }) => id)])).rows;
  /** Trycken är gjorda, och alla väntar på raden eller på varandra. */
  const samtidigt = async (fil: string, tryck: readonly object[], under = async (_pa: readonly Promise<Response>[]): Promise<void> => {}): Promise<Response[]> => {
    const [pa] = await medRaden(s, fil, 'UPDATE', async (iKo) => {
      const gjorda = tryck.map((en) => taEmot(s, 'scout', en));
      await iKo(tryck.length);
      await under(gjorda);
      return [gjorda];
    });
    return Promise.all(pa!);
  };
  const baraEn = async (fil: string, tryck: readonly { id: string }[], svaren: readonly Response[]): Promise<void> => {
    const vann = tryck[svaren.findIndex(({ status }) => status === 200)]!;
    assert.deepEqual(await filens(fil), [{ mal: `dealer/${vann.id}/fil/${fil}` }]);
    assert.deepEqual(await inne(...tryck), [{ id: vann.id }]);
  };
  const tva = (fil: string, vems: string | null = null) => [fragan(fil, { person: vems }), fragan(fil, { person: vems })] as const;

  await s.medOppenGrind(async () => {
    for (const vems of [null, person.id]) {
      const fil = await s.registrera('dockor', vems);
      const tryck = tva(fil, vems);
      const svaren = await samtidigt(fil, tryck);
      assert.deepEqual(svaren.map(({ status }) => status).sort(), [200, 404], 'bara det ena tas emot');
      assert.deepEqual(await s.heltSvar(svaren.find(({ status }) => status === 404)!.clone()), okant);
      await baraEn(fil, tryck, svaren);
    }
  });

  // Samma dealer och samma fil: ett jobb och samma svar. En annan fil går igenom medan de väntar.
  const [fil, annan] = [await s.registrera('dockor', null), await s.registrera('dockor', null)];
  const ny = fragan(fil);
  const lika = await samtidigt(fil, [ny, ny], async () => {
    const bredvid = fragan(annan);
    await jobbet(s, await taEmot(s, 'scout', bredvid), bredvid.id);
    assert.deepEqual(await filens(fil), [], 'de två väntar än');
  });
  const [forsta, andra] = [await jobbet(s, lika[0]!, ny.id), await jobbet(s, lika[1]!, ny.id)];
  assert.equal(andra, forsta);
  await baraEn(fil, [ny], lika);

  // Den första avbryts medan den har filens lås. Då går den andra igenom.
  const avbruten = await s.registrera('dockor', null);
  const tryck = tva(avbruten);
  // Felet loggas med databasens kod. Här är det med flit.
  const loggen = mock.method(console, 'error', () => {});
  const svaren = await samtidigt(avbruten, tryck, async (pa) => {
    const { rows } = await s.admin.query<{ pid: number }>(FORST);
    assert.equal(rows.length, 1);
    await s.studions.query('SELECT pg_cancel_backend($1)', [rows[0]!.pid]);
    assert.ok((await Promise.race(pa)).status >= 500);
  });
  loggen.mock.restore();
  assert.equal(svaren.filter(({ status }) => status === 200).length, 1);
  await baraEn(avbruten, tryck, svaren);

  // Knytningen av dealern som har filen tar filens lås och sedan raden. Togs de här i en annan ordning hade de två stängt in varandra.
  const { id, kalla } = await nyDealer(s, 'docka');
  const [[knuten, nekad]] = await s.medOppenGrind(() => medRaden(s, kalla, 'SHARE', async (iKo) => {
    const knytning = knyt(s, 'scout', id, { person: person.id });
    await iKo(1);
    const pa = [knytning, taEmot(s, 'scout', fragan(kalla))] as const;
    await iKo(2);
    return [pa];
  }));
  assert.deepEqual(await s.svarade(await knuten), [200, { dealer: { id } }]);
  assert.deepEqual(await s.heltSvar(await nekad), okant);
}

/** Dubbla tryck och omförsök ger en dealer och ett jobb. Ett nytt jobb görs bara när det förra inte gick, eller när en storlek är vald. */
export async function provaTrycken(s: Studion): Promise<void> {
  const ny = { ...fragan(await s.registrera('dockor', null)), namn: 'Provdocka Dolsk' };
  const svaren: Response[] = [];
  const tryck = async (andrat: object = {}): Promise<string> => {
    const svaret = await taEmot(s, 'scout', { ...ny, ...andrat });
    svaren.push(svaret.clone());
    return jobbet(s, svaret, ny.id);
  };
  const [forsta, andra] = await Promise.all([tryck({ namn: ` ${ny.namn} ` }), tryck()]);
  assert.equal(andra, forsta);
  const jobb = { kind: 'ta-emot-docka', mal: `dealer/${ny.id}/fil/${ny.fil}`, payload: { handprofil: null }, person: null, status: 'queued' };
  assert.deepEqual(await jobben(s, ny.id), [jobb]);
  const filen = { filId: ny.fil, avtryck: (await s.admin.query<{ sha256: string }>('SELECT sha256 FROM studio.assets WHERE id = $1', [ny.fil])).rows[0]!.sha256, filslag: 'docka' };
  const rad = { bolag: null, vem: s.kontoId };
  const raderna = [
    { ...rad, action: 'dealer.received', detalj: { ...filen, personId: null, jobbId: forsta } }, { ...rad, action: 'dealer.person_denied', detalj: filen },
  ];
  assert.deepEqual(await s.journalen(ny.id, 'dealer'), raderna);
  const ettTryck = await s.sparat();
  assert.equal(await tryck(), forsta);
  assert.deepEqual(await s.sparat(), ettTryck);

  await avsluta(s, forsta, 'failed', 'olaslig');
  const nasta = await tryck();
  assert.notEqual(nasta, forsta, 'ett jobb som inte gick görs om');
  await avsluta(s, nasta, 'succeeded', 'handstorlek');
  assert.equal(await tryck(), nasta, 'samma fråga får samma svar');
  const valt = await tryck({ handprofil: 'kvinna' });
  assert.notEqual(valt, nasta);
  assert.equal(await tryck({ handprofil: 'kvinna' }), valt);
  // Ett sent omförsök av den första frågan får jobbet som pågår, inte ett till.
  assert.equal(await tryck(), valt);
  await avsluta(s, valt, 'succeeded', null);
  const igen = await tryck();
  assert.notEqual(igen, valt, 'ett svar som aldrig kom fram görs om');
  await avsluta(s, igen, 'succeeded', 'klar');
  for (const handprofil of ['kvinna', null]) assert.equal(await tryck({ handprofil }), igen, 'klart är klart');
  const klart = { ...jobb, status: 'succeeded' };
  assert.deepEqual(await jobben(s, ny.id), [{ ...jobb, status: 'failed' }, klart, { ...klart, payload: { handprofil: 'kvinna' } }, klart]);
  assert.deepEqual(await s.journalen(ny.id, 'dealer'), raderna, 'en gång per dealer');

  // Svaret på frågan om en person syns byts aldrig den här vägen, och en filmdealers id är upptaget.
  const [person, filmdealer] = [await s.nyPerson(), await nyDealer(s, 'film')];
  const medPerson = { person: person.id, fil: await s.registrera('dockor', person.id) };
  const fore = await s.sparat();
  await s.medOppenGrind(async () => assert.deepEqual(await s.svarade(await taEmot(s, 'scout', { ...ny, ...medPerson })), INAKTUELL));
  assert.deepEqual(await s.svarade(await taEmot(s, 'scout', { ...ny, id: filmdealer.id })), INAKTUELL);
  assert.deepEqual(await s.sparat(), fore);
  svaren.push(await taEmot(s, 'scout', { ...ny, id: randomUUID(), fil: randomUUID() }));
  for (const svaret of svaren) assert.doesNotMatch(JSON.stringify(await s.heltSvar(svaret)), /Dolsk/);
  for (const tabell of ['identity.journal', 'studio.jobs']) assert.deepEqual((await s.admin.query(`SELECT FROM ${tabell} t WHERE t::text LIKE '%Dolsk%'`)).rows, [], tabell);
}

/** Grinden är stängd som i molnet. Nejet är detsamma vare sig personen, dealern eller filen finns. */
export async function provaStangdGrind(s: Studion): Promise<void> {
  const person = await s.nyPerson();
  const [docka, bild, inne] = [await s.registrera('dockor', person.id), await s.registrera('personer', person.id), await nyDealer(s, 'docka')];
  const beviset = await s.medOppenGrind(() => uppe(s, 'bevis', person.id));
  const fore = await s.sparat();
  for (const vems of [person.id, randomUUID()]) {
    for (const bilder of [[], [bild]]) assert.deepEqual(await s.svarade(await taEmot(s, 'scout', fragan(docka, { person: vems, bilder }))), NEKAD);
    for (const id of [inne.id, randomUUID(), 'inget-id']) assert.deepEqual(await s.svarade(await knyt(s, 'scout', id, { person: vems })), NEKAD);
    for (const slag of ['bevis', 'personer']) assert.deepEqual(await begarPlats(s, slag, vems, fargfalt(), 'image/png'), NEKAD, slag);
  }
  for (const id of [beviset, randomUUID()]) assert.deepEqual(await slut(s, id, TEXTEN), NEKAD, 'beviset som redan är uppe');
  assert.deepEqual(await s.sparat(), fore);
}

/** Beviset och ja:et sparas i samma steg, en gång. */
export async function provaBeviset(s: Studion): Promise<void> {
  const [person, raderas] = [await s.nyPerson('inget'), await s.nyPerson('inget')];
  await s.medOppenGrind(async () => {
    const [id, sent] = [await uppe(s, 'bevis', person.id), await uppe(s, 'bevis', raderas.id)];
    await s.radera(raderas);
    const fore = await s.sparat();
    // Utan bevis i slutanropet gäller den vanliga regeln, så slaget öppnar ingen annan väg in för en fil.
    assert.deepEqual(await slut(s, id), [409, 'samtycke_saknas']);
    for (const textversion of ['text-1', `${SAMTYCKESTEXT.version}.1`]) assert.deepEqual(await slut(s, id, { bevis: { textversion } }), INAKTUELL);
    for (const fel of [{ bevis: {} }, { bevis: null }, { bevis: { ...TEXTEN.bevis, person: person.id } }, { ...TEXTEN, person: person.id }]) assert.deepEqual(await slut(s, id, fel), OGILTIGT);
    assert.deepEqual(await slut(s, id, TEXTEN, 'utvecklare'), SAKNAS, 'någon annans tillstånd');
    assert.equal((await slut(s, sent, TEXTEN))[0], 422, 'personen raderas');
    for (const [vems, nej] of [[raderas.id, [409, 'person_raderas']], [randomUUID(), SAKNAS]] as const) assert.deepEqual(await begarPlats(s, 'bevis', vems, fargfalt(), 'image/png'), nej);
    assert.deepEqual(await s.sparat(), fore);

    const [ett, tva] = await Promise.all([slut(s, id, TEXTEN), slut(s, id, TEXTEN)]);
    assert.equal(ett[0], 200);
    assert.deepEqual(tva, ett);
    const { rows } = await s.admin.query('SELECT kind AS slag, person_id AS person, store FROM studio.assets WHERE id = $1', [id]);
    assert.deepEqual(rows, [{ slag: 'personer', person: person.id, store: 'blob' }]);
    assert.deepEqual(await samtycken(s, person.id), [{ text: SAMTYCKESTEXT.version, satt: 'papper', fil: id, vem: s.kontoId }]);
    const { rows: [ja] } = await s.admin.query<{ id: string }>('SELECT id FROM studio.person_consents WHERE person_id = $1', [person.id]);
    assert.deepEqual(await s.journalen(person.id, 'person'), [{ action: 'person.consented', bolag: null, vem: s.kontoId, detalj: { samtyckeId: ja!.id } }]);
    const ettJa = await s.sparat();
    assert.deepEqual(await slut(s, id, TEXTEN), ett);
    assert.deepEqual(await s.sparat(), ettJa);

    // Ett ja till ett utkast räknas inte, inte heller med bevis.
    if (SAMTYCKESTEXT.version.startsWith(UTKAST)) assert.deepEqual(await begarPlats(s, 'personer', person.id, fargfalt(), 'image/png'), [409, 'samtycke_saknas']);
    assert.deepEqual(await s.sparat(), ettJa);
  });
  const med = await s.nyPerson();
  await s.medOppenGrind(async () => {
    // Filen är redan inne utan ja:et. Samma slutanrop med beviset sparar det då.
    const inne = await uppe(s, 'bevis', med.id);
    for (const [kropp, antalJa] of [[{}, 1], [TEXTEN, 2], [{}, 2]] as const) {
      assert.equal((await slut(s, inne, kropp))[0], 200);
      assert.equal((await samtycken(s, med.id)).length, antalJa);
    }
    // En fil som inte är någons, och en docka, blir aldrig ett bevis.
    const glb = { innehall: Buffer.from(`påhittad docka ${++antal}`), typ: 'model/gltf-binary' };
    for (const vems of [null, med.id]) {
      const docka = await uppe(s, 'dockor', vems, glb);
      const fore = await s.sparat();
      assert.deepEqual(await slut(s, docka, TEXTEN), SAKNAS);
      assert.deepEqual(await s.sparat(), fore);
    }
  });
}

/** Med grinden öppen i provets egen process: bevis, ja, bilder och docka hela vägen in. */
export async function provaHelaVagen(s: Studion): Promise<void> {
  const person = { ...(await s.nyPerson('inget')), namn: 'Provperson A' };
  await s.admin.query('UPDATE studio.persons SET label = $2 WHERE id = $1', [person.id, person.namn]);
  const ny = { ...fragan(''), namn: 'Provdocka A', person: person.id as string | null };
  await s.medOppenGrind(async () => {
    const beviset = await uppe(s, 'bevis', person.id);
    assert.equal((await slut(s, beviset, TEXTEN))[0], 200);
    // Texten är ett utkast än. Ja:et till en godkänd version lämnas därför förbi rutten, med samma bevis.
    await transaktion(s.studions, (tx) => lamnaSamtycke(tx, {
      personId: person.id, samtycke: 'bygga-och-visa', textversion: 'text-1', satt: 'papper', bevisFilId: beviset, kontoId: s.kontoId, nu: new Date(Date.now() - 1000),
    }));
    for (let nr = 0; nr < 3; nr++) ny.bilder.push(await uppe(s, 'personer', person.id));
    ny.fil = await uppe(s, 'dockor', person.id, { innehall: Buffer.from(`påhittad docka ${++antal}`), typ: 'model/gltf-binary' });
    for (const id of [...ny.bilder, ny.fil]) assert.equal((await slut(s, id))[0], 200);

    const id = await jobbet(s, await taEmot(s, 'scout', ny), ny.id);
    const gemensamt = { person: person.id, status: 'queued' };
    assert.deepEqual(await jobben(s, ny.id), [{ kind: 'ta-emot-docka', mal: `dealer/${ny.id}/fil/${ny.fil}`, payload: { handprofil: null }, ...gemensamt }]);
    const tvatten = (await jobben(s, `person/${person.id}/fil/`)) as { mal: string }[];
    assert.deepEqual(tvatten, ny.bilder.toSorted().map((bild) => ({ kind: 'tvatta-bild', mal: `person/${person.id}/fil/${bild}`, payload: { dealer: ny.id }, ...gemensamt })));
    assert.deepEqual((await lasBildjobb(s.studions, ny.id)).map(({ fil }) => fil), ny.bilder.toSorted(), 'steg 2 hittar bilderna genom dockan');
    assert.deepEqual(await lasBildjobb(s.studions, randomUUID()), []);
    assert.deepEqual((await s.admin.query('SELECT kind, status, person_id AS person FROM studio.dealers WHERE id = $1', [ny.id])).rows, [{ kind: 'docka', status: 'draft', person: person.id }]);
    const [rad, ...fler] = (await s.journalen(ny.id, 'dealer')) as { action: string; detalj: { personId: string; jobbId: string } }[];
    assert.deepEqual([rad!.action, rad!.detalj.personId, rad!.detalj.jobbId, fler], ['dealer.received', person.id, id, []]);

    const inne = await s.sparat();
    assert.equal(await jobbet(s, await taEmot(s, 'scout', ny), ny.id), id);
    // Ett nej i efterhand öppnar inget: filen och dealern är personens.
    assert.deepEqual(await s.svarade(await taEmot(s, 'scout', { ...ny, person: null, bilder: [] })), INAKTUELL);
    assert.deepEqual(await s.svarade(await taEmot(s, 'scout', { ...ny, id: randomUUID(), person: null, bilder: [] })), SAKNAS);
    assert.deepEqual(await s.sparat(), inne);
  });
  for (const tabell of ['identity.journal', 'studio.jobs']) assert.deepEqual((await s.admin.query(`SELECT FROM ${tabell} t WHERE t::text LIKE '%Provperson A%'`)).rows, [], tabell);
}

/** Som när en film inte duger, eller när läsningen gick fel av något annat. */
const fallFilmen = (s: Studion, jobb: string, fel: 'underlag' | 'lagring'): Promise<unknown> =>
  s.admin.query("UPDATE studio.jobs SET status = 'failed', last_error = $2, finished_at = now() WHERE id = $1", [jobb, fel]);

/** En film till en filmdealer som läses, eller vars läsning gick fel, är inte avgjord. En film som nekades blir personens ändå. */
export async function provaFilmensKnytning(s: Studion): Promise<void> {
  const [person, { id }, fil] = [await s.nyPerson(), await nyDealer(s, 'film'), await s.registrera('filmklipp', null)];
  const koa = async (): Promise<string> => {
    const [status, kropp] = await s.svarade(await s.anropa(s.rutter.TAGNINGAR, 'POST', 'tagningar', {}, 'scout', { dealer: id, fil, kort: true, genererad: false, foljd: [] }));
    assert.equal(status, 200, JSON.stringify(kropp));
    return (kropp as { jobb: string }).jobb;
  };
  const knytning = async (): Promise<Utfall> => s.svarade(await knyt(s, 'scout', id, { person: person.id }));
  const personens = async (): Promise<unknown[]> => (await s.admin.query(
    'SELECT u.kind AS slag FROM studio.person_files f JOIN studio.person_inputs u USING (asset_id, person_id) WHERE f.person_id = $1 AND f.asset_id = $2', [person.id, fil])).rows;
  await s.medOppenGrind(async () => {
    const forsta = await koa();
    const fore = await s.sparat();
    assert.deepEqual(await knytning(), INAKTUELL, 'filmen läses');
    assert.deepEqual(await s.sparat(), fore);
    await fallFilmen(s, forsta, 'lagring');
    assert.deepEqual(await knytning(), INAKTUELL, 'läsningen gick fel');
    await fallFilmen(s, await koa(), 'underlag');
    assert.deepEqual(await personens(), []);
    for (let gang = 0; gang < 2; gang++) assert.deepEqual(await knytning(), [200, { dealer: { id } }]);
    assert.deepEqual(await personens(), [{ slag: 'film' }]);
  });
}

/** Knytningen når en docka som är klar, en som nekades och en filmdealer. Varje inlämnad fil blir personens, så att raderingen når den. */
export async function provaKnytningen(s: Studion): Promise<void> {
  const [person, annan, utanJa] = [await s.nyPerson(), await s.nyPerson(), await s.nyPerson('inget')];
  const [docka, film, halv, ommatt] = [await nyDealer(s, 'docka'), await nyDealer(s, 'film'), await nyDealer(s, 'docka', false), await nyDealer(s, 'docka')];
  const lamnaIn = async (andrat: object = {}): Promise<{ id: string; fil: string; jobb: string }> => {
    const ny = fragan(await s.registrera('dockor', null), andrat);
    return { id: ny.id, fil: ny.fil, jobb: await jobbet(s, await taEmot(s, 'scout', ny), ny.id) };
  };
  // Den första har en version, och en ny fil som jobbet inte har prövat klart. Den andra har bara filen.
  const [andra, nekad] = [await lamnaIn({ id: ommatt.id }), await lamnaIn()];
  const personens = async (...filer: string[]): Promise<number> => (await s.admin.query(
    'SELECT DISTINCT asset_id FROM studio.person_files WHERE person_id = $1 AND asset_id = ANY ($2::uuid[])', [person.id, filer])).rows.length;
  const knytning = async (id: string, vems: string): Promise<Utfall> => s.svarade(await knyt(s, 'scout', id, { person: vems }));
  await s.medOppenGrind(async () => {
    const fore = await s.sparat();
    for (const { id } of [halv, ommatt, nekad]) assert.deepEqual(await knytning(id, person.id), INAKTUELL);
    assert.deepEqual(await knytning(docka.id, utanJa.id), [409, 'samtycke_saknas']);
    const okand = await s.heltSvar(await knyt(s, 'scout', docka.id, { person: randomUUID() }));
    assert.equal(okand.status, 404);
    for (const id of [randomUUID(), 'inget-id']) assert.deepEqual(await s.heltSvar(await knyt(s, 'scout', id, { person: person.id })), okand);
    assert.deepEqual(await s.sparat(), fore);

    for (const { id } of [docka, film]) {
      const ja: Utfall = [200, { dealer: { id } }];
      assert.deepEqual(await Promise.all([knytning(id, person.id), knytning(id, person.id)]), [ja, ja]);
      assert.deepEqual(await s.journalen(id, 'dealer'), [{ action: 'dealer.person_linked', bolag: null, vem: s.kontoId, detalj: { personId: person.id } }]);
      const knuten = await s.sparat();
      assert.deepEqual(await knytning(id, person.id), ja);
      assert.deepEqual(await knytning(id, annan.id), [409, 'annan_person']);
      assert.deepEqual(await s.sparat(), knuten);
    }
    const { rows } = await s.admin.query('SELECT person_id AS person FROM studio.assets WHERE id = $1', [docka.kalla]);
    assert.deepEqual(rows, [{ person: person.id }]);

    // Jobbet har svarat, men en storlek väntar, svaret kom aldrig fram eller jobbet gick inte: då är det inte avgjort än.
    for (const { id, jobb } of [andra, nekad]) {
      for (const [lage, steg] of [['succeeded', 'handstorlek'], ['succeeded', null], ['failed', null]] as const) {
        await avsluta(s, jobb, lage, steg);
        assert.deepEqual(await knytning(id, person.id), INAKTUELL, `${lage} ${steg}`);
      }
    }
    assert.equal(await personens(andra.fil, nekad.fil, ommatt.kalla), 0);
    // En nekad fil är ingen del av dealern. Den följer ändå med till personen, också när dockan aldrig fick någon version.
    for (const { id, jobb } of [andra, nekad]) {
      await avsluta(s, jobb, 'succeeded', 'for-tung');
      for (let gang = 0; gang < 2; gang++) assert.deepEqual(await knytning(id, person.id), [200, { dealer: { id } }]);
    }
    assert.equal(await personens(andra.fil, nekad.fil, ommatt.kalla), 3);
  });
}
