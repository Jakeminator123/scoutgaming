// Produktionen byggs aldrig utan vägen till spelservern. Alla andra byggen går, och felet bär aldrig ett värde.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from 'next/constants.js';
import { provaBygget } from '../byggkrav.ts';
import installningar from '../next.config.ts';

const ADRESS = 'https://spelserver.exempel.invalid', HEMLIGHET = 'provets-hemlighet-som-aldrig-syns';
const HEL = { VERCEL_ENV: 'production', SPELSERVER_ADRESS: ADRESS, INGRESS_HEMLIGHET: HEMLIGHET };
const VARIABLER = ['SPELSERVER_ADRESS', 'INGRESS_HEMLIGHET'] as const;

function rensa(): void {
  for (const namn of ['VERCEL_ENV', ...VARIABLER]) delete process.env[namn];
}
rensa();
afterEach(rensa);

/** Felet säger precis de här namnen, och varken felet eller dess spår bär ett värde. */
const stannar = (...borta: string[]) => (fel: Error): boolean => {
  assert.ok(fel.message.endsWith(`: ${borta.join(', ')}`), fel.message);
  for (const varde of [ADRESS, HEMLIGHET]) assert.ok(!String(fel.stack).includes(varde), 'värdet syns i felet');
  return true;
};

test('produktionen stannar när en av spelserverns två inställningar saknas, är tom eller bara är blanksteg', () => {
  assert.doesNotThrow(() => provaBygget(HEL));
  for (const namn of VARIABLER) {
    for (const varde of [undefined, '', '  ']) assert.throws(() => provaBygget({ ...HEL, [namn]: varde }), stannar(namn), `${namn}: ${JSON.stringify(varde)}`);
  }
  assert.throws(() => provaBygget({ VERCEL_ENV: 'production' }), stannar(...VARIABLER));
});

test('förhandsbygget, plattformens utveckling och den egna datorn går utan dem', () => {
  for (const VERCEL_ENV of ['preview', 'development', '', undefined]) assert.doesNotThrow(() => provaBygget({ VERCEL_ENV }), String(VERCEL_ENV));
});

test('Nexts inställningar prövar kravet när Next bygger, och bara då', () => {
  process.env.VERCEL_ENV = 'production';
  process.env.INGRESS_HEMLIGHET = HEMLIGHET;
  assert.throws(() => installningar(PHASE_PRODUCTION_BUILD), stannar('SPELSERVER_ADRESS'));
  for (const fas of [PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_SERVER]) assert.equal(installningar(fas).poweredByHeader, false, fas);
  process.env.SPELSERVER_ADRESS = ADRESS;
  const klar = installningar(PHASE_PRODUCTION_BUILD);
  assert.deepEqual(Object.keys(klar), ['agentRules', 'poweredByHeader', 'experimental', 'outputFileTracingRoot', 'outputFileTracingExcludes', 'headers']);
  assert.ok(!JSON.stringify(klar).includes(HEMLIGHET));
  process.env.VERCEL_ENV = 'preview';
  delete process.env.SPELSERVER_ADRESS;
  assert.equal(installningar(PHASE_PRODUCTION_BUILD), klar);
});
