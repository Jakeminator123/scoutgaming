// Rutorna ritas i minnet: varje punkt är snittet av 16 prov, så att kanterna blir mjuka som i en film. Allt är påhittat.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { skapaFrilaggning, skapaGronmatning } from '../frilagg.ts';
import type { Frilagd, RentGront, Storlek } from '../frilagg.ts';

type Farg = readonly [number, number, number];
/** Färgen på ett ställe, i punkter vid 1280 punkters bredd. */
type Motiv = (x: number, y: number) => Farg;

const GRON: Farg = [20, 180, 30];
const HUD: Farg = [228, 147, 116];
const RENT: RentGront = { form: 1, kolumner: 1, rader: 1, farger: GRON };
const BILD: Storlek = { bredd: 320, hojd: 240 };
/** En fjärdedel av bilden i varje led: då är 320 punkter lika tätt som 1280 över hela bilden. */
const DEL = { x: 0.25, y: 0.25, bredd: 0.25, hojd: 0.25 };

function rita(motiv: Motiv, { bredd, hojd }: Storlek = BILD, skala = 1): Uint8Array {
  const ruta = new Uint8Array(bredd * hojd * 3);
  for (let i = 0; i < ruta.length; i += 3) {
    const [x, y] = [(i / 3) % bredd, Math.floor(i / 3 / bredd)];
    const summa = [0, 0, 0];
    for (let n = 0; n < 16; n++) {
      const farg = motiv((x + ((n % 4) + 0.5) / 4) / skala, (y + (Math.floor(n / 4) + 0.5) / 4) / skala);
      for (const k of [0, 1, 2]) summa[k]! += farg[k]!;
    }
    ruta.set(summa.map((tal) => Math.round(tal / 16)), i);
  }
  return ruta;
}
/** Brus som alltid är lika, upp till `styrka` åt båda hållen. */
function brusa(ruta: Uint8Array, styrka: number): Uint8Array {
  let fro = 7;
  return ruta.map((tal) => {
    fro = (fro * 48271) % 2147483647;
    return Math.min(255, Math.max(0, tal + (fro % (2 * styrka + 1)) - styrka));
  });
}
const lada = (x: number, y: number, x0: number, y0: number, x1: number, y1: number): boolean => x >= x0 && x < x1 && y >= y0 && y < y1;
const morkare = (farg: Farg, kvar: number): Farg => [farg[0] * kvar, farg[1] * kvar, farg[2] * kvar];

/** Avskrift av medMask i visning/scen3d/filmyta.ts, som innehall inte får läsa. Ändras kurvan där ändras den här. */
function vidBordet({ ruta }: Frilagd, { bredd, hojd }: Storlek = BILD) {
  const vid = (x: number, y: number): number => (y * bredd + x) * 3;
  const tackning = (x: number, y: number): number => {
    const t = Math.min(1, Math.max(0, (ruta[vid(x, y + hojd) + 1]! / 255 - 0.02) / 0.96));
    return t * t * (3 - 2 * t);
  };
  const farg = (x: number, y: number): Farg => [ruta[vid(x, y)]!, ruta[vid(x, y) + 1]!, ruta[vid(x, y) + 2]!];
  const framfor = (x: number, y: number, bakom: Farg): Farg => {
    const [film, t] = [farg(x, y), tackning(x, y)];
    const blanda = (k: 0 | 1 | 2): number => Math.min(film[k], t * 255) + bakom[k] * (1 - t);
    return [blanda(0), blanda(1), blanda(2)];
  };
  return { tackning, farg, framfor };
}
const nara = (fick: number, vantat: number, slack: number, var_: string): void =>
  assert.ok(Math.abs(fick - vantat) <= slack, `${var_}: ${fick.toFixed(3)}, väntat ${vantat.toFixed(3)}`);
const frilagg = (motiv: Motiv): Frilagd => skapaFrilaggning(RENT, BILD, DEL)(rita(motiv));

/** En kropp med en glipa mellan arm och bål. */
const FIGUR: Motiv = (x, y) => (lada(x, y, 80.5, 60, 240.5, 200) && !lada(x, y, 140, 100, 170, 160) ? HUD : GRON);

