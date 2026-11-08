// Klippnivåerna (Jakob 2026-11-07): hur mycket av en dealers klippserie som görs. En nivå är en lista fack (det spelet kan
// spela) och vad snabbkedjan planerar för dem. Planen (services/studio-worker/pipelines/snabblage/lib/planera.mjs), kedjans
// API (apps/admin/lib/snabb-api.mjs), omgörningen (packages/studio-registry/server/snabb-omgor.mjs) och Admins karta läser
// samma tabell här. Ren data utan importer.
//
//   Grund   det spelet behöver för att fungera: grundloopen, de tio givblocken (alla platser och dealerns, -i/-v/-iv ur
//           samma block), dolt kort och vändning, skoövergångarna, den tysta gesten, dealern kommer in och går ut
//   Utökad  Grund plus vilovarianterna blinkar och kliar sig, väntbitarna, tal-kroppen (underlag för talbakningen) och fler
//           kandidater per klipp: det snabbkedjan gjorde före nivåerna, och förvalet för en kedja utan nivå
//
// Ultra (fler varianter av varje giv, fler vilor, reaktioner) byggs senare ur Utökad genom påfyllning; nivån finns inte här än.
//
// Varje fack har ett slag: nödvändigt (Grund kräver det), substantiellt (inte nödvändigt men rekommenderat; Utökad) eller
// rekreationellt (en valfri variant, vilken som helst som passar; ingen nivå planerar den, den läggs till med omgörningen).
// `niva` är den lägsta nivån som planerar facket (null: ingen nivå); `klipp` är omgörningens klippnycklar för facket.

/** Nivåerna i ordning, lägst först. */
export const CLIP_TIERS = Object.freeze(['grund', 'utokad']);
/** Nivån för en kedja utan nivå: allt som snabbkedjan gjorde före nivåerna. */
export const CLIP_TIER_DEFAULT = 'utokad';
export const CLIP_TIER_LABELS = Object.freeze({ grund: 'Grund', utokad: 'Utökad' });
export const CLIP_TIER_TEXT = Object.freeze({
  grund: 'Det spelet behöver: giv, kort, sko, vila, gest och att dealern kommer och går.',
  utokad: 'Grund plus fler vilor, väntstunder och underlag för tal. Rekommenderas.',
});
/** Fackens slag: nödvändigt, substantiellt (rekommenderat) och rekreationellt (valfri variant). */
export const CLIP_SLOT_KINDS = Object.freeze(['nodvandig', 'substantiell', 'rekreationell']);
export const CLIP_SLOT_KIND_LABELS = Object.freeze({ nodvandig: 'Nödvändig', substantiell: 'Rekommenderad', rekreationell: 'Valfri' });
/** Kartans områden i den ordning de visas. */
export const CLIP_SLOT_AREAS = Object.freeze({ vila: 'Vila', giv: 'Giv per plats', kort: 'Dolt kort', sko: 'Skon', bordet: 'Till och från bordet', tal: 'Tal' });

const giv = p => [p, `${p}-i`, `${p}-v`, `${p}-iv`];
const fack = (id, omrade, slag, niva, klipp, spel) => Object.freeze({ id, omrade, slag, niva, klipp: Object.freeze(klipp), spel });
/**
 * Facken. spel är vad spelet gör med facket (för kartans text); klipp är omgörningens nycklar (snabb-omgor.mjs OMGOR_KLIPP),
 * tom för ett fack som bara blocken ger (fabrikens vila, gratis).
 */
