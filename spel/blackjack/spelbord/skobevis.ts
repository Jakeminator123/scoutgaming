// Prövar en skos bevis mot kedjan och binder skons rundor till spelversionerna de spelades med. Ren kod.
// Underlaget är stycket av kedjan där skon levde, med alla bords rader till steg 8. Inget ur ett annat bords rader, och inget
// om en öppen sko utom dess åtagande, kommer ut i svaret.
import type { Kedjerad, Skounderlag } from '@scout/grund-spelbord/portar';
import { type Skobevis, verifyShoe } from '../karna/skobevis.ts';
import type { Skoredovisning } from '../kontrakt/skoredovisning.ts';
import { arId, arNummer, arUtlosare, innehall, shoeClosingEvidence, stangningar, stycketHaller, tackerLivet } from './skoavslut.ts';

type Sparning = Skoredovisning['sparning'];
type Referens = Extract<Sparning, { status: 'verified' }>['references'][number];
const saknas = (reason: string): Sparning => ({ status: 'unavailable', reason });
const ogiltig = (reason: string): Sparning => ({ status: 'failed', reason });

/** Vilken spelversion varje runda ur skon spelades med. Stycket är helt och prövat, och beviset stämmer. */
function sparaRundor(kedja: readonly Kedjerad[], bordId: string, skoId: string): Sparning {
  const alla = new Map(kedja.map((rad) => [rad.seq, rad]));
  const egna = kedja.filter((rad) => rad.room === bordId);
  const handelser = egna.filter((rad) => rad.type.startsWith('engine.')).map((rad) => ({ rad, varde: innehall(rad) }));
  const dragna = handelser.filter(({ varde }) => varde?.shoeId === skoId && Array.isArray(varde.draws) && varde.draws.length > 0);
  if (dragna.length === 0) return saknas('round_binding_missing');
  const startade = egna.filter((rad) => rad.type === 'round.started').map((rad) => ({ rad, varde: innehall(rad) }));
  const referenser = new Map<string, Referens>();
  const anvanda = new Set<number>();

  for (const { rad, varde } of dragna) {
    const { roundId, parent } = rad;
    if (roundId === null || parent === null) return saknas('round_binding_missing');
    const orsak = alla.get(parent);
    const angiven = (varde?.cause as { eventId?: unknown } | null | undefined)?.eventId;
    if (!arId(roundId) || !orsak || orsak.room !== bordId || orsak.seq >= rad.seq
      || (rad.type !== 'engine.start' && orsak.roundId !== roundId)
      || (angiven !== undefined && angiven !== parent)) return ogiltig('round_binding_invalid');
    if (referenser.has(roundId)) continue;

    const starter = handelser.filter((h) => h.rad.type === 'engine.start' && h.rad.roundId === roundId);
    const [start] = starter;
    if (!start) return saknas('round_binding_missing');
    if (starter.length !== 1) return ogiltig('round_binding_invalid');
    if (start.rad.parent === null) return saknas('round_binding_missing');
    const utlosare = alla.get(start.rad.parent);
    if (start.varde?.shoeId !== skoId || start.rad.seq > rad.seq
      || !utlosare || utlosare.room !== bordId || utlosare.seq >= start.rad.seq || !arUtlosare(utlosare)) return ogiltig('round_binding_invalid');

    // round.started skrivs innan rundan har fått sitt id. Den hör till starten genom att båda namnger samma utlösare,
    // aldrig genom tiden, ordningen eller spelets aktuella version.
    const passande = startade.filter((s) => s.varde?.triggerEvent === utlosare.seq);
    const [startad] = passande;
    if (!startad) return saknas('round_binding_missing');
    if (passande.length !== 1) return ogiltig('round_binding_invalid');
    const configVersion = startad.varde?.configVersion;
    if (configVersion == null) return saknas('round_binding_missing');
    if (!arNummer(configVersion) || startad.rad.seq <= utlosare.seq || startad.rad.seq >= start.rad.seq
      || (startad.rad.roundId !== null && startad.rad.roundId !== roundId) || anvanda.has(utlosare.seq)) return ogiltig('round_binding_invalid');
    anvanda.add(utlosare.seq);
    referenser.set(roundId, { roomId: bordId, shoeId: skoId, roundId, configVersion });
  }
  return { status: 'verified', references: [...referenser.values()] };
}

/**
 * Prövar underlagets valda sko. incomplete: inget motsäger beviset, men en del av stycket saknas. failed: något stämmer inte.
 * Kastar TypeError när underlaget saknar vald sko eller bär ett annat bords sko: det är ett programfel, inte ett utfall.
 */
export function provaSkobevis({ skor, vald, kedja, rader }: Skounderlag, bordId: string): Skoredovisning {
  if (!vald) throw new TypeError('Underlaget har ingen vald sko.');
  for (const sko of [...skor, vald]) {
    if (sko.room !== bordId || !arId(sko.shoeId) || !/^[a-f0-9]{64}$/.test(sko.commitment)) throw new TypeError('Skons rad är trasig eller hör till ett annat bord.');
  }
  if (!Number.isSafeInteger(rader) || rader < kedja.length) throw new TypeError('Kedjans antal stämmer inte.');

  const { shoeId: skoId, commitment, openedAt: oppnad, closedAt: stangd } = vald;
  const sko = { skoId, commitment, oppnad, stangd };
  if (stangd === null) return { status: 'open', ...sko, sparning: saknas('shoe_open') };

  // Äldre och nyare rader än stycket är inget hål. En rad som fattas i det, eller ett stycke som inte bär skons hela liv, är det.
  const hel = rader === kedja.length && tackerLivet(kedja, bordId, skoId);
  const kedjanHaller = stycketHaller(kedja);
  // Beviset är oprövat här. verifyShoe gör varje fel i formen till en kontroll som inte gick igenom.
  const bevis = vald.proof as Skobevis | null;
  const stangning = shoeClosingEvidence(kedja, bordId, skoId, { complete: hel });
  // De äldsta bevisen stängdes vid skärkortet utan rad om stängningen. Finns raden får den aldrig förbigås.
  const kraverStangning = bevis?.version === 2 || bevis?.reason === 'round-reserve' || stangning.status !== 'incomplete'
    || stangningar(kedja, skoId).some((rad) => Object.hasOwn(innehall(rad) ?? {}, 'closure'));
  const provning = verifyShoe(bevis as Skobevis, commitment, kraverStangning ? stangning : null);
  const dragna = kedja.filter((rad) => rad.room === bordId && rad.type.startsWith('engine.')).map(innehall)
    .filter((varde) => varde?.shoeId === skoId).flatMap((varde) => varde?.draws ?? []);
  const kortenStammer = JSON.stringify(dragna) === JSON.stringify(bevis?.commandDraws);

  let status: 'verified' | 'incomplete' | 'failed' = 'verified';
  // Ur ett avkortat stycke går korten inte att jämföra, men det är inget tecken på att något har ändrats.
  if (!kedjanHaller || provning.status === 'failed' || bevis?.shoeId !== skoId || (hel && !kortenStammer)) status = 'failed';
  else if (!hel || provning.status === 'incomplete') status = 'incomplete';

  let sparning: Sparning;
  if (!kedjanHaller) sparning = ogiltig('audit_invalid');
  else if (!hel) sparning = saknas('audit_incomplete');
  else if (status === 'incomplete') sparning = saknas('closing_binding_missing');
  else if (status === 'failed') sparning = ogiltig('proof_unverified');
  else sparning = sparaRundor(kedja, bordId, skoId);
  return { status, ...sko, ...(status === 'verified' ? { proof: bevis } : {}), sparning };
}
