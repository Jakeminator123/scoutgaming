// "Build your table" for visitors without a back office sign-in (John G.'s demo-site spec section 02; Kevin via Support
// 18 Nov). Decisions (Scout-Gaming 18 Nov), noted as deviations from the spec:
//  - dealers: only the two the game has, Astrid (astrid2) and Paow (server/studio-tables.mjs DEALER_LANGS);
//  - dealer language: only what the chosen dealer speaks (Astrid English, Paow English and Swedish);
//  - felt: Privé (the game's own felt, the default), Emerald Club, Privé Navy (the game's "midnight"), Midnight Burgundy
//    (the game's "burgundy"); no Graphite;
//  - Launch builds no table on the server: it seats the visitor at the demo's open tables (Paow desk 164 / mobile 167,
//    Astrid desk 174 / mobile 168) with the room and language as URL parameters (per viewer); the felt goes into the
//    game's own per-table choice (table-style.js) and the logo into this tab's session (studio-table.js), both per viewer.
import { prepareLogo } from '/felt-logo.js';
import { sendFeedback, resultNodes, validEmail } from '/demo-feedback.js';

const FELTS = { prive: { c: null, sw: '#1c1e21' }, emerald: { c: '#125c43' }, midnight: { c: '#213e70' }, burgundy: { c: '#70253c' } };
const DEALERS = {
  astrid2: { name: 'Astrid', thumb: '/studio/assets/astrid2.jpg', cut: '/studio/assets/cut-astrid2.png', mask: '/studio/assets/felt-mask-astrid2-v2.png', langs: ['en'], desk: 'prive-blackjack-174', mobile: 'prive-blackjack-168' },
  paow: { name: 'Paow', thumb: '/studio/assets/paow.jpg', cut: '/studio/assets/cut-paow.png', mask: '/studio/assets/felt-mask-paow-v2.png', langs: ['en', 'sv'], desk: 'prive-blackjack-164', mobile: 'prive-blackjack-167' },
};
// Review 18 Nov (root·4292, item 1): the builder never changes a shared table's language (a lang= that differs from the
// table's makes the page ask the table to switch, for everyone at it). Each language has its own open tables, and the
// launch carries that table's own language. Swedish: Paow's Swedish table prive-blackjack-16 (Scout-Gaming 18 Nov),
// for desktop and phones (layout=mobile on a phone).
const LANG_TABLES = {
  paow: { sv: { desk: 'prive-blackjack-16', mobile: 'prive-blackjack-16' } },
};
const ROOMS = ['darkhall', 'mahogany', 'golden', 'azure'];
const DEALER_LANGS = { en: 'English', sv: 'Svenska' };
const GREETING = { en: 'Welcome to the table. Place your bets, please.', sv: 'Välkommen till bordet. Placera era insatser.' };

