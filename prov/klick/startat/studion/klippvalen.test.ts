// Studions rutter för klippvalen och för granskningen av ett filmklipp, mot en riktig databas:
// node --test prov/klick/startat/studion/klippvalen.test.ts
// Det är rutternas egna filer som körs, genom studions egen miljo.ts och som rollen studio, med riktiga inloggningar. Varken webben,
// studion eller Chrome startas. Reglerna i lagringen provas i innehall/rorelsescheman och innehall/filmklipp. Här
// provas vem som kommer in, det som rutten tar emot och det den svarar.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import process from 'node:process';
import { after, test } from 'node:test';
import tls from 'node:tls';
import { pathToFileURL } from 'node:url';
import { type Databaspool, skapaPool } from '@scout/grund-databas';
import { type Rutt, skapaApp, type Yta } from '@scout/grund-konton';
import { MATT } from '@scout/innehall-bord/matt';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { HOGST_FORSLAG, lasVilande } from '@scout/innehall-rorelsescheman/lagring';
import { rorelseId } from '@scout/innehall-rorelsescheman/rorelse-id';
import { fastId } from '@scout/innehall-scener/rader';
import { ID, INLOGGNING, laggInFixtur, PROVLOSENORD } from '@scout/prov-fixtur';
import { kravEgenDator, startaDatabas } from '../../startprogram/databasen.ts';
import { loggaInMed } from '../../startprogram/spelen.ts';

// Databasen och studions egen miljö ------------------------------------------------------------------------------

const databas = await startaDatabas();
const pooler: Databaspool[] = [];
const nyPool = (adress: string): Databaspool => {
  const pool = skapaPool({ adress: kravEgenDator(adress), ca: databas.ca, max: 2, namn: 'prov' });
  pooler.push(pool);
  return pool;
};
after(async () => {
  for (const pool of pooler) await pool.end();
  await databas.stang();
});
const [admin, webbens] = [nyPool(databas.migrator), nyPool(databas.webb)];
/** Ingen server lyssnar här: rutten anropas direkt. */
const URSPRUNG = 'http://localhost:4800';

await laggInFixtur(admin);
// Två konton till hos Scout, med samma lösenord som fixturens: en utvecklare, och en chef som inte har utvecklarens vy.
for (const [roll, namn] of [['developer', 'utvecklare-prov'], ['chief', 'chef-prov']]) {
  await admin.query(
    `WITH ny AS (
       INSERT INTO identity.accounts (role, display_name, password_salt, password_hash)
       SELECT $2, 'Extra prov', a.password_salt, a.password_hash FROM identity.accounts a WHERE a.id = $1 RETURNING id
     ) INSERT INTO identity.account_logins (name_key, account_id, kind) SELECT $3, id, 'name' FROM ny`,
    [ID.konton.scout, roll, namn],
  );
}

// Före importen av rutten: den läser adressen en gång, och poolen tar Nodes egna certifikat.
tls.setDefaultCACertificates([...tls.getCACertificates('default'), databas.ca]);
for (const namn of ['VERCEL', 'VERCEL_PROJECT_PRODUCTION_URL', 'PORT']) delete process.env[namn];
Object.assign(process.env, { PUBLIK_ADRESS: URSPRUNG, STUDIO_DATABAS_URL: kravEgenDator(databas.studio) });

// Studion är inget paket som andra läser. Därför laddas filerna, och dörrarna står här en gång till. Varje sökväg står hel, så att
// verktyg/ciplan.ts ser den.
const ladda = async <T>(fil: string): Promise<T> => (await import(pathToFileURL(fil).href)) as T;
const { pool: studionsPool } = await ladda<{ pool(): Databaspool }>(join(import.meta.dirname, '../../../../ytor/studio/miljo.ts'));
pooler.push(studionsPool());
const { PUT } = await ladda<{ PUT: Rutt }>(join(import.meta.dirname, '../../../../ytor/studio/app/api/klippval/route.ts'));
const { POST: GRANSKA } = await ladda<{ POST: Rutt }>(join(import.meta.dirname, '../../../../ytor/studio/app/api/klipp/[id]/granska/route.ts'));

// Kontona och anropen --------------------------------------------------------------------------------------------

const app = skapaApp({
  ursprung: URSPRUNG, pool: async () => webbens, mejl: null, lankvag: '/lank', sidor: [{ vag: '/lank', sok: ['t'] }], klientadress: () => null,
});
const NAMN = { ...INLOGGNING, utvecklare: 'utvecklare-prov', chef: 'chef-prov' };
type Vem = keyof typeof NAMN;
const YTAN: Partial<Record<Vem, Yta>> = { scout: 'scout', utvecklare: 'scout', chef: 'scout', a1: 'player' };
const kakor = new Map<Vem, Promise<string>>();
/** En inloggning per konto. Kakan stannar i minnet. */
const kakaFor = (vem: Vem): Promise<string> => {
  const inne = kakor.get(vem) ?? loggaInMed(app, { namn: NAMN[vem], losenord: PROVLOSENORD }, YTAN[vem] ?? 'operator')
    .then((svaret) => svaret.headers.getSetCookie().map((kaka) => kaka.split(';')[0]).join('; '));
  kakor.set(vem, inne);
  return inne;
};
type Utfall = [status: number, svar: unknown];
/** Statusen, och felets kod eller hela svaret. Med besked står de efter koden. */
async function spara(vem: Vem | null, kropp: unknown): Promise<Utfall> {
  const svaret = await PUT(new Request(`${URSPRUNG}/api/klippval`, {
    method: 'PUT',
    headers: { cookie: vem ? await kakaFor(vem) : '', origin: URSPRUNG, 'content-type': 'application/json' },
    body: typeof kropp === 'string' ? kropp : JSON.stringify(kropp),
  }), { params: Promise.resolve({}) });
  const { kod, besked, ...resten } = (await svaret.json()) as Record<string, unknown>;
  return [svaret.status, besked ? [kod, besked] : kod ?? resten];
}
type Andrad = { fore: Record<string, unknown> | null; efter: Record<string, unknown> };
/** De ändrade raderna, som de var och som de blev. */
async function sparat(kropp: object): Promise<Andrad[]> {
  const [status, svaret] = await spara('scout', kropp);
  const { utfall, andrade, andrad } = svaret as { utfall?: string; andrade?: Andrad[]; andrad?: Andrad };
  assert.deepEqual([status, utfall], [200, 'sparat'], JSON.stringify(svaret));
  return andrade ?? [andrad!];
}

