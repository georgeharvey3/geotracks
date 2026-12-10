import { mapViewport, panExtent } from "./viewport";

const width = (v: ReturnType<typeof mapViewport>) =>
  v.extent[1][0] - v.extent[0][0];
const height = (v: ReturnType<typeof mapViewport>) =>
  v.extent[1][1] - v.extent[0][1];

describe("mapViewport", () => {
  it("draws an unmeasured box as the 800×400 map it always was", () => {
    const v = mapViewport(0, 0, true);
    expect(v.width).toBe(800);
    expect(v.height).toBe(400);
  });

  it("takes the box's own shape, so nothing is cropped behind d3-zoom's back", () => {
    const v = mapViewport(1440, 900, true);
    expect(v.width / v.height).toBeCloseTo(1440 / 900);
  });

  // A laptop is narrower than the world's 2:1. Covering fills its height and
  // lets the world run off both sides — which the pan bounds must then reach,
  // or Japan sits half off the right edge for good.
  it("lets a covering map pan sideways on a screen narrower than the world", () => {
    const v = mapViewport(1440, 900, true);
    expect(v.extent[0][0]).toBeLessThan(0);
    expect(v.extent[1][0]).toBeGreaterThan(v.width);
    expect(height(v)).toBeCloseTo(v.height);
  });

  it("lets a covering map pan up and down on a screen wider than the world", () => {
    const v = mapViewport(2400, 600, true);
    expect(width(v)).toBeCloseTo(v.width);
    expect(v.extent[0][1]).toBeLessThan(0);
    expect(v.extent[1][1]).toBeGreaterThan(v.height);
  });

  // The extent is the land's own edge, so a map panned all the way down stops
  // with Antarctica on the frame rather than a band of sea under it.
  it("bounds panning at the world's edges, not the box's", () => {
    const v = mapViewport(2400, 600, true);
    expect(v.extent[1][1] - v.height / 2).toBeCloseTo(height(v) / 2);
  });

  it("fits the whole world inside a box it does not cover", () => {
    const v = mapViewport(390, 600, false);
    expect(v.extent[0][0]).toBeCloseTo(0);
    expect(v.extent[1][0]).toBeCloseTo(v.width);
    expect(v.extent[0][1]).toBeGreaterThan(0);
    expect(v.extent[1][1]).toBeLessThan(v.height);
  });

  // Strokes and markers are sized in viewBox units, tuned when every map was
  // 800×400 and scaled by CSS. The new viewBox is scaled by the same factor.
  it("keeps the furniture the size it was on screen", () => {
    const v = mapViewport(1440, 900, true);
    expect(900 / v.height).toBeCloseTo(Math.max(1440 / 800, 900 / 400));
  });

  // Pan past the edge: either edge of the world can come to the middle of the
  // screen, so Japan can sit in the centre rather than against the frame.
  it("lets either edge of the world pan to the middle of the screen", () => {
    const v = mapViewport(1440, 900, true);
    for (const zoom of [1, 4]) {
      const [[left], [right]] = panExtent(v, zoom);
      const halfScreen = v.width / 2 / zoom;
      expect(v.extent[0][0] - left).toBeCloseTo(halfScreen);
      expect(right - v.extent[1][0]).toBeCloseTo(halfScreen);
    }
  });

  it("adds no slack up and down, so the land stays flush with the frame", () => {
    const v = mapViewport(2400, 600, true);
    const [[, top], [, bottom]] = panExtent(v, 3);
    expect(top).toBe(v.extent[0][1]);
    expect(bottom).toBe(v.extent[1][1]);
  });
});
