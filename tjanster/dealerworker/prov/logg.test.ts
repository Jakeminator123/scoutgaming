// Loggen: ett namn, en adress eller ett fel i vilket fält som helst når aldrig raden.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FELKODER, JOBBLAGEN, JOBBTYPER } from '@scout/grund-jobb/typer';
import { skapaLogg } from '../logg.ts';
import { HANDELSER, type Logg, LOGGKODER } from '../typer.ts';

const NU = new Date('2026-01-02T03:04:05.678Z');
const JOBB = '00000000-0000-4000-8000-000000000101';
const FALTEN = ['jobb', 'typ', 'forsok', 'lage', 'kod', 'antal'] as const;

/** Skriver en rad förbi typen, som ett fel i en jobbkod hade gjort. */
function rad(handelse: unknown, falt?: unknown): { text: string; last: Record<string, unknown> } {
  const rader: string[] = [];
  (skapaLogg((text) => rader.push(text), () => NU) as (h: unknown, f?: unknown) => void)(handelse, falt);
  assert.equal(rader.length, 1);
  assert.doesNotMatch(rader[0]!, /[\r\n]/);
  return { text: rader[0]!, last: JSON.parse(rader[0]!) as Record<string, unknown> };
}

const FEL = Object.assign(new Error('hemligt om person A'), { kod: 'hemligt', jobb: 'hemligt', detail: 'hemligt' });
const GIFT: readonly unknown[] = [
  'hemligt om person A',
  ['postgresql://dealerworker', 'hemligt@db.example.test/scout'].join(':'),
  `${JOBB}\nhemligt`,
  `hemligt ${JOBB}`,
  'okant hemligt',
  { toString: () => JOBB, text: 'hemligt' },
  { toJSON: () => 'hemligt' },
  ['okant', 'hemligt'],
  FEL,
];

test('en rad bär tiden, händelsen och de fält som skickades', () => {
  const falt = { jobb: JOBB, typ: 'baka-rorelser', forsok: 2, lage: 'queued', kod: 'lagring', antal: 0 };
  assert.deepEqual(rad('jobb_misslyckat', falt).last, { tid: NU.toISOString(), handelse: 'jobb_misslyckat', ...falt });
  assert.deepEqual(rad('startad').last, { tid: NU.toISOString(), handelse: 'startad' });
  assert.deepEqual(rad('startad', { jobb: undefined }).last, { tid: NU.toISOString(), handelse: 'startad' });
});

test('alla händelser, typer, lägen och koder ur listorna går fram', () => {
  for (const handelse of HANDELSER) assert.equal(rad(handelse).last.handelse, handelse);
  for (const typ of JOBBTYPER) assert.equal(rad('startad', { typ }).last.typ, typ);
  for (const lage of JOBBLAGEN) assert.equal(rad('startad', { lage }).last.lage, lage);
  for (const kod of [...FELKODER, ...LOGGKODER]) assert.equal(rad('startad', { kod }).last.kod, kod);
});

test('fri text, en adress eller ett fel blir okant i varje fält', () => {
  for (const gift of GIFT) {
    for (const namn of FALTEN) {
      const { text, last } = rad('startad', { [namn]: gift });
      assert.equal(last[namn], 'okant', `${namn}: ${text}`);
      assert.doesNotMatch(text, /hemligt|person|example/);
    }
    const { text, last } = rad(gift);
    assert.equal(last.handelse, 'okant');
    assert.doesNotMatch(text, /hemligt|person|example/);
  }
});

test('ett tal är helt och inte negativt, och ett värde ur fel lista duger inte', () => {
  for (const namn of ['forsok', 'antal']) {
    for (const tal of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 60, '3', null]) assert.equal(rad('startad', { [namn]: tal }).last[namn], 'okant');
  }
  assert.deepEqual(rad('lagring', { typ: 'queued', lage: 'lagring', kod: 'startad', jobb: 7 }).last, {
    tid: NU.toISOString(), handelse: 'okant', jobb: 'okant', typ: 'okant', lage: 'okant', kod: 'okant',
  });
});

test('ett fält som inte finns i listan skrivs inte, inte ens namnet', () => {
  const { text, last } = rad('krasch', { fel: 'hemligt', 'hemligt om person A': 1, message: FEL.message, kod: 'okant' });
  assert.deepEqual(Object.keys(last), ['tid', 'handelse', 'kod']);
  assert.doesNotMatch(text, /hemligt|person/);
});

test('ett helt fel i stället för fält ger bara okant, och null fäller inte loggen', () => {
  const { text } = rad('krasch', FEL);
  assert.doesNotMatch(text, /hemligt|person/);
  assert.deepEqual(rad('krasch', null).last, { tid: NU.toISOString(), handelse: 'krasch' });
});

test('utan en egen klocka skrivs tiden nu', () => {
  const rader: string[] = [];
  const logg: Logg = skapaLogg((text) => rader.push(text));
  const fore = Date.now();
  logg('startad');
  const tid = Date.parse((JSON.parse(rader[0]!) as { tid: string }).tid);
  assert.ok(tid >= fore && tid <= Date.now());
});