// Dealrarna och klippen ------------------------------------------------------------------------------------------

type Rad = Record<string, unknown>;
const laggIn = async (tabell: string, rad: Rad): Promise<void> => {
  const falt = Object.keys(rad);
  await admin.query(`INSERT INTO ${tabell} (${falt.join(', ')}) VALUES (${falt.map((_, nr) => `$${nr + 1}`).join(', ')})`, Object.values(rad));
};
const { rows: [dockan] } = await admin.query<{ id: string }>("SELECT id FROM studio.dealers WHERE slug = 'dealer-1'");
const DEALER = dockan!.id;

/** Vilan ur paketets lista, från A1 till A1. Ett sådant klipp går också att spela på kortet för att titta. */
const vilan = LISTA.rader.find(({ handling, mal, fran, till }) =>
  handling === 'vila' && mal === undefined && [fran, till].every((pos) => LISTA.poser[pos]!.ankare === 'A1'))!;
const [FRAN, TILL] = [LISTA.poser[vilan.fran]!, LISTA.poser[vilan.till]!];
const ANKARNA = { start_anchor: FRAN.ankare, start_anchor_version: FRAN.version, end_anchor: TILL.ankare, end_anchor_version: TILL.version };
const VILA = { handling: 'vila', mal: {}, fran: FRAN.ankare, till: TILL.ankare };
const TITTA = { ...VILA, handling: 'titta' };

let antal = 0;
/** En ny kopia av vilan varje gång, som dealerns egen rörelse. Med ett id och utan dealer är den paketets. */
async function nyttKlipp(id: string = randomUUID(), dealer_id: string | null = DEALER): Promise<{ slag: 'rorelse'; id: string; version: number }> {
  const klipp = { slag: 'rorelse', id, version: 1 } as const;
  await laggIn('studio.motions', { id, slug: `provklipp-${++antal}`, label: 'Provklipp', action: 'vila', dealer_id });
  const { rows: [fil] } = await admin.query("SELECT id FROM studio.assets WHERE path = 'prov/vila.json'");
  await laggIn('studio.motion_versions', {
    motion_id: klipp.id, version: 1, asset_id: fil!.id, fps: LISTA.bilderPerSekund, frames: vilan.rutor, ...ANKARNA, table_shape: MATT.form, source: 'drawn', rights: 'cleared',
  });
  return klipp;
}
const valet = (klipp: object, val: string | null = 'forval', revision: number | null = null) => ({ slag: 'val', dealerId: DEALER, revision, klipp, val });
const flytten = (klipp: object, kort: object, revision: number | null = null) => ({ slag: 'flytt', dealerId: DEALER, revision, klipp, kort, val: 'variant' });
const direktivet = (kort: object, stamning: string | null = 'lugn', revision: number | null = null) =>
  ({ slag: 'direktiv', dealerId: DEALER, revision, kort, beskrivning: 'Dealern väntar', stamning, lugn: true });

/** *Flytta över valen* med ett enda förslag: valet på `klipp` läggs på `till`, som dealern inte har någon rad för. */
const overflytten = (klipp: object, till: object, revision = 1) => ({ slag: 'flytta-over', dealerId: DEALER, forslag: [{ klipp, revision, till: { klipp: till, revision: null } }] });

const TOMMA = { hurOfta: null, slutord: null, styrs: false, beskrivning: null, stamning: null };
const aterstallningen = (...rader: object[]) => ({ slag: 'aterstall', dealerId: DEALER, rader });
/** Raden som den var före trycket, med revisionen som den fick av det. */
const somForut = ({ fore, efter }: Andrad): object => {
  const { klipp, kort, val, hurOfta, slutord, styrs, beskrivning, stamning } = fore!;
  return { klipp, revision: efter.revision, kort, val, hurOfta, slutord, styrs, beskrivning, stamning };
};

/** Tabellerna som rutten skriver i, och journalen, som den aldrig skriver i. */
const allt = async (): Promise<unknown> => (await admin.query(['studio.clip_cards', 'studio.clip_choices', 'identity.journal'].map((tabell) =>
  `SELECT '${tabell}' AS tabell, count(*)::int AS rader, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS avtryck FROM ${tabell} t`).join(' UNION ALL '))).rows;

// Proven ---------------------------------------------------------------------------------------------------------

test('bara Scouts utvecklare sparar, och ett nej lämnar tabellerna orörda', async () => {
  const [klipp, bytt] = [await nyttKlipp(), await nyttKlipp()];
  await sparat(valet(bytt, 'variant'));
  const trycket = await sparat(valet(bytt, 'bortvald', 1));
  const kropparna = [
    valet(klipp), flytten(klipp, TITTA), aterstallningen(...trycket.map(somForut)), direktivet({ ...VILA, handling: 'svep', till: 'A2.3' }),
    valet({ ...klipp, id: randomUUID() }), {}, overflytten(klipp, bytt),
  ];
  const fall: [Vem | null, Utfall][] = [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bLasare', [401, 'ej_inloggad']], ['chef', [403, 'nekad']],
  ];
  const fore = await allt();
  for (const [vem, nej] of fall) {
    for (const kropp of kropparna) assert.deepEqual(await spara(vem, kropp), nej, `${vem} ${JSON.stringify(kropp)}`);
    assert.deepEqual(await allt(), fore, `${vem}`);
  }
  // Samma frågor från den som har rätten. Annars hade nejen ovan kunnat bero på något annat.
  const svaren = [];
  for (const kropp of kropparna) svaren.push((await spara('utvecklare', kropp))[0]);
  assert.deepEqual(svaren, [200, 409, 200, 200, 404, 422, 409]);
});

