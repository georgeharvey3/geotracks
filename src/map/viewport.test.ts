import {
  MapViewport,
  View,
  clampView,
  glideView,
  keepView,
  mapViewport,
  panExtent,
  viewShowing,
} from "./viewport";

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
  // with the land on the frame rather than a band of sea under it.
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
  it("lets any edge of the world pan to the middle of the screen", () => {
    const v = mapViewport(1440, 900, true);
    for (const zoom of [1, 4]) {
      const [[left, top], [right, bottom]] = panExtent(v, zoom);
      const halfWidth = v.width / 2 / zoom;
      const halfHeight = v.height / 2 / zoom;
      expect(v.extent[0][0] - left).toBeCloseTo(halfWidth);
      expect(right - v.extent[1][0]).toBeCloseTo(halfWidth);
      expect(v.extent[0][1] - top).toBeCloseTo(halfHeight);
      expect(bottom - v.extent[1][1]).toBeCloseTo(halfHeight);
    }
  });
});

const NONE = { top: 0, right: 0, bottom: 0, left: 0 };

/** Where a point of the unit projection is on screen, in px. */
const onScreen = (
  [x, y]: [number, number],
  view: View,
  { unit, scale, translate }: MapViewport,
) => [
  unit * (view.k * (x * scale + translate[0]) + view.x),
  unit * (view.k * (y * scale + translate[1]) + view.y),
];

describe("clampView", () => {
  it("stops a pan with the world's edge in the middle of the screen", () => {
    const v = mapViewport(414, 610, true);
    for (const k of [1, 4]) {
      const west = clampView({ x: 1e6, y: 0, k }, v);
      expect(west.x + v.extent[0][0] * k).toBeCloseTo(v.width / 2);
      const east = clampView({ x: -1e6, y: 0, k }, v);
      expect(east.x + v.extent[1][0] * k).toBeCloseTo(v.width / 2);
    }
  });
});

describe("keepView", () => {
  const tall = mapViewport(414, 650, true);
  const short = mapViewport(414, 610, true);
  const peru: [number, number] = [-1.2, 0.15];

  // The first guess adds a row to the tray, which takes it from the map.
  it("holds the land still on screen when the tray grows, and when it shrinks", () => {
    for (const before of [
      { x: 0, y: 0, k: 1 },
      { x: 250, y: 0, k: 1 },
      { x: 100, y: -300, k: 3 },
    ]) {
      const after = keepView(before, tall, short);
      const [x, y] = onScreen(peru, before, tall);
      const [x2, y2] = onScreen(peru, after, short);
      expect(x2).toBeCloseTo(x!);
      expect(y2).toBeCloseTo(y!);

      const back = keepView(after, short, tall);
      expect(back.x).toBeCloseTo(before.x);
      expect(back.y).toBeCloseTo(before.y);
      expect(back.k).toBeCloseTo(before.k);
    }
  });

  it("keeps the zoom and the centre when the screen itself changes shape", () => {
    const wide = mapViewport(896, 414, true);
    const before = { x: -400, y: -300, k: 3 };
    const after = keepView(before, tall, wide);
    expect(after.k).toBe(3);

    const centre = (view: View, v: MapViewport) => [
      ((v.width / 2 - view.x) / view.k - v.translate[0]) / v.scale,
      ((v.height / 2 - view.y) / view.k - v.translate[1]) / v.scale,
    ];
    expect(centre(after, wide)[0]).toBeCloseTo(centre(before, tall)[0]!);
    expect(centre(after, wide)[1]).toBeCloseTo(centre(before, tall)[1]!);
  });
});

describe("viewShowing", () => {
  const v = mapViewport(1000, 500, true);

  it("moves nothing for a point already well inside", () => {
    const view = { x: 0, y: 0, k: 1 };
    expect(viewShowing(view, [v.width / 2, v.height / 2], v, NONE)).toEqual(
      view,
    );
  });

  it("brings a hidden point clear of the panel over the map", () => {
    const view = { x: 0, y: 0, k: 1 };
    const point: [number, number] = [v.width * 0.9, v.height / 2];
    const { x, k } = viewShowing(view, point, v, { ...NONE, right: 400 });
    expect((x + point[0] * k) * v.unit).toBeLessThan(600);
    expect(k).toBe(1);
  });
});

describe("glideView", () => {
  const v = mapViewport(414, 610, true);

  it("starts and ends where it was told to", () => {
    const from = { x: 100, y: -300, k: 3 };
    const to = { x: -500, y: -200, k: 3 };
    const start = glideView(from, to, v, 0);
    expect(start.x).toBeCloseTo(from.x);
    expect(start.y).toBeCloseTo(from.y);
    expect(glideView(from, to, v, 1)).toEqual(to);
  });

  it("holds the zoom on a short glide and pulls back on a long one", () => {
    const from = { x: 0, y: -1000, k: 8 };
    expect(glideView(from, { ...from, x: -100 }, v, 0.5).k).toBeCloseTo(8);
    const middle = glideView(from, { ...from, x: -4 * v.width }, v, 0.5).k;
    expect(middle).toBeCloseTo(2);
  });
});
