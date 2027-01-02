// Delen Klippen på tagningens sida, ritad som servern skickar den. Trycket och omladdningen provas i prov/klick/startat/studion.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Kaplage, tillTal } from '@scout/innehall-filmklipp/kapskal';
import { createElement } from 'react';
import type { Jobbuppgift } from '../../../../../delar/jobblage.ts';
import { rita } from '../../../../../prov/rita.ts';
import type { Kapning, Ledrad, Oppnad } from '../../../../../tagningen.ts';
import { jobb as jobbord } from '../../../../../texter/jobb.ts';
import { tagning as allaOrd } from '../../../../../texter/tagning.ts';

const { Klippen } = await import('../klippen.tsx');
const ord = allaOrd.klippen;
const DEALER = '00000000-0000-4000-8000-000000000001';

/** Påhittade handlingar och ankare, så att inget hänger på listans namn. */
const led = (nr: number, handling: string, mal: Partial<Ledrad> = {}): Ledrad =>
  ({ forsta: nr * 10, sista: nr * 10 + 10, handling, plats: null, hand: null, kort: null, riktning: null, fran: 'x', till: 'y', ...mal });
const SNITT = [led(0, 'vila'), led(1, 'ge-kort', { plats: 3, hand: 1, kort: 2 }), led(2, 'ge-kort', { plats: 5, hand: 1, kort: 1 })];

const INGET: Kapning = { hinder: null, jobb: null, klart: false, rader: [] };
const jobbet = (lage: Jobbuppgift['lage'], resten: Partial<Jobbuppgift> = {}): Jobbuppgift => ({
  id: 'jobb-1', typ: 'kapa-tagning', lage, framsteg: null, fel: null, avbryts: false, skapad: '2027-01-01T00:00:00.000Z', slut: null, ...resten,
});
function visa(kapning: Partial<Kapning>, { osparat = false }: { osparat?: boolean } = {}) {
  const tagning = { id: 'tagning-1', version: 2, snitt: SNITT, kapning: { ...INGET, ...kapning } } as unknown as Oppnad;
  const html = rita(createElement(Klippen, { dealer: DEALER, tagning, osparat, upptagen: false }));
  return { html, text: html.replaceAll(/<[^>]+>/g, '|'), knappar: [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, vad, namn]) => ({ namn, last: vad!.includes('aria-disabled="true"') })) };
}
const talen = (klara: number, alla: number, skal: Kaplage['skal'] = {}) => tillTal({ satt: 1, klara, alla, skal });
const GOR = { namn: ord.knapp, last: false };

test('knappen finns bara utan hinder, och är låst med en mening när ett streck är osparat', () => {
  assert.deepEqual(visa({}).knappar, [GOR]);
  const last = visa({}, { osparat: true });
  assert.deepEqual(last.knappar, [{ ...GOR, last: true }]);
  assert.ok(last.text.includes(ord.osparat));
  assert.ok(!visa({}).text.includes(ord.osparat));
  for (const hinder of ['inte-gron', 'fel-form', 'kort-syns', 'inget-snitt'] as const) {
    const { knappar, text } = visa({ hinder });
    assert.deepEqual(knappar, [], hinder);
    assert.ok(text.includes(ord.hinder[hinder]), hinder);
  }
});

test('förloppet räknar delarna och står i stället för knappen, och säger från början att räkningen kommer sedan', () => {
  const { html, text, knappar } = visa({ jobb: jobbet('running', { framsteg: { steg: 'x', tal: talen(1, 3, { 3: 'utan-spar' }) } }) });
  assert.match(html, /<progress[^>]*value="1"[^>]*max="3"|<progress[^>]*max="3"[^>]*value="1"/);
  assert.ok(text.includes(ord.gors) && text.includes(ord.antal(1, 3)));
  assert.deepEqual(knappar.map(({ namn }) => namn), [jobbord.avbryt]);
  for (const lage of ['queued', 'running'] as const) assert.ok(visa({ jobb: jobbet(lage) }).text.includes(ord.vantar), lage);
});

test('ett misslyckat arbete säger aldrig att klippen är klara, och går att försöka igen', () => {
  for (const lage of ['failed', 'cancelled'] as const) {
    const { text, knappar } = visa({ jobb: jobbet(lage, { fel: 'tidsgrans', slut: '2027-01-01T00:01:00.000Z' }), rader: [{ led: 1, granskning: 'ny', skal: null }] });
    assert.ok(text.includes(ord.gorsInte), lage);
    assert.ok(!text.includes(jobbord.lagen.succeeded), lage);
    assert.deepEqual(knappar, [{ namn: ord.igen, last: false }], lage);
    // Det som hann bli ett klipp finns på kartan ändå.
    assert.ok(text.includes(ord.granskad.ny), lage);
  }
});

test('varje del har sitt läge eller sitt skäl, och bara ett klipp leder till dealerns karta', () => {
  const rader: Kapning['rader'] = [{ led: 1, granskning: 'ny', skal: null }, { led: 2, granskning: 'underkand', skal: null }, { led: 3, granskning: null, skal: 'utan-spar' }];
  const { html, text, knappar } = visa({ jobb: jobbet('succeeded'), rader });
  const raderna = html.split('<li').slice(1);
  assert.deepEqual(raderna.length, 3);
  for (const [nr, rad] of raderna.entries()) assert.ok(rad.includes(allaOrd.ledet(SNITT[nr]!)), String(nr));
  assert.deepEqual(raderna.map((rad) => rad.includes(`href="/studio/3-rorelser?dealer=${DEALER}"`)), [true, true, false]);
  assert.ok(raderna[1]!.includes(ord.granskad.underkand) && raderna[2]!.includes(ord.skal['utan-spar']));
  // Spåret kan komma senare, så det går att trycka igen.
  assert.deepEqual(knappar, [{ namn: ord.igen, last: false }]);
  assert.ok(text.includes(ord.utanSpar) && text.includes(ord.omKartan));
  assert.ok(!text.includes(ord.ingetNytt), 'sägs först efter ett tryck');

  const klart = visa({ jobb: jobbet('succeeded'), klart: true, rader: rader.slice(0, 2) });
  assert.deepEqual(klart.knappar, []);
  assert.ok(!/spelar(?:e|na)/i.test(klart.text), 'inget lovar att klippet syns hos spelarna');
});

test('den som vill göra om ett klipp får veta att strecken ska flyttas och sparas, också när det inte finns någon knapp', () => {
  const gjort: Kapning['rader'] = [{ led: 1, granskning: 'ny', skal: null }];
  for (const [vad, kapning, knapp] of [
    ['allt är gjort', { klart: true, rader: gjort }, false], ['inget gick att göra', { klart: true, rader: [{ led: 1, granskning: null, skal: 'hal' }] }, false],
    ['en del är kvar', { rader: [...gjort, { led: 2, granskning: null, skal: 'utan-spar' }] }, true],
  ] as const satisfies readonly (readonly [string, Partial<Kapning>, boolean])[]) {
    const { text, knappar } = visa({ jobb: jobbet('succeeded'), ...kapning });
    assert.ok(text.includes(ord.nya), vad);
    assert.deepEqual([knappar.length > 0, text.includes(ord.allt)], [knapp, !knapp], vad);
    // Strecket är flyttat men inte sparat: då är det nästa steg, och det sägs också när knappen är borta.
    const osparat = visa({ jobb: jobbet('succeeded'), ...kapning }, { osparat: true }).text;
    assert.ok(osparat.includes(ord.osparat) && !osparat.includes(ord.nya), vad);
  }
  assert.ok(!visa({}).text.includes(ord.nya), 'före det första trycket finns inget att göra om');
});
