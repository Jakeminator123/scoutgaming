// Beslutet bakom varje skyddad sida: vem som får se, vem som går till inloggningen och vad ett fel visar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { provaSida, type Aktor, type BolagsAktor } from '@scout/grund-konton';
import { KAKNAMN } from '../kakor.ts';
import { app } from '../miljo.ts';
import { egenAdress, hittaSida } from '../adress.ts';
import { avgor, inloggade } from '../sida.ts';
import { SIDOR } from '../sidor.ts';

const BOLAGET = { vag: '/spelbolag/[bolag]', sok: ['flik'], yta: 'operator' } as const;
const kaka = `${KAKNAMN.operator}=x`;
const huvuden = (vag: string | null, cookie = kaka) => new Headers({ cookie, ...(vag === null ? {} : { 'x-scout-vag': vag }) });
const aldrig = () => assert.fail('databasen ska inte frågas');
const tillbaka = (beslut: object): string | null => {
  assert.ok('till' in beslut && typeof beslut.till === 'string', JSON.stringify(beslut));
  const mal = new URL(beslut.till, 'https://prov.exempel.invalid');
  assert.equal(mal.origin, 'https://prov.exempel.invalid');
  assert.equal(mal.pathname, '/logga-in');
  assert.deepEqual([...mal.searchParams.keys()], ['till']);
  return mal.searchParams.get('till');
};

test('utan ytans kaka går besökaren till inloggningen, och databasen frågas aldrig', async () => {
  for (const cookie of ['', `${KAKNAMN.scout}=x`, `${KAKNAMN.player}=x; annat=${KAKNAMN.operator}`]) {
    assert.equal(tillbaka(await avgor(BOLAGET, huvuden('/spelbolag/nord', cookie), aldrig)), '/spelbolag/nord');
  }
});

test('till är alltid sidans egen adress, utan okända eller dubbla sökfrågor', async () => {
  const till = async (vag: string) => tillbaka(await avgor(BOLAGET, huvuden(vag, ''), aldrig));
  assert.equal(await till('/spelbolag/nord?flik=team'), '/spelbolag/nord?flik=team');
  assert.equal(await till('/spelbolag/nord?flik=a%26till%3D%2Fchef&till=https://ond.exempel.invalid&nyckel=x'), '/spelbolag/nord?flik=a%26till%3D%2Fchef');
  assert.equal(await till('/spelbolag/nord?flik=a&flik=b'), '/spelbolag/nord');
});

test('adressen kommer bara från proxyn: saknas den är det ett fel, och en annan sidas adress nekas', async () => {
  assert.deepEqual(await avgor(BOLAGET, huvuden(null), aldrig), { nej: 'fel' });
  assert.deepEqual(await avgor(BOLAGET, huvuden(null, ''), aldrig), { nej: 'fel' });
  for (const vag of ['/chef', '//ond.exempel.invalid', 'https://ond.exempel.invalid/spelbolag/nord', '/spelbolag', '/spelbolag/', '/spelbolag/nord/team', '']) {
    for (const cookie of ['', kaka]) assert.deepEqual(await avgor(BOLAGET, huvuden(vag, cookie), aldrig), { nej: 'nekad' }, vag);
  }
});

test('en session som inte gäller ger inloggningen, men ett nej eller ett fel blir aldrig inloggning', async () => {
  const svarar = (nej: 'logga_in' | 'nekad' | 'fel') => avgor(BOLAGET, huvuden('/spelbolag/nord'), async () => ({ nej }));
  assert.equal(tillbaka(await svarar('logga_in')), '/spelbolag/nord');
  assert.deepEqual(await svarar('nekad'), { nej: 'nekad' });
  assert.deepEqual(await svarar('fel'), { nej: 'fel' });
});

test('den som är inloggad får sidan med sin egen data, och hela adressen prövas', async () => {
  const aktor = { slag: 'operator', namn: 'Provbolaget' } as BolagsAktor;
  const provade: string[] = [];
  const beslut = await avgor(BOLAGET, huvuden('/spelbolag/nord?okand=1'), async (vag) => {
    provade.push(vag);
    return { aktor, data: [1, 2] };
  });
  assert.deepEqual(beslut, { visa: { aktor, data: [1, 2] } });
  assert.deepEqual(provade, ['/spelbolag/nord?okand=1']);
});

