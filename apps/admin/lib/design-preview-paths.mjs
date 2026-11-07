import {ADMIN_RETIRED_DOCUMENTS,adminDocumentHref} from '../../../packages/navigation/admin-workspace-routes.mjs';
// Gamla Admins adresser (bunten är borta). De står kvar så att inloggningens returadress och omdirigeringen till
// Admins Next-sidor känner igen dem.
export const designPreviewPages = new Set([...Object.keys(ADMIN_RETIRED_DOCUMENTS).map(path=>path.slice(7)),'', 'dealers', 'scenes', 'material', 'companies', 'accounts', 'system', 'guide', 'demo',
  'tools', 'structure', 'deletion', 'rooms', 'clips', 'assets', 'drift', 'ekonomi', 'replies', 'dealer-agent', 'dealer-studio',
  'admin/accounts', 'admin/players', 'admin/payments', 'admin/api', 'admin/log', 'ai/models', 'ai/chat', 'openclaw', 'players']);
// The three navs carry one identity in the path: /admin/dealers/<dealer>, /admin/companies/<bolag>, /admin/rooms/<spelbord>.
const navPages=/^(?:dealers|companies|rooms)\/[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;
// Admins sidor (Next-sidor under /admin): en utloggad användare ska komma tillbaka hit efter inloggningen. Listan är
// sidorna som finns: en ny sida läggs till här (provet i test/admin/admin-pages.test.mjs går igenom app/admin).
const ID='[A-Za-z0-9][A-Za-z0-9._:-]{0,99}';
const nextPages=new RegExp('^(?:material|accounts|accounts/personal|system|system/(?:agenter|integration)|scenes|scenes/'+ID+'(?:/plats)?|companies|companies/new|companies/'+ID+'(?:/(?:settings|team|urval))?|dealers/'+ID+'/(?:karta|rost|anvands))$');
// Sidornas egna val i adressen. Sidan är det viktiga: ett okänt eller ogiltigt val tas bort, det fäller aldrig returen.
const nextQuery=new Set(['filter','q','spelbord','sko','flik','panel','tool','operator','table','composition','lane','dealer','game']);
function nextPageReturn(path,search) {
  const kept=new URLSearchParams();
  for(const [key,item] of new URLSearchParams(search))if(nextQuery.has(key)&&!kept.has(key)&&item&&item.length<=120&&!/[\x00-\x1f\x7f]/.test(item))kept.set(key,item);
  return path+(kept.size?'?'+kept:'');
}
export const isDesignPreviewPage=path=>typeof path==='string'&&(designPreviewPages.has(path)||navPages.test(path)||nextPages.test(path));
export function designPreviewReturnTo(value) {
  if(typeof value!=='string'||value.length>2048||/[\\#\x00-\x20]/.test(value)||value.startsWith('//'))return null;
  const target=value.startsWith('/admin-app/')?value.slice('/admin-app'.length):value;
  const [path,search]=target.split('?');
  if(target.split('?').length>2||!(path==='/admin'||path==='/admin/lobby'||path==='/admin/material-library'||path.startsWith('/admin/')&&isDesignPreviewPage(path.slice(7))))return null;
  // Admins sidor behåller sina egna val. Dealerns sida och dealerlistan (/admin/dealers, /admin/dealers/<id>) och de
  // pensionerade adresserna går genom den gamla kartan nedan, som bär klippkartans sammanhang vidare och är sträng.
  if(nextPages.test(path.slice(7)))return nextPageReturn(path,search);
  const allowed=new Set(['operator','room','table','composition','lane','dealer','game','event','variant','situation','view','tab','tool','role','category','panel','family','flik','verktyg','filter']);
  const query=new URLSearchParams(search),seen=new Set();
  for(const [key,item] of query){if(!allowed.has(key)||seen.has(key)||!(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/).test(item))return null;seen.add(key);}
  return adminDocumentHref(path+(query.size?'?'+query:''));
}
