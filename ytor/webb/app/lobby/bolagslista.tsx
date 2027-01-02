import { Valrad } from '../../delar/valrad.tsx';
import type { Bolag } from './katalog.ts';
import { lobbyvag } from './lobbyval.ts';

/** Spelbolagen att välja bland. Finns bara i Scouts lobby. */
export function Bolagslista({ namn, bolagen }: { namn: string; bolagen: readonly Bolag[] }) {
  return (
    <ul aria-label={namn} className="border-t border-linje">
      {bolagen.map((bolag) => (
        <li key={bolag.slug}>
          <Valrad href={lobbyvag({ bolag: bolag.slug })} rad={bolag.slug} namn={bolag.namn} />
        </li>
      ))}
    </ul>
  );
}
