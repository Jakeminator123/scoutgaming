// Bordets tre färger och limelinjen som byter dem. Filten, trycket och träet läser samma värden, så att linjen går över allt på en gång.
//
// Två linjer kan vara ute samtidigt: byter någon färg mitt i ett svep går den förra linjen klart medan den nya börjar om från vänster.
import { MATT } from '@scout/innehall-bord/matt';
import { Color, type MeshStandardMaterial, Vector2 } from 'three';
import type { Rorelser } from '../rum/rorelse.ts';
import { LIME, mellan, mjuk } from '../rum/tal.ts';
import type { Bordsdel } from '../typer.ts';

type Farger = Parameters<Bordsdel['farga']>[0];
type Ton = keyof Farger;
type Varden = Record<string, { value: unknown }>;

/** Linjen börjar och slutar utanför sargen. */
const KANT = MATT.filt.bredd / 2 + 0.12;
/** Så långt bort står en linje som inte används. */
const BORTA = 9;

/** `sveptFarg` väljer bland färgen efter den nya linjen, efter den förra, och den som gällde innan. */
const SVEPKOD = /* glsl */ `
  uniform vec2 uSvep;
  uniform vec3 uLime;
  varying vec3 vBord;
  varying vec2 vBordUv;
  varying float vBage;
  vec3 sveptFarg(vec3 toner[3]) {
    float mjukt = max(fwidth(vBord.x), .0005);
    vec2 kvar = smoothstep(-mjukt, mjukt, vec2(vBord.x) - uSvep);
    return mix(toner[0], mix(toner[1], toner[2], kvar.y), kvar.x);
  }
  // Linjen, och ett kort sken efter den.
  vec3 svepljus() {
    vec2 bakom = uSvep - vBord.x;
    vec2 linje = exp(-bakom * bakom / .0000018) * 1.5 + step(0., bakom) * exp(-max(bakom, 0.) / .045) * .16;
    return uLime * (linje.x + linje.y);
  }`;

export function skapaFarger() {
  const toner = (): Color[] => [new Color(), new Color(), new Color()];
  const farger: Record<Ton, { value: Color[] }> = { filt: { value: toner() }, tryck: { value: toner() }, tra: { value: toner() } };
  const svep = { value: new Vector2(BORTA, BORTA) };
  const lime = { value: new Color(LIME) };
  const satt = (nr: number, nya: Farger): void => {
    for (const ton of Object.keys(farger) as Ton[]) farger[ton].value[nr]!.set(nya[ton]);
  };
  return {
    lime,
    /**
     * Ger ett material läget på bordet och svepets värden. `par` är materialets egna namn, och `kod` körs när ytans färg, normal och
     * glans är lästa men lampan ännu inte har räknats.
     */
    lagg(material: MeshStandardMaterial, namn: string, egna: Varden, par: string, kod: string): void {
      material.onBeforeCompile = (program) => {
        Object.assign(program.uniforms, { uSvep: svep, uLime: lime }, egna);
        program.vertexShader = program.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float bage;\nvarying vec3 vBord;\nvarying vec2 vBordUv;\nvarying float vBage;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBord = position;\nvBordUv = uv;\nvBage = bage;');
        program.fragmentShader = program.fragmentShader
          .replace('#include <common>', `#include <common>\n${SVEPKOD}\n${par}`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n{\n${kod}\n}`);
      };
      // Utan en egen nyckel delar three programmet med ett vanligt material.
      material.customProgramCacheKey = () => `salong-bord-${namn}`;
    },
    ton: (ton: Ton) => farger[ton],
    /** Se Bordsdel.farga. */
    farga(nya: Farger, sekunder: number, rorelser: Rorelser): Promise<void> {
      if (!(sekunder > 0)) {
        rorelser.stanna('svep');
        rorelser.stanna('svep-forra');
        svep.value.set(BORTA, BORTA);
        for (let nr = 0; nr < 3; nr++) satt(nr, nya);
        return Promise.resolve();
      }
      // Den förra linjen flyttar ett steg bakåt och går klart. Det som låg längst bak är då borta.
      for (const { value } of Object.values(farger)) {
        value[2]!.copy(value[1]!);
        value[1]!.copy(value[0]!);
      }
      satt(0, nya);
      const forra = svep.value.x;
      if (forra < KANT) {
        const tid = (sekunder * (KANT - forra)) / (2 * KANT);
        void rorelser.kor('svep-forra', tid, (t) => void (svep.value.y = t === 1 ? BORTA : mellan(forra, KANT, t)));
      }
      svep.value.x = -KANT;
      return rorelser.kor('svep', sekunder, (t) => void (svep.value.x = t === 1 ? BORTA : mellan(-KANT, KANT, mjuk(t))));
    },
  };
}

export type Bordsfarger = ReturnType<typeof skapaFarger>;
