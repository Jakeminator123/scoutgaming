// Prövar en bakgrund som kommer utifrån. Varje brist är en mening, och en tom lista betyder godkänt.
// Gränserna för namn, källa och licens är desamma som i databasens tabell för bakgrunder.

type Prov = (v: unknown) => string | null;
type Falt = Readonly<Record<string, readonly [namn: string, prov: Prov]>>;

function arPost(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function provaPost(v: unknown, falt: Falt): string[] {
  if (!arPost(v)) return ['Bakgrunden saknas eller har fel form.'];
  const brister: string[] = [];
  for (const [nyckel, [namn, prov]] of Object.entries(falt)) {
    const fel = prov(Object.hasOwn(v, nyckel) ? v[nyckel] : undefined);
    if (fel !== null) brister.push(`Bakgrunden: ${namn} ${fel}.`);
  }
  for (const nyckel of Object.keys(v)) {
    if (!Object.hasOwn(falt, nyckel)) brister.push(`Bakgrunden: "${nyckel.slice(0, 40)}" får inte finnas här.`);
  }
  return brister;
}

function text(hogst: number): Prov {
  return (v) => {
    if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) return 'saknas';
    if (typeof v !== 'string') return 'ska vara text';
    return Array.from(v).length > hogst ? `får ha högst ${hogst} tecken` : null;
  };
}

function tal(minst: number, hogst: number): Prov {
  return (v) => (typeof v === 'number' && v >= minst && v <= hogst ? null : `ska vara ett tal från ${minst} till ${hogst}`);
}

const id: Prov = (v) =>
  typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(v) ? null : 'ska vara 1 till 80 små bokstäver a till z, siffror och bindestreck';

const farg: Prov = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? null : 'ska skrivas som #1a7f4b');

/**
 * Adressen till en sparad fil: en väg på den egna sidan, eller https med värd och väg. Bara tecken som är ofarliga i en
 * sida och i en stilmall släpps igenom; andra tecken i ett filnamn skrivs med %. Adressen går ut till spelaren, så
 * inloggning och frågor (?) nekas: där kan en nyckel ligga. En fil som bara finns i fliken (blob) nekas också, eftersom den
 * aldrig får bli ett värde i en scen eller i biblioteket. Används också av innehall/scener.
 */
export const filadress: Prov = (v) => {
  const ok =
    typeof v === 'string' && v.length <= 2000 &&
    /^(?:https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?)?\/[\w.~%+@,=-][\w.~%+@,=:/-]*$/i.test(v) &&
    (v.startsWith('/') || URL.canParse(v));
  return ok ? null : 'saknar en adress som går att använda';
};

/** Ljuset i en bild. Null är studions vanliga ljus. */
const ljus: Prov = (v) => {
  if (v === null) return null;
  const inom = (x: unknown, minst: number, hogst: number) => tal(minst, hogst)(x) === null;
  const falt = arPost(v) ? Object.keys(v).toSorted().join() : '';
  if (!arPost(v) || falt !== 'andel,bakom,niva,riktning') return 'ska ha riktning, andel, bakom och nivå, och inget mer';
  const { riktning, andel, bakom, niva } = v;
  if (!Array.isArray(riktning) || riktning.length !== 3 || !riktning.every((x) => inom(x, -1, 1)) || Math.abs(Math.hypot(...riktning) - 1) > 0.01) {
    return 'ska ha en riktning med längden 1';
  }
  return inom(andel, 0, 1) && inom(bakom, 0.01, 100) && inom(niva, 0.01, 10) ? null : 'har ett tal utanför gränserna';
};

