import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Rad } from '@scout/grund-databas';
import { provaBakgrund } from '@scout/innehall-bakgrunder/kontroll';
import { provaBord, provaTillbehor } from '@scout/innehall-bord/kontroll';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { fixturrader } from './innehall.ts';

const TABELLER = fixturrader({ salt: '', hash: '' });

function rader(tabell: string): readonly Rad[] {
  const funna = TABELLER.filter((t) => t.tabell === tabell).flatMap((t) => t.rader);
  assert.ok(funna.length > 0, `${tabell} saknar rader.`);
  return funna;
}

/** Filens adress, som en sida skulle få den. En fil som inte finns i registret ger undefined, och då nekar formatet. */
function adress(id: unknown): string | undefined {
  const fil = rader('studio.assets').find((rad) => rad.id === id);
  return fil && `/${String(fil.path)}`;
}

test('bordet går genom formatet', () => {
  for (const { id, label, table_shape, felt, print, surface } of rader('studio.table_designs')) {
    assert.deepEqual(provaBord({ id, namn: label, form: table_shape, filt: felt, tryck: print, tra: surface }), []);
  }
});

test('skon, slasken och stolen går genom formatet', () => {
  const tillbehor = rader('studio.table_props');
  for (const { id, label, kind, table_shape } of tillbehor) {
    assert.deepEqual(provaTillbehor({ id, namn: label, slag: kind, form: table_shape }), []);
  }
  assert.deepEqual(tillbehor.map(({ kind }) => kind).sort(), ['sko', 'slask', 'stol']);
});

test('bakgrunderna går genom formatet', () => {
  for (const rad of rader('studio.backgrounds')) {
    const visning = {
      slag: rad.kind,
      bild: adress(rad.asset_id),
      telefonbild: rad.mobile_asset_id === undefined ? null : adress(rad.mobile_asset_id),
      horisont: rad.horizon,
      ljusstyrka: rad.brightness,
      oskarpa: rad.blur,
      vridning: rad.rotation,
      speglad: rad.mirrored,
      ljus: rad.light,
    };
    assert.deepEqual(provaBakgrund({ id: rad.id, namn: rad.label, visning, ursprung: { kalla: rad.source, licens: rad.licence } }), []);
  }
});

test('allt med en bordsform har formen i måtten', () => {
  const former = TABELLER.flatMap((t) => t.rader.flatMap((rad) => ('table_shape' in rad ? [`${t.tabell}: ${String(rad.table_shape)}`] : [])));
  const tabeller = ['motion_versions', 'motion_schedules', 'table_designs', 'table_props'];
  assert.deepEqual([...new Set(former)].sort(), tabeller.map((namn) => `studio.${namn}: ${MATT.form}`).sort());
});

test('varje scen har en sko, en slask och en stol', () => {
  const tillbehor = rader('studio.table_props');
  const slag = new Map(tillbehor.map(({ id, kind }) => [id, kind]));
  for (const { shoe_id, discard_id, chair_asset_id } of rader('studio.scene_versions')) {
    assert.deepEqual([slag.get(shoe_id), slag.get(discard_id)], ['sko', 'slask']);
    // Scenen pekar på stolens fil, och exakt ett tillbehör har den.
    assert.deepEqual(tillbehor.filter(({ asset_id }) => asset_id === chair_asset_id).map(({ kind }) => kind), ['stol']);
  }
});

test('varje scen är gjord för måtten och platserna i innehall/bord, och för sin dockas rigg', () => {
  const riggar = new Map(rader('studio.rigs').map(({ id, name }) => [id, name]));
  const dockor = new Map(rader('studio.dealer_versions').map(({ dealer_id, rig_id }) => [dealer_id, riggar.get(rig_id)]));
  for (const { dealer_id, placement } of rader('studio.scene_versions')) {
    assert.deepEqual(placement, { riggversion: dockor.get(dealer_id), mattversion: MATT.version, platsversion: PLATSVERSION });
  }
});