// Interface strings. English is the source; Swedish, Spanish and Portuguese are first drafts (spec: native review TODO).
const I = {
  en: { feedback: 'Feedback', rlTitle: 'Roulette builder coming', rlText: 'For now the roulette opens on our standard table.', rlPlay: 'Play roulette', book: 'Book a call', games: '← Games', desktop: 'Desktop', mobile: 'Mobile', kicker: 'BLACKJACK · BUILD YOUR TABLE',
    sFelt: 'Table colour', sDealer: 'Dealer', sRoom: 'Room', sLang: 'Dealer language', sLogo: 'Your logo', launch: 'Launch table',
    logoPick: 'Upload PNG or SVG', logoHint: 'Transparent background recommended. JPG and WebP work too.', remove: 'Remove',
    logoBad: 'That file could not be read as an image.', logoBig: 'That logo is too large. Try a smaller PNG or SVG.',
    felt: { prive: 'Privé', emerald: 'Emerald Club', midnight: 'Privé Navy', burgundy: 'Midnight Burgundy' },
    room: { darkhall: 'Dark Hall', mahogany: 'Mahogany Privé', golden: 'Golden Salon', azure: 'Azure Venue' },
    noLogo: 'no logo', prepared: 'Prepared for', table: 'Blackjack',
    fbTitle: 'Send feedback', fbEmail: 'Email', fbMsg: 'Your feedback', cancel: 'Cancel', send: 'Send',
    errEmail: 'Enter a valid email address.', errMsg: 'Write a few words of feedback.', thanks: 'Thanks. We got it. We’ll reply to {email} if we have questions.', fallback: 'Your mail app should open. If it didn’t, email us at {address}.', failed: 'Your message could not be sent. Please try again in a moment.' },
  sv: { feedback: 'Feedback', rlTitle: 'Byggaren för roulette kommer snart', rlText: 'Tills vidare öppnar rouletten vid vårt standardbord.', rlPlay: 'Spela roulette', book: 'Boka ett samtal', games: '← Spel', desktop: 'Dator', mobile: 'Mobil', kicker: 'BLACKJACK · BYGG DITT BORD',
    sFelt: 'Bordsfärg', sDealer: 'Dealer', sRoom: 'Rum', sLang: 'Dealerns språk', sLogo: 'Din logga', launch: 'Starta bordet',
    logoPick: 'Ladda upp PNG eller SVG', logoHint: 'Genomskinlig bakgrund rekommenderas. JPG och WebP fungerar också.', remove: 'Ta bort',
    logoBad: 'Filen kunde inte läsas som en bild.', logoBig: 'Loggan är för stor. Prova en mindre PNG eller SVG.',
    felt: { prive: 'Privé', emerald: 'Emerald Club', midnight: 'Privé Navy', burgundy: 'Midnight Burgundy' },
    room: { darkhall: 'Dark Hall', mahogany: 'Mahogany Privé', golden: 'Golden Salon', azure: 'Azure Venue' },
    noLogo: 'ingen logga', prepared: 'Förberett för', table: 'Blackjack',
    fbTitle: 'Skicka feedback', fbEmail: 'E-post', fbMsg: 'Din feedback', cancel: 'Avbryt', send: 'Skicka',
    errEmail: 'Ange en giltig e-postadress.', errMsg: 'Skriv några ord.', thanks: 'Tack, vi har fått det. Vi svarar till {email} om vi har frågor.', fallback: 'Ditt mejlprogram bör öppnas. Om det inte gör det, mejla oss på {address}.', failed: 'Meddelandet kunde inte skickas. Försök igen om en stund.' },
  es: { feedback: 'Comentarios', rlTitle: 'El creador de ruleta llegará pronto', rlText: 'Por ahora la ruleta se abre en nuestra mesa estándar.', rlPlay: 'Jugar a la ruleta', book: 'Reservar una llamada', games: '← Juegos', desktop: 'Escritorio', mobile: 'Móvil', kicker: 'BLACKJACK · CREA TU MESA',
    sFelt: 'Color de la mesa', sDealer: 'Crupier', sRoom: 'Sala', sLang: 'Idioma del crupier', sLogo: 'Tu logo', launch: 'Abrir mesa',
    logoPick: 'Sube un PNG o SVG', logoHint: 'Se recomienda fondo transparente. También JPG y WebP.', remove: 'Quitar',
    logoBad: 'No se pudo leer el archivo como imagen.', logoBig: 'El logo es demasiado grande. Prueba un PNG o SVG más pequeño.',
    felt: { prive: 'Privé', emerald: 'Emerald Club', midnight: 'Privé Navy', burgundy: 'Midnight Burgundy' },
    room: { darkhall: 'Dark Hall', mahogany: 'Mahogany Privé', golden: 'Golden Salon', azure: 'Azure Venue' },
    noLogo: 'sin logo', prepared: 'Preparado para', table: 'Blackjack',
    fbTitle: 'Enviar comentarios', fbEmail: 'Correo', fbMsg: 'Tus comentarios', cancel: 'Cancelar', send: 'Enviar',
    errEmail: 'Introduce un correo válido.', errMsg: 'Escribe unas palabras.', thanks: 'Gracias, lo hemos recibido. Responderemos a {email} si tenemos preguntas.', fallback: 'Debería abrirse tu aplicación de correo. Si no, escríbenos a {address}.', failed: 'No se pudo enviar el mensaje. Inténtalo de nuevo en un momento.' },
  pt: { feedback: 'Feedback', rlTitle: 'O criador de roleta chega em breve', rlText: 'Por agora a roleta abre na nossa mesa padrão.', rlPlay: 'Jogar roleta', book: 'Marcar uma chamada', games: '← Jogos', desktop: 'Computador', mobile: 'Telemóvel', kicker: 'BLACKJACK · CRIE A SUA MESA',
    sFelt: 'Cor da mesa', sDealer: 'Dealer', sRoom: 'Sala', sLang: 'Idioma do dealer', sLogo: 'O seu logótipo', launch: 'Abrir mesa',
    logoPick: 'Carregue um PNG ou SVG', logoHint: 'Fundo transparente recomendado. JPG e WebP também funcionam.', remove: 'Remover',
    logoBad: 'Não foi possível ler o ficheiro como imagem.', logoBig: 'O logótipo é demasiado grande. Experimente um PNG ou SVG menor.',
    felt: { prive: 'Privé', emerald: 'Emerald Club', midnight: 'Privé Navy', burgundy: 'Midnight Burgundy' },
    room: { darkhall: 'Dark Hall', mahogany: 'Mahogany Privé', golden: 'Golden Salon', azure: 'Azure Venue' },
    noLogo: 'sem logótipo', prepared: 'Preparado para', table: 'Blackjack',
    fbTitle: 'Enviar feedback', fbEmail: 'Email', fbMsg: 'O seu feedback', cancel: 'Cancelar', send: 'Enviar',
    errEmail: 'Introduza um email válido.', errMsg: 'Escreva algumas palavras.', thanks: 'Obrigado, recebemos. Respondemos para {email} se tivermos perguntas.', fallback: 'A sua aplicação de email deve abrir. Se não abrir, escreva-nos para {address}.', failed: 'Não foi possível enviar a mensagem. Tente novamente daqui a pouco.' },
};

