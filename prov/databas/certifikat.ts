// Ett självsignerat certifikat för localhost och 127.0.0.1, gjort med bara node:crypto.
// Node kan skapa nyckeln och signera men inte skriva certifikatet, så DER-formen byggs här (RFC 5280).
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';

export interface Certifikat {
  nyckel: string;
  /** Självsignerat, så samma text är också det som klienten litar på. */
  certifikat: string;
}

const DYGN = 24 * 60 * 60 * 1000;

function der(tagg: number, ...delar: Uint8Array[]): Buffer {
  const innehall = Buffer.concat(delar);
  const langd: number[] = [];
  if (innehall.length < 0x80) langd.push(innehall.length);
  else {
    for (let rest = innehall.length; rest > 0; rest >>= 8) langd.unshift(rest & 0xff);
    langd.unshift(0x80 | langd.length);
  }
  return Buffer.concat([Buffer.from([tagg, ...langd]), innehall]);
}

const HELTAL = 0x02;
const BITAR = 0x03;
const BYTE = 0x04;
const OID = 0x06;
const UTF8 = 0x0c;
const TID = 0x17;
const LISTA = 0x30;
const MANGD = 0x31;

const oid = (hex: string): Buffer => der(OID, Buffer.from(hex, 'hex'));
const ECDSA_SHA256 = der(LISTA, oid('2a8648ce3d040302')); // 1.2.840.10045.4.3.2
const SANT = der(0x01, Buffer.from([0xff]));
const bitar = (varde: Uint8Array): Buffer => der(BITAR, Buffer.from([0]), varde);
// UTCTime, ÅÅMMDDTTMMSSZ. Räcker till 2049.
const tid = (ms: number): Buffer =>
  der(TID, Buffer.from(new Date(ms).toISOString().replace(/^..|[-:T]|\.\d+/g, ''), 'ascii'));

/** Gäller ett dygn. Starten ligger fem minuter bakåt, så att en klocka som går lite fel inte fäller provet. */
export function skapaCertifikat(nu: number = Date.now()): Certifikat {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const serienummer = randomBytes(16);
  serienummer[0] = (serienummer[0]! & 0x7f) | 0x40; // positivt och utan inledande nolla
  const namn = der(LISTA, der(MANGD, der(LISTA, oid('550403'), der(UTF8, Buffer.from('scout-provdatabas')))));
  const start = nu - 5 * 60_000;
  const utokningar = der(
    LISTA,
    der(LISTA, oid('551d13'), SANT, der(BYTE, der(LISTA, SANT))), // basicConstraints: CA
    der(LISTA, oid('551d11'), der(BYTE, der( // subjectAltName
      LISTA,
      der(0x82, Buffer.from('localhost', 'ascii')),
      der(0x87, Buffer.from([127, 0, 0, 1])),
    ))),
  );
  const innehall = der(
    LISTA,
    der(0xa0, der(HELTAL, Buffer.from([2]))), // version 3
    der(HELTAL, serienummer),
    ECDSA_SHA256,
    namn,
    der(LISTA, tid(start), tid(start + DYGN)),
    namn,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, utokningar),
  );
  const certifikat = der(LISTA, innehall, ECDSA_SHA256, bitar(sign('sha256', innehall, privateKey)));
  const rader = certifikat.toString('base64').match(/.{1,64}/g)!.join('\n');
  return {
    nyckel: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
    certifikat: `-----BEGIN CERTIFICATE-----\n${rader}\n-----END CERTIFICATE-----\n`,
  };
}
