export type Point = [x: number, y: number];
export type Shard = { points: Point[]; drift: Point; band: number };

/**
 * Breaks a screen into pieces around the point that was pressed: jagged spokes run out past the
 * corners and uneven rings cut across them. Every point of the screen is in exactly one piece.
 */
export function breakGlass(width: number, height: number, [cx, cy]: Point, spokes: number, rings: number, random = Math.random) {
  const size = Math.hypot(width, height);
  const wobble = (amount: number) => (random() - 0.5) * 2 * amount;
  const turn = random() * Math.PI * 2;
  const spin = Array.from({ length: spokes }, (_, i) => turn + ((i + wobble(0.27)) / spokes) * Math.PI * 2);
  const at = (angle: number, r: number): Point => [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
  // Points shared by neighbouring pieces are made once, so the pieces fit exactly.
  const knees = spin.map((angle) => Array.from({ length: rings }, (_, k) => at(angle + wobble(0.06), size * (0.13 + 0.27 * k) * (1 + wobble(0.28)))));
  const ends = spin.map((angle) => at(angle, size * 1.8));
  const jag = ([x0, y0]: Point, [x1, y1]: Point, amount: number): Point[] =>
    [0.3, 0.62].map((t) => { const off = wobble(amount); return [x0 + (x1 - x0) * t - (y1 - y0) * off, y0 + (y1 - y0) * t + (x1 - x0) * off]; });

  // sides[i][k] runs along spoke i from ring k to the next; rims[i][k] runs along ring k to the next spoke.
  const stops = knees.map((knee, i) => [[cx, cy] as Point, ...knee, ends[i]]);
  const sides = stops.map((s) => s.slice(1).map((end, k) => [s[k], ...jag(s[k], end, k < rings ? 0.07 : 0.018), end]));
  const rims = knees.map((knee, i) => knee.map((from, k) => [from, ...jag(from, knees[(i + 1) % spokes][k], 0.07), knees[(i + 1) % spokes][k]]));

  const shards: Shard[] = [];
  for (let i = 0; i < spokes; i++) for (let band = 0; band <= rings; band++) {
    const next = (i + 1) % spokes;
    const points = [
      ...sides[i][band], ...(band < rings ? rims[i][band].slice(1) : []), ...[...sides[next][band]].reverse().slice(band < rings ? 1 : 0),
      ...(band ? [...rims[i][band - 1]].reverse().slice(1, -1) : []),
    ];
    const middle = (spin[i] + (next ? spin[next] : spin[0] + Math.PI * 2)) / 2;
    shards.push({ points, drift: [Math.cos(middle), Math.sin(middle)], band });
  }

  // Hairline cracks that branch off the spokes and stop short. They mark the glass but don't cut it.
  const hairs = knees.flatMap((knee, i) => knee.map((from, k): Point[] => {
    const angle = spin[i] + (random() < 0.5 ? -1 : 1) * (0.35 + random() * 0.4), r = size * (0.05 + random() * 0.09) * (k + 1);
    const mid: Point = [from[0] + Math.cos(angle) * r * 0.5, from[1] + Math.sin(angle) * r * 0.5];
    return [from, mid, [mid[0] + Math.cos(angle + wobble(0.5)) * r * 0.6, mid[1] + Math.sin(angle + wobble(0.5)) * r * 0.6]];
  }));
  return { shards, spokes: sides.map((s) => s.flat()), rims: rims.flat(), hairs };
}