test('dealern täcker, glipan mellan arm och kropp är klar och kanten är halv, i två bredder', () => {
  for (const [bild, del, skala] of [[BILD, DEL, 1], [{ bredd: 640, hojd: 480 }, DEL, 2]] as const) {
    const fri = skapaFrilaggning(RENT, bild, del)(rita(FIGUR, bild, skala));
    const { tackning, farg, framfor } = vidBordet(fri, bild);
    assert.equal(fri.hal, null);
    assert.equal(tackning(100 * skala, 80 * skala), 1);
    assert.deepEqual(farg(100 * skala, 80 * skala), HUD);
    assert.equal(tackning(155 * skala, 130 * skala), 0);
    assert.equal(tackning(30 * skala, 30 * skala), 0);
    if (skala !== 1) continue;
    for (const x of [80, 240]) {
      nara(tackning(x, 90), 0.5, 0.06, `kanten vid ${x}`);
      // Framför något annat än grönt är kanten hälften hud och hälften det nya, utan grön rand.
      for (const [k, tal] of framfor(x, 90, [200, 60, 200]).entries()) nara(tal, (HUD[k]! + [200, 60, 200][k]!) / 2, 12, `färg ${k} vid ${x}`);
    }
    for (const x of [79, 139 + 2, 241]) assert.equal(tackning(x, 130), 0);
    for (const x of [81, 239]) assert.equal(tackning(x, 90), 1);
  }
});

test('en liten grön yta inne i dealern är orörd', () => {
  const sten: Farg = [30, 110, 60];
  const fri = frilagg((x, y) => (lada(x, y, 110, 80, 115, 85) ? sten : FIGUR(x, y)));
  const { tackning, farg } = vidBordet(fri);
  assert.equal(fri.hal, null);
  assert.equal(tackning(112, 82), 1);
  assert.deepEqual(farg(112, 82), sten);
});

test('ett grönt plagg inne i dealern fäller spärren, som säger var, och plagget står kvar', () => {
  for (const plagg of [[25, 90, 35], [150, 235, 150]] as const) {
    const fri = frilagg((x, y) => (lada(x, y, 180, 90, 220, 110) ? plagg : FIGUR(x, y)));
    assert.deepEqual(fri.hal, { punkter: 800, x: 180, y: 90, bredd: 40, hojd: 20 });
    assert.equal(vidBordet(fri).tackning(200, 100), 1);
    assert.deepEqual(vidBordet(fri).farg(200, 100), plagg);
  }
});

test('ett mellangrönt plagg fäller spärren, inne i dealern och mot skärmen, men en glipa i ljus eller skugga gör det inte', () => {
  for (const plagg of [[40, 140, 60], [60, 170, 70], [30, 160, 50], [45, 130, 50], [50, 150, 60]] as const) {
    const inne = frilagg((x, y) => (lada(x, y, 180, 90, 220, 110) ? plagg : FIGUR(x, y)));
    assert.deepEqual(inne.hal, { punkter: 800, x: 180, y: 90, bredd: 40, hojd: 20 }, String(plagg));
    assert.equal(vidBordet(inne).tackning(200, 100), 1);
    assert.deepEqual(vidBordet(inne).farg(200, 100), plagg);
    assert.equal(frilagg((x, y) => (lada(x, y, 190, 80, 206, 180) ? plagg : FIGUR(x, y))).hal?.punkter, 1600, `${plagg}, en slips`);
    const trojan = frilagg((x, y) => (lada(x, y, 100, 120, 220, 240) ? plagg : lada(x, y, 120, 60, 200, 120) ? HUD : GRON));
    assert.ok(trojan.hal && trojan.hal.punkter > 13_000, `${plagg}: ${trojan.hal?.punkter} punkter`);
    assert.equal(vidBordet(trojan).tackning(160, 200), 1);
  }
  // Den sista har lite sken från huden runt om.
  for (const [glipa, skugga] of [[GRON, 0], [morkare(GRON, 0.8), 0.2], [morkare(GRON, 0.6), 0.4], [[30, 180, 42], 0]] as const) {
    const motiv: Motiv = (x, y) => (lada(x, y, 140, 100, 170, 160) ? glipa : FIGUR(x, y));
    const fri = skapaFrilaggning(RENT, BILD, DEL)(brusa(rita(motiv), 3));
    assert.equal(fri.hal, null, `glipan ${glipa}`);
    nara(vidBordet(fri).tackning(155, 130), skugga, 0.03, `glipan ${glipa}`);
  }
});

