// Markerna på filten: hur ett belopp blir en stapel, och hur markerna flyger dit, byts och glider bort.
// Hur de ser ut står i markerbild.ts och markernat.ts. Källa: casino 83a6bc8, studion/entre/scen.mjs (nyMarker).
import { MATT } from '@scout/innehall-bord/matt';
import { Group, Vector3 } from 'three';
import { skapaRorelser } from '../rum/rorelse.ts';
import { andel, mellan, mjuk, ut } from '../rum/tal.ts';
import type { Markdel, Niva, Punkt } from '../typer.ts';
import { VALORER } from './markerbild.ts';
import { skapaMarkernat } from './markernat.ts';
import { skapaSkuggor } from './skugga.ts';
import { skapaSlump } from './yta.ts';

const { radie: R, hojd: H } = MATT.marker;
/** Det mesta som ritas på en gång, och som ligger i en enda stapel. Är beloppet större än så visas de dyraste markerna. */
const MEST = 200;
const MEST_I_STAPEL = 80;
/** Högre än så välter en stapel. Resten blir en ny bredvid, i den här ordningen runt punkten. */
const HOGST = 20;
const BREDVID = R * 2 + 0.0016;
const PLATSER: readonly (readonly (readonly [x: number, z: number])[])[] = [
  [[0, 0]],
  [[-0.5, 0], [0.5, 0]],
  [[-0.5, 0.29], [0.5, 0.29], [0, -0.58]],
  [[-0.5, 0.5], [0.5, 0.5], [-0.5, -0.5], [0.5, -0.5]],
];
/** Så högt går en marker som flyger till sin plats, och så högt ovanför börjar den som bara faller. */
const BAGE = 0.075;
const FALL = 0.06;
/** Så mycket lyfter en stapel som glider, för att komma över korten i vägen. */
const GLIDLYFT = 0.005;
const TID = 0.55;
/** Där en marker som inte behövs längre försvinner: hos spelaren, nedanför bilden. */
const HOS_SPELAREN = { z: 0.34, y: 0.05 };

type Marker = {
  readonly valor: number;
  readonly lage: Vector3;
  vridning: number;
  lutning: number;
  /** Markerns egen lilla förskjutning, så att stapeln ser lagd ut av en hand. */
  readonly snettX: number;
  readonly snettZ: number;
  /** Platsen i stapeln: vilken hög, och hur många som ligger under. */
  hog: number;
  hojd: number;
  /** Höjden på det som stapeln står på. */
  yta: number;
};
type Stapel = { mitt: Punkt; marker: readonly Marker[] };

/** Beloppet i så få marker som möjligt, den dyraste först, som nummer i VALORER. Resten under den minsta valören syns inte. */
export function tillMarker(belopp: number): number[] {
  const valorer: number[] = [];
  let kvar = belopp;
  for (const [nr, { varde }] of VALORER.entries()) {
    for (; kvar >= varde && valorer.length < MEST_I_STAPEL; kvar -= varde) valorer.push(nr);
  }
  return valorer.length === 0 && belopp > 0 ? [VALORER.length - 1] : valorer;
}

