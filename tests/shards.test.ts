import { expect, test } from "vitest";
import { breakGlass, type Point } from "@/lib/shards";

const inside = ([x, y]: Point, shape: Point[]) => {
  let hit = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [xi, yi] = shape[i], [xj, yj] = shape[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
/** Repeatable random numbers, so a failure can be run again. */
const seeded = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

test("the pieces of glass cover the whole screen without gaps, wherever it is pressed", () => {
  const screens: [number, number, number, number][] = [[1280, 800, 6, 2], [390, 844, 5, 1], [2560, 1080, 6, 2]];
  for (const [w, h, spokes, rings] of screens) for (const from of [[0, 0], [w, h], [w / 2, h / 2], [w * 0.9, h * 0.1]] as Point[]) for (let seed = 1; seed <= 25; seed++) {
    const random = seeded(seed * 7919);
    const { shards } = breakGlass(w, h, from, spokes, rings, random);
    expect(shards).toHaveLength(spokes * (rings + 1));
    for (let i = 0; i < 60; i++) {
      const point: Point = [random() * w, random() * h];
      const n = shards.filter((s) => inside(point, s.points)).length;
      expect(n % 2, `${w}x${h} from ${from}, seed ${seed}, at ${point}`).toBe(1);
    }
  }
});
