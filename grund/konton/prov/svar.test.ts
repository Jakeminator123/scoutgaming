// Svaren, deras huvuden och loggen. Det som provas är att inget ur ett fel kommer ut.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Lagringsfel, SakertFel } from '@scout/grund-databas';
import { skapaApp } from '../app.ts';
import { KontoFel } from '../fel.ts';
import { loggrad } from '../fellogg.ts';
import { oppen, skyddad } from '../skydd.ts';
import { felsvar, filsvar, sakert, somResponse, svar } from '../svar.ts';
import type { App, Svar } from '../typer.ts';

const URSPRUNG = 'https://prov.exempel.invalid';
const NR = '00000000-0000-4000-8000-0000000000aa';
const PLATS = { metod: 'POST', vag: '/api/chef/konton', begaran: NR };
const params = { params: Promise.resolve({}) };

// Sätts ihop här, så att ingen som letar hemligheter i repot tar provvärdena för riktiga.
const NYCKEL = 'ab12'.repeat(16);
const HEMLIGT = ['provanvandare', 'provhemlighet', 'db.exempel.invalid', 'agare@exempel.invalid', 'provtoken', 'losenordet_hash', NYCKEL];
const TEXT = [
  'connect failed', ['postgres:/', `${HEMLIGT[0]}:${HEMLIGT[1]}@${HEMLIGT[2]}`, 'prov?sslmode=require'].join('/'),
  'for', HEMLIGT[3], `token=${HEMLIGT[4]}`,
].join(' ');

const provapp = (rader: string[], pool: () => Promise<never>): App => skapaApp({
  ursprung: URSPRUNG, pool, mejl: null, lankvag: '/valj', sidor: [{ vag: '/valj', sok: ['t'] }], klientadress: () => null,
  logg: (rad) => rader.push(rad),
});
type Loggrad = Record<string, unknown> & { stack: string[]; orsak: (Record<string, unknown> & { stack: string[] }) | null };
const las = (rad: string): Loggrad => JSON.parse(rad) as Loggrad;
function utanHemligt(text: string, vad: string): void {
  for (const ett of HEMLIGT) assert.equal(text.includes(ett), false, `${vad}: ${ett}`);
}
const skydd = (ut: Response): (string | null)[] =>
  ['cache-control', 'x-content-type-options', 'referrer-policy'].map((namn) => ut.headers.get(namn));
const SKYDD = ['private, no-store', 'nosniff', 'no-referrer'];

test('ett serverfel ger en fast kod i svaret och en rad i loggen med bestämda fält', async () => {
  const fel = Object.assign(new KontoFel('lagring', { orsak: Object.assign(new Error(TEXT), { code: 'ECONNREFUSED' }) }), { detalj: 'privat' });
  const ut = felsvar(fel, NR);
  assert.deepEqual([ut.status, await ut.json(), skydd(ut)], [503, { kod: 'lagring', begaran: NR }, SKYDD]);
  const rad = loggrad(fel, PLATS);
  const logg = las(rad);
  assert.deepEqual(Object.keys(logg), ['slag', 'begaran', 'metod', 'vag', 'namn', 'kod', 'text', 'stack', 'orsak']);
  assert.deepEqual([logg.begaran, logg.metod, logg.vag, logg.namn, logg.kod], [NR, 'POST', '/api/chef/konton', 'KontoFel', 'lagring']);
  assert.ok(logg.stack.length > 0 && logg.stack.length <= 8 && logg.stack.every((steg) => steg.startsWith('at ')));
  assert.equal(logg.orsak?.kod, 'ECONNREFUSED');
  assert.equal(rad.includes('privat'), false);
  utanHemligt(rad, 'loggen');

  // Ett vanligt fel får behålla sin text, tvättad. Orsaken följer med.
  const vanligt = las(loggrad(new Error(TEXT, { cause: new TypeError('fetch failed') }), PLATS));
  assert.equal(vanligt.text, 'connect failed [adress] for [epost] token=[dolt]');
  assert.deepEqual([vanligt.kod, vanligt.orsak?.namn, vanligt.orsak?.text], [null, 'TypeError', 'fetch failed']);
  assert.ok((vanligt.orsak?.stack.length ?? 0) > 0);
});

test('en rutt loggar metoden, vägen och orsaken när den faller, och svaret säger bara koden', async () => {
  const rader: string[] = [];
  const app = provapp(rader, () => Promise.reject(new Error('ingen databas', { cause: new Error(TEXT) })));
  const rutt = skyddad(app, { slag: 'las', sok: ['sida'], yta: 'scout', vy: 'chef', ratt: 'konto.lasa' }, async () => svar(200, {}));
  const ut = await rutt(new Request(`${URSPRUNG}/api/chef/konton?sida=provtoken`, { headers: { cookie: 'provtoken=1' } }), params);
  const { begaran, ...kropp } = (await ut.json()) as Record<string, unknown>;
  assert.deepEqual([ut.status, kropp, skydd(ut)], [503, { kod: 'lagring' }, SKYDD]);
  assert.equal(rader.length, 1);
  const logg = las(rader[0]!);
  // Användaren kan läsa upp numret, och då hittas raden.
  assert.deepEqual([logg.begaran, logg.metod, logg.vag, logg.text], [begaran, 'GET', '/api/chef/konton', 'ingen databas']);
  assert.match(String(logg.orsak?.text), /^connect failed \[adress\]/);
  utanHemligt(rader[0]!, 'loggen');
});

