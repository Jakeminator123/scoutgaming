// Beslutet bakom varje sida i studion: vem som får se, vart de andra går och vad ett fel visar.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { type AktorFor, provaSida } from '@scout/grund-konton';
import { app } from '../miljo.ts';
import { avgor, publikaHuvuden, SCOUTKAKA } from '../sida.ts';
import { SIDOR, type Studiovag } from '../sidor.ts';
import { studioadress } from '../steg.ts';
import { PUBLIK, tomMiljo } from './miljohjalp.ts';

tomMiljo();
process.env.PUBLIK_ADRESS = PUBLIK;

const STEG4 = '/4-gra-studio';
const INLOGGNING = `${PUBLIK}/logga-in?till=%2Fstudio%2F4-gra-studio`;
const huvuden = (vag: string | null, cookie = `${SCOUTKAKA}=x`) => new Headers({ cookie, ...(vag === null ? {} : { 'x-scout-vag': vag }) });
const aldrig = () => assert.fail('databasen ska inte frågas');

test('kakan heter som i grund/konton', () => {
  const kod = readFileSync(join(import.meta.dirname, '../../../grund/konton/kaka.ts'), 'utf8');
  assert.equal(/const NAMN: [^=]*= \{[^}]*\bscout: '([^']+)'/.exec(kod)?.[1], SCOUTKAKA);
});

test('utan Scouts kaka går besökaren till webbens inloggning med hela adressen, och databasen frågas aldrig', async () => {
  for (const cookie of ['', '__Host-bolag=x', `__Host-spelare=x; annat=${SCOUTKAKA}`, `${SCOUTKAKA}x=1`]) {
    assert.deepEqual(await avgor(STEG4, huvuden('/studio/4-gra-studio?okand=1', cookie), PUBLIK, aldrig), { till: INLOGGNING });
  }
  for (const { vag } of SIDOR) {
    const beslut = await avgor(vag, huvuden(studioadress(vag), ''), PUBLIK, aldrig);
    assert.ok('till' in beslut);
    const mal = new URL(beslut.till);
    assert.deepEqual([mal.origin, mal.pathname, [...mal.searchParams]], [PUBLIK, '/logga-in', [['till', studioadress(vag)]]]);
  }
});

test('adressen kommer bara från proxyn: saknas den är det ett fel, och en annan sidas adress nekas', async () => {
  for (const cookie of ['', `${SCOUTKAKA}=x`]) {
    assert.deepEqual(await avgor(STEG4, huvuden(null, cookie), PUBLIK, aldrig), { nej: 'fel' });
    for (const vag of ['', '/studio', '/4-gra-studio', '/studio/4-gra-studio/', '/studio/3-rorelser', '//ond.exempel.invalid', '/studio/studio/4-gra-studio']) {
      assert.deepEqual(await avgor(STEG4, huvuden(vag, cookie), PUBLIK, aldrig), { nej: 'nekad' }, vag);
    }
  }
});

test('en session som inte gäller ger inloggningen, men ett nej eller ett fel gör det aldrig', async () => {
  const svarar = (nej: 'logga_in' | 'nekad' | 'fel') => avgor(STEG4, huvuden('/studio/4-gra-studio'), PUBLIK, async () => ({ nej }));
  assert.deepEqual(await svarar('logga_in'), { till: INLOGGNING });
  assert.deepEqual(await svarar('nekad'), { nej: 'nekad' });
  assert.deepEqual(await svarar('fel'), { nej: 'fel' });
});

