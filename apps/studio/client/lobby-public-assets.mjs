import {cp, realpath, rm, stat} from 'node:fs/promises';
import {isAbsolute, join, relative, resolve, sep} from 'node:path';

const contains = (parent, child) => {
  const path = relative(parent, child);
  return path === '' || !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
};

// The caller owns this generated surface directory. Remove previous media
// copies before copying the remaining public files, so an incremental build
// cannot retain a Git fallback for media that now lives only in Neon/Blob. The lobby currently ships no
// public files of its own: a missing source directory only clears the old copies.
export async function copyLobbyPublicAssets(source, output) {
  source = resolve(source); output = resolve(output);
  if (contains(source, output) || contains(output, source)) throw Error('Lobby source and build directories must be separate.');
  if (relative(output, await realpath(output)) !== '') throw Error('Lobby build directory must not traverse links.');
  for (const directory of ['images', 'videos']) await rm(join(output, directory), {recursive: true, force: true});
  const present = await stat(source).then(info => info.isDirectory(), error => { if (error.code === 'ENOENT') return false; throw error; });
  if (present) await cp(source, output, {recursive: true});
}