test('ett kastat fel med SQL, adress, e-post eller nyckel i texten kommer aldrig ut i svar eller logg', async () => {
  const drivrutinens = (kod: string, text: string) =>
    Object.assign(new Error(text), { code: kod, detail: TEXT, where: TEXT, query: `SELECT ${HEMLIGT[5]}`, hint: TEXT, address: HEMLIGT[2] });
  const kastade: readonly (readonly [string, unknown, number, string])[] = [
    ['sql', new Error(`fel nära SELECT ${HEMLIGT[5]} FROM identity.accounts WHERE salt = '${NYCKEL}'`), 503, 'lagring'],
    ['skrivande sql', new Error(`insert into identity.accounts (${HEMLIGT[5]}) values ('${HEMLIGT[1]}')`), 503, 'lagring'],
    ['ändrande sql', new Error(`UPDATE identity.accounts SET x = '${HEMLIGT[1]}'`), 503, 'lagring'],
    ['anslutningssträng', new Error(TEXT), 503, 'lagring'],
    ['värd med port', new Error(`kunde inte nå ${HEMLIGT[2]}:5432`), 503, 'lagring'],
    ['bara värden', new Error(`getaddrinfo ${HEMLIGT[2]}`), 503, 'lagring'],
    ['nyckel för sig', new Error(`kakan ${NYCKEL} saknas`), 503, 'lagring'],
    ['nyckel i JSON', new Error(JSON.stringify({ token: HEMLIGT[4], losenord: HEMLIGT[1] })), 503, 'lagring'],
    ['huvud', new Error(['authorization', `Bearer ${HEMLIGT[4]}`].join(': ')), 503, 'lagring'],
    ['text som ser ut som stacken', new Error(`fel\n    at ${HEMLIGT[2]}:5432\n    at token=${HEMLIGT[4]}`), 503, 'lagring'],
    ['orsaken', new Error('fel', { cause: new Error(TEXT) }), 503, 'lagring'],
    ['e-posten i koden', Object.assign(new Error('fel'), { code: HEMLIGT[3] }), 503, 'lagring'],
    ['inte ett fel', TEXT, 503, 'lagring'],
    ['ett objekt', { message: TEXT, stack: TEXT }, 503, 'lagring'],
    ['databasens nekade rätt', drivrutinens('42501', `permission denied for ${HEMLIGT[1]}`), 503, 'otillganglig'],
    ['databasens värde', drivrutinens('22P02', `invalid input syntax for type uuid: "${HEMLIGT[1]}"`), 422, 'ogiltig_data'],
    ['databasens dubblett', drivrutinens('23505', `duplicate key ${HEMLIGT[3]}`), 409, 'konflikt'],
    ['nätet', drivrutinens('ENOTFOUND', `getaddrinfo ENOTFOUND ${HEMLIGT[2]}`), 503, 'lagring'],
    ['certifikatet', drivrutinens('ERR_TLS_CERT_ALTNAME_INVALID', `Host: ${HEMLIGT[2]}. is not in the cert's altnames`), 503, 'lagring'],
  ];
  for (const [vad, fel, status, kod] of kastade) {
    const ut = felsvar(fel, NR);
    const text = await ut.text();
    assert.deepEqual([ut.status, JSON.parse(text)], [status, { kod, begaran: NR }], vad);
    utanHemligt(`${text} ${JSON.stringify([...ut.headers])}`, `svaret, ${vad}`);
    utanHemligt(loggrad(fel, PLATS), `loggen, ${vad}`);
    // Hela vägen genom en rutt, med appens egen logg.
    const rader: string[] = [];
    const rutt = oppen(provapp(rader, () => Promise.reject(new Error('rörs inte'))), { slag: 'las' }, () => Promise.reject(fel));
    const genom = await rutt(new Request(`${URSPRUNG}/prov`), params);
    assert.deepEqual([genom.status, rader.length], [status, status >= 500 ? 1 : 0], vad);
    utanHemligt(`${await genom.text()} ${rader.join()}`, `rutten, ${vad}`);
  }
});

test('loggens text är högst 300 tecken, stacken högst 8 rader, och vägen har aldrig frågan med', () => {
  const djupt = (steg: number): Error => (steg === 0 ? new Error('ord '.repeat(400)) : djupt(steg - 1));
  const fel = djupt(20);
  const logg = las(loggrad(fel, { ...PLATS, vag: `/prov?t=${NYCKEL}#x`, metod: 'M'.repeat(50) }));
  assert.equal(String(logg.text).length, 300);
  assert.equal(logg.stack.length, 8);
  assert.deepEqual([logg.vag, logg.metod], ['/prov', 'M'.repeat(16)]);
  // Vanliga programfel går att läsa.
  const programfel = las(loggrad(new TypeError("Cannot read properties of undefined (reading 'kontoId')"), PLATS));
  assert.equal(programfel.text, "Cannot read properties of undefined (reading 'kontoId')");
  assert.match(programfel.stack[0] ?? '', /svar\.test\.ts:\d+:\d+/);
  assert.deepEqual(las(loggrad(undefined, PLATS)).stack, []);
});

