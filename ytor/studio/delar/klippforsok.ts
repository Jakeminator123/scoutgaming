// Försöket bakom Förval, Variant, Välj bort, Ångra, Godkänn, Underkänn och flytten till ett annat kort, och bakom det ägaren skriver på
// ett kort, utan React.
//
// Servern är facit. Här står aldrig vad ett val blev, bara hur det gick med försöket: sidan läser om efter varje svar och visar det
// som är sparat. Därför kan ett val som inte gick att spara aldrig stå kvar som om det gjorde det. Kom inget svar fram går sidan inte
// heller att läsa om, och då säger meningen att raden kan vara gammal.
//
// Det skrivna är undantaget. Texten ligger kvar här som ett utkast tills servern har tagit emot den, och hör till sitt kort eller sitt
// klipp, vilken ruta och dealer som än visas. Allt går i en kö, så att nästa begäran bär den revision som den förra gav. Stängs eller
// laddas sidan om innan servern har svarat lägger fliken undan resten, och nästa sida skickar den igen.
import type { Andrad, Aterstalld, Besked, Klippkort, Klippval, Kortrad, Valfalt, Valrad, Visatforval } from '@scout/innehall-rorelsescheman/format';
import { STAMNINGAR } from '@scout/spel-blackjack/kontrakt/onskan';
import type { Granskningsbegaran, Klipprad, Klippvalsbegaran, Kortdirektiv } from '../klippvalsrutter.ts';
import { arObjekt, posta, type Postsvar } from './posta.ts';

/** `nytt-med` är ett ogranskat klipp som ändå står i dealerns lista. */
export type Klipplage = Klippval | 'nytt' | 'nytt-med' | 'underkant' | 'inte-valt';

/** Det som gäller för klippet nu. En dockas rörelse som är bortvald går att välja igen, men ett underkänt filmklipp måste godkännas först. */
export function klipplaget({ klipp, granskning, val, listans, valt }: Klipprad): Klipplage {
  if (granskning === 'ny') return listans !== null && val !== 'bortvald' ? 'nytt-med' : 'nytt';
  if (granskning === 'underkand' && klipp.slag === 'film') return 'underkant';
  return valt ? val : 'inte-valt';
}

/** Går klippet att välja? Ett nytt och ett underkänt måste godkännas först. */
export const farValjas = (rad: Klipprad): boolean => !['nytt', 'nytt-med', 'underkant'].includes(klipplaget(rad));

/** Ett godkänt filmklipp går att underkänna igen. En dockas rörelse har ingen egen granskning: där räcker Välj bort. */
export const farUnderkannas = ({ klipp, granskning }: Klipprad): boolean => klipp.slag === 'film' && granskning === 'godkand';

/**
 * Dockans egna klipp utan fil, när det är förval eller variant. Lägg ut stannar på det tills det är bortvalt. Ett av listans klipp
 * utan fil här kan vara färdigt ändå.
 */
export const arOfardigt = (rad: Klipprad): boolean =>
  rad.klipp.slag === 'rorelse' && rad.listans === null && rad.fil === null && ['forval', 'variant'].includes(klipplaget(rad));

/** krock: raden, eller kortets förval, har ändrats sedan den visades. oklart: servern svarade inte rätt. utan_svar: inget kom fram. I båda kan valet vara sparat. valj_stamning: kortets sparade stämning finns inte i spelet, så inget på kortet går att spara förrän en annan är vald. */
export type Valfel = 'valj_stamning' | 'krock' | 'borta' | 'raderas' | 'utloggad' | 'nekad' | 'oklart' | 'utan_svar' | 'gick_inte';
/** Det som hände sist. `pa` är namnet på kortet som klippet inte passade på, när det är ett annat än det som visas. */
export type Valhandelse =
  | { readonly slag: 'angrat' | 'flyttat' }
  | { readonly slag: 'fel'; readonly fel: Valfel }
  | { readonly slag: 'passar_inte'; readonly besked: readonly Besked[]; readonly pa?: string };
export type Kortfalt = Pick<Kortrad, 'beskrivning' | 'stamning' | 'lugn'>;
/** Text som inte är sparad. `revision` är den som fältet började på, och bara egna svar flyttar fram den. */
export type Utkast = { readonly text: string; readonly revision: number | null; readonly lage: 'skrivs' | 'krock' | 'oklart' };
/** Ett kort, eller ett klipp som är variant. */
type Mal = Kortdirektiv | Klipprad;
type Begaran = Klippvalsbegaran;
/**
 * Det som servern inte hade svarat om på ett kort eller en variant när sidan stängdes. `mal` är raden som den senast var känd,
 * `andring` allt som ska sparas, och `skickad` det som redan var på väg. `krock`: texten väntar på att någon väljer.
 */
export type Osparat = { readonly mal: Mal; readonly andring: Falt; readonly skickad: Falt | null; readonly krock: boolean };

/** Nycklarna kommer ur `klippnyckeln` eller `kortnyckeln`. */
export type Forsokslage = {
  /** Klippet vars val servern svarar om, eller som väntar på att en text sparas. En text eller ett val på ett kort står aldrig här. */
  readonly pagar: string | null;
  readonly sist: { readonly klipp: string; readonly hande: Valhandelse } | null;
  /** Klippet eller kortet vars senaste ändring går att ångra. */
  readonly angras: string | null;
  readonly utkast: ReadonlyMap<string, Utkast>;
};
export type Klippforsok = ReturnType<typeof skapaKlippforsok>;

