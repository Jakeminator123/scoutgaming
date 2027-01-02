// Prövar en rörelse innan den sparas eller bakas. Varje brist är en mening, och en tom lista betyder godkänt.
//
// Här prövas att spåret är helt och att rutorna stämmer med varandra. Hur det ser ut på en docka prövas på dockan.
import { arPost, id, provaPost, text, type Falt, type Prov } from '@scout/innehall-bord/kontroll';
import type { Rorelse, Ruta, Sak, Spar } from './format.ts';

/** Det som ligger på bordet får inte flytta sig mer än så här, i meter. */
const STILLA = 0.0001;
/** Vrider det sig mer än så här (skillnaden mellan två riktningar med längden 1) ligger det inte stilla. */
const LIKA_VRIDET = 0.001;
/** Så långt hoppar kortet i rutan när nästa kort ur skon tar över. Ingen plats på bordet ligger så nära skon. */
const NASTA_KORT = 0.05;

const heltal = (minst: number, hogst: number, ord = `ska vara ett heltal från ${minst} till ${hogst}`): Prov => (v) =>
  Number.isInteger(v) && (v as number) >= minst && (v as number) <= hogst ? null : ord;
const nagot = (ord: string, ...val: readonly unknown[]): Prov => (v) => (val.includes(v) ? null : `ska vara ${ord}`);
const tomt = (prov: Prov): Prov => (v) => (v === null ? null : prov(v));
const valfritt = (prov: Prov): Prov => (v) => (v === undefined ? null : prov(v));

/** Högsta heltalet i databasens kolumn för versionen. */
const version = heltal(1, 2_147_483_647, 'ska vara ett heltal från 1');
const rutnummer = heltal(0, Number.MAX_SAFE_INTEGER, 'ska vara ett rutnummer från 0');

const ANKARE: Falt = { namn: ['namnet', text(40)], version: ['versionen', text(100)] };
const URSPRUNG: Falt = {
  rorelse: ['källans id', id],
  version: ['källans version', version],
  satt: ['sättet', nagot('flyttat kort, baklänges eller justerad', 'flyttat kort', 'baklänges', 'justerad')],
};
const RORELSE: Falt = {
  id: ['id', id],
  version: ['versionen', version],
  namn: ['namnet', text(120)],
  handling: ['handlingen', text(80)],
  plats: ['platsen', tomt(heltal(1, 7))],
  hand: ['handen', tomt(heltal(1, 4))],
  franHand: ['handen som kortet tas från', valfritt(heltal(1, 3))],
  kort: ['kortets nummer', tomt(heltal(1, 99))],
  riktning: ['riktningen', nagot('ut, in eller tom', 'ut', 'in', null)],
  bordsform: ['bordets form', text(40)],
  bilderPerSekund: ['antalet bilder per sekund', heltal(1, 240)],
  landning: ['landningens ruta', tomt(rutnummer)],
  handbyte: ['handbytets ruta', tomt(rutnummer)],
};

const tal: Prov = (v) => (Number.isFinite(v) ? null : 'ska vara ett tal');
/** Array.from fyller hål i en lista med undefined, så att de också prövas. */
const talrad = (langd: number) => (v: unknown): v is number[] => Array.isArray(v) && v.length === langd && Array.from(v).every(Number.isFinite);
const arPunkt = talrad(3);
const punkt: Prov = (v) => (arPunkt(v) ? null : 'ska vara tre tal');
const jaNej: Prov = (v) => (Array.isArray(v) && Array.from(v).every((x) => typeof x === 'boolean') ? null : 'ska vara ja eller nej för varje ruta');

const ansikte: Prov = (v) =>
  v === null || (arPost(v) && Object.values(v).every(Number.isFinite)) ? null : 'ska bara ha tal';

const hand: Prov = (v) => {
  if (!Array.isArray(v)) return 'saknas';
  if (v.length !== 21) return `ska ha 21 punkter men har ${v.length}`;
  return Array.from(v).every(arPunkt) ? null : 'har en punkt som inte är tre tal';
};

