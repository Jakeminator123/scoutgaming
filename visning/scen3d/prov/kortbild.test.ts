import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Kortlage } from '@scout/innehall-bord/format';
import { kortHorn } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { HANDER, radkort } from '@scout/innehall-bord/platser';
import { LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import { ritaKortbild, ruta, VALORHORN, VALORMITT } from '../kortbild.ts';
import type { Kortmotiv } from '../typer.ts';

const VALORER = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
const FARGER = ['♠', '♥', '♦', '♣'] as const;
const LEKEN: readonly Kortmotiv[] = FARGER.flatMap((s) => VALORER.map((r) => ({ r, s })));
const ALLA = [...LEKEN, null, 'kant'] as const;
const namn = (motiv: (typeof ALLA)[number]): string => (motiv === null ? 'baksidan' : motiv === 'kant' ? 'kanten' : motiv.r + motiv.s);

type Drag = { slag: 'text' | 'form' | 'linje' | 'yta'; text: string; farg: string; x: readonly number[]; y: readonly number[] };

/** Ritar kortens bild på en påhittad duk som skriver upp var varje drag hamnar, i bildpunkter. */
function ritaPaProv() {
  const drag: Drag[] = [];
  const duk = { width: 0, height: 0, getContext: () => pensel };
  let lage = { x: 0, y: 0, sx: 1, sy: 1, klipp: null as null | readonly number[] };
  const sparade: (typeof lage)[] = [];
  let punkter: (readonly [number, number])[] = [];
  const till = (x: number, y: number) => [lage.x + x * lage.sx, lage.y + y * lage.sy] as const;
  const skriv = (slag: Drag['slag'], farg: string, horn: typeof punkter, text = '') => {
    const [v, o, h, n] = lage.klipp ?? [-Infinity, -Infinity, Infinity, Infinity];
    drag.push({
      slag, text, farg,
      x: horn.map(([x]) => Math.min(Math.max(x, v!), h!)),
      y: horn.map(([, y]) => Math.min(Math.max(y, o!), n!)),
    });
  };
  const ram = (x: number, y: number, b: number, h: number) => [till(x, y), till(x + b, y), till(x + b, y + h), till(x, y + h)];
  const pensel = {
    font: '', fillStyle: '', strokeStyle: '', lineWidth: 0, textAlign: 'start', textBaseline: 'alphabetic',
    save: () => void sparade.push(lage),
    restore: () => void (lage = sparade.pop()!),
    translate(x: number, y: number) {
      const [nyttX, nyttY] = till(x, y);
      lage = { ...lage, x: nyttX, y: nyttY };
    },
    scale: (x: number, y: number) => void (lage = { ...lage, sx: lage.sx * x, sy: lage.sy * y }),
    beginPath: () => void (punkter = []),
    moveTo: (x: number, y: number) => void punkter.push(till(x, y)),
    lineTo: (x: number, y: number) => void punkter.push(till(x, y)),
    // Stödpunkterna ligger alltid utanför kurvan, så de räcker som yttre gräns.
    bezierCurveTo: (...tal: number[]) => void punkter.push(till(tal[0]!, tal[1]!), till(tal[2]!, tal[3]!), till(tal[4]!, tal[5]!)),
    arc: (x: number, y: number, r: number) => void punkter.push(...ram(x - r, y - r, 2 * r, 2 * r)),
    closePath: () => {},
    rect: (x: number, y: number, b: number, h: number) => void punkter.push(...ram(x, y, b, h)),
    clip: () => void (lage = { ...lage, klipp: [...punkter[0]!, ...punkter[2]!] }),
    fill: () => skriv('form', pensel.fillStyle, punkter),
    stroke: () => skriv('linje', pensel.strokeStyle, punkter),
    fillRect: (x: number, y: number, b: number, h: number) => skriv('yta', pensel.fillStyle, ram(x, y, b, h)),
    measureText: (text: string) => ({ width: text.length * Number.parseFloat(pensel.font.split(' ')[1]!) * 0.6 }),
    fillText(text: string) {
      const storlek = Number.parseFloat(pensel.font.split(' ')[1]!);
      const [b, h] = [pensel.measureText(text).width, storlek * 0.716];
      const [v, o] = [pensel.textAlign === 'center' ? -b / 2 : 0, pensel.textBaseline === 'alphabetic' ? -h : -h / 2];
      skriv('text', pensel.fillStyle, ram(v, o, b, h), text);
    },
  };
  const fore = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => duk } });
  try {
    const bild = ritaKortbild();
    return { bild, duk, drag };
  } finally {
    if (fore) Object.defineProperty(globalThis, 'document', fore);
    else Reflect.deleteProperty(globalThis, 'document');
  }
}

const bredden = (r: Kortmotiv['r'], valor: typeof VALORHORN | typeof VALORMITT = VALORHORN): number => (r === '10' ? valor.tiansBredd : valor.bredd);

