// Mapparnas och rutternas form: node verktyg/form.ts
// Regel 6, 9 och 10 i avsnittet Gränser, och paketen i trädet. Importerna prövas i granser.ts.
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { repotsFiler } from './repo.ts';

/** De nycklar i granser.json som form.ts läser. */
export type Installning = {
  form: { speltyp: string[]; innehallsslag: string[] };
  vantar: string[];
  json_i_innehall: string[];
};

const KOD = /\.[cm]?[jt]sx?$/i;
const RUTT = /^ytor\/[^/]+\/(?:src\/)?app\/(?:.+\/)?route\.[cm]?[jt]sx?$/;
// En stjärna i ett mönster står för ett helt namn i sökvägen.
const passar = (sokvag: string, monster: string): boolean => {
  const [a, b] = [sokvag.split('/'), monster.split('/')];
  return a.length === b.length && b.every((del, i) => del === '*' || del === a[i]);
};

/** Koden utan kommentarer och utan innehållet i strängar. */
const barKod = (text: string): string =>
  text.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[^]|[^`\\])*`|\/\/[^\n]*|\/\*[^]*?\*\//g, (del) =>
    del.startsWith('/') ? ' ' : '""',
  );

/** Regel 6: varje metod i en rutt skapas med skyddad() eller oppen(). */
function provaRutt(sokvag: string, text: string): string[] {
  const kod = barKod(text);
  const metoder = new Set([...kod.matchAll(/(?<![\w$.])(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)(?![\w$])/g)].map(([namn]) => namn));
  const skapade = new Set(
    [...kod.matchAll(/\bexport\s+const\s+([A-Z]+)\s*(?::[^=;]*)?=\s*(?:skyddad|oppen)\s*[<(]/g)].map((traff) => traff[1]),
  );
  const fel = [...metoder].filter((metod) => !skapade.has(metod)).map(
    (metod) => `${sokvag}: ${metod} saknar skydd. Skriv export const ${metod} = skyddad(...) eller oppen(...).`,
  );
  if (metoder.size === 0 || /\bexport\s*\*/.test(kod)) {
    fel.push(`${sokvag}: rutten visar inte sina metoder. Skriv dem i filen med skyddad(...) eller oppen(...).`);
  }
  return fel;
}

/** Alla brott mot formen i repot, ett per rad. */
export function provaForm(rot: string, { form, vantar, json_i_innehall }: Installning): string[] {
  const fel: string[] = [];
  const filer = new Set(repotsFiler(rot).map(({ sokvag }) => sokvag));
  const mappar = new Set<string>();
  for (const sokvag of filer) {
    for (let mapp = posix.dirname(sokvag); mapp !== '.'; mapp = posix.dirname(mapp)) mappar.add(mapp);
  }

  for (const sokvag of filer) {
    if (KOD.test(sokvag) && !/^(?:nystart|verktyg)\//.test(sokvag)) {
      const text = readFileSync(join(rot, sokvag), 'utf8');
      if (/(['"])use server\1/.test(text)) {
        fel.push(`${sokvag}: 'use server' ger en öppen adress som ingen ser. Skriv en rutt med skyddad(...).`);
      }
      if (RUTT.test(sokvag)) fel.push(...provaRutt(sokvag, text));
    }
    // Regel 10. Ett spår är liten JSON, så varje JSON-fil i innehall/ kräver en rad i listan.
    if (
      /^innehall\/.*\.[a-z]*json[a-z\d]*$/i.test(sokvag) &&
      !['innehall/*/package.json', ...json_i_innehall].some((monster) => passar(sokvag, monster))
    ) {
      fel.push(`${sokvag}: JSON i innehall/ kan vara ett spår. Lägg den i Blob, eller i json_i_innehall i granser.json.`);
    }
    if (/\.(?:py[a-z]?|ipynb)$/i.test(sokvag) && !sokvag.startsWith('tjanster/dealerworker/python/')) {
      fel.push(`${sokvag}: Python får bara ligga i tjanster/dealerworker/python/.`);
    }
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

  // Trädet: varje paket säger vad det är och vad andra får nå.
  for (const mapp of mappar) {
    if (!/^(?:(?:ytor|tjanster|innehall|visning|grund|prov)\/[^/]+|spel\/[^/]+(?:\/klient)?)$/.test(mapp)) continue;
    for (const namn of ['package.json', 'LAS-MIG.md']) {
      if (!filer.has(`${mapp}/${namn}`)) fel.push(`${mapp}/ saknar ${namn}.`);
    }
  }
  return fel.sort();
}

if (import.meta.main) {
  const rot = process.cwd();
  const fel = provaForm(rot, JSON.parse(readFileSync(join(rot, 'granser.json'), 'utf8')) as Installning);
  if (fel.length > 0) {
    console.error(fel.join('\n'));
    process.exitCode = 1;
  }
}
