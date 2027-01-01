// Körs före varje sida och rutt. Den svarar aldrig själv: den sätter säkerhetsregeln, tvättar huvuden och skickar vidare.
// Den läser inte miljo.ts, för då följer databasen med in i varje anrop.
import { randomBytes } from 'node:crypto';
import { IngressFel, lasIngress, lasLokalIngress, signera, signeradVag, type Ingress } from '@scout/grund-ingress';
import { lasSpeladress } from '@scout/grund-publicering/adress';
import { csp, type Cspval } from '@scout/visning-utseende/csp';
import { NextResponse, type NextRequest } from 'next/server.js';
import { arStudions } from './adress.ts';
import { lasLager } from './delar/lager.ts';
import { egnaKakor } from './kakor.ts';
import { studionsAdress } from './studion.ts';
import { ursprung } from './ursprung.ts';

/** Bara proxyn får sätta de här. Next läser sin nonce ur säkerhetsregeln på begäran. */
const arVart = (namn: string): boolean => /^(?:x-scout-|x-nonce$|content-security-policy)/.test(namn);

function tvattade(huvuden: Headers): Headers {
  const rena = new Headers(huvuden);
  for (const namn of huvuden.keys()) if (arVart(namn)) rena.delete(namn);
  return rena;
}

/** Den egna datorn godtas bara när miljön uttryckligen säger det. Läget gissas aldrig ur adresserna. */
function lasUppgifter(): Ingress | null {
  if (process.env.INGRESS_LAGE !== 'lokalt') return lasIngress(process.env);
  // Next kör varje bygge som production, också på den egna datorn, så NODE_ENV säger inget här. Alla andra tecken på molnet prövas.
  const { NODE_ENV: _miljo, ...resten } = process.env;
  return lasLokalIngress(resten);
}

/** null: spelet är inte kopplat, eller fel kopplat. Då går anropet vidare till vår egen 404. */
function ingress(): Ingress | null {
  try {
    return lasUppgifter();
  } catch (fel) {
    if (!(fel instanceof IngressFel)) throw fel;
    // Bara variabelns namn, aldrig värdet.
    console.error(`Spelservern är inte kopplad: ${fel.kod} ${fel.variabel}`);
    return null;
  }
}

/** Kommandot och skobevisets fyra vägar går till spelservern, med bara webbens egna kakor. null för allt annat. */
function tillSpelservern(metod: string, vag: string, huvuden: Headers): NextResponse | null {
  const slag = signeradVag(metod, vag);
  // Anslutningen signeras av realtidskanalen, aldrig här.
  if (slag !== 'kommando' && slag !== 'skobevis' && slag !== 'bolagsbevis') return null;
  const uppgifter = ingress();
  if (!uppgifter) return null;

  const signerade = signera(egnaKakor(huvuden), uppgifter);
  // Spelaren är kakan. Adressen har spelservern ingen användning för.
  signerade.delete('x-real-ip');
  // host står kvar: Next skriver x-forwarded-host ur den, och byter den själv mot spelserverns.
  const svar = NextResponse.rewrite(new URL(vag, uppgifter.spelserverAdress), { request: { headers: signerade } });
  return osparat(svar);
}

/** Studion är ett eget projekt, och får bara Scouts kaka. null när den inte är öppen: då blir det vår egen 404. */
function skickaTillStudion({ pathname, search }: Pick<URL, 'pathname' | 'search'>, huvuden: Headers): NextResponse | null {
  const adress = arStudions(pathname) ? studionsAdress() : null;
  if (!adress) return null;
  const svar = NextResponse.rewrite(new URL(pathname + search, adress), { request: { headers: egnaKakor(huvuden, ['scout']) } });
  // Bara de färdiga filerna är lika för alla.
  return pathname.startsWith('/studio/_next/static/') ? svar : osparat(svar);
}

/** Plattformen får inte spara svaret från den andra servern. */
function osparat(svar: NextResponse): NextResponse {
  svar.headers.set('x-vercel-enable-rewrite-caching', '0');
  svar.headers.set('CDN-Cache-Control', 'no-store');
  return svar;
}

/** Bordets kanal går till webbens egen värd. Den skrivs ut på bordets sida, för äldre Safari räknar inte in WebSocket i 'self'. */
function kanalen(stig: string): { bord?: string } {
  const egen = lasSpeladress(stig) ? ursprung(process.env.PUBLIK_ADRESS) : null;
  return egen ? { bord: new URL(egen).host } : {};
}

/** Bara ett bord ritar i 3D, och bara när det finns ett lager att hämta filerna ur. Annars är regeln den vanliga. */
function scenen(stig: string): Pick<Cspval, 'tredimension' | 'lager'> {
  const lager = lasSpeladress(stig) ? lasLager() : null;
  if (!lager) return {};
  return { tredimension: true, ...(lager.vard !== null && { lager: lager.vard }) };
}

export function proxy(fraga: NextRequest): NextResponse {
  const vag = fraga.nextUrl.pathname + fraga.nextUrl.search;
  const huvuden = tvattade(fraga.headers);
  // Studion sätter sin egen säkerhetsregel. Två regler på samma svar hade stoppat dess skript.
  const studion = skickaTillStudion(fraga.nextUrl, huvuden);
  if (studion) return studion;

  const nonce = randomBytes(16).toString('base64');
  const stig = fraga.nextUrl.pathname;
  const regel = csp({ nonce, utveckling: process.env.NODE_ENV === 'development', ...kanalen(stig), ...scenen(stig) });

  let svar = tillSpelservern(fraga.method, vag, huvuden);
  if (!svar) {
    huvuden.set('x-nonce', nonce);
    huvuden.set('Content-Security-Policy', regel);
    // Sidans adress, som sida.ts prövar rätten mot.
    huvuden.set('x-scout-vag', vag);
    svar = NextResponse.next({ request: { headers: huvuden } });
  }
  svar.headers.set('Content-Security-Policy', regel);
  return svar;
}

// Allt utom de färdiga filerna. Förhämtningar ska med: också de behöver sidans adress.
export const config = { matcher: ['/((?!_next/static/|_next/image$|icon\\.svg$).*)'] };
