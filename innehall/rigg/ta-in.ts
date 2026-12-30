// Speglar figurmodellen ur en kopia av games.
//
//   node innehall/rigg/ta-in.ts <mapp med games> --fran <commit>            visar bara
//   node innehall/rigg/ta-in.ts <mapp med games> --fran <commit> --skriv    skriver filerna och figur/kvitto.ts
//
// Koden i games läses men körs aldrig. Kommentarerna tas bort, reglerna i regler.ts körs, och ! sätts in där
// typkontrollen kräver det. Allt räknas ut i minnet, så ett fel lämnar inget halvt efter sig.
//
// TypeScripts läsare ligger under namnet unstable. Den kan ändras när TypeScript höjs.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import * as ast from 'typescript/unstable/ast';
import { API, type Diagnostic, type Project, type Type, TypeFlags } from 'typescript/unstable/sync';
import { INTAG, type Intag, type Regel } from './regler.ts';

type Texter = Map<string, string>;
type Andring = { fran: number; till: number; text: string };
export type Svar = { rader: string[]; skiljer: boolean };

/** Något är fel med källan, och felet är en mening som går att visa som den är. */
export class Kallfel extends Error {}

const RIGG = import.meta.dirname.replaceAll('\\', '/');
const KVITTO = 'figur/kvitto.ts';
const VARV = 12;
const { SyntaxKind: Slag } = ast;

const lf = (text: string): string => text.replaceAll('\r\n', '\n');
export const avtryck = (text: string): string => createHash('sha256').update(lf(text)).digest('hex');

/** Gör ändringarna i en text. De får inte gå in i varandra. */
function andra(text: string, andringar: readonly Andring[]): string {
  let [ut, plats] = ['', 0];
  for (const { fran, till, text: ny } of andringar.toSorted((a, b) => a.fran - b.fran || a.till - b.till)) {
    if (fran < plats) throw Error('Två ändringar går in i varandra.');
    ut += text.slice(plats, fran) + ny;
    plats = till;
  }
  return ut + text.slice(plats);
}

function* noder(rot: ast.Node): Generator<ast.Node> {
  yield rot;
  const barn: ast.Node[] = [];
  rot.forEachChild((nod) => void barn.push(nod));
  for (const nod of barn) yield* noder(nod);
}

/** TypeScripts läsare och typkontroll på filer som bara finns i minnet. De läses som om de låg i innehall/rigg. */
class Lasare {
  readonly texter: Texter;
  readonly #api: API;
  readonly #inst = `${RIGG}/tsconfig.intag.json`;
  readonly #andrade: string[] = [];
  #projekt: Project | undefined;

