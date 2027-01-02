// Sprites: dealerns ord, röst, mun och klipp på en egen maskin. Miljön och gränserna står i LAS-MIG.md.
import type { AddressInfo } from 'node:net';
import { lasDisk, skapaMappar } from './disk.ts';
import { skapaSprites } from './server.ts';

const disk = lasDisk(process.env);
if (disk) skapaMappar(disk);
const server = skapaSprites({ miljo: process.env });

server.listen(Number(process.env.PORT || 8080), () => {
  console.log(`Sprites lyssnar på port ${(server.address() as AddressInfo).port}.`);
});
process.once('SIGTERM', () => server.close());
