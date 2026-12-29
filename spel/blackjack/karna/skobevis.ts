// Skons bevis: ett åtagande när skon öppnas, och alla kort när den stängs. Vem som helst kan räkna om det.
// Version 2 binder också regeln för när skon byts. Version 1 är de äldsta bevisen och ska fortfarande gå att räkna om.
// Beviset sparas som JSON-text och hashas som text. Nycklarnas ordning är därför en del av beviset och får aldrig ändras.
import { digest, verifyJournal } from '@scout/grund-slump/kvitto';
import type { RngReceipt } from '@scout/grund-slump/kvitto';
import type { Farg, Kort, Valor } from '../kontrakt/lage.ts';
import { SHOE_RESERVE_POLICY, SHOE_RULES, roundCardReserve } from './sko.ts';
import type { Skoregler } from './sko.ts';

export type Skodrag = { position: number; kind: 'burn' | 'deal'; card: Kort };
export type Skoreserv = { policy: string; boxes: number; minimum: number };
export type Skobevis = {
  version: 1 | 2; shoeId: string; rules: Skoregler; nonce: string; samples: number[]; draws: Skodrag[];
  policy?: string; commitment: string; rng?: RngReceipt;
  closed?: true; reason?: 'cut-card' | 'round-reserve'; reserve?: Skoreserv; remaining?: Kort[]; commandDraws?: Skodrag[];
};
export type Stangningsbevis = {
  status: 'verified' | 'incomplete' | 'failed'; proofDigest?: string; reason?: string; policy?: string; boxes?: number;
};
export type Skoprovning = {
  status: 'verified' | 'failed' | 'incomplete';
  checks: { name: string; pass: boolean; incomplete?: true }[];
  disclaimer: string;
};