test('ett val, en flytt och ett direktiv sparas, och svaret bär raden som den var och som den blev', async () => {
  // Listans egen rörelse, så att avtrycket är filmens och inte listfilens.
  const klipp = await nyttKlipp(rorelseId(STANDARD_1.find(({ kedja }) => kedja.length === 1 && kedja[0]!.avtryck === vilan.avtryck)!), null);
  const [valt] = await sparat({ ...valet(klipp, 'variant'), hurOfta: 'ibland', slutord: 'provord' });
  assert.equal(valt!.fore, null);
  assert.partialDeepStrictEqual(valt!.efter, {
    klipp, kort: VILA, val: 'variant', hurOfta: 'ibland', slutord: 'provord', avtryck: vilan.avtryck, vilande: false, lage: 'kvar', revision: 1,
  });
  // Ett utelämnat fält ändras inte.
  const [beskrivet] = await sparat({ ...valet(klipp, 'variant', 1), beskrivning: 'Dealern andas' });
  assert.deepEqual(beskrivet, { fore: valt!.efter, efter: { ...valt!.efter, beskrivning: 'Dealern andas', revision: 2 } });
  const [flyttat] = await sparat(flytten(klipp, TITTA, 2));
  assert.deepEqual(flyttat!.fore, beskrivet!.efter);
  assert.partialDeepStrictEqual(flyttat!.efter, { klipp, kort: TITTA, val: 'variant', revision: 3 });

  const [skrivet] = await sparat(direktivet(TITTA));
  assert.deepEqual(skrivet, { fore: null, efter: { kort: TITTA, beskrivning: 'Dealern väntar', stamning: 'lugn', lugn: true, revision: 1 } });
  assert.deepEqual(await sparat(direktivet(TITTA, null, 1)), [{ fore: skrivet!.efter, efter: { ...skrivet!.efter, stamning: null, revision: 2 } }]);
});

test('en flytt som bytte förval går att ångra i ett steg, och med en begäran per rad i svaret', async () => {
  const [klipp, gammalt] = [await nyttKlipp(), await nyttKlipp()];
  await sparat({ ...valet(klipp, 'variant'), hurOfta: 'ofta', slutord: 'nick', styrs: true, beskrivning: 'Nickar', stamning: 'glad' });
  await sparat({ ...flytten(gammalt, TITTA), val: 'forval' });
  const svaret = await sparat({ ...flytten(klipp, TITTA, 1), val: 'forval' });
  assert.deepEqual(svaret.map(({ fore, efter }) => [efter.klipp, fore!.val, efter.val]), [[klipp, 'variant', 'forval'], [gammalt, 'forval', 'variant']]);
  const allaPaEnGang = aterstallningen(...svaret.map(somForut));
  const tillbaka = await sparat(allaPaEnGang);
  assert.deepEqual(tillbaka, svaret.map(({ fore, efter }) => ({ fore: efter, efter: { ...fore!, revision: (efter.revision as number) + 1 } })));
  // Samma tryck igen skriver inget, fast revisionerna är gamla.
  assert.partialDeepStrictEqual(await spara('scout', allaPaEnGang), [200, { utfall: 'oforandrat' }]);

  for (const { fore, efter } of await sparat({ ...flytten(klipp, TITTA, 3), val: 'forval' })) {
    const { klipp: dess, kort, val, hurOfta, slutord, styrs, beskrivning, stamning } = fore!;
    const [angrat] = await sparat({ slag: 'flytt', dealerId: DEALER, revision: efter.revision, klipp: dess, kort, val, hurOfta, slutord, styrs, beskrivning, stamning });
    assert.deepEqual({ ...angrat!.efter, revision: fore!.revision }, fore);
  }
});

test('ett filmklipp väljs genom samma rutt, och bara hos sin egen dealer', async () => {
  const [dealer, film, klippet] = [randomUUID(), randomUUID(), randomUUID()];
  await laggIn('studio.assets', { id: film, kind: 'filmklipp', store: 'blob', path: 'prov/film/provklipp.mp4', sha256: 'b'.repeat(64), bytes: 1, content_type: 'video/mp4' });
  await laggIn('studio.dealers', { id: dealer, kind: 'film', slug: 'filmdealer-prov', label: 'Filmdealer prov' });
  await laggIn('studio.film_clips', {
    id: klippet, dealer_id: dealer, action: 'vila', ...ANKARNA, method: 'docka-filmad', frames: vilan.rutor, fps: LISTA.bilderPerSekund, camera: 'kamera-1',
    table_shape: MATT.form, crop: '{}', transparency: 'mask', generation: 'generation-1', film_asset_id: film,
  });
  const klipp = { slag: 'film', id: klippet };
  assert.deepEqual(await spara('scout', valet(klipp)), [404, 'saknas']);
  const [valt] = await sparat({ ...valet(klipp), dealerId: dealer });
  assert.partialDeepStrictEqual(valt!.efter, { klipp, kort: VILA, val: 'forval', avtryck: 'b'.repeat(64), revision: 1 });
});

test('samma begäran två gånger skriver en gång, också samtidigt', async () => {
  const klipp = await nyttKlipp();
  // Rutten växlar aldrig: valet står kvar när samma tryck kommer en gång till.
  for (const kropp of [
    valet(klipp, 'bortvald'), flytten(klipp, TITTA, 1), aterstallningen({ ...TOMMA, klipp, revision: 2, kort: VILA, val: 'bortvald' }),
    direktivet({ ...VILA, handling: 'erbjud-forsakring' }),
  ]) {
    const svaren = await Promise.all([spara('scout', kropp), spara('scout', kropp)]);
    assert.deepEqual(svaren.map(([status, svaret]) => [status, (svaret as { utfall: string }).utfall]).sort(), [[200, 'oforandrat'], [200, 'sparat']], kropp.slag);
    const fore = await allt();
    const [status, svaret] = await spara('scout', kropp);
    assert.deepEqual([status, (svaret as { utfall: string }).utfall], [200, 'oforandrat'], kropp.slag);
    assert.deepEqual(await allt(), fore, kropp.slag);
  }
});

test('okänt klipp eller kort, fel revision och ett klipp som inte passar ger var sitt nej, och inget sparas', async () => {
  const [klipp, orort] = [await nyttKlipp(), await nyttKlipp()];
  await sparat(valet(klipp, 'bortvald'));
  const rad = { ...TOMMA, klipp, revision: 1, kort: VILA, val: 'variant' };
  const fore = await allt();
  const fall: [string, object, Utfall][] = [
    ['okänt klipp', valet({ ...klipp, id: randomUUID() }), [404, 'saknas']],
    ['okänd version', valet({ ...klipp, version: 2 }), [404, 'saknas']],
    ['okänt filmklipp', valet({ slag: 'film', id: randomUUID() }), [404, 'saknas']],
    ['okänt kort', direktivet({ ...VILA, handling: 'Provperson A' }), [404, 'saknas']],
    ['okänd dealer', { ...valet(klipp), dealerId: randomUUID() }, [404, 'saknas']],
    ['raden finns redan', valet(klipp, 'variant'), [409, 'inaktuell']],
    ['fel revision', valet(klipp, 'variant', 2), [409, 'inaktuell']],
    ['raden finns inte', valet(orort, 'variant', 1), [409, 'inaktuell']],
    ['fel kort', flytten(orort, { ...VILA, handling: 'till-skon', till: 'A2.3' }), [422, ['passar_inte', ['fel_ankare']]]],
    ['återställ en rad som inte finns', aterstallningen({ ...rad, klipp: orort }), [409, 'inaktuell']],
    ['återställ, och den andra raden har fel revision', aterstallningen(rad, { ...rad, klipp: orort, revision: 2 }), [409, 'inaktuell']],
    ['återställ, och den andra raden är ett okänt klipp', aterstallningen(rad, { ...rad, klipp: { ...klipp, id: randomUUID() } }), [404, 'saknas']],
    ['återställ till fel kort', aterstallningen({ ...rad, kort: { ...VILA, handling: 'till-skon', till: 'A2.3' } }), [422, ['passar_inte', ['fel_ankare']]]],
  ];
  for (const [vad, kropp, nej] of fall) assert.deepEqual(await spara('scout', kropp), nej, vad);
  assert.deepEqual(await allt(), fore);
});

