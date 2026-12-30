// Typerna som lagret, registret och uppladdningen delar. Filpost och Slag står i format.ts, felkoderna i fel.ts.
import type { FileHandle } from 'node:fs/promises';
import type { Filpost, Slag } from './format.ts';

// Leverantören ---------------------------------------------------------------------------------------------------

export type Blobval = { nyckel: string; abortSignal: AbortSignal };
export type Blobobjekt = { url: string; pathname: string; contentType: string; size: number };

/** De fyra anrop vi använder. head och get ger null när filen saknas. put skriver aldrig över och lägger aldrig till i namnet. */
export interface BlobKlient {
  put(
    pathname: string,
    innehall: Uint8Array | ReadableStream<Uint8Array>,
    val: Blobval & { access: 'private' | 'public'; contentType: string },
  ): Promise<Omit<Blobobjekt, 'size'>>;
  head(pathname: string, val: Blobval): Promise<Blobobjekt | null>;
  get(
    pathname: string,
    val: Blobval & { access: 'private' | 'public' },
  ): Promise<{ stream: ReadableStream<Uint8Array>; headers: Headers; blob: Blobobjekt } | null>;
  del(pathname: string, val: Blobval): Promise<void>;
}

/** Leverantörens fel utan text och adress. slag är en av de fasta sorterna i leverantor.ts. */
export type Leverantorsfel = {
  namn: string | null;
  kod: string | null;
  status: number | null;
  slag: string;
  ursprung: string | null;
  orsak: { namn: string | null; kod: string | null } | null;
};

// Lagren ---------------------------------------------------------------------------------------------------------

export type Lagerval = {
  klient: () => Promise<BlobKlient>;
  /** null eller bara blanksteg ger felet lagring. */
  nyckel: () => string | null;
  cacheMapp?: string;
  /** Förval är 400 MB. */
  cacheByte?: number;
  /** Bara för diagnos. */
  vidFel?: (fel: Leverantorsfel) => void;
};

export type PrivatLager = {
  spara(post: Filpost, innehall: Uint8Array | ReadableStream<Uint8Array>, avbryt?: AbortSignal): Promise<Filpost>;
  /** Laddar aldrig ned filen. Kastar bara när posten är ogiltig eller den som frågar ger upp. */
  provaMetadata(post: Filpost, avbryt?: AbortSignal): Promise<200 | 404 | 409 | 503>;
  /** Läser hela filen och räknar sha256 utan att skriva den på disk. Kastar FilFel om något inte stämmer. */
  provaInnehall(post: Filpost, avbryt?: AbortSignal): Promise<void>;
  /** gor får filen öppen och måste vara klar med den när den svarar. Ändras filen under tiden blir det ett fel i stället för ett svar. */
  medProvadFil<T>(post: Filpost, gor: (fil: FileHandle) => Promise<T>, avbryt?: AbortSignal): Promise<T>;
  /** Prövar inte behörighet. Den som anropar gör det först och läser posten ur registret, aldrig ur adressen. */
  lamnaUt(post: Filpost, begaran: Request): Promise<Response>;
};

/** Tar en Fil och inte en Filpost, så att en persons fil nekas innan leverantören anropas. */
export type PubliktLager = { spara(fil: Fil, innehall: Uint8Array): Promise<{ url: string }> };

// Registret ------------------------------------------------------------------------------------------------------

/** En rad i studio.assets. store repo går att läsa ur registret men aldrig att lämna ut. */
export type Fil = Omit<Filpost, 'store'> & {
  store: Filpost['store'] | 'repo';
  id: string;
  slag: Slag;
  personId: string | null;
};

// Uppladdningen --------------------------------------------------------------------------------------------------

/** Tillståndets id blir filens id. Lagret är alltid det privata. */
export type Tillstandsrad = Omit<Filpost, 'store'> & { id: string; gallerTill: Date };

/** Raden plus leverantörens nyckel i fältet token. */
export type Tillstand = Pick<Tillstandsrad, 'id' | 'path' | 'gallerTill'> & Readonly<Record<'token', string>>;

/** Ber leverantören om en nyckel som bara gäller den här filen. */
export type Utfardare = (villkor: { path: string; contentType: string; bytes: number; gallerTill: Date }) => Promise<string>;

declare const filprov: unique symbol;

/** Beviset att hela filen är läst och stämmer. Ges bara av provaUppladdning, och ett påhittat nekas också i körning. */
export type Filprov = {
  readonly [filprov]: true;
  readonly path: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly contentType: string;
};