/** Rutan i bildpunkter, med y nedåt som på duken. */
function iPunkter(motiv: (typeof ALLA)[number], duk: { width: number; height: number }) {
  const { u0, v0, u1, v1 } = ruta(motiv);
  return { vanster: u0 * duk.width, hoger: u1 * duk.width, over: (1 - v1) * duk.height, under: (1 - v0) * duk.height };
}

test('52 motiv, baksidan och kanten har var sin ruta i bilden, med luft emellan och kortets form', () => {
  const { duk } = ritaPaProv();
  const rutor = ALLA.map((motiv) => ({ motiv, ...iPunkter(motiv, duk) }));
  assert.equal(rutor.length, 54);
  for (const [i, a] of rutor.entries()) {
    assert.ok(a.vanster >= 8 && a.over >= 8 && a.hoger <= duk.width - 8 && a.under <= duk.height - 8, `${namn(a.motiv)} går utanför bilden`);
    const form = (a.under - a.over) / (a.hoger - a.vanster);
    assert.ok(Math.abs(form - MATT.kort.hojd / MATT.kort.bredd) < 1e-6, `${namn(a.motiv)} har formen ${form}`);
    for (const b of rutor.slice(i + 1)) {
      // 32 punkter: bilden kan halveras fem gånger innan två rutor möts.
      const luft = Math.max(a.vanster - b.hoger, b.vanster - a.hoger, a.over - b.under, b.over - a.under);
      assert.ok(luft >= 32, `${namn(a.motiv)} och ${namn(b.motiv)} har ${luft} punkter emellan`);
    }
  }
  assert.throws(() => ruta({ r: '1', s: '♠' } as never), /finns inte/);
});

test('varje framsida har sin egen valör och färg, och inget ritas utanför sin ruta', () => {
  const { duk, drag } = ritaPaProv();
  const kvar = new Set(drag.filter(({ slag, x }) => slag !== 'yta' || Math.max(...x) - Math.min(...x) < duk.width));
  const hamta = (motiv: (typeof ALLA)[number]) => {
    const { vanster, hoger, over, under } = iPunkter(motiv, duk);
    const mina = [...kvar].filter(({ x, y }) => {
      const e = 0.01;
      return Math.min(...x) > vanster - e && Math.max(...x) < hoger + e && Math.min(...y) > over - e && Math.max(...y) < under + e;
    });
    for (const d of mina) kvar.delete(d);
    return { mina, vanster, hoger, over, under };
  };
  const former = new Map<string, string>();
  for (const motiv of LEKEN) {
    const { mina, vanster, hoger, over, under } = hamta(motiv);
    const texter = mina.filter(({ slag }) => slag === 'text');
    assert.deepEqual(texter.map(({ text }) => text), [motiv.r, motiv.r, motiv.r], `${namn(motiv)} har fel valör`);
    const skala = (hoger - vanster) / MATT.kort.bredd;
    const [luft, bredd, hojd] = [VALORHORN.luft * skala, bredden(motiv.r) * skala, VALORHORN.hojd * skala];
    const ram = ({ x, y }: Drag) => [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)].map((tal) => Math.round(tal * 100) / 100);
    const vantat = [
      [vanster + luft, vanster + luft + bredd, over + luft, over + luft + hojd],
      [hoger - luft - bredd, hoger - luft, under - luft - hojd, under - luft],
    ].map((rad) => rad.map((tal) => Math.round(tal * 100) / 100));
    assert.deepEqual(texter.slice(0, 2).map(ram), vantat, `${namn(motiv)}: valören står inte där VALORHORN säger`);
    const [v, h, o, u] = ram(texter[2]!) as [number, number, number, number];
    const stor = [h - v - bredden(motiv.r, VALORMITT) * skala, u - o - VALORMITT.hojd * skala, o + u - over - under];
    assert.ok(stor.every((fel) => Math.abs(fel) < 0.05), `${namn(motiv)}: den stora valören har fel mått eller står inte mitt på höjden`);
    const farger = mina.filter(({ slag }) => slag === 'form');
    for (const [i, ena] of texter.entries()) {
      const [v1, h1, o1, u1] = ram(ena) as [number, number, number, number];
      for (const annan of [...texter.slice(i + 1), ...farger]) {
        const [v2, h2, o2, u2] = ram(annan) as [number, number, number, number];
        assert.ok(h1 <= v2 || h2 <= v1 || u1 <= o2 || u2 <= o1, `${namn(motiv)}: valören går in i ett annat tecken`);
      }
    }
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(farger[0]!.farg.slice(i, i + 2), 16));
    assert.equal(r! > 2 * Math.max(g!, b!), motiv.s === '♥' || motiv.s === '♦', `${namn(motiv)} har fel kulör`);
    assert.ok([...texter, ...farger].every(({ farg }) => farg === farger[0]!.farg), `${namn(motiv)} har två kulörer`);
    // Formen, räknad från rutans hörn. Samma för alla valörer i en färg, och olika för de fyra färgerna. Tian är bredare, så där
    // står färgen längre in.
    const slag = motiv.s + (motiv.r === '10' ? ' tian' : '');
    const form = JSON.stringify(farger.map(({ x, y }) => [x.map((tal) => Math.round(tal - vanster)), y.map((tal) => Math.round(tal - over))]));
    assert.equal(form, former.get(slag) ?? form, `${namn(motiv)} har fel färg`);
    former.set(slag, form);
  }
  assert.equal(new Set(former.values()).size, 8);
  const rygg = hamta(null).mina;
  assert.ok(rygg.some(({ slag }) => slag === 'yta') && !rygg.some(({ slag }) => slag === 'text' || slag === 'form'), 'baksidan är inte ett rött tryck');
  assert.deepEqual(hamta('kant').mina, [], 'kanten är inte bara papper');
  assert.deepEqual([...kvar].map(({ slag, text }) => slag + text), [], 'något ritades utanför rutorna');
  assert.ok(drag.every(({ text }) => !/[♠♥♦♣]/u.test(text)), 'en färg skrivs som tecken');
});