// Slaget är redan prövat när fälten väljs.
const SLAG = ['slaget', () => null] as const;
const BILD: Falt = {
  slag: SLAG,
  bild: ['bilden', filadress],
  telefonbild: ['bilden för telefon', (v) => (v === null ? null : filadress(v))],
  horisont: ['horisonten', tal(-45, 45)],
  ljusstyrka: ['ljusstyrkan', tal(0.05, 4)],
  oskarpa: ['oskärpan', tal(0, 30)],
  ljus: ['ljuset', ljus],
};
const RUM: Falt = {
  ...BILD,
  vridning: ['vridningen', tal(-180, 180)],
  speglad: ['speglingen', (v) => (typeof v === 'boolean' ? null : 'ska vara ja eller nej')],
};

const VISNING: Readonly<Record<string, Falt>> = {
  farg: { slag: SLAG, farg: ['färgen', farg] },
  studio: { slag: SLAG },
  rum: RUM,
  platt: BILD,
};

const URSPRUNG: Falt = { kalla: ['källan', text(500)], licens: ['licensen', text(200)] };

/** Prövar bara det som syns. Scenen bär det här och aldrig källa eller licens. */
export function provaBakgrundsvisning(v: unknown): readonly string[] {
  if (!arPost(v)) return provaPost(v, {});
  const falt = typeof v.slag === 'string' && Object.hasOwn(VISNING, v.slag) ? VISNING[v.slag] : undefined;
  return falt ? provaPost(v, falt) : ['Bakgrunden: slaget ska vara färg, studio, rum eller platt bild.'];
}

export function provaBakgrund(v: unknown): readonly string[] {
  if (!arPost(v)) return provaPost(v, {});
  const { visning, ursprung, ...resten } = v;
  const brister = provaPost(resten, { id: ['id', id], namn: ['namnet', text(120)] });
  brister.push(...provaBakgrundsvisning(visning));

  const slag = arPost(visning) ? visning.slag : undefined;
  if (slag === 'rum' || slag === 'platt') {
    // En bild utan ursprung ger samma två brister som en med tomma fält.
    brister.push(...provaPost(arPost(ursprung) ? ursprung : {}, URSPRUNG));
  } else if ((slag === 'farg' || slag === 'studio') && ursprung !== null) {
    brister.push('Bakgrunden: källa och licens hör bara till en bild och ska vara tomma.');
  }
  return brister;
}

// En egen bakgrund -------------------------------------------------------------------------------------------------

/** Filerna har ingen adress än när en egen bakgrund prövas, så visningen har inga fält för dem. */
function utanBilder(falt: Falt): Falt {
  const { bild: _, telefonbild: _t, ...resten } = falt;
  return resten;
}
const EGEN_VISNING: Readonly<Record<string, Falt>> = { rum: utanBilder(RUM), platt: utanBilder(BILD) };
const licens = text(200);
const EGET_URSPRUNG: Falt = { ...URSPRUNG, licens: ['licensen', (v) => (v === null ? null : licens(v))] };

/**
 * Prövar en egen bakgrund till biblioteket, `EgenBakgrund` i lagring.ts, utan sina filer. Det är alltid en bild, och källan
 * krävs. Licensen får vara null och fyllas i senare, men aldrig vara tom text. Startinnehållet går genom `provaBakgrund`.
 */
export function provaEgenBakgrund(v: unknown): readonly string[] {
  if (!arPost(v)) return provaPost(v, {});
  const { visning, ursprung, ...resten } = v;
  const brister = provaPost(resten, { id: ['id', id], namn: ['namnet', text(120)] });
  const slag = arPost(visning) ? visning.slag : undefined;
  const falt = typeof slag === 'string' && Object.hasOwn(EGEN_VISNING, slag) ? EGEN_VISNING[slag] : undefined;
  brister.push(...(falt ? provaPost(visning, falt) : ['Bakgrunden: en egen bakgrund ska vara ett rum eller en platt bild.']));
  brister.push(...provaPost(arPost(ursprung) ? ursprung : {}, EGET_URSPRUNG));
  return brister;
}

/** Licensen som fylls i efteråt: 1 till 200 tecken. */
export function provaLicens(v: unknown): readonly string[] {
  const fel = licens(v);
  return fel === null ? [] : [`Bakgrunden: licensen ${fel}.`];
}
