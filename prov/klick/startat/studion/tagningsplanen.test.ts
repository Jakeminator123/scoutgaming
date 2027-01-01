// Studions tagningsplan, mot en riktig databas: node --test prov/klick/startat/studion/tagningsplanen.test.ts
// Det är sidans eget beslut och egen läsning som körs, genom studions egen miljo.ts och som rollen studio, med riktiga
// inloggningar. Varken webben, studion eller Chrome startas. Räkningen provas i innehall/filmklipp och ytor/studio/prov. Här
// provas vem som kommer in, och vilken dealers uppgifter som läses.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import process from 'node:process';
import { after, test } from 'node:test';
import tls from 'node:tls';
import { pathToFileURL } from 'node:url';
import { type Databaspool, skapaPool, type Tx } from '@scout/grund-databas';
import { type App, provaSida, type Sidkrav, skapaApp, type Yta } from '@scout/grund-konton';
import { MATT } from '@scout/innehall-bord/matt';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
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
/** Ingen server lyssnar här: beslutet körs direkt. */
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

// Före importen: studion läser adressen en gång, och poolen tar Nodes egna certifikat.
tls.setDefaultCACertificates([...tls.getCACertificates('default'), databas.ca]);
for (const namn of ['VERCEL', 'VERCEL_PROJECT_PRODUCTION_URL', 'PORT']) delete process.env[namn];
Object.assign(process.env, { PUBLIK_ADRESS: URSPRUNG, STUDIO_DATABAS_URL: kravEgenDator(databas.studio) });

// Studion är inget paket som andra läser. Därför laddas filerna, och dörrarna står här en gång till. Varje sökväg står hel, så att
// verktyg/ciplan.ts ser den.
const ladda = async <T>(fil: string): Promise<T> => (await import(pathToFileURL(fil).href)) as T;
const VAG = '/3-rorelser/tagningsplan';
type Dealerval = { id: string; namn: string } | null;
type Direktiv = { beskrivning: string | null; stamning: string | null; lugn: boolean };
type Underlag = { dealrar: Dealerval[]; vald: Dealerval | 'saknas'; filmer: { handling: string }[]; kort: unknown[] };
type Plansvar = { vald: Dealerval | 'saknas'; plan: { tagningar: { led: { handling: string; direktiv: Direktiv | null }[] }[] } | null };
type Utfall = { visa: { data: Underlag } } | { till: string } | { nej: string };
const studion = await ladda<{ app(): App; pool(): Databaspool }>(join(import.meta.dirname, '../../../../ytor/studio/miljo.ts'));
pooler.push(studion.pool());
const { SIDOR } = await ladda<{ SIDOR: { vag: string; skydd: Sidkrav<'scout'> }[] }>(join(import.meta.dirname, '../../../../ytor/studio/sidor.ts'));
const { avgor, publikaHuvuden, SCOUTKAKA } = await ladda<{
  avgor(vag: string, huvuden: Headers, publik: string, prova: (adress: string, sok: URLSearchParams) => Promise<unknown>): Promise<Utfall>;
  publikaHuvuden(huvuden: Headers, publik: string): Headers; SCOUTKAKA: string;
}>(join(import.meta.dirname, '../../../../ytor/studio/sida.ts'));
const { lasUnderlaget, planenFor, REGLER } = await ladda<{
  lasUnderlaget(tx: Tx, sok: URLSearchParams): Promise<Underlag>; planenFor(underlag: Underlag): Plansvar; REGLER: { bilderPerSekund: number };
}>(join(import.meta.dirname, '../../../../ytor/studio/tagningsplanen.ts'));
const { skydd } = SIDOR.find(({ vag }) => vag === VAG)!;

// Kontona och sidan ----------------------------------------------------------------------------------------------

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
let lasningar = 0;
/** Som skyddadSida i ytor/studio/sida.ts, men utan Next. */
function oppna(kaka: string, fraga = ''): Promise<Utfall> {
  const huvuden = new Headers({ cookie: kaka, host: 'studion.example.test', 'x-scout-vag': `/studio${VAG}${fraga}` });
  return avgor(VAG, huvuden, URSPRUNG, (vag, sok) =>
    provaSida(studion.app(), skydd, { huvuden: publikaHuvuden(huvuden, URSPRUNG), vag }, (tx) => {
      lasningar += 1;
      return lasUnderlaget(tx, sok);
    }));
}
async function underlaget(fraga = ''): Promise<Underlag> {
  const utfall = await oppna(await kakaFor('utvecklare'), fraga);
  assert.ok('visa' in utfall, JSON.stringify(utfall));
  return utfall.visa.data;
}

// Dealrarna ------------------------------------------------------------------------------------------------------

type Rad = Record<string, unknown>;
const laggIn = async (tabell: string, rad: Rad): Promise<void> => {
  const falt = Object.keys(rad);
  await admin.query(`INSERT INTO ${tabell} (${falt.join(', ')}) VALUES (${falt.map((_, nr) => `$${nr + 1}`).join(', ')})`, Object.values(rad));
};
/** Vilan ur paketets lista. Den behövs i varje runda, så den står i planen tills den är filmad. */
const vilan = LISTA.rader.find(({ handling, mal, fran, till }) =>
  handling === 'vila' && mal === undefined && [fran, till].every((pos) => LISTA.poser[pos]!.ankare === 'A1'))!;