test('en hand som är suddig av fart fäller inte spärren', () => {
  const [vitt, blatt]: [Farg, Farg] = [[240, 240, 240], [30, 40, 120]];
  // Vitt når gränsen först. En bredare suddighet än så fäller spärren, se LAS-MIG.md.
  for (const [armen, bredder] of [[HUD, [8, 24, 40]], [vitt, [8, 16, 22]], [blatt, [8, 30, 60]]] as const) {
    for (const bredd of bredder) {
      const fri = frilagg((x) => {
        const andel = Math.min(1, Math.max(0, (140 - x) / bredd));
        return [0, 1, 2].map((k) => armen[k]! * andel + GRON[k]! * (1 - andel)) as unknown as Farg;
      });
      assert.equal(fri.hal, null, `${armen}, ${bredd} punkter suddig`);
    }
  }
});

test('grönt sken på mörkt tyg och mörkt hår är helt täckt', () => {
  const [tyg, har]: [Farg, Farg] = [[23, 31, 21], [12, 16, 11]];
  const motiv: Motiv = (x, y) => (lada(x, y, 80, 60, 240, 200) ? (y < 110 ? har : tyg) : GRON);
  const fri = skapaFrilaggning(RENT, BILD, DEL)(brusa(rita(motiv), 2));
  const { tackning } = vidBordet(fri);
  assert.equal(fri.hal, null);
  for (let y = 63; y < 197; y++) for (let x = 83; x < 237; x++) assert.equal(tackning(x, y), 1, `${x}, ${y}`);
});

const MATBILD: Storlek = { bredd: 320, hojd: 200 };
function mat(...motiv: readonly Motiv[]): RentGront | null {
  const matning = skapaGronmatning(MATBILD);
  for (const ett of motiv) matning.lagg(rita(ett, MATBILD));
  return matning.klar();
}
const faltet = (gront: RentGront, kolumn: number, rad: number): readonly number[] => gront.farger.slice((rad * gront.kolumner + kolumn) * 3).slice(0, 3);

test('det rena gröna följer ett ojämnt ljus, och en skugga som flyttar sig räknas inte in', () => {
  const ljuset: Motiv = (x) => morkare(GRON, 0.7 + (0.3 * x) / 320);
  const medSkugga = (x0: number): Motiv => (x, y) => morkare(ljuset(x, y), lada(x, y, x0, 40, x0 + 100, 160) ? 0.6 : 1);
  const gront = mat(medSkugga(20), medSkugga(180))!;
  assert.deepEqual([gront.form, gront.kolumner, gront.rader, gront.farger.length], [1, 32, 20, 1920]);
  for (const kolumn of [0, 6, 16, 22, 31]) nara(faltet(gront, kolumn, 10)[1]!, ljuset(kolumn * 10 + 5, 0)[1], 2, `fält ${kolumn}`);
});

test('ett fält som dealern alltid täcker får färgen av fälten intill, också när plagget är mörkgrönt', () => {
  for (const kropp of [HUD, [15, 65, 22]] as const) {
    const gront = mat((x, y) => (lada(x, y, 100, 50, 200, 200) ? kropp : GRON))!;
    for (let i = 0; i < gront.farger.length; i++) nara(gront.farger[i]!, GRON[i % 3]!, 1, `tal ${i}`);
  }
});

