// Poolen mot PostgreSQL: alltid TLS med prövat certifikat och värdnamn, och högst åtta anslutningar per process.
import { Pool } from 'pg';
import { RADTOLKAR } from './radtolkar.ts';
import type { Adressdelar, Databaspool, Poolval } from './typer.ts';

const MAX_ANSLUTNINGAR = 8;
const TLS_LAGEN = new Set(['require', 'verify-ca', 'verify-full']);
/** Andra inställningar i en adress kan peka om värden eller stänga av TLS-kontrollen, till exempel host och ssl. */
const TILLATNA_INSTALLNINGAR = new Set(['sslmode', 'channel_binding']);

function lasAdress(adress: string): Adressdelar & { losenord: string } {
  let delar: Adressdelar & { losenord: string };
  let installningar: URLSearchParams;
  try {
    const url = new URL(adress);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hash) throw new Error();
    installningar = url.searchParams;
    delar = {
      vard: decodeURIComponent(url.hostname).replace(/^\[(.+)\]$/, '$1'),
      port: url.port === '' ? 5432 : Number(url.port),
      databas: decodeURIComponent(url.pathname.slice(1)),
      roll: decodeURIComponent(url.username),
      losenord: decodeURIComponent(url.password),
    };
    // En värd som börjar med snedstreck är en lokal socket, och där finns ingen TLS.
    if (!delar.vard || delar.vard.startsWith('/') || !delar.databas || !delar.roll || !delar.losenord) throw new Error();
  } catch {
    // Felet från URL bär hela adressen. Därför följer det aldrig med.
    throw new Error('Databasens adress måste vara postgresql:// med värd, databas, roll och lösenord');
  }
  if (!TLS_LAGEN.has(installningar.get('sslmode') ?? '')) {
    throw new Error('Databasens adress måste kräva TLS: sslmode=verify-full');
  }
  if ([...installningar.keys()].some((namn) => !TILLATNA_INSTALLNINGAR.has(namn))) {
    throw new Error('Databasens adress får bara ha inställningarna sslmode och channel_binding');
  }
  return delar;
}

/** Kastar om adressen saknar värd, databas, roll, lösenord eller TLS. Felet bär aldrig adressen. */
export function provaAdress(adress: string): Adressdelar {
  const { vard, port, databas, roll } = lasAdress(adress);
  return { vard, port, databas, roll };
}

/**
 * verify-full, högst 8 anslutningar, 10 s till anslutning och 30 s vila.
 * En fråga direkt på poolen får tidsgränserna från rollen, se roller/01-roller.sql. De skickas inte härifrån: molnets
 * pooler nekar dem som startparametrar, och en gräns som sätts på anslutningen följer inte med genom poolern.
 */
export function skapaPool(val: Poolval): Databaspool {
  const { vard, port, databas, roll, losenord } = lasAdress(val.adress);
  const max = val.max ?? MAX_ANSLUTNINGAR;
  if (!Number.isInteger(max) || max < 1 || max > MAX_ANSLUTNINGAR) {
    throw new RangeError(`En pool har 1 till ${MAX_ANSLUTNINGAR} anslutningar`);
  }
  if (val.svarMs !== undefined && (!Number.isInteger(val.svarMs) || val.svarMs < 1)) throw new RangeError('svarMs är minst 1 ms');
  const pool = new Pool({
    // Delarna för sig, inte adressen: då kan inget i adressen sänka TLS-kravet, och lösenordet syns inte om poolen skrivs ut.
    host: vard,
    port,
    database: databas,
    user: roll,
    password: losenord,
    // sslmode=require blir också verify-full: certifikatet och värdnamnet prövas alltid.
    ssl: { rejectUnauthorized: true, ...(val.ca === undefined ? {} : { ca: val.ca }) },
    max,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    // Bara en klocka i drivrutinen. Den skickas aldrig till servern.
    ...(val.svarMs === undefined ? {} : { query_timeout: val.svarMs }),
    application_name: val.namn ?? 'scout',
    types: RADTOLKAR,
  });
  // En bruten anslutning ger ett fel vid nästa fråga, och poolen byter ut den. Utan lyssnare hade händelsen fällt processen.
  const tyst = () => {};
  pool.on('error', tyst);
  pool.on('connect', (klient) => klient.on('error', tyst));
  return pool;
}
