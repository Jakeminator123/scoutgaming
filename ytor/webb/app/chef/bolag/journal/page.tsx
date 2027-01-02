import type { Metadata } from 'next';
import { Arbetssida } from '../../../../delar/arbetssida.tsx';
import { lasKalla } from '../../../../delar/las.ts';
import { menyFor } from '../../../../delar/meny.ts';
import { Skal } from '../../../../delar/skal.tsx';
import { skyddadSida } from '../../../../sida.ts';
import { journal } from '../../../../texter/chef/journal.ts';
import { Journal } from '../journal.tsx';
import { JOURNALENS_PLATS, lasFore, lasHandelser } from '../journalen.ts';

export const metadata: Metadata = { title: journal.rubrik };

export default skyddadSida('/chef/bolag/journal', async ({ aktor, sok }) => {
  const las = await lasKalla('Journalen', (tx) => lasHandelser(tx, aktor, { bolagId: null, fore: lasFore(sok) }));
  return (
    <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/bolag')}>
      <Arbetssida
        id={JOURNALENS_PLATS}
        vy="trekort"
        tillbaka={{ href: '/chef/bolag', namn: journal.tillbaka }}
        rubrik={journal.rubrik}
        ingress={journal.ingress}
      >
        <Journal las={las} vag="/chef/bolag/journal" />
      </Arbetssida>
    </Skal>
  );
});
