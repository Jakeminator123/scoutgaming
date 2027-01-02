// Alla delar av figuren: huden, håret och plaggen. De byggs i vila, binds till skelettets ben och får ljuset inbakat.
import { Vector3, type Matrix4 } from 'three';
import { byggArm, byggManschett, byggResar, skapaArmlinje, type Armlinje } from './arm.ts';
import { byggFluga } from './fluga.ts';
import { byggHand, byggNaglar } from './hand.ts';
import { byggHar } from './har.ts';
import { byggHuvud, malaAnsikte } from './huvud.ts';
import { byggKrage } from './krage.ts';
import { byggOra } from './ora.ts';
import type { Pass } from './pass.ts';
import { steg } from './rakning.ts';
import { BEN, tillHoger, type Hallning } from './rigg.ts';
import { fargsatt, halighet, ljusIn, skapaLjusrum, type Ton } from './skugga.ts';
import { HUVUD } from './stomme.ts';
import { byggFicka, byggFramstycke, byggKnappar, byggRygg, byggSkjorta, byggSlag } from './vast.ts';
import { bind, spegla, type Rutnat, type Yta } from './yta.ts';

/** Delarna efter vad de är gjorda av. Det som delar material blir ett enda nät. */
export type Gods = 'hud' | 'har' | 'skjorta' | 'vast' | 'satang' | 'accent';

// Skuggan i porslin är varm, i vitt tyg sval och i svart ull bara mörkare.
const TONER: Readonly<Record<Gods, Ton>> = {
  hud: { skugga: [0.4, 0.355, 0.34], ljus: [1.17, 1.17, 1.17], fran: 0.02, till: 0.86, grop: 1.2, kant: 0.3 },
  har: { skugga: [0.3, 0.28, 0.28], ljus: [1.35, 1.32, 1.3], fran: 0.05, till: 0.9, grop: 1.6, kant: 0.9 },
  skjorta: { skugga: [0.3, 0.315, 0.35], ljus: [1.1, 1.1, 1.1], fran: 0, till: 0.82, grop: 1.1, kant: 0.2 },
  vast: { skugga: [0.3, 0.3, 0.31], ljus: [5.2, 5.2, 5.3], fran: 0.14, till: 1, grop: 2, kant: 2 },
  satang: { skugga: [0.4, 0.4, 0.42], ljus: [2.2, 2.2, 2.3], fran: 0.1, till: 1, grop: 1, kant: 1.6 },
  accent: { skugga: [0.26, 0.34, 0.16], ljus: [1.04, 1.03, 1.15], fran: 0, till: 0.86, grop: 1, kant: 0.4 },
};
const HANDTON: Ton = { ...TONER.hud, ljus: [1.12, 1.12, 1.12], till: 0.84, kant: 0 };
/** Ljusrummets celler, i meter. */
const CELL = 0.0075;

