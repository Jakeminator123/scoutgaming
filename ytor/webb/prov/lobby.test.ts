// Lobbyn som helhet: utan konto, utan inställningar, med bolagen isär och utan ord som bara vi förstår.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PubliceringsFel } from '@scout/grund-publicering';
import { lasEgenlobby, lasLobbylage, lasScoutlobby, type Lobbykalla, spellank } from '../app/lobby/katalog.ts';
import { egenvag, lobbyvag } from '../app/lobby/lobbyval.ts';
import { SIDOR } from '../sidor.ts';
import { entre } from '../texter/spelare/entre.ts';
import { lobby as ord } from '../texter/spelare/lobby.ts';
import { databasadress, tomMiljo } from './miljohjalp.ts';

tomMiljo();

const BOLAG = ['alpha', 'beta'];
const svar = (slug: string) => ({
  bolag: { slug, namn: `Bolag ${slug}` },
  spel: ['ett', 'tva'].map((bord, nr) => ({
    id: `00000000-0000-4000-8000-00000000000${BOLAG.indexOf(slug) * 2 + nr}`,
    namn: `${slug} ${bord}`, spel: 'blackjack', adress: `${slug}-${bord}`, sprak: 'sv', valuta: 'SEK', minMinor: 1000, maxMinor: 50000, stillbild: null,
  })),
});

/** En hel lobby med två bolag. fragade är det som lästes, i ordning. */
function provkalla(annat: Partial<Lobbykalla> = {}): { kalla: Lobbykalla; fragade: string[] } {
  const fragade: string[] = [];
  const hel: Lobbykalla = {
    bolagslista: async () => BOLAG.map((slug) => svar(slug).bolag),
    bolagslobby: async (slug) => svar(slug),
    finns: async () => true,
    ...annat,
  };
  return {
    fragade,
    kalla: {
      bolagslista: () => (fragade.push('listan'), hel.bolagslista()),
      bolagslobby: (slug) => (fragade.push(slug), hel.bolagslobby(slug)),
      finns: (slug) => hel.finns(slug),
    },
  };
}
/** Sökfrågan i en adress, så som sidan får den. */
const sokI = (vag: string) => new URL(vag, 'https://prov.example').searchParams;

test('valet följer med i adressen, från lobbyn hela vägen till spelbordet', async () => {
  const { kalla } = provkalla();
  const scout = await lasScoutlobby(sokI(lobbyvag({ bolag: 'beta', bord: 'beta-tva' })), kalla);
  const egen = await lasEgenlobby('beta', sokI(egenvag('beta', 'beta-tva')), kalla);
  assert.ok(scout.lage === 'klar' && egen.lage === 'klar' && scout.val);
  assert.deepEqual(scout.val, egen.val);
  assert.equal(egen.val.spel?.adress, 'beta-tva');
  assert.equal(spellank(egen.val, egen.val.spel!.id), '/beta/blackjack/beta-tva');
});

test('inget konto behövs, och bara det valda bolaget läses', async () => {
  const rader = SIDOR.filter(({ vag }) => vag === '/lobby' || vag === '/[bolag]');
  assert.deepEqual(rader.map(({ vag, sok, skydd }) => [vag, [...sok], skydd]), [['/lobby', ['bolag', 'bord'], 'oppen'], ['/[bolag]', ['bord'], 'oppen']]);
  const inget = provkalla();
  await lasScoutlobby(sokI('/lobby'), inget.kalla);
  assert.deepEqual(inget.fragade, ['listan']);
  const valt = provkalla();
  await lasScoutlobby(sokI('/lobby?bolag=beta'), valt.kalla);
  assert.deepEqual(valt.fragade, ['listan', 'beta']);
});

