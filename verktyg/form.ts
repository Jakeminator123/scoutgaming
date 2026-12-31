// Mapparnas och rutternas form: node verktyg/form.ts
// Regel 6, 9 och 10 i avsnittet Gränser, och paketen i trädet. Importerna prövas i granser.ts.
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { lasImporter } from './granser.ts';
import { FEL_I_INNEHALL, otillatenIInnehall, passar, repotsFiler } from './repo.ts';

/** De nycklar i granser.json som form.ts läser. */
export type Installning = {
  form: { speltyp: string[]; innehallsslag: string[] };
  vantar: string[];
  json_i_innehall: string[];
};

const KOD = /\.[cm]?[jt]sx?$/i;
const arProv = (sokvag: string): boolean => /(?:^|\/)prov\//.test(sokvag) || /\.test\.[cm]?tsx?$/.test(sokvag);
const RUTT = /^ytor\/[^/]+\/(?:src\/)?app\/(?:.+\/)?route\.[cm]?[jt]sx?$/;
const SKYDD = '@scout/grund-konton';

/** Regel 6: varje metod i en rutt skapas med skyddad() eller oppen() ur grund/konton. */
function provaRutt(sokvag: string, { mask: kod, importer }: ReturnType<typeof lasImporter>): string[] {
  const metoder = new Set([...kod.matchAll(/(?<![\w$.])(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)(?![\w$])/g)].map(([namn]) => namn));
  const skapade = new Set(
    [...kod.matchAll(/\bexport\s+const\s+([A-Z]+)\s*(?::(?:=>|[^=;])*)?=\s*(?:skyddad|oppen)\s*[<(]/g)].map((traff) => traff[1]),
  );
  const fel = [...metoder].filter((metod) => !skapade.has(metod)).map(
    (metod) => `${sokvag}: ${metod} saknar skydd. Skriv export const ${metod} = skyddad(...) eller oppen(...).`,
  );
  if (metoder.size === 0 || /\bexport\s*\*/.test(kod)) {
    fel.push(`${sokvag}: rutten visar inte sina metoder. Skriv dem i filen med skyddad(...) eller oppen(...).`);
  }
  return [...fel, ...provaSkyddsorden(sokvag, kod, importer)];
}

/** En egen funktion med samma namn, eller den ena importerad som den andra, är inget skydd. */
function provaSkyddsorden(sokvag: string, kod: string, importer: ReturnType<typeof lasImporter>['importer']): string[] {
  const hamtade = importer.filter(({ mal, typ }) => !typ && (mal === SKYDD || mal?.startsWith(`${SKYDD}/`))).flatMap(({ namn }) => namn ?? []);
  return ['skyddad', 'oppen'].flatMap((ord) => {
    const anvands = new RegExp(`(?<![\\w$.])${ord}\\s*[<(]`).test(kod);
    const omdopt = new RegExp(`\\b${ord}\\s+as\\b|\\bas\\s+${ord}\\b`).test(kod);
    return (anvands && !hamtade.includes(ord)) || omdopt ? [`${sokvag}: ${ord} ska importeras från ${SKYDD}, utan nytt namn.`] : [];
  });
}

// Spelservern har inga route.ts. Dess vägar står i en lista i rutter.ts, och servern skapas på ett enda ställe.
const SPELSERVERN = 'tjanster/spelserver';
const SPELSERVERNS_RUTTER = `${SPELSERVERN}/rutter.ts`;
const SPELSERVERNS_SERVER = `${SPELSERVERN}/server.ts`;
const SKAPAR_SERVER = /\bcreate(?:Secure)?Server\b|\bnew\s+(?:[\w$]+\s*\.\s*)?Server\b/;

/** Delarna mellan kommatecken som inte står inom parentes, hake eller klammer. Texten är utan strängar och kommentarer. */
function toppdelar(text: string): { text: string; index: number }[] {
  const delar: { text: string; index: number }[] = [];
  let [djup, fran] = [0, 0];
  for (let i = 0; i <= text.length; i++) {
    if (i < text.length && '([{'.includes(text[i]!)) djup++;
    else if (i < text.length && ')]}'.includes(text[i]!)) djup--;
    else if (i === text.length || (text[i] === ',' && djup === 0)) {
      if (text.slice(fran, i).trim() !== '') delar.push({ text: text.slice(fran, i).trim(), index: fran + text.slice(fran, i).search(/\S/) });
      fran = i + 1;
    }
  }
  return delar;
}

/** Var haken, parentesen eller klammern på plats start stängs, eller -1. */
function stangs(text: string, start: number): number {
  let djup = 0;
  for (let i = start; i < text.length; i++) {
    if ('([{'.includes(text[i]!)) djup++;
    else if (')]}'.includes(text[i]!) && --djup === 0) return i;
  }
  return -1;
}

/**
 * Regel 6 för spelservern: vägarna står i en enda lista, return [ ... ];, och varje post är skriven där med
 * verk: skyddad(...) eller oppen(...). En post som hämtas någon annanstans ifrån går inte att pröva.
 */
function provaSpelservernsRutter(sokvag: string, { mask, kod, importer }: Last): string[] {
  const listor = [...mask.matchAll(/\breturn\s*\[/g)];
  const start = listor.length === 1 ? listor[0]!.index + listor[0]![0].length - 1 : -1;
  const slut = start < 0 ? -1 : stangs(mask, start);
  const poster = slut < 0 ? [] : toppdelar(mask.slice(start + 1, slut));
  if (poster.length === 0 || !/^\s*;/.test(mask.slice(slut + 1))) {
    return [`${sokvag}: vägarna ska stå i en enda lista med en post per väg: return [{ slag: '...', verk: skyddad(...) }];`];
  }
  const fel = poster.flatMap((post, nr) => {
    const falt = /^\{[^]*\}$/.test(post.text) ? toppdelar(post.text.slice(1, -1)).map((del) => del.text) : [];
    const verk = falt.filter((del) => /^verk\b/.test(del));
    const skyddad = verk.length === 1 && /^verk\s*:\s*(?:skyddad|oppen)\s*[<(]/.test(verk[0]!);
    // Ett fält som räknas ut eller breds ut kan skriva över verk.
    if (skyddad && falt.some((del) => /^slag\s*:/.test(del)) && !falt.some((del) => /^(?:\[|\.\.\.)/.test(del))) return [];
    const slag = /\bslag\s*:\s*'([^']*)'/.exec(kod.slice(start + 1 + post.index, start + 1 + post.index + post.text.length))?.[1];
    return [`${sokvag}: posten ${slag ?? nr + 1} saknar skydd. Skriv den i listan som { slag: '...', verk: skyddad(...) } eller oppen(...).`];
  });
  return [...fel, ...provaSkyddsorden(sokvag, mask, importer)];
}

/** Alla brott mot formen i repot, ett per rad. */
export function provaForm(rot: string, { form, vantar, json_i_innehall }: Installning): string[] {
  const fel: string[] = [];
  const filer = new Set(repotsFiler(rot).map(({ sokvag }) => sokvag));
  const mappar = new Set<string>();
  const las = (fil: string) =>
    JSON.parse(readFileSync(join(rot, fil), 'utf8')) as {
      name?: string;
      engines?: { node?: string };
      scripts?: Record<string, string>;
      services?: Record<string, { root?: string; installCommand?: string }>;
    };
  for (const sokvag of filer) {
    for (let mapp = posix.dirname(sokvag); mapp !== '.'; mapp = posix.dirname(mapp)) mappar.add(mapp);
  }

  for (const sokvag of filer) {
    if (KOD.test(sokvag) && !/^(?:nystart|verktyg)\//.test(sokvag)) {
      const last = lasImporter(readFileSync(join(rot, sokvag), 'utf8'));
      if (/(['"])use server\1/.test(last.kod)) {
        fel.push(`${sokvag}: 'use server' ger en öppen adress som ingen ser. Skriv en rutt med skyddad(...).`);
      }
      if (RUTT.test(sokvag)) fel.push(...provaRutt(sokvag, last));
      if (sokvag === SPELSERVERNS_RUTTER) fel.push(...provaSpelservernsRutter(sokvag, last));
      if (sokvag.startsWith(`${SPELSERVERN}/`) && sokvag !== SPELSERVERNS_SERVER && !arProv(sokvag) && SKAPAR_SERVER.test(last.mask)) {
        fel.push(`${sokvag}: bara ${SPELSERVERNS_SERVER} skapar en server. Där kopplas ingressen in före varje anrop.`);
      }
      fel.push(...provaYtansFil(sokvag, last));
      if (/^ytor\/[^/]+\/(?:src\/)?pages\//.test(sokvag)) {
        fel.push(`${sokvag}: Nexts äldre mapp pages/ går förbi reglerna för rutter och klientfiler. Använd app/.`);
      }
    }
    // Regel 10. repo.ts prövar samma sak i varje commit i PR:en.
    if (otillatenIInnehall(sokvag, json_i_innehall)) fel.push(`${sokvag}: ${FEL_I_INNEHALL}`);
    if (/\.(?:py[a-z]?|ipynb)$/i.test(sokvag) && !sokvag.startsWith('tjanster/dealerworker/python/')) {
      fel.push(`${sokvag}: Python får bara ligga i tjanster/dealerworker/python/.`);
    }
  }

  // Byter filen namn hade ingen prövat vägarna.
  if (filer.has(`${SPELSERVERN}/package.json`) && !filer.has(SPELSERVERNS_RUTTER)) {
    fel.push(`${SPELSERVERNS_RUTTER} saknas. Där står spelserverns vägar, var och en skapad med skyddad(...) eller oppen(...).`);
  }

  // Regel 9: samma delar överallt. En del med filslut är en fil, annars en mapp.
  const finns = (del: string): boolean => (posix.extname(del) ? filer : mappar).has(del);
  const slag = [
    { monster: 'spel/*', delar: form.speltyp },
    { monster: 'innehall/*', delar: form.innehallsslag },
  ];
  for (const { monster, delar } of slag) {
    for (const mapp of [...mappar].filter((m) => passar(m, monster))) {
      for (const del of delar.map((namn) => `${mapp}/${namn}`)) {
        if (!finns(del) && !vantar.includes(del)) fel.push(`${del} saknas. Skapa delen, eller skriv den i vantar i granser.json.`);
      }
    }
  }
  for (const del of vantar) {
    if (finns(del)) fel.push(`${del} finns men står i vantar i granser.json. Stryk raden.`);
    else if (!slag.some(({ monster, delar }) => delar.some((namn) => passar(del, `${monster}/${namn}`)))) {
      fel.push(`${del} står i vantar i granser.json men är ingen del enligt form. Rätta raden.`);
    }
  }

  // Det som Vercel bygger. Utan engines väljer projektets inställning där Node-version, också huvudversion.
  // Utan typer hoppas ytan över av typkontrollen, eftersom rotens tsconfig inte läser ytor/.
  for (const mapp of [...mappar].filter((m) => passar(m, 'ytor/*') || m === 'tjanster/realtidskanal')) {
    const fil = `${mapp}/package.json`;
    if (!filer.has(fil)) continue;
    const paket = las(fil);
    const node = /^\d+/.exec(las('package.json').engines?.node ?? '')?.[0];
    if (paket.engines?.node !== `${node}.x`) fel.push(`${fil}: skriv "engines": { "node": "${node}.x" }, samma huvudversion som i roten.`);
    for (const kommando of mapp.startsWith('ytor/') ? ['typer', 'bygg'] : ['bygg']) {
      if (!paket.scripts?.[kommando]) fel.push(`${fil}: kommandot ${kommando} saknas, så kontrollen hoppar över mappen.`);
    }
  }

  // Vercels tjänster byggs efter varandra i samma kopia och delar node_modules i roten, som npm ci tömmer. Varje tjänst
  // installerar därför åt alla. Lika kommandon räcker inte: i tjänstens mapp väljer npm bara den egna arbetsytan om ingen namnges.
  const tjanster = filer.has('vercel.json') ? Object.entries(las('vercel.json').services ?? {}) : [];
  if (tjanster.length > 1) {
    const varfor =
      'Tjänsterna delar node_modules i roten och npm ci tömmer mappen, så det som den sista tjänsten inte installerar saknas när Vercel packar de andra. ' +
      'Skriv samma kommando på alla tjänster, med --include-workspace-root och --workspace <paketnamn> för varje tjänst.';
    const krav = ['--include-workspace-root'];
    for (const [namn, { root = '.' }] of tjanster) {
      const fil = posix.join(root, 'package.json');
      // En tjänst i roten har ingen egen arbetsyta: den kommer med --include-workspace-root.
      if (fil === 'package.json') continue;
      const paket = filer.has(fil) ? las(fil).name : undefined;
      if (paket) krav.push(`--workspace ${paket}`);
      else fel.push(`vercel.json: tjänsten ${namn} har inget paketnamn i ${fil}, så arbetsytan går inte att namnge i installCommand. Skriv "name" i paketet.`);
    }
    const forebild = tjanster.find(([, { installCommand }]) => installCommand);
    for (const [namn, { installCommand }] of tjanster) {
      if (!installCommand) {
        fel.push(`vercel.json: tjänsten ${namn} saknar installCommand. ${varfor}`);
        continue;
      }
      if (installCommand !== forebild?.[1].installCommand) fel.push(`vercel.json: tjänsten ${namn} har ett annat installCommand än ${forebild?.[0]}. ${varfor}`);
      // Hela ord: --workspace @scout/a namnger inte @scout/ab.
      const skrivet = ` ${installCommand.replace(/\s+/g, ' ')} `;
      const saknas = krav.filter((flagga) => !skrivet.includes(` ${flagga} `));
      if (saknas.length > 0) fel.push(`vercel.json: installCommand i tjänsten ${namn} saknar ${saknas.join(', ')}. ${varfor}`);
    }
  }

  // Paket som rotens tsconfig hoppar över, till exempel de med React. Utan egna inställningar och eget typer prövas de aldrig.
  // En post är en mapp, med eller utan ./ först och / eller /** sist. **/namn gäller byggda mappar och hoppas över.
  const undantag = filer.has('tsconfig.json') ? (/"exclude"\s*:\s*\[([^\]]*)\]/.exec(readFileSync(join(rot, 'tsconfig.json'), 'utf8'))?.[1] ?? '') : '';
  for (const [, skriven] of undantag.matchAll(/"([^"]*)"/g)) {
    if (/^\*\*\/[^*/]+$/.test(skriven ?? '')) continue;
    const post = (skriven ?? '').replace(/^\.\//, '').replace(/\/\*\*$/, '').replace(/\/+$/, '');
    if (!post || post.includes('*')) {
      fel.push(`tsconfig.json: posten "${skriven}" i exclude går inte att pröva. Skriv mappens namn utan stjärna.`);
      continue;
    }
    for (const mapp of [...mappar].filter((m) => (m === post || m.startsWith(`${post}/`)) && filer.has(`${m}/package.json`))) {
      if (!filer.has(`${mapp}/tsconfig.json`)) fel.push(`${mapp}/ står i exclude i rotens tsconfig.json men saknar egen tsconfig.json, så typerna prövas aldrig.`);
      if (!las(`${mapp}/package.json`).scripts?.typer) fel.push(`${mapp}/package.json: kommandot typer saknas, så kontrollen hoppar över mappen.`);
    }
  }

  // Trädet: varje paket säger vad det är och vad andra får nå.
  for (const mapp of mappar) {
    if (!/^(?:(?:ytor|tjanster|innehall|visning|grund|prov)\/[^/]+|spel\/[^/]+(?:\/klient)?)$/.test(mapp)) continue;
    for (const namn of ['package.json', 'LAS-MIG.md']) {
      if (!filer.has(`${mapp}/${namn}`)) fel.push(`${mapp}/ saknar ${namn}.`);
    }
  }
  return [...new Set(fel)].sort();
}

// ---------------------------------------------------------------------------------------------------------------
// Ytans filer: det som Next kör av sig självt och som annars går förbi skyddet i sida.ts.

type Last = ReturnType<typeof lasImporter>;
const APPFIL = /^ytor\/[^/]+\/(?:src\/)?app\/(?:.+\/)?([^/]+)\.[cm]?[jt]sx?$/;
const RAM = /^(?:layout|template|loading|default|error|global-error|not-found|global-not-found|forbidden|unauthorized)$/;
const SVARAR_SJALV = /^(?:sitemap|robots|manifest|icon|apple-icon|opengraph-image|twitter-image)\d?$/;

/** Leder importen till ytans egen fil med något av namnen? */
const tillYtansFil = (sokvag: string, mal: string | null, namn: string): boolean =>
  !!mal?.startsWith('.') && new RegExp(`^ytor/[^/]+/(?:src/)?(?:${namn})(?:\\.[cm]?[jt]sx?)?$`).test(posix.join(posix.dirname(sokvag), mal));

/** Varje sida skapas med skyddadSida() eller oppenSida() ur ytans sida.ts. */
function provaSida(sokvag: string, { mask: kod, importer }: Last): string[] {
  const ord = /\bexport\s+default\s+(skyddadSida|oppenSida)\s*[<(]/.exec(kod)?.[1];
  if (!ord) return [`${sokvag}: sidan saknar skydd. Skriv export default skyddadSida(...) eller oppenSida(...).`];
  const hamtad = importer.some(({ mal, typ, namn }) => !typ && tillYtansFil(sokvag, mal, 'sida') && namn?.includes(ord));
  const omdopt = new RegExp(`\\b${ord}\\s+as\\b|\\bas\\s+${ord}\\b`).test(kod);
  return hamtad && !omdopt ? [] : [`${sokvag}: ${ord} ska importeras från ytans sida.ts, utan nytt namn.`];
}

/** En ram eller felsida ritas utan att sidans skydd har svarat, så den når varken skyddet, miljön eller grunden. */
function provaRam(sokvag: string, { importer }: Last): string[] {
  return importer
    .filter(({ mal, typ }) => !typ && (mal?.startsWith('@scout/grund-') || tillYtansFil(sokvag, mal, 'sida|miljo')))
    .map(({ mal }) => `${sokvag}: filen ritas utan sidans skydd och får inte läsa ${mal}. Läs det i sidan med skyddadSida(...). En typ hämtas med import type.`);
}

/** Next gör en egen adress av filen, och den går förbi skyddadSida() och skyddad(). */
function provaSvararSjalv(sokvag: string): string[] {
  return [`${sokvag}: koden svarar själv, utan skydd. Lägg en fast fil där, till exempel icon.svg eller robots.txt, eller skriv en rutt med oppen(...).`];
}

/** Proxyn skickar bara vidare. Ett eget svar går förbi skyddet i sidorna och rutterna. */
function provaProxy(sokvag: string, namn: string, { mask: kod }: Last): string[] {
  if (namn === 'middleware') return [`${sokvag}: filen heter proxy.ts i den Next vi använder. Flytta koden dit.`];
  // Ett nytt namn på NextResponse skulle dölja svaret.
  const svarar = /\bnew\s+(?:[\w$]+\s*\.\s*)*(?:Next)?Response\b|\b(?:Next)?Response\s*\??\.\s*json\b|\bNextResponse\s+as\b/.test(kod);
  return svarar ? [`${sokvag}: proxyn svarar aldrig själv, och NextResponse får inget nytt namn. Skicka vidare med NextResponse.next(...) eller rewrite(...), och svara i en rutt.`] : [];
}

/** De fyra reglerna för ytans filer. Vilken som gäller avgörs av filens namn. */
function provaYtansFil(sokvag: string, last: Last): string[] {
  const rotfil = /^ytor\/[^/]+\/(?:src\/)?(proxy|middleware)\.[cm]?[jt]sx?$/.exec(sokvag)?.[1];
  if (rotfil) return provaProxy(sokvag, rotfil, last);
  const namn = APPFIL.exec(sokvag)?.[1] ?? '';
  if (namn === 'page') return provaSida(sokvag, last);
  if (RAM.test(namn)) return provaRam(sokvag, last);
  return SVARAR_SJALV.test(namn) ? provaSvararSjalv(sokvag) : [];
}
if (import.meta.main) {
  const rot = process.cwd();
  const fel = provaForm(rot, JSON.parse(readFileSync(join(rot, 'granser.json'), 'utf8')) as Installning);
  if (fel.length > 0) {
    console.error(fel.join('\n'));
    process.exitCode = 1;
  }
}
