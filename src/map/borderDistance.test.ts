import { describe, expect, it } from "vitest";

import { borderDistanceKm } from "./borderDistance";

describe("borderDistanceKm", () => {
  it("is 0 for countries that share a border", () => {
    expect(borderDistanceKm("CA", "US")).toBe(0);
    expect(borderDistanceKm("FR", "ES")).toBe(0);
  });

  it("measures border to border, not centre to centre", () => {
    // The Strait of Dover is about 33 km wide; the centroids are ~750 km apart.
    const km = borderDistanceKm("GB", "FR")!;
    expect(km).toBeGreaterThan(0);
    expect(km).toBeLessThanOrEqual(60);
  });

  it("is the same in both directions", () => {
    expect(borderDistanceKm("AU", "NZ")).toBe(borderDistanceKm("NZ", "AU"));
  });

  it("never reads 0 for countries that do not touch", () => {
    expect(borderDistanceKm("JP", "KR")).toBeGreaterThan(0);
  });

  it("measures from the centroid for a country with no polygon", () => {
    // Tuvalu is a straggler with no outline in the 1:50m geometry.
    expect(borderDistanceKm("TV", "FJ")).toBeGreaterThan(0);
  });

  it("is undefined for a code the app has no geography for", () => {
    expect(borderDistanceKm("XX", "FR")).toBeUndefined();
  });
});