/** `handgrund` är vänster hands läge i vila. `tathet` 1 är full kvalitet. */
export async function byggDelar(tathet: number, hallning: Hallning, handgrund: Matrix4, pass: Pass): Promise<Record<Gods, Yta[]>> {
  const andas = async (): Promise<void> => {
    if (pass.slut()) await pass.vila();
  };

  // Huvudet med öron och hår.
  const huvud = await byggHuvud(tathet, pass);
  await andas();
  malaAnsikte(huvud);
  for (let i = 0; i < huvud.antal; i++) {
    // Halsen böjs mest under käken, så att hakan följer huvudet.
    const y = huvud.lagen[i * 3 + 1]! + Math.max(huvud.lagen[i * 3 + 2]!, 0) * 0.55;
    if (y > -140) bind(huvud, i, BEN.huvud, BEN.hals, steg(-75, -135, y));
    else bind(huvud, i, BEN.hals, BEN.brost, steg(-145, -195, y));
  }
  await andas();
  const ora = byggOra(tathet);
  await andas();
  const har = await byggHar(tathet, pass);
  for (const yta of [ora, ...har]) for (let i = 0; i < yta.antal; i++) bind(yta, i, BEN.huvud);
  for (const yta of [huvud, ora, ...har]) paHalsen(yta);

  // Händerna.
  const hand = await byggHand(tathet, BEN.hand, BEN.finger, pass);
  await andas();
  const handdelar = [hand, ...byggNaglar(tathet, BEN.finger)];
  for (const yta of handdelar) tillVarlden(yta, handgrund);
  await andas();

  // Ärmarna, resårerna och manschetterna. Höger ärm har egna veck och speglas sedan.
  const { vanster } = hallning.hander;
  const linje = skapaArmlinje(vanster.lage, new Vector3(1, 0, 0).applyQuaternion(vanster.vridning));
  const byggSidan = async (sida: 1 | -1): Promise<{ arm: Rutnat; langs: number[]; resar: Yta }> => {
    const { yta: arm, langs } = await byggArm(linje, tathet, sida, pass);
    for (let i = 0; i < arm.antal; i++) bindArm(arm, i, langs[Math.floor(i / arm.kolumner)]!, linje);
    await andas();
    const resar = byggResar(linje, tathet, sida);
    for (let i = 0; i < resar.antal; i++) bindArm(resar, i, linje.armbage - 0.122, linje);
    return { arm, langs, resar };
  };
  const manschett = byggManschett(linje, tathet);
  for (let i = 0; i < manschett.antal; i++) bind(manschett, i, BEN.handled);
  const v = await byggSidan(1);
  const h = await byggSidan(-1);
  const hogermanschett = spegla(manschett, tillHoger);
  const hogerarm = spegla(h.arm, tillHoger);

  // Plaggen på bålen. Figurens vänstra framstycke ligger överst, som på en herrväst.
  const brost = async <Y extends Yta>(yta: Y): Promise<Y> => {
    for (let i = 0; i < yta.antal; i++) bind(yta, i, BEN.brost, BEN.rot, steg(0.02, -0.26, yta.lagen[i * 3 + 1]!));
    await andas();
    return yta;
  };
  const par = (yta: Yta): Yta[] => [yta, spegla(yta)];
  const vast = [
    await brost(await byggFramstycke(tathet, true, pass)), spegla(await brost(await byggFramstycke(tathet, false, pass))), ...par(await brost(byggRygg(tathet))),
    await brost(byggFicka(tathet)),
  ];
  const knappar = byggKnappar(tathet);
  for (const yta of [...knappar.vast, ...knappar.skjorta]) await brost(yta);
  const satang = [await brost(byggSlag(tathet, true)), spegla(await brost(byggSlag(tathet, false))), v.resar, spegla(h.resar, tillHoger), ...knappar.vast];
  const skjorta = [v.arm, hogerarm, manschett, hogermanschett, await brost(byggSkjorta(tathet)), ...par(await brost(byggKrage(tathet))), ...knappar.skjorta];
  const fluga = byggFluga(tathet);
  for (const yta of [...fluga.sida, fluga.mitt]) await brost(yta);

  const hander = new Set(handdelar.flatMap((yta) => [yta, spegla(yta, tillHoger)]));
  const delar: Record<Gods, Yta[]> = {
    hud: [huvud, ...par(ora), ...hander],
    har, skjorta, vast, satang,
    accent: [...fluga.sida.flatMap(par), fluga.mitt],
  };

  // Ljuset räknas när allt är på plats, så att delarna skuggar varandra. Det kommer snett från vänster, så båda sidorna räknas.
  await andas();
  const rum = await skapaLjusrum(Object.values(delar).flat(), CELL, pass);
  for (const gods of Object.keys(delar) as Gods[]) {
    for (const yta of delar[gods]) {
      // En hand som öppnas får inte ha en mörk handflata och vita toppar bara för att den låg nedåt när ljuset räknades.
      const iHanden = hander.has(yta);
      const ljus = await ljusIn(yta, rum, pass, iHanden ? 0.5 : 1);
      if (yta === manschett || yta === hogermanschett) underArmen(ljus, manschett);
      fargsatt(yta, ljus, await halighet(yta, gods === 'hud' ? 2 : 1, pass), iHanden ? HANDTON : TONER[gods]);
      if (yta === v.arm || yta === hogerarm) iArmhalan(yta, v.arm.kolumner, v.langs, linje.axel);
      await andas();
    }
  }
  return delar;
}

