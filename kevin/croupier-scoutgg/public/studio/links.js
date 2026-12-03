// Personal demo links, the internal tool (/studio/links; API /api/demo/links needs a back office sign-in).
const $ = s => document.querySelector(s);
let logo = '';

async function list() {
  const r = await fetch('/api/demo/links', { credentials: 'same-origin' });
  if (r.status === 401) { $('#signin').hidden = false; return; }
  if (!r.ok) { $('#signin').hidden = false; $('#signin').firstChild.textContent = (await r.json().catch(() => ({}))).error ?? 'Not available.'; return; }
  $('#form').hidden = $('#listBox').hidden = false;
  const { links } = await r.json(), tb = $('#list');
  tb.replaceChildren(...links.map(l => {
    const tr = document.createElement('tr'), url = `${location.origin}/d/${l.slug}`;
    const cell = (v, code) => { const td = document.createElement('td'); if (code) { const c = document.createElement('code'); c.textContent = v; td.append(c); } else td.textContent = v; return td; };
    const act = document.createElement('td'), copy = document.createElement('button'), del = document.createElement('button');
    copy.type = del.type = 'button'; copy.className = del.className = 'pill small ghost'; copy.textContent = 'Copy'; del.textContent = 'Delete';
    copy.onclick = () => navigator.clipboard?.writeText(url).then(() => { copy.textContent = 'Copied'; setTimeout(() => copy.textContent = 'Copy', 1500); });
    del.onclick = async () => { if (!confirm(`Delete ${url}? It stops working for the prospect.`)) return; await fetch('/api/demo/links?slug=' + encodeURIComponent(l.slug), { method: 'DELETE', credentials: 'same-origin' }); list(); };
    act.append(copy, del);
    tr.append(cell(url, true), cell(l.company || '–'), cell(l.name || '–'), cell(l.lang.toUpperCase()), cell(String(l.opens)), act);
    return tr;
  }));
}

// a logo is rasterised to a PNG of at most 600 px (SVG included), under 380 KB, like the builder and Table Studio
$('#logo').addEventListener('change', e => {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => { const i = new Image(); i.onload = () => {
    let w = i.naturalWidth || 600, h = i.naturalHeight || 300; const k = Math.min(1, 600 / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(i, 0, 0, w, h);
    let out = c.toDataURL('image/png'); if (out.length > 380000) out = c.toDataURL('image/webp', .85);
    logo = out; $('#logoThumb').src = out; $('#logoThumb').hidden = false; $('#logoName').textContent = f.name;
  }; i.onerror = () => { $('#err').textContent = 'That file could not be read as an image.'; }; i.src = r.result; };
  r.readAsDataURL(f);
});
$('#form').addEventListener('submit', async e => {
  e.preventDefault(); $('#err').textContent = '';
  const r = await fetch('/api/demo/links', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company: $('#company').value, name: $('#name').value, lang: $('#lang').value, logo }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { $('#err').textContent = j.error ?? 'Could not create the link.'; return; }
  $('#form').reset(); logo = ''; $('#logoThumb').hidden = true; $('#logoName').textContent = 'Company logo (PNG or SVG)';
  list();
});
list();
