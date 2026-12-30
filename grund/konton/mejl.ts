// Inbjudan och återställning med länk. Länken går bara till det egna ursprunget, och ett mejl skickas aldrig om av sig
// självt: den som bjöd in får veta att det inte gick och skickar en ny länk.
import type { Brev, Mejl, Mejlval } from './typer.ts';

const LEVERANTOR = 'https://api.resend.com/emails';
const LANGSTA_VANTAN = 10_000;
/** 32 byte som base64url. */
const LANKNYCKEL = /^[A-Za-z0-9_-]{43}$/;
/** En enda adress, utan visningsnamn och radbrytning. Toppdomänen är bokstäver, så en IP-adress duger inte. */
const ADRESS =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,63}$/;
// eslint-disable-next-line no-control-regex
const STYRTECKEN = /[\u0000-\u001f\u007f-\u009f]/;

const arAdress = (varde: unknown): varde is string => typeof varde === 'string' && varde.length <= 254 && ADRESS.test(varde);

const HTML: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const somHtml = (text: string): string => text.replace(/[&<>"']/g, (tecken) => HTML[tecken]!);

/** Bolagets namn och rollen är bara upplysning: är de trasiga skrivs brevet utan dem. */
function upplysning(varde: string | undefined, langst: number): string {
  const text = varde?.trim() ?? '';
  return STYRTECKEN.test(text) ? '' : text.slice(0, langst);
}

function inledning({ slag, mottagare, bolag, roll }: Brev): string {
  const borjan = slag === 'invite' ? 'Du har bjudits in som' : 'Det här mejlet gäller ditt konto som';
  if (mottagare === 'scout') return `${borjan} administratör hos Scout Gaming.`;
  const [namn, titel] = [upplysning(bolag, 120), upplysning(roll, 80)];
  return `${borjan} bolagspersonal${namn && ` hos ${namn}`}${titel && ` med rollen ${titel}`}.`;
}

function innehall(brev: Brev, adress: string): { subject: string; text: string; html: string } {
  const inbjudan = brev.slag === 'invite';
  const vem = brev.mottagare === 'scout' ? 'administratör' : 'bolagspersonal';
  const rubrik = `${inbjudan ? 'Inbjudan' : 'Återställ lösenord'} – ${vem}`;
  const inled = inledning(brev);
  const knapp = inbjudan ? 'Aktivera kontot och välj lösenord' : 'Välj nytt lösenord';
  const tid = `Länken gäller i ${inbjudan ? '72' : '2'} timmar och kan användas en gång. Vid behov kan en administratör skicka en ny.`;
  const trygghet =
    'Lösenord skickas aldrig via e-post. Dela inte länken. Känner du inte igen det här mejlet kan du bortse från det.';
  const konto = `Du loggar in med: ${brev.till}`;
  const html = [
    '<!doctype html><html lang="sv"><body style="margin:0;background:#f3f4f6;color:#17212b;font-family:Arial,sans-serif;line-height:1.6">',
    '<main style="max-width:600px;margin:32px auto;padding:32px;background:#fff;border-radius:12px">',
    `<p style="font-weight:700">Scout Gaming</p><h1 style="font-size:24px">${somHtml(rubrik)}</h1>`,
    `<p>${somHtml(inled)}</p><p>${somHtml(konto)}</p>`,
    `<p style="margin:28px 0"><a href="${somHtml(adress)}" style="display:inline-block;background:#173f5f;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">${knapp}</a></p>`,
    `<p>${tid}</p><p>Om knappen inte fungerar: <a href="${somHtml(adress)}">${somHtml(adress)}</a></p>`,
    `<p style="font-size:13px;color:#536273">${trygghet}</p></main></body></html>`,
  ].join('');
  return {
    subject: `Scout Gaming: ${rubrik}`,
    text: [`Scout Gaming: ${rubrik}`, inled, konto, `${knapp}: ${adress}`, tid, trygghet].join('\n\n'),
    html,
  };
}

/** Kastar vid en trasig inställning, så att en halv inställning syns vid start. Felet visar aldrig nyckeln. */
function provaVal({ nyckel, avsandare, ursprung, lankvag }: Mejlval): void {
  const nej = (skal: string): never => {
    throw new Error(`Mejlets inställning: ${skal}`);
  };
  if (typeof nyckel !== 'string' || !nyckel || nyckel.length > 512 || /\s/.test(nyckel) || STYRTECKEN.test(nyckel)) {
    nej('nyckeln saknas eller har fel form.');
  }
  if (!arAdress(avsandare)) nej('avsändaren ska vara en enda e-postadress.');
  const url = URL.canParse(ursprung) ? new URL(ursprung) : null;
  if (url?.origin !== ursprung || url.protocol !== 'https:') nej('ursprunget ska vara https utan väg.');
  if (!URL.canParse(lankvag, ursprung) || new URL(lankvag, ursprung).href !== ursprung + lankvag || !/^\/[^?#]*$/.test(lankvag)) {
    nej('länkens väg ska vara en väg på det egna ursprunget.');
  }
}

export function skapaMejl(val: Mejlval): Mejl {
  provaVal(val);
  const { nyckel, avsandare, ursprung, lankvag, hamta = fetch } = val;
  return Object.freeze({
    async skicka(brev: Brev): Promise<{ skickat: boolean }> {
      if (
        !arAdress(brev.till) || !['invite', 'reset'].includes(brev.slag) || !['scout', 'operator'].includes(brev.mottagare)
        || !LANKNYCKEL.test(brev.lank)
      ) return { skickat: false };
      try {
        const svar = await hamta(LEVERANTOR, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(LANGSTA_VANTAN),
          headers: { Authorization: `Bearer ${nyckel}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: `Scout Gaming <${avsandare}>`,
            to: [brev.till],
            ...innehall(brev, `${ursprung}${lankvag}?t=${brev.lank}`),
          }),
        });
        await svar.body?.cancel();
        return { skickat: svar.ok };
      } catch {
        // Felet kan bära leverantörens text. Ett osäkert utskick räknas som ett som inte gick.
        return { skickat: false };
      }
    },
  });
}