const ARM: Falt = {
  s: ['axeln', punkt],
  e: ['armbågen', punkt],
  w: ['handleden', punkt],
  p: ['handen', hand],
  kantstod: ['stödet mot kortets kant', valfritt(tal)],
};
const KORT: Falt = {
  c: ['mitten', punkt],
  l: ['långsidans riktning', punkt],
  n: ['framsidans riktning', punkt],
  b: ['böjningen', valfritt((v) => (talrad(2)(v) ? null : 'ska vara två tal'))],
  tumfas: ['tummens läge', valfritt(tal)],
  stack: ['antalet i bunten', valfritt(tal)],
  pinch: ['tummens grepp', valfritt(tal)],
  oppningsgrepp: ['greppet i vändningen', valfritt(tal)],
  tumgrepp: ['tummens grepp i vändningen', valfritt(tal)],
  langgrepp: ['långfingrets grepp i vändningen', valfritt(tal)],
};
const SAK: Falt = {
  slag: ['slaget', text(40)],
  plats: ['platsen', valfritt(text(40))],
  yaw: ['vridningen', valfritt(tal)],
  antal: ['antalet', tal],
  c: ['mitten', punkt],
  tumgrepp: ['tummens grepp', valfritt(tal)],
};
const RUTA: Falt = {
  h: ['huvudet', punkt],
  g: ['blicken', punkt],
  hv: ['huvudets riktning', valfritt(punkt)],
  hvSen: ['huvudets sena riktning', valfritt(punkt)],
  ht: ['huvudets lutning', valfritt(tal)],
  a: ['ansiktet', valfritt(ansikte)],
  mjukOppning: ['den mjuka öppningen', valfritt(nagot('ja eller nej', true, false))],
};
const SPAR: Falt = {
  hip: ['höften', punkt],
  rests: ['rutan där kortet ligger', valfritt(rutnummer)],
  leavesShoe: ['rutan där kortet lämnar skon', valfritt(rutnummer)],
  synligt: ['listan över när kortet syns', valfritt(jaNej)],
};

const ANDRING: Falt = {
  del: ['delen', nagot('hand, armbage eller blick', 'hand', 'armbage', 'blick')],
  sida: ['sidan', nagot('R eller L', 'R', 'L')],
  tid: ['tiden', (v) => (Number.isFinite(v) && (v as number) >= 0 ? null : 'ska vara ett tal från 0')],
  varar: ['längden', (v) => (Number.isFinite(v) && (v as number) > 0 ? null : 'ska vara ett tal över 0')],
  flytt: ['flytten', punkt],
  huvud: ['valet för huvudet', nagot('nej för en hand eller en armbåge', false)],
};
const BLICK: Falt = {
  ...ANDRING,
  sida: ['sidan', nagot('tom för blicken', null)],
  huvud: ['valet för huvudet', nagot('ja eller nej', true, false)],
};

/** Ändringarna räknas från 1. Att tiden ryms i rörelsen prövas i provaSamband. */
function provaUrsprung(v: unknown): readonly string[] {
  // Vid de andra sätten är `andringar` ett okänt fält, och nekas som ett sådant.
  if (!arPost(v) || v.satt !== 'justerad') return provaPost(v, 'Ursprunget', URSPRUNG);
  const { andringar, ...resten } = v;
  return [
    ...provaPost(resten, 'Ursprunget', URSPRUNG),
    ...(Array.isArray(andringar) && andringar.length > 0
      ? Array.from(andringar).flatMap((a: unknown, i) => provaPost(a, `Ändring ${i + 1}`, arPost(a) && a.del === 'blick' ? BLICK : ANDRING))
      : ['Ursprunget: receptet ska ha minst en ändring.']),
  ];
}

function provaRuta(v: unknown): readonly string[] {
  if (!arPost(v)) return ['rutan saknas eller har fel form.'];
  const { R, L, card, bord, ...resten } = v;
  return [
    ...provaPost(resten, 'rutan', RUTA),
    ...provaPost(R, 'höger arm', ARM),
    ...provaPost(L, 'vänster arm', ARM),
    ...(card === undefined || card === null ? [] : provaPost(card, 'kortet', KORT)),
    ...(bord === undefined ? [] : !Array.isArray(bord) ? ['sakerna på bordet ska vara en lista.'] : Array.from(bord).flatMap((sak) => provaPost(sak, 'saken på bordet', SAK))),
  ];
}

/** Samma fel i många rutor blir en brist, med den första rutan och hur många till det gäller. */
function provaRutor(rutor: readonly unknown[]): readonly string[] {
  const fel = new Map<string, number[]>();
  for (const [n, ruta] of Array.from(rutor).entries()) {
    for (const brist of new Set(provaRuta(ruta))) fel.set(brist, [...(fel.get(brist) ?? []), n]);
  }
  return [...fel].map(([brist, [forst, ...fler]]) => `Ruta ${forst}${fler.length > 0 ? ` och ${fler.length} till` : ''}: ${brist}`);
}

/** Saker på bordet eller en kortbunt i handen. Bakningen kan inte visa dem: den bakade filen har plats för ett enda kort. */
export const harSaker = ({ frames }: Spar): boolean => frames.some(({ bord, card }) => Boolean(bord?.length) || (card?.stack ?? 1) > 1);

const nara = (a: readonly number[], b: readonly number[], hogst: number): boolean => Math.hypot(...a.map((x, i) => x - b[i]!)) <= hogst;

/**
 * Kortet ligger som i landningen, från den rutan till slutet eller tills nästa kort ur skon tar över. Ett kort som spåret
 * säger inte syns räknas som borta, och en sådan ruta hoppas över.
 */