test('den som är inloggad får sidan med sin data, och en fråga för mycket i länken tar inte rätten ifrån någon', async () => {
  const aktor = { slag: 'scout', namn: 'Prov' } as AktorFor<'scout'>;
  const provade: string[] = [];
  const fragor = ['', '?', '?utm_source=chatt', '?bakgrund=venedig&utm_source=chatt', '?bord=vinrod&bakgrund=venedig&bord=grafit', '?bord=a%26sko%3Db?c'];
  for (const fraga of fragor) {
    const beslut = await avgor(STEG4, huvuden(`/studio/4-gra-studio${fraga}`), PUBLIK, async (vag) => {
      provade.push(vag.replace('/studio/4-gra-studio', ''));
      return { aktor, data: 7 };
    });
    assert.deepEqual(beslut, { visa: { aktor, data: 7 } });
  }
  assert.deepEqual(provade, ['', '', '', '?bakgrund=venedig', '?bakgrund=venedig&bord=vinrod', '?bord=a%26sko%3Db%3Fc']);
});

test('sidans läsning får bara frågorna i sidans egen rad, en gång var', async () => {
  const aktor = { slag: 'scout', namn: 'Prov' } as AktorFor<'scout'>;
  const fragorna = async (vag: Studiovag, fraga: string) => {
    const beslut = await avgor(vag, huvuden(studioadress(vag) + fraga), PUBLIK, async (_adress, sok) => ({ aktor, data: [...sok] }));
    return 'visa' in beslut ? beslut.visa.data : beslut;
  };
  assert.deepEqual(await fragorna('/3-rorelser/tagningsplan', '?utm_source=chatt&dealer=a%26b&bakgrund=venedig&dealer=c'), [['dealer', 'a&b']]);
  assert.deepEqual(await fragorna('/3-rorelser/tagningsplan', '?bakgrund=venedig'), []);
  // En sida utan egna frågor får aldrig någon.
  assert.deepEqual(await fragorna('/3-rorelser', '?dealer=a'), []);
});

test('publikaHuvuden byter bara värd och protokoll, i en ny kopia', () => {
  const kvar = { cookie: `${SCOUTKAKA}=x`, origin: 'https://ond.exempel.invalid', 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' };
  const inkomna = new Headers({ ...kvar, host: 'studion.example.test', 'x-forwarded-host': 'annan.example.test', 'x-forwarded-proto': 'http' });
  const fore = [...inkomna];
  assert.deepEqual(Object.fromEntries(publikaHuvuden(inkomna, PUBLIK)), {
    ...kvar, host: 'webb.example.test', 'x-forwarded-host': 'webb.example.test', 'x-forwarded-proto': 'https',
  });
  assert.deepEqual([...inkomna], fore);
  assert.equal(publikaHuvuden(new Headers(), 'http://localhost:4550').get('host'), 'localhost:4550');
  assert.equal(publikaHuvuden(new Headers(), 'http://localhost:4550').get('x-forwarded-proto'), 'http');
});

test('grund/konton släpper förbi studions värd först efter publikaHuvuden, men aldrig en annan sajts ursprung', async (t) => {
  const logg = t.mock.method(console, 'error', () => {});
  const prova = (extra: Record<string, string>, skrivOm = true) => {
    const inkomna = new Headers({ cookie: `${SCOUTKAKA}=${'0'.repeat(64)}`, host: 'studion.example.test', 'x-forwarded-host': 'studion.example.test', ...extra });
    return provaSida(app(), SIDOR[4]!.skydd, { huvuden: skrivOm ? publikaHuvuden(inkomna, PUBLIK) : inkomna, vag: '/studio/4-gra-studio' });
  };
  assert.deepEqual(await prova({}, false), { nej: 'nekad' });
  assert.deepEqual(await prova({ origin: 'https://ond.exempel.invalid' }), { nej: 'nekad' });
  assert.deepEqual(await prova({ 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'iframe', 'sec-fetch-mode': 'navigate' }), { nej: 'nekad' });
  assert.equal(logg.mock.callCount(), 0);
  // Begäran är godtagen. Då behövs databasen, och den saknas här. Loggen har bara namnet.
  assert.deepEqual(await prova({}), { nej: 'fel' });
  assert.match(String(logg.mock.calls[0]?.arguments[0]), /STUDIO_DATABAS_URL/);
});
