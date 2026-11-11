import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';

// What is left of the Admin kit (kit.tsx, dialog.tsx; used by the speech card dealer-tal.tsx) rendered on the
// server. Portalens dialoger och formulärdelar provas i portal-form.test.mjs.
// Keyboard and focus in a real browser: admin-kit-browser.test.mjs.
const client=new URL('../../',import.meta.url),ui=new URL('components/admin/kit/',client);
const require=createRequire(new URL('package.json',client));
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{buildSync}=require('esbuild');
const kit=(()=>{
  const {outputFiles:[bundle]}=buildSync({stdin:{contents:['kit','dialog'].map(name=>`export * from './${name}';`).join('\n'),resolveDir:fileURLToPath(ui),loader:'ts'},
    bundle:true,write:false,format:'cjs',platform:'node',jsx:'automatic',external:['react','react-dom','react/*','react-dom/*'],logLevel:'silent'});
  const module={exports:{}};
  runInNewContext(bundle.text,{module,exports:module.exports,require,console,setTimeout,clearTimeout});
  return module.exports;
})();
const html=(type,props={},...children)=>renderToStaticMarkup(React.createElement(type,props,...children));
const h=React.createElement;

test('Button renders a typed button, and asChild preserves the link destination',()=>{
  const button=html(kit.Button,{variant:'ghost',size:'sm'},'Återställ');
  assert.match(button,/<button\b[^>]*type="button"[^>]*>Återställ<\/button>/);
  const link=html(kit.Button,{asChild:true,variant:'primary'},h('a',{href:'/admin/companies'},'Bolag'));
  assert.match(link,/<a\b[^>]*href="\/admin\/companies"[^>]*>Bolag<\/a>/);
  assert.doesNotMatch(link,/<button\b/,'a navigation link must not be nested in a button');
});

test('Kit buttons are 40 px and small sizes grow to 40 px on touch',()=>{
  const classes=markup=>markup.match(/class="([^"]*)"/)[1].split(/\s+/);
  for(const [props,expected] of [[{},'h-10'],[{size:'md'},'h-10'],[{size:'icon','aria-label':'Uppdatera'},'size-10'],[{size:'lg'},'h-11']])
    assert.ok(classes(html(kit.Button,props,'x')).includes(expected),JSON.stringify(props));
  assert.ok(classes(html(kit.Button,{size:'sm'},'x')).includes('pointer-coarse:h-10'));
  assert.ok(classes(html(kit.Button,{size:'icon-sm','aria-label':'Stäng'},'x')).includes('pointer-coarse:size-10'));
  assert.match(kit.focusRing,/ring-sg-mark/,'focus is drawn with --sg-mark (R10)');
});
