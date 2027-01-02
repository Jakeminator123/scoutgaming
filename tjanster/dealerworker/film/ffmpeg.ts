/** Läser en films uppgifter och rutor, och skriver en film av rutor. Bara flaggor som finns i både FFmpeg 6.1 och 9.0. */
import { randomUUID } from 'node:crypto';
import { rename, rm } from 'node:fs/promises';
import { antalTradar, korProgram, raderUr, textUr, type Programval } from '../steg.ts';

export type Korning = Pick<Programval, 'mapp' | 'tid' | 'avbryt'>;
export type Takt = { readonly taljare: number; readonly namnare: number };
export type Filmfakta = {
  /** Som filmen visas, efter vridning. */
  readonly bredd: number;
  readonly hojd: number;
  /** Räknade, inte lästa ur filhuvudet. */
  readonly rutor: number;
  /** Är takten ojämn är den ett medelvärde. */
  readonly takt: Takt;
  readonly jamnTakt: boolean;
  readonly ljud: boolean;
};
export type Bildform = 'rgb24' | 'rgba' | 'gray';

const BYTE: Readonly<Record<Bildform, number>> = { rgb24: 3, rgba: 4, gray: 1 };
/** Byte. En ruta är en rad om högst omkring 20, så det räcker till sju timmar med 60 rutor per sekund. */
const RUTRADER_HOGST = 32 * 1024 * 1024;

/** Bara riktiga filmfiler, och bara från disken: en uppladdad spellista får annars programmet att hämta något annat. */
const indatafil = (fil: string): string[] => ['-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,matroska', '-i', `file:${fil}`];

/** Flaggan med antalet trådar, eller ingenting när programmet får välja själv. Ett fast antal gäller före datorns. */
export const tradar = (flagga: string, fast?: number): string[] => {
  const antal = fast ?? antalTradar();
  return antal === null ? [] : [flagga, String(antal)];
};
/** Utelämnat väljs antalet efter datorn. Samma rutor ger samma byte på en annan dator bara när det är fast. */
type Fasttradar = { readonly tradar?: number };

const lasTakt = (text = ''): Takt | null => {
  const [taljare = 0, namnare = 0] = text.split('/').map(Number);
  return taljare > 0 && namnare > 0 ? { taljare, namnare } : null;
};

/**
 * Sant om varje ruta ligger på sin plats i en jämn takt. Tiderna är heltal i filens tidsenhet, så ett steg fel är
 * avrundning, om steget inte är en stor del av en ruta. Flera rutor kräver också att tiden går framåt: då är toleransen
 * högst en fjärdedels ruta, så varje tid är senare än den förra. Filhuvudets två takter räcker inte: i MKV är de lika ändå.
 */
export function arJamn(tider: readonly number[]): boolean {
  const [forsta = 0] = tider;
  const ruta = ((tider.at(-1) ?? 0) - forsta) / Math.max(1, tider.length - 1);
  if (tider.length > 1 && ruta <= 0) return false;
  return tider.every((tid, i) => Math.abs(tid - forsta - i * ruta) <= Math.min(1.001, ruta / 4));
}

type Strom = {
  readonly codec_type?: string;
  readonly width?: number;
  readonly height?: number;
  readonly avg_frame_rate?: string;
  readonly r_frame_rate?: string;
  readonly disposition?: { readonly attached_pic?: number };
  readonly side_data_list?: readonly { readonly rotation?: number }[];
};

export async function lasFilm(fil: string, korning: Korning): Promise<Filmfakta> {
  const fraga = (...argument: string[]): Programval => ({
    ...korning,
    program: 'ffprobe',
    argument: ['-v', 'error', ...tradar('-threads'), ...argument, ...indatafil(fil)],
  });

  const falt = 'stream=codec_type,width,height,avg_frame_rate,r_frame_rate:stream_disposition=attached_pic:stream_side_data=rotation';
  const { streams = [] } = JSON.parse(await textUr(fraga('-show_entries', falt, '-of', 'json'))) as { streams?: readonly Strom[] };
  // Ett omslag är också en ström av bilder. V i valet nedan hoppar över samma strömmar.
  const film = streams.find((strom) => strom.codec_type === 'video' && !strom.disposition?.attached_pic);
  const takt = lasTakt(film?.avg_frame_rate) ?? lasTakt(film?.r_frame_rate);
  if (!film?.width || !film.height || !takt) throw new Error('Filen har ingen film som går att läsa.');

  // En rad per ruta: en lång film ger mer text än textUr tar emot. Bara talen sparas.
  let rutor = 0;
  const tider: number[] = [];
  await raderUr({
    ...fraga('-count_frames', '-select_streams', 'V:0', '-show_entries', 'stream=nb_read_frames:frame=best_effort_timestamp', '-of', 'csv'),
    hogst: RUTRADER_HOGST,
    ta: (rad) => {
      const [, slag, tal] = /^(frame|stream),(-?\d+)/.exec(rad) ?? [];
      if (slag === 'frame') tider.push(Number(tal));
      else if (slag === 'stream') rutor = Number(tal);
    },
  });
  if (rutor === 0) throw new Error('Filmen har inga rutor.');

  const vridning = film.side_data_list?.find(({ rotation }) => rotation !== undefined)?.rotation ?? 0;
  const liggande = Math.abs(vridning) % 180 === 90;
  return {
    bredd: liggande ? film.height : film.width,
    hojd: liggande ? film.width : film.height,
    rutor,
    takt,
    jamnTakt: tider.length === rutor && arJamn(tider),
    ljud: streams.some((strom) => strom.codec_type === 'audio'),
  };
}