/** Ärmen följer bröstet vid armhålan, och sedan överarmen, armbågen och underarmen. `s` är hur långt ner på armen punkten sitter. */
function bindArm(yta: Yta, i: number, s: number, { axel, armbage, handled }: Armlinje): void {
  // Axelns ben är halvvägs mellan bröstet och överarmen, så de tre blir en enda mjuk övergång.
  const fran = steg(axel - 0.05, axel + 0.1, s);
  if (fran < 0.5) bind(yta, i, BEN.brost, BEN.axel, fran * 2);
  else if (fran < 1) bind(yta, i, BEN.axel, BEN.overarm, fran * 2 - 1);
  else if (s < armbage) bind(yta, i, BEN.overarm, BEN.armbage, steg(armbage - 0.085, armbage - 0.005, s));
  else if (s < armbage + 0.09) bind(yta, i, BEN.armbage, BEN.underarm, steg(armbage + 0.005, armbage + 0.085, s));
  else bind(yta, i, BEN.underarm, BEN.handled, steg(armbage + 0.1, handled - 0.05, s));
}

/** Cellerna är för grova för springan mellan ärmen och manschetten. Där får skuggan en egen, smal övergång. */
function underArmen(ljus: Float32Array, { kolumner }: Rutnat): void {
  for (const [rad, andel] of [0.3, 0.35, 0.62, 0.94].entries()) for (let k = 0; k < kolumner; k++) ljus[rad * kolumner + k] = ljus[4 * kolumner + k]! * andel;
}

/** Under armen ligger tyget i skugga mot västen, också när armen lyfts och släpper fram ljuset bakifrån. */
function iArmhalan({ antal, lagen, normaler, farger }: Yta, kolumner: number, langs: readonly number[], axel: number): void {
  for (let i = 0; i < antal; i++) {
    const nara = steg(axel + 0.16, axel, langs[Math.floor(i / kolumner)]!);
    // Närmast västen ligger tyget längs kroppen, och längre ut vänder det sig nedåt.
    const under = Math.max(steg(0, 0.95, -normaler[i * 3 + 1]! - 0.4 * normaler[i * 3 + 2]!), steg(0.185, 0.125, lagen[i * 3 + 1]!));
    const kvar = 1 - 0.78 * nara * under;
    for (let n = 0; n < 3; n++) farger[i * 3 + n]! *= kvar;
  }
}

/** Från huvudets millimeter till meter på bordet. */
function paHalsen({ antal, lagen }: Yta): void {
  for (let i = 0; i < antal * 3; i += 3) {
    lagen[i] = lagen[i]! * 0.001 + HUVUD.x;
    lagen[i + 1] = lagen[i + 1]! * 0.001 + HUVUD.y;
    lagen[i + 2] = lagen[i + 2]! * 0.001 + HUVUD.z;
  }
}

/** Från handens millimeter till meter på bordet. */
function tillVarlden(yta: Yta, m: Matrix4): void {
  const v = new Vector3();
  for (let i = 0; i < yta.antal; i++) {
    v.fromArray(yta.lagen, i * 3).multiplyScalar(0.001).applyMatrix4(m).toArray(yta.lagen, i * 3);
    v.fromArray(yta.normaler, i * 3).transformDirection(m).toArray(yta.normaler, i * 3);
  }
}
