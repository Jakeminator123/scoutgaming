// Port av Palma Lounges lounge-motion.ts. Rena funktioner av förlopp och tid; ingen väggklocka.
export const clamp01 = value => Math.max(0, Math.min(1, value));
export const smooth = value => { const x = clamp01(value); return x * x * (3 - 2 * x); };
/** Noll hastighet i båda ändar; mitten hålls så att ljus- och dörrhändelser inte stressas. */
export function envelope(progress, attack = .22, release = .2) { return smooth(progress / attack) * smooth((1 - progress) / release); }

/** Tvåleds invers kinematik: planterade fötter, lyft svingben, knäböj. Enheter i meter. */
export function legPose(cycle, side) {
  const phase = ((cycle + (side < 0 ? .5 : 0)) % 1 + 1) % 1;
  const stance = phase < .62;
  const swing = (phase - .62) / .38;
  const z = stance ? .24 - .48 * phase / .62 : -.24 + .48 * smooth(swing);
  const lift = stance ? 0 : Math.sin(swing * Math.PI) * .11;
  const y = -.82 + lift;
  const length = .43;
  const distance = Math.min(Math.hypot(y, z), length * 2 - .001);
  const hip = -Math.atan2(z, -y) - Math.acos(distance / (2 * length));
  const knee = 2 * Math.acos(distance / (2 * length));
  return { hip, knee, ankle: -hip - knee, footHeight: lift };
}

export function guestMotion(progress, peek, seed, index) {
  const p = clamp01((progress - index * .035) / (1 - index * .035));
  const direction = seed % 2 ? -1 : 1;
  // Tittar in: kommer, stannar, går tillbaka. Gångfasen följer sträckan, inte tiden.
  const travel = peek ? (p < .38 ? smooth(p / .38) : p > .67 ? 1 - smooth((p - .67) / .33) : 1) : smooth(p);
  const distance = travel * (peek ? 2.25 : 6.5);
  const cycle = distance / .74 + index * .24;
  const moving = peek ? (p > .38 && p < .67 ? 0 : 1) : 1;
  return {
    x: peek ? -9.5 + distance : -7.25 + (distance - 3.25) * direction + index * .42,
    cycle, bob: Math.sin(cycle * Math.PI * 4) * .014 * moving,
    turn: peek ? (p > .67 ? -Math.PI / 2 : p < .38 ? Math.PI / 2 : (1 - smooth((p - .38) / .12)) * Math.PI / 2) : direction * Math.PI / 2,
    sway: Math.sin(cycle * Math.PI * 2) * .018 * moving, moving,
  };
}
