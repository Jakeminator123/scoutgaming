// Dockor och rörelser till bakningens prov, gjorda i kod på provdockan. Inget är hämtat ur en riktig rörelse.
import { createHash } from 'node:crypto';
import type { Ankare, Rorelse } from '@scout/innehall-rorelser/format';
import { provdocka, PROVSPAR, type SparId } from '@scout/prov-klick/provdocka';
import { Vector3 } from 'three';
import { baknyckel, type Docka } from '../baka.ts';
import { provperson, provposer, rutaUr, type Ruta } from './gor-facit.ts';

export const LAGEN = ['docka', 'person'] as const;
export const LANGD_CM = 173;
/** Så kort att dockan får ett fotstöd. Med `LANGD_CM` är det noll. */
export const KORT_CM = 160;
/** Ett påhittat avtryck av en film. */
export const FILM = '0123456789ab'.padEnd(64, 'f');
/** Ett ord som bara står i rörelsens namn. Det får aldrig stå i den bakade filen. */
export const NAMN = 'Hemligt arbetsnamn';

const sha256 = (fil: Uint8Array): string => createHash('sha256').update(fil).digest('hex');

export function docka(lage: (typeof LAGEN)[number], fil = lage === 'person' ? provperson() : provdocka(), langdCm = LANGD_CM): Docka {
  const gemensamt = { fil, avtryck: sha256(fil) };
  return lage === 'person' ? { ...gemensamt, lage, langdCm } : { ...gemensamt, lage };
}

const ankare = (namn: string): Ankare => ({ namn, version: `${namn.toLowerCase()}-prov` });

/** En rörelse av rutorna, med en nyckel som bakningen godtar. */
export function rorelseUr(frames: Ruta[], andrat: Partial<Omit<Rorelse, 'id' | 'spar'>> = {}): Rorelse {
  const utanId: Omit<Rorelse, 'id'> = {
    version: 1, namn: NAMN, handling: 'ge-kort', plats: 4, hand: 1, kort: 1, riktning: null, bordsform: 'halvcirkel',
    fran: ankare('A2.3'), till: ankare('A2M'), bilderPerSekund: 30, landning: null, handbyte: null, gjordUr: null,
    spar: { hip: [...PROVSPAR.vila.hoft], frames }, ...andrat,
  };
  return { id: baknyckel(FILM, utanId), ...utanId };
}

/** Ett av provdockans spår, eller en del av det. */
export const rutorUr = (id: SparId, fran = 0, till = PROVSPAR[id].rutor.length - 1): Ruta[] =>
  Array.from({ length: till - fran + 1 }, (_, i) => rutaUr(id, fran + i));

export const pose = (namn: string): Ruta => provposer().find((p) => p.namn === namn)!.ruta;
const medHoger = (ruta: Ruta, flytta: (p: number[]) => number[]): Ruta => {
  const { R } = ruta;
  const arm = { ...R, e: flytta(R.e), w: flytta(R.w), p: R.p.map(flytta) };
  return { ...ruta, R: arm };
};
/** Höger hand vriden runt underarmen, i grader. */
export function vriden(ruta: Ruta, grader: number): Ruta {
  const handled = new Vector3().fromArray(ruta.R.w);
  const langs = handled.clone().sub(new Vector3().fromArray(ruta.R.e)).normalize();
  return medHoger(ruta, (p) => new Vector3().fromArray(p).sub(handled).applyAxisAngle(langs, (grader * Math.PI) / 180).add(handled).toArray());
}
/** Höger hand så högt att den aldrig kommer nära filten. */
export const upp = (ruta: Ruta): Ruta => medHoger(ruta, ([x, y, z]) => [x!, y! + 0.15, z!]);

/**
 * Vänster hand bär kortet lågt över sargen till skon, nuddar den mitt i klippet och går samma väg tillbaka. Kortet följer med
 * handen: en hand utan kort lyfts över sargen, och då går armbågen aldrig i en båge. Spåret säger att kortet är i handen från
 * första rutan, så att en justering får flytta handen och kortet tillsammans.
 */
export function overSargen(): Rorelse {
  const skon = pose('vid skon');
  const rorelse = rorelseUr(Array.from({ length: 21 }, (_, n): Ruta => {
    const del = Math.min(1, Math.max(0, Math.abs(n - 10) - 1) / 6);
    const flytta = (p: number[]): number[] => [p[0]! - 0.2 * del, p[1]! - 0.02 * del, p[2]! + 0.04 * del];
    return {
      ...skon,
      card: { ...skon.card!, c: flytta(skon.card!.c) },
      L: { ...skon.L, e: flytta(skon.L.e), w: flytta(skon.L.w), p: skon.L.p.map(flytta) },
    };
  }));
  return { ...rorelse, spar: { ...rorelse.spar, leavesShoe: 0 } };
}

/** Vänster hand lagd så lågt att handledens undersida hamnar under filten, fast fingrarna är över. */
export function lagHandled(ruta: Ruta): Ruta {
  const [x, , z] = ruta.L.w as [number, number, number];
  return { ...ruta, L: { ...ruta.L, w: [x, 0.016, z], p: ruta.L.p.map(([px, , pz], i) => [px!, i ? 0.03 : 0.016, pz!]) } };
}

/**
 * Provdockan med handledens hud delad lika mellan handen och underarmen, som på en riktig docka. Figurmodellen räknar inte
 * den huden till handen, och lyfter inte handen när den går under filten.
 */
export function dockaMedDeladHandled(): Uint8Array<ArrayBuffer> {
  const fil = provdocka();
  const vy = new DataView(fil.buffer);
  const slut = 20 + vy.getUint32(12, true);
  const dokument = JSON.parse(new TextDecoder().decode(fil.subarray(20, slut)));
  const leder: string[] = dokument.skins[0].joints.map((nod: number) => dokument.nodes[nod].name);
  const hel = dokument.meshes[0].primitives[0].attributes;
  const plats = (id: number) => {
    const { byteOffset = 0, bufferView, count, componentType } = dokument.accessors[id];
    const { byteOffset: start = 0, byteStride } = dokument.bufferViews[bufferView];
    return { start: slut + 8 + start + byteOffset, antal: count as number, typ: componentType as number, steg: byteStride as number | undefined };
  };
  const [led, vikt] = [plats(hel.JOINTS_0), plats(hel.WEIGHTS_0)];
  if (led.typ !== 5123 || vikt.typ !== 5126 || led.steg || vikt.steg) throw Error('Provdockans hud har fått en annan form.');
  let delade = 0;
  for (const sida of ['Left', 'Right']) {
    const [underarm, hand] = [leder.indexOf(`${sida}ForeArmTwist2`), leder.indexOf(`${sida}Hand`)];
    for (let i = 0; i < led.antal; i++) {
      if (vy.getUint16(led.start + i * 8, true) !== underarm || vy.getFloat32(vikt.start + i * 16, true) !== 1) continue;
      vy.setUint16(led.start + i * 8 + 2, hand, true);
      [0.5, 0.5].forEach((v, k) => vy.setFloat32(vikt.start + i * 16 + k * 4, v, true));
      delade++;
    }
  }
  if (!delade) throw Error('Provdockan har ingen hud vid handleden att dela.');
  return fil;
}
