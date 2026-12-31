// Kommandot mot en databas som redan finns, som ledaren kör det: en egen process med webbens adress i miljön, och någon som
// svarar i en terminal. Fallen går i ordning och delar databasen.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { after, before, test } from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import { type Databaspool, provaAdress, skapaPool, transaktion } from '@scout/grund-databas';
import { skapaForstaScoutkonto } from '@scout/grund-databas/installera';
import { lasBolagslobby } from '@scout/grund-publicering';
import { rensadMiljo, startaDatabas } from '../startprogram/databasen.ts';
import type { Databas } from '../startprogram/typer.ts';
import { laggInStartinnehallet } from './startinnehall.ts';

const hemligt = (): string => randomBytes(12).toString('base64url');
const SCOUT = { namn: 'scout-prov', losenord: hemligt() };
const [BOLAGETS, SPELARENS] = [hemligt(), hemligt()];

/**
 * En terminal i kod, som laddas före kommandot. Ett meddelande är det som någon skriver, och CTRL_C är Ctrl+C när ingen fråga
 * är öppen. Som en riktig terminal håller den processen vid liv bara medan en fråga är öppen.
 */
const TERMINAL = `data:text/javascript,${encodeURIComponent(`
  import { PassThrough } from 'node:stream';
  const setRawMode = (ra) => ra ? process.channel?.ref() : process.channel?.unref();
  const inn = Object.assign(new PassThrough(), { isTTY: true, setRawMode });
  Object.defineProperty(process, 'stdin', { value: inn });
  process.stdout.isTTY = true;
  process.on('message', (skrivet) => typeof skrivet === 'string' ? inn.write(skrivet) : process.emit('SIGINT'));
  process.channel.unref();
`)}`;
const CTRL_C = { ctrlC: true };

let databas: Databas;
let agaren: Databaspool;
let mapp: string;

before(async () => {
  databas = await startaDatabas();
  mapp = await mkdtemp(join(tmpdir(), 'scout-demokommando-'));
  await writeFile(join(mapp, 'ca.crt'), databas.ca);
  agaren = skapaPool({ adress: databas.migrator, ca: databas.ca, max: 1, namn: 'demoprov' });
  await skapaForstaScoutkonto(agaren, { anvandarnamn: SCOUT.namn, visningsnamn: 'Scout prov', losenord: SCOUT.losenord });
  const { rows } = await agaren.query<{ id: string }>('SELECT id FROM identity.accounts');
  await laggInStartinnehallet({ databas, kontoId: rows[0]!.id });
});
after(async () => {
  await agaren?.end();
  await databas?.stang();
  if (mapp) await rm(mapp, { recursive: true, force: true });
});

/** Svaret på en fråga. null: frågan ställs en gång till, och samma svar gäller. */
const svaret = (fraga: string): string | null => {
  if (fraga.includes('användarnamn')) return SCOUT.namn;
  if (fraga.includes('Scoutkontots')) return SCOUT.losenord;
  if (fraga.includes('bolagets')) return BOLAGETS;
  return fraga.includes('provspelare') ? SPELARENS : null;
};

type Avbrott = { /** Ctrl+C när texten står i utskriften. Sedan svarar ingen på fler frågor. */ vid: string; /** Kommandot har tagit emot det. */ emottaget(): void };
type Korning = { slutkod: number | null; ut: string; fel: string; fragor: readonly string[] };