test('en kropp med fel form eller ett okänt fält nekas, och inget sparas', async () => {
  const klipp = await nyttKlipp();
  const film = { slag: 'film', id: randomUUID() };
  const [val, flytt, direktiv] = [valet(klipp, 'variant'), flytten(klipp, TITTA), direktivet(TITTA)];
  const { val: _val, ...utanVal } = val;
  const { revision: _revision, ...utanRevision } = val;
  const { lugn: _lugn, ...utanLugn } = direktiv;
  const dealerId = DEALER.replace('8', 'A');
  const rad = { ...TOMMA, klipp, revision: 1, kort: TITTA, val: 'variant' };
  const aterstall = aterstallningen(rad);
  const visat = { klipp, revision: 1 };
  const over = overflytten(klipp, klipp);
  const [ett] = over.forslag;
  const trasiga: object[] = [
    {}, { ...val, slag: 'annat' }, { ...val, slag: 'toString' }, { ...val, slag: ['val'] }, utanVal, utanRevision, { ...val, kontoId: ID.konton.scout }, { ...val, vilande: true },
    { ...val, kort: TITTA }, { ...val, dealerId }, { ...val, dealerId: [DEALER] }, { ...val, val: 'kanske' }, { ...val, val: '' },
    ...[0, 1.5, '1', -1, 2 ** 53].map((revision) => ({ ...val, revision })),
    // Klippet.
    ...[null, {}, { ...klipp, slag: 'film' }, { ...film, version: 1 }, { ...film, slag: 'rorelse' }, { ...klipp, version: 0 }, { ...klipp, version: 2 ** 31 }, { ...klipp, id: 'x' }]
      .map((ett) => ({ ...val, klipp: ett })),
    // Fälten på ett val. Hur ofta och slutordet hör bara till en variant.
    { ...val, hurOfta: 'jämt' }, { ...val, styrs: null }, { ...val, styrs: 1 }, { ...val, slutord: '' }, { ...val, slutord: 'Slutord' }, { ...val, slutord: 'a'.repeat(41) },
    { ...val, val: 'forval', hurOfta: 'ofta' }, { ...val, val: 'bortvald', slutord: 'ord' }, { ...val, val: null, slutord: 'ord' },
    { ...val, beskrivning: '' }, { ...val, beskrivning: 'a'.repeat(501) }, { ...val, beskrivning: 'a\0' }, { ...val, stamning: 1 },
    // Stämningen når spelaren, så bara spelets egna ord går att spara.
    { ...val, stamning: 'som Provperson A' }, { ...flytt, stamning: 'Lugn' }, { ...direktiv, stamning: 'som Provperson A' },
    // Flytten och kortet.
    { ...flytt, val: null }, { ...flytt, lugn: true }, { ...flytt, val: 'forval', hurOfta: 'ofta' }, { ...flytt, slutord: 'Slutord' }, { ...flytt, kort: null },
    ...[{ handling: '' }, { handling: 'a'.repeat(81) }, { fran: 'a'.repeat(41) }, { till: 1 }, { namn: 'x' }, { mal: null }, { mal: { plats: 8 } }, { mal: { plats: 0 } },
      { mal: { hand: 1 } }, { mal: { plats: 1, hand: 5 } }, { mal: { kort: 0 } }, { mal: { plats: null } }, { mal: { riktning: 'bort' } }, { mal: { stol: 1 } }]
      .flatMap((fel) => [flytt, direktiv].map((kropp) => ({ ...kropp, kort: { ...TITTA, ...fel } }))),
    // Direktivet.
    utanLugn, { ...direktiv, lugn: null }, { ...direktiv, klipp }, { ...direktiv, beskrivning: ' ' }, { ...direktiv, visatForval: null },
    // Förvalet som skärmen visade: inget, eller exakt klippet och dess revision.
    ...[false, 1, 'x', [], {}, { klipp }, { revision: 1 }, { ...visat, klipp: null }, { ...visat, revision: 0 }, { ...visat, revision: '1' }, { ...visat, val: 'forval' }]
      .flatMap((visatForval) => [val, flytt].map((kropp) => ({ ...kropp, visatForval }))),
    // Återställningen: en eller två rader, med varje fält utskrivet och inga andra.
    ...[undefined, null, {}, rad, [], [null], [[]], [rad, rad, rad]].map((rader) => ({ ...aterstall, rader })),
    { ...aterstall, revision: 1 }, { ...aterstall, klipp }, { ...aterstall, visatForval: null }, { ...aterstall, dealerId },
    ...[
      ...Object.keys(rad).map((falt) => ({ [falt]: undefined })),
      { vilande: false }, { lage: 'kvar' }, { avtryck: 'a'.repeat(64) }, { kontoId: ID.konton.scout }, { visatForval: null }, { revision: null }, { revision: 0 }, { revision: 1.5 },
      { revision: '1' }, { val: null }, { kort: null }, { kort: { ...TITTA, namn: 'x' } }, { klipp: { ...klipp, slag: 'film' } }, { styrs: null }, { slutord: 'Slutord' },
      { beskrivning: 'a'.repeat(501) }, { stamning: 'som Provperson A' }, { val: 'forval', hurOfta: 'ofta' }, { val: 'bortvald', slutord: 'ord' },
    ].flatMap((fel) => [[{ ...rad, ...fel }], [rad, { ...rad, ...fel }]].map((rader) => ({ ...aterstall, rader }))),
    // Flytta över valen: minst ett förslag, och bara rörelser.
    ...[undefined, null, {}, ett, [], [null], [[]]].map((forslag) => ({ ...over, forslag })), { ...over, dealerId }, { ...over, revision: 1 }, { ...over, klipp }, { ...over, lista: klipp },
    ...[
      { klipp: undefined }, { revision: undefined }, { till: undefined }, { revision: null }, { revision: 0 }, { revision: '1' }, { klipp: film }, { klipp: null }, { val: 'forval' },
      { avtryck: 'a'.repeat(64) }, { till: null }, { till: klipp }, { till: { klipp } }, { till: { klipp: film, revision: null } }, { till: { klipp, revision: 0 } },
      { till: { klipp, revision: null, val: 'forval' } },
    ].flatMap((fel) => [[{ ...ett, ...fel }], [ett, { ...ett, ...fel }]].map((forslag) => ({ ...over, forslag }))),
  ];
  const fore = await allt();
  for (const kropp of trasiga) assert.deepEqual(await spara('scout', kropp), [422, 'ogiltigt'], JSON.stringify(kropp));
  for (const kropp of ['', '{', '[]', 'null', JSON.stringify({ ...val, aktor: ID.konton.scout })]) assert.deepEqual(await spara('scout', kropp), [400, 'felformad'], kropp);
  assert.deepEqual(await allt(), fore);
  // Längsta tillåtna texter, räknade i tecken som i databasen.
  await sparat({ ...val, hurOfta: 'sallan', slutord: 'a'.repeat(40), styrs: true, beskrivning: '\u{1f600}'.repeat(500), stamning: 'allvarlig' });
});