  constructor(texter: Texter) {
    this.texter = texter;
    const kod = [...texter.keys()].filter((fil) => fil.endsWith('.ts'));
    const inst = JSON.stringify({ extends: '../../tsconfig.json', files: kod, exclude: [] });
    const las = (vag: string) => (vag === this.#inst ? inst : texter.get(posix.relative(RIGG, vag)));
    this.#api = new API({ cwd: RIGG, fs: { readFile: las, fileExists: (vag) => (las(vag) === undefined ? undefined : true) } });
  }

  get projekt(): Project {
    this.#projekt ??= this.#api.updateSnapshot({ openProjects: [this.#inst], fileChanges: { changed: this.#andrade.splice(0) } }).getProject(this.#inst);
    if (!this.#projekt) throw Error('TypeScript läser inte de speglade filerna.');
    return this.#projekt;
  }

  satt(fil: string, text: string): void {
    this.texter.set(fil, text);
    this.#andrade.push(`${RIGG}/${fil}`);
    this.#projekt = undefined;
  }

  trad(fil: string): ast.SourceFile {
    const trad = this.projekt.program.getSourceFile(`${RIGG}/${fil}`);
    if (!trad) throw Error(`TypeScript hittar inte ${fil}.`);
    return trad;
  }

  /** Fel i hur filen är skriven, eller fel i typerna. */
  fel(fil: string, slag: 'form' | 'typer'): readonly Diagnostic[] {
    const { program } = this.projekt;
    return slag === 'form' ? program.getSyntacticDiagnostics(`${RIGG}/${fil}`) : program.getSemanticDiagnostics(`${RIGG}/${fil}`);
  }

  stang(): void {
    this.#api.close();
  }
}

const TEXTER = new Set<ast.SyntaxKind>([
  Slag.StringLiteral, Slag.NoSubstitutionTemplateLiteral, Slag.TemplateHead, Slag.TemplateMiddle, Slag.TemplateTail, Slag.RegularExpressionLiteral,
]);

/** Kommentarerna i en fil. Utanför texter, mallar och reguljära uttryck börjar // och alltid en kommentar. */
function kommentarer(trad: ast.SourceFile): ast.CommentRange[] {
  const { text } = trad;
  const hoppa = new Map([...noder(trad)].filter((nod) => TEXTER.has(nod.kind)).map((nod) => [nod.getStart(trad), nod.end]));
  const ut: ast.CommentRange[] = [];
  for (let i = 0; i < text.length; ) {
    const slut = hoppa.get(i);
    const kommentar = slut === undefined && text[i] === '/' ? (ast.getTrailingCommentRanges(text, i) ?? ast.getLeadingCommentRanges(text, i))?.[0] : undefined;
    if (kommentar) ut.push(kommentar);
    i = Math.max(i + 1, slut ?? kommentar?.end ?? 0);
  }
  return ut;
}

function utanKommentarer(trad: ast.SourceFile): string {
  const { text } = trad;
  const andringar = kommentarer(trad).map(({ pos, end }): Andring => {
    let fran = pos;
    while (fran > 0 && ' \t'.includes(text[fran - 1]!)) fran--;
    let till = end;
    while (till < text.length && ' \t'.includes(text[till]!)) till++;
    const forst = fran === 0 || text[fran - 1] === '\n';
    const sist = till === text.length || text[till] === '\n';
    // En egen rad försvinner helt. Mitt i en rad blir det ett mellanslag, eller en ny rad om kommentaren hade en.
    if (forst && sist) return { fran, till: Math.min(till + 1, text.length), text: '' };
    if (sist) return { fran, till, text: '' };
    if (forst) return { fran: pos, till, text: '' };
    return { fran, till, text: text.slice(pos, end).includes('\n') ? '\n' : ' ' };
  });
  return andra(text, slaIhop(andringar));
}

/** Två kommentarer efter varandra delar på mellanslaget emellan. */
function slaIhop(andringar: readonly Andring[]): Andring[] {
  const ut: Andring[] = [];
  for (const ny of andringar) {
    const forra = ut.at(-1);
    const texter = [forra?.text, ny.text];
    const text = texter.includes('') ? '' : texter.includes('\n') ? '\n' : ' ';
    if (forra && ny.fran < forra.till) ut[ut.length - 1] = { fran: forra.fran, till: ny.till, text };
    else ut.push(ny);
  }
  return ut;
}

/** Reglerna som byter text. De går före trädet, i den ordning de står. */
function bytText(text: string, regler: readonly Regel[]): string {
  for (const regel of regler) {
    if (!('sok' in regel)) continue;
    provaTraffar(regel, [...text.matchAll(regel.sok)].length);
    text = text.replace(regel.sok, regel.mot);
  }
  return text;
}

function provaTraffar({ namn, fil, traffar }: Regel, fick: number): void {
  if (fick !== traffar) throw new Kallfel(`Regeln "${namn}" ska träffa ${traffar} gånger i ${fil} men träffar ${fick}. Rätta den i regler.ts.`);
}

/** De namn som en sats på filens översta nivå skapar. */
function skapar(sats: ast.Node): string[] {
  if (ast.isVariableStatement(sats)) return sats.declarationList.declarations.map((d) => d.name.getText());
  return ast.isTypeAliasDeclaration(sats) || ast.isFunctionDeclaration(sats) ? [sats.name?.getText() ?? ''] : [];
}

function strykFalt(trad: ast.SourceFile, falt: string, i?: readonly string[]): Andring[] {
  const satser = i ? trad.statements.filter((sats) => skapar(sats).some((namn) => i.includes(namn))) : [trad];
  return satser.flatMap((sats) => [...noder(sats)]).flatMap((nod): Andring[] => {
    if (!ast.isPropertyAssignment(nod) && !ast.isPropertySignatureDeclaration(nod)) return [];
    if (nod.name.getText(trad) !== falt) return [];
    const komma = /^\s*,/.exec(trad.text.slice(nod.end))?.[0].length;
    // Sist i ett objekt: kommat före följer med i stället.
    const forsta = nod.pos - (komma || !ast.isPropertyAssignment(nod) || trad.text[nod.pos - 1] !== ',' ? 0 : 1);
    return [{ fran: forsta, till: nod.end + (komma ?? 0), text: '' }];
  });
}

function dopOm(trad: ast.SourceFile, regel: Extract<Regel, { dopOm: RegExp }>): Andring[] {
  const gammalt = regel.dopOm.exec(trad.text)?.[1];
  if (!gammalt) return [];
  const namn = [...noder(trad)].filter(ast.isIdentifier);
  if (namn.some((nod) => nod.text === regel.till)) throw new Kallfel(`Regeln "${regel.namn}": namnet ${regel.till} finns redan i ${regel.fil}.`);
  return namn.filter((nod) => nod.text === gammalt).map((nod) => ({ fran: nod.getStart(trad), till: nod.end, text: regel.till }));
}

/** `T.Vector3` blir `Vector3`, och importen räknar upp namnen. Ett namn som bara är en typ importeras som typ. */
function namngeImport(trad: ast.SourceFile, paket: string): Andring[] {
  return trad.statements.flatMap((sats): Andring[] => {
    if (!ast.isImportDeclaration(sats) || (sats.moduleSpecifier as ast.StringLiteral).text !== paket) return [];
    const bindning = sats.importClause?.namedBindings;
    if (!bindning || !ast.isNamespaceImport(bindning)) return [];
    const rymd = bindning.name.text;
    const typer = new Map<string, boolean>();
    const delar = new Set<ast.Node>();
    const andringar: Andring[] = [];
    const namn = [...noder(trad)].filter(ast.isIdentifier);
    for (const nod of namn) {
      if (nod.text !== rymd || nod.parent === bindning) continue;
      const { parent } = nod;
      const del = ast.isPropertyAccessExpression(parent) && parent.expression === nod ? parent.name : ast.isQualifiedName(parent) && parent.left === nod ? parent.right : undefined;
      if (!del) throw new Kallfel(`${rymd} används på ett sätt som inte går att skriva om.`);
      delar.add(del);
      typer.set(del.text, (typer.get(del.text) ?? true) && ast.isQualifiedName(parent));
      andringar.push({ fran: nod.getStart(trad), till: del.getStart(trad), text: '' });
    }
    const krock = namn.find((nod) => typer.has(nod.text) && !delar.has(nod));
    if (krock) throw new Kallfel(`Namnet ${krock.text} finns redan i filen och krockar med importen ur ${paket}.`);
    const lista = [...typer].toSorted(([a], [b]) => (a < b ? -1 : 1)).map(([ord, typ]) => (typ ? `type ${ord}` : ord));
    return [...andringar, { fran: sats.getStart(trad), till: sats.end, text: `import { ${lista.join(', ')} } from '${paket}';` }];
  });
}

/** Texten efter from, i importer och exporter. */
function hanvisningar(trad: ast.SourceFile): ast.StringLiteral[] {
  return [...noder(trad)].flatMap((nod): ast.StringLiteral[] => {
    if (ast.isImportDeclaration(nod) || ast.isExportDeclaration(nod)) return nod.moduleSpecifier ? [nod.moduleSpecifier as ast.StringLiteral] : [];
    if (ast.isImportTypeNode(nod) || nod.kind === Slag.ImportKeyword || ast.isImportEqualsDeclaration(nod)) {
      if (nod.kind !== Slag.ImportKeyword || !ast.isImportDeclaration(nod.parent)) throw new Kallfel('En import står inte överst i filen. Bara vanliga importer tas in.');
    }
    return [];
  });
}

function skrivOmImporter(trad: ast.SourceFile, { ur, till }: { ur: string; till: string }, intag: Intag): Andring[] {
  return hanvisningar(trad).flatMap((nod): Andring[] => {
    if (!nod.text.startsWith('.')) {
      if (intag.paket.includes(nod.text)) return [];
      throw new Kallfel(`${ur} läser paketet ${nod.text}, som inte står i regler.ts.`);
    }
    const kalla = posix.join(posix.dirname(ur), nod.text);
    const vart = intag.ersatta[kalla] ?? intag.filer.find((fil) => fil.ur === kalla)?.till;
    if (!vart) throw new Kallfel(`${ur} läser ${kalla}, som inte står i regler.ts.`);
    const vag = posix.relative(posix.dirname(till), vart);
    return [{ fran: nod.getStart(trad), till: nod.end, text: `'${vag.startsWith('.') ? vag : `./${vag}`}'` }];
  });
}

/** Allt som görs i trädet, i ett svep. En ändring inne i något som stryks faller bort. */
function skrivOm(trad: ast.SourceFile, fil: { ur: string; till: string }, intag: Intag): string {
  const andringar = intag.regler.filter((regel) => regel.fil === fil.till).flatMap((regel): Andring[] => {
    if ('sok' in regel) return [];
    if ('namngeImport' in regel) {
      const svar = namngeImport(trad, regel.namngeImport);
      provaTraffar(regel, svar.length ? 1 : 0);
      return svar;
    }
    const svar = 'dopOm' in regel ? dopOm(trad, regel) : strykFalt(trad, regel.strykFalt, regel.i);
    provaTraffar(regel, svar.length);
    return svar;
  });
  andringar.push(...skrivOmImporter(trad, fil, intag));
  const inuti = (a: Andring) => andringar.some((b) => b !== a && b.fran <= a.fran && a.till <= b.till && b.till - b.fran > a.till - a.fran);
  return andra(trad.text, andringar.filter((a) => !inuti(a)));
}

const kanSaknas = (typ: Type | undefined): boolean =>
  typ !== undefined && ((typ.flags & TypeFlags.Undefined) !== 0 || (typ.isUnionType() && typ.getTypes().some(kanSaknas)));

/** Var ! ska stå för att `nod` inte ska kunna vara undefined. */
function utrop(nod: ast.Node, projekt: Project): number[] {
  const i = (...barn: (ast.Node | undefined)[]) => barn.flatMap((b) => (b ? utrop(b, projekt) : []));
  if (ast.isParenthesizedExpression(nod)) return i(nod.expression);
  if (ast.isConditionalExpression(nod)) return i(nod.whenTrue, nod.whenFalse);
  if (ast.isBinaryExpression(nod)) return i(nod.right);
  if (ast.isArrayLiteralExpression(nod)) return i(...nod.elements);
  if (ast.isObjectLiteralExpression(nod)) return i(...nod.properties);
  if (ast.isPropertyAssignment(nod)) return i(nod.initializer);
  if (ast.isSpreadAssignment(nod) || ast.isSpreadElement(nod)) return i(nod.expression);
  if (ast.isArrowFunction(nod)) return ast.isBlock(nod.body) ? [] : i(nod.body);
  const gar = ast.isIdentifier(nod) || ast.isElementAccessExpression(nod) || ast.isPropertyAccessExpression(nod) || ast.isCallExpression(nod);
  if (gar && kanSaknas(projekt.checker.getTypeAtLocation(nod))) return [nod.end];
  // Listan finns, men det som en map() lägger i den kan saknas.
  return ast.isCallExpression(nod) ? i(...nod.arguments.filter(ast.isArrowFunction)) : [];
}

/** Uttrycket som ett typfel handlar om. Felet pekar ibland på det som tar emot värdet. */
function uttrycket(trad: ast.SourceFile, { pos, end }: Diagnostic): ast.Node | undefined {
  const nod = [...noder(trad)].find((n) => n.end === end && n.getStart(trad) === pos && !ast.isSourceFile(n));
  const over = nod?.parent;
  if (!nod || !over) return undefined;
  if (ast.isReturnStatement(nod)) return nod.expression;
  // const { a } = b[0]: felet pekar på a, men det är b[0] som kan saknas.
  if (ast.isBindingElement(nod) && ast.isVariableDeclaration(over.parent)) return over.parent.initializer;
  if ((ast.isVariableDeclaration(over) || ast.isPropertyAssignment(over)) && over.name === nod) return over.initializer;
  const tilldelning = (n: ast.Node): n is ast.BinaryExpression => ast.isBinaryExpression(n) && n.operatorToken.kind === Slag.EqualsToken;
  if (tilldelning(over) && over.left === nod) return over.right;
  // [a, b] = [c, d]: samma plats på andra sidan.
  if (ast.isArrayLiteralExpression(over) && tilldelning(over.parent) && over.parent.left === over && ast.isArrayLiteralExpression(over.parent.right)) {
    return over.parent.right.elements[over.elements.indexOf(nod as ast.Expression)];
  }
  return nod;
}

/** Sätter in ! tills typkontrollen är nöjd. Tecknet finns inte när koden körs. */
function sattUtrop(lasare: Lasare, filer: readonly string[]): void {
  for (let varv = 0; ; varv++) {
    const kvar: string[] = [];
    const nya: Texter = new Map();
    for (const fil of filer) {
      const fel = lasare.fel(fil, 'typer');
      if (!fel.length) continue;
      const trad = lasare.trad(fil);
      const platser = new Set(fel.flatMap((f) => { const nod = uttrycket(trad, f); return nod ? utrop(nod, lasare.projekt) : []; }));
      if (platser.size) nya.set(fil, andra(trad.text, [...platser].map((plats) => ({ fran: plats, till: plats, text: '!' }))));
      const rad = (plats: number) => trad.text.slice(0, plats).split('\n').length;
      kvar.push(...fel.map((f) => `${fil} rad ${rad(f.pos)}: TS${f.code} ${f.text}`));
    }
    if (!kvar.length) return;
    if (!nya.size || varv === VARV) {
      throw new Kallfel(['Typkontrollen hittar fel som ! inte löser. Skriv en regel i regler.ts.', ...kvar.slice(0, 40)].join('\n'));
    }
    for (const [fil, text] of nya) lasare.satt(fil, text);
  }
}

const huvud = (ur: string, gor: string): string =>
  `// ${gor}\n// Speglad ur games (${ur}) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.\n\n`;

function lasKalla(mapp: string, { filer }: Intag): Texter {
  return new Map(filer.map(({ ur, till }) => {
    const fil = join(mapp, ur);
    if (!existsSync(fil)) throw new Kallfel(`Mappen är inte games: ${ur} saknas i den.`);
    return [till, lf(readFileSync(fil, 'utf8'))];
  }));
}

/** De speglade filerna, färdiga att skriva. Kastar ett fel om något inte går ihop. */
export function spegla(kalla: Texter, intag: Intag): Texter {
  for (const { namn, fil } of intag.regler) if (!kalla.has(fil)) throw new Kallfel(`Regeln "${namn}" gäller ${fil}, som inte speglas.`);
  const lasare = new Lasare(new Map(kalla));
  try {
    const kod = intag.filer.filter(({ till }) => till.endsWith('.ts'));
    const provaForm = (nar: string) => {
      for (const { till } of kod) {
        const [fel] = lasare.fel(till, 'form');
        if (fel) throw new Kallfel(`${till} går inte att läsa ${nar}: ${fel.text}`);
      }
    };
    provaForm('i games');
    const rena = kod.map(({ till }) => [till, utanKommentarer(lasare.trad(till))] as const);
    for (const [fil, text] of rena) lasare.satt(fil, bytText(text, intag.regler.filter((regel) => regel.fil === fil)));
    provaForm('efter reglerna');
    const omskrivna = kod.map((fil) => [fil.till, huvud(fil.ur, fil.gor ?? '') + skrivOm(lasare.trad(fil.till), fil, intag).trim() + '\n'] as const);
    for (const [fil, text] of omskrivna) lasare.satt(fil, text);
    sattUtrop(lasare, kod.map(({ till }) => till));
    // Huvudets två rader är de enda kommentarer som får finnas.
    for (const { till } of kod) if (kommentarer(lasare.trad(till)).length !== 2) throw Error(`En kommentar är kvar i ${till}.`);
    return new Map(lasare.texter);
  } finally {
    lasare.stang();
  }
}

type Rad = { ur: string; fore: string; efter: string };
type Kvitto = { fran: string; filer: Map<string, Rad> };

const kvittotext = ({ fran, filer }: Kvitto): string =>
  [
    '// Kvittot för speglingen ur games. ta-in.ts skriver det. Ändra det aldrig för hand.',
    '// `fore` är avtrycket (sha256) av filen i games och `efter` av vår. Båda räknas med radslutet LF.',
    'export const KVITTO: {',
    '  readonly fran: string;',
    '  readonly filer: Readonly<Record<string, { readonly ur: string; readonly fore: string; readonly efter: string }>>;',
    '} = {',
    `  fran: '${fran}',`,
    '  filer: {',
    ...[...filer].flatMap(([till, { ur, fore, efter }]) => [`    '${till}': {`, `      ur: '${ur}',`, `      fore: '${fore}',`, `      efter: '${efter}',`, '    },']),
    '  },',
    '};',
    '',
  ].join('\n');

function lasKvitto(text: string): Kvitto {
  const rader = text.matchAll(/^ {4}'(.+)': \{\n {6}ur: '(.+)',\n {6}fore: '(.+)',\n {6}efter: '(.+)',$/gm);
  return {
    fran: /^ {2}fran: '(.+)',$/m.exec(text)?.[1] ?? '',
    filer: new Map([...rader].map(([, till, ur, fore, efter]) => [till!, { ur: ur!, fore: fore!, efter: efter! }])),
  };
}

/** Alla ord i namn och texter. Huvudet räknas inte. */
const orden = (texter: Iterable<string>): Set<string> =>
  new Set([...texter].flatMap((text) => text.replace(/^(?:\/\/.*\n){2}/, '').match(/[\p{L}_$][\p{L}\p{N}_$]*/gu) ?? []));

/** Jämför med det som finns i `mal`, och skriver filerna och kvittot när `skriv` är satt. Svaret är raderna som visas. */
export function taIn(mapp: string, fran: string, { skriv = false, mal = RIGG, intag = INTAG } = {}): Svar {
  if (!/^[0-9a-f]{7,40}$/.test(fran)) throw new Kallfel('Efter --fran ska det stå vilken commit i games mappen är: 7 till 40 tecken, 0-9 och a-f.');
  const kalla = lasKalla(mapp, intag);
  const las = (fil: string) => (existsSync(join(mal, fil)) ? lf(readFileSync(join(mal, fil), 'utf8')) : '');
  const gammalt = lasKvitto(las(KVITTO));
  const andrad = intag.filer.find(({ till }) => (gammalt.filer.get(till)?.fore ?? avtryck(kalla.get(till)!)) !== avtryck(kalla.get(till)!));
  if (andrad && fran === gammalt.fran) throw new Kallfel(`${andrad.ur} är ändrad, men kvittot säger redan ${fran}. Skriv den commit som mappen är.`);

  const nya = spegla(kalla, intag);
  const har = new Map([...nya.keys()].map((fil) => [fil, las(fil)]));
  const rader = [...nya].flatMap(([fil, text]) => {
    const forr = har.get(fil)!;
    if (forr === text) return [];
    if (!forr) return [`${fil} är ny.`];
    const [a, b] = [forr.split('\n'), text.split('\n')];
    return [`${fil}: ${b.filter((rad) => !a.includes(rad)).length} rader är nya och ${a.filter((rad) => !b.includes(rad)).length} är borta.`];
  });
  for (const fil of gammalt.filer.keys()) if (!nya.has(fil)) rader.push(`${fil} speglas inte längre. Ta bort filen.`);
  const kanda = orden(har.values());
  const okanda = [...orden(nya.values())].filter((ord) => !kanda.has(ord)).toSorted();
  if (okanda.length) rader.push('', 'Nya ord i namn och texter. Läs dem: inget personnamn får följa med.', okanda.join(' '), '');

  const kvitto = kvittotext({ fran, filer: new Map(intag.filer.map(({ ur, till }) => [till, { ur, fore: avtryck(kalla.get(till)!), efter: avtryck(nya.get(till)!) }])) });
  if (kvitto !== las(KVITTO)) rader.push(gammalt.fran === fran ? 'Kvittot skiljer.' : `Kvittot säger ${gammalt.fran || 'ingenting'}. Mappen är ${fran}.`);
  if (!rader.length) return { rader: ['Inget skiljer.'], skiljer: false };
  if (!skriv) return { rader: [...rader, 'Kör igen med --skriv för att skriva filerna.'], skiljer: true };
  for (const [fil, text] of [...nya, [KVITTO, kvitto] as const]) {
    mkdirSync(join(mal, posix.dirname(fil)), { recursive: true });
    writeFileSync(join(mal, fil), text);
  }
  return { rader: [...rader, `${nya.size} filer och kvittot är skrivna.`], skiljer: false };
}

if (import.meta.main) {
  const ord = process.argv.slice(2);
  const plats = ord.indexOf('--fran');
  const fran = plats < 0 ? undefined : ord.splice(plats, 2)[1];
  const skriv = ord.includes('--skriv');
  const [mapp, ...fler] = ord.filter((o) => o !== '--skriv');
  try {
    if (!mapp || !fran || fler.length || mapp.startsWith('-')) {
      throw new Kallfel('Skriv vilken mapp games ligger i och vilken commit den är: node innehall/rigg/ta-in.ts <mapp med games> --fran <commit> [--skriv]');
    }
    const { rader, skiljer } = taIn(mapp, fran, { skriv });
    console.log(rader.join('\n'));
    if (skiljer) process.exitCode = 1;
  } catch (fel) {
    if (!(fel instanceof Kallfel)) throw fel;
    console.error(fel.message);
    process.exitCode = 2;
  }
}
