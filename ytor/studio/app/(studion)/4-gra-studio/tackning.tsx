import { graStudio as ord, saknadtext } from '../../../texter/gra-studio.ts';
import type { Saknadgrupp } from './saknas.ts';

/** Vanliga rader utan ram, för de går inte att trycka på. */
function Lista({ rubrik, grupper }: { rubrik: string; grupper: readonly Saknadgrupp[] }) {
  if (grupper.length === 0) return null;
  const namnen = grupper.map(saknadtext);
  return (
    <div className="mt-3">
      <h4 className="text-base font-medium">{rubrik}</h4>
      <ul className="mt-1 flex flex-col gap-0.5 text-base text-svag">
        {namnen.map((namn) => (
          <li key={namn}>{namn}</li>
        ))}
      </ul>
    </div>
  );
}

/** Det som saknas, att läsa utan att trycka på en ruta. Det som en runda kräver står först. Listan är dockans och visas inte under Film. */
export function Tackning({ saknas, dockaVald }: { saknas: readonly Saknadgrupp[]; dockaVald: boolean }) {
  if (!dockaVald) {
    return (
      <section className="min-w-0">
        <h3 className="text-lg">{ord.saknas.rubrik}</h3>
        <p className="mt-1 text-base text-svag">{ord.saknas.film}</p>
      </section>
    );
  }
  return (
    <section className="min-w-0">
      <h3 className="text-lg">{ord.saknas.rubrik}</h3>
      {saknas.length === 0 ? <p className="mt-1 text-base text-svag">{ord.saknas.inget}</p> : null}
      <Lista rubrik={ord.saknas.kravs} grupper={saknas.filter(({ kravs }) => kravs)} />
      <Lista rubrik={ord.saknas.resten} grupper={saknas.filter(({ kravs }) => !kravs)} />
    </section>
  );
}