const $ = s => document.querySelector(s);
const store = {
  get(k, area = localStorage) { try { return JSON.parse(area.getItem(k)); } catch { return null; } },
  set(k, v, area = localStorage) { try { area.setItem(k, JSON.stringify(v)); } catch {} },
};
const KEY = 'scout-demo-build';
const phone = () => matchMedia('(max-width: 820px)').matches;
const saved = store.get(KEY) ?? {};
const st = {
  felt: FELTS[saved.felt] ? saved.felt : 'prive',
  dealer: DEALERS[saved.dealer] ? saved.dealer : 'paow',
  room: ROOMS.includes(saved.room) ? saved.room : 'mahogany',
  lang: saved.lang ?? 'en',
  logo: typeof saved.logo === 'string' && saved.logo.startsWith('data:image/') ? saved.logo : '',
  logoName: saved.logoName ?? '',
  logoRemoved: Boolean(saved.logoRemoved),
  view: phone() ? 'mobile' : (saved.view === 'mobile' ? 'mobile' : 'desk'),
};
let link = null;   // a personal link's config (company, name, logo, lang)
let ui = 'en';

// interface language: ?lang= wins, then the personal link's, then the visitor's earlier choice (shared with the start page)
const q = new URLSearchParams(location.search);
function pickUi(linkLang) {
  const asked = q.get('lang');
  if (I[asked]) return asked;
  let mine = null; try { mine = localStorage.getItem('scout-demo-lang'); } catch {}
  if (I[mine]) return mine;
  return I[linkLang] ? linkLang : 'en';
}
function applyUi(l) {
  ui = l; document.documentElement.lang = l; $('#uiLang').value = l;
  document.querySelectorAll('[data-i]').forEach(el => { const t = I[l][el.dataset.i]; if (typeof t === 'string') el.textContent = t; });
  try { localStorage.setItem('scout-demo-lang', l); } catch {}
  buildOptions(); render();
}

