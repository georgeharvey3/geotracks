// How the world is laid into a map's box, and how far it may be panned.
//
// The map used to draw into a fixed 800×400 viewBox and let CSS crop it
// (`preserveAspectRatio="… slice"`) to cover a landscape screen. d3-zoom measures
// its viewport from the viewBox, not from what is on screen, so it believed the
// whole 800×400 was visible: on any screen narrower than 2:1 the sides were
// cropped away and the pan bounds refused to bring them back — Japan sat half off
// the right edge for good. And the extent was the viewBox rather than the world,
// so the sea margin the projection leaves around the world showed as a band at
// the bottom of a fully panned map.
//
// So the viewBox now takes the box's own shape, the projection is scaled to
// cover (or fit) it, and the pan bounds start from the world's own projected
// edges. Panning goes on until any edge of the world is in the middle of the
// screen, so any country — Japan, say — can be brought to the centre.
import { geoEqualEarth, geoPath } from "d3-geo";
import type { GeoProjection } from "d3-geo";

import { countryFeatures } from "./geography";

/**
 * The viewBox a map had before it knew its own size, and still has where it
 * cannot measure one (a test, a first render). Also the reference for the
 * map's furniture: a stroke or a marker drawn at N units keeps the on-screen size
 * it had when every map was 800×400.
 */
export const BASE_WIDTH = 800;
export const BASE_HEIGHT = 400;

export type Extent = [[number, number], [number, number]];

/** The world's projected bounds at scale 1, centred on the origin's projection. */
const UNIT_BOUNDS = geoPath(geoEqualEarth().scale(1).translate([0, 0])).bounds({
  type: "FeatureCollection",
  features: countryFeatures,
} as never);

const UNIT_WIDTH = UNIT_BOUNDS[1][0] - UNIT_BOUNDS[0][0];
const UNIT_HEIGHT = UNIT_BOUNDS[1][1] - UNIT_BOUNDS[0][1];
const UNIT_CENTRE: [number, number] = [
  (UNIT_BOUNDS[0][0] + UNIT_BOUNDS[1][0]) / 2,
  (UNIT_BOUNDS[0][1] + UNIT_BOUNDS[1][1]) / 2,
];

export interface MapViewport {
  /** Pixels on screen per viewBox unit. */
  unit: number;
  /** The viewBox, in the box's own aspect ratio. */
  width: number;
  height: number;
  /** Equal Earth's scale, so the world covers or fits that viewBox. */
  scale: number;
  /** Puts the world's centre at the viewBox's centre. */
  translate: [number, number];
  /** The world's projected edges. `panExtent` adds the slack past them. */
  extent: Extent;
}

/**
 * The viewport for a box of `widthPx`×`heightPx`.
 *
 * `covers`: the world fills the box and overflows it on one axis, which is the
 * axis the player pans along at zoom 1. Otherwise the world fits inside it.
 *
 * Pure, and takes the size as arguments: nothing here reads the DOM.
 */
export function mapViewport(
  widthPx: number,
  heightPx: number,
  covers: boolean,
): MapViewport {
  // An unmeasured box (jsdom, the first render) draws as the map always did.
  const w = widthPx > 0 && heightPx > 0 ? widthPx : BASE_WIDTH;
  const h = widthPx > 0 && heightPx > 0 ? heightPx : BASE_HEIGHT;

  // Pixels per viewBox unit: the same factor the old fixed viewBox was scaled
  // by on this box, so the furniture stays the size it was.
  const pick = covers ? Math.max : Math.min;
  const unit = pick(w / BASE_WIDTH, h / BASE_HEIGHT);
  const width = w / unit;
  const height = h / unit;

  const scale = pick(width / UNIT_WIDTH, height / UNIT_HEIGHT);
  const translate: [number, number] = [
    width / 2 - scale * UNIT_CENTRE[0],
    height / 2 - scale * UNIT_CENTRE[1],
  ];
  const halfW = (scale * UNIT_WIDTH) / 2;
  const halfH = (scale * UNIT_HEIGHT) / 2;

  return {
    unit,
    width,
    height,
    scale,
    translate,
    extent: [
      [width / 2 - halfW, height / 2 - halfH],
      [width / 2 + halfW, height / 2 + halfH],
    ],
  };
}

/**
 * How far d3-zoom may pan at a zoom level.
 *
 * Past the world's edges by half the screen, on both axes, so any edge of the
 * world can be brought to the middle — Japan can sit in the centre instead of
 * against the right edge, under whatever panel is there. The slack is half the
 * viewBox at zoom 1 and shrinks as the map zooms in, so it is always half a
 * screen: the player can never pan the world out of sight.
 */
export function panExtent(viewport: MapViewport, zoom: number): Extent {
  const slackX = viewport.width / 2 / zoom;
  const slackY = viewport.height / 2 / zoom;
  const [[left, top], [right, bottom]] = viewport.extent;
  return [
    [left - slackX, top - slackY],
    [right + slackX, bottom + slackY],
  ];
}