export const VILAR: Forsokslage = { pagar: null, sist: null, angras: null, utkast: new Map() };
/** Så många tecken rymmer en text på ett kort eller en variant. */
export const TEXTGRANS = 500;
const TID = 20_000;
const FEL_FOR_KOD: Readonly<Record<string, Valfel>> = {
  inaktuell: 'krock', saknas: 'borta', person_raderas: 'raderas', raderad: 'raderas', ej_inloggad: 'utloggad', nekad: 'nekad',
};

/** Skärmen visar inget förval på kortet. Har det fått ett blir svaret en krock. */
const UTAN_FORVAL = { visatForval: null } as const;
/** Förvalet som skärmen visar bland kortets klipp `pa`, utom klippet självt. Null när kortet inte har något annat. */
export function visatForval(pa: readonly Klipprad[], rad: Pick<Klipprad, 'klipp'>): Visatforval | null {
  const forval = pa.find((en) => en.val === 'forval' && klippnyckeln(en) !== klippnyckeln(rad));
  return forval ? { klipp: forval.klipp, revision: forval.revision } : null;
}
const INAKTUELL = { ok: false, kod: 'inaktuell', tappat: false } as const;

export const klippnyckeln = ({ klipp }: Pick<Klipprad, 'klipp'>): string =>
  (klipp.slag === 'film' ? `film ${klipp.id}` : `rorelse ${klipp.id} ${klipp.version}`);
export const kortnyckeln = ({ handling, mal: { plats, hand, kort, riktning, franHand }, fran, till }: Klippkort): string =>
  `kort ${JSON.stringify([handling, plats, hand, kort, riktning, fran, till, franHand])}`;

/** Går stämningen att skicka? Rutten tar bara spelets, men en gammal rad kan bära en annan. */
const garAttSkicka = (stamning: string | null | undefined): boolean => (stamning ?? null) === null || (STAMNINGAR as readonly string[]).includes(stamning!);
/** Texten så som rutten tar emot den. Tom text är ingen text. */
const putsa = (text: string): string | null => Array.from(text.replaceAll('\0', '').trim()).slice(0, TEXTGRANS).join('').trimEnd() || null;

/** Det som står på ett kort eller ett klipp vid en revision. `val` är null för ett kort. */
type Falt = Partial<Kortfalt & Valfalt>;
type Rad = { readonly revision: number | null; readonly val: Klippval | null; readonly falt: Falt };
const TOMT_KORT: Kortfalt = { beskrivning: null, stamning: null, lugn: false };
const TOMT_KLIPP: Valfalt = { hurOfta: null, slutord: null, styrs: false, beskrivning: null, stamning: null };
const arKlipp = (mal: Mal): mal is Klipprad => 'klipp' in mal;
const malnyckeln = (mal: Mal): string => (arKlipp(mal) ? klippnyckeln(mal) : kortnyckeln(mal.kort));
const kortfalten = ({ beskrivning, stamning, lugn }: Kortfalt): Kortfalt => ({ beskrivning, stamning, lugn });
const valfalten = ({ hurOfta, slutord, styrs, beskrivning, stamning }: Valfalt): Valfalt => ({ hurOfta, slutord, styrs, beskrivning, stamning });
const radenUr = (mal: Mal): Rad =>
  (arKlipp(mal)
    ? { revision: mal.revision, val: mal.val, falt: valfalten(mal.variant ?? TOMT_KLIPP) }
    : { revision: mal.revision, val: null, falt: kortfalten(mal) });
/** Målet med raden som den är känd nu. `radenUr` ger raden tillbaka. */
const malMed = (mal: Mal, { revision, val, falt }: Rad): Mal =>
  (arKlipp(mal)
    ? { ...mal, revision, val: val ?? mal.val, variant: valfalten({ ...TOMT_KLIPP, ...falt }) }
    : { ...mal, ...kortfalten({ ...TOMT_KORT, ...falt }), revision });
/** Ett förval följer alltid kortet. En egen text hade annars legat kvar osynlig och vunnit över det som skrivs där. */
const SOM_KORTET = { beskrivning: null, stamning: null, styrs: false } as const;

/**
 * Ångra: raderna ur svaret som de var före trycket, med revisionen som de fick av det, i en enda begäran. Servern lägger tillbaka
 * alla eller ingen, och en rad som någon annan har ändrat sedan dess skrivs inte över. `visad` är raden som den var före trycket:
 * hade klippet ingen rad bär begäran kortet och valet som skärmen visade, och tomma fält.
 *
 * Null när klippet inte hade något val förut, om inte `ocksaOvalt` är satt: servern kan inte göra det nytt igen, bara bortvalt. De tre
 * valen på raden räcker då. En flytt ångras ändå, för där är det kortet som ska tillbaka. Null också när en av raderna bär en stämning
 * som rutten inte tar emot, eller saknar kort: varje fält måste stå med, så den raden går inte att ge tillbaka.
 */
function tillbaka(dealerId: string, andrade: readonly Andrad<Valrad>[], visad: Klipprad, ocksaOvalt = false): Begaran | null {
  if (!visad.valt && !ocksaOvalt && andrade.some(({ fore }) => !fore)) return null;
  const rader = andrade.flatMap(({ fore, efter: { klipp, revision } }): Aterstalld[] => {
    // Fanns raden inte förut är valet som gällde inte alltid listans: har dealern ett eget förval på kortet är listans variant.
    if (!fore) return [{ klipp, revision, kort: visad.kort, val: visad.val, ...TOMT_KLIPP }];
    return fore.kort && garAttSkicka(fore.stamning) ? [{ klipp, revision, kort: fore.kort, val: fore.val, ...valfalten(fore) }] : [];
  });
  return rader.length === andrade.length ? { slag: 'aterstall', dealerId, rader } : null;
}

