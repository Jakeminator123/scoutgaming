// .env i paketets rot → process.env. Redan satta miljövariabler vinner (PORT=8501 npm start fungerar).
// Ligger paketet i en mapp som själv har en .env (croupier-consult/) läses den som reserv.

import { readFileSync } from "node:fs";
import path from "node:path";

export const ROOT = path.dirname(path.dirname(path.resolve(import.meta.filename)));

export function loadEnv() {
  for (const f of [path.join(ROOT, ".env"), path.join(path.dirname(ROOT), ".env")]) {
    let txt;
    try { txt = readFileSync(f, "utf8"); } catch { continue; }
    for (const line of txt.split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
      if (!m || line.trimStart().startsWith("#")) continue;
      const v = m[2].trim().replace(/^["']|["']$/g, "");
      if (v && process.env[m[1]] === undefined) process.env[m[1]] = v;
    }
  }
}

/** Provider keys a boot ran without (GAME_PROVIDERS_OPTIONAL=1 only): read by /api/health as providers: degraded. */
export const MISSING_PROVIDERS = [];
export const providersDegraded = () => MISSING_PROVIDERS.length > 0;

/** Obligatorisk nyckel — begripligt fel om den saknas.
 *  GAME_PROVIDERS_OPTIONAL=1 (k8s staging while its Secret lacks the keys, Kevin 12 Nov): the server boots without
 *  the key, says so plainly in the log, and /api/health reports providers: degraded - the table, Table Studio and
 *  the local dealer responses work, live voice and lip-sync do not until the key is set. Never for production. */
export function need(name) {
  const v = process.env[name];
  if (!v) {
    if (process.env.GAME_PROVIDERS_OPTIONAL === "1") {
      if (!MISSING_PROVIDERS.includes(name)) MISSING_PROVIDERS.push(name);
      console.warn(`[providers] ${name} saknas - kör DEGRADERAT (GAME_PROVIDERS_OPTIONAL=1): ingen live-röst/läppsynk via den leverantören förrän nyckeln finns`);
      return "unset";
    }
    console.error(`\n${name} saknas.\nKopiera .env.example till .env och fyll i den (se README).\n`);
    process.exit(1);
  }
  return v;
}