test('är kortets förval ett annat än det som skärmen visade nekas valet och flytten, och då sparas inget', async () => {
  const [klipp, forval] = [await nyttKlipp(), await nyttKlipp()];
  await sparat(valet(forval));
  const ledigt = { ...valet(klipp), visatForval: null };
  const fore = await allt();
  for (const visatForval of [null, { klipp: forval, revision: 2 }, { klipp: forval, revision: null }, { klipp: await nyttKlipp(), revision: 1 }]) {
    for (const kropp of [valet(klipp), { ...flytten(klipp, VILA), val: 'forval' }]) {
      assert.deepEqual(await spara('scout', { ...kropp, visatForval }), [409, 'inaktuell'], `${kropp.slag} ${JSON.stringify(visatForval)}`);
    }
  }
  assert.deepEqual(await allt(), fore);
  await sparat(valet(forval, 'bortvald', 1));
  assert.equal((await sparat(ledigt)).length, 1);
  // Samma begäran igen gäller klippet självt. Rätt förval och utelämnat byter förval.
  assert.partialDeepStrictEqual(await spara('scout', ledigt), [200, { utfall: 'oforandrat' }]);
  assert.equal((await sparat({ ...valet(forval, 'forval', 2), visatForval: { klipp, revision: 1 } })).length, 2);
  assert.equal((await sparat(valet(klipp, 'forval', 2))).length, 2);

  // Ett underkänt klipp spelas aldrig, så dess plats är ledig.
  const dealerId = await nyFilmdealer();
  const [forsta, andra] = [await nyttFilmklipp(dealerId), await nyttFilmklipp(dealerId)];
  await sparat({ ...valet({ slag: 'film', id: forsta }), dealerId });
  const filmen = { ...ledigt, klipp: { slag: 'film', id: andra }, dealerId };
  assert.deepEqual(await spara('scout', filmen), [409, 'inaktuell']);
  await granska('scout', forsta, { dealerId, sag: 'ny', svar: 'underkand' });
  assert.deepEqual((await sparat(filmen)).map(({ efter }) => efter.val), ['forval', 'variant']);
});

// Två flikar på samma klippkort --------------------------------------------------------------------------------------

type Flik = {
  valj(rad: object, val: string): Promise<boolean>;
  granska(rad: object, svar: string, pa: readonly object[]): Promise<boolean>;
  angra(): Promise<boolean>;
  lage(): { sist: { hande: object } | null; angras: string | null };
};
const { skapaKlippforsok } = await ladda<{ skapaKlippforsok(dealerId: string, val: { hamta: typeof fetch }): Flik }>(
  join(import.meta.dirname, '../../../../ytor/studio/delar/klippforsok.ts'),
);
type Skicka = () => Promise<Response>;
/** Försöket bakom knapparna i en flik, mot rutten. `natet` får varje begäran, och kan tappa den eller svaret. */
const nyFlik = (natet: (skicka: Skicka) => Promise<Response> = (skicka) => skicka()): Flik =>
  skapaKlippforsok(DEALER, {
    hamta: async (_vag, val) => {
      const headers = { cookie: await kakaFor('scout'), origin: URSPRUNG, 'content-type': 'application/json' };
      return natet(() => PUT(new Request(`${URSPRUNG}/api/klippval`, { method: 'PUT', headers, body: val!.body! }), { params: Promise.resolve({}) }));
    },
  });
const tappa = (): never => {
  throw new TypeError('nätet bröts');
};
type Ett = { slag: string; id: string };
const raden = async ({ id }: Ett): Promise<{ val: string; revision: number } | undefined> =>
  (await admin.query<{ val: string; revision: number }>('SELECT choice AS val, revision FROM studio.clip_choices WHERE coalesce(motion_id, clip_id) = $1', [id])).rows[0];
const valen = async (...klippen: Ett[]): Promise<unknown[]> => Promise.all(klippen.map(async (klipp) => (await raden(klipp))?.val ?? null));
/** Klippet så som kartan visar det just nu. `utanRad` är det som gäller när dealern inte har någon rad. */
const visat = async (klipp: Ett, utanRad: object = { val: 'variant', listans: 'variant' }): Promise<object> =>
  ({ klipp, kort: VILA, namn: 'Klipp', granskning: 'godkand', listans: null, valt: true, revision: null, fil: null, ...((await raden(klipp)) ?? utanRad) });
/** Tre klipp på samma kort: A är förval och B variant, och C har ingen rad. */
async function kortet(): Promise<[a: Ett, b: Ett, c: Ett]> {
  const [a, b, c] = [await nyttKlipp(), await nyttKlipp(), await nyttKlipp()];
  await sparat(valet(a));
  await sparat(valet(b, 'variant'));
  return [a, b, c];
}
const KROCK = { slag: 'fel', fel: 'krock' };
const ANGRAT = { slag: 'angrat' };

