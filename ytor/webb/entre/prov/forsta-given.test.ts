import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FILMSLUT } from '@scout/visning-salong/filmdelar';
import { lotsasrum } from '../../ovning/prov/lotsasrum.ts';
import { skapaForstaGiven } from '../forsta-given.ts';

test('korten delas ut när filmen kommer dit, ett i taget och bara en gång', () => {
  const { salong, gjort } = lotsasrum();
  const given = skapaForstaGiven(salong);
  for (let tid = 0; tid < FILMSLUT; tid += 0.05) given.vid(tid);
  assert.deepEqual(gjort, ['dela A♠', 'dela J♥']);
});

test('den som hoppar till slutet ser korten ligga där', () => {
  const { salong, gjort } = lotsasrum();
  const given = skapaForstaGiven(salong);
  given.vid(FILMSLUT);
  assert.deepEqual(gjort, ['ligger A♠', 'ligger J♥']);
  given.borjaOm();
  given.vid(3);
  given.vid(13);
  assert.deepEqual(gjort.slice(2), ['avbryt och töm', 'dela A♠']);
});