/** Revisionen som begäran sade om raden. */
const sagdRevision = (sagd: Begaran, nyckel: string): number | null =>
  (sagd.slag === 'aterstall' ? sagd.rader.find((rad) => klippnyckeln(rad) === nyckel)?.revision ?? null : sagd.revision);

/**
 * Försöken för en dealers klipp och kort. Varje försök svarar sant när servern har svarat: då ska sidan läsas om, hur det än gick.
 * Utan svar är nätet borta, och en omläsning hade bytt sidan mot webbläsarens felsida. Ett andra val på ett klipp medan svaret väntas,
 * och något som redan gäller, skickar inget. `osparat` är det som en stängd sida lämnade efter sig.
 */
export function skapaKlippforsok(dealerId: string, { hamta = fetch, osparat = [] }: { hamta?: typeof fetch; osparat?: readonly Osparat[] } = {}) {
  let lage = VILAR;
  /** Det som tar tillbaka det senaste. `tappat`: begäran är skickad en gång, men svaret kom inte. */
  let kvar: { readonly klipp: string; readonly begaran: Begaran; readonly tappat?: true } | null = null;
  const lyssnare = new Set<() => void>();
  const byt = (nytt: Partial<Forsokslage>): void => {
    lage = { ...lage, ...nytt, angras: kvar?.klipp ?? null };
    for (const vid of lyssnare) vid();
  };
  const bytUtkast = (nyckel: string, det: Utkast | null): void => {
    const utkast = new Map(lage.utkast);
    if (det) utkast.set(nyckel, det);
    else utkast.delete(nyckel);
    byt({ utkast });
  };

  let ko: Promise<unknown> = Promise.resolve();
  const iKo = <T>(gor: () => Promise<T>): Promise<T> => {
    const lofte = ko.then(gor);
    ko = lofte.catch(() => null);
    return lofte;
  };

  /** Raderna ur de egna svaren, och vilken revision ett eget svar gjorde av en annan. */
  const kand = new Map<string, Rad & { readonly revision: number }>();
  const steg = new Map<string, number>();
  /** Revisionen efter de egna svaren. Har någon annan ändrat raden leder inget steg dit, och då blir det en krock. */
  const fram = (nyckel: string, fran: number | null): number | null => {
    const till = steg.get(`${nyckel} ${fran}`);
    return till === undefined ? fran : fram(nyckel, till);
  };
  /** Den nyaste raden av den på skärmen och den ur det senaste egna svaret. */
  const nyast = (mal: Mal): Rad => {
    const egen = kand.get(malnyckeln(mal));
    return egen && egen.revision > (mal.revision ?? 0) ? egen : radenUr(mal);
  };
  const lar = ({ utfall, rader }: Svaret, sagd: Begaran, igen: boolean): void => {
    for (const { nyckel, fore, efter } of rader) {
      const fran = utfall === 'sparat' ? fore : sagdRevision(sagd, nyckel);
      // `oforandrat` på ett klipp gäller bara fälten i begäran. Någon annan kan ha ändrat de andra, om det inte var vår egen som gick fram.
      const vet = utfall === 'sparat' || sagd.slag === 'direktiv' || (igen && efter.revision === (fran ?? 0) + 1);
      if (vet && efter.revision > (fran ?? 0)) {
        steg.set(`${nyckel} ${fran}`, efter.revision);
        const det = lage.utkast.get(nyckel);
        if (det?.revision === fran) bytUtkast(nyckel, { ...det, revision: efter.revision });
      }
      if (efter.revision > (kand.get(nyckel)?.revision ?? 0)) kand.set(nyckel, efter);
    }
  };

  let passade: readonly Besked[] = [];
  /** `igen`: samma begäran kan redan ha gått fram. */
  const spara = async (begaran: Begaran, { igen = false, overlever = false } = {}): Promise<Postsvar<Svaret>> => {
    passade = [];
    const svar = await posta('/api/klippval', begaran, begaran.slag === 'direktiv' ? lasDirektivsvar : lasValsvar, {
      metod: 'PUT', tid: TID, hamta, overlever,
      nej: (_status, kropp) => {
        if (arObjekt(kropp) && Array.isArray(kropp.besked)) passade = kropp.besked.filter((ett): ett is Besked => typeof ett === 'string');
      },
    });
    if (svar.ok) lar(svar.data, begaran, igen);
    return svar;
  };
  const handelsen = (svar: Extract<Postsvar<unknown>, { ok: false }>): Valhandelse =>
    (svar.kod === 'passar_inte' ? { slag: 'passar_inte', besked: passade } : { slag: 'fel', fel: felet(svar) });

  const harSvar = (hande: Valhandelse | null): boolean => !(hande && 'fel' in hande && hande.fel === 'utan_svar');

  /**
   * Ett val på ett klipp i taget. Sparas en text väntar valet på den. `gor` lämnar det som hände, null när raden själv säger allt och
   * falskt när inget skickades.
   */
  const ettForsok = async (klipp: string, gor: () => Promise<Valhandelse | null | false>): Promise<boolean> => {
    if (lage.pagar !== null) return false;
    byt({ pagar: klipp, sist: null });
    const hande = await iKo(gor);
    // Gick en text inte att spara medan valet väntade står det kvar.
    byt({ pagar: null, sist: hande ? { klipp, hande } : lage.sist });
    return hande !== false && harSvar(hande);
  };

  /** Texterna som skickas just nu, och de som väntar på att kortet får en stämning som spelet har. */
  const skickas = new Map<string, string>();
  const vantar = new Set<string>();

  /** Valen på kort och varianter som servern inte har svarat om, i ordning, och det som är på väg just nu. */
  const obesvarade = new Map<string, { readonly mal: Mal; readonly val: readonly Falt[] }>();
  const paVag = new Map<string, Falt>();
  const begaranFor = (mal: Mal, rad: Rad, falt: Falt): Begaran =>
    (arKlipp(mal)
      ? { slag: 'val', dealerId, klipp: mal.klipp, val: 'variant', revision: rad.revision, ...falt }
      : { slag: 'direktiv', dealerId, kort: mal.kort, revision: rad.revision, ...kortfalten({ ...TOMT_KORT, ...rad.falt, ...falt }) });
  /** Fälten som inte redan är så på raden. */
  const skillnaden = (rad: Rad, onskat: Falt): Falt => {
    const nu: Falt = { ...rad.falt, beskrivning: putsa(rad.falt.beskrivning ?? '') };
    return Object.fromEntries(Object.entries(onskat).filter(([namn, v]) => nu[namn as keyof Falt] !== v)) as Falt;
  };

  /**
   * Ändrar fält på raden. `det` är utkastet som texten kommer ur, och det släpps först när servern har tagit emot den. `lamnat` är det
   * som en stängd sida lämnade: allt, en del eller inget av det kan ha gått fram.
   */
  const andra = async (mal: Mal, rad: Rad, onskat: Falt, det: Utkast | null, lamnat?: Osparat): Promise<boolean> => {
    const nyckel = malnyckeln(mal);
    const putsat: Falt = {
      ...onskat,
      ...(onskat.beskrivning !== undefined && { beskrivning: putsa(onskat.beskrivning ?? '') }),
      ...(onskat.slutord !== undefined && { slutord: onskat.slutord?.trim() || null }),
    };
    // Efter ett oklart svar vet ingen vad som står på servern, så då skickas texten också när den är som förut.
    const oklar = lamnat !== undefined || det?.lage === 'oklart';
    const andring = oklar ? putsat : skillnaden(rad, putsat);
    if (Object.keys(andring).length === 0) {
      if (det) bytUtkast(nyckel, null);
      return false;
    }
    // Har klippet blivit något annat sedan texten skrevs får den aldrig göra det till variant igen.
    if (arKlipp(mal) && rad.val !== 'variant') return false;
    if (!arKlipp(mal) && !garAttSkicka({ ...rad.falt, ...andring }.stamning)) {
      if (det) vantar.add(nyckel);
      byt({ sist: { klipp: nyckel, hande: { slag: 'fel', fel: 'valj_stamning' } } });
      return false;
    }

    byt({ sist: null });
    paVag.set(nyckel, andring);
    const fraga = begaranFor(mal, rad, andring);
    let svar = await spara(fraga, { igen: oklar, overlever: true });
    const igen = !svar.ok && svar.tappat;
    if (igen) svar = await spara(fraga, { igen, overlever: true });
    if (!svar.ok && svar.kod === 'inaktuell' && lamnat?.skickad) {
      // Bara det som var på väg kan ha gått fram. Revisionen är gammal, så frågan ändrar inget: servern säger bara om raden är så.
      const halva = await spara(begaranFor(mal, rad, lamnat.skickad), { igen: true, overlever: true });
      if (halva.ok) svar = await spara(begaranFor(mal, { ...rad, revision: halva.data.rader[0]!.efter.revision }, andring), { overlever: true });
    }
    paVag.delete(nyckel);

    const kvarvarande = lage.utkast.get(nyckel);
    if (svar.ok) {
      // Utan eget omförsök betyder `oforandrat` att någon annan hann före med samma sak.
      if (svar.data.utfall === 'sparat' || igen || oklar) {
        const gamla: Falt = rad.revision === null ? (arKlipp(mal) ? TOMT_KLIPP : TOMT_KORT) : rad.falt;
        const tillbaka = arKlipp(mal) ? (Object.fromEntries(Object.keys(andring).map((namn) => [namn, gamla[namn as keyof Falt]])) as Falt) : gamla;
        kvar = garAttSkicka(tillbaka.stamning)
          ? { klipp: nyckel, begaran: begaranFor(mal, { ...rad, revision: svar.data.rader[0]!.efter.revision }, tillbaka) } : null;
      }
      // Har mer skrivits under tiden ligger det kvar till nästa gång fältet lämnas.
      if (det && kvarvarande) bytUtkast(nyckel, kvarvarande.text === det.text ? null : { ...kvarvarande, lage: 'skrivs' });
      else byt({});
      return true;
    }
    const hande = handelsen(svar);
    if (hande.slag !== 'passar_inte' && kvar?.klipp === nyckel) kvar = null;
    if (det && kvarvarande && hande.slag === 'fel') {
      bytUtkast(nyckel, { ...kvarvarande, lage: hande.fel === 'krock' ? 'krock' : svar.tappat ? 'oklart' : kvarvarande.lage });
    }
    byt({ sist: { klipp: nyckel, hande } });
    return harSvar(hande);
  };

  /** Det som texten började på. */
  const grunder = new Map<string, Mal>();
  const textensRad = (nyckel: string, grund: Mal, det: Utkast): Rad => {
    const revision = fram(nyckel, det.revision);
    const egen = kand.get(nyckel);
    return egen?.revision === revision ? egen : { ...radenUr(grund), revision };
  };
  const sparaText = async (nyckel: string): Promise<boolean> => {
    const det = lage.utkast.get(nyckel);
    const grund = grunder.get(nyckel);
    if (!det || !grund || det.lage === 'krock' || skickas.get(nyckel) === det.text) return false;
    skickas.set(nyckel, det.text);
    try {
      return await andra(grund, textensRad(nyckel, grund, det), { beskrivning: det.text }, det);
    } finally {
      skickas.delete(nyckel);
    }
  };
  /** Fälten som är lämnade och väntar på sin tur. Lämnas samma text igen är det samma försök. */
  const lamnade = new Map<string, { readonly text: string; readonly lofte: Promise<boolean> }>();
  const lamna = (nyckel: string): Promise<boolean> => {
    const text = lage.utkast.get(nyckel)?.text;
    if (text === undefined) return Promise.resolve(false);
    const redan = lamnade.get(nyckel);
    if (redan?.text === text) return redan.lofte;
    const lofte = iKo(() => sparaText(nyckel)).finally(() => {
      if (lamnade.get(nyckel)?.lofte === lofte) lamnade.delete(nyckel);
    });
    lamnade.set(nyckel, { text, lofte });
    return lofte;
  };

  /** Ett val på ett kort eller en variant, i kön. Det är obesvarat tills `gor` är klar. */
  const medValet = async (mal: Mal, andring: Falt, gor: () => Promise<boolean>): Promise<boolean> => {
    const nyckel = malnyckeln(mal);
    obesvarade.set(nyckel, { mal, val: [...(obesvarade.get(nyckel)?.val ?? []), andring] });
    try {
      return await iKo(gor);
    } finally {
      const resten = obesvarade.get(nyckel)!.val.filter((en) => en !== andring);
      if (resten.length > 0) obesvarade.set(nyckel, { mal, val: resten });
      else obesvarade.delete(nyckel);
    }
  };

  /** Det som en stängd sida lämnade och som inte är skickat igen. En text syns i sitt fält direkt. En krock väntar på ett val. */
  const oskickat = osparat.filter(({ krock }) => !krock);
  for (const { mal, andring: { beskrivning }, krock } of osparat) {
    if (beskrivning === undefined) continue;
    grunder.set(malnyckeln(mal), mal);
    bytUtkast(malnyckeln(mal), { text: beskrivning ?? '', revision: mal.revision, lage: krock ? 'krock' : 'oklart' });
  }
  /** Allt som servern inte har svarat om, ett kort eller en variant i taget. */
  const samlaOsparat = (): readonly Osparat[] =>
    [...new Set([...oskickat.map(({ mal }) => malnyckeln(mal)), ...obesvarade.keys(), ...lage.utkast.keys()])].flatMap((nyckel) => {
      const [det, grund, valda] = [lage.utkast.get(nyckel), grunder.get(nyckel), obesvarade.get(nyckel)];
      const valen: Falt = Object.assign({}, ...(valda?.val ?? [])) as Falt;
      const texten: Falt = det ? { beskrivning: putsa(det.text) } : {};
      const redan = oskickat.find(({ mal }) => malnyckeln(mal) === nyckel);
      if (redan) return [{ ...redan, andring: { ...redan.andring, ...valen, ...texten } }];

      const skickad = paVag.get(nyckel) ?? null;
      const posten = (mal: Mal, rad: Rad, alla: Falt): readonly Osparat[] => {
        const andring = skickad || det?.lage === 'oklart' ? alla : skillnaden(rad, alla);
        // Som i `andra`: ett klipp som har blivit något annat görs aldrig till variant igen.
        if (Object.keys(andring).length === 0 || (arKlipp(mal) && rad.val !== 'variant')) return [];
        return [{ mal: malMed(mal, rad), andring, skickad, krock: det?.lage === 'krock' && alla.beskrivning !== undefined }];
      };
      const textrad = det && grund && textensRad(nyckel, grund, det);
      const valrad = valda && nyast(valda.mal);
      if (textrad && valrad && det.lage !== 'krock' && textrad.revision === valrad.revision) return posten(grund, textrad, { ...valen, ...texten });
      return [...(valrad ? posten(valda.mal, valrad, valen) : []), ...(textrad ? posten(grund, textrad, texten) : [])];
    });

  const forst = new Set<() => void>();

  /** Den senaste flytten vars svar tappades, som den skickades. */
  let tappadFlytt: string | null = null;
  /** Fälten som en variant hade när den blev något annat, tills någon annan ändrar raden. Servern behåller inte alla. */
  const forraFalten = new Map<string, { readonly revision: number; readonly falt: Valfalt }>();
  const valj = async (rad: Klipprad, val: Klippval, mer: { readonly visatForval?: Visatforval | null } = {}): Promise<boolean> => {
    if (rad.valt && rad.val === val) return false;
    const klipp = klippnyckeln(rad);
    return ettForsok(klipp, async () => {
      const revision = fram(klipp, rad.revision);
      const forra = forraFalten.get(klipp);
      const falt = val === 'forval' ? SOM_KORTET : val === 'variant' && forra?.revision === revision ? forra.falt : {};
      const svar = await spara({ slag: 'val', dealerId, klipp: rad.klipp, val, revision, ...falt, ...mer });
      if (svar.ok) {
        const [{ fore, efter }] = svar.data.andrade as readonly [Andrad<Valrad>];
        const hade = fore?.val === 'variant' ? valfalten(fore) : forra?.revision === revision ? forra.falt : null;
        if (hade && efter.val !== 'variant' && garAttSkicka(hade.stamning)) forraFalten.set(klipp, { revision: efter.revision, falt: hade });
        else forraFalten.delete(klipp);
        if (svar.data.utfall === 'sparat') {
          const begaran = tillbaka(dealerId, svar.data.andrade, rad);
          kvar = begaran && { klipp, begaran };
        }
        return null;
      }
      // Passar klippet inte är inget ändrat, och det förra valet går fortfarande att ångra.
      if (svar.kod !== 'passar_inte') kvar = null;
      return handelsen(svar);
    });
  };

  return {
    lage: (): Forsokslage => lage,
    lyssna: (vid: () => void): (() => void) => {
      lyssnare.add(vid);
      return () => lyssnare.delete(vid);
    },
    /** `pa` är kortets klipp som skärmen visar dem. Med dem följer förvalet med ett nytt Förval, så att ett nyare aldrig skrivs över. */
    valj: (rad: Klipprad, val: Klippval, pa?: readonly Klipprad[]): Promise<boolean> =>
      valj(rad, val, pa && val === 'forval' ? { visatForval: visatForval(pa, rad) } : {}),
    /**
     * Lägger klippet på ett annat kort, med valet som det får där. `visat` är förvalet som skärmen visade på det kortet. Ett tappat
     * svar glöms inte: samma flytt igen kan redan ha gått fram, och då går den ändå att ångra när bara klippets egen rad ändrades.
     */
    flytta: async (rad: Klipprad, kort: Klippkort, val: Klippval, visat: Visatforval | null): Promise<boolean> => {
      const klipp = klippnyckeln(rad);
      return ettForsok(klipp, async () => {
        const revision = fram(klipp, rad.revision);
        const begaran: Begaran = { slag: 'flytt', dealerId, klipp: rad.klipp, kort, val, revision, visatForval: visat, ...(val === 'forval' && SOM_KORTET) };
        const marke = JSON.stringify(begaran);
        const igen = tappadFlytt === marke;
        const svar = await spara(begaran, { igen });
        tappadFlytt = !svar.ok && svar.tappat ? marke : null;
        if (!svar.ok) {
          // Passar klippet inte är inget ändrat, och det förra valet går fortfarande att ångra.
          if (svar.kod !== 'passar_inte') kvar = null;
          return handelsen(svar);
        }
        forraFalten.delete(klipp);
        const { utfall, andrade } = svar.data;
        if (utfall === 'sparat') {
          const tillbakaIgen = tillbaka(dealerId, andrade, rad, true);
          kvar = tillbakaIgen && { klipp, begaran: tillbakaIgen };
        } else if (igen && andrade[0]!.efter.revision === (revision ?? 0) + 1) {
          // Den egna flytten gick fram fast svaret tappades. Raden före den är den på skärmen, om den inte bar fält som skärmen saknar.
          const ensam = val !== 'forval' || visat === null;
          const falt = rad.revision === null ? TOMT_KLIPP : rad.variant;
          kvar = ensam && falt && garAttSkicka(falt.stamning)
            ? { klipp, begaran: { slag: 'aterstall', dealerId, rader: [{ klipp: rad.klipp, revision: andrade[0]!.efter.revision, kort: rad.kort, val: rad.val, ...valfalten(falt) }] } }
            : null;
        }
        return { slag: 'flyttat' };
      });
    },
    /** Klippet släpptes på ett kort där det inte passar. Inget skickas, och raden säger varför. `pa` är kortets namn. */
    sagPassarInte: (rad: Klipprad, besked: readonly Besked[], pa: string): void => {
      if (lage.pagar === null) byt({ sist: { klipp: klippnyckeln(rad), hande: { slag: 'passar_inte', besked, pa } } });
    },
    /**
     * Godkänn eller Underkänn. Ett filmklipp granskas för sig och får sitt val efteråt. En dockas rörelse har ingen egen granskning:
     * godkänd blir den förval på ett kort utan förval och annars variant, och underkänd blir den bortvald. `pa` är kortets klipp.
     * Har kortet fått ett förval sedan det visades är det en krock: Godkänn byter aldrig förval.
     */
    granska: async (rad: Klipprad, svar: Granskningsbegaran['svar'], pa: readonly Klipprad[]): Promise<boolean> => {
      const { klipp, granskning: sag } = rad;
      if (klipp.slag === 'rorelse') {
        if (svar === 'underkand') return valj(rad, 'bortvald');
        return pa.some((en) => en.val === 'forval') ? valj(rad, 'variant') : valj(rad, 'forval', UTAN_FORVAL);
      }
      if (sag === svar) return false;
      return ettForsok(klippnyckeln(rad), async () => {
        const fraga: Granskningsbegaran = { dealerId, sag, svar };
        const gick = await posta(
          `/api/klipp/${encodeURIComponent(klipp.id)}/granska`, fraga, (ra) => (arObjekt(ra) && ra.granskning === svar ? true : null), { tid: TID, hamta },
        );
        // Ångra gäller bara det senaste. En granskning ändras med den andra knappen: Underkänn på ett godkänt klipp ligger under Mer.
        kvar = null;
        return gick.ok ? null : handelsen(gick);
      });
    },
    /**
     * Tar tillbaka det senaste, en gång och i en begäran: alla rader blir som förut, eller ingen. Ett tappat svar får prövas igen:
     * det som redan är tillbaka ändras inte av samma begäran, och då är `oforandrat` ångrat. Annars har någon annan redan gjort raderna
     * som förut, och det är en krock.
     *
     * Trycket gäller det som stod på knappen. Hann en text sparas på samma klipp eller kort medan trycket väntade tas inget tillbaka,
     * för då hade den nya texten försvunnit.
     */
    angra: async (): Promise<boolean> => {
      const val = kvar;
      if (!val) return false;
      return ettForsok(val.klipp, async () => {
        if (kvar !== val && (kvar === null || kvar.klipp === val.klipp)) return false;
        const resten = (): typeof kvar => (kvar === val ? null : kvar);
        const kom = await spara(val.begaran);
        const svar = kom.ok && kom.data.utfall === 'oforandrat' && !val.tappat ? INAKTUELL : kom;
        if (!svar.ok) {
          kvar = svar.tappat ? { ...val, tappat: true } : resten();
          return handelsen(svar);
        }
        kvar = resten();
        return { slag: 'angrat' };
      });
    },

    /** Varje tangent. Texten läggs undan på sitt kort eller sin variant, och inget skickas. */
    skriv: (mal: Mal, text: string): void => {
      const nyckel = malnyckeln(mal);
      const redan = lage.utkast.get(nyckel);
      vantar.delete(nyckel);
      if (!redan) grunder.set(nyckel, mal);
      bytUtkast(nyckel, redan ? { ...redan, text } : { text, revision: nyast(mal).revision, lage: 'skrivs' });
    },
    /** Fältet lämnas, och texten sparas. Oförändrad skickar inget. */
    lamna,
    /** `gor` körs när hela sidan stängs, före `stangs`: för ett fält som håller sitt skrivna själv. Svaret tar bort den. */
    foreStangning: (gor: () => void): (() => void) => {
      forst.add(gor);
      return () => void forst.delete(gor);
    },
    /** Varje utkast, när rutan stängs. */
    lamnaAlla: (): void => {
      for (const nyckel of lage.utkast.keys()) void lamna(nyckel);
    },
    /**
     * Hela sidan stängs, och då finns ingen tid att vänta på kön. Allt på ett kort går i en begäran. Den kan komma fram eller inte,
     * så svaret är det som nästa sida ska skicka igen med `ateruppta`.
     */
    stangs: (): readonly Osparat[] => {
      for (const gor of forst) gor();
      const allt = samlaOsparat();
      for (const { mal, andring, krock } of allt) {
        const rad = radenUr(mal);
        if (!krock && garAttSkicka({ ...rad.falt, ...andring }.stamning)) void spara(begaranFor(mal, rad, andring), { overlever: true });
      }
      return allt;
    },
    /** Skickar det som en stängd sida lämnade, en gång. */
    ateruppta: async (): Promise<boolean> => {
      if (oskickat.length === 0) return false;
      return iKo(async () => {
        let gick = false;
        for (let post = oskickat[0]; post; post = oskickat[0]) {
          const { mal, andring } = post;
          const det = andring.beskrivning === undefined ? undefined : lage.utkast.get(malnyckeln(mal));
          gick = (await andra(mal, radenUr(mal), andring, det ? { ...det, text: andring.beskrivning ?? '' } : null, post)) || gick;
          oskickat.shift();
        }
        return gick;
      });
    },
    /** Ett val på ett kort: stämningen eller `lugn`. Hela direktivet skickas, med det senast kända i de andra fälten. */
    andraKort: (kort: Kortdirektiv, andring: Partial<Kortfalt>): Promise<boolean> =>
      medValet(kort, andring, async () => {
        const nyckel = kortnyckeln(kort.kort);
        const gick = await andra(kort, nyast(kort), andring, null);
        if (!vantar.has(nyckel) || !garAttSkicka(nyast(kort).falt.stamning)) return gick;
        vantar.delete(nyckel);
        return sparaText(nyckel);
      }),
    /** Ett val på en variant. Bara de ändrade fälten skickas. */
    andraVariant: (rad: Klipprad, andring: Partial<Valfalt>): Promise<boolean> => medValet(rad, andring, () => andra(rad, nyast(rad), andring, null)),
    /** Efter en krock. `mal` är raden som sidan visar nu: min text skickas ovanpå den, eller så gäller den sparade. */
    losKrock: (mal: Mal, val: 'min' | 'sparad'): Promise<boolean> => {
      const nyckel = malnyckeln(mal);
      const det = lage.utkast.get(nyckel);
      if (det?.lage !== 'krock') return Promise.resolve(false);
      if (lage.sist?.klipp === nyckel) byt({ sist: null });
      if (val === 'sparad') {
        bytUtkast(nyckel, null);
        return Promise.resolve(false);
      }
      grunder.set(nyckel, mal);
      bytUtkast(nyckel, { ...det, revision: nyast(mal).revision, lage: 'skrivs' });
      return lamna(nyckel);
    },
    /** Kortet som det är sparat, också innan sidan är omläst. */
    kortetNu: (kort: Kortdirektiv): Kortdirektiv => {
      const { revision, falt } = nyast(kort);
      return { ...kort, ...kortfalten({ ...TOMT_KORT, ...falt }), revision };
    },
    /** Variantens fält som de är sparade, också innan sidan är omläst. Null när klippet inte är variant. */
    variantenNu: (rad: Klipprad): Valfalt | null => (rad.variant ? valfalten({ ...TOMT_KLIPP, ...nyast(rad).falt }) : null),
  };
}

