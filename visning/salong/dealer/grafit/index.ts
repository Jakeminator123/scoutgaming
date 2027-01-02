// Platshållaren: en huggen figur i grafit och elfenben som står bakom bordet tills en riktig dealer är laddad. Allt är räknat i kod.
import { Group, SkinnedMesh, Vector3, type Color, type Object3D } from 'three';
import { skapaSken } from '../sken.ts';
import { skapaRorelser } from '../../rum/rorelse.ts';
import { folj, klamp, mjuk } from '../../rum/tal.ts';
import type { Dealer, Dealerstil, Gest, Handmal, Niva, Punkt, Sida } from '../../typer.ts';
import { skapaBen } from './benen.ts';
import { slaIhop, type Slag } from './bit.ts';
import { byggFigur } from './figur.ts';
import { GREPPEN, VILA, VILA_HOGER, naturligRiktning, nyaVridningar, topparna } from './grepp.ts';
import { handvridningar } from './hand.ts';
import { HUVUDMITT } from './huvud.ts';
import { lutningFor, nyKropp, nyttHandlage, stallBenen, type Handlage } from './hallning.ts';
import { nyttDelat, skapaMaterial, type Figurmaterial } from './material.ts';
import { spridPunkter } from './punkter.ts';
import { iSkivor } from './skivor.ts';


const ljushet = ({ r, g, b }: Color): number => r * 0.21 + g * 0.72 + b * 0.07;
const SPELAREN = new Vector3(0, 0.56, 0);
/** Huvudet hålls aldrig helt rakt, i radianer. */
const HUVUDET_PA_SNED = -0.028;
/** Kortets mitt ligger så här långt framför fingertopparna som håller i det. */
const FRAMFOR = 0.031;

/** Snabb start och långt, lugnt slut, men aldrig ett ryck i första bilden. */
const armkurva = (t: number): number => 1 - (1 - klamp(t) ** 1.4) ** 3;

