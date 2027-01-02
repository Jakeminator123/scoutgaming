// Lampan över roulettebordet, och skuggan som skålen kastar i dess ljus.
import { SpotLight } from 'three';
import type { Niva } from '../typer.ts';
import { HJULMITT } from './falt.ts';
import { SKALKANT } from './profil.ts';

const FRAN = [HJULMITT[0] + 0.2, 2, HJULMITT[2] + 0.74] as const;
const MOT = [HJULMITT[0] + 0.48, 0, HJULMITT[2]] as const;
/** Höjden där skålen är som bredast. */
const BREDAST = 0.09;
const BORT = BREDAST / (FRAN[1] - BREDAST);

/** Skålens skugga på filten: en cirkel som är lite större än skålen och ligger bort från lampan. */
export const SKALSKUGGA = {
  x: HJULMITT[0] + (HJULMITT[0] - FRAN[0]) * BORT, z: HJULMITT[2] + (HJULMITT[2] - FRAN[2]) * BORT, radie: SKALKANT.radie * (1 + BORT),
} as const;

/** Ljuset räcker precis ned till filten: annars speglar det sig i golvet framför bordet. */
export function skapaLampan(niva: Niva): SpotLight {
  const lampa = new SpotLight(0xfff7ee, 33, 3.1, 0.62, 0.95, 1.4);
  lampa.position.set(...FRAN);
  lampa.target.position.set(...MOT);
  lampa.castShadow = niva === 'full';
  lampa.shadow.mapSize.setScalar(1024);
  lampa.shadow.bias = -0.0006;
  lampa.shadow.normalBias = 0.004;
  lampa.shadow.radius = 4;
  lampa.shadow.camera.near = 0.9;
  return lampa;
}