const iFliken = new Map<string, Klippforsok>();
const platsen = (dealerId: string): string => `klippforsok:${dealerId}`;
/** Webbläsaren kan neka lagring. Då är det som inte hann fram borta med sidan. */
function laggUndan(dealerId: string, osparat: readonly Osparat[]): void {
  try {
    if (osparat.length === 0) sessionStorage.removeItem(platsen(dealerId));
    else sessionStorage.setItem(platsen(dealerId), JSON.stringify(osparat));
  } catch {}
}
/** Det som förra sidan lade undan. Från och med nu har försöket det. */
function taFram(dealerId: string): readonly Osparat[] {
  try {
    const text = sessionStorage.getItem(platsen(dealerId));
    laggUndan(dealerId, []);
    return text === null ? [] : (JSON.parse(text) as readonly Osparat[]);
  } catch {
    return [];
  }
}
/** Sidan stängs eller laddas om: skicka allt som inte är sparat, för varje dealer som har varit öppen, och lägg undan det. */
const stangFliken = (): void => {
  for (const [dealerId, forsok] of iFliken) laggUndan(dealerId, forsok.stangs());
};
/** Med bakåtknappen kan sidan komma tillbaka som den var, och då har försöken allt kvar. */
const oppnaFliken = ({ persisted }: PageTransitionEvent): void => {
  if (persisted) for (const dealerId of iFliken.keys()) laggUndan(dealerId, []);
};
/**
 * Ett försök per dealer i fliken, så att Ångra och spärren mot ett andra tryck gäller också när en annan ruta öppnas eller steget
 * byts. Servern har ingen flik: där får varje ritning ett eget.
 */
