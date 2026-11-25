// The live session log's viewer (sessionlog.html, Kevin 23 Nov): asks the server for new rows about once a second and
// shows them, the serious ones in red. A file of its own: the game's pages may not run inline scripts (CSP script-src 'self').
const $ = (id) => document.getElementById(id);
const rows = $('rows'), all = [];
let after = 0, stills = 0, errs = 0, janks = 0, lipF = 0, lipH = 0;
const sec = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
const time = (t) => { const d = new Date(t); return d.toLocaleTimeString('sv-SE', { hour12: false }) + '.' + String(d.getMilliseconds()).padStart(3, '0').slice(0, 1); };
const dealing = (s) => /delar|deal/i.test(s ?? '');
// what a row says, and how serious it is: '' | warn | bad
function say(e) {
  switch (e.k) {
    case 'open': return [`öppnade bordet · ${e.browser} · ${e.w}×${e.h}${e.frame ? ' · i Klippstudio' : ''}`, ''];
    case 'visible': return [e.on ? 'fliken visas igen' : 'fliken gömd (inget spelas)', ''];
    case 'status': return [`status: ${e.text || '(tom)'}`, ''];
    case 'click': return [`klick: ${e.what}`, ''];
    case 'clip': return [`klipp: ${e.clip}${e.rate ? ` (${String(e.rate).replace('.', ',')}x)` : ''}`, ''];
    case 'loading': return [e.on ? `laddningsskärmen UPPE${e.lage ? ` (${e.lage})` : ''}` : 'laddningsskärmen borta', e.on ? 'warn' : ''];
    case 'still': case 'stillnow': {
      const hard = e.ms >= 800 && (e.deal || dealing(e.status) || e.speaking);
      const head = e.k === 'stillnow' ? `står still sedan ${sec(e.ms)}` : `STOD STILL ${sec(e.ms)}`;
      return [`${head} på ${e.clip}${e.ended ? ' (klippet slut)' : ''} · ${e.deal ? 'mitt i given' : 'status: ' + (e.status || '–')}${e.speaking ? ' · hon pratade' : ''}`, hard ? 'bad' : e.ms >= 1500 ? 'warn' : ''];
    }
    case 'lip': {
      const off = e.offs ? ' · lånad från annan bildruta: ' + Object.entries(e.offs).map(([k, n]) => `${k} (${n})`).join(', ') : '';
      const far = e.offs && Object.keys(e.offs).some((k) => Math.abs(parseInt(k, 10)) >= 2);
      const miss = e.saknas ? ` · MUN SAKNAS på ${e.saknas} rutor${e.why ? ': ' + e.why.join(' | ') : ''}` : '';
      return [`läppsynk: mun på ${e.hits} rutor${e.paus ? `, paus ${e.paus}` : ''}${miss}${off}`, e.saknas >= 5 || far ? 'bad' : e.saknas || e.offs ? 'warn' : ''];
    }
    case 'frame': {
      // the mouth's frame against the frame on screen only says something where the page cannot take exact video frames (vf false)
      const lead = e.vf ? {} : e.lead ?? {}, tot = Object.values(lead).reduce((a, b) => a + b, 0), right = lead['0'] ?? 0;
      const off = Object.entries(lead).filter(([k]) => k !== '0').map(([k, n]) => `${k > 0 ? '+' : ''}${k} ruta: ${n}`).join(', ');
      const mouth = e.vf ? ' · exakta bildrutor' : tot ? ` · munnens ruta rätt ${Math.round(100 * right / tot)} %${off ? ` (${off})` : ''}` : '';
      const kort = e.kort && Object.keys(e.kort).length ? ' · kort ' + Object.entries(e.kort).filter(([, c]) => typeof c === 'string').map(([take, c]) => { const [f, v, u] = c.split('/').map(Number); return `${take.split('/').pop()}: ${f} följda${v ? `, ${v} vilande` : ''}${u ? `, ${u} utan kort` : ''}`; }).join('; ') : '';
      const rect = e.rectN ? ` · munruta mot arbetarens: ${e.rect} px` : '';
      const lvl = (e.tapp ?? 0) >= 8 || (tot >= 20 && right / tot < .7) || (e.rect ?? 0) >= 6 ? 'bad' : (e.tapp ?? 0) >= 3 || (tot >= 20 && right / tot < .9) || (e.rect ?? 0) >= 4 ? 'warn' : '';
      return [`bildrutor: ${e.bilder} visade${e.tapp ? `, ${e.tapp} TAPPADE` : ''} · ${e.clip}${mouth}${kort}${rect}`, lvl];
    }
    case 'err': return [`SERVERFEL (${e.level ?? 'error'}): ${[e.service, e.area ?? e.fn, e.event ?? e.kind].filter(Boolean).join(' / ')} ${e.reason ?? e.message ?? e.text ?? ''}${e.route ?? e.path ? ` · ${e.route ?? e.path}` : ''}${e.where ? ` · ${e.where}` : ''}`, e.level === 'warn' || e.level === 'warning' ? 'warn' : 'bad'];
    case 'db': {
      const { seq, at, t, src, k, s, type, round, ...f } = e;
      const facts = Object.entries(f).filter(([, v]) => v !== '' && v != null).map(([a, v]) => `${a} ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ');
      return [`databas: ${type}${round ? ` (runda ${round})` : ''}${facts ? ' · ' + facts : ''}`, ''];
    }
    case 'jank': return [`hack: sidan låste sig ${e.ms} ms`, e.ms >= 300 ? 'bad' : 'warn'];
    case 'fps': return [e.low ? `låg bildfrekvens: ${e.fps} per sekund` : `bildfrekvensen är normal igen (${e.fps} per sekund)`, e.low ? 'warn' : ''];
    case 'error': return [`FEL: ${e.what}${e.el ? ` <${e.el}> ${e.src ?? ''}` : e.src ? ` (${e.src}:${e.line ?? ''})` : ''}`, 'bad'];
    case 'server': { const bad = /fel|kopplade ner|svarar inte|misslyckades|error|refused|för långsam/i.test(e.text ?? ''); return [`server: ${e.text}`, bad && !/RunPod svarar inte|endpoint not found/.test(e.text) ? 'bad' : '']; }
    default: return [`${e.k}: ${JSON.stringify(e).slice(0, 200)}`, ''];
  }
}
function shown(e, lvl) {
  const s = $('session').value;
  if (s && e.src !== 'server' && e.s !== s) return false;
  if (e.k === 'db' && !$('db').checked) return false;
  if (e.k === 'frame' && !lvl && !$('frames').checked) return false;
  // the server's line per rendered call and its warm-up of calls: many and seldom wanted
  if (e.src === 'server' && !lvl && !$('lines').checked && /klar, första bit|förvärmning|RunPod svarar inte|endpoint not found/.test(e.text ?? '')) return false;
  if ($('only').checked && !lvl && !['status', 'click', 'open', 'loading'].includes(e.k)) return false;
  return true;
}
function row(e) {
  let msg, lvl; try { [msg, lvl] = say(e); } catch { msg = `${e.k}: ${JSON.stringify(e).slice(0, 200)}`; lvl = ''; }
  const d = document.createElement('div');
  d.className = `r k-${e.k}${lvl ? ' lvl-' + lvl : ''}`; d.hidden = !shown(e, lvl); d._e = e; d._lvl = lvl;
  const c = (cls, txt) => { const x = document.createElement('span'); x.className = cls; x.textContent = txt; return x; };
  d.append(c('t', time(e.t ?? e.at)), c('w', e.src === 'server' ? 'servern' : `${e.s || '?'} · ${e.lay || ''} · ${e.who || ''}`), c('m', msg));
  return d;
}
function take(events) {
  if (!events.length) return;
  $('empty')?.remove();
  const frag = document.createDocumentFragment();
  for (const e of events) {
    all.push(e);
    if (e.k === 'still') { try { const [, l] = say(e); if (l === 'bad') stills++; } catch {} }
    if (e.k === 'error' || (e.k === 'err' && e.level !== 'warn' && e.level !== 'info')) errs++;
    if (e.k === 'jank') janks++;
    if (e.k === 'lip') { lipF += e.hits + (e.saknas ?? 0); lipH += e.hits; }
    if (e.src !== 'server' && e.s && ![...$('session').options].some((o) => o.value === e.s)) $('session').add(new Option(e.s, e.s));
    frag.append(row(e));
  }
  rows.append(frag);
  while (rows.children.length > 2500) rows.firstChild.remove();
  $('nStill').textContent = stills; $('nErr').textContent = errs; $('nJank').textContent = janks;
  $('lip').textContent = lipF > 0 ? Math.round(100 * lipH / lipF) + ' %' : '–';
  if ($('follow').checked) scrollTo(0, document.body.scrollHeight);
}
const refilter = () => { for (const d of rows.children) if (d._e) d.hidden = !shown(d._e, d._lvl); if ($('follow').checked) scrollTo(0, document.body.scrollHeight); };
$('session').onchange = refilter; $('only').onchange = refilter; $('lines').onchange = refilter; $('db').onchange = refilter; $('frames').onchange = refilter;
$('clear').onclick = () => { rows.replaceChildren(); stills = errs = janks = lipF = lipH = 0; take([]); $('nStill').textContent = $('nErr').textContent = $('nJank').textContent = '0'; $('lip').textContent = '–'; };
async function poll() {
  try {
    const r = await fetch(`/api/sessionlog?after=${after}`, { cache: 'no-store' });
    if (r.status === 404) { $('live').textContent = 'loggen är avstängd på servern'; }
    else { const j = await r.json(); if (j.seq < after) after = 0; else { take(j.events ?? []); after = j.seq ?? after; } $('live').textContent = 'live'; $('live').style.color = 'var(--green)'; }
  } catch { $('live').textContent = 'servern svarar inte'; $('live').style.color = 'var(--red)'; }
  setTimeout(poll, 700);
}
poll();
