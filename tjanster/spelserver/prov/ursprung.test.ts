// Den publika adressen som kanalens enda ursprung, och det som kanalen får av tjänsten: poolen, klockan och loggen.
// Siffran före ett fall är raden i det gamla provet, test/rooms/shared-room-origins.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Databaspool } from '@scout/grund-databas';
import { skyddad } from '@scout/grund-konton/kanal';
import { skapaKanal } from '../kanal/ursprung.ts';
import { ANSLUTNINGSVAG, INGRESS, KOMMANDOVAG, MOTOR, PUBLIK, sparradPool, START, tvattade } from './hjalp.ts';

const KAKA = `__Host-spelare=${'c'.repeat(64)}`;

/** Kanalen, och det den skriver i loggen. */
function kanalen({ publikAdress = PUBLIK, pool = sparradPool() }: { publikAdress?: string; pool?: Databaspool } = {}) {
  const rader: Record<string, unknown>[] = [];
  const kanal = skapaKanal({ ingress: { ...INGRESS, publikAdress }, pool, klocka: { nu: () => START }, logga: (rad) => void rader.push(rad) });
  return { kanal, rader };
}

test('45: bara en begäran från den publika adressen släpps förbi, och ingen fråga når databasen före det', async () => {
  const pool = sparradPool();
  const { kanal, rader } = kanalen({ pool });
  assert.equal(kanal.ursprung, PUBLIK);
  const status = async (metod: string, huvuden: Record<string, string>) => {
    const verk = skyddad(kanal, { yta: 'player' }, async () => assert.fail('ingen är inloggad'));
    const vag = metod === 'GET' ? ANSLUTNINGSVAG : KOMMANDOVAG;
    return (await verk(new Request(PUBLIK + vag, { method: metod, headers: tvattade(huvuden), ...(metod === 'GET' ? {} : { body: '{}' }) }))).status;
  };
  for (const metod of ['GET', 'POST']) {
    assert.equal(await status(metod, {}), 401, 'rätt ursprung, men ingen kaka');
    for (const origin of ['https://annan.example.test', MOTOR, 'null', `${PUBLIK}.annan.test`]) {
      assert.equal(await status(metod, { origin, cookie: KAKA }), 403, `${metod} ${origin}`);
    }
    // Värden i begäran flyttar aldrig ursprunget.
    assert.equal(await status(metod, { host: 'annan.example.test', origin: 'https://annan.example.test', cookie: KAKA }), 403);
  }
  assert.deepEqual([pool.fragor, rader], [[], []]);
});

test('81: en adress som inte är exakt ett ursprung ger ingen kanal', () => {
  for (const publikAdress of [
    `${PUBLIK}/`, '', 'spel.example.test', `${PUBLIK}/spela`, `${PUBLIK}?a=1`, `${PUBLIK}:443`, 'https://SPEL.example.test', 'ftp://spel.example.test', 'null',
  ]) {
    assert.throws(() => kanalen({ publikAdress }), { message: 'Den publika adressen är inte exakt ett ursprung.' }, publikAdress);
  }
  assert.equal(kanalen({ publikAdress: 'http://127.0.0.1:4100' }).kanal.ursprung, 'http://127.0.0.1:4100');
});

test('kontona får tjänstens klocka, och ett fel i databasen blir en rad utan kakan', async () => {
  const fragor: (readonly unknown[] | undefined)[] = [];
  const pool: Databaspool = {
    ...sparradPool(),
    query: async (_sql, varden) => {
      fragor.push(varden);
      throw new Error(`databasen svarade inte på ${KAKA}`);
    },
  };
  const { kanal, rader } = kanalen({ pool });
  const verk = skyddad(kanal, { yta: 'player' }, async () => assert.fail('ingen är inloggad'));
  const svar = await verk(new Request(PUBLIK + ANSLUTNINGSVAG, { headers: tvattade({ cookie: KAKA }) }));
  assert.equal(svar.status, 503);
  assert.deepEqual(fragor.map((varden) => varden?.at(-1)), [new Date(START)]);
  assert.deepEqual(rader.map(({ slag }) => slag), ['konto_fel']);
  const { rad } = rader[0]!;
  assert.ok(typeof rad === 'string' && JSON.parse(rad).vag === ANSLUTNINGSVAG, String(rad));
  assert.ok(!rad.includes('c'.repeat(64)));
});