export const CLIP_TIER_SLOTS = Object.freeze([
  fack('grundloop', 'vila', 'nodvandig', 'grund', ['grundloop'], 'Standardvilan: spelas mellan allt annat; bara andning'),
  ...[1, 2, 3, 4, 5, 6, 7].map(n => fack(`giv:pos${n}`, 'giv', 'nodvandig', 'grund', giv(`pos${n}`), `Kort till plats ${n}: från vila, i kedjan och åter till vila`)),
  fack('giv:posdealer', 'giv', 'nodvandig', 'grund', giv('posdealer'), 'Dealerns eget kort'),
  fack('hole', 'kort', 'nodvandig', 'grund', ['hole', 'hole-i'], 'Dealerns dolda kort'),
  fack('flip', 'kort', 'nodvandig', 'grund', ['flip'], 'Dealern vänder det dolda kortet'),
  fack('sko', 'sko', 'nodvandig', 'grund', ['vila_till_redo', 'redo_till_vila'], 'Från vila till skon och tillbaka'),
  fack('gest', 'tal', 'nodvandig', 'grund', ['gest'], 'Den tysta gesten i talfacken (spelbordet kräver den)'),
  fack('tillbord', 'bordet', 'nodvandig', 'grund', ['tillbord'], 'Dealern kommer in och går ut, hela figuren'),
  // Fabrikens vila (fingrarna) ur blocken: gratis i varje nivå.
  fack('beteende:ror-handerna', 'vila', 'rekreationell', 'grund', [], 'Vilovariant: rör fingrarna (ur blocken, gratis)'),
  fack('beteende:blinkar', 'vila', 'substantiell', 'utokad', ['beteende:blinkar'], 'Vilovariant: blinkar'),
  fack('beteende:kliar-huvud', 'vila', 'substantiell', 'utokad', ['beteende:kliar-huvud'], 'Vilovariant: kliar sig i huvudet'),
  ...[[1, 'andas djupt'], [2, 'lutar huvudet'], [3, 'rör fingrarna']].map(([n, text]) => fack(`vantbit:${n}`, 'vila', 'substantiell', 'utokad', [`vantbit:${n}`], `Väntar medan spelaren bestämmer sig: ${text}`)),
  fack('talkropp', 'tal', 'substantiell', 'utokad', ['talkropp'], 'Underlag för de bakade talklippen (spelas inte av sig själv)'),
  fack('beteende:blick', 'vila', 'rekreationell', null, ['beteende:blick'], 'Vilovariant: tittar åt sidan'),
  fack('beteende:nickar', 'vila', 'rekreationell', null, ['beteende:nickar'], 'Vilovariant: nickar'),
  fack('beteende:ler', 'vila', 'rekreationell', null, ['beteende:ler'], 'Vilovariant: ler'),
]);

/**
 * Vad planen gör per nivå (planera.mjs normaliseraIndata): vilovarianterna, väntbitarna, tal-kroppen och kandidaterna per
 * wan3-klipp (beteende: grundloopen, varianterna, gesten och tal-kroppen; entre: till och från bord; vantbit: per väntbit).
 * Grund behåller två kandidater för grundloopen och gesten: utan en godkänd av dem stannar kedjan (dealersteget delvis), och en
 * omgörning kostar mer än den andra kandidaten. Till och från bord stoppar aldrig dealern och görs med en kandidat.
 */
export const CLIP_TIER_PLAN = Object.freeze({
  grund: Object.freeze({ beteenden: Object.freeze([]), vantbitar: 0, talkropp: false, kandidater: Object.freeze({ entre: 1, beteende: 2, vantbit: 1 }) }),
  utokad: Object.freeze({ beteenden: Object.freeze(['blinkar', 'kliar-huvud']), vantbitar: 3, talkropp: true, kandidater: Object.freeze({ entre: 2, beteende: 2, vantbit: 1 }) }),
});

/** Den enda giltighetskontrollen: sant bara för en av nivåernas namn (grund, utokad); null och undefined är inga nivåer. */
export const isClipTier = value => typeof value === 'string' && CLIP_TIERS.includes(value);
/** Nivån ur ett fält som får saknas: förvalet när fältet saknas (undefined), annars nivån eller null för allt annat (null också). */
export const clipTier = value => (value === undefined ? CLIP_TIER_DEFAULT : isClipTier(value) ? value : null);
const rank = tier => CLIP_TIERS.indexOf(tier);
/** Nivån efter `tier` i ordningen (påfyllningens mål), eller null för den högsta. */
export const nextClipTier = tier => (isClipTier(tier) ? CLIP_TIERS[rank(tier) + 1] ?? null : null);
/** Facken som nivån planerar (alla med niva på eller under nivån). */
export function clipTierSlots(tier) {
  const t = clipTier(tier);
  if (!t) throw new TypeError(`okänd klippnivå ${JSON.stringify(tier)}`);
  return CLIP_TIER_SLOTS.filter(row => row.niva !== null && rank(row.niva) <= rank(t));
}
/**
 * Påfyllningen från en nivå till en högre: omgörningens klippnycklar för facken som den högre nivån planerar och den lägre
 * inte gör, i tabellens ordning. Tom när målet inte är högre.
 */
export function clipTierFill(from, to) {
  const have = new Set(clipTierSlots(from).map(row => row.id));
  return clipTierSlots(to).filter(row => !have.has(row.id)).flatMap(row => row.klipp);
}
/** Facket som en av omgörningens klippnycklar hör till, eller null. */
export const clipTierSlotFor = klipp => CLIP_TIER_SLOTS.find(row => row.klipp.includes(klipp)) ?? null;
