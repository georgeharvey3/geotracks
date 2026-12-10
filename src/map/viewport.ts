// How the world is laid into a map's box, and how far it may be panned.
//
// The map used to draw into a fixed 800×400 viewBox and let CSS crop it
// (`preserveAspectRatio="… slice"`) to cover a landscape screen. d3-zoom measures
// its viewport from the viewBox, not from what is on screen, so it believed the
// whole 800×400 was visible: on any screen narrower than 2:1 the sides were
// cropped away and the pan bounds refused to bring them back — Japan sat half off
// the right edge for good. And the extent was the viewBox rather than the world,
// so the sea margin the projection leaves under Antarctica showed as a band at
// the bottom of a fully panned map.
//
// So the viewBox now takes the box's own shape, the projection is scaled to
// cover (or fit) it, and the pan bounds start from the world's own projected
// edges. Panning stops with the land flush against the top and bottom of the
// frame, and goes on sideways until either edge is in the middle of the screen.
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
  /** The viewBox, in the box's own aspect ratio. */
  width: number;
  height: number;
  /** Equal Earth's scale, so the world covers or fits that viewBox. */
  scale: number;
  /** Puts the world's centre at the viewBox's centre. */
  translate: [number, number];
  /** The world's projected edges. `panExtent` adds the sideways slack. */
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
 * Up and down, to the world's edges and no further: the land stops flush with
 * the frame. Sideways, past them by half the screen, so either edge of the
 * world can be brought to the middle — Japan can sit in the centre instead of
 * against the right edge, under whatever panel is there. The slack is half the
 * viewBox at zoom 1 and shrinks as the map zooms in, so it is always half a
 * screen: the player can never pan the world out of sight.
 */
export function panExtent(viewport: MapViewport, zoom: number): Extent {
  const slack = viewport.width / 2 / zoom;
  const [[left, top], [right, bottom]] = viewport.extent;
  return [
    [left - slack, top],
    [right + slack, bottom],
  ];
}

/** The Equal Earth projection a viewport describes. */
export function projectionFor(viewport: MapViewport): GeoProjection {
  return geoEqualEarth().scale(viewport.scale).translate(viewport.translate);
}