test('bilden är i sRGB och har mindre kopior för kort långt bort', () => {
  const { bild } = ritaPaProv();
  assert.equal(bild.colorSpace, SRGBColorSpace);
  assert.equal(bild.minFilter, LinearMipmapLinearFilter);
  assert.equal(bild.generateMipmaps, true);
  assert.ok(bild.anisotropy > 1);
});

/** Om punkten på filten ligger under kortet. */
function under([x, z]: readonly [number, number], kort: Kortlage): boolean {
  const horn = kortHorn(kort);
  return horn.every(([ax, , az], i) => {
    const [bx, , bz] = horn[(i + 1) % 4]!;
    return (bx - ax) * (z - az) - (bz - az) * (x - ax) <= 0;
  });
}

/** Hur stor del av valören som syns, i det hörn där den syns bäst. */
function synlig(kort: Kortlage, ovanpa: readonly Kortlage[], bredd: number): number {
  const N = 20;
  const [naraVanster, , bortaHoger, bortaVanster] = kortHorn(kort) as [readonly number[], unknown, readonly number[], readonly number[]];
  const andelar = [false, true].map((naraTillHoger) => {
    let syns = 0;
    for (let i = 0; i < N * N; i++) {
      let langsMed = (VALORHORN.luft + (((i % N) + 0.5) / N) * bredd) / MATT.kort.bredd;
      let nedat = (VALORHORN.luft + ((Math.floor(i / N) + 0.5) / N) * VALORHORN.hojd) / MATT.kort.hojd;
      if (naraTillHoger) [langsMed, nedat] = [1 - langsMed, 1 - nedat];
      const [x, z] = [0, 2].map((d) => bortaVanster[d]! + (bortaHoger[d]! - bortaVanster[d]!) * langsMed + (naraVanster[d]! - bortaVanster[d]!) * nedat);
      if (!ovanpa.some((annat) => under([x!, z!], annat))) syns++;
    }
    return syns / (N * N);
  });
  return Math.max(...andelar);
}

test('minst 70 procent av en valör syns på varje kort, i alla 28 händer med 2 till 7 kort', () => {
  // Kravet får inte klaras med tecken som är för små för att läsas.
  assert.ok(VALORHORN.bredd >= MATT.kort.bredd * 0.2 && VALORHORN.hojd >= VALORHORN.bredd, 'valören i hörnet är för liten');
  assert.ok(VALORMITT.bredd >= MATT.kort.bredd / 3 && VALORMITT.hojd >= MATT.kort.hojd * 0.45, 'valören i mitten är för liten');
  const hander = Object.entries(HANDER);
  assert.equal(hander.length, 28);
  const [forsta] = hander[0]!;
  const ett = radkort(HANDER[forsta]!, 1);
  assert.equal(synlig(ett, [], VALORHORN.bredd), 1);
  assert.equal(synlig(ett, [ett], VALORHORN.bredd), 0);
  for (const [hand, rad] of hander) {
    for (let antal = 2; antal <= 7; antal++) {
      const korten = Array.from({ length: antal }, (_, i) => radkort(rad, i + 1));
      for (const [i, kort] of korten.entries()) {
        const andel = Math.min(...[bredden('10'), bredden('A')].map((bredd) => synlig(kort, korten.slice(i + 1), bredd)));
        assert.ok(andel >= 0.7, `${hand} med ${antal} kort: bara ${Math.round(andel * 100)} procent av valören syns på kort ${i + 1}`);
      }
    }
  }
});
