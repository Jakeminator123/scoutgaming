// Spelplanen för egna filmklipp: vilka kort som ligger på bordet i varje ruta. Ren kod, som bara läser vad klippen är.
// Om en film saknas, hänger eller är trasig vet den ingenting om, så korten hamnar alltid på samma plats i samma ruta.
import type { HandNr, KortId, Plats } from '@scout/innehall-bord/format';
import type { Filmklipp, Kortspar } from '@scout/innehall-filmklipp/format';
import { kortIRuta } from '@scout/innehall-filmklipp/kortspar';
import type { Paketklipp } from '@scout/innehall-filmklipp/paketet';
import type { Bordsbild, Bordskort, Kortmotiv, Lostkort } from '@scout/visning-scen3d';

/** Rutor i följd där filmen visar ett kort: vilket den tar, och vilket den lägger i den sista. */
export type Kortfoljd = Paketklipp['kortfoljder'][number];

/** Det planen behöver veta om ett klipp. */
export type Planklipp = {
  readonly rutor: number;
  /** Null när ingen vet vad dealern gör i klippet. */
  readonly handling: string | null;
  readonly plats: Plats | null;
  /** Ankarets namn där klippet slutar, eller null. */
  readonly slutar: string | null;
  readonly kortfoljder: readonly Kortfoljd[];
  readonly spar: Kortspar | null;
};

export type Spelplan = {
  /** Korten i klippets ruta. Samma objekt så länge inget har ändrats. */
  kort(led: number, ruta: number): Bordsbild;
  /** Korten som ligger kvar när allt är spelat. */
  readonly efter: readonly Bordskort[];
};

const GE = 'ge-kort';
const VAND = 'vand-kort';
const DELA = 'dela';
const SAMLA = 'samla-in';
/** Handlingarna där kortet redan ligger, och läggs tillbaka på samma plats. */
const TILLBAKA: ReadonlySet<string> = new Set([VAND, 'titta', 'ratta-kort']);
/** Dealerns andra kort. Det ligger med baksidan upp tills det vänds. */
const DOLT = 'DC2' satisfies KortId;
/** Ställningen som dealern vilar i. En insamling som slutar här tar allt som är kvar. */
const VILAN = 'A1';

const VALORER = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const satisfies readonly Kortmotiv['r'][];
const FARGER = ['♠', '♥', '♦', '♣'] as const satisfies readonly Kortmotiv['s'][];

/** En påhittad valör för varje kortplats, alltid densamma. Klippet säger aldrig någon. */
export function valoren(id: KortId): Kortmotiv {
  const [, plats = '8', hand = '1', kort = '1'] = /^(?:P(\d)H(\d)|D)C(\d+)$/.exec(id) ?? [];
  // 5 och 13 har ingen gemensam delare, och inte heller 13 och 4: de 52 första numren ger 52 olika kort.
  const nr = Number(plats) - 1 + 8 * (Number(kort) - 1) + 24 * (Number(hand) - 1);
  return { r: VALORER[(nr * 5) % 13]!, s: FARGER[nr % 4]! };
}

export const kortId = (plats: Plats | null, hand: HandNr | null, kort: number): KortId => (plats === null ? `DC${kort}` : `P${plats}H${hand ?? 1}C${kort}`);

/** Kortet som ett klipp tar och lägger, ur klippets egna uppgifter. Är släpprutan okänd läggs det i klippets sista ruta. */
export function kortfoljderna(
  { handling, plats, hand, franHand, kort, slappruta, rutor }: Pick<Filmklipp, 'handling' | 'plats' | 'hand' | 'franHand' | 'kort' | 'slappruta' | 'rutor'>,
  spar: Kortspar | null = null,
): readonly Kortfoljd[] {
  const slut = slappruta ?? rutor - 1;
  const synligt = spar?.drag[0]?.rutor.findIndex((horn) => horn !== null) ?? 0;
  const iRutor = [Math.min(Math.max(0, synligt), slut), slut] as const;
  if (handling === GE && kort !== null) return [{ rutor: iRutor, lagger: kortId(plats, hand, kort) }];
  if (TILLBAKA.has(handling)) {
    // Dealern vänder och tittar bara på sitt eget dolda kort, och då säger klippet inget kort.
    const id = kort === null ? DOLT : kortId(plats, hand, kort);
    return [{ rutor: iRutor, tar: id, lagger: id }];
  }
  // Handen är den nya, och får det andra kortet från handen närmast före om klippet inte säger en annan. Hand 1 kommer aldrig ur en delning.
  if (handling === DELA && plats !== null && hand !== null) {
    return [{ rutor: iRutor, ...(hand > 1 && { tar: kortId(plats, franHand ?? ((hand - 1) as HandNr), 2) }), lagger: kortId(plats, hand, 1) }];
  }
  return [];
}