test('ett bolag som stängs medan lobbyn läses försvinner ur listan, och inget annat väljs i stället', async () => {
  const stangt = { bolagslobby: async () => { throw new PubliceringsFel('saknas'); } };
  const lobby = await lasScoutlobby(sokI('/lobby?bolag=alpha'), provkalla(stangt).kalla);
  assert.deepEqual(lobby, { lage: 'klar', bolagen: [svar('beta').bolag], val: null, trasig: true });
  // Det var förvalt, så besökaren valde aldrig något som försvann.
  const ensamt = provkalla({ ...stangt, bolagslista: async () => [svar('alpha').bolag] });
  assert.deepEqual(await lasScoutlobby(sokI('/lobby'), ensamt.kalla), { lage: 'klar', bolagen: [], val: null, trasig: false });
});

test('faller en av läsningarna blir hela svaret fel, och loggen får bara felets kod', async (t) => {
  const logg = t.mock.method(console, 'error', () => {});
  const hemligt = databasadress('webb');
  const kastar = async () => { throw new Error(hemligt); };
  const fall: Partial<Lobbykalla>[] = [
    { bolagslista: kastar },
    { bolagslobby: kastar },
    { bolagslobby: async () => { throw new PubliceringsFel('lagring', { orsak: new Error(hemligt) }); } },
    { bolagslista: async () => { throw new PubliceringsFel('saknas'); } },
    { bolagslobby: async () => svar('alpha') },
    { bolagslobby: async () => ({}) },
  ];
  for (const annat of fall) assert.deepEqual(await lasScoutlobby(sokI('/lobby?bolag=beta'), provkalla(annat).kalla), { lage: 'fel' });
  assert.deepEqual(
    logg.mock.calls.map(({ arguments: rad }) => rad),
    ['okant', 'okant', 'lagring', 'saknas', 'okant', 'okant'].map((kod) => [`Lobbyn kunde inte läsas: ${kod}`]),
  );
  // Bolagets egen lobby skriver samma rad.
  logg.mock.resetCalls();
  assert.deepEqual(await lasEgenlobby('beta', sokI('/beta'), provkalla(fall[2]).kalla), { lage: 'fel' });
  assert.deepEqual(logg.mock.calls.map(({ arguments: rad }) => rad), [['Lobbyn kunde inte läsas: lagring']]);
});

test('hälsans läge läser listan och ett bolags spelbord, en gång var, och ett fel i något av dem är fel', async (t) => {
  const logg = t.mock.method(console, 'error', () => {});
  const kastar = async () => { throw new PubliceringsFel('lagring'); };
  const stangt = async () => { throw new PubliceringsFel('saknas'); };
  const ensamt = async () => [svar('alpha').bolag];
  const fall: [Partial<Lobbykalla>, string, string[]][] = [
    [{}, 'klar', ['listan', 'alpha']],
    [{ bolagslobby: kastar }, 'fel', ['listan', 'alpha']],
    [{ bolagslista: kastar }, 'fel', ['listan']],
    [{ bolagslista: ensamt }, 'klar', ['listan', 'alpha']],
    [{ bolagslista: ensamt, bolagslobby: kastar }, 'fel', ['listan', 'alpha']],
    // Bolaget stängdes mellan läsningarna, och inget bolag har något öppet.
    [{ bolagslobby: stangt }, 'klar', ['listan', 'alpha']],
    [{ bolagslista: async () => [] }, 'klar', ['listan']],
  ];
  for (const [nr, [annat, lage, lasta]] of fall.entries()) {
    const { kalla, fragade } = provkalla(annat);
    assert.deepEqual([await lasLobbylage(kalla), fragade], [lage, lasta], `fall ${nr}`);
  }
  assert.deepEqual(logg.mock.calls.map(({ arguments: rad }) => rad), Array(3).fill(['Lobbyn kunde inte läsas: lagring']));
  assert.equal(await lasLobbylage(null), 'stangd');
});