/** The Equal Earth projection a viewport describes. */
export function projectionFor(viewport: MapViewport): GeoProjection {
  return geoEqualEarth().scale(viewport.scale).translate(viewport.translate);
}

/** Where the player is on the map: d3-zoom's transform, in viewBox units. */
export interface View {
  x: number;
  y: number;
  k: number;
}

export const MIN_ZOOM = 1;

// How far in the player may zoom. Generous, because the furniture is
// counter-scaled: zooming is how you separate a crowded archipelago and reach
// the country under a pile of hints.
export const MAX_ZOOM = 24;

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

/** The nearest view that `panExtent` allows. */
export function clampView(view: View, viewport: MapViewport): View {
  const { x, y, k } = view;
  const [[left, top], [right, bottom]] = panExtent(viewport, k);
  return {
    k,
    x: clamp(x, viewport.width - right * k, -left * k),
    y: clamp(y, viewport.height - bottom * k, -top * k),
  };
}

/**
 * The same view after the map's box changed shape.
 *
 * When only the height changed, something under the map did it: the portrait
 * tray grows by a row on the first guess and again at the reveal. The land then
 * stays exactly where it is on screen, at the size it was, and the box simply
 * shows less or more of it. The scale of a covering map follows the box's
 * height, so holding the land still means zooming in by what the scale lost.
 *
 * When the width changed it is a different screen (a rotated phone, a resized
 * window), and what carries over is the zoom and the centre.
 */
export function keepView(view: View, from: MapViewport, to: MapViewport): View {
  const sameWidth = Math.abs(from.width * from.unit - to.width * to.unit) < 0.5;
  const k = sameWidth
    ? clamp(
        (view.k * from.scale * from.unit) / (to.scale * to.unit),
        MIN_ZOOM,
        MAX_ZOOM,
      )
    : view.k;

  // The point that holds still: the middle of the top edge, or the centre.
  const down = sameWidth ? 0 : 0.5;
  const worldX =
    ((from.width / 2 - view.x) / view.k - from.translate[0]) / from.scale;
  const worldY =
    ((from.height * down - view.y) / view.k - from.translate[1]) / from.scale;

  return clampView(
    {
      k,
      x: to.width / 2 - k * (worldX * to.scale + to.translate[0]),
      y: to.height * down - k * (worldY * to.scale + to.translate[1]),
    },
    to,
  );
}

/** Space along each edge of the map that something else covers, in px. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

// How far inside the clear area a country is brought, as a share of it: far
// enough in to see its neighbours, without centring it and moving more than
// it takes.
const LANDING_MARGIN = 0.25;

/**
 * The view that brings a point (in the viewBox, at zoom 1) inside the clear part
 * of the map, moving as little as that takes and leaving the zoom alone.
 */
export function viewShowing(
  view: View,
  point: [number, number],
  viewport: MapViewport,
  insets: Insets,
): View {
  const { width, height, unit } = viewport;
  const along = (at: number, size: number, before: number, after: number) => {
    const low = before / unit;
    const high = size - after / unit;
    const margin = (high - low) * LANDING_MARGIN;
    return clamp(at, low + margin, high - margin);
  };
  const atX = view.x + point[0] * view.k;
  const atY = view.y + point[1] * view.k;
  return clampView(
    {
      k: view.k,
      x: view.x + along(atX, width, insets.left, insets.right) - atX,
      y: view.y + along(atY, height, insets.top, insets.bottom) - atY,
    },
    viewport,
  );
}

/**
 * One frame of the glide between two views of the same zoom, `t` from 0 to 1.
 *
 * Eased at both ends, so the player sees which way the world is going. A
 * glide longer than a screen pulls back on the way and returns to the same
 * zoom: at zoom 10, Chile to Japan is a dozen screens, and at full zoom that is
 * a blur with no direction in it.
 */
export function glideView(
  from: View,
  to: View,
  viewport: MapViewport,
  t: number,
): View {
  if (t >= 1) return to;
  const eased = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
  const screens = glideScreens(from, to, viewport);
  const pullBack = clamp(screens, 1, from.k / MIN_ZOOM);
  const k = from.k / pullBack ** Math.sin(Math.PI * t);

  // The centre of the screen moves in a straight line over the world.
  const { width, height } = viewport;
  const centre = (v: View): [number, number] => [
    (width / 2 - v.x) / v.k,
    (height / 2 - v.y) / v.k,
  ];
  const [fromX, fromY] = centre(from);
  const [toX, toY] = centre(to);
  return clampView(
    {
      k,
      x: width / 2 - k * (fromX + (toX - fromX) * eased),
      y: height / 2 - k * (fromY + (toY - fromY) * eased),
    },
    viewport,
  );
}

/** How far a glide travels, in screens. */
export function glideScreens(
  from: View,
  to: View,
  viewport: MapViewport,
): number {
  return Math.hypot(
    (to.x - from.x) / viewport.width,
    (to.y - from.y) / viewport.height,
  );
}