// Options: four per choice where the game has four (felt, room); the dealers and languages the game has.
function opt(group, val, label, extra = {}) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'opt' + (extra.pic ? ' pic' : ''); b.dataset.k = group; b.dataset.val = val;
  b.setAttribute('role', 'radio');
  if (extra.pic) { const img = new Image(); img.src = extra.pic; img.alt = ''; img.loading = 'lazy'; b.append(img); }
  if (extra.sw) { const s = document.createElement('i'); s.className = 'sw'; s.style.background = extra.sw; b.append(s); }
  const t = document.createElement('span'); t.textContent = label; b.append(t);
  b.addEventListener('click', () => { st[group] = val; if (group === 'dealer' && !DEALERS[val].langs.includes(st.lang)) st.lang = 'en'; render(); });
  return b;
}
function buildOptions() {
  const T = I[ui];
  const fill = (id, nodes, label) => { const box = $(id); box.replaceChildren(...nodes); box.setAttribute('role', 'radiogroup'); box.setAttribute('aria-label', label); };
  fill('#optFelt', Object.keys(FELTS).map(k => opt('felt', k, T.felt[k], { sw: FELTS[k].c ?? FELTS[k].sw })), T.sFelt);
  fill('#optDealer', Object.entries(DEALERS).map(([k, d]) => opt('dealer', k, d.name, { pic: d.thumb })), T.sDealer);
  fill('#optRoom', ROOMS.map(r => opt('room', r, T.room[r], { pic: `/media/dealers/rooms-v2/${r}-thumb.jpg` })), T.sRoom);
  fill('#optLang', Object.entries(DEALER_LANGS).map(([k, n]) => opt('lang', k, n)), T.sLang);
}