type Kortrad = readonly Bordskort[];
/** Samma lista när inget togs bort. */
const utan = (kort: Kortrad, borta: (id: KortId) => boolean): Kortrad => (kort.some(({ id }) => borta(id)) ? kort.filter(({ id }) => !borta(id)) : kort);

/** Korten som insamlingen tar: platsens, eller allt när dealern går hem till vilan. */
const samlas = ({ handling, plats, slutar }: Planklipp): ((id: KortId) => boolean) | null => {
  if (handling !== SAMLA) return null;
  if (plats !== null) return (id) => id.startsWith(`P${plats}`);
  return slutar === VILAN ? () => true : null;
};

/** Klippen spelas i den ordning de står, och varje klipp är ett led från sin första till sin sista ruta. `ligger` är korten på bordet före. */
export function planera(klippen: readonly Planklipp[], ligger: Kortrad): Spelplan {
  const bilder: { readonly led: number; readonly ruta: number; readonly bild: Bordsbild }[] = [{ led: 0, ruta: 0, bild: { kort: ligger } }];
  let kort = ligger;

  for (const [led, klipp] of klippen.entries()) {
    const { rutor, handling, kortfoljder, spar } = klipp;
    const sista = rutor - 1;
    const handelser: { readonly ruta: number; gor(): void }[] = [];
    /** Valören på kortet i handen, för varje följd. */
    const iHanden: (Kortmotiv | null)[] = kortfoljder.map(({ lagger }) => (!lagger || (lagger === DOLT && handling !== VAND) ? null : valoren(lagger)));

    // Ett kort som läggs en gång till ska inte redan ligga där när dealern kommer med det.
    const sedda = new Set<KortId>();
    const nya = new Set<KortId>();
    for (const { tar, lagger } of kortfoljder) {
      if (tar) sedda.add(tar);
      if (lagger && !sedda.has(lagger)) nya.add(lagger);
      if (lagger) sedda.add(lagger);
    }
    handelser.push({ ruta: 0, gor: () => void (kort = utan(kort, (id) => nya.has(id))) });
    for (const [nr, { rutor: [fran, till], tar, lagger }] of kortfoljder.entries()) {
      if (tar) {
        handelser.push({
          ruta: Math.min(fran, sista),
          gor() {
            const taget = kort.find(({ id }) => id === tar);
            // Kortet behåller sin valör när det flyttas. Bara vändningen visar det dolda.
            if (taget && handling !== VAND) iHanden[nr] = taget.motiv;
            kort = utan(kort, (id) => id === tar);
          },
        });
      }
      if (lagger) {
        handelser.push({ ruta: Math.min(till, sista), gor: () => void (kort = [...utan(kort, (id) => id === lagger), { id: lagger, motiv: iHanden[nr] ?? null }]) });
      }
    }
    const samlar = samlas(klipp);
    if (samlar) handelser.push({ ruta: sista, gor: () => void (kort = utan(kort, samlar)) });

    const losaI = (ruta: number): readonly Lostkort[] =>
      (spar?.drag ?? []).flatMap(({ nr }, i) => {
        const foljd = kortfoljder[i];
        const horn = foljd?.lagger && ruta >= foljd.rutor[1] ? null : kortIRuta(spar!, nr, ruta);
        return horn ? [{ horn, motiv: iHanden[i] ?? null }] : [];
      });

    const provas = spar ? Array.from({ length: rutor }, (_, ruta) => ruta) : [...new Set(handelser.map(({ ruta }) => ruta))].toSorted((a, b) => a - b);
    for (const ruta of provas) {
      for (const handelse of handelser) if (handelse.ruta === ruta) handelse.gor();
      const losa = losaI(ruta);
      const { bild } = bilder.at(-1)!;
      if (bild.kort === kort && losa.length === 0 && !bild.losa) continue;
      bilder.push({ led, ruta, bild: losa.length > 0 ? { kort, losa } : { kort } });
    }
  }

  return {
    kort: (led, ruta) => bilder.findLast((ett) => ett.led < led || (ett.led === led && ett.ruta <= ruta))!.bild,
    efter: kort,
  };
}
