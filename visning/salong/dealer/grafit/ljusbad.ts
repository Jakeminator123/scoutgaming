// Ljusbadet: figuren badas i mjukt studioljus en gång, när den byggs. För varje riktning som ljuset kommer ifrån läggs figurens punkter i ett
// rutnät sett från ljuset, och en punkt som ligger bakom en annan i samma ruta är skuggad. Många riktningar ger mjuka skuggor.
import { Vector3 } from 'three';

/** Lamporna som badas in, i samma riktningar som rummets. `vidd` är hur stor lampan är, i radianer från mitten till kanten. */
export const LAMPOR = {
  nyckel: { mot: new Vector3(-0.52, 0.6, 0.72).normalize(), vidd: 0.42, stralar: 16 },
  hoger: { mot: new Vector3(0.5, 0.06, -0.94).normalize(), vidd: 0.45, stralar: 10 },
  vanster: { mot: new Vector3(-0.66, 0.06, -0.8).normalize(), vidd: 0.45, stralar: 10 },
} as const;
const HIMMEL = 44;
const GULDVINKEL = Math.PI * (3 - Math.sqrt(5));

type Strale = { readonly mot: Vector3; readonly kanal: number; readonly styrka: number };

/** Riktningarna: en hel himmel som är ljusast uppifrån, och en solfjäder runt varje lampa. */
function stralar(lampor: boolean): Strale[] {
  const ut: Strale[] = [];
  for (let i = 0; i < HIMMEL; i++) {
    const y = 1 - (2 * (i + 0.5)) / HIMMEL, r = Math.sqrt(1 - y * y), v = i * GULDVINKEL;
    ut.push({ mot: new Vector3(Math.cos(v) * r, y, Math.sin(v) * r), kanal: 0, styrka: 0.3 + 0.7 * Math.min(1, Math.max(0, (y + 0.7) / 1.4)) });
  }
  if (!lampor) return ut;
  for (const [nr, { mot, vidd, stralar: antal }] of Object.values(LAMPOR).entries()) {
    const x = new Vector3(0, 1, 0).cross(mot).normalize(), y = mot.clone().cross(x);
    for (let i = 0; i < antal; i++) {
      const r = Math.tan(vidd) * Math.sqrt((i + 0.5) / antal), v = i * GULDVINKEL;
      ut.push({ mot: mot.clone().addScaledVector(x, Math.cos(v) * r).addScaledVector(y, Math.sin(v) * r).normalize(), kanal: nr + 1, styrka: 1 });
    }
  }
  return ut;
}

/** Punkterna som badas: läget och normalen i vila, och fyra tal per punkt där ljuset gångras in. */
export type Badare = { readonly lagen: Float32Array; readonly normaler: Float32Array; readonly ljus: Float32Array };

/** Badar alla på en gång, så att de skuggar varandra. `ruta` är rutnätets ruta i meter och behöver vara större än avståndet mellan punkterna. */
export function* bada(badare: readonly Badare[], ruta: number, lampor: boolean): Generator<void, void> {
  const antal = badare.reduce((s, b) => s + b.lagen.length / 3, 0);
  const lagen = new Float32Array(antal * 3), normaler = new Float32Array(antal * 3);
  let fran = 0;
  for (const b of badare) {
    lagen.set(b.lagen, fran * 3);
    normaler.set(b.normaler, fran * 3);
    fran += b.lagen.length / 3;
  }
  const lagst = new Vector3(Infinity, Infinity, Infinity), hogst = lagst.clone().negate(), p = new Vector3();
  for (let i = 0; i < antal; i++) {
    p.fromArray(lagen, i * 3);
    lagst.min(p);
    hogst.max(p);
  }
  const mitt = lagst.clone().add(hogst).multiplyScalar(0.5), radie = hogst.distanceTo(lagst) / 2;
  const sida = Math.ceil((2 * radie) / ruta) + 2;
  for (let i = 0; i < antal; i++) p.fromArray(lagen, i * 3).sub(mitt).toArray(lagen, i * 3);
  const narmast = new Float32Array(sida * sida), rutor = new Int32Array(antal), djup = new Float32Array(antal);
  const fatt = new Float32Array(antal * 4), mojligt = new Float32Array(antal * 4);

  const u = new Vector3(), v = new Vector3();
  for (const { mot, kanal, styrka } of stralar(lampor)) {
    u.set(Math.abs(mot.y) > 0.9 ? 1 : 0, Math.abs(mot.y) > 0.9 ? 0 : 1, 0).cross(mot).normalize();
    v.crossVectors(mot, u);
    narmast.fill(-Infinity);
    // Det här är det varmaste i hela bygget, så talen ligger i egna variabler.
    const { x: mx, y: my, z: mz } = mot, { x: ux, y: uy, z: uz } = u, { x: vx, y: vy, z: vz } = v;
    for (let i = 0, k = 0; i < antal; i++, k += 3) {
      const x = lagen[k]!, y = lagen[k + 1]!, z = lagen[k + 2]!;
      // Talen är aldrig mindre än noll, så `| 0` är detsamma som att runda nedåt.
      const r = (((x * ux + y * uy + z * uz + radie) / ruta) | 0) + (((x * vx + y * vy + z * vz + radie) / ruta) | 0) * sida;
      const d = x * mx + y * my + z * mz;
      rutor[i] = r;
      djup[i] = d;
      if (d > narmast[r]!) narmast[r] = d;
    }
    for (let i = 0, k = 0; i < antal; i++, k += 3) {
      const mots = normaler[k]! * mx + normaler[k + 1]! * my + normaler[k + 2]! * mz;
      // Nycklarna ska synas också på ytor som är på väg att vända sig bort, för där är skuggans kant.
      const vikt = kanal === 0 ? mots : mots + 0.25;
      if (vikt <= 0) continue;
      const lutar = Math.max(0.2, mots), egen = ruta * (0.6 + Math.sqrt(1 - Math.min(1, lutar * lutar)) / lutar);
      const skymd = (narmast[rutor[i]!]! - djup[i]! - egen) / ruta;
      const ser = skymd <= 0 ? 1 : skymd >= 1 ? 0 : 1 - skymd;
      fatt[i * 4 + kanal]! += vikt * styrka * ser;
      mojligt[i * 4 + kanal]! += vikt * styrka;
    }
    yield;
  }
  // En yta som vänder sig från en lampa vet inget om den. Där räknas lampan som synlig, för en hand kan vändas upp mot den senare.
  const nog = [1, LAMPOR.nyckel.stralar, LAMPOR.hoger.stralar, LAMPOR.vanster.stralar].map((antalet, kanal) => antalet * (kanal === 0 ? 0.01 : 0.3));
  fran = 0;
  for (const b of badare) {
    for (let i = 0; i < b.ljus.length; i++) {
      const hel = mojligt[fran * 4 + i]!;
      if (hel > 0) b.ljus[i]! *= 1 - Math.min(1, hel / nog[i % 4]!) * (1 - fatt[fran * 4 + i]! / hel);
    }
    fran += b.lagen.length / 3;
  }
}