// The preview: the room and the dealer as the game's Table Studio draws them (public/studio), the felt recoloured through
// the dealer's felt mask ('color' then 'soft-light' at .55, as the game's table-style.js), the logo prepared like the game
// prepares an operator logo (felt-logo.js).
function swap(img, src) {
  if (img.getAttribute('src') === src) return;
  if (!img.getAttribute('src')) { img.src = src; return; }
  img.classList.add('fading');
  const n = new Image(); n.onload = n.onerror = () => { img.src = src; img.classList.remove('fading'); }; n.src = src;
}
const masks = {};
function paintFelt(src, colour) {
  for (const id of ['#feltC', '#feltS']) $(id).classList.toggle('off', !colour);
  if (!colour) return;
  const draw = img => { for (const id of ['#feltC', '#feltS']) { const x = $(id).getContext('2d'); x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, 720, 1280); x.drawImage(img, 0, 0, 720, 1280); x.globalCompositeOperation = 'source-in'; x.fillStyle = colour; x.fillRect(0, 0, 720, 1280); } };
  if (masks[src]?.complete) draw(masks[src]); else { const i = masks[src] = new Image(); i.onload = () => draw(i); i.src = src; }
}
let look = { src: null, p: null };
function showLogo() {
  const lg = st.logo, fl = $('#feltLogo'), pl = $('#pillLogo');
  fl.hidden = pl.hidden = !lg; $('#stage').classList.toggle('has-logo', Boolean(lg)); $('#pillSlash').hidden = Boolean(lg);
  if (!lg) return;
  const set = p => { if (look.src !== lg) return; fl.src = p?.felt ?? lg; pl.src = p?.header ?? lg; };
  if (look.src === lg) { if (look.p) set(look.p); return; }
  look = { src: lg, p: null };
  prepareLogo(lg).then(p => { if (look.src === lg) { look.p = p; set(p); } }).catch(() => set(null));
}
function render() {
  const T = I[ui], d = DEALERS[st.dealer];
  if (!d.langs.includes(st.lang) || (st.lang !== 'en' && !LANG_TABLES[st.dealer]?.[st.lang])) st.lang = 'en';
  document.querySelectorAll('#optLang .opt').forEach(o => { o.hidden = !d.langs.includes(o.dataset.val) || (o.dataset.val !== 'en' && !LANG_TABLES[st.dealer]?.[o.dataset.val]); });
  document.querySelectorAll('.opt[data-k]').forEach(o => o.setAttribute('aria-checked', String(st[o.dataset.k] === o.dataset.val)));
  const frame = $('#frame'); frame.className = 'frame ' + st.view;
  document.querySelectorAll('.seg [data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === st.view)));
  swap($('#wideImg'), `/media/dealers/rooms-wide/${st.room}.jpg`);
  swap($('#roomImg'), `/studio/assets/rooms/${st.room}-v2-720.png`);
  swap($('#dealerImg'), d.cut);
  paintFelt(d.mask, FELTS[st.felt].c);
  for (const id of ['#wideFeltC', '#wideFeltS']) { const el = $(id); el.classList.toggle('off', !FELTS[st.felt].c); if (FELTS[st.felt].c) el.style.setProperty('--felt', FELTS[st.felt].c); }
  showLogo();
  $('#pillName').textContent = (link?.company ? link.company + ' ' : 'Scout ') + T.table;
  $('#bubble').textContent = `${d.name}: ${GREETING[st.lang]}`;
  $('#summary').textContent = [T.felt[st.felt], d.name, T.room[st.room], DEALER_LANGS[st.lang], st.logo ? (st.logoName || 'logo') : T.noLogo].join(' · ');
  // the logo row
  $('#logoThumb').hidden = $('#logoRemove').hidden = !st.logo;
  if (st.logo) { $('#logoThumb').src = st.logo; $('#logoName').textContent = st.logoName || 'logo'; } else $('#logoName').textContent = T.logoPick;
  // the personal link's header pill
  const pr = $('#prepared');
  pr.hidden = !link?.company;
  if (link?.company) { const t = $('#preparedText'); t.textContent = T.prepared + ' '; const b = document.createElement('strong'); b.textContent = link.company; t.append(b); $('#preparedLogo').hidden = !link.logo; if (link.logo) $('#preparedLogo').src = link.logo; }
  $('#launch').href = launchUrl();
  $('#backGames').href = link ? '/#d=' + encodeURIComponent(link.slug) : '/';
  store.set(KEY, { felt: st.felt, dealer: st.dealer, room: st.room, lang: st.lang, view: st.view, logo: st.logo, logoName: st.logoName, logoRemoved: st.logoRemoved });
}

// Launch: the open demo table for this dealer and layout (phones always the mobile one), with the room and language.
// the table this choice opens: the dealer's table in the chosen language; desktop visitors always the desk table and
// phones the mobile one (the Desktop | Mobile toggle switches only the preview, as the spec says; review item 10)
function tableOf() {
  const d = DEALERS[st.dealer], mobile = phone(), byLang = LANG_TABLES[st.dealer]?.[st.lang];
  return { slug: byLang ? (mobile ? byLang.mobile : byLang.desk) : (mobile ? d.mobile : d.desk), mobile };
}
function launchUrl() {
  const { slug, mobile } = tableOf();
  const p = new URLSearchParams({ dealer: st.dealer, room: st.room, lang: st.lang, session: slug, table: slug });
  if (mobile) p.set('layout', 'mobile');
  return '/?' + p;
}
$('#launch').addEventListener('click', () => {
  const { slug } = tableOf();
  // the felt: the game's own per-table pick (table-style.js reads it before the table's default)
  store.set('astrid-table-style:' + slug, { preset: st.felt, color: FELTS[st.felt].c, shape: 'original' });
  // the logo: this tab only (studio-table.js shows it in place of the table's own); none clears an earlier one
  try { if (st.logo) sessionStorage.setItem('scout-demo-logo', JSON.stringify({ logo: st.logo, name: link?.company || '' })); else sessionStorage.removeItem('scout-demo-logo'); } catch {}
  $('#launch').href = launchUrl();
});

// Logo upload: rasterised to a PNG of at most 600 px (an SVG too), under 380 KB (WebP or smaller as needed), like Table Studio.
function setLogo(src, name) {
  const err = $('#logoErr'); err.textContent = '';
  const i = new Image();
  i.onload = () => {
    let w = i.naturalWidth || 600, h = i.naturalHeight || 300; const k = Math.min(1, 600 / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k);
    let out;
    try {
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(i, 0, 0, w, h);
      out = c.toDataURL('image/png');
      if (out.length > 380000) out = c.toDataURL('image/webp', .9);
      if (out.length > 380000) { const s = document.createElement('canvas'), k2 = 360 / Math.max(w, h); s.width = Math.round(w * k2); s.height = Math.round(h * k2); s.getContext('2d').drawImage(i, 0, 0, s.width, s.height); out = s.toDataURL('image/webp', .85); }
    } catch { out = null; }
    if (!out || !/^data:image\/(png|webp|jpeg)/.test(out)) { err.textContent = I[ui].logoBad; return; }
    if (out.length > 400000) { err.textContent = I[ui].logoBig; return; }
    st.logo = out; st.logoName = String(name).slice(0, 60); st.logoRemoved = false; render();
  };
  i.onerror = () => { err.textContent = I[ui].logoBad; };
  i.src = src;
}
const readFile = f => { if (!f || !/^image\//.test(f.type)) { $('#logoErr').textContent = I[ui].logoBad; return; } const r = new FileReader(); r.onload = () => setLogo(r.result, f.name); r.readAsDataURL(f); };
$('#logoFile').addEventListener('change', e => { readFile(e.target.files[0]); e.target.value = ''; });
const drop = $('#drop');
for (const t of ['dragenter', 'dragover']) drop.addEventListener(t, e => e.preventDefault());
drop.addEventListener('drop', e => { e.preventDefault(); readFile(e.dataTransfer.files[0]); });
$('#logoRemove').addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); st.logo = ''; st.logoName = ''; st.logoRemoved = true; render(); });

