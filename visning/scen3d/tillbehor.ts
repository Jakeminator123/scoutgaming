// Skon med sin glidplatta, och slasken, som genomskinliga skivor efter måtten i MATT. Korten i dem är ett block var.
// Förlaga: casino 27cce132d, scenen/sko-och-lada.ts.
import type { Punkt } from '@scout/innehall-bord/format';
import { skomynning, slaskmitt } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { BufferAttribute, BufferGeometry, Color, Mesh, MeshStandardMaterial, type Scene, Vector3 } from 'three';
import { PAPPER, RYGG } from './kortbild.ts';
import { SKOR, SLASKAR } from './tillbehorslista.ts';
import type { Scendel, Tillbehorsval } from './typer.ts';

/** Plastens färg, och hur mycket den täcker på ytorna och i de slipade kanterna. */
type Utseende = { readonly farg: string; readonly yta: number; readonly kant: number };

/** Ett för varje id i tillbehorslista.ts. */
const UTSEENDEN: Readonly<Record<string, Utseende>> = {
  klar: { farg: '#eef4fb', yta: 0.1, kant: 0.5 },
  rokig: { farg: '#2b2622', yta: 0.45, kant: 0.8 },
};

/** Skivornas tjocklek i meter. Slaskens väggar står i MATT. */
const VAGG = 0.005;
const TUNN = 0.003;
const SLASKBOTTEN = 0.012;
/** Bredden på ramen bredvid öppningen där korten dras ut, och luften över nästa kort. */
const RAM = 0.0015;
const LUFT = 0.002;
/** Glidplattan är lägre än ett kort är tjockt, så att ett kort på filten alltid ligger över den. */
const PLATTA = 0.0002;
/** Korten i skon börjar så här långt bakom nästa kort, så att kortet som dras aldrig hamnar inne i dem. */
const BAKOM = 0.001;

/** En platt form utan inbuktningar, och vektorn genom dess tjocklek. */
type Skiva = { readonly form: readonly Punkt[]; readonly tjock: Punkt };
type Rgba = readonly [r: number, g: number, b: number, a: number];

const GRAD = Math.PI / 180;
const UPP: Punkt = [0, 1, 0];
const gang = ([x, y, z]: Punkt, k: number): Punkt => [x * k, y * k, z * k];
const plus = (...delar: readonly Punkt[]): Punkt =>
  delar.reduce<Punkt>((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], [0, 0, 0]);

function skonsSkivor(): { plast: Skiva[]; kort: Skiva } {
  const { fot, langd, bredd, hojdBak, hojdFram, framlutning, mynningshojd, baddlutning, leklangd } = MATT.sko;
  const { mitt, lang: tvars, kort: uppat, ut } = skomynning(MATT);
  const bakat: Punkt = [-tvars[2], 0, tvars[0]];
  /** Från fotens hörn mot spelarna: bakåt längs skon, tvärs över den mot dealern, och uppåt. */
  const P = (u: number, v: number, h: number): Punkt => plus(fot.motSpelarna, gang(bakat, u), gang(tvars, v), gang(UPP, h));
  /** I framsidans plan: uppåt längs den, och tvärs över. */
  const F = (s: number, v: number): Punkt => plus(fot.motSpelarna, gang(uppat, s), gang(tvars, v));
  const sin = Math.sin(framlutning * GRAD);
  const framtill = hojdFram / Math.tan(framlutning * GRAD);
  const profil = [[0, 0], [langd, 0], [langd, hojdBak], [framtill, hojdFram]] as const;
  const [inne, ute] = [VAGG + RAM, bredd - VAGG - RAM];
  const topp = hojdFram / sin;
  const oppning = mynningshojd / sin + MATT.kort.bredd + LUFT;
  // Ramens insida möter filten här, så att ingen plast ligger under den.
  const nertill = TUNN / Math.tan(framlutning * GRAD);
  const inat = gang(ut, -TUNN);
  const ram = (s0: number, s1: number, v0: number, v1: number): Skiva => ({ form: [F(s0, v0), F(s0, v1), F(s1, v1), F(s1, v0)], tjock: inat });
  const badd = plus(gang(bakat, Math.cos(baddlutning * GRAD)), gang(UPP, Math.sin(baddlutning * GRAD)));
  const baddstart = mynningshojd / Math.tan(framlutning * GRAD);
  const baddlangd = gang(badd, (langd - VAGG - baddstart) / Math.cos(baddlutning * GRAD));
  const [b0, b1] = [P(baddstart, VAGG, mynningshojd), P(baddstart, bredd - VAGG, mynningshojd)];
  const forst = plus(mitt, gang(badd, BAKOM));
  const horn = (a: number, b: number): Punkt => plus(forst, gang(tvars, (a * MATT.kort.hojd) / 2), gang(uppat, (b * MATT.kort.bredd) / 2));
  return {
    plast: [
      { form: profil.map(([u, h]) => P(u, 0, h)), tjock: gang(tvars, VAGG) },
      { form: profil.map(([u, h]) => P(u, bredd, h)), tjock: gang(tvars, -VAGG) },
      { form: [P(langd, VAGG, 0), P(langd, bredd - VAGG, 0), P(langd, bredd - VAGG, hojdBak), P(langd, VAGG, hojdBak)], tjock: gang(bakat, -VAGG) },
      ram(nertill, topp, VAGG, inne),
      ram(nertill, topp, ute, bredd - VAGG),
      ram(oppning, topp, inne, ute),
      { form: [b0, b1, plus(b1, baddlangd), plus(b0, baddlangd)], tjock: [0, -TUNN, 0] },
      { form: MATT.glidplatta.horn, tjock: [0, PLATTA, 0] },
    ],
    kort: { form: [horn(-1, -1), horn(1, -1), horn(1, 1), horn(-1, 1)], tjock: gang(badd, leklangd) },
  };
}

