const CURVE_POINTS = 33;

/** A fade that keeps the two tracks together as loud as one: each follows a quarter of a sine wave. */
export function equalPower(from: number, to: number): Float32Array {
  const rising = to >= from;
  return Float32Array.from({ length: CURVE_POINTS }, (_, i) => {
    const angle = (i / (CURVE_POINTS - 1)) * (Math.PI / 2);
    return rising ? from + (to - from) * Math.sin(angle) : to + (from - to) * Math.cos(angle);
  });
}