document.querySelectorAll('.seg [data-view]').forEach(b => b.addEventListener('click', () => { st.view = b.dataset.view; render(); }));
matchMedia('(max-width: 820px)').addEventListener('change', () => { if (phone()) st.view = 'mobile'; render(); });
$('#uiLang').addEventListener('change', e => applyUi(e.target.value));

// Feedback (spec section 04): root's POST /api/demo/feedback through demo-feedback.js, with the context the spec asks for
// (game, table config, UI language, personal-link slug); the mail app and the address only when it was not sent.
const dlg = $('#feedback');
$('#feedbackBtn').addEventListener('click', () => { $('#fbErr').textContent = ''; dlg.showModal(); });
$('#fbCancel').addEventListener('click', () => dlg.close());
$('#feedbackForm').addEventListener('submit', async e => {
  e.preventDefault();
  const T = I[ui], email = $('#fbEmail').value.trim(), msg = $('#fbText').value.trim();
  if (!validEmail(email)) { $('#fbErr').textContent = T.errEmail; return; }
  if (msg.length < 3) { $('#fbErr').textContent = T.errMsg; return; }
  const { slug } = tableOf();
  const result = await sendFeedback({ email, text: msg, context: { game: 'builder', table: `${slug} · ${st.felt}, ${st.dealer}, ${st.room}, ${st.lang}${st.logo ? ', logo' : ''}`, ui, slug: link?.slug, url: location.href } });
  const f = $('#feedbackForm'), h = document.createElement('h3'), row = document.createElement('div'), ok = document.createElement('button');
  h.textContent = T.fbTitle; row.className = 'row'; ok.type = 'button'; ok.className = 'pill primary'; ok.textContent = 'OK'; ok.onclick = () => dlg.close();
  row.append(ok); f.replaceChildren(h, ...resultNodes(result, T, email), row);
});

// A personal link (/d/<slug> -> start page -> here with ?d= or #d=): its company, name, logo and language.
async function loadLink() {
  const slug = q.get('d') ?? new URLSearchParams(location.hash.slice(1)).get('d');
  if (!slug || !/^[a-z0-9-]{3,48}$/.test(slug)) return null;
  try { const r = await fetch('/api/demo/link?slug=' + encodeURIComponent(slug)); return r.ok ? await r.json() : null; } catch { return null; }
}
// Review item 2: the roulette has no builder yet (Scout-Gaming 18 Nov: the start page hides its button); a visitor who
// reaches /build/?game=roulette is told so and sent on to the roulette or back to the games.
if (q.get('game') === 'roulette') document.body.classList.add('no-roulette');
link = await loadLink();
try { if (link) sessionStorage.setItem('scout-demo-link', link.slug); } catch {}
// "Customise table" in the game (demo-menu.js) comes back with that table's dealer and room
if (DEALERS[q.get('dealer')]) st.dealer = q.get('dealer');
if (ROOMS.includes(q.get('room'))) st.room = q.get('room');
if (DEALER_LANGS[q.get('lang')] && DEALERS[st.dealer].langs.includes(q.get('lang'))) st.lang = q.get('lang');
if (link?.logo && !st.logo && !st.logoRemoved) { st.logo = link.logo; st.logoName = link.company || 'logo'; }
applyUi(pickUi(link?.lang));