// Egna listor, så att omräkningen inte lutar sig mot den kod den prövar.
const ranks: readonly Valor[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const suits: readonly Farg[] = ['♠', '♥', '♦', '♣'];

// Det som åtagandet täcker. Ordningen här är låst av varje sparat bevis.
const material = (p: Omit<Skobevis, 'commitment'>) => ({
  version: p.version, shoeId: p.shoeId, rules: p.rules, nonce: p.nonce, samples: p.samples,
  ...(p.version === 2 ? { policy: p.policy } : {}),
});

/** Åtagandet för en ny sko. Utan policy blir beviset version 1. */
export function openProof(shoeId: string, rules: Skoregler, samples: number[], nonce: string, policy: string | null = null): Skobevis {
  if (typeof nonce !== 'string' || !/^[a-f0-9]{64}$/.test(nonce)) throw Error('Invalid shoe nonce');
  if (policy !== null && policy !== SHOE_RESERVE_POLICY) throw Error('Unknown shoe policy');
  const proof: Omit<Skobevis, 'commitment'> & { commitment?: string } = {
    version: policy === null ? 1 : 2, shoeId, rules: { ...rules }, nonce, samples, draws: [],
    ...(policy === null ? {} : { policy }),
  };
  proof.commitment = digest(material(proof));
  return proof as Skobevis;
}

/** Bygger om skons ordning ur de dragna orden, oberoende av slumpgeneratorn men med samma gräns för förkastade ord. Första kortet ligger först. */
export function replayShuffle(samples: readonly number[], decks: number = 8): Kort[] {
  if (decks !== 8 || !Array.isArray(samples) || samples.length > 10000) throw Error('Invalid shuffle transcript');
  const cards: Kort[] = []; let cursor = 0;
  for (let d = 0; d < decks; d++) for (const s of suits) for (const r of ranks) cards.push({ r, s, serial: cards.length + 1 });
  for (let i = cards.length - 1; i > 0; i--) {
    const n = i + 1, max = Math.floor(0xFFFFFFFF / n) * n; let value: number;
    do { value = samples[cursor++]; if (!Number.isInteger(value) || value < 0 || value > 0xFFFFFFFF) throw Error('Missing or invalid random sample'); } while (value >= max);
    const j = value % n; [cards[i], cards[j]] = [cards[j]!, cards[i]!];
  }
  if (cursor !== samples.length) throw Error('Unused random samples');
  return cards.reverse(); // skon drar från slutet
}

/**
 * Räknar om en stängd sko. closingEvidence kommer från den som skrev stängningen eller ur en prövad revisionskedja,
 * aldrig ur beviset självt. Utan den blir svaret 'incomplete'. Bevis av version 1 som stängdes vid skärkortet klarar sig utan.
 */
export function verifyShoe(proof: Skobevis, expectedCommitment: string = proof?.commitment, closingEvidence: Stangningsbevis | null = null): Skoprovning {
  const checks: Skoprovning['checks'] = [];
  let incomplete = false;
  const check = (name: string, pass: unknown): void => { checks.push({ name, pass: Boolean(pass) }); };
  // Saknas ett fält kastar raderna nedan, och felet blir en kontroll som inte gick igenom.
  try {
    check('Closed shoe', proof.closed === true && ['cut-card', 'round-reserve'].includes(proof.reason!));
    check('Eight decks / 416 cards / one burn / cut at 312', JSON.stringify(proof.rules) === JSON.stringify(SHOE_RULES));
    const knownPolicy = proof.version === 1 ? proof.policy === undefined : proof.version === 2 && proof.policy === SHOE_RESERVE_POLICY;
    check('Opening commitment', knownPolicy && /^[a-f0-9]{64}$/.test(proof.nonce) && digest(material(proof)) === expectedCommitment && proof.commitment === expectedCommitment);
    const order = replayShuffle(proof.samples);
    check('416 unique physical cards', new Set(order.map(c => c.serial)).size === 416);
    check('Eight of every rank and suit', suits.every(s => ranks.every(r => order.filter(c => c.r === r && c.s === s).length === 8)));
    const drawn = proof.draws, remaining = proof.remaining!;
    check('Complete accounting', drawn.length >= 1 && drawn.length <= 416 && drawn.length + remaining.length === 416);
    const reserve = proof.reserve;
    const reserveValid = reserve && JSON.stringify(Object.keys(reserve).sort()) === JSON.stringify(['boxes', 'minimum', 'policy'])
      && reserve.policy === SHOE_RESERVE_POLICY && Number.isInteger(reserve.boxes) && reserve.boxes >= 1 && reserve.boxes <= 7
      && reserve.minimum === roundCardReserve(reserve.boxes) && remaining.length < reserve.minimum && drawn.length < SHOE_RULES.cutAfter;
    check('Closing condition', proof.reason === 'cut-card' ? drawn.length >= SHOE_RULES.cutAfter && reserve === undefined : reserveValid);
    check('Physical card identities are unique', new Set([...drawn.map(d => d.card), ...remaining].map(c => c.serial)).size === 416);
    check('Contiguous draws match RNG order', drawn.every((d, i) => d.position === i + 1 && d.kind === (i === 0 ? 'burn' : 'deal') && d.card.r === order[i]?.r && d.card.s === order[i]?.s && d.card.serial === order[i]?.serial));
    check('Action log matches every dealt card', JSON.stringify(proof.commandDraws) === JSON.stringify(drawn.slice(1)));
    check('Unused cards match remaining shoe', remaining.every((c, i) => c.r === order[drawn.length + i]?.r && c.s === order[drawn.length + i]?.s && c.serial === order[drawn.length + i]?.serial));
    // En sko som är blandad av grund/slump bär dragningens kvitto. Den omräknade ordningen måste ge samma kvitto och samma kedja.
    if (proof.rng !== undefined) {
      const entry = { ...proof.rng, outcome: [...order].reverse() };
      check('game-rng receipt matches the replayed shuffle', proof.rng?.op === 'shuffle' && proof.rng.size === 416 && proof.rng.sequence === 1
        && proof.rng.words === proof.samples.length && verifyJournal([entry]).verified);
    }
    if (proof.version === 2 || proof.reason === 'round-reserve' || closingEvidence) {
      if (!closingEvidence || closingEvidence.status === 'incomplete') {
        incomplete = true;
        checks.push({ name: 'Authenticated closing context', pass: false, incomplete: true });
      } else {
        check('Authenticated closing context', closingEvidence.status === 'verified'
          && closingEvidence.proofDigest === digest(proof) && closingEvidence.reason === proof.reason
          && closingEvidence.policy === SHOE_RESERVE_POLICY
          && Number.isInteger(closingEvidence.boxes) && closingEvidence.boxes! >= 1 && closingEvidence.boxes! <= 7
          && (proof.reason !== 'round-reserve' || closingEvidence.boxes === reserve!.boxes && closingEvidence.policy === reserve!.policy));
      }
    }
  } catch (error) { checks.push({ name: (error as Error).message, pass: false }); }
  return { status: checks.some(c => !c.pass && !c.incomplete) ? 'failed' : incomplete ? 'incomplete' : 'verified', checks, disclaimer: 'Reconciles this recorded shuffle and shoe. Not independent RNG certification or proof against an operator rewriting all records.' };
}