/** Inget lösenord, och inget ur adressen utom värden och databasens namn, får stå i det som kommandot skriver. */
async function kor({ adress = databas.webb, avbrott }: { adress?: string; avbrott?: Avbrott } = {}): Promise<Korning> {
  const { vard, databas: namn, port } = provaAdress(adress);
  const barn = spawn(process.execPath, ['--import', TERMINAL, join(import.meta.dirname, '../demo.ts'), '--vard', vard, '--databas', namn], {
    env: { ...rensadMiljo(), SCOUT_WEBB_ADRESS: adress, NODE_EXTRA_CA_CERTS: join(mapp, 'ca.crt') },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true, timeout: 90_000,
  });
  const fragor: string[] = [];
  let [ut, last, senast, avbruten] = ['', 0, '', false];
  barn.stdout!.setEncoding('utf8').on('data', (bit: string) => {
    ut += bit;
    if (avbrott && !avbruten && ut.includes(avbrott.vid)) {
      avbruten = true;
      barn.send(CTRL_C);
    }
    if (avbruten && ut.includes('Stänger …')) avbrott?.emottaget();
    // En fråga är sist i utskriften och slutar med kolon. Den synliga har terminalens styrtecken omkring sig.
    const fraga = /([^\n]+:) $/.exec(stripVTControlCharacters(ut.slice(last)))?.[1];
    if (fraga === undefined || avbruten) return;
    last = ut.length;
    fragor.push(fraga);
    senast = svaret(fraga) ?? senast;
    barn.send(`${senast}\r`);
  });
  const [fel, [slutkod]] = await Promise.all([text(barn.stderr!), once(barn, 'close') as Promise<[number | null]>]);
  const losenordet = new URL(adress).password;
  for (const hemlig of [SCOUT.losenord, BOLAGETS, SPELARENS, losenordet, adress, `:${port}`]) {
    assert.ok(!`${ut}${fel}`.includes(hemlig), 'En hemlighet står i utskriften.');
  }
  return { slutkod, ut, fel, fragor };
}

test('fel lösenord till databasen ger slutkod 1 och bara en fast kod', async () => {
  const adress = new URL(databas.webb);
  adress.password = hemligt();
  const { slutkod, fel, fragor } = await kor({ adress: adress.href });
  assert.deepEqual([slutkod, fel, fragor], [1, 'Det gick inte: otillganglig, 28P01\n', []]);
});

test('en databasfil med en annan text stoppar före den första frågan, och felet räknar upp alla som krävs', async () => {
  // Raderna är fasta, så ägaren stänger av spärren medan de vänds.
  const vand = () => agaren.query(`ALTER TABLE ops.schema_migrations DISABLE TRIGGER USER;
    UPDATE ops.schema_migrations SET checksum = reverse(checksum);
    ALTER TABLE ops.schema_migrations ENABLE TRIGGER USER`);
  await vand();
  try {
    const { slutkod, fel, fragor } = await kor();
    assert.deepEqual([slutkod, fragor], [1, []]);
    assert.match(fel, /annan text i version 001, 010, 030, 032, 033, 040, 060 än/);
  } finally {
    await vand();
  }
});

const lasSpelen = async (bolag: string): Promise<string[]> => (await lasBolagslobby(agaren, bolag)).spel.map(({ namn }) => namn);

test('Ctrl+C mellan frågorna väntar ut steget som pågår, och nästa börjar aldrig', async () => {
  const [last, slapp] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  // Demobordet kan inte sparas förrän kommandot har tagit emot Ctrl+C.
  const laset = transaktion(agaren, async (tx) => {
    await tx.query('LOCK TABLE publish.games IN SHARE MODE');
    last.resolve();
    await slapp.promise;
  });
  await Promise.race([last.promise, laset]);
  const { slutkod, ut, fel } = await kor({ avbrott: { vid: 'är tilldelad', emottaget: slapp.resolve } }).finally(slapp.resolve);
  await laset;
  assert.deepEqual([slutkod, fel], [1, 'Avbrutet. Kommandot går att köra igen.\n']);
  assert.ok(ut.endsWith('Stänger …\n'), 'Inget skrivs ut efter avbrottet.');
  assert.deepEqual([await lasSpelen('scout'), await lasSpelen('provbolaget')], [['Demobordet'], []]);
});

test('en körning till gör klart resten: slutkod 0, ett spel hos vart bolag och en provspelare', async () => {
  const { slutkod, ut, fel, fragor } = await kor();
  assert.deepEqual([slutkod, fel], [0, '']);
  assert.deepEqual(fragor, [
    'Scoutkontots användarnamn:', 'Scoutkontots lösenord:', 'Lösenordet till bolagets konto:',
    'Välj ett lösenord till provspelare, minst 12 tecken:', 'Skriv samma lösenord en gång till:',
  ]);
  assert.match(ut, /\nKlart\. Provspelaren heter provspelare och har lösenordet du skrev in\.\n$/);
  assert.deepEqual([await lasSpelen('scout'), await lasSpelen('provbolaget')], [['Demobordet'], ['Provbordet']]);
});
