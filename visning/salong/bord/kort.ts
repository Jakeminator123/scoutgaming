// Korten: hur de glider ut ur skon, flyger, vänds, landar och samlas in. Hur de ser ut står i kortbild.ts och kortnat.ts.
//
// Ett kort i luften beskrivs av fyra tal: läget, åt vilket håll det pekar, hur mycket det lutar och hur långt det har vänts. Höjden är
// aldrig lägre än att den lägsta kanten går fri, så ett kort kan inte skära genom filten hur det än vrids.
import { kortHorn, overlappar, skomynning, slaskmitt } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { Group, Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import { skapaRorelser } from '../rum/rorelse.ts';
import { andel, folj, klamp, mellan, mjuk, ut } from '../rum/tal.ts';
import type { Kort, Kortdel, Kortet, Kortlage, Niva, Punkt } from '../typer.ts';
import { BAKRUTA, kortruta } from './kortbild.ts';
import { skapaKortnat } from './kortnat.ts';
import { lageryta, vilohojd } from './lager.ts';
import { skapaSkuggor } from './skugga.ts';
import { skapaSlump } from './yta.ts';

/** Fler kort än så ligger aldrig ute på en gång i något av spelen. */
const MEST = 128;
const { bredd: B, hojd: H, horn: HORN } = MATT.kort;
/** Så högt lyfter ett kort mitt på vägen om den som delar ut inget annat säger. I meter. */
const LYFTET = 0.03;
/** Böjningen i luften och i en hand, mätt som hur mycket mitten står över ändarna. */
const BOJT = { luft: 0.0034, hand: 0.0013 };
/** När kortet har kommit så här långt från skon ligger det platt. Kortare, och överkanten skulle gå genom skons framsida. */
const UTDRAG = 0.058;
/** Framkanten lyfter lite i farten, i radianer. */
const FARTLUT = 0.1;
/** Har kortet flyttats så långt från där det landade är det någon som håller i det. Tre millimeter, i kvadrat. */
const HALLS = 0.003 ** 2;
/** Där korten samlas innan de går in i slasken, höjden de måste upp till för att komma över dess kant, och där de försvinner i högen. */
const SAMLING: Punkt = [-0.33, 0, -1.3];
const OVER_KANTEN = MATT.slask.hojd + 0.022;
const I_SLASKEN = MATT.slask.korthog + 0.007;

const UPP = new Vector3(0, 1, 0);
const LANGS = new Vector3(0, 0, 1);
const HALVVARV = new Quaternion().setFromAxisAngle(LANGS, Math.PI);

/** Kortet som ligger först i skon: baksidan utåt och långsidan tvärs över. */
function startlage(): { lage: Vector3; vridning: Quaternion } {
  const { mitt, lang, kort, ut: utat } = skomynning(MATT);
  const axel = (p: Punkt): Vector3 => new Vector3(...p).negate();
  const axlar = new Matrix4().makeBasis(axel(kort), axel(utat), axel(lang));
  return { lage: new Vector3(...mitt), vridning: new Quaternion().setFromRotationMatrix(axlar) };
}

type Ett = {
  readonly objekt: Object3D;
  kolumn: number;
  rad: number;
  boj: number;
  skala: number;
  syns: boolean;
  /** Det är den här filen som flyttar kortet just nu. Annars ligger det still, eller så håller någon i det. */
  iLuften: boolean;
  lager: number;
  /** Hörnen där kortet ligger eller ska landa, och dess mitt där. Andra kort staplas på dem. null när någon håller i kortet. */
  liggande: readonly Punkt[] | null;
  readonly vilar: Vector3;
};

// Räkneplatser, så att inget skapas medan korten rör sig.
const x = new Vector3();
const z = new Vector3();
const axel = new Vector3();
const vrid = new Quaternion();

/** Åt vilket håll kortet pekar, i radianer runt uppåt. Gäller båda sidorna upp. */
const riktning = (q: Quaternion): number => {
  z.copy(LANGS).applyQuaternion(q);
  return Math.atan2(z.x, z.z);
};
const framsidaUpp = (q: Quaternion): boolean => x.copy(UPP).applyQuaternion(q).y > 0;
/** Ett platt kort som pekar åt hållet. */
const platt = (ut: Quaternion, radianer: number, fram: boolean): Quaternion => {
  ut.setFromAxisAngle(UPP, radianer);
  return fram ? ut : ut.multiply(HALVVARV);
};
/** Den kortaste vägen mellan två riktningar. */
const narmast = (radianer: number): number => radianer - Math.round(radianer / (Math.PI * 2)) * Math.PI * 2;
/** Hur högt över den lägsta kanten mitten på ett kort i full storlek är. */
const halvhojd = (q: Quaternion): number => {
  x.set(1, 0, 0).applyQuaternion(q);
  z.copy(LANGS).applyQuaternion(q);
  return (Math.abs(x.y) * B + Math.abs(z.y) * H) / 2;
};

export function skapaKort({ niva }: { readonly niva: Niva }): Kortdel {
  const rorelser = skapaRorelser();
  const { nat, skriv, klar, slapp } = skapaKortnat(niva, MEST);
  const skuggor = skapaSkuggor(MEST, 0.78);
  const grupp = new Group();
  grupp.name = 'kort';
  grupp.add(nat, skuggor.nat);
  const start = startlage();
  const alla: Ett[] = [];
  const slump = skapaSlump(31);

  const tabort = (ett: Ett): void => {
    rorelser.stanna(ett);
    const plats = alla.indexOf(ett);
    if (plats >= 0) alla.splice(plats, 1);
    ett.objekt.removeFromParent();
    ett.syns = false;
    ett.liggande = null;
  };
  const tom = (): void => {
    while (alla.length > 0) tabort(alla.at(-1)!);
  };

  /** Lagret över det högsta av de kort som redan ligger eller är på väg dit. */
  const nastaLager = (ett: Ett, horn: readonly Punkt[]): number => {
    let hogst = -1;
    for (const annat of alla) {
      if (annat !== ett && annat.liggande && annat.lager > hogst && overlappar(annat.liggande, horn)) hogst = annat.lager;
    }
    return hogst + 1;
  };

  const flyga = (ett: Ett, { mitt, vridning, skala = 1 }: Kortlage, sekunder: number, fram: boolean, lyft: number): Promise<void> => {
    const { position, quaternion } = ett.objekt;
    const horn = kortHorn({ mitt, vridning, skala });
    ett.lager = nastaLager(ett, horn);
    ett.liggande = horn;
    ett.syns = ett.iLuften = true;
    const vila = vilohojd(ett.lager);
    ett.vilar.set(mitt[0], vila, mitt[2]);
    const fran = position.clone();
    const stracka = Math.hypot(mitt[0] - fran.x, mitt[2] - fran.z);
    const franQ = quaternion.clone();
    const franRikt = riktning(franQ);
    const varFram = framsidaUpp(franQ);
    const plattQ = platt(new Quaternion(), franRikt, varFram);
    const sving = narmast((vridning * Math.PI) / 180 - franRikt);
    const malQ = platt(new Quaternion(), (vridning * Math.PI) / 180, fram);
    // Kortet rullar åt det håll det flyttas, så att den bakre kanten går över den främre.
    const halvvarv = varFram === fram ? 0 : mitt[0] > fran.x + 0.002 ? -Math.PI : Math.PI;
    // Den som flyttas vänder sig på vägen. Den som ligger kvar använder hela tiden.
    const [vandFran, vandTill] = stracka > 0.05 ? [0.06, 0.66] : [0, 0.9];
    const fart = new Vector3(mitt[2] - fran.z, 0, fran.x - mitt[0]).normalize();
    const lutar = stracka > 0.05 ? FARTLUT : 0;
    const bojdFran = ett.boj;
    const skalaFran = ett.skala;
    return rorelser.kor(ett, sekunder, (t) => {
      if (t === 1) {
        position.copy(ett.vilar);
        quaternion.copy(malQ);
        ett.boj = 0;
        ett.skala = skala;
        ett.iLuften = false;
        return;
      }
      const s = ut(t);
      const mitten = 4 * s * (1 - s);
      ett.skala = mellan(skalaFran, skala, s);
      const platthet = klamp(Math.max((s * stracka) / UTDRAG, mjuk(t * 1.6)));
      quaternion.copy(franQ).slerp(plattQ, platthet);
      quaternion.premultiply(vrid.setFromAxisAngle(UPP, sving * s));
      if (lutar) quaternion.premultiply(vrid.setFromAxisAngle(axel.copy(fart), -lutar * mitten * platthet));
      if (halvvarv) quaternion.multiply(vrid.setFromAxisAngle(LANGS, halvvarv * mjuk(andel(t, vandFran, vandTill))));
      ett.boj = mellan(bojdFran, BOJT.luft * (1 - s), Math.min(1, t * 4)) * (stracka > 0.02 || halvvarv ? 1 : 0);
      // Höjden följer farten ner mot filten, och den lägsta kanten går aldrig under lagret.
      const hojd = mellan(Math.max(0, fran.y - vila - halvhojd(franQ) * skalaFran), 0, s) + lyft * mitten;
      position.set(mellan(fran.x, mitt[0], s), vila + halvhojd(quaternion) * ett.skala + hojd, mellan(fran.z, mitt[2], s));
    });
  };

  /** Först in i en gemensam hög, sedan upp över slaskens kant och ner i den. `vanta` är hur sent kortet ger sig av, som del av tiden. */
  const samlaEtt = (ett: Ett, nr: number, sekunder: number, vanta: number): Promise<void> => {
    const { position, quaternion } = ett.objekt;
    const { mitt, vridning } = slaskmitt(MATT);
    const fran = position.clone();
    const franQ = quaternion.clone();
    const varFram = framsidaUpp(franQ);
    const hogRikt = (slump() - 0.5) * 0.16;
    const sving = narmast(hogRikt - riktning(franQ));
    const plattQ = platt(new Quaternion(), riktning(franQ), varFram);
    const sista = narmast((vridning * Math.PI) / 180 - hogRikt);
    ett.liggande = null;
    ett.iLuften = true;
    ett.lager = 0;
    return rorelser.kor(ett, sekunder, (t) => {
      const ihop = mjuk(andel(t, vanta, vanta + 0.38));
      const over = andel(t, vanta + 0.48, vanta + 0.78);
      const bort = mjuk(over / 0.68);
      quaternion.copy(franQ).slerp(plattQ, ihop).premultiply(vrid.setFromAxisAngle(UPP, sving * ihop + sista * bort));
      if (varFram) quaternion.multiply(vrid.setFromAxisAngle(LANGS, Math.PI * mjuk(andel(over, 0.04, 0.58))));
      const hog = vilohojd(nr);
      const upp = over < 0.6 ? mellan(hog, OVER_KANTEN, mjuk(over / 0.46)) : mellan(OVER_KANTEN, I_SLASKEN, andel(over, 0.6, 1) ** 1.8);
      const nere = mellan(fran.y, hog, ihop) + LYFTET * 1.6 * ihop * (1 - ihop);
      position.set(
        mellan(mellan(fran.x, SAMLING[0], ihop), mitt[0], bort),
        (over > 0 ? upp : nere) + halvhojd(quaternion) * ett.skala,
        mellan(mellan(fran.z, SAMLING[2], ihop), mitt[2], bort),
      );
      ett.boj = BOJT.luft * 2 * (ihop * (1 - ihop) + bort * (1 - bort));
    });
  };

  const tick = (dt: number): void => {
    rorelser.tick(dt);
    let syns = 0;
    for (const ett of alla) {
      const { position, quaternion } = ett.objekt;
      if (!ett.syns && (position.distanceToSquared(start.lage) > 1e-8 || Math.abs(quaternion.dot(start.vridning)) < 0.99999)) ett.syns = true;
      if (!ett.syns || !ett.objekt.visible) continue;
      // Den som håller i kortet skriver själv i objektet. Då ligger det inte längre på filten.
      if (!ett.iLuften && ett.liggande && position.distanceToSquared(ett.vilar) > HALLS) {
        ett.liggande = null;
        ett.lager = 0;
      }
      if (!ett.iLuften && !ett.liggande) ett.boj = folj(ett.boj, BOJT.hand, 14, dt);
      const hojd = Math.max(0, position.y - vilohojd(ett.lager));
      skriv(syns, position, quaternion, ett.skala, ett.kolumn, ett.rad, ett.boj);
      x.set(1, 0, 0).applyQuaternion(quaternion);
      z.copy(LANGS).applyQuaternion(quaternion);
      const fri = Math.max(0, hojd - ((Math.abs(x.y) * B + Math.abs(z.y) * H) / 2) * ett.skala) + hojd * 0.4;
      // Ett kort på högkant har en smal skugga.
      const halvBredd = (B / 2) * ett.skala * Math.hypot(x.x, x.z);
      const halvDjup = (H / 2) * ett.skala * Math.hypot(z.x, z.z);
      skuggor.skriv(syns, position.x, position.z, Math.atan2(z.x, z.z), halvBredd, halvDjup, HORN, fri, lageryta(ett.lager));
      syns++;
    }
    klar(syns);
    skuggor.klar(syns);
  };

  return {
    grupp,
    tick,
    nytt(kort) {
      if (alla.length >= MEST) throw new Error(`Bordet rymmer ${MEST} kort.`);
      const objekt = new Object3D();
      objekt.name = 'kort';
      objekt.position.copy(start.lage);
      objekt.quaternion.copy(start.vridning);
      grupp.add(objekt);
      const ett: Ett = { objekt, ...BAKRUTA, boj: 0, skala: 1, syns: false, iLuften: false, lager: 0, liggande: null, vilar: new Vector3() };
      const motiv = (nytt: Kort | null): void => void Object.assign(ett, nytt ? kortruta(nytt) : BAKRUTA);
      motiv(kort);
      alla.push(ett);
      return {
        objekt,
        motiv,
        till: (lage, { sekunder, upp, lyft = LYFTET }) => flyga(ett, lage, sekunder, upp === 'fram', lyft),
        vand(sekunder) {
          const { position, quaternion } = objekt;
          if (framsidaUpp(quaternion)) return Promise.resolve();
          const lage = { mitt: [position.x, 0, position.z] as const, vridning: (riktning(quaternion) * 180) / Math.PI, skala: ett.skala };
          return flyga(ett, lage, sekunder, true, 0.006);
        },
        bort: () => tabort(ett),
      } satisfies Kortet;
    },
    tom,
    get vaken() {
      return rorelser.gar();
    },
    async samla(sekunder) {
      const korten = alla.filter((ett) => ett.syns).sort((a, b) => a.lager - b.lager);
      await Promise.all(korten.map(async (ett, nr) => {
        // Korten ger sig av tätt efter varandra, och det sista är framme när tiden är slut.
        await samlaEtt(ett, nr, sekunder, korten.length > 1 ? (nr / (korten.length - 1)) * 0.22 : 0.11);
        tabort(ett);
      }));
    },
    slapp() {
      rorelser.hoppa();
      tom();
      grupp.removeFromParent();
      slapp();
      skuggor.slapp();
    },
  };
}