test('två flikar: Ångra säger krock och skriver inget när ett annat klipp har blivit förval sedan valet', async () => {
  // Valet som ångras tog platsen från A eller tömde den.
  for (const [vad, valt, val, blev] of [
    ['B blev förval', 1, 'forval', ['variant', 'variant', 'forval']], ['A blev variant', 0, 'variant', ['variant', 'variant', 'forval']],
    ['A blev bortvalt', 0, 'bortvald', ['bortvald', 'variant', 'forval']],
  ] as const) {
    const klippen = await kortet();
    const [flik1, flik2] = [nyFlik(), nyFlik()];
    await flik1.valj(await visat(klippen[valt]), val);
    await flik2.valj(await visat(klippen[2]), 'forval');
    const fore = await allt();
    assert.equal(await flik1.angra(), true, vad);
    assert.deepEqual([flik1.lage().sist?.hande, flik1.lage().angras, await valen(...klippen)], [KROCK, null, blev], vad);
    assert.deepEqual(await allt(), fore, vad);
  }
  // Listans förval, som dealern inte har någon rad för.
  const [, , c] = await kortet();
  const listans = await nyttKlipp();
  const flik1 = nyFlik();
  await flik1.valj(await visat(listans, { val: 'forval', listans: 'forval' }), 'bortvald');
  await nyFlik().valj(await visat(c), 'forval');
  await flik1.angra();
  assert.deepEqual([flik1.lage().sist?.hande, await valen(listans, c)], [KROCK, ['bortvald', 'forval']]);
});

test('två flikar: blir ett annat klipp förval mitt i Ångra står det kvar, och Ångra säger krock utan att ha skrivit något', async () => {
  const klippen = await kortet();
  let nr = 0;
  // Ångra är en enda begäran, den andra. Allt tas tillbaka eller inget.
  const flik1 = nyFlik(async (skicka) => {
    if (++nr === 2) await nyFlik().valj(await visat(klippen[2]), 'forval');
    return skicka();
  });
  await flik1.valj(await visat(klippen[1]), 'forval');
  const fore = await valen(...klippen);
  await flik1.angra();
  assert.deepEqual([fore, nr, flik1.lage().sist?.hande, await valen(...klippen)], [['variant', 'forval', null], 2, KROCK, ['variant', 'variant', 'forval']]);
});

test('Ångra efter ett tappat svar: samma tryck igen blir klart, men ett nyare förval står kvar', async () => {
  for (const [vad, tappat, nyare, hande, blev] of [
    ['begäran kom aldrig fram', 'begaran', false, ANGRAT, ['forval', 'variant', null]],
    ['svaret kom aldrig fram', 'svaret', false, ANGRAT, ['forval', 'variant', null]],
    ['begäran kom aldrig fram, och C blev förval', 'begaran', true, KROCK, ['variant', 'variant', 'forval']],
    ['svaret kom aldrig fram, och C blev förval', 'svaret', true, KROCK, ['variant', 'variant', 'forval']],
  ] as const) {
    const klippen = await kortet();
    let nr = 0;
    const flik1 = nyFlik(async (skicka) => {
      if (++nr !== 2) return skicka();
      if (tappat === 'svaret') await skicka();
      return tappa();
    });
    await flik1.valj(await visat(klippen[1]), 'forval');
    assert.equal(await flik1.angra(), false, vad);
    if (nyare) await nyFlik().valj(await visat(klippen[2]), 'forval');
    assert.equal(await flik1.angra(), true, vad);
    assert.deepEqual([flik1.lage().sist?.hande, await valen(...klippen)], [hande, blev], vad);
  }
});

test('Ångra går också när listans förval var variant, för att dealern hade ett eget', async () => {
  const [a, , b] = await kortet();
  const flik = nyFlik();
  await flik.valj(await visat(b, { val: 'variant', listans: 'forval' }), 'forval');
  assert.deepEqual(await valen(a, b), ['variant', 'forval']);
  await flik.angra();
  assert.deepEqual([flik.lage().sist?.hande, await valen(a, b)], [ANGRAT, ['forval', 'variant']]);
});

test('två flikar: Godkänn på en rörelse tar inte platsen från ett förval som skärmen inte visade', async () => {
  const [a, , c] = await kortet();
  const d = await nyttKlipp();
  // Kortet har inget förval, och två nya klipp.
  await nyFlik().valj(await visat(a), 'bortvald');
  const nytt = { val: 'bortvald', listans: null, valt: false, granskning: 'ny' };
  const skarmen = [await visat(c, nytt), await visat(d, nytt)] as const;
  await nyFlik().granska(skarmen[1], 'godkand', skarmen);
  const flik = nyFlik();
  await flik.granska(skarmen[0], 'godkand', skarmen);
  assert.deepEqual([flik.lage().sist?.hande, await valen(c, d)], [KROCK, [null, 'forval']]);
  // Sidan läses om, och då syns förvalet.
  await flik.granska(skarmen[0], 'godkand', [skarmen[0], await visat(d)]);
  assert.deepEqual([flik.lage().sist, await valen(c, d)], [null, ['variant', 'forval']]);
});

// Granskningen av ett filmklipp ---------------------------------------------------------------------------------------

async function nyFilmdealer(): Promise<string> {
  const id = randomUUID();
  await laggIn('studio.dealers', { id, kind: 'film', slug: `filmdealer-${id.slice(0, 8)}`, label: `Filmdealer ${id.slice(0, 8)}` });
  return id;
}
/** Ett klipp som ingen har granskat. */
async function nyttFilmklipp(dealer: string): Promise<string> {
  const [id, film] = [randomUUID(), randomUUID()];
  await laggIn('studio.assets', {
    id: film, kind: 'filmklipp', store: 'blob', path: `prov/film/${film}.mp4`, sha256: film.replaceAll('-', '').repeat(2), bytes: 1, content_type: 'video/mp4',
  });
  await laggIn('studio.film_clips', {
    id, dealer_id: dealer, action: 'vila', ...ANKARNA, method: 'docka-filmad', frames: vilan.rutor, fps: LISTA.bilderPerSekund, camera: 'kamera-1',
    table_shape: MATT.form, crop: '{}', transparency: 'mask', generation: 'generation-1', film_asset_id: film,
  });
  return id;
}
async function granska(vem: Vem | null, id: string, kropp: unknown): Promise<Utfall> {
  const svaret = await GRANSKA(new Request(`${URSPRUNG}/api/klipp/${id}/granska`, {
    method: 'POST',
    headers: { cookie: vem ? await kakaFor(vem) : '', origin: URSPRUNG, 'content-type': 'application/json' },
    body: typeof kropp === 'string' ? kropp : JSON.stringify(kropp),
  }), { params: Promise.resolve({ id }) });
  const { kod, ...resten } = (await svaret.json()) as Record<string, unknown>;
  return [svaret.status, kod ?? resten];
}
type Granskat = { review: string; reviewed_by: string | null; reviewed_at: Date | null };
const granskat = async (id: string): Promise<Granskat> =>
  (await admin.query<Granskat>('SELECT review, reviewed_by, reviewed_at FROM studio.film_clips WHERE id = $1', [id])).rows[0]!;