test('ett säkert fel behåller sin kod och status, och ett databasfel får databasens', () => {
  const eget = new SakertFel('eget_nej', 418);
  assert.equal(sakert(eget), eget);
  const lagring = new Lagringsfel('upptaget');
  assert.equal(sakert(lagring), lagring);
  const dubblett = sakert(Object.assign(new Error('x'), { code: '23505', constraint: 'account_logins_pkey' }));
  assert.ok(dubblett instanceof Lagringsfel);
  assert.deepEqual([dubblett.kod, dubblett.status, dubblett.regel], ['konflikt', 409, 'account_logins_pkey']);
  for (const annat of [new Error('x'), 'x', undefined, null, { status: 200, kod: 'x' }]) {
    const fel = sakert(annat);
    assert.deepEqual([fel instanceof KontoFel, fel.kod, fel.status], [true, 'lagring', 503]);
  }
});

test('for_manga säger när det går att försöka igen, i hela sekunder', () => {
  const vantan = (vanta?: number) => felsvar(new KontoFel('for_manga', vanta === undefined ? {} : { vanta }), NR).headers.get('retry-after');
  assert.deepEqual([vantan(12.2), vantan(0), vantan()], ['13', '1', null]);
  assert.equal(felsvar(new KontoFel('for_manga', { vanta: 5 }), NR).status, 429);
});

test('ett svar är JSON med skyddshuvuden och kakorna, och 204 är tomt', async () => {
  const ut = somResponse(svar(201, { nar: new Date(0), lista: [1] }, { kakor: ['a=1; Path=/', 'b=2; Path=/'] }));
  assert.deepEqual([ut.status, skydd(ut), ut.headers.getSetCookie()], [201, SKYDD, ['a=1; Path=/', 'b=2; Path=/']]);
  assert.match(ut.headers.get('content-type') ?? '', /^application\/json/);
  assert.deepEqual(await ut.json(), { nar: '1970-01-01T00:00:00.000Z', lista: [1] });
  const tomt = somResponse(svar(204, null));
  assert.deepEqual([tomt.status, tomt.body, tomt.headers.get('content-type'), skydd(tomt)], [204, null, null, SKYDD]);
});

test('bara svar() och filsvar() kan göra ett svar, och ett svar utan innehåll är inget svar', () => {
  const akta = svar(200, { ok: true });
  assert.deepEqual(akta, { status: 200 }, 'innehållet syns inte');
  assert.equal(Object.isFrozen(akta), true);
  for (const falskt of [{ status: 200 }, { ...akta }, Object.create(akta), new Response('x'), undefined, null]) {
    assert.throws(() => somResponse(falskt as Svar), { kod: 'lagring' });
  }
  const rund: Record<string, unknown> = {};
  rund.sig = rund;
  for (const data of [undefined, () => 1, 10n, rund]) assert.throws(() => svar(200, data));
  for (const status of [0, 99, 101, 600, 200.5, Number.NaN]) assert.throws(() => svar(status, {}), { kod: 'lagring' }, String(status));
});

test('ett filsvar behåller filen och dess huvuden men aldrig en kaka, och är alltid privat', async () => {
  const fil = (cache?: string) => new Response('filens byte', {
    status: 206,
    headers: {
      'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-10/20', ETag: '"x"', 'Content-Security-Policy': 'sandbox', 'Set-Cookie': 'spar=1',
      'X-Content-Type-Options': 'annat', 'Referrer-Policy': 'unsafe-url', ...(cache === undefined ? {} : { 'Cache-Control': cache }),
    },
  });
  const ut = somResponse(filsvar(fil()));
  assert.deepEqual([ut.status, skydd(ut), ut.headers.getSetCookie(), await ut.text()], [206, SKYDD, [], 'filens byte']);
  assert.deepEqual(['content-type', 'content-range', 'etag', 'content-security-policy'].map((namn) => ut.headers.get(namn)),
    ['video/mp4', 'bytes 0-10/20', '"x"', 'sandbox']);
  const cache = (varde: string) => somResponse(filsvar(fil(varde))).headers.get('cache-control');
  // En fil som redan är privat får sparas i webbläsaren. Allt annat stängs.
  assert.equal(cache('private, max-age=31536000, immutable'), 'private, max-age=31536000, immutable');
  assert.equal(cache('private, no-cache, must-revalidate'), 'private, no-cache, must-revalidate');
  for (const oppet of ['public, max-age=60', 'max-age=60', 'private, public', 'private, s-maxage=60', 'x-private', '']) {
    assert.equal(cache(oppet), 'private, no-store', oppet);
  }
  const last = fil();
  await last.text();
  assert.throws(() => filsvar(last), { kod: 'lagring' });
});
