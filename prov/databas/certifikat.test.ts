import assert from 'node:assert/strict';
import { createPrivateKey, X509Certificate } from 'node:crypto';
import test from 'node:test';
import { skapaCertifikat } from './certifikat.ts';

test('certifikatet är självsignerat, gäller ett dygn och bara den egna datorn', () => {
  const nu = Date.UTC(2030, 0, 1, 12);
  const { nyckel, certifikat } = skapaCertifikat(nu);
  const x509 = new X509Certificate(certifikat);
  assert.ok(x509.verify(x509.publicKey), 'signaturen stämmer');
  assert.ok(x509.checkPrivateKey(createPrivateKey(nyckel)));
  assert.ok(x509.ca);
  assert.equal(x509.checkIP('127.0.0.1'), '127.0.0.1');
  assert.equal(x509.checkHost('localhost'), 'localhost');
  assert.equal(x509.checkIP('127.0.0.2'), undefined);
  assert.equal(x509.checkHost('prov.invalid'), undefined);
  const [start, slut] = [Date.parse(x509.validFrom), Date.parse(x509.validTo)];
  assert.ok(start <= nu && nu < slut);
  assert.equal(slut - start, 24 * 60 * 60 * 1000);
});

test('varje certifikat har en egen nyckel och ett giltigt serienummer', () => {
  const par = Array.from({ length: 20 }, () => skapaCertifikat());
  assert.equal(new Set(par.map(({ nyckel }) => nyckel)).size, par.length);
  const serier = par.map(({ certifikat }) => new X509Certificate(certifikat).serialNumber);
  assert.equal(new Set(serier).size, par.length);
  for (const serie of serier) assert.match(serie, /^[4-7][0-9A-F]{31}$/);
});