test('ändras ljuset under tagningen är bakgrunden ändå tom i varje ruta, och skuggan behåller sin kvot', () => {
  const medLjus = (kvar: number): Motiv => (x, y) => {
    const farg = lada(x, y, 120, 40, 200, 110) ? HUD : lada(x, y, 120, 110, 200, 130) ? morkare(GRON, 0.6) : GRON;
    return morkare(farg, kvar);
  };
  const tom = (kvar: number): Motiv => () => morkare(GRON, kvar);
  // Först en ljus ruta, en mörk och en plötslig, sedan ett ljus som sjunker jämnt.
  for (const foljd of [[1, 1.2, 1, 0.85], [1.3, 1, 1], [1, 0.96, 0.92, 0.88, 0.84, 0.8]]) {
    const gront = mat(...foljd.map(tom))!;
    const fri = skapaFrilaggning(gront, MATBILD);
    for (const kvar of foljd) {
      const svar = fri(rita(medLjus(kvar), MATBILD));
      const { tackning } = vidBordet(svar, MATBILD);
      assert.equal(svar.hal, null);
      for (let y = 0; y < 200; y++) for (let x = 0; x < 100; x++) assert.equal(tackning(x, y), 0, `ljus ${kvar} vid ${x}, ${y}`);
      nara(tackning(160, 121), 0.4, 0.03, `skuggan i ljuset ${kvar}`);
    }
  }
});

test('ett fält som bara syns i en ljus ruta får samma rena gröna som de andra', () => {
  const [forst, sedan]: [Motiv, Motiv] = [(x) => (x < 100 ? HUD : GRON), (x) => (x >= 220 ? HUD : morkare(GRON, 1.25))];
  const gront = mat(forst, sedan)!;
  for (const [i, tal] of gront.farger.entries()) nara(tal, GRON[i % 3]!, 2, `tal ${i}`);
});

test('brus får inte det rena gröna att krypa uppåt i en lång tagning', () => {
  const matning = skapaGronmatning(MATBILD);
  const ren = rita(() => GRON, MATBILD);
  let fro = 3;
  for (let i = 0; i < 300; i++) {
    // Varje fält får sitt eget lilla fel i varje ruta, upp till en procent.
    const fel = Array.from({ length: 640 }, () => ((fro = (fro * 48271) % 2147483647) % 5) - 2);
    // Efter den första rutan är ljuset svagare, så att varje ruta räknas om.
    const kvar = i === 0 ? 1 : 0.9;
    matning.lagg(ren.map((tal, n) => Math.round(tal * kvar) + (n % 3 === 1 ? fel[Math.floor(n / 3 / 3200) * 32 + Math.floor(((n / 3) % 320) / 10)]! : 0)));
  }
  for (const [i, tal] of matning.klar()!.farger.entries()) nara(tal, GRON[i % 3]!, 5, `tal ${i}`);
});

test('en skugga som ligger still hela tagningen är hel, aldrig mörkare vid kanten än i mitten', () => {
  const bild: Storlek = { bredd: 640, hojd: 360 };
  // Vid 1280 punkters bredd: en skugga under dealern med 20 punkters mjuk kant, 420 punkter bred.
  for (const [styrka, nederkant] of [[0.5, 520], [0.35, 520], [0.2, 520], [0.2, 660]] as const) {
    const motiv: Motiv = (x, y) => {
      if (lada(x, y, 500, 160, 780, 400)) return HUD;
      const inne = Math.min(x - 430, 850 - x, y - 380, nederkant - y);
      return morkare(GRON, 1 - styrka * Math.min(1, Math.max(0, inne / 20)));
    };
    const ruta = rita(motiv, bild, 0.5);
    const matning = skapaGronmatning(bild);
    for (let i = 0; i < 3; i++) matning.lagg(ruta);
    const gront = matning.klar()!;
    const svar = skapaFrilaggning(gront, bild)(ruta);
    const { tackning } = vidBordet(svar, bild);
    assert.equal(svar.hal, null);
    const mitten = tackning(320, 232);
    nara(mitten, styrka <= 0.4 ? styrka : 0.48, 0.03, `mitten av skuggan ${styrka}`);
    for (let x = 200; x < 440; x++) assert.ok(tackning(x, 232) <= mitten + 0.02, `skuggan ${styrka} vid ${x}: ${tackning(x, 232)} mot ${mitten}`);
    for (let y = 205; y < nederkant / 2 + 20; y++) assert.ok(tackning(320, y) <= mitten + 0.02, `skuggan ${styrka} i höjd ${y}`);
    assert.equal(tackning(100, 100), 0);
  }
});