test('med en kaka men utan databas är svaret alltid ett fel, aldrig en sida eller inloggningen', async (t) => {
  for (const namn of ['PUBLIK_ADRESS', 'WEBB_DATABAS_URL']) delete process.env[namn];
  const logg = t.mock.method(console, 'error', () => {});
  const krav = { yta: 'scout', vy: 'chef', ratt: 'oversikt.lasa' } as const;
  const fraga = new Headers({ cookie: `${KAKNAMN.scout}=${'0'.repeat(64)}`, 'x-scout-vag': '/chef' });
  const beslut = await avgor({ vag: '/chef', sok: [], yta: 'scout' }, fraga, (vag) => provaSida(app(), krav, { huvuden: fraga, vag }));
  assert.deepEqual(beslut, { nej: 'fel' });
  assert.match(String(logg.mock.calls[0]?.arguments[0]), /WEBB_DATABAS_URL/);
});

test('ett led bakom en platshållare är aldrig en punkt, en kodning eller ett snedstreck', () => {
  assert.equal(egenAdress(BOLAGET, '/spelbolag/Nord.a_b~c-1?flik=x'), '/spelbolag/Nord.a_b~c-1?flik=x');
  for (const led of ['', '.', '..', '%2e%2e', 'a%2Fb', 'a b', 'a\\b', 'a#b', 'a;b', 'a@b', 'å', 'a\n', '[bolag]']) {
    assert.equal(egenAdress(BOLAGET, `/spelbolag/${led}`), null, JSON.stringify(led));
  }
});

test('ett fast led går före en platshållare, och bara listans sidor hittas', () => {
  const rad = (vag: string) => ({ vag, sok: [], skydd: 'oppen' }) as const;
  const rader = [rad('/[bolag]/spel'), rad('/[bolag]/[bord]'), rad('/lobby/[bord]'), rad('/lobby/spel')];
  for (const lista of [rader, rader.toReversed()]) {
    const vag = (adress: string) => hittaSida(adress, lista)?.rad.vag;
    assert.deepEqual(['/lobby/spel', '/lobby/x', '/nord/spel', '/nord/x'].map(vag), ['/lobby/spel', '/lobby/[bord]', '/[bolag]/spel', '/[bolag]/[bord]']);
  }
  assert.equal(hittaSida('/spelbolag/nord?okand=1')?.adress, '/spelbolag/nord');
  for (const adress of ['', '/chef/', '/chef/okand', '//chef', 'https://ond.exempel.invalid/chef']) assert.equal(hittaSida(adress), null, adress);
});

test('inloggade frågar databasen bara för en yta vars kaka finns, med kravet ur sidlistan', async () => {
  const med = (...ytor: (keyof typeof KAKNAMN)[]) => new Headers({ cookie: ytor.map((yta) => `${KAKNAMN[yta]}=x`).join('; ') });
  assert.deepEqual(await inloggade(new Headers(), aldrig), []);
  assert.deepEqual(await inloggade(new Headers({ cookie: `annat=${KAKNAMN.scout}` }), aldrig), []);
  const krav: unknown[] = [];
  const roller = { scout: 'admin', operator: undefined, player: undefined };
  const alla = await inloggade(med('player', 'scout', 'operator'), async (ett) => {
    krav.push(ett);
    return { aktor: { slag: ett.yta, roll: roller[ett.yta] } as unknown as Aktor };
  });
  assert.deepEqual(alla, [{ yta: 'scout', vyer: ['chef', 'utvecklare'] }, { yta: 'operator', vyer: [] }, { yta: 'player', vyer: [] }]);
  assert.deepEqual(krav, [SIDOR.find(({ vag }) => vag === '/logga-in/roll')?.skydd, { yta: 'operator' }, { yta: 'player' }]);
  krav.length = 0;
  await inloggade(med('operator'), async (ett) => (krav.push(ett), { nej: 'logga_in' }));
  assert.deepEqual(krav, [{ yta: 'operator' }]);
});

test('en session som inte gäller, ett nej eller ett fel räknas som utloggad och kastar aldrig', async (t) => {
  const fraga = new Headers({ cookie: `${KAKNAMN.scout}=x; ${KAKNAMN.operator}=x` });
  for (const nej of ['logga_in', 'nekad', 'fel']) assert.deepEqual(await inloggade(fraga, async () => ({ nej })), []);
  assert.deepEqual(await inloggade(fraga, async ({ yta }) => {
    if (yta === 'scout') throw new Error('prov');
    return { aktor: { slag: yta } as Aktor };
  }), [{ yta: 'operator', vyer: [] }]);
  // Den riktiga vägen, utan databas.
  const logg = t.mock.method(console, 'error', () => {});
  assert.deepEqual(await inloggade(new Headers({ cookie: `${KAKNAMN.scout}=${'0'.repeat(64)}` })), []);
  assert.equal(logg.mock.callCount(), 1);
});
