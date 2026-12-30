import { studio } from '../texter/studio.ts';

const { kartan } = studio;
const RADER = [1, 2, 3, 4, 5, kartan.dealern];
const KORT = [1, 2, 3, 4, 5];
// Påhittat: rad och kort för rutorna som saknas, och den ruta som någon har tryckt på.
const SAKNAS = ['0 4', '2 3', '2 4', '4 2', '5 4'];
const VALD = '1 0';

/** Kartan som bild: en ruta för varje kort till varje plats. En fylld ruta finns, och en streckad saknas. */
export function Kartbild({ namn }: { namn: string }) {
  return (
    <svg viewBox="0 0 640 400" role="img" aria-label={namn} fontSize={18}>
      <rect width={640} height={400} className="fill-yta" />
      <g className="fill-svag">
        <text x={24} y={44}>{kartan.plats}</text>
        {KORT.map((kort, x) => (
          <text key={kort} x={164 + x * 100} y={44} textAnchor="middle">{x === 0 ? `${kartan.kort} ${kort}` : kort}</text>
        ))}
      </g>
      {RADER.map((plats, y) => (
        <g key={plats}>
          <text x={24} y={89 + y * 54} className="fill-skrift">{plats}</text>
          {KORT.map((kort, x) => {
            const ruta = { x: 118 + x * 100, y: 60 + y * 54, width: 92, height: 46, rx: 8, strokeWidth: 2 };
            if (SAKNAS.includes(`${y} ${x}`)) return <rect key={kort} {...ruta} strokeDasharray="6 6" className="fill-none stroke-faltkant" />;
            const vald = VALD === `${y} ${x}`;
            return (
              <g key={kort}>
                <rect {...ruta} className={vald ? 'fill-accent stroke-accent' : 'fill-skrift/75 stroke-skrift'} />
                <path d={`M${ruta.x + 37} ${ruta.y + 23}l6 7 12-14`} className="fill-none stroke-bakgrund" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
              </g>
            );
          })}
        </g>
      ))}
    </svg>
  );
}
