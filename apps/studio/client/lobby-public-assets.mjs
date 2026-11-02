import {access, cp, realpath, rm} from 'node:fs/promises';
import {isAbsolute, join, relative, resolve, sep} from 'node:path';

const contains = (parent, child) => {
  const path = relative(parent, child);
  return path === '' || !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
};

// The caller owns this generated surface directory. Remove previous media
// copies before copying the remaining public files, so an incremental build
// cannot retain a Git fallback for media that now lives only in Neon/Blob.
export async function copyLobbyPublicAssets(source, output) {
  source = resolve(source); output = resolve(output);
  if (contains(source, output) || contains(output, source)) throw Error('Lobby source and build directories must be separate.');
  await access(source);
  if (relative(output, await realpath(output)) !== '') throw Error('Lobby build directory must not traverse links.');
  for (const directory of ['images', 'videos']) await rm(join(output, directory), {recursive: true, force: true});
  await cp(source, output, {recursive: true});
}
