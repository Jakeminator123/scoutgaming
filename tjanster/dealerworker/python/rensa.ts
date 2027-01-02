// Tar bort kommentarer och dokumenttexter ur Pythonkod. Allt annat står kvar tecken för tecken, så koden gör samma sak.
//
// Källans kommentarer bär namn och vägar som inte får följa med. En fri text som är en hel sats för sig, som en
// dokumenttext, gör inget när koden körs. Blir ett block tomt utan den skrivs `pass` i stället.

type Del = { readonly slag: 'text' | 'kommentar'; readonly fran: number; readonly till: number };

/** Koden går inte att läsa. Felet säger raden. */
export class Lasfel extends Error {}

const radnummer = (text: string, plats: number): number => text.slice(0, plats).split('\n').length;
const TEXTSTART = /(?:[rbuft]|br|rb|fr|rf|tr|rt)?("""|'''|"|')/iy;

/** Var en text börjar på platsen: dess bokstäver före citattecknet och citattecknet, annars null. */
function textenSomBorjar(text: string, plats: number): { bokstaver: string; citat: string } | null {
  // Bokstäverna hör till ett namn när de föregås av ett tecken som kan stå i ett namn.
  if (plats > 0 && /[\p{L}\p{N}_]/u.test(text[plats - 1]!) && !/["']/.test(text[plats]!)) return null;
  TEXTSTART.lastIndex = plats;
  const traff = TEXTSTART.exec(text);
  return traff && { bokstaver: traff[0].slice(0, -traff[1]!.length).toLowerCase(), citat: traff[1]! };
}

/** Slutet på texten som börjar på platsen. */
function efterTexten(text: string, plats: number, { bokstaver, citat }: { bokstaver: string; citat: string }): number {
  const medUttryck = /[ft]/.test(bokstaver);
  let i = plats + bokstaver.length + citat.length;
  while (i < text.length) {
    if (text.startsWith(citat, i)) return i + citat.length;
    if (text[i] === '\n' && citat.length === 1) break;
    if (text[i] === '\\') i += 2;
    else if (medUttryck && (text.startsWith('{{', i) || text.startsWith('}}', i))) i += 2;
    else if (medUttryck && text[i] === '{') i = efterUttrycket(text, i);
    else i++;
  }
  throw new Lasfel(`Rad ${radnummer(text, plats)}: texten slutar aldrig.`);
}

/** Slutet på {…} i en f-text. Uttrycket kan ha egna texter med samma citattecken, och formen efter : egna uttryck. */
function efterUttrycket(text: string, plats: number): number {
  let djup = 0;
  let i = plats + 1;
  while (i < text.length) {
    const inre = textenSomBorjar(text, i);
    if (inre) {
      i = efterTexten(text, i, inre);
      continue;
    }
    const tecken = text[i]!;
    if (tecken === '#') throw new Lasfel(`Rad ${radnummer(text, i)}: en kommentar inne i en f-text läses inte.`);
    if (tecken === '}' && djup === 0) return i + 1;
    if (tecken === ':' && djup === 0) {
      for (i++; i < text.length && text[i] !== '}'; ) i = text[i] === '{' ? efterUttrycket(text, i) : i + 1;
      return i + 1;
    }
    if ('([{'.includes(tecken)) djup++;
    if (')]}'.includes(tecken)) djup--;
    i++;
  }
  throw new Lasfel(`Rad ${radnummer(text, plats)}: uttrycket i f-texten slutar aldrig.`);
}

/** Texterna och kommentarerna i ordning, och platserna där en ny sats börjar efter ett radbyte. */
function dela(text: string): { delar: Del[]; satser: Set<number> } {
  const delar: Del[] = [];
  const satser = new Set<number>([0]);
  let djup = 0;
  let i = 0;
  while (i < text.length) {
    const start = textenSomBorjar(text, i);
    if (start) {
      const till = efterTexten(text, i, start);
      delar.push({ slag: 'text', fran: i, till });
      i = till;
      continue;
    }
    const tecken = text[i]!;
    if (tecken === '#') {
      const slut = text.indexOf('\n', i);
      const till = slut < 0 ? text.length : slut;
      delar.push({ slag: 'kommentar', fran: i, till });
      i = till;
      continue;
    }
    if ('([{'.includes(tecken)) djup++;
    if (')]}'.includes(tecken)) djup--;
    if (djup < 0) throw new Lasfel(`Rad ${radnummer(text, i)}: en parentes stängs utan att vara öppen.`);
    // Efter \ fortsätter samma sats på nästa rad.
    if (tecken === '\n' && djup === 0 && text[i - 1] !== '\\') satser.add(i + 1);
    i++;
  }
  if (djup !== 0) throw new Lasfel('En parentes stängs aldrig.');
  return { delar, satser };
}

/** Koden utan kommentarer och utan texter som är en hel sats. */
export function rensa(kod: string): string {
  const text = kod.replaceAll('\r\n', '\n');
  const { delar, satser } = dela(text);
  const kommentarer = new Map(delar.filter(({ slag }) => slag === 'kommentar').map((del) => [del.fran, del]));
  const radstart = (plats: number): number => text.lastIndexOf('\n', plats - 1) + 1;
  const radslut = (plats: number): number => {
    const slut = text.indexOf('\n', plats);
    return slut < 0 ? text.length : slut;
  };
  const indrag = (plats: number): number => plats - radstart(plats);
  const tomt = (fran: number, till: number): boolean => /^[ \t\f]*$/.test(text.slice(fran, till));
  /** Efter platsen kommer inget mer på raden än en kommentar. */
  const sistPaRaden = (plats: number): boolean => {
    const rest = plats + /^[ \t\f]*/.exec(text.slice(plats, radslut(plats)))![0].length;
    return rest === radslut(plats) || kommentarer.has(rest);
  };
  const fria = delar.filter(({ slag, fran, till }) => slag === 'text' && satser.has(radstart(fran)) && tomt(radstart(fran), fran) && sistPaRaden(till));

  /** Nästa rad med kod efter platsen, eller null vid filens slut. */
  const nastaKod = (plats: number): number | null => {
    for (let i = plats; i < text.length; i++) {
      const fri = fria.find(({ fran }) => fran === i);
      const hopp = fri ?? kommentarer.get(i);
      if (hopp) i = hopp.till - 1;
      else if (!/\s/.test(text[i]!)) return i;
    }
    return null;
  };
  /** Sista tecknet kod före platsen. */
  const forraKod = (plats: number): string | undefined => {
    let fran = plats;
    for (;;) {
      const ny = text.slice(0, fran).trimEnd().length;
      const del = [...fria, ...kommentarer.values()].find(({ till }) => till === ny);
      if (!del) return text[ny - 1];
      fran = del.fran;
    }
  };

  const andringar = delar.flatMap((del): { fran: number; till: number; text: string }[] => {
    const { slag, fran, till } = del;
    if (slag === 'text' && !fria.includes(del)) return [];
    if (slag === 'text' && forraKod(fran) === ':') {
      const nasta = nastaKod(till);
      if (nasta === null || indrag(nasta) < indrag(fran)) return [{ fran, till, text: 'pass' }];
    }
    // En egen rad försvinner helt. Efter kod försvinner också mellanslagen före.
    const forst = tomt(radstart(fran), fran);
    return [{
      fran: forst ? radstart(fran) : text.slice(0, fran).trimEnd().length,
      till: forst && till === radslut(till) ? Math.min(till + 1, text.length) : till,
      text: '',
    }];
  });

  let [ut, plats] = ['', 0];
  for (const { fran, till, text: ny } of andringar) {
    ut += text.slice(plats, Math.max(plats, fran)) + ny;
    plats = Math.max(plats, till);
  }
  // Mellanslag sist på en rad blir kvar där en kommentar stod efter en fri text. De syns inte i koden.
  return `${(ut + text.slice(plats)).trim()}\n`;
}

/** Texterna i koden, som de står. */
export function texterna(kod: string): string[] {
  return dela(kod).delar.filter(({ slag }) => slag === 'text').map(({ fran, till }) => kod.slice(fran, till));
}

/** Koden med varje text och kommentar utbytt mot mellanslag, så att det som är kvar är namn och tecken på sina platser. */
export function baraKod(kod: string): string {
  return dela(kod).delar.reduceRight((ut, { fran, till }) => ut.slice(0, fran) + ut.slice(fran, till).replace(/[^\n]/g, ' ') + ut.slice(till), kod);
}
