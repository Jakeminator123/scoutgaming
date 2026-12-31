// Vem som får läsa vem: node verktyg/granser.ts
// Regel 1-4 och 7-9 i avsnittet Gränser i målbilden, prövade mot granser.json. Mapparnas form prövas i form.ts.
//
// I granser.json har en rad i "mappar" tre möjliga fält. En stjärna står för ett helt namn, och samma stjärna
// i laser, far_lasa och laser_aldrig får samma namn som till vänster.
//   laser         läser syskonet; paketets package.json måste ha det som beroende
//   far_lasa      får läsa syskonet
//   laser_aldrig  går före allt annat; gäller det mappen själv importerar, också typer, och paketets beroenden
// En rad i "nar_aldrig" säger vad koden i en mapp aldrig når, inte ens genom en annan fil. Importer av bara typer räknas inte.
import { readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { join, posix, resolve } from 'node:path';
import { repotsFiler } from './repo.ts';

type Rad = { laser?: string[]; far_lasa?: string[]; laser_aldrig?: string[] };
export type Installning = {
  lager: string[];
  mappar: Record<string, Rad>;
  rena: string[];
  /** En fil som bara läses av mapparna till höger, av det egna paketet och av prov. Den får saknas än så länge. */
  dorrar: Record<string, string[]>;
  utan_egen_slump: string[];
  aldrig_i_webblasaren: string[];
  /** Per mapp: det som mappens kod aldrig når, inte ens genom en annan fil. */
  nar_aldrig: Record<string, string[]>;
  spelservern_laser_aldrig: string[];
  scheman: string[];
  tabeller: Record<string, { agare: string; lasare: string[] }>;
  tabeller_fritt: string[];
  sql: string[];
};
export type Brott = { regel: number; fil: string; rad: number; text: string };

const SPELSERVERN = 'tjanster/spelserver';
const KOD = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const arProv = (sokvag: string): boolean =>
  /^(?:prov|[^/]+\/[^/]+\/prov|spel\/[^/]+\/klient\/prov)\//.test(sokvag) || /\.test\.[cm]?tsx?$/.test(sokvag);

// ---------------------------------------------------------------------------------------------------------------
// Importläsaren

const ORDTECKEN = /[\w$\u00aa-\uffff]/;
const FORE_UTTRYCK = new Set('return typeof instanceof in of new delete void throw case do else yield await'.split(' '));

type Last = {
  /** Källan utan kommentarer. */
  kod: string;
  /** Källan utan kommentarer och utan innehållet i strängar, mallar och reguljära uttryck. */
  mask: string;
  /** Innehållet i varje sträng och mall. Det som sätts in i en mall är blankat: `a ${ } b`. */
  strangar: { index: number; text: string }[];
  /** En mall eller kommentar som aldrig tar slut: resten av filen är inte läst. */
  trasig: boolean;
};

/** En liten läsare för TypeScript. Alla positioner och radbrytningar behålls. */
function lasKod(kalla: string): Last {
  const n = kalla.length;
  const kod = kalla.split('');
  const mask = kalla.split('');
  const strangar: Last['strangar'] = [];
  let trasig = false;
  let efterVarde = false;
  const blanka = (fran: number, till: number, kommentar = false): void => {
    for (let k = fran; k < Math.min(till, n); k++) {
      if (kalla[k] === '\n') continue;
      mask[k] = ' ';
      if (kommentar) kod[k] = ' ';
    }
  };
  function strang(i: number, citat: string): number {
    let j = i + 1;
    while (j < n && kalla[j] !== citat && kalla[j] !== '\n') j += kalla[j] === '\\' ? 2 : 1;
    blanka(i + 1, j);
    strangar.push({ index: i + 1, text: kalla.slice(i + 1, j) });
    return j + 1;
  }
  function mall(i: number): number {
    let j = i + 1;
    let fran = j;
    let text = '';
    while (j < n && kalla[j] !== '`') {
      if (kalla[j] === '\\') j += 2;
      else if (kalla[j] === '$' && kalla[j + 1] === '{') {
        blanka(fran, j);
        efterVarde = false;
        const slut = uttryck(j + 2, true);
        text += `${kalla.slice(fran, j)}\${${kalla.slice(j + 2, slut - 1).replace(/[^\n]/g, ' ')}}`;
        j = slut;
        fran = j;
      } else j++;
    }
    if (j >= n) trasig = true;
    blanka(fran, j);
    strangar.push({ index: i + 1, text: text + kalla.slice(fran, j) });
    return j + 1;
  }
  function regex(i: number): number {
    let j = i + 1;
    let iKlass = false;
    while (j < n && kalla[j] !== '\n' && (kalla[j] !== '/' || iKlass)) {
      if (kalla[j] === '\\') j++;
      else if (kalla[j] === '[') iKlass = true;
      else if (kalla[j] === ']') iKlass = false;
      j++;
    }
    blanka(i + 1, j);
    j++;
    while (j < n && /[a-z]/i.test(kalla[j]!)) j++;
    return j;
  }
  // Läser kod från i. Inne i en mall slutar den efter klammern som stänger.
  function uttryck(i: number, iMall: boolean): number {
    let djup = 0;
    while (i < n) {
      const tecken = kalla[i]!;
      const nasta = kalla[i + 1];
      if (tecken === '/' && (nasta === '/' || nasta === '*')) {
        const slut = nasta === '/' ? kalla.indexOf('\n', i) : kalla.indexOf('*/', i + 2);
        if (slut < 0 && nasta === '*') trasig = true;
        const till = slut < 0 ? n : nasta === '/' ? slut : slut + 2;
        blanka(i, till, true);
        i = till;
      } else if (tecken === '"' || tecken === "'") {
        i = strang(i, tecken);
        efterVarde = true;
      } else if (tecken === '`') {
        i = mall(i);
        efterVarde = true;
      } else if (tecken === '/') {
        // Efter ett värde är snedstrecket en division, i /> och </ stänger det en tagg, annars börjar ett reguljärt uttryck.
        const ensamt = efterVarde || nasta === '>' || kalla[i - 1] === '<';
        i = ensamt ? i + 1 : regex(i);
        efterVarde = !ensamt;
      } else if (ORDTECKEN.test(tecken)) {
        let j = i + 1;
        while (j < n && ORDTECKEN.test(kalla[j]!)) j++;
        efterVarde = kalla[i - 1] === '.' || !FORE_UTTRYCK.has(kalla.slice(i, j));
        i = j;
      } else if (/\s/.test(tecken)) i++;
      else {
        if (tecken === '{') djup++;
        else if (tecken === '}' && iMall && djup === 0) return i + 1;
        else if (tecken === '}') djup--;
        // Ett utropstecken efter ett värde är TypeScripts, om det inte är !=.
        if (tecken !== '!' || !efterVarde || nasta === '=') efterVarde = tecken === ')' || tecken === ']';
        i++;
      }
    }
    return i;
  }
  const start = kalla.startsWith('#!') ? (kalla.indexOf('\n') + 1 || n) : 0;
  blanka(0, start, true);
  uttryck(start, false);
  return { kod: kod.join(''), mask: mask.join(''), strangar, trasig };
}

type Import = {
  index: number;
  /** null när sökvägen räknas ut i koden. */
  mal: string | null;
  /** Hämtad med new URL(..., import.meta.url). Målet kan då vara något annat än kod. */
  url?: true;
  /** Bara typer: raden finns inte kvar när koden körs. import { type X } räknas inte hit, för den raden blir kvar. */
  typ: boolean;
  dynamisk: boolean;
  /** Namnen inom klamrar, eller null när något annat importeras. */
  namn: string[] | null;
};

const NYCKELORD = /(?<![\w$.\u00aa-\uffff])(import|export)(?![\w$\u00aa-\uffff])/g;
const ID = String.raw`[\w$\u00aa-\uffff]+`;
const KLAUSUL = String.raw`(?:${ID}\s*,\s*)?(?:\*\s*as\s+${ID}|\{[^}]*\})|${ID}`;
const TYP = String.raw`(?:(type)(?![\w$\u00aa-\uffff])(?=\s*[\w$*{\u00aa-\uffff])\s*)?`;
const IMPORT_FRAN = new RegExp(String.raw`\s*${TYP}(?:(?:(?:defer|source)\s+)?(${KLAUSUL})\s*from\s*)?(['"])`, 'y');
const EXPORT_FRAN = new RegExp(String.raw`\s*${TYP}(\*\s*(?:as\s+(?:${ID}|"[^"]*"|'[^']*')\s*)?|\{[^}]*\})\s*from\s*(['"])`, 'y');
const DYNAMISK = /\s*\(\s*/y;
const NY_URL = /\bnew\s+URL\s*\(\s*/g;
const MOT_FILEN = /,\s*import\s*\.\s*meta\s*\.\s*url\b/y;

/** Alla statiska importer, alla export ... from, alla import() och filer som hämtas med new URL(..., import.meta.url). */
export function lasImporter(kalla: string): Last & { importer: Import[] } {
  const last = lasKod(kalla);
  const { kod, mask } = last;
  const importer: Import[] = [];
  const text = (citat: number): string | null => {
    const slut = mask.indexOf(mask[citat]!, citat + 1);
    const varde = kod.slice(citat + 1, slut);
    return slut < 0 || varde.includes('\\') ? null : varde;
  };
  for (const traff of mask.matchAll(NYCKELORD)) {
    const index = traff.index;
    const efter = index + traff[0].length;
    DYNAMISK.lastIndex = efter;
    const dynamisk = traff[1] === 'import' && DYNAMISK.exec(mask);
    if (dynamisk) {
      const citat = efter + dynamisk[0].length;
      const hel = /^(?:'[^']*'|"[^"]*")\s*[,)]/.test(mask.slice(citat));
      importer.push({ index, mal: hel ? text(citat) : null, typ: false, dynamisk: true, namn: null });
      continue;
    }
    const monster = traff[1] === 'import' ? IMPORT_FRAN : EXPORT_FRAN;
    monster.lastIndex = efter;
    const statisk = monster.exec(mask);
    if (!statisk) continue;
    const namn = /^\{([^}]*)\}$/.exec(statisk[2]?.trim() ?? '');
    importer.push({
      index,
      mal: text(efter + statisk[0].length - 1),
      typ: statisk[1] === 'type',
      dynamisk: false,
      namn: namn?.[1]?.split(',').map((del) => del.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]!).filter(Boolean) ?? null,
    });
  }
  // En Worker får sin fil så här. Next tar med den som om den vore importerad, också utan filslut, ur en mall eller när
  // sökvägen räknas ut (provat med next build).
  for (const { index, 0: { length } } of mask.matchAll(NY_URL)) {
    const fran = index + length;
    let till = fran;
    for (let djup = 0; till < mask.length && (djup > 0 || !/[,)]/.test(mask[till]!)); till++) {
      if (/[([{]/.test(mask[till]!)) djup++;
      else if (/[)\]}]/.test(mask[till]!)) djup--;
    }
    MOT_FILEN.lastIndex = till;
    if (!MOT_FILEN.test(mask)) continue;
    // Adressen när den är en enda sträng eller mall. `./${namn}.sql` räknas ut, men är säkert något annat än kod.
    const hel = last.strangar.find((s) => s.index === fran + 1 && s.text.length + 2 === mask.slice(fran, till).trimEnd().length)?.text;
    const raknas = hel === undefined || /\\|\$\{/.test(hel);
    if (raknas && /\.\w+$/.test(hel ?? '') && !KOD.test(hel!)) continue;
    const mal = raknas ? null : hel.replace(/[?#].*$/, '');
    importer.push({ index, mal: mal === null || /^(?:[./]|[a-z][a-z\d+.-]*:)/i.test(mal) ? mal : `./${mal}`, url: true, typ: false, dynamisk: true, namn: null });
  }
  return { ...last, importer };
}

// ---------------------------------------------------------------------------------------------------------------
// Sökvägar och paket

/**
 * Stjärnornas namn om sökvägen är det mönstret säger eller ligger under det, annars null.
 * Med over räcker det att sökvägen ligger ovanför: paketet spel/blackjack rymmer spel/blackjack/karna.
 */
function passar(monster: string, sokvag: string, over = false): string[] | null {
  const m = monster.split('/');
  const s = sokvag.split('/');
  if (!over && m.length > s.length) return null;
  const namn: string[] = [];
  for (let i = 0; i < Math.min(m.length, s.length); i++) {
    if (m[i] === '*') namn.push(s[i]!);
    else if (m[i] !== s[i] && !(m[i]!.endsWith('*') && s[i]!.startsWith(m[i]!.slice(0, -1)))) return null;
  }
  return namn;
}
const nagon = (monster: string[], sokvag: string, over = false): boolean => monster.some((m) => passar(m, sokvag, over) !== null);

type Beroende = { namn: string; rad: number; utveckling: boolean };
type Paket = { mapp: string; namn: string; exports: unknown; beroenden: Beroende[]; omvagar: { namn: string; rad: number }[] };

const BEROENDEN = ['dependencies', 'peerDependencies', 'optionalDependencies', 'devDependencies'];
const radFor = (text: string, index: number): number => text.slice(0, Math.max(index, 0)).split('\n').length;

function lasPaket(sokvag: string, text: string): Paket {
  const data = JSON.parse(text) as Record<string, unknown>;
  const beroenden = BEROENDEN.flatMap((falt) =>
    Object.keys((data[falt] as object | undefined) ?? {}).map((namn) => ({
      namn,
      rad: radFor(text, text.indexOf(`"${namn}"`, text.indexOf(`"${falt}"`))),
      utveckling: falt === 'devDependencies',
    })),
  );
  // En version har varken kolon eller snedstreck. file:, npm: och en adress kan ge ett paket ett annat namn än sitt eget.
  const omvagar: Paket['omvagar'] = [];
  const las = (varde: unknown, namn: string, falt: string): void => {
    if (typeof varde === 'object' && varde !== null) for (const [n, v] of Object.entries(varde)) las(v, n, falt);
    else if (/[:/\\]|^\.|^~$/.test(String(varde))) omvagar.push({ namn, rad: radFor(text, text.indexOf(`"${namn}"`, text.indexOf(`"${falt}"`))) });
  };
  for (const falt of [...BEROENDEN, 'overrides']) las(data[falt] ?? {}, falt, falt);
  return { mapp: posix.dirname(sokvag), namn: String(data.name ?? ''), exports: data.exports, beroenden, omvagar };
}

/** Filerna som paketets dörr leder till, för alla villkor i exports. */
function genomDorren(exports: unknown, del: string): string[] {
  const delar = typeof exports === 'object' && exports !== null && Object.keys(exports).some((nyckel) => nyckel.startsWith('.'));
  const karta = (delar ? exports : { '.': exports }) as Record<string, unknown>;
  const platt = (varde: unknown): string[] =>
    typeof varde === 'string' ? [varde] : typeof varde === 'object' && varde !== null ? Object.values(varde).flatMap(platt) : [];
  if (del in karta) return platt(karta[del]);
  const [basta] = Object.keys(karta)
    .filter((nyckel) => {
      const [fore = '', efter] = nyckel.split('*');
      return efter !== undefined && del.length > fore.length + efter.length && del.startsWith(fore) && del.endsWith(efter);
    })
    .sort((a, b) => b.indexOf('*') - a.indexOf('*'));
  if (!basta) return [];
  const [fore = '', efter = ''] = basta.split('*');
  return platt(karta[basta]).map((mal) => mal.replaceAll('*', del.slice(fore.length, del.length - efter.length)));
}

// ---------------------------------------------------------------------------------------------------------------
// Regel 3: det som gör att samma frö inte ger samma runda. Läses utan innehållet i strängar.

const GLOBAL = String.raw`(?<![\w$.])`;
const NYTT_NAMN = 'Math, Date, crypto och process får inte skickas vidare, delas upp eller få ett nytt namn';
// En lista över det tillåtna räcker inte för Date, som också är en typ: { d: Date } ser likadant ut som värde och som typ.
const ORENT: { monster: RegExp; vad: string }[] = [
  { monster: /\bDate\s*(?:\?\.|\.)\s*(?!UTC\b|parse\b)/, vad: 'Date.now läser klockan, och bara Date.UTC och Date.parse släpps in' },
  { monster: /\bDate\s*\[/, vad: 'Date[...] kan läsa klockan' },
  { monster: /\bnew\s+Date\b(?!\s*\(\s*(?!\.\.\.)[^\s)])/, vad: 'new Date utan argument läser klockan' },
  { monster: new RegExp(`${GLOBAL}(?<!\\bnew\\s+)Date\\s*\\(`), vad: 'Date() läser klockan' },
  { monster: new RegExp(`${GLOBAL}Intl\\b`), vad: 'Intl läser klockan och datorns språk' },
  { monster: new RegExp(`${GLOBAL}performance\\b`), vad: 'performance läser klockan' },
  { monster: new RegExp(`${GLOBAL}(?:setTimeout|setInterval|setImmediate)\\b`), vad: 'timern läser klockan' },
  { monster: /\bMath\s*(?:\?\.|\.)\s*random\b/, vad: 'Math.random är egen slump' },
  { monster: new RegExp(`${GLOBAL}crypto\\s*(?:\\?\\.|\\.|\\[)`), vad: 'crypto är egen slump' },
  { monster: new RegExp(`${GLOBAL}Math\\b(?!\\s*(?:\\?\\.|\\.)\\s*[\\w$])`), vad: NYTT_NAMN },
  { monster: /(?<!\btype\s+\w+\s*)=\s*(?:Date|crypto|process)\b(?!\s*(?:\?\.|[.([|&]))/, vad: NYTT_NAMN },
  { monster: /(?<=[([{]\s*)(?:Date|crypto|process)(?=\s*[,)\]}])|(?<=,\s*)(?:Date|crypto|process)(?=\s*[)}])|\bDate\s*(?:!|as\b)/, vad: NYTT_NAMN },
  { monster: new RegExp(`${GLOBAL}(?:fetch|WebSocket|EventSource|XMLHttpRequest)\\b`), vad: 'fetch och andra anslutningar når nätet' },
  { monster: new RegExp(`${GLOBAL}process\\s*(?:\\?\\.|\\.|\\[)|\\bimport\\s*\\.\\s*meta\\s*\\.\\s*env\\b`), vad: 'process och process.env läser miljön' },
  { monster: new RegExp(`${GLOBAL}globalThis\\b`), vad: 'globalThis når klockan, nätet och slumpen' },
  { monster: new RegExp(`${GLOBAL}(?:eval|Function)\\s*\\(`), vad: 'kod som skapas när den körs går inte att pröva' },
];

// Koden runt kärnan är inte ren, men den drar aldrig ett utfall själv. randomBytes och randomUUID ger engångstal och id
// och är tillåtna. Namnen söks också i strängar, så att crypto['randomInt'] fälls. Math är bara tillåtet med en utskriven medlem.
const EGEN_SLUMP = [/\bMath\s*(?:\?\.|\.)\s*random\b|\bMath\b(?!\s*(?:\?\.|\.)\s*[\w$])/g, /\b(?:randomInt|randomFill(?:Sync)?|getRandomValues)\b/g] as const;
// Det som gör en port förutsägbar. Bara grund/slump och prov får använda orden.
const FORUTSAGBAR = /\b(?:createRng|allowDeterministic)\b/g;
// Med ett annat namn på import.meta.url syns inte längre vilka filer new URL hämtar.
const LADDAR_MODUL = /(?<![\w$.])require\s*\(|\b(?:createRequire|getBuiltinModule)\b|(?<![=!<>])=\s*import\s*\.\s*meta\s*\.\s*url\b/g;

// ---------------------------------------------------------------------------------------------------------------
// Regel 4: SQL

const SQL = new RegExp(
  [
    String.raw`(?:^|[(;\n])\s*(?:select|SELECT)\b[\s\S]*?\b(?:from|FROM)\b`,
    String.raw`\b[Ss][Ee][Ll][Ee][Cc][Tt]\s+\*`,
    String.raw`^\s*(?:select|SELECT)\s+[\w."]+\s*\(`,
    String.raw`\b(?:insert\s+into|INSERT\s+INTO|delete\s+from|DELETE\s+FROM|merge\s+into|MERGE\s+INTO)\b`,
    String.raw`\b(?:update|UPDATE)\s+(?:[\w."]+|\$\{[^}]*\})\s+(?:(?:as\s+|AS\s+)?\w+\s+)?(?:set|SET)\b`,
    String.raw`\b(?:truncate|lock|(?:create|alter|drop)(?:\s+or\s+replace)?(?:\s+unique)?)\s+(?:table|index|trigger|function|view|type|schema|role|policy)\s+[\w."$]`,
    String.raw`\b(?:TRUNCATE|LOCK|(?:CREATE|ALTER|DROP)(?:\s+OR\s+REPLACE)?(?:\s+UNIQUE)?)\s+(?:TABLE|INDEX|TRIGGER|FUNCTION|VIEW|TYPE|SCHEMA|ROLE|POLICY)\s+[\w."$]`,
    String.raw`\b(?:copy|COPY)\s+[\w"]+\.[\w"]+\s*(?:\(|from\b|FROM\b|to\b|TO\b)`,
    String.raw`\b(?:(?:grant|revoke)\s+[\w, ]+\s+on|(?:GRANT|REVOKE)\s+[\w, ]+\s+ON)\s`,
  ].join('|'),
);
// Orden före ett tabellnamn. "is distinct from" och "for update" är inga tabellplatser.
const BARA = String.raw`\s+(?:if\s+(?:not\s+)?exists\s+|only\s+)*`;
const UPDATE = String.raw`(?<!\bfor\s+(?:no\s+key\s+)?)update`;
const LISTPLATS = String.raw`\b(?:(?<!\bdistinct\s+)from|using|table|truncate|lock)${BARA}`;
const TABELLPLATS = String.raw`(?:${LISTPLATS}|\b(?:join|into|${UPDATE}|references|copy)${BARA})`;
// Tabeller före ett komma, med eller utan alias: from play.players p, play.tables
const LISTA = String.raw`(?:${LISTPLATS}(?:[\w."]+(?:\s+(?:as\s+)?\w+)?\s*,\s*(?:only\s+)?)+)`;
const FORE_TABELL = new RegExp(String.raw`(?:${TABELLPLATS}|${LISTA})$`, 'i');
const FORE_SKRIVNING = new RegExp(
  String.raw`(?:\b(?:into|delete\s+from|${UPDATE}|truncate|lock|(?:truncate|lock|create|alter|drop)\s+table)${BARA}` +
    String.raw`|\b(?:truncate|lock|drop)\s(?:\s*(?:table|if\s+exists)\s)?[\w\s,."]*,\s*(?:only\s+)?` +
    String.raw`|\b(?:create(?:\s+or\s+replace)?|alter|drop)\s+(?:(?:unique|constraint)\s+)?(?:index|trigger|policy|rule)\b[^;(]*\bon\s+(?:only\s+)?)$`,
  'i',
);

/** Blankar kommentarerna i SQL. Tecken inne i citat är ingen kommentar. I TypeScript slutar en rad också med \n. */
const utanKommentarer = (sql: string, radslut: RegExp): string =>
  sql.replace(/'[^']*'|--[^\n]*|\/\*[^]*?\*\//g, (del) => {
    if (del.startsWith("'")) return del;
    const slut = del.startsWith('--') ? del.search(radslut) : -1;
    const kommentar = slut < 0 ? del : del.slice(0, slut);
    return kommentar.replace(/[^\n]/g, ' ') + del.slice(kommentar.length);
  });

/** Strängarna i Python. Kommentarer hoppas över. */
const pythonStrangar = (kalla: string): Last['strangar'] =>
  [...kalla.matchAll(/#[^\n]*|("""|''')([^]*?)\1|(["'])((?:\\.|(?!\3)[^\\\n])*)\3/g)].flatMap(({ index, 1: lang, 2: a, 4: b }) =>
    a === undefined && b === undefined ? [] : [{ index: index + (lang ? 3 : 1), text: a ?? b ?? '' }],
  );

/** Tabellerna i en text, och de ställen där ett tabellnamn saknar schema eller sätts ihop. */
function lasTabeller(text: string, scheman: string[], kanda: Set<string>, sql: boolean, sqlFil: boolean) {
  const svar: { index: number; tabell?: string; skriver?: boolean; fel?: string }[] = [];
  if (scheman.length === 0) return svar;
  const schema = `(?:${scheman.join('|')})`;
  for (const traff of text.matchAll(new RegExp(String.raw`(?<![\w.$/@-])"?(${schema})"?\s*\.\s*"?([a-z_]\w*)"?`, 'gi'))) {
    const tabell = `${traff[1]}.${traff[2]}`.toLowerCase();
    const fore = text.slice(Math.max(0, traff.index - 2000), traff.index);
    const efter = text.slice(traff.index + traff[0].length);
    const skriver = FORE_SKRIVNING.test(fore) || (/\bcopy\s+$/i.test(fore) && /^\s*(?:\([^)]*\)\s*)?from\b/i.test(efter));
    const funktion = /^\s*\(/.test(efter) && !skriver && !/\b(?:references|copy)\s+$/i.test(fore);
    if (kanda.has(tabell) || (sql && !funktion && (skriver || FORE_TABELL.test(fore)))) svar.push({ index: traff.index, tabell, skriver });
  }
  const ihopsatt = new RegExp(
    [
      String.raw`${TABELLPLATS}(?:"?${schema}"?\s*\.\s*)?"?(?:\$\{|$)`,
      String.raw`${TABELLPLATS}"?${schema}\b(?!"?\s*\.)`,
      String.raw`\b(?:from|join|into|${UPDATE})$`,
      String.raw`^"?${schema}"?\."?(?:\$\{[^}]*\}"?)?$`,
    ].join('|'),
    'gi',
  );
  for (const traff of text.matchAll(ihopsatt)) {
    if (sql || (sqlFil && /^"?\w+"?\./.test(traff[0]))) svar.push({ index: traff.index, fel: 'Tabellnamnet sätts ihop i koden. Skriv ut det med schema.' });
  }
  if (!sql) return svar;
  const utanSchema = new Set([...kanda].map((tabell) => tabell.split('.')[1]!));
  const prova = (index: number, namn: string): void => {
    const skriver = /\b(?:insert\s+into|merge\s+into|delete\s+from)\s+(?:only\s+)?$/i.test(text.slice(Math.max(0, index - 200), index));
    const tillfallig = new RegExp(String.raw`\b${namn}\s*(?:\([^)]*\)\s*)?as\s+(?:(?:not\s+)?materialized\s+)?\(`, 'i').test(text);
    if (!tillfallig && (skriver || utanSchema.has(namn))) svar.push({ index, fel: `Tabellen ${namn} saknar schema.` });
  };
  const EN_TABELL = /(?!(?:only|if|lateral|select)\s)"?([a-z_]\w*)"?(\s*\.\s*"?\w*"?)?(?!\w)(?:\s+(?:as\s+)?\w+)?(\s*,\s*(?:only\s+)?)?/iy;
  for (const traff of text.matchAll(new RegExp(TABELLPLATS, 'gi'))) {
    const lista = new RegExp(`^${LISTPLATS}`, 'i').test(traff[0]);
    EN_TABELL.lastIndex = traff.index + traff[0].length;
    for (let post = EN_TABELL.exec(text); post; post = lista && post[3] ? EN_TABELL.exec(text) : null) {
      if (!post[2]) prova(post.index, post[1]!.toLowerCase());
    }
  }
  return svar;
}

// ---------------------------------------------------------------------------------------------------------------
// Kontrollen

type Kant = { fil: string; rad: number; mal: string | null; typ: boolean; dynamisk: boolean; namn: string[] | null; filer: string[]; yttre: string | null };

/** Alla brott i repot, och filerna i spelserverns kedja. Listan över filer kan ges av den som inte har ett Git-repo. */
function lasRepot(rot: string, installning: Installning, filer = repotsFiler(rot).map(({ sokvag }) => sokvag)): { brott: Brott[]; spelservern: string[] } {
  const brott = new Map<string, Brott>();
  const fall = (regel: number, fil: string, rad: number, text: string): void => {
    brott.set(`${regel} ${fil} ${rad} ${text}`, { regel, fil, rad, text });
  };
  const { lager, mappar } = installning;
  for (const [mapp, rad] of Object.entries(mappar)) {
    const okant = Object.keys(rad).find((falt) => !['laser', 'far_lasa', 'laser_aldrig'].includes(falt));
    if (okant) throw new Error(`granser.json: ${mapp} har det okända fältet ${okant}.`);
  }
  const alla = filer.filter((sokvag) => !sokvag.startsWith('nystart/'));
  const finns = new Set(alla);
  const text = (sokvag: string): string => readFileSync(join(rot, sokvag), 'utf8');

  const paket = alla.filter((sokvag) => posix.basename(sokvag) === 'package.json').map((sokvag) => lasPaket(sokvag, text(sokvag)));
  const perNamn = new Map(paket.map((p) => [p.namn, p]));
  // Det djupaste paketet äger filen: spel/blackjack/klient är ett eget paket inne i spel/blackjack.
  const agare = (sokvag: string): Paket | undefined =>
    paket.filter((p) => p.mapp === '.' || sokvag.startsWith(`${p.mapp}/`)).sort((a, b) => b.mapp.length - a.mapp.length)[0];

  /** Delen som reglerna gäller: grund/planbok, och i spel/ ett steg djupare, spel/blackjack/karna. */
  const del = (mapp: string): string => mapp.split('/').slice(0, mapp.startsWith('spel/') ? 3 : 2).join('/');

  /** Raderna i "mappar" som gäller sökvägen, med stjärnorna till höger ifyllda. */
  const rader = (sokvag: string, over: boolean): Required<Rad>[] =>
    Object.entries(mappar).flatMap(([monster, rad]) => {
      const namn = passar(monster, sokvag, over);
      if (!namn) return [];
      const fyll = (mal: string[] = []): string[] =>
        mal.map((m) => {
          const kvar = monster.includes('*') ? [...namn] : [];
          return m.replace(/\*/g, () => kvar.shift() ?? '*');
        });
      return [{ laser: fyll(rad.laser), far_lasa: fyll(rad.far_lasa), laser_aldrig: fyll(rad.laser_aldrig) }];
    });

  /** Regel 1 och 9: får det som ligger på fran läsa det som ligger på till? Med over gäller frågan två paket. */
  function riktning(fran: string, till: string, prov: boolean, over = false): { regel: number; text: string } | undefined {
    const plats = (sokvag: string): number => lager.indexOf(sokvag.split('/')[0]!);
    if (plats(fran) < 0) return undefined;
    const [a, b] = [fran, till].map((sokvag) => del(over ? sokvag : posix.dirname(sokvag))) as [string, string];
    const egna = rader(fran, over);
    const forbud = egna.flatMap((rad) => rad.laser_aldrig).filter((monster) => passar(monster, till));
    // Gäller förbudet en enda fil är resten av mappen tillåten. Då ska felet peka ut filen.
    if (forbud.length > 0) return { regel: 1, text: `${a} läser aldrig ${forbud.every((monster) => KOD.test(monster)) ? till : b}.` };
    if (!prov && !over && arProv(till)) return { regel: 1, text: `${a} läser ett prov, ${till}. Bara prov läser prov.` };
    if (plats(till) < 0) {
      return prov && till.startsWith('prov/') ? undefined : { regel: 1, text: `${a} läser ${till}, som ligger utanför lagren.` };
    }
    if (plats(till) < plats(fran)) return { regel: 1, text: `${a} läser ${b} mot läsriktningen: ${lager.join(', ')}.` };
    if (plats(till) > plats(fran) || a === b) return undefined;
    if (egna.some((rad) => nagon([...rad.laser, ...rad.far_lasa], till, over))) return undefined;
    return { regel: 9, text: `${a} läser syskonet ${b}, och granser.json säger inte att den får.` };
  }

  /** Filen som en sökväg leder till. Next godtar en import utan filslut. */
  const hitta = (sokvag: string): string | undefined =>
    [
      sokvag,
      ...['.ts', '.tsx', '/index.ts', '/index.tsx'].map((slut) => sokvag + slut),
      ...['.ts', '.tsx'].map((slut) => sokvag.replace(/\.jsx?$/, slut)),
    ].find((kandidat) => finns.has(kandidat));

  const kanter = new Map<string, Kant[]>();
  const kallor = new Map<string, Last>();
  const delar = new Map<string, Map<string, Kant>>();

  for (const fil of alla.filter((sokvag) => KOD.test(sokvag))) {
    const kalla = text(fil);
    const { importer, ...last } = lasImporter(kalla);
    kallor.set(fil, last);
    const eget = agare(fil);
    const prov = arProv(fil);
    const iLager = lager.includes(fil.split('/')[0]!);
    if (last.trasig) fall(2, fil, 1, 'En mall eller en kommentar tar aldrig slut, så importerna går inte att läsa. En ensam grav accent i JSX-text skrivs {\'`\'}.');
    if (iLager && !prov) {
      for (const traff of last.mask.matchAll(LADDAR_MODUL)) {
        fall(2, fil, radFor(kalla, traff.index), 'Koden laddar en modul utan import, och det går inte att pröva.');
      }
      for (const traff of fil.startsWith('grund/slump/') ? [] : last.kod.matchAll(FORUTSAGBAR)) {
        fall(3, fil, radFor(kalla, traff.index), `${traff[0]} hör till grund/slump och prov. Ta emot slumpporten som argument.`);
      }
      if (nagon(installning.utan_egen_slump, fil)) {
        for (const traff of [...last.mask.matchAll(EGEN_SLUMP[0]), ...last.kod.matchAll(EGEN_SLUMP[1])]) {
          fall(3, fil, radFor(kalla, traff.index), 'Egen slump. Utfall dras bara ur slumpporten som skickas in.');
        }
      }
    }
    const egnaKanter: Kant[] = [];
    kanter.set(fil, egnaKanter);
    for (const { index, mal, url, ...resten } of importer) {
      // En adress till en bild, en mapp eller nätet är ingen import. Utan filslut kan den leda till kod.
      if (url && mal !== null && !KOD.test(mal) && !KOD.test(hitta(posix.join(posix.dirname(fil), mal)) ?? '')) continue;
      const rad = radFor(kalla, index);
      const kant: Kant = { fil, rad, mal, ...resten, filer: [], yttre: null };
      egnaKanter.push(kant);
      if (mal === null) {
        if (iLager && !prov) fall(2, fil, rad, 'Importens sökväg räknas ut i koden och går inte att pröva. Skriv ut den.');
      } else if (/^\.{0,2}(?:\/|$)|^file:/.test(mal)) {
        const sokvag = posix.join(posix.dirname(fil), mal);
        const traff = mal.startsWith('.') ? hitta(sokvag) : undefined;
        if (traff) kant.filer.push(traff);
        if (!mal.startsWith('.') || sokvag.startsWith('..') || agare(traff ?? sokvag) !== eget) {
          fall(2, fil, rad, `Importen ${mal} lämnar paketet. Importera paketet vid namn.`);
        } else if (!traff) fall(2, fil, rad, `Importen ${mal} leder inte till någon fil i repot.`);
      } else if (isBuiltin(mal)) {
        kant.yttre = mal.startsWith('node:') ? mal : `node:${mal}`;
      } else {
        const namn = mal.split('/').slice(0, mal.startsWith('@') ? 2 : 1).join('/');
        const annat = perNamn.get(namn);
        if (annat !== eget && !eget?.beroenden.some((b) => b.namn === namn)) {
          fall(2, fil, rad, `Paketet ${namn} står inte i ${posix.join(eget?.mapp ?? '.', 'package.json')}.`);
        }
        if (!annat) kant.yttre = mal;
        else if (annat.exports === undefined) fall(2, fil, rad, `Paketet ${namn} saknar exports i sin package.json, så allt i det står öppet.`);
        else {
          const dorrar = genomDorren(annat.exports, `.${mal.slice(namn.length)}`).map((d) => posix.join(annat.mapp, d));
          kant.filer.push(...dorrar.filter((dorr) => finns.has(dorr)));
          if (kant.filer.length === 0) fall(2, fil, rad, `Paketet ${namn} släpper inte ut ${mal}.`);
        }
      }
      for (const till of kant.filer) {
        const fel = riktning(fil, till, prov);
        if (fel) fall(fel.regel, fil, rad, fel.text);
        else if (!prov && agare(till) !== eget && installning.dorrar[till] && !nagon(installning.dorrar[till], fil)) {
          fall(2, fil, rad, `Dörren ${till} läses bara av ${[...installning.dorrar[till], 'prov'].join(', ')}.`);
        }
        else if (iLager && !prov) {
          const [a, b] = [del(posix.dirname(fil)), del(posix.dirname(till))];
          const lasta = delar.get(a) ?? new Map<string, Kant>();
          if (a !== b && !lasta.has(b)) delar.set(a, lasta.set(b, kant));
        }
      }
    }
  }

  // Regel 1: inga cirklar. granser.json kan råka släppa in två syskon i varandra.
  const nar = (fran: string, till: string, sedda = new Set<string>()): boolean =>
    fran === till || (!sedda.has(fran) && !!sedda.add(fran) && [...(delar.get(fran)?.keys() ?? [])].some((nasta) => nar(nasta, till, sedda)));
  for (const [a, mal] of delar) {
    for (const [b, kant] of mal) if (nar(b, a)) fall(1, kant.fil, kant.rad, `${a} och ${b} läser varandra i en cirkel.`);
  }

  // Regel 2: ett beroende heter som sitt paket, annars gäller ingen av reglerna för importen.
  for (const p of paket) {
    for (const { namn, rad } of p.omvagar) {
      fall(2, posix.join(p.mapp, 'package.json'), rad, `Beroendet ${namn} pekar på en mapp, en adress eller ett annat namn. Skriv paketets eget namn och en version.`);
    }
  }

  // Regel 1, 2 och 9: paketens beroenden mot granser.json, åt båda håll.
  for (const p of paket.filter(({ mapp }) => mapp !== '.')) {
    const fil = `${p.mapp}/package.json`;
    for (const { namn, rad, utveckling } of p.beroenden) {
      const annat = perNamn.get(namn);
      if (!annat || annat === p) continue;
      const fel = riktning(p.mapp, annat.mapp, utveckling, true);
      if (fel) fall(fel.regel, fil, rad, `Beroendet ${namn}: ${fel.text}`);
    }
    for (const mal of new Set(rader(p.mapp, true).flatMap((rad) => rad.laser))) {
      for (const annat of paket) {
        if (annat === p || annat.mapp === '.' || !passar(mal, annat.mapp, true) || p.beroenden.some((b) => b.namn === annat.namn)) continue;
        fall(2, fil, 1, `granser.json säger att ${p.mapp} läser ${mal}, men beroendet ${annat.namn} saknas. Lägg till det eller stryk raden.`);
      }
    }
  }

  /** Allt som startfilerna drar in, genom hela kedjan. Varje import besöks en gång, och vid stopp går kedjan inte vidare. */
  function folj(starter: string[], medTyper: boolean, vid: (kant: Kant, start: string) => boolean): Map<string, string> {
    const nadda = new Map(starter.map((start) => [start, start]));
    for (const [fil, start] of nadda) {
      for (const kant of kanter.get(fil) ?? []) {
        if ((kant.typ && !medTyper) || vid(kant, start)) continue;
        for (const till of kant.filer) if (!nadda.has(till)) nadda.set(till, start);
      }
    }
    return nadda;
  }
  const via = (fil: string, start: string): string => (fil === start ? '' : ` Filen dras in av ${start}.`);

  // Regel 3: de rena mapparna och all kod de drar in.
  const rena = alla.filter((fil) => KOD.test(fil) && !arProv(fil) && nagon(installning.rena, fil));
  const renKedja = folj(rena, false, () => false);
  for (const [fil, start] of renKedja) {
    const last = kallor.get(fil);
    if (!last) continue;
    for (const { monster, vad } of ORENT) {
      for (const traff of last.mask.matchAll(new RegExp(monster, 'g'))) {
        fall(3, fil, radFor(last.mask, traff.index), `Ren kod: ${vad}.${via(fil, start)}`);
      }
    }
    for (const { rad, yttre, dynamisk, namn, typ } of kanter.get(fil) ?? []) {
      const hash = yttre === 'node:crypto' && namn?.length && namn.every((n) => n === 'createHash');
      if (dynamisk) fall(3, fil, rad, `Ren kod laddar inget med import().${via(fil, start)}`);
      else if (yttre && !hash && (!typ || fil === start)) {
        fall(3, fil, rad, `Ren kod importerar inte ${yttre}. Bara { createHash } ur node:crypto släpps in.${via(fil, start)}`);
      }
    }
  }

  // Regel 7: allt som en klientfil drar in. En import av bara typer följer inte med till webbläsaren.
  const arKlient = (fil: string): boolean =>
    KOD.test(fil) &&
    !arProv(fil) &&
    (nagon(['spel/*/klient'], fil) ||
      /^ytor\/[^/]+\/(?:src\/)?instrumentation-client\./.test(fil) ||
      /^\s*(?:(['"])use [a-z]+\1[\s;]*)*(['"])use client\2/.test(kallor.get(fil)?.kod ?? ''));
  const klienter = alla.filter(arKlient);
  const aldrig = installning.aldrig_i_webblasaren;
  for (const fil of klienter.filter((k) => nagon(aldrig, k))) fall(7, fil, 1, 'Filen är en klientfil men får aldrig nå webbläsaren.');
  const nekaKedjan = (regel: number, starter: string[], nekas: string[], vem: string): void => {
    folj(starter, false, (kant, start) => {
      const traffar = [...kant.filer, ...(kant.yttre ? [kant.yttre] : [])].filter((mal) => nagon(nekas, mal));
      for (const mal of traffar) fall(regel, kant.fil, kant.rad, `${mal} får aldrig nå ${vem}.${via(kant.fil, start)}`);
      return traffar.length > 0;
    });
  };
  nekaKedjan(7, klienter, aldrig, 'webbläsaren');
  // Varje mapp följs för sig, för folj besöker en delad fil en gång och nämner bara den första som drog in den. All kod i
  // mappen är start: en sida på servern kan visa en klientfil i en annan mapp, och då börjar klientens kedja utanför mappen.
  // Regel 7 gäller webbläsaren. Når en tjänst något förbjudet är det regel 1, som när den importerar det själv.
  for (const [mapp, nekas] of Object.entries(installning.nar_aldrig)) {
    nekaKedjan(mapp.startsWith('tjanster/') ? 1 : 7, alla.filter((fil) => KOD.test(fil) && !arProv(fil) && nagon([mapp], fil)), nekas, mapp);
  }

  // Regel 8: allt som spelservern läser, också typer.
  const servern = alla.filter((fil) => KOD.test(fil) && !arProv(fil) && nagon([SPELSERVERN], fil));
  const spelservern = folj(servern, true, (kant, start) => {
    const traffar = kant.filer.filter((mal) => nagon(installning.spelservern_laser_aldrig, mal));
    for (const mal of traffar) fall(8, kant.fil, kant.rad, `Spelservern läser aldrig ${mal}.${via(kant.fil, start)}`);
    return traffar.length > 0;
  });

  // Regel 4: SQL på rätt ställe, och varje tabell bara hos ägaren och de som får läsa den.
  const kanda = new Set(Object.keys(installning.tabeller));
  for (const fil of alla.filter((sokvag) => (KOD.test(sokvag) || /\.(?:sql|py)$/.test(sokvag)) && !arProv(sokvag))) {
    const arSql = fil.endsWith('.sql');
    const hel = text(fil);
    const texter = arSql ? [{ index: 0, text: hel }] : fil.endsWith('.py') ? pythonStrangar(hel) : (kallor.get(fil)?.strangar ?? []);
    const fritt = nagon(installning.tabeller_fritt, fil);
    const sqlFil = nagon(installning.sql, fil);
    for (const { index, text: ra } of texter) {
      const bit = arSql ? utanKommentarer(ra, /$/) : utanKommentarer(ra.replace(/\\(?=['"`])/g, ' '), /\\n/).replace(/\\[nrt]/g, '  ');
      const forst = arSql ? bit.search(/\S/) : bit.search(SQL);
      const sql = forst >= 0;
      if (sql && !sqlFil) {
        const start = forst + Math.max(bit.slice(forst).search(/[^\s;(]/), 0);
        fall(4, fil, radFor(hel, index + start), `SQL får bara finnas i ${installning.sql.join(', ')} och prov/.`);
      }
      for (const fynd of lasTabeller(bit, installning.scheman, kanda, sql, sqlFil)) {
        const rad = radFor(hel, index + fynd.index);
        const post = installning.tabeller[fynd.tabell ?? ''];
        if (fynd.fel) {
          if (!fritt) fall(4, fil, rad, fynd.fel);
        } else if (!post) fall(4, fil, rad, `Tabellen ${fynd.tabell} saknar ägare i granser.json.`);
        else if (fritt || nagon([post.agare], fil)) continue;
        else if (fynd.skriver) fall(4, fil, rad, `Bara ${post.agare} skriver i ${fynd.tabell}.`);
        else if (!nagon(post.lasare, fil)) fall(4, fil, rad, `${del(posix.dirname(fil))} varken äger eller får läsa ${fynd.tabell}.`);
      }
    }
  }

  return {
    brott: [...brott.values()].sort((a, b) => a.fil.localeCompare(b.fil) || a.rad - b.rad || a.regel - b.regel),
    spelservern: [...spelservern.keys()].sort(),
  };
}

/** Alla brott i repot. Listan över filer kan ges av den som inte har ett Git-repo. */
export function provaGranser(rot: string, installning: Installning, filer?: string[]): Brott[] {
  return lasRepot(rot, installning, filer).brott;
}

/**
 * Kodfilerna som spelservern når: dess egna utom proven, och allt de drar in, också för en typ. Det är kedjan i regel 8, som
 * stannar vid det förbjudna. verktyg/avbild.test.ts jämför den med det som Dockerfilen kopierar in.
 */
export function spelservernNar(rot: string, installning: Installning, filer?: string[]): string[] {
  return lasRepot(rot, installning, filer).spelservern;
}

if (import.meta.main) {
  const rot = resolve(process.argv[2] ?? join(import.meta.dirname, '..'));
  const brott = provaGranser(rot, JSON.parse(readFileSync(join(rot, 'granser.json'), 'utf8')) as Installning);
  for (const { regel, fil, rad, text } of brott) console.error(`${fil}:${rad}: regel ${regel}: ${text}`);
  if (brott.length > 0) process.exitCode = 1;
}
