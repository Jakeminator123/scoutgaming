// The game's own text files (js, css, html, json, svg) compressed, for a browser that asks for it.
// Emil 12 Nov ("it must flow on a worse line too"): staging sent them as they are on disk: 751 kB of scripts in 51 files
// before the table shows (production's Caddy compresses them, staging's does not). Here the server does it itself:
// brotli where the browser takes it, else gzip, each file compressed once and kept until the file changes. A proxy
// that compresses too leaves an answer that already carries Content-Encoding alone.
import { readFileSync } from "node:fs";
import path from "node:path";
import { brotliCompressSync, gzipSync, constants } from "node:zlib";

const TEXT = new Set([".js", ".mjs", ".css", ".html", ".json", ".svg"]);
const MIN = 1024, MAX = 8 * 1024 * 1024;   // a tiny file gains nothing; a huge one is not read into memory
const kept = new Map();   // file -> { key (mtime-size), br, gzip }

/** 'br' | 'gzip' | null: what this request takes for this file. */
export function encodingFor(file, size, acceptEncoding = "") {
  if (!TEXT.has(path.extname(file).toLowerCase()) || size < MIN || size > MAX) return null;
  const takes = name => new RegExp(`(?:^|,)\\s*${name}\\s*(?:;\\s*q=(?!0(?:\\.0+)?\\s*(?:,|$))[^,]*)?\\s*(?:,|$)`, "i").test(acceptEncoding);
  return takes("br") ? "br" : takes("gzip") ? "gzip" : null;
}

/** The file's bytes in that encoding (compressed once per version of the file), or null when it does not get smaller. */
export function compressedFile(file, stat, encoding) {
  const key = `${stat.mtimeMs}-${stat.size}`;
  let e = kept.get(file);
  if (e?.key !== key) { e = { key }; kept.set(file, e); }
  if (e[encoding] === undefined) {
    const raw = readFileSync(file);
    const out = encoding === "br"
      ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } })
      : gzipSync(raw, { level: 9 });
    e[encoding] = out.length < raw.length ? out : null;
  }
  return e[encoding];
}
