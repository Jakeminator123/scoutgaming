import type { Bolag } from '@scout/grund-bolag';
import type { ReactNode } from 'react';
import { menyFor } from '../../delar/meny.ts';
import { Skal } from '../../delar/skal.tsx';
import type { Skyddadvag } from '../../sidor.ts';
import { meny } from '../../texter/spelbolag/meny.ts';
import { bolagetsAdress } from './bolagsval.ts';

type Val = {
  bolag: Bolag;
  /** Kontot är med i fler bolag, så det går att byta. */
  harFlera: boolean;
  /** Sidans väg så som den står i sidlistan. */
  vag: Skyddadvag;
  children: ReactNode;
};

/** Sidhuvudet på varje sida under ett bolag. Namnet är bolagets: alla inbjudna heter likadant tills de kan byta namn. */
export function Bolagsskal({ bolag, harFlera, vag, children }: Val) {
  return (
    <Skal
      hem={bolagetsAdress(bolag.slug)}
      vem={bolag.namn}
      yta="operator"
      meny={menyFor('spelbolag', vag, bolag.slug)}
      hoger={harFlera ? { href: '/spelbolag', namn: meny.bytBolag } : null}
    >
      {children}
    </Skal>
  );
}
