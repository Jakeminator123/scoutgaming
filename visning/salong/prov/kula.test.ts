// Kulans väg och hjulets fart: rätt fack varje gång, aldrig genom skålen eller ett skott, och inga hopp mellan två bilder.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dragfart, type Hjullage, hjuletOm, kastknuff, LUGN } from '../hjul/fart.ts';
import { type Bana, type Kullage, kulanIFack, kulanVid, planera } from '../hjul/kula.ts';
import { FACK, fackFor, ORDNING } from '../hjul/ordning.ts';
import { DIAMANT, KULRADIE, SKOTT, skottetsHojd, tillYtan, vila } from '../hjul/profil.ts';

const VARV = Math.PI * 2;
/** Lugn gång åt båda hållen, ett hjul som just har snurrats och ett som någon har dragit hårt i. */
const FARTER = [LUGN, -LUGN, 0.26 * VARV, 1.1 * VARV, -0.7 * VARV];
const TIDER = [6.4, 3.2, 1.1, 9];

const halvt = (vinkel: number): number => ((((vinkel + Math.PI) % VARV) + VARV) % VARV) - Math.PI;
const kastat = (fart: number, vinkel = 0.7): Hjullage => ({ vinkel, fart, knuff: kastknuff(fart) });
const nyKula = (): Kullage => ({ vinkel: 0, radie: 0, hojd: 0 });

