import { type Bolag, bolagBakom, minaBolag } from '@scout/grund-bolag';
import { Lankknapp, Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { menyFor } from '../../../delar/meny.ts';
import { Skal } from '../../../delar/skal.tsx';
import { Snart } from '../../../delar/snart.tsx';
import { skyddadSida } from '../../../sida.ts';
import { meny } from '../../../texter/spelbolag/meny.ts';
import { start } from '../../../texter/spelbolag/start.ts';
import { bolagetsAdress } from '../bolagsval.ts';

export const metadata: Metadata = { title: start.rubrik };

export default skyddadSida<'/spelbolag/[bolag]', { bolag: Bolag; harFlera: boolean }>(
  '/spelbolag/[bolag]',
  // Namnet i sidhuvudet är bolagets. Personens säger inget: alla inbjudna heter likadant tills de kan byta namn.
  ({ data: { bolag, harFlera } }) => (
    <Skal
      hem={bolagetsAdress(bolag.slug)}
      vem={bolag.namn}
      yta="operator"
      meny={menyFor('spelbolag', '/spelbolag/[bolag]', bolag.slug)}
      hoger={harFlera ? <Lankknapp href="/spelbolag">{meny.bytBolag}</Lankknapp> : null}
    >
      <Sida rubrik={start.rubrik}>
        <Snart scen={{ bakgrund: 'salong', bord: 'gront', dealer: 'Dealer A' }} rubrik={start.snart} rad={start.rad} />
      </Sida>
    </Skal>
  ),
  async (tx, aktor, p) => {
    // Prövar medlemskapet. Ett bolag som inte finns och ett som är någon annans ger samma nej.
    const { bolag } = await bolagBakom(tx, aktor, p.delar.bolag ?? '', 'spel.lasa');
    return { bolag, harFlera: (await minaBolag(tx, aktor)).length > 1 };
  },
);