test('utan inställning är Scouts lobby stängd och inget bolag finns, och det som saknas står i loggen en gång', async (t) => {
  const logg = t.mock.method(console, 'error', () => {});
  const bada = async () => [await lasScoutlobby(sokI('/lobby?bolag=alpha')), await lasEgenlobby('alpha', sokI('/alpha'))];
  try {
    for (let nr = 0; nr < 3; nr++) assert.deepEqual(await bada(), [{ lage: 'stangd' }, { lage: 'saknas' }]);
    // En av två räcker inte, och ett trasigt värde räknas som saknat. Det är en ny orsak, och värdet skrivs aldrig.
    Object.assign(process.env, { PUBLIK_ADRESS: 'https://prov.exempel.invalid', WEBB_DATABAS_URL: databasadress('migrator') });
    for (let nr = 0; nr < 3; nr++) assert.deepEqual(await bada(), [{ lage: 'stangd' }, { lage: 'saknas' }]);
  } finally {
    tomMiljo();
  }
  assert.deepEqual(logg.mock.calls.map(({ arguments: rad }) => rad), ['PUBLIK_ADRESS, WEBB_DATABAS_URL', 'WEBB_DATABAS_URL'].map((namn) => [`Webben är inte klar. Saknas eller är fel: ${namn}`]));
});

test('bolagets lobby läser aldrig spelborden på en adress som inget bolag har, och går uppslaget sönder är det fel, aldrig saknas', async (t) => {
  const logg = t.mock.method(console, 'error', () => {});
  const okand = provkalla({ finns: async () => false });
  assert.deepEqual([await lasEgenlobby('alpha', sokI('/alpha'), okand.kalla), okand.fragade], [{ lage: 'saknas' }, []]);
  assert.equal(logg.mock.callCount(), 0);
  const trasig = provkalla({ finns: async () => { throw new PubliceringsFel('lagring'); } });
  assert.deepEqual(await lasEgenlobby('alpha', sokI('/alpha'), trasig.kalla), { lage: 'fel' });
  // Lagret kan säga att bolaget är öppet efter att det har stängts. Då avgör databasen.
  const nyssStangt = provkalla({ bolagslobby: async () => { throw new PubliceringsFel('saknas'); } });
  assert.deepEqual(await lasEgenlobby('alpha', sokI('/alpha'), nyssStangt.kalla), { lage: 'saknas' });
});

test('ett bolags lobby läser aldrig listan och nämner aldrig ett annat bolag', async () => {
  const { kalla, fragade } = provkalla();
  for (const fraga of ['/alpha', '/alpha?bord=beta-ett']) {
    const lobby = await lasEgenlobby('alpha', sokI(fraga), kalla);
    assert.equal(lobby.lage, 'klar');
    assert.doesNotMatch(JSON.stringify(lobby), /beta/);
  }
  assert.deepEqual(fragade, ['alpha', 'alpha']);
});

test('orden publicerad, katalog och rum syns aldrig i lobbyn', () => {
  const vara = /publi(?:c|sh)|[ck]atalog|(?<!\p{L})r(?:um|oom)(?!\p{L}{4})/iu;
  for (const rad of ['Publicerade spelbord', 'Spelkatalogen', 'Välj rum', 'Rummet är stängt', 'Choose a room', 'Published']) assert.match(rad, vara);
  const texter: string[] = [];
  const samla = (varde: unknown): void => {
    if (typeof varde === 'string') texter.push(varde);
    else if (typeof varde === 'function') samla(varde('Provbolaget', 'Provbolaget'));
    else Object.values(varde as object).forEach(samla);
  };
  samla([ord, entre]);
  assert.ok(texter.length > 60, `${texter.length} texter`);
  for (const text of texter) assert.doesNotMatch(text, vara);
  assert.deepEqual([ord.sv.bolagetsBord('Alpha')[0], ord.sv.bolagetsBord('Provhus')[0], ord.en.bolagetsBord('Provhus')[0]], ['Alphas', 'Provhus', 'Provhus’']);
});
