// Filklient för den egna datorn, bakom samma gränssnitt som leverantören.
import { type FileHandle, mkdir, open, stat, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { FilFel } from './fel.ts';
import { FILTYPER, lasFilsokvag } from './format.ts';
import type { BlobKlient, Blobobjekt } from './typer.ts';

type Lagret = 'private' | 'public';

const saknad = (fel: NodeJS.ErrnoException): null => {
  if (fel.code === 'ENOENT') return null;
  throw fel;
};

/** Lagrar filer i en mapp på den egna datorn. Kastar FilFel när NODE_ENV är production. */
export function skapaLokalKlient(mapp: string): BlobKlient {
  if (process.env.NODE_ENV === 'production') throw new FilFel('nekad');
  const rot = resolve(mapp);

  /** Bara vår egen form på sökvägen, så att ingen fil kan hamna utanför mappen. */
  function plats(access: Lagret, path: string): { fil: string; contentType: string } {
    const filslut = lasFilsokvag(path)?.filslut;
    const contentType = Object.keys(FILTYPER).find((typ) => FILTYPER[typ] === filslut);
    if (!contentType) throw new FilFel('felformad');
    return { fil: join(rot, access, path), contentType };
  }
  const objekt = (access: Lagret, path: string, contentType: string, size: number): Blobobjekt => ({
    url: `https://lokal.${access}.blob.vercel-storage.com/${path}`,
    pathname: path,
    contentType,
    size,
  });

  return {
    async put(path, innehall, { access, contentType, abortSignal }) {
      abortSignal.throwIfAborted();
      const mal = plats(access, path);
      if (mal.contentType !== contentType) throw new FilFel('fel_typ');
      await mkdir(dirname(mal.fil), { recursive: true });
      // wx: en fil som redan finns skrivs aldrig över.
      const fil = await open(mal.fil, 'wx');
      try {
        await fil.writeFile(innehall instanceof Uint8Array ? innehall : Readable.fromWeb(innehall as Parameters<typeof Readable.fromWeb>[0]), {
          signal: abortSignal,
        });
        await fil.close();
      } catch (fel) {
        await fil.close().catch(() => {});
        await unlink(mal.fil).catch(() => {});
        throw fel;
      }
      const { size: _, ...svar } = objekt(access, path, contentType, 0);
      return svar;
    },

    async head(path, { abortSignal }) {
      abortSignal.throwIfAborted();
      for (const access of ['private', 'public'] as const) {
        const { fil, contentType } = plats(access, path);
        const info = await stat(fil).catch(saknad);
        if (info) return objekt(access, path, contentType, info.size);
      }
      return null;
    },

    async get(path, { access, abortSignal }) {
      abortSignal.throwIfAborted();
      const { fil, contentType } = plats(access, path);
      const oppen: FileHandle | null = await open(fil, 'r').catch(saknad);
      if (!oppen) return null;
      const { size } = await oppen.stat();
      return {
        stream: Readable.toWeb(oppen.createReadStream()) as ReadableStream<Uint8Array>,
        headers: new Headers({ 'content-length': String(size), 'content-type': contentType }),
        blob: objekt(access, path, contentType, size),
      };
    },

    async del(path, { abortSignal }) {
      abortSignal.throwIfAborted();
      // Sökvägen bär filens id, så den finns bara i ett av lagren.
      for (const access of ['private', 'public'] as const) await unlink(plats(access, path).fil).catch(saknad);
    },
  };
}