export async function skapaDealer(val: { niva: Niva; stil: Dealerstil; signal?: AbortSignal }): Promise<Dealer> {
  const { niva, signal } = val;
  const { rot, ben, skelett } = skapaBen();
  const kropp = nyKropp(), sidor: readonly [Handlage, Handlage] = [nyttHandlage(), nyttHandlage()];
  const { bitar, vila } = await iSkivor(byggFigur(niva, skelett, () => {
    stallBenen(ben, kropp, sidor);
    rot.updateMatrixWorld(true);
  }), signal);

  const grupp = new Group();
  grupp.name = 'dealer';
  grupp.add(rot);
  const skenet = skapaSken(), delat = nyttDelat();
  const material = {} as Record<Slag, Figurmaterial>;
  const naten: SkinnedMesh[] = [];
  for (const slag of ['hud', 'tyg', 'har', 'oga'] as const) {
    material[slag] = skapaMaterial(slag, niva, skenet, delat);
    const nat = new SkinnedMesh(await iSkivor(slaIhop(bitar.filter((bit) => bit.slag === slag)), signal), material[slag].material);
    nat.name = `dealer-${slag}`;
    nat.castShadow = slag !== 'oga';
    nat.receiveShadow = true;
    // Armarna når utanför den ruta som nätet räknas ha i vila.
    nat.frustumCulled = false;
    // Filmen kan ändra skenet efter det sista `tick`, så värdena läses när nätet ritas.
    nat.onBeforeRender = () => skenet.tick();
    nat.bind(skelett, grupp.matrixWorld);
    grupp.add(nat);
    naten.push(nat);
  }

  const rorelser = skapaRorelser();
  const gest = { upp: 0, vrid: 0, sned: 0, framat: 0, sover: 0 };
  const blick = SPELAREN.clone(), mot = new Vector3(), mal = new Vector3();
  let ser: Vector3 | null = null, tid = 0, blinkar = 4, lutar = 0, tyngd = 0;

  function stil(ny: Dealerstil): void {
    material.hud.farg.set(ny.hud);
    material.har.farg.set(ny.har);
    material.tyg.farg.set(ny.vast);
    material.tyg.andra.set(ny.skjorta);
    // Fingrarna är doppade i samma färg som det ljusaste av håret och kavajen, så att de syns mot filten och hör ihop med resten.
    const ljusast = ljushet(material.har.farg) > ljushet(material.tyg.farg) ? material.har.farg : material.tyg.farg;
    material.hud.andra.copy(material.hud.farg).lerp(ljusast, 0.9);
    // Ögat är av samma sten som ansiktet, bara ljusare och blankare.
    material.oga.farg.set(ny.hud).multiplyScalar(1.7);
    delat.uAccent.value.set(ny.accent);
  }

  /** Handens mål gäller bordet. Inuti räknas höger hand som en spegelbild av vänster. */
  function hand(sida: Sida, till: Handmal, sekunder: number): Promise<void> {
    const vanster = sida === 'vanster', lage = sidor[vanster ? 0 : 1], tecken = vanster ? 1 : -1;
    const fran = { topp: lage.topp.clone(), riktning: lage.riktning, lut: lage.lut, roll: lage.roll, fingrar: lage.fingrar.map((ett) => ett.clone()) };
    const slut = new Vector3(till.punkt[0] * tecken, till.punkt[1], till.punkt[2]), hallning = GREPPEN[till.grepp ?? 'vila'];
    const riktning = till.riktning === undefined ? naturligRiktning(slut) : till.riktning * tecken;
    const fingrar = nyaVridningar();
    handvridningar(hallning, fingrar);
    const lyft = Math.min(0.055, fran.topp.distanceTo(slut) * 0.2);
    return rorelser.kor(lage, sekunder, (t) => {
      const s = armkurva(t), f = mjuk(t * 1.25);
      lage.topp.lerpVectors(fran.topp, slut, s);
      lage.topp.y += lyft * 4 * s * (1 - s);
      lage.riktning = fran.riktning + (riktning - fran.riktning) * s;
      lage.lut = fran.lut + (hallning.lut - fran.lut) * f;
      lage.roll = fran.roll + (hallning.roll - fran.roll) * f;
      for (let i = 0; i < fingrar.length; i++) lage.fingrar[i]!.copy(fran.fingrar[i]!).slerp(fingrar[i]!, f);
    });
  }

  function gesten(slag: Gest): Promise<void> {
    const noll = (): void => { Object.assign(gest, { upp: 0, vrid: 0, sned: 0, framat: 0, sover: 0 }); };
    noll();
    const dampad = (t: number): number => Math.sin(Math.PI * klamp(t)) ** 1.3;
    if (slag === 'nicka') return rorelser.kor(gest, 1.05, (t) => { gest.upp = 0.17 * Math.sin(Math.PI * 2 * mjuk(t) * 1.5) ** 2 * (1 - 0.45 * t) * (t < 1 ? 1 : 0); });
    if (slag === 'skaka') return rorelser.kor(gest, 1.3, (t) => { gest.vrid = 0.2 * Math.sin(Math.PI * 4 * t) * dampad(t); });
    if (slag === 'bocka') return rorelser.kor(gest, 1.9, (t) => { const s = mjuk(t * 2.4) * (1 - mjuk((t - 0.52) / 0.48)); gest.framat = 0.2 * s; gest.upp = 0.34 * s; });
    return rorelser.kor(gest, 2.6, (t) => {
      const s = 1 - mjuk((t - 0.08) / 0.8);
      gest.sover = s;
      gest.upp = 0.52 * s;
      gest.sned = 0.05 * s;
      gest.framat = 0.05 * s;
    });
  }

  function tick(dt: number): void {
    tid += dt;
    rorelser.tick(dt);
    // Blicken går före och huvudet följer efter, och aldrig längre än en hals räcker.
    blick.lerp(ser ?? SPELAREN, 1 - Math.exp(-dt * 7));
    mot.copy(blick).sub(HUVUDMITT);
    const vrid = klamp(Math.atan2(mot.x, mot.z), -0.95, 0.95), ned = klamp(-Math.atan2(mot.y, Math.hypot(mot.x, mot.z)), -0.3, 0.6);
    kropp.huvudVrid = folj(kropp.huvudVrid, vrid * 0.78 + gest.vrid, gest.vrid === 0 ? 4.2 : 30, dt);
    kropp.huvudUpp = folj(kropp.huvudUpp, ned * 0.58 + gest.upp, gest.upp === 0 ? 4.2 : 30, dt);
    kropp.huvudSned = folj(kropp.huvudSned, -vrid * 0.06 + gest.sned + HUVUDET_PA_SNED, 4, dt) + Math.sin(tid * 0.43) * 0.0006;

    // Andetag, en tyngd som flyttas långsamt, och bålen som följer händerna.
    kropp.andas = Math.sin(tid * 1.45);
    tyngd = Math.sin(tid * 0.31) * 0.6 + Math.sin(tid * 0.17 + 1) * 0.4;
    const langst = Math.max(lutningFor(sidor[0]), lutningFor(sidor[1]));
    lutar = folj(lutar, langst, 9, dt);
    kropp.framat = lutar + gest.framat;
    const drag = sidor[0].topp.z - sidor[1].topp.z;
    kropp.vrid = folj(kropp.vrid, klamp(-drag * 0.28, -0.13, 0.13) + kropp.huvudVrid * 0.08, 6, dt);
    kropp.sidled = folj(kropp.sidled, tyngd * 0.006 - klamp((sidor[0].topp.x - sidor[1].topp.x) * 0.05, -0.03, 0.03), 3, dt);

    // En blinkning då och då. Tiden till nästa varierar utan slump, så att två bilder av samma stund är lika.
    blinkar -= dt;
    if (blinkar < 0) blinkar = 4.5 + 3 * (0.5 + 0.5 * Math.sin(tid * 12.9898));
    const blink = blinkar < 0.16 ? Math.sin((blinkar / 0.16) * Math.PI) : 0;
    // Ögonlocken följer med när blicken går ned mot bordet.
    kropp.lock = Math.max(blink, mjuk(gest.sover * 1.4), klamp((ned - kropp.huvudUpp) * 1.2, 0, 0.34));
    delat.uGlodstyrka.value = 1 - 0.75 * gest.sover;
    // Ögonen tar det sista av vägen som huvudet inte tog.
    delat.uBlick.value.set(klamp(vrid - kropp.huvudVrid, -0.4, 0.4), klamp(-(ned - kropp.huvudUpp), -0.3, 0.25), 1).normalize();

    stallBenen(ben, kropp, sidor);
    delat.uRak.value.set(sidor[0].rak, sidor[1].rak);
    // Sedda uppifrån lutar brynen inåt och ser stränga ut. De rätas när huvudet böjs.
    delat.uBryn.value = mjuk(kropp.huvudUpp / 0.3);
  }

  const topp = new Vector3(), ut = new Vector3(), upp = new Vector3(), tvars = new Vector3();
  function grepp(sida: Sida, objekt: Object3D): void {
    const vanster = sida === 'vanster', lage = sidor[vanster ? 0 : 1];
    ut.set(0, 0, 1).applyQuaternion(lage.vridning);
    upp.set(0, 1, 0).applyQuaternion(lage.vridning);
    // Kortet ligger an mot undersidan av pek- och långfingret, och tummen håller emot från andra sidan.
    topparna(lage.fingrar, topp).applyQuaternion(lage.vridning).add(lage.handled).addScaledVector(ut, FRAMFOR).addScaledVector(upp, -0.0002);
    if (!vanster) {
      topp.x *= -1;
      ut.x *= -1;
      upp.x *= -1;
    }
    // Baksidan uppåt: kortets framsida pekar ned längs handens plan.
    upp.negate();
    tvars.crossVectors(upp, ut);
    objekt.position.copy(topp);
    objekt.matrix.makeBasis(tvars, upp, ut);
    objekt.quaternion.setFromRotationMatrix(objekt.matrix);
  }

  stil(val.stil);
  tick(0);
  return {
    grupp, sken: skenet.sken, huvud: HUVUDMITT.toArray() as unknown as Punkt, stil, hand, tick, grepp, gest: gesten,
    async vila(sekunder) {
      await Promise.all((['vanster', 'hoger'] as const).map((sida) => {
        const { punkt, riktning } = sida === 'vanster' ? VILA : VILA_HOGER, tecken = sida === 'vanster' ? 1 : -1;
        return hand(sida, { punkt: [punkt.x * tecken, punkt.y, punkt.z], grepp: 'vila', riktning: riktning * tecken }, sekunder);
      }));
    },
    se(till) {
      if (!till) ser = null;
      else if ('isVector3' in till) ser = mal.copy(till);
      else ser = mal.set(till[0], till[1], till[2]);
    },
    punkter: (antal) => spridPunkter(antal, bitar, vila, (slag, ton, ut: Color) => ut.copy(material[slag].farg).lerp(material[slag].andra, ton)),
    slapp() {
      rorelser.hoppa();
      for (const nat of naten) nat.geometry.dispose();
      for (const ett of Object.values(material)) ett.material.dispose();
      skelett.dispose();
      grupp.removeFromParent();
    },
  };
}
