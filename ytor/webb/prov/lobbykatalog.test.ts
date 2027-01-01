// Lobbyns läsning: bolagets egna bord, länken till ett bord, och att ett trasigt svar aldrig blir en halv lista.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import type { LobbySpel } from '@scout/grund-publicering/lobbyform';
import { lasEgenlobby, lasScoutlobby, type Lobbykalla, spellank } from '../app/lobby/katalog.ts';

const ID = (nr: number) => `00000000-0000-4000-8000-${String(nr).padStart(12, '0')}`;
const spel = (nr: number, adress: string, val: Record<string, unknown> = {}): LobbySpel => ({
  id: ID(nr), namn: `Bord ${nr}`, spel: 'blackjack', adress, sprak: 'sv', valuta: 'SEK', minMinor: 1000, maxMinor: 50000, stillbild: null, ...val,
});
const bolag = (slug: string) => ({ slug, namn: `Bolag ${slug}` });
const kalla = (svar: Record<string, unknown>, lista: unknown = Object.keys(svar).map(bolag)): Lobbykalla => ({
  bolagslista: async () => lista,
  bolagslobby: async (slug) => ({ bolag: bolag(slug), spel: svar[slug] }),
  finns: async (slug) => slug in svar,
});
const sok = (fraga = '') => new URLSearchParams(fraga);
const tyst = (t: TestContext) => t.mock.method(console, 'error', () => {});

/** Lobbyn när den gick att läsa. */
async function scout(fraga: string, fran: Lobbykalla) {
  const lobby = await lasScoutlobby(sok(fraga), fran);
  assert.ok(lobby.lage === 'klar', lobby.lage);
  return lobby;
}

// Samma adress hos två bolag, och ett bord som bara beta har.
const tva = kalla({ alpha: [spel(1, 'salongen')], beta: [spel(2, 'salongen'), spel(3, 'terrassen')] });

test('två bolag får ha samma adress på sina bord, och länken går till det valda bolagets', async () => {
  const { bolagen, val, trasig } = await scout('bolag=beta&bord=salongen', tva);
  assert.deepEqual(bolagen, [bolag('alpha'), bolag('beta')]);
  assert.deepEqual(val, { bolag: bolag('beta'), spelen: [spel(2, 'salongen'), spel(3, 'terrassen')], spel: spel(2, 'salongen') });
  assert.equal(trasig, false);
  assert.equal(spellank(val!, ID(2)), '/beta/blackjack/salongen');
});

test('ett nytt fält från en nyare server stoppar inte lobbyn och följer aldrig med, men ett trasigt fält stoppar den', async (t) => {
  tyst(t);
  const { val } = await scout('', kalla({ alpha: [spel(1, 'salongen', { hemligt: 'utkast' })] }));
  assert.deepEqual(val?.spelen, [spel(1, 'salongen')]);
  for (const fel of [{ namn: '' }, { adress: '../chef' }, { adress: 'https://prov.example' }, { spel: 'roulette' }, { minMinor: 0 }, { minMinor: 60000 }, { stillbild: '//prov.example/x' }]) {
    assert.deepEqual(await lasScoutlobby(sok(), kalla({ alpha: [spel(1, 'salongen', fel)] })), { lage: 'fel' }, JSON.stringify(fel));
  }
});

test('ett byte av bolag släpper bordet, och ett spel får bara länk hos sitt eget bolag', async () => {
  const { val, trasig } = await scout('bolag=alpha&bord=terrassen', tva);
  assert.deepEqual([val?.bolag.slug, val?.spel, trasig], ['alpha', null, true]);
  const beta = await scout('bolag=beta', tva);
  assert.equal(spellank(val!, ID(3)), null);
  assert.equal(spellank({ bolag: val!.bolag, spelen: [] }, ID(1)), null);
  assert.equal(spellank(beta.val!, ID(3)), '/beta/blackjack/terrassen');
});

test('ett trasigt eller dubbelt svar blir fel, aldrig en kortare lista', async (t) => {
  tyst(t);
  const bra = [spel(1, 'salongen')];
  const fall: [string, Lobbykalla][] = [
    ['samma bolag två gånger', kalla({ alpha: bra }, [bolag('alpha'), bolag('alpha')])],
    ['listan är ett objekt', kalla({ alpha: bra }, { bolag: [bolag('alpha')] })],
    ['listan saknas', kalla({ alpha: bra }, null)],
    ['ett bolag har ett fält för mycket', kalla({ alpha: bra }, [{ ...bolag('alpha'), id: ID(9) }])],
    ['ett bolag heter som en sida', kalla({ alpha: bra }, [bolag('alpha'), bolag('chef')])],
    ['samma spel två gånger', kalla({ alpha: [...bra, spel(1, 'terrassen')] })],
    ['ett av två spel är trasigt', kalla({ alpha: [...bra, { id: ID(2) }] })],
    ['spelen saknas', kalla({ alpha: undefined })],
  ];
  for (const [namn, fran] of fall) assert.deepEqual(await lasScoutlobby(sok('bolag=alpha'), fran), { lage: 'fel' }, namn);
});

test('tomt förblir tomt, i listan och hos ett bolag', async () => {
  assert.deepEqual(await scout('', kalla({})), { lage: 'klar', bolagen: [], val: null, trasig: false });
  const tomt = { bolag: bolag('alpha'), spelen: [], spel: null };
  assert.deepEqual(await scout('', kalla({ alpha: [] })), { lage: 'klar', bolagen: [bolag('alpha')], val: tomt, trasig: false });
  assert.deepEqual(await lasEgenlobby('alpha', sok(), kalla({ alpha: [] })), { lage: 'klar', val: tomt, trasig: false });
});

test('adressen väljer bara det som står där exakt, och säger till när något inte finns', async () => {
  const valet = async (fraga: string) => {
    const { val, trasig } = await scout(fraga, tva);
    return [val?.bolag.slug ?? null, val?.spel?.adress ?? null, trasig];
  };
  assert.deepEqual(await valet(''), [null, null, false]);
  assert.deepEqual(await valet('bolag=beta'), ['beta', null, false]);
  assert.deepEqual(await valet('bolag=beta&bord=terrassen'), ['beta', 'terrassen', false]);
  for (const bord of ['', ID(2), '../salongen', 'Salongen', 'Bord%202']) assert.deepEqual(await valet(`bolag=beta&bord=${bord}`), ['beta', null, true], bord);
  for (const fraga of ['bord=salongen', 'bolag=', 'bolag=gamma', 'bolag=gamma&bord=salongen', 'bolag=Beta']) assert.deepEqual(await valet(fraga), [null, null, true], fraga);
});

test('ett främmande eller borttaget bord byts aldrig mot ett annat, inte ens mot det enda', async () => {
  const ett = kalla({ alpha: [spel(1, 'salongen')] });
  assert.equal((await scout('', ett)).val?.spel?.adress, 'salongen');
  for (const fran of [ett, kalla({ alpha: [] })]) {
    for (const lobby of [await lasScoutlobby(sok('bolag=alpha&bord=terrassen'), fran), await lasEgenlobby('alpha', sok('bord=terrassen'), fran)]) {
      assert.ok(lobby.lage === 'klar');
      assert.deepEqual([lobby.val?.bolag.slug, lobby.val?.spel, lobby.trasig], ['alpha', null, true]);
    }
  }
});