function provaKortet(rutor: readonly Ruta[], landning: number, synligt?: readonly boolean[]): readonly string[] {
  const syns = (n: number): boolean => synligt?.[n] !== false;
  const lagt = syns(landning) ? rutor[landning]!.card : null;
  if (!lagt) return ['Rörelsen: inget kort finns i landningens ruta.'];
  for (const [n, { card }] of rutor.entries()) {
    if (n <= landning || !syns(n)) continue;
    if (!card) return [`Ruta ${n}: kortet saknas efter landningen.`];
    if (!nara(card.c, lagt.c, NASTA_KORT)) return [];
    if (!nara(card.c, lagt.c, STILLA) || !nara(card.l, lagt.l, LIKA_VRIDET) || !nara(card.n, lagt.n, LIKA_VRIDET)) {
      return [`Ruta ${n}: kortet rör sig efter landningen.`];
    }
  }
  return [];
}

/** Markern ligger som i landningen: från den rutan till slutet när den går ut, och från början till den rutan när den går in. */
function provaMarkern(rutor: readonly Ruta[], landning: number, riktning: 'ut' | 'in'): readonly string[] {
  const lagt = rutor[landning]!.bord;
  if (!lagt?.length) return ['Rörelsen: inget ligger på bordet i landningens ruta.'];
  const kvar = (bord: readonly Sak[] | undefined) =>
    bord?.length === lagt.length && lagt.every((sak, i) => sak.slag === bord[i]!.slag && sak.antal === bord[i]!.antal && nara(sak.c, bord[i]!.c, STILLA));
  const n = rutor.findIndex((ruta, i) => (riktning === 'ut' ? i > landning : i < landning) && !kvar(ruta.bord));
  return n < 0 ? [] : [`Ruta ${n}: det som ligger på bordet är inte kvar på sin plats.`];
}

/** Hur rutnumren och fälten hänger ihop. Körs bara när varje fält för sig är rätt. */
function provaSamband(rorelse: Rorelse): readonly string[] {
  const { handling, plats, hand: handen, franHand, kort, riktning, bilderPerSekund, landning, handbyte, gjordUr, spar } = rorelse;
  const { frames, rests, leavesShoe, synligt }: Spar = spar;
  const brister: string[] = [];
  const sist = frames.length - 1;
  if (handen !== null && plats === null) brister.push('Rörelsen: en hand kräver en plats.');
  if (franHand !== undefined && handling !== 'dela') brister.push('Rörelsen: bara en delning tar kortet från en annan hand.');
  else if (franHand !== undefined && (handen === null || franHand >= handen)) brister.push('Rörelsen: handen som kortet tas från ska vara lägre än handen som får det.');
  if (synligt && synligt.length !== frames.length) brister.push('Spåret: listan över när kortet syns har inte lika många rutor som spåret.');
  if (leavesShoe !== undefined && leavesShoe > sist) brister.push('Spåret: rutan där kortet lämnar skon finns inte i spåret.');
  if (rests !== undefined && rests !== landning) brister.push('Spåret: rutan där kortet ligger är inte samma ruta som landningen.');
  if (handbyte !== null && (landning === null || handbyte >= landning)) brister.push('Rörelsen: handbytet ska komma före landningen.');
  if (gjordUr?.satt === 'justerad') {
    for (const [i, { tid }] of gjordUr.andringar.entries()) {
      if (tid > sist / bilderPerSekund) brister.push(`Ändring ${i + 1}: tiden är efter rörelsens sista ruta.`);
    }
  }
  if (landning === null) return brister;
  if (landning > sist) return [...brister, 'Rörelsen: landningen finns inte i spåret.'];
  // Dealerns kort 2 läggs av vänster hand och byter aldrig hand, så regeln gäller bara kort till en plats.
  if (kort !== null && plats !== null && handbyte === null && leavesShoe !== undefined && leavesShoe < landning) {
    brister.push('Rörelsen: en hel giv till en plats kräver handbytets ruta.');
  }
  if (kort !== null) return [...brister, ...provaKortet(frames, landning, synligt)];
  if (riktning !== null) return [...brister, ...provaMarkern(frames, landning, riktning)];
  return [...brister, 'Rörelsen: en landning kräver ett kort eller en riktning.'];
}

export function provaRorelse(v: unknown): readonly string[] {
  if (!arPost(v)) return provaPost(v, 'Rörelsen', {});
  const { spar, fran, till, gjordUr, ...resten } = v;
  const brister = [
    ...provaPost(resten, 'Rörelsen', RORELSE),
    ...provaPost(fran, 'Ankaret i början', ANKARE),
    ...provaPost(till, 'Ankaret i slutet', ANKARE),
    // Fältet får inte utelämnas. Är ursprunget inte angivet är det null.
    ...(gjordUr === null ? [] : provaUrsprung(gjordUr)),
  ];
  if (!arPost(spar)) return [...brister, ...provaPost(spar, 'Spåret', {})];
  const { frames, ...sparet } = spar;
  brister.push(...provaPost(sparet, 'Spåret', SPAR));
  if (!Array.isArray(frames) || frames.length < 2) brister.push('Spåret: det ska ha minst två rutor.');
  else brister.push(...provaRutor(frames));
  // Varje fält är prövat ovan, så här är värdet en hel rörelse.
  return brister.length > 0 ? brister : provaSamband(v as unknown as Rorelse);
}
