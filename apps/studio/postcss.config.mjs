import { createRequire } from 'node:module';

// Next stänger av sina egna PostCSS-steg när den här filen finns. De två första raderna är dessa steg med
// Nexts egna värden, så att all CSS blir som förut (provet i test/admin/admin-tool-css.test.mjs jämför).
// Det sista steget gäller bara verktygens stilmall och lägger till Tailwind där.
const browsers = createRequire(import.meta.url)('next/dist/shared/lib/modern-browserslist-target');

export default {
  plugins: [
    'next/dist/compiled/postcss-flexbugs-fixes',
    ['next/dist/compiled/postcss-preset-env', { browsers, autoprefixer: { flexbox: 'no-2009' }, stage: 3, features: { 'custom-properties': false } }],
    './tools/admin-tool-css.cjs',
  ],
};
