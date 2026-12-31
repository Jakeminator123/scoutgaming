import { Lankknapp, Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { lasKalla } from '../../../../delar/las.ts';
import { menyFor } from '../../../../delar/meny.ts';
import { Skal } from '../../../../delar/skal.tsx';
import { skyddadSida } from '../../../../sida.ts';
import { journal } from '../../../../texter/chef/journal.ts';
import { Journal } from '../journal.tsx';
import { lasFore, lasHandelser } from '../journalen.ts';

export const metadata: Metadata = { title: journal.rubrik };

export default skyddadSida('/chef/bolag/journal', async ({ aktor, sok }) => {
  const las = await lasKalla('Journalen', (tx) => lasHandelser(tx, aktor, { bolagId: null, fore: lasFore(sok) }));
  return (
    <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/bolag')}>
      <Sida rubrik={journal.rubrik} ingress={journal.ingress} atgarder={<Lankknapp href="/chef/bolag">{journal.tillbaka}</Lankknapp>}>
        <Journal las={las} vag="/chef/bolag/journal" />
      </Sida>
    </Skal>
  );
});
