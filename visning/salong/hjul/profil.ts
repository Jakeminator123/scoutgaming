// Hjulets genomskärning från axeln och ut, i meter med bordets yta på höjden 0. Formerna svarvas ur samma profiler som kulan rullar på,
// så att den aldrig kan gå igenom dem. Ren räkning, utan webbläsare.

/** Ett hörn i en profil: avståndet från axeln, höjden, och radien som hörnet rundas med. */
export type Horn = readonly [ut: number, upp: number, rund?: number];
export type Profilpunkt = readonly [ut: number, upp: number];
/** En rundad profil. Ytan ligger till vänster om färdriktningen: uppåt pekar den utåt, och inåt pekar den uppåt. */
export type Profil = readonly Profilpunkt[];

export const KULRADIE = 0.0098;

/** Så långt får en rundning skilja sig från den riktiga bågen, i meter. Stora bågar får därför fler bitar än små. */
const AVVIKELSE = 0.00016;

/** Byter varje hörn som har en radie mot en båge. */
export function runda(horn: readonly Horn[], avvikelse = AVVIKELSE): Profil {
  const ut: Profilpunkt[] = [];
  for (const [i, [x, y, rund = 0]] of horn.entries()) {
    const fore = horn[i - 1];
    const efter = horn[i + 1];
    if (!rund || !fore || !efter) {
      ut.push([x, y]);
      continue;
    }
    const langdFore = Math.hypot(fore[0] - x, fore[1] - y);
    const langdEfter = Math.hypot(efter[0] - x, efter[1] - y);
    const a = [(fore[0] - x) / langdFore, (fore[1] - y) / langdFore] as const;
    const b = [(efter[0] - x) / langdEfter, (efter[1] - y) / langdEfter] as const;
    const halva = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1]))) / 2;
    const mot = Math.hypot(a[0] + b[0], a[1] + b[1]);
    if (mot < 1e-6) {
      ut.push([x, y]);
      continue;
    }
    // Bågen får aldrig äta mer än halva sidan, annars krockar den med nästa hörn.
    const tangent = Math.min(rund / Math.tan(halva), langdFore * 0.499, langdEfter * 0.499);
    const radie = tangent * Math.tan(halva);
    const djup = radie / Math.sin(halva) / mot;
    const mitt = [x + (a[0] + b[0]) * djup, y + (a[1] + b[1]) * djup] as const;
    const fran = Math.atan2(y + a[1] * tangent - mitt[1], x + a[0] * tangent - mitt[0]);
    const till = Math.atan2(y + b[1] * tangent - mitt[1], x + b[0] * tangent - mitt[0]);
    const svang = Math.atan2(Math.sin(till - fran), Math.cos(till - fran));
    const steg = Math.max(1, Math.ceil(Math.abs(svang) / (2 * Math.acos(Math.max(0, 1 - avvikelse / radie)))));
    for (let s = 0; s <= steg; s++) {
      const vinkel = fran + (svang * s) / steg;
      ut.push([mitt[0] + Math.cos(vinkel) * radie, mitt[1] + Math.sin(vinkel) * radie]);
    }
  }
  return ut;
}

/** Biten av en profil mellan två radier, räknat inåt från där den är som vidast. Utan `yttre` följer allt före med. */
export function skar(profil: Profil, yttre: number, inre: number): Profil {
  const vidast = profil.reduce((bast, [r], i) => (r > profil[bast]![0] ? i : bast), 0);
  const ut: Profilpunkt[] = [];
  for (const [i, punkt] of profil.entries()) {
    const forra = profil[i - 1];
    if (forra && i > vidast) {
      for (const grans of [yttre, inre]) {
        if (forra[0] > grans && punkt[0] < grans) {
          const t = (forra[0] - grans) / (forra[0] - punkt[0]);
          ut.push([grans, forra[1] + (punkt[1] - forra[1]) * t]);
        }
      }
    }
    if (punkt[0] >= inre && punkt[0] <= yttre) ut.push(punkt);
  }
  return ut;
}