export function skapaMarker({ niva }: { readonly niva: Niva }): Markdel {
  const rorelser = skapaRorelser();
  const natet = skapaMarkernat(niva, MEST);
  const skuggor = skapaSkuggor(MEST, 0.7);
  const grupp = new Group();
  grupp.name = 'marker';
  grupp.add(natet.nat, skuggor.nat);
  const staplar = new Map<string, Stapel>();
  /** Alla marker som syns, också de som är på väg bort och inte längre hör till någon stapel. */
  const ute: Marker[] = [];
  const slump = skapaSlump(17);
  const snett = (mest: number): number => (slump() - 0.5) * 2 * mest;

  const ny = (valor: number): Marker => ({
    valor, lage: new Vector3(), lutning: 0, snettX: snett(0.00075), snettZ: snett(0.00075), hog: 0, hojd: 0, yta: 0,
    // Fläckarna på kanten upprepas varje åttondels varv. Så lite vridning räcker för att de ska ligga huller om buller, och siffran går
    // fortfarande att läsa.
    vridning: snett(Math.PI / 8),
  });
  const tabort = (en: Marker): void => {
    rorelser.stanna(en);
    const plats = ute.indexOf(en);
    if (plats >= 0) ute.splice(plats, 1);
  };
  const tom = (): void => {
    while (ute.length > 0) tabort(ute.at(-1)!);
    staplar.clear();
  };

  /** Där markern ska ligga i sin stapel. */
  const plats = (en: Marker, { mitt, marker }: Stapel): Punkt => {
    const hogar = PLATSER[Math.ceil(marker.length / HOGST) - 1]!;
    const [x, z] = hogar[en.hog]!;
    return [mitt[0] + x * BREDVID + en.snettX, mitt[1] + (en.hojd + 0.5) * H, mitt[2] + z * BREDVID + en.snettZ];
  };

  /** En marker till sin plats. `fran` och `till` är när på vägen just den rör sig, som del av tiden. Med `bage` noll faller den rakt. */
  const flyg = (en: Marker, [x, y, z]: Punkt, sekunder: number, fran: number, till: number, bage: number): Promise<void> => {
    const { x: x0, y: y0, z: z0 } = en.lage;
    const vrid = en.vridning;
    const iLuften = bage > 0.02;
    return rorelser.kor(en, sekunder, (t) => {
      const del = andel(t, fran, till);
      const s = bage > 0 ? mjuk(del) : ut(del);
      en.lage.set(mellan(x0, x, s), mellan(y0, y, s) + bage * 4 * s * (1 - s), mellan(z0, z, s));
      // Den snurrar ett varv och vickar lite i luften, och ligger platt när den är framme.
      en.vridning = iLuften && del < 1 ? vrid - Math.PI * 2 * (1 - ut(del)) : vrid;
      en.lutning = iLuften ? 0.38 * Math.sin(del * Math.PI) * (1 - del) : 0;
    });
  };

  const kasta = async (en: Marker, sekunder: number): Promise<void> => {
    en.hojd = 0;
    await flyg(en, [en.lage.x + snett(0.03), HOS_SPELAREN.y, en.lage.z + HOS_SPELAREN.z], sekunder, 0, 1, BAGE);
    tabort(en);
  };

  return {
    grupp,
    get vaken() {
      return rorelser.gar();
    },
    tick(dt) {
      rorelser.tick(dt);
      const antal = Math.min(ute.length, MEST);
      let skuggade = 0;
      for (let nr = 0; nr < antal; nr++) {
        const en = ute[nr]!;
        const { x, y, z } = en.lage;
        natet.skriv(nr, en.lage, en.vridning, en.lutning, en.valor);
        // Den understa får en egen skugga på filten. De andra skuggar varandra genom lampan.
        if (en.hojd === 0) skuggor.skriv(skuggade++, x, z, 0, R, R, R, Math.max(0, y - en.yta - H / 2), en.yta);
      }
      natet.klar(antal);
      skuggor.klar(skuggade);
    },
    async lagg(namn, belopp, mitt, { fran, sekunder = TID } = {}) {
      const kvar = [...(staplar.get(namn)?.marker ?? [])];
      const nya: Marker[] = [];
      const marker = tillMarker(belopp).map((valor, nr) => {
        // Den som redan ligger där behålls.
        const gammal = kvar.findIndex((en) => en.valor === valor);
        const en = gammal >= 0 ? kvar.splice(gammal, 1)[0]! : ny(valor);
        if (gammal < 0) nya.push(en);
        en.hog = Math.floor(nr / HOGST);
        en.hojd = nr % HOGST;
        en.yta = mitt[1];
        return en;
      });
      const stapel: Stapel = { mitt, marker };
      if (marker.length > 0) staplar.set(namn, stapel);
      else staplar.delete(namn);
      for (const en of nya) {
        const [x, y, z] = plats(en, stapel);
        if (fran) en.lage.set(fran[0] + en.snettX * 6, fran[1] + (en.hojd + 0.5) * H, fran[2] + en.snettZ * 6);
        else en.lage.set(x, y + FALL + en.hojd * 0.004, z);
        ute.push(en);
      }
      // De nya kommer en i taget, nerifrån och upp, och den sista är framme när tiden är slut.
      const steg = nya.length > 1 ? Math.min(0.14, 0.5 / (nya.length - 1)) : 0;
      await Promise.all([
        ...kvar.map((en) => kasta(en, sekunder)),
        ...marker.map((en) => {
          const nr = nya.indexOf(en);
          if (nr < 0) return flyg(en, plats(en, stapel), sekunder * 0.6, 0, 1, 0);
          return flyg(en, plats(en, stapel), sekunder, nr * steg, 1 - (nya.length - 1 - nr) * steg, fran ? BAGE : 0);
        }),
      ]);
    },
    async flytta(namn, till, { sekunder, bort = false }) {
      const stapel = staplar.get(namn);
      if (!stapel) return;
      stapel.mitt = till;
      const hogst = Math.max(1, ...stapel.marker.map((en) => en.hojd));
      // Markerna högre upp hinner inte riktigt med, så stapeln lutar sig bakåt i farten och rätar upp sig.
      await Promise.all(stapel.marker.map((en) => {
        const efter = (en.hojd / hogst) * 0.07;
        en.yta = till[1];
        return flyg(en, plats(en, stapel), sekunder, efter, 0.93 + efter, GLIDLYFT);
      }));
      // Har stapeln bytts ut eller skickats vidare under tiden ska den ligga kvar.
      if (!bort || staplar.get(namn) !== stapel || stapel.mitt !== till) return;
      staplar.delete(namn);
      for (const en of stapel.marker) tabort(en);
    },
    tom,
    slapp() {
      rorelser.hoppa();
      tom();
      grupp.removeFromParent();
      natet.slapp();
      skuggor.slapp();
    },
  };
}