export function klippforsokFor(dealerId: string): Klippforsok {
  if (typeof window === 'undefined') return skapaKlippforsok(dealerId);
  const redan = iFliken.get(dealerId);
  if (redan) return redan;
  if (iFliken.size === 0) {
    window.addEventListener('pagehide', stangFliken);
    window.addEventListener('pageshow', oppnaFliken);
  }
  const nytt = skapaKlippforsok(dealerId, { osparat: taFram(dealerId) });
  iFliken.set(dealerId, nytt);
  return nytt;
}

function felet({ kod, tappat }: Extract<Postsvar<unknown>, { ok: false }>): Valfel {
  if (kod === null) return 'utan_svar';
  if (tappat) return 'oklart';
  return Object.hasOwn(FEL_FOR_KOD, kod) ? FEL_FOR_KOD[kod]! : 'gick_inte';
}

/** Varje rad som servern ändrade. Ett val lämnar också raderna hela, till Ångra. */
type Svaret = {
  readonly utfall: 'sparat' | 'oforandrat'; readonly andrade: readonly Andrad<Valrad>[];
  readonly rader: readonly { readonly nyckel: string; readonly fore: number | null; readonly efter: Rad & { readonly revision: number } }[];
};
const arUtfall = (ra: unknown): ra is 'sparat' | 'oforandrat' => ra === 'sparat' || ra === 'oforandrat';
const arRad = (ra: unknown): boolean => arObjekt(ra) && arObjekt(ra.klipp) && typeof ra.val === 'string' && Number.isSafeInteger(ra.revision);
/** Bara ett svar med raderna är ett ja. Allt annat räknas som tappat. */
function lasValsvar(ra: unknown): Svaret | null {
  if (!arObjekt(ra) || !arUtfall(ra.utfall) || !Array.isArray(ra.andrade) || ra.andrade.length === 0) return null;
  if (!ra.andrade.every((en) => arObjekt(en) && (en.fore === null || arRad(en.fore)) && arRad(en.efter))) return null;
  const andrade = ra.andrade as readonly Andrad<Valrad>[];
  return {
    utfall: ra.utfall, andrade,
    rader: andrade.map(({ fore, efter }) => ({
      nyckel: klippnyckeln(efter), fore: fore?.revision ?? null, efter: { revision: efter.revision, val: efter.val, falt: valfalten(efter) },
    })),
  };
}
const arKortrad = (ra: unknown): boolean => arObjekt(ra) && arObjekt(ra.kort) && arObjekt(ra.kort.mal) && Number.isSafeInteger(ra.revision);
/** Svaret på ett direktiv bär en enda rad, i `andrad`. */
function lasDirektivsvar(ra: unknown): Svaret | null {
  if (!arObjekt(ra) || !arUtfall(ra.utfall) || !arObjekt(ra.andrad)) return null;
  if (!(ra.andrad.fore === null || arKortrad(ra.andrad.fore)) || !arKortrad(ra.andrad.efter)) return null;
  const { fore, efter } = ra.andrad as unknown as Andrad<Kortrad>;
  return {
    utfall: ra.utfall, andrade: [],
    rader: [{ nyckel: kortnyckeln(efter.kort), fore: fore?.revision ?? null, efter: { revision: efter.revision, val: null, falt: kortfalten(efter) } }],
  };
}