test('skärmens eget ljus är ingen skugga: ett mörkare bord ända ut i kanten, och ett ljus som ändras långsamt', () => {
  const bordet: Motiv = (_x, y) => morkare(GRON, y < 120 ? 1 : 0.75);
  const hornen: Motiv = (x, y) => morkare(GRON, 1 - 0.3 * (Math.hypot(x - 160, y - 100) / 189) ** 2);
  const mittenMork: Motiv = (x, y) => morkare(GRON, 0.75 + 0.25 * (Math.hypot(x - 160, y - 100) / 189));
  for (const [namn, motiv] of Object.entries({ bordet, hornen, mittenMork })) {
    const { tackning } = vidBordet(skapaFrilaggning(mat(motiv)!, MATBILD)(rita(motiv, MATBILD)), MATBILD);
    for (let y = 0; y < 200; y++) {
      // Rutnätet är mjukt mellan fälten, så en skarp kant i ljuset syns svagt i fältet intill.
      if (namn === 'bordet' && Math.abs(y - 120) < 12) continue;
      for (let x = 0; x < 320; x++) assert.equal(tackning(x, y), 0, `${namn} vid ${x}, ${y}`);
    }
  }
});

test('ett plagg i en annan grön ton blir aldrig det rena gröna, fast det täcker hela tagningen och når bildens kant', () => {
  // Det andra plagget täcker mer av bilden än skärmen gör, och följer inte rutnätet.
  for (const [x0, y0, x1] of [[100, 120, 220], [35, 80, 285]] as const) {
    for (const plagg of [[40, 140, 60], [60, 170, 70], [30, 160, 50], [45, 130, 50], [150, 235, 150]] as const) {
      const motiv = (huvudet: number): Motiv => (x, y) => (lada(x, y, x0, y0, x1, 240) ? plagg : lada(x, y, huvudet, 20, huvudet + 60, y0) ? HUD : GRON);
      const rutor = [120, 130, 140].map((huvudet) => rita(motiv(huvudet)));
      const matning = skapaGronmatning(BILD);
      for (const ruta of rutor) matning.lagg(ruta);
      const gront = matning.klar()!;
      for (const [i, tal] of gront.farger.entries()) nara(tal, GRON[i % 3]!, 1, `${plagg}, tal ${i}`);
      for (const ruta of rutor) {
        const fri = skapaFrilaggning(gront, BILD)(ruta);
        // Det ljusaste plagget räknas först två punkter in, som en kant.
        assert.ok(fri.hal && fri.hal.punkter > 0.95 * (x1 - x0) * (240 - y0), `${plagg}: ${fri.hal?.punkter} punkter`);
        nara(fri.hal.x, x0, 2, 'x');
        nara(fri.hal.y + fri.hal.hojd, 240, 0, 'nederkanten');
        assert.equal(vidBordet(fri).tackning(160, 180), 1);
        assert.deepEqual(vidBordet(fri).farg(160, 180), plagg);
        assert.equal(vidBordet(fri).tackning(10, 10), 0);
      }
    }
  }
  // Har plagget mer grönt än skärmen tas det för skärmen, och då är det skärmen som fäller spärren.
  const nastanAllt = rita((x, y) => (lada(x, y, 10, 20, 310, 240) ? [60, 170, 70] : GRON));
  const matning = skapaGronmatning(BILD);
  matning.lagg(nastanAllt);
  assert.ok(skapaFrilaggning(matning.klar()!, BILD)(nastanAllt).hal);
});

test('en skärm vars ton glider över bilden, med ljusfall mot kanterna och ett mörkare bord, är skärm överallt', () => {
  // Rött och blått mot grönt ökar med 0,2 från vänster till höger, som när en varm lampa står på ena sidan.
  const skarmen: Motiv = (x, y) => {
    const [g, varmt] = [180 * (1 - 0.3 * (Math.hypot(x - 160, y - 100) / 189) ** 2) * (y < 120 ? 1 : 0.8), (0.2 * x) / 320];
    return [(20 / 180 + varmt) * g, g, (30 / 180 + varmt) * g];
  };
  const svar = skapaFrilaggning(mat(skarmen)!, MATBILD)(brusa(rita(skarmen, MATBILD), 3));
  assert.equal(svar.hal, null);
  const { tackning } = vidBordet(svar, MATBILD);
  // Rutnätet är mjukt mellan fälten, så bordets skarpa kant syns svagt i fältet intill.
  for (let y = 0; y < 200; y++) for (let x = 0; x < 320; x++) if (Math.abs(y - 120) >= 12) assert.equal(tackning(x, y), 0, `${x}, ${y}`);
});

