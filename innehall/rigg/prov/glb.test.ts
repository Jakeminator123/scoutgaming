// Flyttade ur games: kontrollen av en dockas 3D-fil. Här prövas den på provdockan och inte på en riktig docka.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { provdocka, PROVLEDER } from '@scout/prov-klick/provdocka';
import { forScen, kontrolleraHud, kontrolleraLeder } from '../glb.ts';
import { medDokument } from './gor-facit.ts';

type Nod = { name: string; children?: number[]; skin?: number; mesh?: number };

test('en fil utan skelett underkänns även om noderna har rätt namn', () => {
  assert.throws(() => kontrolleraLeder(medDokument(provdocka(), (d) => { delete d.skins; })), /skelett/);
});

test('alla ytor behöver hudvikter som summerar till ett', () => {
  const data = provdocka();
  assert.deepEqual(kontrolleraHud(data), { leder: PROVLEDER.length, ytor: 1, former: 5, exporterbar: false });
  const { doc, slut } = kontrolleraLeder(data);
  const lista = doc.accessors![doc.meshes![0]!.primitives[0]!.attributes['WEIGHTS_0']!]!;
  const forsta = slut + 8 + (doc.bufferViews![lista.bufferView]!.byteOffset ?? 0) + (lista.byteOffset ?? 0);
  const vy = new DataView(data.buffer);
  assert.equal(vy.getFloat32(forsta, true), 1);
  for (const vikt of [-1, 0.5]) {
    vy.setFloat32(forsta, vikt, true);
    assert.throws(() => kontrolleraHud(data), /[Hh]udvikt/);
  }
  const extraYta = medDokument(provdocka(), (d) => { d.meshes[0].primitives.push({ attributes: { POSITION: 0 } }); });
  assert.throws(() => kontrolleraLeder(extraYta), /Alla ytor/);
});

test('ett känt prefix tas bort i scenens kopia, och en led som saknas eller sitter fel underkänns', () => {
  const medPrefix = (andra: (hand: Nod) => void = () => {}) => medDokument(provdocka(), ({ nodes }: { nodes: Nod[] }) => {
    andra(nodes.find((n) => n.name === 'LeftHand')!);
    for (const n of nodes) n.name = `mixamorig:${n.name}`;
  });
  const fil = medPrefix();
  assert.equal(kontrolleraLeder(fil).prefix, true);
  assert.equal(kontrolleraLeder(new Uint8Array(forScen(fil))).prefix, false);
  assert.equal(kontrolleraLeder(fil).prefix, true);
  assert.throws(() => kontrolleraLeder(medPrefix((hand) => { hand.name = 'Annan'; })), /LeftHand/);
  assert.throws(() => kontrolleraLeder(medPrefix((hand) => { hand.children = []; })), /ledkedja/);
});
