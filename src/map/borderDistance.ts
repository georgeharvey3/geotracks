import { neighbors } from "topojson-client";
import type { GeometryCollection } from "topojson-specification";

import {
  Coordinates,
  countryCoordinates,
  countryFeatures,
  topology,
} from "./geography";

// The hint a wrong guess earns: how far its country's border is from the
// answer's, in km, and 0 when the two touch.
//
// It replaced a centroid-to-centroid distance, which was wrong in the way a
// player notices first: Canada guessed for the United States read 2,262 km,
// for two countries that share the longest border in the world. Measuring
// border to border makes the closest guess the warmest one.

const EARTH_RADIUS_KM = 6371;

// The closest pair is found on a sample of each outline, then refined at full
// resolution around the winning pair. Russia's outline alone runs to many
// thousands of points; comparing two such outlines point for point is a
// visible stall on a phone. Sampled at this size, the refinement recovers the
// distance to within the rounding below, in under 5 ms for the largest pairs.
const SAMPLE_POINTS = 250;

// Figures are rounded to this. The measure is not finer than the 1:50m outline
// it is taken from, and "1,237 km" would claim a precision it does not have.
const ROUND_TO_KM = 10;

/** Every pair of countries that share a border, exactly, from the TopoJSON. */
const neighbourPairs: ReadonlySet<string> = (() => {
  const collection = topology.objects
    .countries as unknown as GeometryCollection;
  const geometries = collection.geometries;
  const pairs = new Set<string>();
  neighbors(geometries as never).forEach((list, i) => {
    const a = geometries[i]?.id;
    for (const j of list) {
      const b = geometries[j]?.id;
      if (a !== undefined && b !== undefined) pairs.add(`${a}|${b}`);
    }
  });
  return pairs;
})();

function collectPoints(value: unknown, out: Coordinates[]) {
  if (!Array.isArray(value)) return;
  if (typeof value[0] === "number") {
    out.push(value as unknown as Coordinates);
    return;
  }
  for (const item of value) collectPoints(item, out);
}

/**
 * A country's outline as unit vectors, x y z in turn: the dot product of two is
 * the cosine of the angle between them, so the closest pair is the largest dot
 * product, found with no trigonometry in the loop. Built once per country.
 */
const outlines = new Map<string, Float64Array>();

function outlineOf(code: string): Float64Array {
  const cached = outlines.get(code);
  if (cached) return cached;
  const points: Coordinates[] = [];
  const shape = countryFeatures.find((feature) => feature.id === code);
  if (shape) {
    collectPoints(
      (shape.geometry as { coordinates?: unknown } | null)?.coordinates,
      points,
    );
  }
  if (points.length === 0) {
    const centroid = countryCoordinates(code);
    if (centroid) points.push(centroid);
  }
  const vectors = new Float64Array(points.length * 3);
  points.forEach(([lon, lat], i) => {
    const λ = (lon * Math.PI) / 180;
    const φ = (lat * Math.PI) / 180;
    vectors[i * 3] = Math.cos(φ) * Math.cos(λ);
    vectors[i * 3 + 1] = Math.cos(φ) * Math.sin(λ);
    vectors[i * 3 + 2] = Math.sin(φ);
  });
  outlines.set(code, vectors);
  return vectors;
}

const dot = (a: Float64Array, i: number, b: Float64Array, j: number) =>
  a[i * 3]! * b[j * 3]! +
  a[i * 3 + 1]! * b[j * 3 + 1]! +
  a[i * 3 + 2]! * b[j * 3 + 2]!;

/** The shortest distance between two outlines, in radians. */
function closest(a: Float64Array, b: Float64Array): number {
  const countA = a.length / 3;
  const countB = b.length / 3;
  const strideA = Math.max(1, Math.ceil(countA / SAMPLE_POINTS));
  const strideB = Math.max(1, Math.ceil(countB / SAMPLE_POINTS));
  let best = -Infinity;
  let bestA = 0;
  let bestB = 0;
  for (let i = 0; i < countA; i += strideA) {
    for (let j = 0; j < countB; j += strideB) {
      const d = dot(a, i, b, j);
      if (d > best) [best, bestA, bestB] = [d, i, j];
    }
  }
  const fromA = Math.max(0, bestA - strideA);
  const toA = Math.min(countA, bestA + strideA);
  const fromB = Math.max(0, bestB - strideB);
  const toB = Math.min(countB, bestB + strideB);
  for (let i = fromA; i < toA; i++) {
    for (let j = fromB; j < toB; j++) {
      const d = dot(a, i, b, j);
      if (d > best) best = d;
    }
  }
  return Math.acos(Math.min(1, Math.max(-1, best)));
}

const cache = new Map<string, number>();

/**
 * The distance between two countries' borders in km, rounded, or 0 when they
 * share one. Undefined only for a code the app has no geography for at all.
 */
export function borderDistanceKm(from: string, to: string): number | undefined {
  const key = from < to ? `${from}|${to}` : `${to}|${from}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  let km: number;
  if (neighbourPairs.has(key)) {
    km = 0;
  } else {
    const a = outlineOf(from);
    const b = outlineOf(to);
    if (a.length === 0 || b.length === 0) return undefined;
    const exact = closest(a, b) * EARTH_RADIUS_KM;
    // Never 0 for two countries that do not touch: 0 means "shares a border".
    km = Math.max(ROUND_TO_KM, Math.round(exact / ROUND_TO_KM) * ROUND_TO_KM);
  }
  cache.set(key, km);
  return km;
}