function punkt({ vinkel, radie, hojd }: Kullage): readonly [number, number, number] {
  return [Math.cos(vinkel) * radie, hojd, Math.sin(vinkel) * radie];
}
function avstand(a: Kullage, b: Kullage): number {
  const [p, q] = [punkt(a), punkt(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/** Ett kast från facket där kulan ligger. `vid` ger kulans läge och hjulets vinkel. */
function kast(nummer: number, fart: number, sekunder: number, fran = 12): { bana: Bana; vid: (t: number) => { kula: Kullage; hjul: number } } {
  const hjul = kastat(fart);
  const kula = nyKula();
  kulanIFack(fran, hjul.vinkel, kula);
  const bana = planera(nummer, sekunder, hjul, kula, hjul.fart);
  const nu = { ...hjul };
  return {
    bana,
    vid(t) {
      hjuletOm(hjul, t, nu);
      const ut = nyKula();
      kulanVid(bana, t, nu.vinkel, ut);
      return { kula: ut, hjul: nu.vinkel };
    },
  };
}

test('hjulet kommer lika långt hur många bilder det än blir', () => {
  const [hela, bitar] = [kastat(0.9), kastat(0.9)];
  hjuletOm(hela, 5, hela);
  for (let i = 0; i < 300; i++) hjuletOm(bitar, 5 / 300, bitar);
  assert.ok(Math.abs(hela.vinkel - bitar.vinkel) < 1e-9);
  assert.ok(Math.abs(hela.fart - bitar.fart) < 1e-9);
  hjuletOm(hela, 60, hela);
  assert.ok(Math.abs(hela.fart - LUGN) < 1e-6, 'efter en minut är bara den lugna gången kvar');
});

test('hjulet följer handen som drar i det', () => {
  for (const hall of [1, -1]) {
    const hjul: Hjullage = { vinkel: 0.4, fart: -hall * LUGN, knuff: 0 };
    for (let bild = 0; bild < 30; bild++) {
      // Pekaren går medurs på skärmen när vinkeln växer, för där pekar y nedåt. Sidan räknar farten som rotation.y.
      const steg = hall * 0.04;
      hjul.fart = dragfart(-(steg / VARV) / 0.016);
      hjuletOm(hjul, 0.016, hjul);
    }
    assert.ok(Math.abs(hjul.vinkel - 0.4 - hall * 30 * 0.04) < 0.02, `handen ${hall * 30 * 0.04}, hjulet ${hjul.vinkel - 0.4}`);
  }
  assert.equal(dragfart(NaN), 0);
  assert.equal(dragfart(-Infinity), 0);
  assert.equal(dragfart(-100), -dragfart(100));
  assert.ok(dragfart(-100) < 3 * VARV);
});

test('kulan ligger i rätt fack när kastet är klart', () => {
  const malet = nyKula();
  for (const nummer of ORDNING) {
    for (const fart of FARTER) {
      for (const sekunder of TIDER) {
        const { kula, hjul } = kast(nummer, fart, sekunder).vid(sekunder);
        const fack = Math.round(halvt(kula.vinkel - hjul) / FACK);
        assert.equal(ORDNING[(fack + 37) % 37], nummer);
        kulanIFack(nummer, hjul, malet);
        assert.ok(avstand(kula, malet) < 1e-9, `${nummer} vid fart ${fart} på ${sekunder} s`);
      }
    }
  }
});

test('kulan går aldrig igenom skålen, ringen eller botten', () => {
  for (const [i, nummer] of ORDNING.entries()) {
    const sekunder = TIDER[i % TIDER.length]!;
    const { vid } = kast(nummer, FARTER[i % FARTER.length]!, sekunder);
    for (let t = 0; t <= sekunder; t += 1 / 240) {
      const { radie, hojd } = vid(t).kula;
      assert.ok(hojd >= vila(radie) - 1e-9, `${nummer}: under ytan vid ${t} s`);
      assert.ok(tillYtan(radie, hojd) >= KULRADIE - 1e-5, `${nummer}: ${tillYtan(radie, hojd)} från ytan vid ${t} s`);
    }
  }
});

test('kulan går aldrig igenom ett skott', () => {
  for (const [i, nummer] of ORDNING.entries()) {
    const sekunder = [6.4, 8][i % 2]!;
    const { vid } = kast(nummer, FARTER[i % FARTER.length]!, sekunder);
    for (let t = 0; t <= sekunder; t += 1 / 480) {
      const { kula, hjul } = vid(t);
      if (kula.radie < SKOTT.inre || kula.radie > SKOTT.yttre) continue;
      const fack = (kula.vinkel - hjul) / FACK - 0.5;
      const atSidan = Math.max(0, Math.abs(fack - Math.round(fack)) * FACK * kula.radie - SKOTT.halvtjock);
      const over = Math.max(0, kula.hojd - skottetsHojd(kula.radie));
      assert.ok(Math.hypot(atSidan, over) > KULRADIE - 0.0004, `${nummer}: ${Math.hypot(atSidan, over)} från skottet vid ${t} s`);
    }
  }
});

test('kulan rör sig utan hopp, och aldrig fortare än en riktig kula', () => {
  for (const [i, nummer] of ORDNING.entries()) {
    const sekunder = [6.4, 3.2, 9][i % 3]!;
    const { vid } = kast(nummer, FARTER[i % FARTER.length]!, sekunder);
    let forra = vid(0).kula;
    for (let t = 0.001; t <= sekunder + 0.2; t += 0.001) {
      const nu = vid(t).kula;
      assert.ok(avstand(nu, forra) < 0.0085, `${nummer}: ${avstand(nu, forra) * 1000} m/s vid ${t} s`);
      forra = nu;
    }
  }
});

test('kulan går mot hjulets håll i spåret, saktar in och träffar en diamant', () => {
  for (const fart of FARTER) {
    const { bana, vid } = kast(17, fart, 6.4);
    const farten = (t: number): number => halvt(vid(t + 0.01).kula.vinkel - vid(t).kula.vinkel) / 0.01;
    assert.equal(Math.sign(farten(1)), -Math.sign(fart));
    assert.ok(Math.abs(farten(0.8)) > 1.2 * VARV, 'den börjar fort');
    for (let t = 0.8; t < bana.traff - 0.2; t += 0.2) assert.ok(Math.abs(farten(t + 0.1)) < Math.abs(farten(t)), 'den saktar hela tiden in');
    assert.ok(Math.abs(farten(bana.traff - 0.03)) < 0.7 * VARV, 'den är långsam när den faller');

    const { kula } = vid(bana.traff);
    const diamanter = Array.from({ length: DIAMANT.antal }, (_, nr) => DIAMANT.vinkel + (nr * VARV) / DIAMANT.antal);
    const narmast = Math.min(...diamanter.map((vinkel) => Math.abs(halvt(kula.vinkel - vinkel)) * kula.radie));
    assert.ok(narmast < DIAMANT.langd + KULRADIE);
  }
});

test('varje studs är lägre än den förra', () => {
  const { bana, vid } = kast(8, LUGN, 6.4);
  const toppar: number[] = [];
  const hojd = (t: number): number => vid(t).kula.hojd;
  for (let t = bana.traff; t < 6.4; t += 0.002) {
    const nu = hojd(t);
    const iLuften = nu > vila(vid(t).kula.radie) + 0.001;
    if (iLuften && nu > hojd(t - 0.002) && nu >= hojd(t + 0.002)) toppar.push(nu);
  }
  assert.ok(toppar.length >= 5, `bara ${toppar.length} studsar`);
  for (let i = 1; i < toppar.length; i++) assert.ok(toppar[i]! < toppar[i - 1]!);
});

test('ett nytt kast börjar där kulan är', () => {
  for (const avbrott of [0.1, 0.4, 2, 4.4, 5.1, 5.4, 5.7, 6]) {
    const forsta = kast(20, LUGN, 6.4);
    const { kula, hjul } = forsta.vid(avbrott);
    const fart = halvt(forsta.vid(avbrott).kula.vinkel - forsta.vid(avbrott - 0.005).kula.vinkel) / 0.005;
    const nytt: Hjullage = { vinkel: hjul, fart: LUGN, knuff: 0.2 };
    const bana = planera(3, 6.4, nytt, kula, fart);
    const ut = nyKula();
    kulanVid(bana, 0, hjul, ut);
    assert.ok(avstand(ut, kula) < 1e-9);
    const nu = { ...nytt };
    let forra = { ...ut };
    for (let t = 0.001; t < 6.4; t += 0.001) {
      hjuletOm(nytt, t, nu);
      kulanVid(bana, t, nu.vinkel, ut);
      assert.ok(avstand(ut, forra) < 0.0085, `avbrott vid ${avbrott}: ${avstand(ut, forra) * 1000} m/s vid ${t} s`);
      assert.ok(ut.hojd >= vila(ut.radie) - 1e-9);
      forra = { ...ut };
    }
    assert.equal(ORDNING[(Math.round(halvt(ut.vinkel - nu.vinkel) / FACK) + 37) % 37], 3);
  }
});

test('kulan följer med om någon drar i hjulet mitt i kastet', () => {
  for (const nar of [1, 4.2, 4.9, 5.2, 5.9]) {
    const hjul = kastat(LUGN);
    const kula = nyKula();
    kulanIFack(0, hjul.vinkel, kula);
    const bana = planera(36, 6.4, hjul, kula, hjul.fart);
    let forra: Kullage | null = null;
    const nu = { ...hjul };
    for (let steg = 0; steg < 6400; steg++) {
      if (steg === nar * 1000) nu.fart = 0.6 * VARV;
      hjuletOm(nu, 0.001, nu);
      kulanVid(bana, (steg + 1) / 1000, nu.vinkel, kula);
      if (forra) assert.ok(avstand(kula, forra) < 0.011, `drag vid ${nar}: ${avstand(kula, forra) * 1000} m/s vid ${steg / 1000} s`);
      forra = { ...kula };
    }
    assert.equal(Math.round(halvt(kula.vinkel - nu.vinkel - fackFor(36) * FACK) * 1e9), 0);
  }
});

test('ett nummer som inte finns säger till', () => {
  assert.throws(() => planera(37, 6.4, kastat(LUGN), nyKula(), 0), RangeError);
});