const OGRANSKAT: Granskat = { review: 'pending', reviewed_by: null, reviewed_at: null };

test('bara Scouts utvecklare granskar ett klipp, och vem det var kommer ur sessionen', async () => {
  const dealerId = await nyFilmdealer();
  const klipp = await nyttFilmklipp(dealerId);
  const ratt = { dealerId, sag: 'ny', svar: 'godkand' };
  const fore = await allt();
  // Ett nej säger aldrig om klippet finns eller om kroppen hade rätt form.
  for (const [vem, nej] of [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bLasare', [401, 'ej_inloggad']], ['chef', [403, 'nekad']],
  ] as const) {
    for (const [id, kropp] of [[klipp, ratt], [klipp, { ...ratt, svar: 'underkand' }], [randomUUID(), ratt], [klipp, {}]] as const) {
      assert.deepEqual(await granska(vem, id, kropp), nej, `${vem} ${JSON.stringify(kropp)}`);
    }
    assert.deepEqual(await granskat(klipp), OGRANSKAT, `${vem}`);
  }
  assert.deepEqual(await granska('utvecklare', klipp, ratt), [200, { utfall: 'sparat', granskning: 'godkand' }]);
  const { rows: [konto] } = await admin.query<{ id: string }>('SELECT account_id AS id FROM identity.account_logins WHERE name_key = $1', [NAMN.utvecklare]);
  const { review, reviewed_by } = await granskat(klipp);
  assert.deepEqual([review, reviewed_by], ['approved', konto!.id]);
  // Varken valen eller journalen rörs.
  assert.deepEqual(await allt(), fore);
});

test('godkänt två gånger ändrar en gång, också samtidigt och av någon annan', async () => {
  const dealerId = await nyFilmdealer();
  const klipp = await nyttFilmklipp(dealerId);
  const kropp = { dealerId, sag: 'ny', svar: 'godkand' };
  const svaren = await Promise.all([granska('scout', klipp, kropp), granska('scout', klipp, kropp)]);
  assert.deepEqual(svaren.map(([status, svaret]) => [status, (svaret as { utfall: string }).utfall]).sort(), [[200, 'oforandrat'], [200, 'sparat']]);
  const forst = await granskat(klipp);
  assert.deepEqual([forst.review, forst.reviewed_by], ['approved', ID.konton.scout]);
  assert.deepEqual(await granska('utvecklare', klipp, kropp), [200, { utfall: 'oforandrat', granskning: 'godkand' }]);
  assert.deepEqual(await granskat(klipp), forst);
});

test('har klippet blivit något annat sedan skärmen visade det blir svaret 409, och ett underkänt går att godkänna', async () => {
  const dealerId = await nyFilmdealer();
  const klipp = await nyttFilmklipp(dealerId);
  await granska('scout', klipp, { dealerId, sag: 'ny', svar: 'underkand' });
  const underkant = await granskat(klipp);
  assert.equal(underkant.review, 'rejected');
  for (const sag of ['ny', 'godkand']) {
    assert.deepEqual(await granska('utvecklare', klipp, { dealerId, sag, svar: 'godkand' }), [409, 'inaktuell'], sag);
    assert.deepEqual(await granskat(klipp), underkant, sag);
  }
  assert.deepEqual(await granska('utvecklare', klipp, { dealerId, sag: 'underkand', svar: 'godkand' }), [200, { utfall: 'sparat', granskning: 'godkand' }]);
});

test('en annan dealers klipp, ett okänt klipp och ett id med fel form ger samma saknas', async () => {
  const [dealerId, annan] = [await nyFilmdealer(), await nyFilmdealer()];
  const klipp = await nyttFilmklipp(annan);
  const kropp = { dealerId, sag: 'ny', svar: 'godkand' };
  for (const [id, fraga] of [
    [klipp, kropp], [klipp, { ...kropp, dealerId: randomUUID() }], [randomUUID(), kropp], ['x', kropp], [klipp.toUpperCase(), kropp],
  ] as const) assert.deepEqual(await granska('scout', id, fraga), [404, 'saknas'], `${id} ${JSON.stringify(fraga)}`);
  // En docka har inga filmklipp. Lagringen säger det redan innan den söker klippet.
  assert.deepEqual(await granska('scout', klipp, { ...kropp, dealerId: DEALER }), [422, 'ogiltigt']);
  assert.deepEqual(await granskat(klipp), OGRANSKAT);
});

test('ett okänt fält, ett som saknas och ett okänt ord i granskningen ger 400, och inget sparas', async () => {
  const dealerId = await nyFilmdealer();
  const klipp = await nyttFilmklipp(dealerId);
  const ratt = { dealerId, sag: 'ny', svar: 'godkand' };
  const trasiga: unknown[] = [
    '', '{', '[]', 'null', {}, { ...ratt, av: ID.konton.scout }, { ...ratt, kontoId: ID.konton.scout }, { ...ratt, aktor: ID.konton.scout }, { ...ratt, klippId: klipp },
    { dealerId, svar: 'godkand' }, { dealerId, sag: 'ny' }, { sag: 'ny', svar: 'godkand' }, { ...ratt, sag: 'toString' }, { ...ratt, sag: null }, { ...ratt, svar: 'ny' },
    { ...ratt, svar: 'approved' }, { ...ratt, svar: ['godkand'] }, { ...ratt, dealerId: 'x' }, { ...ratt, dealerId: [dealerId] }, { ...ratt, dealerId: `${dealerId} ` },
  ];
  for (const kropp of trasiga) assert.deepEqual(await granska('scout', klipp, kropp), [400, 'felformad'], JSON.stringify(kropp));
  assert.deepEqual(await granskat(klipp), OGRANSKAT);
  assert.deepEqual(await granska('scout', klipp, ratt), [200, { utfall: 'sparat', granskning: 'godkand' }]);
});

