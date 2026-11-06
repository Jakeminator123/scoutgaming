'use client';
// Dealern som utsnitt: VILA-bilden eller grundloopens första ruta, grönnycklad en gång i webbläsaren och
// sparad som bild i minnet. Ett utsnitt per dealer och ram, så att biblioteket, katalogen och affischerna
// delar arbetet. Går det inte att nyckla visas dealerns initial i stället för en trasig bild.
import { useEffect, useState } from 'react';
import type { DealerDoc } from '../lib/coordinates/types.mjs';
import { keyPixels } from './key.mjs';
import { mediaUrl } from './barrier';
import type { DealerStill } from './model';

export type CutoutFrame = 'portrait' | 'plane';
type Source = { still: DealerStill; chroma: DealerDoc['chroma']; body: DealerDoc['body']; plane: DealerDoc['plane'] };
export type CutoutProps = { still: DealerStill | null; chroma: DealerDoc['chroma']; body: DealerDoc['body']; plane: DealerDoc['plane'] };

/** Ramen i dealerplanets pixlar. Porträtt: hjässan till händerna. Plan: hela planet ned till beskärningen. */
function frameRect({ body, plane }: Source, frame: CutoutFrame) {
  if (frame === 'plane') return { x: 0, y: 0, width: plane.width, height: Math.min(body.cropHeight, plane.height) };
  const top = Math.max(0, body.crownY - 60), height = Math.min(plane.height, body.handY + 24) - top, width = Math.min(plane.width, height * .92);
  return { x: (plane.width - width) / 2, y: top, width, height };
}

async function frameOf(url: string, video: boolean): Promise<CanvasImageSource> {
  if (!video) { const image = new Image(); image.src = url; await image.decode(); return image; }
  const clip = document.createElement('video');
  clip.muted = true; clip.playsInline = true; clip.preload = 'auto'; clip.src = url;
  await new Promise<void>((resolve, reject) => { clip.onloadeddata = () => resolve(); clip.onerror = () => reject(new Error('Klippet kunde inte läsas')); });
  return clip;
}

async function makeCutout(source: Source, frame: CutoutFrame): Promise<string> {
  const picture = await frameOf(mediaUrl(source.still.path, source.still.sha256), source.still.video);
  const rect = frameRect(source, frame), scale = Math.min(1, 720 / rect.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(rect.width * scale); canvas.height = Math.round(rect.height * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Duken stöds inte');
  // Källan kan vara större eller mindre än planet: rutan läses i planets andelar.
  const width = 'videoWidth' in picture ? picture.videoWidth : (picture as HTMLImageElement).naturalWidth, height = 'videoHeight' in picture ? picture.videoHeight : (picture as HTMLImageElement).naturalHeight;
  const sx = width / source.plane.width, sy = height / source.plane.height;
  context.drawImage(picture, rect.x * sx, rect.y * sy, rect.width * sx, rect.height * sy, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  keyPixels(pixels.data, canvas.width, canvas.height, source.chroma, { origin: rect, scale, plane: source.plane });
  context.putImageData(pixels, 0, 0);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', .92));
  if (!blob) throw new Error('Utsnittet kunde inte sparas');
  return URL.createObjectURL(blob);
}

const made = new Map<string, Promise<string>>();
function cutoutOf(source: Source, frame: CutoutFrame) {
  const key = `${source.still.path}|${source.still.sha256 ?? ''}|${frame}`;
  let cutout = made.get(key);
  if (!cutout) { cutout = makeCutout(source, frame); made.set(key, cutout); cutout.catch(() => made.delete(key)); }
  return cutout;
}

/** Utsnittets adress, eller null tills det är klart och när det inte går att göra. */
export function useCutout({ still, chroma, body, plane }: CutoutProps, frame: CutoutFrame) {
  const [state, setState] = useState<{ key: string; url: string | null; failed: boolean } | null>(null);
  const key = still ? `${still.path}|${still.sha256 ?? ''}|${frame}` : '';
  useEffect(() => {
    if (!still) return;
    let alive = true;
    cutoutOf({ still, chroma, body, plane }, frame).then(url => { if (alive) setState({ key, url, failed: false }); }, () => { if (alive) setState({ key, url: null, failed: true }); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = state?.key === key ? state : null;
  return { url: current?.url ?? null, failed: !still || Boolean(current?.failed) };
}

export function DealerCutout({ name, frame = 'portrait', className, ...source }: CutoutProps & { name: string; frame?: CutoutFrame; className?: string }) {
  const { url, failed } = useCutout(source, frame);
  // eslint-disable-next-line @next/next/no-img-element
  if (url) return <img className={className} src={url} alt={name} decoding="async" />;
  return failed ? <span className="vs-initial" role="img" aria-label={`Ingen bild av ${name} ännu`}>{name.slice(0, 1)}</span> : null;
}
