'use strict';
// Tailwind för Admins verktygssidor i Next (docs/plans/ADMIN-NY.md). Steget rör bara gamla Admins
// stilmall components/admin/tool-css/globals.css; all annan CSS går igenom orörd, så Partnerportalen och
// inloggningen ser aldrig Tailwind. Samma källa som esbuild-bygget (client/build.mjs), men allt utan
// klass i första ledet (förflygningen, Admins bas) gäller bara inne i verktygsytan .admin-tool.
// Next kräver en modul som kan läsas med require och som anges som sträng i postcss.config.mjs.
const { resolve } = require('node:path');
const postcss = require('postcss');
const tailwind = require('@tailwindcss/postcss');

const adminComponents = resolve(__dirname, '../components');
const SCOPE = ':where(.admin-tool)';
const isToolStylesheet = from => typeof from === 'string' && from.replaceAll('\\', '/').endsWith('/components/admin/tool-css/globals.css');

function scopeSelector(selector) {
  const text = selector.trim();
  // Tokens och namn på :root är bara variabler; klasser är Admins egna namn och bär sin egen räckvidd.
  if (/^:root(?:\.[\w-]+)?$/.test(text) || /^(?:\.|:where\(\.)/.test(text)) return text;
  // Dokumentets rötter är verktygsytan här. Gamla Admins <body> med egen klass och :host finns inte.
  if (text === 'html' || text === 'body') return SCOPE;
  if (text === ':host' || text.startsWith('body.')) return null;
  return `${SCOPE} ${text}`;
}

function scopeStylesheet(root) {
  // Admin saknar next/font och pekar typsnitten på egna filer; Next-sidorna har sina riktiga typsnitt.
  root.walkDecls(decl => { if (/^Preview(?:Inter|Display|Mono)$/.test(decl.value)) decl.remove(); });
  root.walkRules(rule => {
    if (/keyframes$/i.test(rule.parent?.name ?? '')) return;
    const selectors = rule.selectors.map(scopeSelector).filter(Boolean);
    if (!rule.nodes.length || !selectors.length) return void rule.remove();
    rule.selectors = selectors;
  });
}

function adminToolCss() {
  return { postcssPlugin: 'admin-tool-css', async Once(root, { result, postcss: host }) {
    const from = result.opts.from;
    if (!isToolStylesheet(from)) return;
    // Next har sin egen PostCSS; texten går över gränsen, inte träden. minify:false ger platta regler
    // också i utvecklingsläget, så att varje väljare går att läsa här.
    const output = await postcss([tailwind({ base: adminComponents, optimize: { minify: false } }), { postcssPlugin: 'admin-tool-scope', OnceExit: scopeStylesheet }])
      .process(root.toString(), { from });
    root.removeAll();
    root.append(host.parse(output.css, { from }).nodes);
    result.messages.push(...output.messages);
  } };
}
adminToolCss.postcss = true;

module.exports = adminToolCss;