/** Skålens yttersta radie och kantens höjd. */
export const SKALKANT = { radie: 0.4565, hojd: 0.1065 } as const;

/** Skålen utifrån och in: foten, buken, den rundade kanten, spåret där kulan går och slänten ned mot hjulet. */
export const SKALEN: readonly Horn[] = [
  [0.394, 0],
  [0.394, 0.0085, 0.002],
  [0.409, 0.0125, 0.003],
  [0.441, 0.032, 0.05],
  [SKALKANT.radie, 0.064, 0.035],
  [SKALKANT.radie, 0.09, 0.016],
  [0.447, SKALKANT.hojd, 0.012],
  [0.427, SKALKANT.hojd, 0.007],
  [0.4165, 0.0985, 0.005],
  [0.4105, 0.0775, 0.0135],
  [0.38, 0.0715, 0.006],
  [0.3205, 0.0515, 0.0016],
  [0.318, 0.03],
];

/** Nummerringen och facken, utifrån och in. Ringen lutar mot facken, och fackens botten är skålad så att kulan lägger sig i mitten. */
export const RINGEN: readonly Horn[] = [
  [0.3155, 0.03],
  [0.3155, 0.0508, 0.0012],
  [0.2665, 0.0425, 0.0012],
  [0.2622, 0.0275, 0.008],
  [0.235, 0.024, 0.12],
  [0.2075, 0.0268, 0.008],
  [0.203, 0.0395, 0.0012],
  [0.1985, 0.0405],
];

/** Konen, från fackens inre kant upp till korset. Den slutar en bit under korsets fot, så att kanten inte sticker igenom. */
export const KONEN: readonly Horn[] = [
  [0.1985, 0.0405],
  [0.196, 0.0422, 0.0015],
  [0.15, 0.0478, 0.12],
  [0.1, 0.0582, 0.1],
  [0.062, 0.0745, 0.04],
  [0.054, 0.0785],
];

/** Skotten mellan facken: från och till vilken radie de går, höjden i varje ände och halva tjockleken. */
export const SKOTT = { inre: 0.2035, yttre: 0.2662, hojdInre: 0.0392, hojdYttre: 0.0427, halvtjock: 0.0011 } as const;
export const skottetsHojd = (r: number): number =>
  SKOTT.hojdInre + ((r - SKOTT.inre) / (SKOTT.yttre - SKOTT.inre)) * (SKOTT.hojdYttre - SKOTT.hojdInre);

/** Diamanterna på slänten, som bromsar kulan. `langd` och `bredd` är från mitten till spetsen, och `vinkel` är den förstas plats. */
export const DIAMANT = { antal: 8, radie: 0.3505, vinkel: Math.PI / 8, langd: 0.0225, bredd: 0.0086, hojd: 0.0098, kant: 0.0024 } as const;
/** Diamant nummer `nr` ligger längs kulans bana om den är udda, annars pekar den mot axeln. */
export const liggerLangs = (nr: number): boolean => nr % 2 === 1;

/** Allt som kulan kan nudda, utifrån och in. */
const YTAN: Profil = [...runda(SKALEN), ...runda(RINGEN), ...runda(KONEN)];

/** Höjden där kulan vilar mot ett hörn. */
function vilaMotHorn(horn: Profilpunkt, r: number): number {
  const bredvid = Math.abs(r - horn[0]);
  return bredvid <= KULRADIE ? horn[1] + Math.sqrt(KULRADIE ** 2 - bredvid ** 2) : -Infinity;
}

/** Höjden där kulan vilar mot en rak sida. Den nuddar sidan rakt ut från den, så mitten ligger en radie från träffpunkten. */
function vilaMotSida(a: Profilpunkt, b: Profilpunkt, r: number): number {
  const dx = b[0] - a[0];
  const plant = Math.abs(dx) / Math.max(1e-9, Math.hypot(dx, b[1] - a[1]));
  if (plant < 1e-6) return -Infinity;
  const lutning = (b[1] - a[1]) / dx;
  const fot = r + KULRADIE * lutning * plant;
  if (fot < Math.min(a[0], b[0]) || fot > Math.max(a[0], b[0])) return -Infinity;
  return a[1] + (fot - a[0]) * lutning + KULRADIE * plant;
}

