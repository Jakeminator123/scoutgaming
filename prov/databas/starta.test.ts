import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { skapaPool } from '@scout/grund-databas';
import { stadaDoda, VARD } from './kluster.ts';
import { rensadMiljo } from './miljo.ts';

const ROLLER = ['migrator', 'spelserver', 'webb', 'studio', 'dealerworker'] as const;
type Besked = Record<(typeof ROLLER)[number] | 'ca', string>;

/** Startar programmet som en annan process gör, med en egen tillfällig mapp så att klustret syns. */
async function startaProgrammet(t: TestContext, argument: string[] = []) {
  const rot = realpathSync(mkdtempSync(join(tmpdir(), 'scout-starta-')));
  const barn = fork(fileURLToPath(new URL('./starta.ts', import.meta.url)), argument, {
    env: { ...rensadMiljo(), TEMP: rot, TMP: rot, TMPDIR: rot }, execArgv: [], stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  const slut = once(barn, 'exit') as Promise<[number | null, string | null]>;
  let utdata = '';
  for (const strom of [barn.stdout, barn.stderr]) strom?.on('data', (bit) => (utdata += bit));
  const meddelanden: unknown[] = [];
  barn.on('message', (meddelande) => meddelanden.push(meddelande));

  /** Bryter kanalen. Slutar processen inte av sig själv dödas den, och slutkoden blir null. */
  const bryt = async (): Promise<number | null> => {
    if (barn.connected) barn.disconnect();
    const klocka = setTimeout(() => barn.kill('SIGKILL'), 60_000);
    const [kod] = await slut;
    clearTimeout(klocka);
    return kod;
  };
  t.after(async () => {
    await bryt();
    stadaDoda(undefined, rot);
    rmSync(rot, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });

  await Promise.race([once(barn, 'message'), slut]);
  assert.equal(meddelanden.length, 1, `inget besked: ${utdata}`);
  const kluster = (): string[] => readdirSync(rot).filter((namn) => namn.startsWith('scout-provkluster-'));
  return { besked: meddelanden[0] as Besked, meddelanden, utdata: () => utdata, kluster, bryt };
}

const svarar = (port: number): Promise<boolean> =>
  new Promise((klar) => {
    const uttag = connect(port, VARD, () => klar(true)).on('error', () => klar(false));
    uttag.on('connect', () => uttag.destroy());
  });

test('beskedet har en adress per roll på den egna datorn, och databasen har grundschemat', async (t) => {
  const { besked, meddelanden, utdata, bryt } = await startaProgrammet(t);
  assert.deepEqual(Object.keys(besked).sort(), ['ca', 'dealerworker', 'migrator', 'spelserver', 'studio', 'webb']);
  for (const roll of ROLLER) {
    const { hostname, username } = new URL(besked[roll]);
    assert.deepEqual({ hostname, username }, { hostname: '127.0.0.1', username: roll });
    const pool = skapaPool({ adress: besked[roll], ca: besked.ca, max: 1 });
    try {
      const { rows } = await pool.query(`SELECT session_user::text AS roll, (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls,
        EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'identity' AND tablename = 'accounts') AS grundschema`);
      assert.deepEqual(rows, [{ roll, tls: true, grundschema: true }]);
    } finally {
      await pool.end();
    }
  }
  await bryt();
  assert.equal(meddelanden.length, 1, 'ett enda meddelande');
  assert.ok(!utdata().includes('postgresql:'), 'ingen adress i utdata');
  for (const roll of ROLLER) assert.ok(!utdata().includes(new URL(besked[roll]).password), 'inget lösenord i utdata');
});

test('med --tom har databasen roller och ägare men inget schema', async (t) => {
  const { besked } = await startaProgrammet(t, ['--tom']);
  const pool = skapaPool({ adress: besked.migrator, ca: besked.ca, max: 1 });
  try {
    const { rows } = await pool.query(`SELECT session_user::text AS roll,
      (SELECT count(*)::int FROM pg_namespace WHERE nspname IN ('identity', 'play', 'publish', 'studio', 'ops')) AS scheman`);
    assert.deepEqual(rows, [{ roll: 'migrator', scheman: 0 }]);
  } finally {
    await pool.end();
  }
});

test('när kanalen bryts slutar processen, och varken servern eller klustrets mapp är kvar', async (t) => {
  const { besked, kluster, bryt } = await startaProgrammet(t);
  const port = Number(new URL(besked.webb).port);
  assert.equal(await svarar(port), true);
  assert.equal(kluster().length, 1);
  assert.equal(await bryt(), 0);
  assert.equal(await svarar(port), false);
  assert.deepEqual(kluster(), []);
});
