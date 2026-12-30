// Scenen Gammalt och nytt: samma giv ur två mappar bredvid varandra, alltid med samma ruta på båda sidor.
// Har servern inte båda mapparna visas en giv som är byggd i kod, med ritade bilder.
import { type Filmhuvud, videohuvud } from '@scout/visning-scen3d';
import type { Givpar, Givsida, Jamforsida, Matning } from '../kontrakt.ts';
import type { Punkt } from '../provdocka/typer.ts';
import { helaBordet, iBilden, kortetsHorn, narmast, samkor, skiljer, utsnitt, type Vy } from './avstand.ts';
import { FILMADRESS, GIVADRESS } from './mall.ts';
import { ritadFilm } from './ritad-film.ts';
import { ritadGiv } from './ritad-giv.ts';
import { type Duk, fonster, type Ritpenna, type Rityta } from './webbtyper.ts';

const SIDOR = ['gammal', 'ny'] as const;
const ORDEN = { gammal: 'Gammal', ny: 'Ny' };
/** På en smalare yta än så ligger bilderna över varandra. */
const SMAL = 600;
const MELLANRUM = 4;
/** Så många meter av bordet syns minst nära handen, på bildens kortaste led. */
const NARA = 0.32;
/** Så många rutor åt varje håll jämnas bildens mitt ut över, så att den inte hoppar när en annan hand är närmast. */
const JAMNA = 6;
/** Kommer ingen ny ruta på så länge ställs båda filmerna fram på nästa, i ms. */
const VAKT = 1000;
/** Så långt före skarven ställs nästa led fram, i ms. Står det framme längre än så hackar starten, som i filmspelare.ts. */
const FRAM = 750;

type Yta = Rityta & Omit<Duk, 'getContext'> & { getContext(slag: '2d'): Ritpenna | null };

async function hamtaGiv(kort: string): Promise<Givpar> {
  const svar = await fetch(`${GIVADRESS}${kort}.json`);
  if (!svar.ok) throw new Error('Given gick inte att läsa. Felet står i terminalen.');
  return (await svar.json()) as Givpar;
}

const medel = (tal: readonly number[]): number => tal.reduce((a, b) => a + b, 0) / tal.length;
const mm = (tal: number): string => `${tal.toLocaleString('sv-SE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mm`;
const medHand = (m: Matning): string => `${mm(m.mm)}, ${m.hand === 'höger' ? 'högra' : 'vänstra'} handen`;