test('utan grön bakgrund blir mätningen null', () => {
  assert.equal(mat(), null);
  assert.equal(mat(() => [90, 90, 95]), null);
  assert.equal(mat((x, y) => (lada(x, y, 100, 50, 140, 90) ? GRON : HUD)), null);
});

test('skuggan är en kvot mot det rena gröna, aldrig mörkare än taket, och brus ger ingen', () => {
  const styrkor = [0.8, 0.65, 0.3] as const;
  const motiv: Motiv = (x, y) => morkare(GRON, y >= 100 && y < 118 ? (styrkor[Math.floor(x / 107)] ?? 1) : 1);
  const { tackning, farg } = vidBordet(skapaFrilaggning(RENT, BILD, DEL)(brusa(rita(motiv), 6)));
  nara(tackning(50, 109), 0.2, 0.02, 'svag skugga');
  nara(tackning(160, 109), 0.35, 0.02, 'skugga');
  assert.ok(tackning(270, 109) > 0.5 && tackning(270, 109) <= 0.602, `taket: ${tackning(270, 109)}`);
  assert.deepEqual(farg(160, 109), [0, 0, 0]);
  for (let y = 0; y < 80; y++) for (let x = 0; x < 320; x++) assert.equal(tackning(x, y), 0, `${x}, ${y}`);
});

test('mellan en hand och dess skugga finns ingen mörk rand', () => {
  const { framfor, tackning } = vidBordet(frilagg((x, y) => (x < 120.5 ? HUD : x < 180 && y > 40 ? morkare(GRON, 0.6) : GRON)));
  const vitt: Farg = [240, 240, 240];
  nara(tackning(150, 120), 0.4, 0.02, 'skuggan');
  // Den mörkaste punkten på vägen från handen ut i skuggan får inte vara mörkare än skuggan själv.
  const skuggan = framfor(150, 120, vitt)[0];
  for (let x = 110; x < 150; x++) {
    const farg = framfor(x, 120, vitt);
    assert.ok(farg[0] >= skuggan - 4, `mörk rand vid ${x}: ${farg[0].toFixed(0)} mot ${skuggan.toFixed(0)}`);
    assert.ok(farg[1] <= farg[0] + 4, `grön rand vid ${x}: ${farg.map(Math.round)}`);
  }
});

test('ett mörkgrönt plagg som rör skärmen och bildens kant fäller spärren, men inte en smal kontaktskugga', () => {
  const plagg: Farg = [12, 62, 20];
  const medPlagg = frilagg((x, y) => (lada(x, y, 100, 140, 220, 240) ? plagg : lada(x, y, 120, 60, 200, 140) ? HUD : GRON));
  assert.ok(medPlagg.hal && medPlagg.hal.punkter > 11_000, `${medPlagg.hal?.punkter} punkter`);
  nara(medPlagg.hal.x, 100, 1, 'x');
  nara(medPlagg.hal.y + medPlagg.hal.hojd, 240, 0, 'nederkanten');
  const { tackning, farg } = vidBordet(medPlagg);
  assert.equal(tackning(160, 238), 1);
  assert.deepEqual(farg(160, 200), plagg);

  const medSkugga = frilagg((x, y) => (lada(x, y, 80, 60, 240, 150) ? HUD : lada(x, y, 80, 150, 240, 162) ? morkare(GRON, 0.35) : GRON));
  assert.equal(medSkugga.hal, null);
  assert.ok(vidBordet(medSkugga).tackning(160, 157) <= 0.602);
});