function slaskensSkivor(): { plast: Skiva[]; kort: Skiva } {
  const { bredd, djup, hojd, vagg, korthog } = MATT.slask;
  const { mitt, vridning } = slaskmitt(MATT);
  const [cos, sin] = [Math.cos(vridning * GRAD), Math.sin(vridning * GRAD)];
  const hoger: Punkt = [cos, 0, -sin];
  const fram: Punkt = [sin, 0, cos];
  const P = (a: number, d: number, h: number): Punkt => plus(mitt, gang(hoger, a), gang(fram, d), gang(UPP, h));
  const golv = (b: number, d: number, h: number): Punkt[] => [P(-b, d, h), P(b, d, h), P(b, -d, h), P(-b, -d, h)];
  const [b, d] = [bredd / 2, djup / 2];
  const framvagg = (sida: 1 | -1): Skiva => ({
    form: [P(-b, sida * d, SLASKBOTTEN), P(b, sida * d, SLASKBOTTEN), P(b, sida * d, hojd), P(-b, sida * d, hojd)],
    tjock: gang(fram, -sida * vagg),
  });
  const sidovagg = (sida: 1 | -1): Skiva => ({
    form: [P(sida * b, vagg - d, SLASKBOTTEN), P(sida * b, d - vagg, SLASKBOTTEN), P(sida * b, d - vagg, hojd), P(sida * b, vagg - d, hojd)],
    tjock: gang(hoger, -sida * vagg),
  });
  return {
    plast: [{ form: golv(b, d, 0), tjock: gang(UPP, SLASKBOTTEN) }, framvagg(1), framvagg(-1), sidovagg(1), sidovagg(-1)],
    kort: { form: golv(MATT.kort.bredd / 2, MATT.kort.hojd / 2, SLASKBOTTEN), tjock: gang(UPP, korthog) },
  };
}

/** Skivorna som ett nät. Formens två sidor får färgen `yta`, och kanterna runt om färgen `kant`. */
function byggForm(skivor: readonly Skiva[], yta: Rgba, kant: Rgba): BufferGeometry {
  const lagen: number[] = [];
  const normaler: number[] = [];
  const farger: number[] = [];
  for (const { form, tjock } of skivor) {
    const bak = form.map((p) => plus(p, tjock));
    const mitt = new Vector3(...gang(plus(...form, ...bak), 1 / (2 * form.length)));
    const sida = (horn: readonly Punkt[], farg: Rgba): void => {
      const [a, b, c] = [horn[0]!, horn[1]!, horn[2]!].map((p) => new Vector3(...p)) as [Vector3, Vector3, Vector3];
      const ut = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      const vand = ut.dot(a.clone().sub(mitt)) < 0;
      if (vand) ut.negate();
      const runt = vand ? horn.toReversed() : horn;
      for (let i = 1; i + 1 < runt.length; i++) {
        for (const p of [runt[0]!, runt[i]!, runt[i + 1]!]) {
          lagen.push(...p);
          normaler.push(ut.x, ut.y, ut.z);
          farger.push(...farg);
        }
      }
    };
    sida(form, yta);
    sida(bak, yta);
    for (const [i, p] of form.entries()) {
      const nasta = (i + 1) % form.length;
      sida([p, form[nasta]!, bak[nasta]!, bak[i]!], kant);
    }
  }
  const nat = new BufferGeometry();
  nat.setAttribute('position', new BufferAttribute(new Float32Array(lagen), 3));
  nat.setAttribute('normal', new BufferAttribute(new Float32Array(normaler), 3));
  nat.setAttribute('color', new BufferAttribute(new Float32Array(farger), 4));
  return nat;
}

const rgba = (farg: string, tackning = 1): Rgba => [...new Color(farg).toArray(), tackning] as unknown as Rgba;

function laggDel(scen: Scene, namn: string, { plast, kort }: ReturnType<typeof skonsSkivor>, { farg, yta, kant }: Utseende): Scendel {
  const plasten = new Mesh(
    byggForm(plast, rgba(farg, yta), rgba(farg, kant)),
    // Plasten skriver inget djup, så ett kort bakom den syns alltid igenom.
    new MeshStandardMaterial({ vertexColors: true, transparent: true, depthWrite: false, roughness: 0.12 }),
  );
  plasten.name = namn;
  // Efter trycket på filten, som också är genomskinligt.
  plasten.renderOrder = 1;
  const korten = new Mesh(byggForm([kort], rgba(RYGG.farg), rgba(PAPPER)), new MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
  korten.name = `${namn}-kort`;
  korten.castShadow = korten.receiveShadow = true;
  scen.add(plasten, korten);
  return {
    slapp() {
      for (const { geometry, material } of [plasten, korten]) {
        geometry.dispose();
        material.dispose();
      }
      scen.remove(plasten, korten);
    },
  };
}

/** Ett okänt id ritas som det första i listan. */
const utseende = (id: string, forval: string): Utseende => (Object.hasOwn(UTSEENDEN, id) ? UTSEENDEN[id]! : UTSEENDEN[forval]!);

export function skapaTillbehor(scen: Scene): Scendel & { byt(val: Tillbehorsval | null): void } {
  let delar: readonly Scendel[] = [];
  const slapp = (): void => {
    for (const del of delar) del.slapp();
    delar = [];
  };
  return {
    byt(val) {
      slapp();
      if (!val) return;
      delar = [
        laggDel(scen, 'skon', skonsSkivor(), utseende(val.sko.id, SKOR[0]!.id)),
        laggDel(scen, 'slasken', slaskensSkivor(), utseende(val.slask.id, SLASKAR[0]!.id)),
      ];
    },
    slapp,
  };
}
