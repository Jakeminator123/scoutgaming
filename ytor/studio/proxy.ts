// Körs före varje sida och rutt. Den svarar aldrig själv: den tvättar huvuden, sätter säkerhetsregeln och skickar vidare.
// Den läser inte miljo.ts, för då följer databasen med in i varje anrop.
import { randomBytes } from 'node:crypto';
import { csp } from '@scout/visning-utseende/csp';
import { NextResponse, type NextRequest } from 'next/server.js';
import { lasLagret } from './filer.ts';
import { SIDOR } from './sidor.ts';
import { studioadress } from './steg.ts';
import { publikaHuvuden, ursprung } from './varden.ts';

/** Bara proxyn får sätta de här. Next läser sin nonce ur säkerhetsregeln på begäran. */
const arVart = (namn: string): boolean => /^(?:x-scout-|x-nonce$|content-security-policy)/.test(namn);

/** Ett svar från en rutt är aldrig en sida. Next behåller proxyns regel framför ruttens egen, så den måste stå här. */
const RUTTREGEL = "default-src 'none'; frame-ancestors 'none'; sandbox";

export function proxy(fraga: NextRequest): NextResponse {
  const { pathname, search } = fraga.nextUrl;
  const nonce = randomBytes(16).toString('base64');
  // En adress som inte står i listan får den stränga regeln.
  const tredimension = SIDOR.some((sida) => sida.vag === pathname && sida.tredimension);
  const lager = tredimension ? lasLagret() : null;
  const rutt = pathname.startsWith('/api/');
  const regel = rutt ? RUTTREGEL : csp({ nonce, utveckling: process.env.NODE_ENV === 'development', tredimension, ...(lager !== null && { lager }) });

  // Rutterna prövar begärans egen värd, och bakom webben är den studions. Sidorna skriver om den själva, i sida.ts.
  // Utan webbens adress nekar ruttapp() allt.
  const publik = rutt ? ursprung(process.env.PUBLIK_ADRESS) : null;
  const huvuden = publik === null ? new Headers(fraga.headers) : publikaHuvuden(fraga.headers, publik);
  for (const namn of fraga.headers.keys()) if (arVart(namn)) huvuden.delete(namn);
  huvuden.set('x-nonce', nonce);
  huvuden.set('Content-Security-Policy', regel);
  // Hela den publika vägen, som sida.ts prövar rätten mot. Next har tagit bort /studio ur pathname.
  huvuden.set('x-scout-vag', studioadress(pathname as `/${string}`) + search);

  const svar = NextResponse.next({ request: { headers: huvuden } });
  svar.headers.set('Content-Security-Policy', regel);
  return svar;
}

// Next lägger till /studio före. Första sidan står för sig, för den andra raden kräver ett snedstreck efter /studio.
export const config = { matcher: ['/', '/((?!_next/static/|_next/image$|icon\\.svg$).*)'] };