export async function startaJamfor(yta: unknown, val: Readonly<Record<string, string>>): Promise<Jamforsida> {
  const filmad = fonster.document.body.dataset.gammal === 'ja';
  const par = filmad ? await hamtaGiv(val.giv!) : ritadGiv();
  const { rutor, takt, plats } = samkor(par);
  const lagen = Array.from({ length: rutor }, (_, ruta) => plats(ruta));
  const punkter = lagen.map((lage) => ({ gammal: narmast(par.gammal, lage.gammal.iGiven), ny: narmast(par.ny, lage.ny.iGiven) }));
  const matt = punkter.map(({ gammal, ny }, ruta) => ({
    gammal: { mm: gammal.mm, hand: gammal.hand },
    ny: { mm: ny.mm, hand: ny.hand },
    skiljer: skiljer(par.gammal.rutor[lagen[ruta]!.gammal.iGiven]!, par.ny.rutor[lagen[ruta]!.ny.iGiven]!),
  }));

  // Båda sidor visar samma ställe på bordet, så att en hand som är på en annan plats också syns på en annan plats.
  const vyer = val.visa === 'hela' ? Array<Vy>(rutor).fill(helaBordet(par.ny.kamera)) : naraHanden(punkter);

  const duk = yta as Yta;
  const penna = duk.getContext('2d');
  // Färgen läses ur en egen liten duk. Att läsa direkt ur ritytan gör den långsam.
  const prov = fonster.document.createElement('canvas');
  [prov.width, prov.height] = [1, 1];
  const provpensel = prov.getContext('2d', { willReadFrequently: true });
  // En egen duk för vack(). På den som läses tar den första bilden längre tid.
  const vackpenna = fonster.document.createElement('canvas').getContext('2d', { willReadFrequently: false });
  if (!penna || !provpensel || !vackpenna) throw new Error('Webbläsaren kan inte rita.');

  /** Ett huvud per led och sida, så att nästa led redan står framme i skarven. */
  const huvuden = par.ny.led.map((): Record<(typeof SIDOR)[number], Filmhuvud> => ({
    gammal: filmad ? videohuvud() : ritadFilm(),
    ny: filmad ? videohuvud() : ritadFilm(),
  }));
  let oppna = huvuden.length * SIDOR.length;
  /** Rutan som ledets båda filmer står stilla på, eller null när de går eller är på väg. */
  const framme: (number | null)[] = huvuden.map(() => null);
  const senaste = huvuden.map(() => 0);

  let visad = 0;
  let visas = { gammal: 0, ny: 0 };
  /** Rutan som visas, eller den som är på väg fram. */
  let onskad = 0;
  /** Räknas upp av varje ny önskan, så att ett äldre löfte inte ritar. */
  let varv = 0;
  /** Bildrutan som är begärd medan det spelas. */
  let nasta: number | null = null;
  let gar = false;
  /** Ledet som går har visat en ny ruta sedan det startade. */
  let rullar = false;
  let vantar: (typeof SIDOR)[number] | null = null;
  let sedan = 0;
  /** Nästa led har fått order att ställa sig i sin början. */
  let forberett = false;

  const klippet = (sida: Givsida, led: number) => ({
    adress: `${FILMADRESS}${sida.led[led]!.avtryck}.mp4`,
    bilderPerSekund: sida.bilderPerSekund,
    bild: sida.kamera.bild,
    utsnitt: { x: 0, y: 0, ...sida.kamera.bild },
    genomskinlighet: 'gron' as const,
  });
  /** Ställer ledets båda filmer på samma ruta. Klart genast när båda huvudena laddar genast. */
  const stallFram = (ruta: number): void | Promise<void> => {
    const { led } = lagen[ruta]!.ny;
    const denna = ++senaste[led]!;
    framme[led] = null;
    const klar = (): void => {
      if (senaste[led] === denna) framme[led] = ruta;
    };
    const laddas = SIDOR.map((sida) => huvuden[led]![sida].ladda(klippet(par[sida], led), lagen[ruta]![sida].iFilmen)).filter((ett) => !!ett);
    if (laddas.length === 0) return klar();
    return Promise.all(laddas).then(klar, (fel) => {
      // Ett äldre löfte nekas när ett nyare tar över filmen, eller när scenen stängs.
      if (senaste[led] === denna && oppna > 0) throw fel;
    });
  };

  const visarNu = (led: number) => ({ gammal: huvuden[led]!.gammal.ruta() ?? 0, ny: huvuden[led]!.ny.ruta() ?? 0 });
  /** `rutorna` är de som filmerna sa att de visar. Frågas de en gång till kan de ha gått vidare. */
  const rita = (ruta: number, rutorna = visarNu(lagen[ruta]!.ny.led)): void => {
    const lage = lagen[ruta]!;
    const huvud = huvuden[lage.ny.led]!;
    const iGiven = (sida: (typeof SIDOR)[number]): number => {
      const { iFilmen, iGiven: hela } = lage[sida];
      return hela - iFilmen + Math.min(rutorna[sida], par[sida].led[lage.ny.led]!.rutor - 1);
    };
    visad = ruta;
    visas = { gammal: iGiven('gammal'), ny: iGiven('ny') };

    const tathet = Math.min(2, fonster.devicePixelRatio);
    const [bredd, hojd] = [Math.round(duk.clientWidth * tathet), Math.round(duk.clientHeight * tathet)];
    if (duk.width !== bredd || duk.height !== hojd) [duk.width, duk.height] = [bredd, hojd];
    penna.fillStyle = '#0a0b0d';
    penna.fillRect(0, 0, bredd, hojd);
    const smal = duk.clientWidth < SMAL;
    const glipa = MELLANRUM * tathet;
    const [b, h] = smal ? [bredd, (hojd - glipa) / 2] : [(bredd - glipa) / 2, hojd];
    for (const [nr, sida] of SIDOR.entries()) {
      const hornet = smal ? { x: 0, y: nr * (h + glipa) } : { x: nr * (b + glipa), y: 0 };
      ritaSidan(sida, huvud[sida].bild, ruta, { ...hornet, bredd: b, hojd: h }, tathet);
    }

    const skriv = (id: string, text: string): void => {
      const del = fonster.document.getElementById(id);
      if (del) del.textContent = text;
    };
    skriv('tal-ruta', `${ruta} av ${rutor - 1}${lage.ny.iGiven >= par.ny.landning ? ', kortet är lagt' : ''}`);
    for (const sida of SIDOR) skriv(`tal-${sida}`, medHand(matt[ruta]![sida]));
    skriv('tal-skiljer', mm(matt[ruta]!.skiljer));
  };

  const ritaSidan = (
    sida: (typeof SIDOR)[number],
    bild: unknown,
    ruta: number,
    hela: { x: number; y: number; bredd: number; hojd: number },
    tathet: number,
  ): void => {
    const { kamera } = par[sida];
    const { mitt, meter } = vyer[ruta]!;
    // Hela bordet har filmens form. Nära handen fyller sin halva av ytan, och `meter` gäller den kortaste leden.
    const hojd = val.visa === 'hela' ? Math.min(hela.hojd, (hela.bredd * kamera.bild.hojd) / kamera.bild.bredd) : hela.hojd;
    const form = hojd / hela.bredd;
    const y = hela.y + (hela.hojd - hojd) / 2;
    const del = utsnitt(kamera, mitt, meter * (val.visa === 'hela' ? 1 : Math.max(1, 1 / form)), form);
    const skala = hela.bredd / del.bredd;
    const paYtan = (punkt: Punkt): [number, number] => {
      const p = iBilden(kamera, punkt);
      return [hela.x + (p.x + 0.5 - del.x) * skala, y + (p.y + 0.5 - del.y) * skala];
    };
    penna.save();
    penna.beginPath();
    penna.rect(hela.x, y, hela.bredd, hojd);
    penna.clip();
    penna.drawImage(bild, hela.x - del.x * skala, y - del.y * skala, kamera.bild.bredd * skala, kamera.bild.hojd * skala);
    const { finger, kort } = punkter[ruta]![sida];
    const { iGiven } = lagen[ruta]![sida];
    const linjer: Punkt[][] = [[finger, kort]];
    // Filmen slutar visa kortet när det har landat. Då ritas dess kant där det ligger.
    const horn = kortetsHorn(par[sida], iGiven);
    if (iGiven > par[sida].landning) linjer.push([...horn, horn[0]!]);
    // Mörkt under och ljust över, så att strecket syns mot både kortet och filten.
    for (const [farg, tjock] of [['#0a0b0d', 4], ['#d6ff3a', 2]] as const) {
      penna.strokeStyle = farg;
      penna.lineWidth = tjock * tathet;
      penna.beginPath();
      for (const [forst, ...resten] of linjer) {
        penna.moveTo(...paYtan(forst!));
        for (const punkt of resten) penna.lineTo(...paYtan(punkt));
      }
      penna.stroke();
    }
    penna.font = `600 ${16 * tathet}px system-ui, sans-serif`;
    penna.textBaseline = 'top';
    penna.fillStyle = '#0a0b0d';
    penna.fillRect(hela.x, y, penna.measureText(ORDEN[sida]).width + 20 * tathet, 32 * tathet);
    penna.fillStyle = '#f2f1ed';
    penna.fillText(ORDEN[sida], hela.x + 10 * tathet, y + 8 * tathet);
    penna.restore();
  };

  const spelknapp = (text: string): void => {
    const knapp = fonster.document.getElementById('spela');
    if (knapp) knapp.textContent = text;
  };
  const stanna = (): void => {
    if (nasta !== null) fonster.cancelAnimationFrame(nasta);
    nasta = null;
    gar = false;
    for (const led of huvuden) for (const sida of SIDOR) led[sida].stanna();
    spelknapp('Spela');
  };

  const stall = (ruta: number): void | Promise<void> => {
    if (!lagen[ruta]) throw new RangeError(`Rutan ${ruta} finns inte. Sista rutan är ${rutor - 1}.`);
    if (oppna === 0) return;
    stanna();
    onskad = ruta;
    const mitt = ++varv;
    const visa = (): void => {
      if (varv === mitt && oppna > 0) rita(ruta);
    };
    const vantan = stallFram(ruta);
    return vantan ? vantan.then(visa) : visa();
  };

  /** Rutorna på sidan där ledets film visar `iFilmen`. En film som är slut väntar i sin sista ruta tills ledet är slut. */
  const spann = (led: number, sida: (typeof SIDOR)[number], iFilmen: number): [number, number] => {
    const sist = lagen.findLastIndex((lage) => lage.ny.led === led);
    const slut = led === huvuden.length - 1 ? sist : sist + 1;
    const ruta = Math.min(iFilmen, par[sida].led[led]!.rutor - 1);
    const fran = lagen.findIndex((lage) => lage.ny.led === led && lage[sida].iFilmen >= ruta);
    const till = lagen.findLastIndex((lage) => lage.ny.led === led && lage[sida].iFilmen <= ruta);
    return [fran < 0 ? slut : fran, ruta === par[sida].led[led]!.rutor - 1 ? slut : till];
  };
  const kor = (led: number, sida: (typeof SIDOR)[number], ruta: number): void => {
    // En film som startas i sin sista ruta börjar om från början.
    if (ruta < par[sida].led[led]!.rutor - 1) huvuden[led]![sida].spela();
  };

  /** Ledet är slut eller filmen står fast: båda sidor går samtidigt till `ruta`. */
  const ga = (ruta: number): void => {
    const [fran, till] = [lagen[visad]!.ny.led, lagen[ruta]!.ny.led];
    gar = false;
    onskad = ruta;
    for (const sida of SIDOR) huvuden[fran]![sida].stanna();
    if (till === fran || !forberett) laddaSedan(ruta);
  };
  const borjan = (led: number): number => lagen.findIndex((lage) => lage.ny.led === led);
  const forbered = (led: number): void => {
    const slut = lagen.findLastIndex((lage) => lage.ny.led === led);
    const efter = (led + 1) % huvuden.length;
    if (forberett || efter === led || ((slut - visad) * 1000) / takt > FRAM) return;
    forberett = true;
    laddaSedan(borjan(efter));
  };
  const laddaSedan = (ruta: number): void => {
    stallFram(ruta)?.catch(fonster.reportError.bind(fonster));
  };

  /**
   * Filmerna ligger inte på sidan. Då väntar Chrome ibland en kvarts sekund med den första nya rutan efter en start, och
   * hoppar sedan över rutorna däremellan. Den tar fram rutan genast om filmen ritas, fast ingen ser det.
   */
  const vack = (led: number): void => {
    for (const sida of SIDOR) vackpenna.drawImage(huvuden[led]![sida].bild, 0, 0, 1, 1);
  };

  const slinga = (nu: number): void => {
    nasta = fonster.requestAnimationFrame(slinga);
    if (!gar) {
      const { led } = lagen[onskad]!.ny;
      if (framme[led] !== onskad) return;
      framme[led] = null;
      gar = true;
      rullar = false;
      forberett = false;
      vantar = null;
      sedan = nu;
      if (onskad !== visad) rita(onskad);
      for (const sida of SIDOR) kor(led, sida, lagen[onskad]![sida].iFilmen);
      return;
    }
    const { led } = lagen[visad]!.ny;
    forbered(led);
    if (!rullar) vack(led);
    const rutorna = visarNu(led);
    const [gammal, ny] = [spann(led, 'gammal', rutorna.gammal), spann(led, 'ny', rutorna.ny)];
    const fore = gammal[0] > ny[1] ? 'gammal' : ny[0] > gammal[1] ? 'ny' : null;
    if (vantar !== fore) {
      if (vantar) kor(led, vantar, rutorna[vantar]);
      if (fore) huvuden[led]![fore].stanna();
      vantar = fore;
    }
    const ruta = Math.max(gammal[0], ny[0]);
    if (fore === null && ruta > visad) {
      sedan = nu;
      rullar = true;
      if (lagen[ruta]!.ny.led === led) rita(ruta, rutorna);
      else ga(ruta);
    } else if (visad === rutor - 1) ga(0);
    else if (nu - sedan > VAKT) ga(visad + 1);
  };

  const spela = (): void => {
    if (nasta !== null || oppna === 0) return;
    varv++;
    spelknapp('Pausa');
    // Står filmerna redan på rutan börjar de genast.
    const fran = visad === rutor - 1 && onskad === visad ? 0 : onskad;
    onskad = fran;
    const { led } = lagen[fran]!.ny;
    if (framme[led] !== fran) laddaSedan(fran);
    nasta = fonster.requestAnimationFrame(slinga);
  };
  const pausa = (): void => {
    if (nasta !== null) stall(visad)?.catch(fonster.reportError.bind(fonster));
  };

  const stega = (steg: number) => (): void => {
    const fran = nasta === null ? onskad : visad;
    stall(Math.min(rutor - 1, Math.max(0, fran + steg)))?.catch(fonster.reportError.bind(fonster));
  };
  const knappar = [
    ['spela', () => (nasta === null ? spela() : pausa())],
    ['bakat', stega(-1)],
    ['framat', stega(1)],
  ] as const;
  const nyStorlek = (): void => {
    if (nasta === null) rita(visad);
  };
  const stang = (): void => {
    if (oppna === 0) return;
    stanna();
    oppna = 0;
    for (const led of huvuden) for (const sida of SIDOR) led[sida].slapp();
    for (const [id, svara] of knappar) fonster.document.getElementById(id)?.removeEventListener('click', svara);
    fonster.removeEventListener('resize', nyStorlek);
  };

  try {
    // Alla filmer hämtas innan scenen är klar, och den första rutan ritas sist.
    await Promise.all(huvuden.slice(1).map((_, i) => stallFram(borjan(i + 1))));
    await stall(0);
  } catch (fel) {
    stang();
    throw fel;
  }
  for (const [id, svara] of knappar) fonster.document.getElementById(id)?.addEventListener('click', svara);
  fonster.addEventListener('resize', nyStorlek);

  return {
    rutor,
    matt,
    stall,
    spela,
    pausa,
    visar: () => visas,
    punkt(led) {
      throw new Error(`Bilderna har inga leder, så ${led} finns inte.`);
    },
    farg(x, y) {
      const plats = (andel: number, langd: number): number => Math.min(langd - 1, Math.max(0, Math.floor(andel * langd)));
      provpensel.drawImage(duk, -plats(x, duk.width), -plats(y, duk.height), duk.width, duk.height);
      const [r = 0, g = 0, b = 0] = provpensel.getImageData(0, 0, 1, 1).data;
      return [r, g, b];
    },
    minne: () => oppna,
    stang,
  };
}

/** Mitt emellan hand och kort på båda sidor, och så nära som avståndet dem emellan låter. */
function naraHanden(punkter: readonly { readonly gammal: ReturnType<typeof narmast>; readonly ny: ReturnType<typeof narmast> }[]): Vy[] {
  const vyer = punkter.map(({ gammal, ny }): Vy => {
    const alla = [gammal.finger, gammal.kort, ny.finger, ny.kort];
    const axel = (i: 0 | 1 | 2): number => medel(alla.map((punkt) => punkt[i]));
    return { mitt: [axel(0), axel(1), axel(2)], meter: Math.max(NARA, NARA / 2 + Math.max(gammal.mm, ny.mm) / 1000) };
  });
  return vyer.map((_, i) => {
    const runt = vyer.slice(Math.max(0, i - JAMNA), i + JAMNA + 1);
    const axel = (a: 0 | 1 | 2): number => medel(runt.map(({ mitt }) => mitt[a]));
    return { mitt: [axel(0), axel(1), axel(2)], meter: medel(runt.map(({ meter }) => meter)) };
  });
}
