// En liten 3D-fil som följer bordets format: bara filten, platt på y = 0 och lika stor som måtten. Den riktiga ligger aldrig i Git.
import { Document, NodeIO } from '@gltf-transform/core';
import { MATT } from '@scout/innehall-bord/matt';

const STEG = 64;

/** `namn` hamnar i filen, så två namn ger två olika filer som båda duger. `hojd` lyfter filten, och då duger filen inte. */
export async function skrivBordsfil({ namn = 'bord', material = 'filt', hojd = 0 } = {}): Promise<Uint8Array> {
  const { mitt: [x, , z], radie, bakkant } = MATT.filt;
  const start = Math.asin((bakkant - z) / radie);
  const bagen = Array.from({ length: STEG + 1 }, (_, i) => {
    const vinkel = start + ((Math.PI - 2 * start) * i) / STEG;
    return [x + radie * Math.cos(vinkel), hojd, z + radie * Math.sin(vinkel)];
  });
  const dok = new Document();
  const lager = dok.createBuffer();
  const yta = dok.createPrimitive()
    .setMaterial(dok.createMaterial(material))
    .setAttribute('POSITION', dok.createAccessor().setBuffer(lager).setType('VEC3').setArray(new Float32Array([[x, hojd, bakkant], ...bagen].flat())))
    .setIndices(dok.createAccessor().setBuffer(lager).setType('SCALAR').setArray(
      new Uint16Array(Array.from({ length: STEG }, (_, i) => [0, i + 2, i + 1]).flat())));
  dok.createScene(namn).addChild(dok.createNode(namn).setMesh(dok.createMesh(namn).addPrimitive(yta)));
  return new NodeIO().writeBinary(dok);
}
