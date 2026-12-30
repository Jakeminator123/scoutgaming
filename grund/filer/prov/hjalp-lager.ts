// En påhittad leverantör och en tom cachemapp för proven av lagret. Räknar varje anrop.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { FILTYPER, type Filpost, filsokvag, type Slag } from '../format.ts';
import { skapaPrivatLager } from '../lager.ts';
import type { BlobKlient, Lagerval, PrivatLager } from '../typer.ts';

export const NYCKEL = ['fixtur', 'bara', 'servern'].join('-');

export const avtryck = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

export function postFor(bytes: Uint8Array, contentType = 'video/mp4', slag: Slag = 'filmklipp'): Filpost {
  const sha256 = avtryck(bytes);
  return { store: 'blob', path: filsokvag(slag, randomUUID(), sha256, contentType), sha256, bytes: bytes.byteLength, contentType };
}

export const begaran = (headers: Record<string, string> = {}, method = 'GET'): Request => new Request('http://localhost/media', { headers, method });

/** Ett objekt hos leverantören. De frivilliga fälten är det leverantören svarar i stället för sanningen. */
export type Objekt = { bytes: Uint8Array; contentType: string; url?: string; pathname?: string };
export type Anrop = { metod: 'put' | 'get' | 'head' | 'del'; path: string };

export type Rigg = {
  mapp: string;
  objekt: Map<string, Objekt>;
  anrop: Anrop[];
  klient: BlobKlient;
  lagerval: Lagerval;
  lager: PrivatLager;
  /** Ett lager till mot samma leverantör. */
  annatLager(val: Partial<Lagerval>): PrivatLager;
  /** Lägger filen hos leverantören utan att gå genom lagret. */
  lagg(post: Filpost, bytes: Uint8Array, andrat?: Partial<Objekt>): void;
  /** Namnen i cachemappen. */
  cachade(): Promise<string[]>;
  antal(metod: Anrop['metod']): number;
};

export async function rigg(t: TestContext, val: Partial<Lagerval> = {}): Promise<Rigg> {
  const mapp = await mkdtemp(join(tmpdir(), 'scout-filer-'));
  t.after(() => rm(mapp, { recursive: true, force: true }));
  const objekt = new Map<string, Objekt>();
  const anrop: Anrop[] = [];
  const svarFor = (path: string, access: string, { bytes, contentType, url, pathname }: Objekt) => ({
    pathname: pathname ?? path,
    url: url ?? `https://fixtur.${access}.blob.vercel-storage.com/${path}`,
    contentType,
    size: bytes.byteLength,
  });
  const klient: BlobKlient = {
    async put(path, innehall, { access, contentType, nyckel, abortSignal }) {
      anrop.push({ metod: 'put', path });
      assert.equal(nyckel, NYCKEL);
      assert.ok(abortSignal instanceof AbortSignal);
      if (objekt.has(path)) throw new Error('finns redan');
      const bitar: Uint8Array[] = [];
      if (innehall instanceof Uint8Array) bitar.push(innehall);
      else for await (const bit of innehall) bitar.push(bit);
      const nytt = { bytes: Buffer.concat(bitar), contentType };
      objekt.set(path, nytt);
      const { size: _, ...svar } = svarFor(path, access, nytt);
      return svar;
    },
    async get(path, { access, nyckel, abortSignal }) {
      anrop.push({ metod: 'get', path });
      assert.equal(access, 'private');
      assert.equal(nyckel, NYCKEL);
      assert.ok(abortSignal instanceof AbortSignal);
      const finns = objekt.get(path);
      if (!finns) return null;
      return {
        stream: new Response(Buffer.from(finns.bytes)).body as ReadableStream<Uint8Array>,
        headers: new Headers({ 'content-length': String(finns.bytes.byteLength) }),
        blob: svarFor(path, access, finns),
      };
    },
    async head(path, { nyckel, abortSignal }) {
      anrop.push({ metod: 'head', path });
      assert.equal(nyckel, NYCKEL);
      assert.ok(abortSignal instanceof AbortSignal);
      const finns = objekt.get(path);
      return finns ? svarFor(path, 'private', finns) : null;
    },
    async del(path, { nyckel, abortSignal }) {
      anrop.push({ metod: 'del', path });
      assert.equal(nyckel, NYCKEL);
      assert.ok(abortSignal instanceof AbortSignal);
      objekt.delete(path);
    },
  };
  const lagerval: Lagerval = { klient: async () => klient, nyckel: () => NYCKEL, cacheMapp: mapp, ...val };
  return {
    mapp,
    objekt,
    anrop,
    klient,
    lagerval,
    lager: skapaPrivatLager(lagerval),
    annatLager: (andrat) => skapaPrivatLager({ ...lagerval, ...andrat }),
    lagg: (post, bytes, andrat = {}) => void objekt.set(post.path, { bytes, contentType: post.contentType, ...andrat }),
    cachade: async () => (await readdir(mapp)).sort(),
    antal: (metod) => anrop.filter((rad) => rad.metod === metod).length,
  };
}

/** Filens namn i cachen. */
export const cachenamn = ({ path, contentType }: Filpost): string => `${avtryck(Buffer.from(path))}.${FILTYPER[contentType]}`;