/** Delar strömmen i bitar om exakt en ruta. Varje bit är ny, så mottagaren får behålla den. */
async function* delaIRutor(ut: AsyncIterable<Uint8Array>, storlek: number, antal: number): AsyncGenerator<Uint8Array> {
  let ruta = new Uint8Array(0);
  let fyllt = 0;
  let klara = 0;
  for await (const bit of ut) {
    for (let last = 0; last < bit.length; ) {
      if (fyllt === 0) ruta = new Uint8Array(storlek);
      const del = bit.subarray(last, last + storlek - fyllt);
      ruta.set(del, fyllt);
      last += del.length;
      fyllt += del.length;
      if (fyllt < storlek) continue;
      fyllt = 0;
      klara += 1;
      if (klara > antal) throw new Error(`Filmen gav fler än ${antal} rutor.`);
      yield ruta;
    }
  }
  if (klara !== antal || fyllt > 0) throw new Error(`Filmen gav ${klara} rutor av ${antal}.`);
}

/**
 * Rutorna fran till och med till, räknat från 0 och från filmens början. Varje bit är exakt en ruta, vriden som filmen
 * visas och skalad till bredd och hojd. Kommer det färre är det ett fel, och gor får det innan den är klar.
 */
export async function medRutor<T>(
  fil: string,
  val: { readonly bredd: number; readonly hojd: number; readonly fran: number; readonly till: number; readonly form: Bildform } & Fasttradar,
  korning: Korning,
  gor: (rutor: AsyncIterable<Uint8Array>) => Promise<T>,
): Promise<T> {
  const { bredd, hojd, fran, till, form, tradar: fast } = val;
  if (!(Number.isInteger(fran) && Number.isInteger(till) && fran >= 0 && fran <= till)) throw new Error(`Rutorna ${fran} till ${till} går inte att läsa.`);
  const filter = [`trim=start_frame=${fran}:end_frame=${till + 1}`, 'setpts=PTS-STARTPTS', `scale=${bredd}:${hojd}:out_range=pc`, `format=${form}`];
  return korProgram({
    ...korning,
    program: 'ffmpeg',
    argument: [
      '-hide_banner', '-v', 'error', '-nostdin', ...tradar('-filter_threads', fast), ...tradar('-threads', fast), ...indatafil(fil),
      '-map', '0:V:0', '-vf', filter.join(','), '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1',
    ],
    las: (ut) => gor(delaIRutor(ut, bredd * hojd * BYTE[form], till - fran + 1)),
  });
}

/** Skriver en H.264-film utan ljud och ger antalet rutor. En ruta med fel storlek stoppar filmen. Filen får sitt namn först när den är hel. */
export async function skrivFilm(
  fil: string,
  val: { readonly bredd: number; readonly hojd: number; readonly takt: Takt; readonly form: Bildform; readonly crf: number } & Fasttradar,
  rutor: AsyncIterable<Uint8Array>,
  korning: Korning,
): Promise<number> {
  const { bredd, hojd, takt, form, crf, tradar: fast } = val;
  const storlek = bredd * hojd * BYTE[form];
  let antal = 0;
  async function* indata(): AsyncGenerator<Uint8Array> {
    for await (const ruta of rutor) {
      if (ruta.length !== storlek) throw new Error(`Ruta ${antal} har ${ruta.length} byte och inte ${storlek}.`);
      antal += 1;
      yield ruta;
    }
  }

  // Färgerna skrivs i BT.709 och märks så, som originalen. Utan märkningen gissar webbläsaren, och färgen skiftar.
  const filter = [
    'scale=in_range=pc:out_range=tv:out_color_matrix=bt709',
    'format=yuv420p',
    'setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709',
  ];
  const halv = `${fil}.${randomUUID()}.tmp`;
  try {
    await textUr({
      ...korning,
      program: 'ffmpeg',
      argument: [
        '-hide_banner', '-v', 'error', ...tradar('-filter_threads', fast),
        '-f', 'rawvideo', '-pixel_format', form, '-video_size', `${bredd}x${hojd}`, '-framerate', `${takt.taljare}/${takt.namnare}`, '-i', 'pipe:0',
        '-vf', filter.join(','), '-fps_mode', 'passthrough', '-c:v', 'libx264', '-crf', String(crf), ...tradar('-threads', fast),
        '-an', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-movflags', '+faststart', '-f', 'mp4', `file:${halv}`,
      ],
      indata: indata(),
    });
    if (antal === 0) throw new Error('Filmen fick inga rutor.');
    await rename(halv, fil);
    return antal;
  } finally {
    await rm(halv, { force: true });
  }
}