/** Höjden för kulans mitt när den ligger mot ytan så långt från axeln. Skotten räknas inte. */
export function vila(r: number): number {
  let hogst = vilaMotHorn(YTAN[0]!, r);
  for (let i = 1; i < YTAN.length; i++) hogst = Math.max(hogst, vilaMotSida(YTAN[i - 1]!, YTAN[i]!, r), vilaMotHorn(YTAN[i]!, r));
  return hogst;
}

/** Hur långt det är från en punkt till ytan. Proven visar med den att kulan aldrig går igenom. */
export function tillYtan(r: number, y: number): number {
  let narmast = Infinity;
  for (let i = 1; i < YTAN.length; i++) {
    const [[ax, ay], [bx, by]] = [YTAN[i - 1]!, YTAN[i]!];
    const langd = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = langd === 0 ? 0 : Math.max(0, Math.min(1, ((r - ax) * (bx - ax) + (y - ay) * (by - ay)) / langd));
    narmast = Math.min(narmast, Math.hypot(ax + (bx - ax) * t - r, ay + (by - ay) * t - y));
  }
  return narmast;
}

/**
 * Riktningen rakt ut från ytan i varje punkt. En lång sida väger tyngre än en kort båge, så att plana ytor förblir plana. På axeln pekar
 * den längs axeln: annars får en rundad topp en spets i ljuset.
 */
export function normaler(profil: Profil): readonly Profilpunkt[] {
  const sida = (i: number): Profilpunkt => {
    const [a, b] = [profil[i], profil[i + 1]];
    return a && b ? [b[1] - a[1], a[0] - b[0]] : [0, 0];
  };
  return profil.map(([r], i) => {
    const [fore, efter] = [sida(i - 1), sida(i)];
    const [x, y] = [fore[0] + efter[0], fore[1] + efter[1]];
    if (r === 0) return [0, Math.sign(y)];
    const langd = Math.hypot(x, y) || 1;
    return [x / langd, y / langd];
  });
}

/** Så nära måste något vara för att skugga en vrå, i meter. */
const SKUGGVIDD = 0.11;
const PROVSTEG = 0.003;

/** Punkter tätt längs alla profiler: det som kan skymma ljuset. */
export function skymmer(profiler: readonly Profil[]): readonly Profilpunkt[] {
  const ut: Profilpunkt[] = [];
  for (const profil of profiler) {
    for (let i = 1; i < profil.length; i++) {
      const [[ax, ay], [bx, by]] = [profil[i - 1]!, profil[i]!];
      const steg = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / PROVSTEG));
      for (let s = 0; s < steg; s++) ut.push([ax + ((bx - ax) * s) / steg, ay + ((by - ay) * s) / steg]);
    }
  }
  return ut;
}

/**
 * Hur mycket av himlen varje punkt på profilen ser, 0 till 1. Högsta hindret åt varje håll räknas, och det som är långt bort räknas
 * mindre.
 */
export function skuggor(profil: Profil, runtom: readonly Profilpunkt[]): readonly number[] {
  const ut = normaler(profil);
  return profil.map(([x, y], i) => {
    const [nx, ny] = ut[i]!;
    let inat = 0;
    let utat = 0;
    for (const [qx, qy] of runtom) {
      const [dx, dy] = [qx - x, qy - y];
      const avstand = Math.hypot(dx, dy);
      const over = dx * nx + dy * ny;
      if (avstand > SKUGGVIDD || over < avstand * 0.03) continue;
      const langs = dy * nx - dx * ny;
      const vinkel = Math.atan2(over, Math.abs(langs)) * (1 - (avstand / SKUGGVIDD) ** 2);
      if (langs < 0) inat = Math.max(inat, vinkel);
      else utat = Math.max(utat, vinkel);
    }
    return (Math.cos(inat) + Math.cos(utat)) / 2;
  });
}
