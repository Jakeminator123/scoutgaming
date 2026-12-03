// The in-game menu's "Customise table" and "Feedback" (John G.'s demo-site spec, section 03 menu: Settings ·
// Customise table · Send feedback; review 18 Nov item 5). Customise table goes back to the builder with this table's
// dealer and room (the builder keeps the rest of the visitor's choices); Feedback sends through root's
// /api/demo/feedback (demo-feedback.js), with the mail app as the fallback.
import { sendFeedback, resultNodes, validEmail } from './demo-feedback.js';

const q = new URLSearchParams(location.search);
let ui = 'en'; try { ui = localStorage.getItem('scout-demo-lang') || 'en'; } catch {}
const T = {
  en: { customise: 'Customise table', feedback: 'Feedback', title: 'Send feedback', email: 'Email', msg: 'Your feedback', cancel: 'Cancel', send: 'Send', errEmail: 'Enter a valid email address.', errMsg: 'Write a few words of feedback.', thanks: 'Thanks. We got it. We’ll reply to {email} if we have questions.', fallback: 'Your mail app should open. If it didn’t, email us at {address}.', failed: 'Your message could not be sent. Please try again in a moment.' },
  sv: { customise: 'Anpassa bordet', feedback: 'Feedback', title: 'Skicka feedback', email: 'E-post', msg: 'Din feedback', cancel: 'Avbryt', send: 'Skicka', errEmail: 'Ange en giltig e-postadress.', errMsg: 'Skriv några ord.', thanks: 'Tack, vi har fått det. Vi svarar till {email} om vi har frågor.', fallback: 'Ditt mejlprogram bör öppnas. Om det inte gör det, mejla oss på {address}.', failed: 'Meddelandet kunde inte skickas. Försök igen om en stund.' },
  es: { customise: 'Personalizar mesa', feedback: 'Comentarios', title: 'Enviar comentarios', email: 'Correo', msg: 'Tus comentarios', cancel: 'Cancelar', send: 'Enviar', errEmail: 'Introduce un correo válido.', errMsg: 'Escribe unas palabras.', thanks: 'Gracias, lo hemos recibido. Responderemos a {email} si tenemos preguntas.', fallback: 'Debería abrirse tu aplicación de correo. Si no, escríbenos a {address}.', failed: 'No se pudo enviar el mensaje. Inténtalo de nuevo en un momento.' },
  pt: { customise: 'Personalizar mesa', feedback: 'Feedback', title: 'Enviar feedback', email: 'Email', msg: 'O seu feedback', cancel: 'Cancelar', send: 'Enviar', errEmail: 'Introduza um email válido.', errMsg: 'Escreva algumas palavras.', thanks: 'Obrigado, recebemos. Respondemos para {email} se tivermos perguntas.', fallback: 'A sua aplicação de email deve abrir. Se não abrir, escreva-nos para {address}.', failed: 'Não foi possível enviar a mensagem. Tente novamente daqui a pouco.' },
};
const t = T[ui] ?? T.en;

const anchor = document.querySelector('.side-head a[href="/demo-information.html"]');
if (anchor) {
  let slug = null; try { slug = sessionStorage.getItem('scout-demo-link'); } catch {}
  const build = new URLSearchParams();
  for (const k of ['dealer', 'room', 'lang']) if (q.get(k)) build.set(k, q.get(k));   // lang: a Swedish table (16) comes back Swedish (review 18 Nov, a)
  if (slug) build.set('d', slug);
  const custom = document.createElement('a'); custom.className = 'ghost demo-customise'; custom.href = '/build/' + (build.size ? '?' + build : ''); custom.textContent = t.customise;
  const fb = document.createElement('button'); fb.type = 'button'; fb.className = 'ghost demo-feedback'; fb.textContent = t.feedback;
  anchor.after(custom, fb);

  const style = document.createElement('style');
  style.textContent = `#demoFeedback{width:min(480px,calc(100vw - 32px));padding:24px;border:1px solid #353B45;border-radius:24px;background:#14171C;color:#F2F1ED;font-family:Inter,system-ui,sans-serif}
#demoFeedback::backdrop{background:#000b}#demoFeedback h3{margin:0 0 14px;font:600 22px 'Space Grotesk',Inter,sans-serif}
#demoFeedback label{display:flex;flex-direction:column;gap:6px;margin-bottom:12px;font:500 12px 'JetBrains Mono',monospace;color:#A3ABB5}
#demoFeedback input,#demoFeedback textarea{padding:12px 14px;border:1px solid #353B45;border-radius:14px;background:#1A1E24;color:#F2F1ED;font:400 16px Inter,system-ui,sans-serif}
#demoFeedback .err{color:#FF8A7A;font-size:13px;margin:0 0 8px}#demoFeedback .err:empty{display:none}#demoFeedback a{color:#F2F1ED}
#demoFeedback .row{display:flex;justify-content:flex-end;gap:8px}#demoFeedback button{min-height:44px;padding:0 18px;border-radius:999px;border:1px solid #353B45;background:transparent;color:#F2F1ED;font:500 14px Inter,system-ui,sans-serif;cursor:pointer}
#demoFeedback button.primary{background:#F2F1ED;color:#0A0B0D;border-color:#F2F1ED;font-weight:600}
.side-head .demo-customise,.side-head .demo-feedback{display:inline-flex;align-items:center;justify-content:center;min-height:44px}`;   /* spec: touch targets >= 44 px */
  document.head.append(style);
  const dlg = document.createElement('dialog'); dlg.id = 'demoFeedback'; dlg.setAttribute('aria-labelledby', 'demoFbTitle');
  const form = () => {
    const f = document.createElement('form'); f.noValidate = true;
    const h = document.createElement('h3'); h.id = 'demoFbTitle'; h.textContent = t.title;
    const field = (label, el) => { const l = document.createElement('label'); const s = document.createElement('span'); s.textContent = label; l.append(s, el); return l; };
    const email = document.createElement('input'); email.type = 'email'; email.autocomplete = 'email'; email.required = true;
    const text = document.createElement('textarea'); text.rows = 4; text.required = true;
    const err = document.createElement('p'); err.className = 'err'; err.setAttribute('role', 'alert');
    const row = document.createElement('div'); row.className = 'row';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = t.cancel; cancel.onclick = () => dlg.close();
    const send = document.createElement('button'); send.type = 'submit'; send.className = 'primary'; send.textContent = t.send;
    row.append(cancel, send); f.append(h, field(t.email, email), field(t.msg, text), err, row);
    f.addEventListener('submit', async e => {
      e.preventDefault(); err.textContent = '';
      const em = email.value.trim(), msg = text.value.trim();
      if (!validEmail(em)) { err.textContent = t.errEmail; return; }
      if (msg.length < 3) { err.textContent = t.errMsg; return; }
      send.disabled = true;
      const result = await sendFeedback({ email: em, text: msg, context: { game: 'blackjack', table: q.get('table') ?? q.get('session') ?? '', ui, slug, url: location.href } });
      const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'primary'; ok.textContent = 'OK'; ok.onclick = () => dlg.close();
      const done = document.createElement('div'); done.className = 'row'; done.append(ok);
      f.replaceChildren(h, ...resultNodes(result, t, em), done);
    });
    return f;
  };
  document.body.append(dlg);
  fb.addEventListener('click', () => { dlg.replaceChildren(form()); dlg.showModal(); });
}