const [FRAN, TILL] = [LISTA.poser[vilan.fran]!, LISTA.poser[vilan.till]!];
const FILM = randomUUID();
await laggIn('studio.assets', { id: FILM, kind: 'filmklipp', store: 'blob', path: 'prov/film/plan.mp4', sha256: 'c'.repeat(64), bytes: 1, content_type: 'video/mp4' });

/** En filmdealer med ett eget klipp och ett eget direktiv på vilan. Klippet är ett svep och gör ingen uppgift klar. */
async function nyFilmdealer(namn: string, status = 'draft'): Promise<{ id: string; namn: string }> {
  const id = randomUUID();
  await laggIn('studio.dealers', { id, kind: 'film', slug: `plan-${id.slice(0, 8)}`, label: namn, status });
  await laggIn('studio.film_clips', {
    dealer_id: id, action: `svep ${namn}`, start_anchor: FRAN.ankare, start_anchor_version: FRAN.version, end_anchor: TILL.ankare, end_anchor_version: TILL.version,
    method: 'docka-filmad', frames: vilan.rutor, fps: LISTA.bilderPerSekund, camera: 'kamera-1', table_shape: MATT.form, crop: '{}', transparency: 'mask',
    generation: 'generation-1', film_asset_id: FILM,
  });
  await laggIn('studio.clip_cards', {
    dealer_id: id, action: 'vila', start_anchor: FRAN.ankare, end_anchor: TILL.ankare, description: `Väntar som ${namn}`, mood: 'lugn', calm: true,
  });
  return { id, namn };
}
const [ANDRA, FORSTA] = [await nyFilmdealer('Provdealer 2'), await nyFilmdealer('Provdealer 1')];
const PENSIONERAD = await nyFilmdealer('Provdealer 3', 'retired');
const LISTAN = [null, FORSTA, ANDRA];

// Proven ---------------------------------------------------------------------------------------------------------

test('bara Scouts utvecklare ser planen, och vid ett nej läses inget', async () => {
  const inloggning = { till: `${URSPRUNG}/logga-in?till=${encodeURIComponent(`/studio${VAG}`)}` };
  const medScoutkaka = (kaka: string): string => `${SCOUTKAKA}=${kaka.split('=')[1]}`;
  const fall: [vem: string, kaka: string, nej: Utfall][] = [
    ['utloggad', '', inloggning],
    ['utloggad med en påhittad kaka', `${SCOUTKAKA}=${'0'.repeat(64)}`, inloggning],
    ['spelaren', await kakaFor('a1'), inloggning],
    ['bolagets admin', await kakaFor('aAdmin'), inloggning],
    ['bolagets läsare', await kakaFor('bLasare'), inloggning],
    // Bolagets giltiga session under Scouts kaknamn.
    ['bolagets admin med Scouts kaka', medScoutkaka(await kakaFor('aAdmin')), inloggning],
    ['chefen, som saknar rätten', await kakaFor('chef'), { nej: 'nekad' }],
  ];
  lasningar = 0;
  for (const fraga of ['', `?dealer=${FORSTA.id}`]) {
    for (const [vem, kaka, nej] of fall) assert.deepEqual(await oppna(kaka, fraga), nej, `${vem} ${fraga}`);
  }
  assert.equal(lasningar, 0);
  // Samma fråga från dem som har rätten. Annars hade nejen ovan kunnat bero på något annat.
  for (const vem of ['utvecklare', 'scout'] as const) assert.ok('visa' in await oppna(await kakaFor(vem), `?dealer=${FORSTA.id}`), vem);
  assert.equal(lasningar, 2);
});

test('den valda dealern får sina egna klipp och direktiv, och utan val gäller en ny dealer', async () => {
  assert.deepEqual(await underlaget(), { dealrar: LISTAN, vald: null, filmer: [], kort: [] });
  for (const dealer of [FORSTA, ANDRA]) {
    const underlag = await underlaget(`?utm_source=chatt&dealer=${dealer.id}`);
    assert.deepEqual([underlag.dealrar, underlag.vald], [LISTAN, dealer]);
    assert.deepEqual(underlag.filmer.map(({ handling }) => handling), [`svep ${dealer.namn}`]);
    assert.equal(underlag.kort.length, 1);
    // Bara vilans kort har ett direktiv, och det är dealerns eget.
    const direktiv = planenFor(underlag).plan!.tagningar.flatMap(({ led }) => led).filter((led) => led.direktiv !== null);
    assert.deepEqual(direktiv.map((led) => [led.handling, led.direktiv]), [['vila', { beskrivning: `Väntar som ${dealer.namn}`, stamning: 'lugn', lugn: true }]]);
  }
  assert.equal(REGLER.bilderPerSekund, LISTA.bilderPerSekund);
});

test('ett okänt id, en docka och en pensionerad dealer ger samma svar och ingen plan', async () => {
  const { rows: [docka] } = await admin.query<{ id: string }>("SELECT id FROM studio.dealers WHERE kind = 'docka' AND status <> 'retired' LIMIT 1");
  for (const id of [randomUUID(), docka!.id, PENSIONERAD.id, 'x', '', `${FORSTA.id}'`]) {
    const underlag = await underlaget(`?${new URLSearchParams({ dealer: id })}`);
    assert.deepEqual(underlag, { dealrar: LISTAN, vald: 'saknas', filmer: [], kort: [] }, id);
    assert.deepEqual(planenFor(underlag), { dealrar: LISTAN, vald: 'saknas', plan: null }, id);
  }
});
