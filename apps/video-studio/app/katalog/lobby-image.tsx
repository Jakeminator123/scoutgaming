'use client';
// Dealerns lobbybild från exporten (agent D skriver workspace-filen bakom /api/export/files/lobbymedia/<id>/lobbybild.jpg).
// Finns den inte visas en platshållare som säger det, i stället för en trasig bild. På webben finns ingen
// export (available: false), så bilden begärs inte alls.
import { useEffect, useRef, useState } from 'react';
import { skapaUrl } from '../../lib/base-path.mjs';
import styles from './katalog.module.css';

export function LobbyImage({ dealerId, name, available = true }: { dealerId: string; name: string; available?: boolean }) {
  const [missing, setMissing] = useState(!available);
  const image = useRef<HTMLImageElement>(null);
  // Bilden kan ha fallerat innan sidan hydrerades; då kom inget onError.
  useEffect(() => { const el = image.current; if (el && el.complete && el.naturalWidth === 0) setMissing(true); }, []);
  const src = skapaUrl(`/api/export/files/lobbymedia/${encodeURIComponent(dealerId)}/lobbybild.jpg`);
  if (missing) {
    return <div className={styles.placeholder} role="img" aria-label={`Ingen lobbybild för ${name} ännu`}>
      <svg width="120" height="140" viewBox="0 0 120 140" aria-hidden="true"><ellipse cx="60" cy="46" rx="28" ry="33" fill="#C49A7C" opacity="0.55" /><path d="M10 140 C10 96 30 84 60 84 C90 84 110 96 110 140 Z" fill="#0D1714" opacity="0.45" /></svg>
      <span className={styles.placeholderNote}>{available ? 'Ingen lobbybild ännu · skapas vid export' : 'Ingen lobbybild här · skapas vid export i den lokala studion'}</span>
    </div>;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={image} className={styles.portrait} src={src} alt={`${name}, lobbybild`} decoding="async" onError={() => setMissing(true)} />;
}