test('masken ger tillbaka täckningen genom ytans kurva, och färgen är aldrig ljusare än den', () => {
  // En hand i fart: kanten går jämnt från hud till grönt över åtta punkter.
  const motiv: Motiv = (x) => {
    const hud = Math.min(1, Math.max(0, (124 - x) / 8));
    return [0, 1, 2].map((k) => HUD[k]! * hud + GRON[k]! * (1 - hud)) as unknown as Farg;
  };
  const { tackning, farg } = vidBordet(frilagg(motiv));
  for (const x of [118, 119, 120, 121]) nara(tackning(x, 120), (124 - x - 0.5) / 8, 0.12, `täckningen vid ${x}`);
  for (let x = 0; x < 320; x++) for (const tal of farg(x, 120)) assert.ok(tal <= tackning(x, 120) * 255 + 1e-6, `färgen vid ${x}`);
});

test('det tomma är helt svart i båda halvorna, det täckta helt vitt i masken, och varje ruta är ny', () => {
  const fri = skapaFrilaggning(RENT, BILD, DEL);
  const [tom, full] = [fri(rita(() => GRON)), fri(rita(() => HUD))];
  assert.equal(tom.ruta.length, 320 * 480 * 3);
  assert.ok(tom.ruta.every((tal) => tal === 0));
  assert.deepEqual(full.ruta.subarray(0, 320 * 240 * 3), rita(() => HUD));
  assert.ok(full.ruta.subarray(320 * 240 * 3).every((tal) => tal === 255));
});

test('en del av bilden ger samma svar som samma del av hela rutan', () => {
  const hela: Storlek = { bredd: 640, hojd: 400 };
  const gront = { form: 1, kolumner: 2, rader: 1, farger: [16, 140, 24, 20, 180, 30] } as const;
  // Skärmen är ljusare åt höger, som i mätningen.
  const skarmen: Motiv = (x) => morkare(GRON, (140 + 40 * Math.min(1, Math.max(0, x / 640 - 0.5))) / 180);
  const ruta = brusa(rita((x, y) => (lada(x, y, 420, 200, 700, 520) ? HUD : lada(x, y, 420, 520, 700, 560) ? morkare(skarmen(x, y), 0.6) : skarmen(x, y)), hela, 0.5), 3);
  const bild: Storlek = { bredd: 320, hojd: 200 };
  const [x0, y0] = [160, 100];
  const utsnitt = new Uint8Array(320 * 200 * 3);
  for (let y = 0; y < 200; y++) utsnitt.set(ruta.subarray(((y + y0) * 640 + x0) * 3).subarray(0, 960), y * 960);
  const stor = vidBordet(skapaFrilaggning(gront, hela)(ruta), hela);
  const liten = vidBordet(skapaFrilaggning(gront, bild, { x: 0.25, y: 0.25, bredd: 0.5, hojd: 0.5 })(utsnitt), bild);
  // Närmast snittet saknar delen det som ligger utanför.
  for (let y = 12; y < 188; y++) {
    for (let x = 12; x < 308; x++) {
      assert.equal(liten.tackning(x, y), stor.tackning(x + x0, y + y0), `${x}, ${y}`);
      assert.deepEqual(liten.farg(x, y), stor.farg(x + x0, y + y0), `${x}, ${y}`);
    }
  }
});

test('fel storlek, udda mått, en del utanför bilden och en trasig mätning nekas med en mening', () => {
  assert.throws(() => skapaFrilaggning(RENT, BILD)(new Uint8Array(12)), /Rutan har inte samma storlek/);
  assert.throws(() => skapaGronmatning(BILD).lagg(new Uint8Array(12)), /Rutan har inte samma storlek/);
  assert.throws(() => skapaFrilaggning(RENT, { bredd: 321, hojd: 240 }), /jämna tal/);
  assert.throws(() => skapaFrilaggning(RENT, { bredd: 0, hojd: 240 }), /hela tal över 0/);
  assert.throws(() => skapaFrilaggning(RENT, BILD, { ...DEL, x: 0.8 }), /utanför bilden/);
  assert.throws(() => skapaFrilaggning({ ...RENT, kolumner: 2 }, BILD), /fel antal tal/);
  assert.throws(() => skapaFrilaggning({ ...RENT, farger: [90, 90, 90] }, BILD), /inte är grön/);
});