// Flytta över valen ---------------------------------------------------------------------------------------------------

// Sist i filen: härifrån har databasen en låst lista, och då ska en egen dockas egna rörelse vara färdig för att gå att välja.
test('Flytta över valen lägger dealerns val på listans nya klipp, hos den dealern och en enda gång', async () => {
  const lista = { id: fastId('schema', 'standard-1'), version: 2 };
  // Ett förval ur listan i dag, och före det en annan film på samma kort.
  const rad = STANDARD_1.find(({ val, kedja }) => val === 'forval' && kedja.length === 1)!;
  const { handling: action, mal, fran, till } = rad;
  const plats = { action, seat: mal.plats ?? null, hand: mal.hand ?? null, card: mal.kort ?? null, direction: mal.riktning ?? null };
  const [gammalt, nytt] = [randomUUID(), rorelseId(rad)].map((id) => ({ slag: 'rorelse', id, version: 1 })) as unknown as [Ett, Ett];
  const { rows: [fil] } = await admin.query("SELECT id FROM studio.assets WHERE path = 'prov/vila.json'");
  for (const [nr, { id }] of [gammalt, nytt].entries()) {
    await admin.query(
      `INSERT INTO studio.motions (id, slug, label, action, seat, hand, card, direction)
      VALUES ($1, $2, 'Provklipp', $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING`, [id, `provlistan-${nr}`, ...Object.values(plats)],
    );
    await admin.query(
      `INSERT INTO studio.motion_versions (motion_id, version, asset_id, fps, frames, start_anchor, start_anchor_version, end_anchor, end_anchor_version, table_shape, source, rights)
      VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8, $9, 'drawn', 'cleared') ON CONFLICT DO NOTHING`,
      [id, fil!.id, LISTA.bilderPerSekund, rad.rutor, fran.namn, fran.version, till.namn, till.version, MATT.form],
    );
    await laggIn('studio.motion_schedules', { id: lista.id, version: nr + 1, game_kind: 'blackjack', label: 'Provlistan', table_shape: MATT.form });
    await laggIn('studio.motion_schedule_items', {
      schedule_id: lista.id, schedule_version: nr + 1, position: 0, level: rad.niva, required: rad.kravs, motion_id: id, motion_version: 1, choice: 'forval', ...plats,
    });
  }
  const [dealerId, grannen, utan] = [randomUUID(), randomUUID(), randomUUID()];
  for (const id of [dealerId, grannen, utan]) await laggIn('studio.dealers', { id, kind: 'docka', slug: `docka-${id.slice(0, 8)}`, label: 'Docka prov' });
  for (const id of [dealerId, grannen]) {
    await laggIn('studio.clip_choices', {
      dealer_id: id, motion_id: gammalt.id, motion_version: 1, sha256: 'd'.repeat(64), ...plats, start_anchor: fran.namn, end_anchor: till.namn, choice: 'forval',
      steerable: true, description: 'Följer med', revision: 3,
    });
  }

  const forslag = (await lasVilande(studionsPool(), { dealerId, lista })).map(({ rad: { klipp, revision }, forslag: det }) => ({ klipp, revision, till: det!.till }));
  assert.deepEqual(forslag, [{ klipp: gammalt, revision: 3, till: { klipp: nytt, revision: null } }]);
  const kropp = { slag: 'flytta-over', dealerId, forslag };
  const fore = await allt();
  for (const [vad, fel, nej] of [
    ['en annan dealer', { ...kropp, dealerId: utan }, [409, 'inaktuell']], ['en okänd dealer', { ...kropp, dealerId: randomUUID() }, [404, 'saknas']],
    ['en gammal revision', { ...kropp, forslag: [{ ...forslag[0], revision: 2 }] }, [409, 'inaktuell']],
    ['ett annat klipp', { ...kropp, forslag: [{ ...forslag[0], till: { klipp: gammalt, revision: null } }] }, [409, 'inaktuell']],
  ] as const) assert.deepEqual(await spara('scout', fel), nej, vad);
  for (const [vem, nej] of [[null, [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['chef', [403, 'nekad']]] as const) assert.deepEqual(await spara(vem, kropp), nej, `${vem}`);
  // Efter ett nytt paket kan varje val vara utbytt, och alla ska gå i samma begäran, med de längsta talen också.
  const stort = { slag: 'rorelse', version: 2_147_483_647 };
  const manga = Array.from({ length: HOGST_FORSLAG }, () => ({
    klipp: { ...stort, id: randomUUID() }, revision: Number.MAX_SAFE_INTEGER, till: { klipp: { ...stort, id: randomUUID() }, revision: Number.MAX_SAFE_INTEGER },
  }));
  assert.ok(HOGST_FORSLAG >= STANDARD_1.length);
  assert.deepEqual(await spara('scout', { ...kropp, forslag: manga }), [409, 'inaktuell']);
  assert.deepEqual(await spara('scout', { ...kropp, forslag: [...manga.slice(1), ...forslag, ...forslag] }), [422, 'ogiltigt'], 'ett för mycket');
  assert.deepEqual(await allt(), fore);

  const svaren = await Promise.all([spara('utvecklare', kropp), spara('utvecklare', kropp)]);
  assert.deepEqual(svaren.map(([status, svaret]) => [status, (svaret as { utfall: string }).utfall]).sort(), [[200, 'oforandrat'], [200, 'sparat']]);
  for (const [, svaret] of svaren) assert.deepEqual((svaret as { nya: unknown }).nya, [nytt]);
  const efter = (await admin.query(
    'SELECT dealer_id, motion_id, choice, steerable, description, resting, revision::int FROM studio.clip_choices WHERE dealer_id = ANY ($1) ORDER BY motion_id = $2, dealer_id = $3',
    [[dealerId, grannen], nytt.id, dealerId],
  )).rows;
  const somForr = { motion_id: gammalt.id, steerable: true, description: 'Följer med' };
  assert.deepEqual(efter, [
    { ...somForr, dealer_id: grannen, choice: 'forval', resting: false, revision: 3 }, { ...somForr, dealer_id: dealerId, choice: 'variant', resting: true, revision: 4 },
    { ...somForr, dealer_id: dealerId, motion_id: nytt.id, choice: 'forval', resting: false, revision: 1 },
  ]);
  assert.deepEqual(await lasVilande(studionsPool(), { dealerId, lista }), []);
});
